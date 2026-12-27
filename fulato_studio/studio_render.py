"""The Video Studio's render queue: a saved list of jobs per project, each with its own complete settings.

The renderer draws the film once in high quality; FFmpeg then makes the file that was asked for: container, codec, encoder,
size, bitrate, colour tags, any number of sound tracks, loudness, subtitles and chapters. `deliver.json` holds what goes together;
the Deliver page reads the same file, so the page and this module cannot disagree."""
from __future__ import annotations

import json
import os
import platform
import re
import secrets
import shutil
import subprocess
import threading
import time
from pathlib import Path

from . import health, studio, studio_deliver, studio_load, studio_mix, studio_set
from .engine import keep as engine_keep

NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
D = json.loads((Path(__file__).parent / "deliver.json").read_text(encoding="utf-8"))
BAD = re.compile(r'[<>:"/\\|?*\x00-\x1f]+')
_enc: dict = {}
_work: dict = {}  # project id -> the thread that renders its queue
_halt: set = set()
_ql = threading.RLock()
PARTS = studio.DATA / "chunks"  # the drawn parts of long films, so a stopped export goes on where it was
LOSSY = {"h264": (0.045, "cpu"), "h265": (0.03, "cpu"), "av1": (0.028, ""), "vp9": (0.03, "")}  # bits a pixel below which a smaller picture looks better
HOLE = re.compile(r"\{\{\s*([^{}]{1,60}?)\s*\}\}")
ROLES = {"dx": "Dialogue", "mx": "Music", "fx": "Effects", "ad": "Audio description"}


def _num(v, lo, hi, d):
    return studio._num(v, lo, hi, d)


def _name(v, n=120) -> str:
    return BAD.sub("", str(v or "")).strip(" .")[:n]


def spec(v) -> dict:
    """One job's settings with only known values. Anything that does not go together is corrected to what does."""
    v = v if isinstance(v, dict) else {}
    pick = lambda k, l, d: v.get(k) if v.get(k) in l else d  # noqa: E731
    fmt = pick("fmt", D["containers"], "mp4")
    c = D["containers"][fmt]
    on, aon = v.get("on", True) is not False, v.get("aon", True) is not False and bool(c["audio"] or v.get("on") is False)
    if not on and not aon:
        raise studio.Problem("Switch on the picture or the sound.")
    codec = pick("codec", c["video"], c["video"][0])
    ac = pick("ac", D["sound"] if not on else c["audio"], (c["audio"] or ["aac"])[0])
    s = {"on": on, "aon": aon, "fmt": fmt, "codec": codec, "prof": pick("prof", D["profiles"].get(codec, {}), "hq" if codec in ("prores", "dnxhr") else ""),
         "enc": pick("enc", D["encoderNames"], "auto"), "w": int(_num(v.get("w"), 0, 8192, 0)) // 2 * 2, "h": int(_num(v.get("h"), 0, 8192, 0)) // 2 * 2,
         "fps": pick("fps", D["fps"], 0), "kbps": int(_num(v.get("kbps"), 0, 400000, 0)), "gop": int(_num(v.get("gop"), 0, 600, 0)),
         "cs": pick("cs", D["space"], ""), "gm": pick("gm", D["gamma"], ""), "lv": pick("lv", D["levels"], ""), "net": v.get("net", True) is not False,
         "alpha": bool(v.get("alpha")) and codec in D["alpha"].get(fmt, []), "scale": pick("scale", D["scale"], "fill"), "q": pick("q", ("draft", "looks", "delivery"), "looks"),
         "ac": ac, "akbps": pick("akbps", D["kbps"], 320), "sr": pick("sr", D["rates"][ac], 48000), "bits": pick("bits", D["bits"].get(ac, []), 24 if ac in D["bits"] else 0),
         "trk": v.get("trk") if v.get("trk") in ("main", "all", "roles", "r:dx", "r:mx", "r:fx", "r:ad", "r:me") or re.fullmatch(r"[VOAB]\d{0,2}|bus:\w{1,12}", str(v.get("trk"))) else "main", "mono": bool(v.get("mono")), "disc": bool(v.get("disc")),
         "norm": None, "name": _name(v.get("name")), "src": bool(v.get("src")), "uniq": pick("uniq", ("prefix", "suffix"), ""), "dir": str(v.get("dir") or "")[:400],
         "sub": "/".join(x for x in (_name(q, 60) for q in re.split(r"[\\/]+", str(v.get("sub") or ""))) if x)[:160],
         "srt": pick("srt", ("", "burn", "srt", "vtt", "embed"), "burn"), "ch": v.get("ch") if v.get("ch") == "all" or re.fullmatch(r"#[0-9a-fA-F]{6}", str(v.get("ch"))) else "",
         "hnd": int(_num(v.get("hnd"), 0, 240, 0)), "part": None, "proxy": bool(v.get("proxy")), "cov": bool(v.get("cov")), "pre": _name(v.get("pre"), 40), "site": pick("site", ("youtube", "tiktok", "vimeo"), ""), "par": round(_num(v.get("par"), 0.5, 3, 1), 4) if v.get("par") else 0, "conv": pick("conv", ("hdr",), "") or bool(v.get("conv")),
         "ntsc": bool(v.get("ntsc")), "df": bool(v.get("df")), "scan": pick("scan", ("tff", "bff", "pull"), "") if codec in ("h264", "prores") and fmt in ("mov", "mxf", "mkv", "mp4") else "", "shut": pick("shut", (90, 180, 270, 360), 0),
         "rc": pick("rc", ("cbr", "2p"), "") if v.get("kbps") else "", "premul": bool(v.get("premul")), "txl": bool(v.get("txl")), "note": re.sub(r"[\x00-\x1f]+", " ", str(v.get("note") or ""))[:300], "chn": pick("chn", (1, 6, 8), 2) if ac != "mp3" or v.get("chn") == 1 else 2,
         "roles": {str(k): r for k, r in list((v.get("roles") if isinstance(v.get("roles"), dict) else {}).items())[:80] if r in ROLES and re.fullmatch(r"[VOAB]\d{0,2}", str(k))},
         "scr": {k: str((v.get("scr") if isinstance(v.get("scr"), dict) else {}).get(k) or "").strip()[:80] for k in ("name", "mail", "code")} if isinstance(v.get("scr"), dict) and v["scr"].get("name") else None,
         "nits": int(_num(v.get("nits"), 400, 4000, 1000)) if v.get("nits") else 0, "white": int(_num(v.get("white"), 100, 400, 203)) if v.get("white") else 0,
         "mb": round(_num(v.get("mb"), 0.2, 20000, 16), 1) if v.get("mb") and on and codec in LOSSY and fmt != "gif" else 0, "chunk": pick("chunk", (15, 30, 60, 120, 300), 0),
         "fill": {str(k).strip()[:60]: str(x)[:1000] for k, x in list(v["fill"].items())[:60]} if isinstance(v.get("fill"), dict) else {},
         "swap": {str(k): str(x) for k, x in list(v["swap"].items())[:60] if re.fullmatch(r"[\w-]{1,40}", str(k)) and re.fullmatch(r"[0-9a-f]{8,40}", str(x))} if isinstance(v.get("swap"), dict) else {}, "same": bool(v.get("same"))}
    if s["srt"] == "embed" and not (on and c["subs"]):
        s["srt"] = "srt"
    if bool(s["w"]) != bool(s["h"]):
        s["w"] = s["h"] = 0
    if s["w"] and min(s["w"], s["h"]) < 64:
        raise studio.Problem("The picture size is too small.")
    n = v.get("norm")
    if isinstance(n, dict):
        s["norm"] = {"i": round(_num(n.get("i"), -40, -5, -14), 1), "tp": round(_num(n.get("tp"), -9, 0, -1), 1)}
    p = v.get("part")
    if isinstance(p, (list, tuple)) and len(p) == 2:
        a, b = round(_num(p[0], 0, 36000, 0), 3), round(_num(p[1], 0, 36000, 0), 3)
        if b - a < (0.008 if s["fmt"] == "seq" else 0.1):  # one frame is fine as a picture
            raise studio.Problem("The part to export is too short.")
        s["part"] = [a, b]
    m = v.get("meta") if isinstance(v.get("meta"), dict) else {}
    if s["conv"] and s["conv"] != "hdr":
        s["conv"] = True
    if s["site"] and m:
        s["meta"] = {k: str(m[k])[:5000 if k in ("description", "caption") else 120] for k in ("title", "description", "caption", "visibility", "category", "thumb") if m.get(k)}
        s["meta"].update({k: bool(m.get(k)) for k in ("upload", "comments")})
    s.update({k: x for k, x in studio_deliver.opts({**v, "fmt": "mp4"}).items() if k in ("burn", "size", "tc0")})
    return s


def filled(pr: dict, s: dict, uid: str, admin: bool) -> dict:
    """The project with one row of a table in it: {{price}} in any text or graphic becomes the row's price, and marked clips show the row's own picture."""
    row, m = {k.lower(): x for k, x in s["fill"].items()}, studio.media()
    if not row and not s["swap"]:
        return pr
    put = lambda t: HOLE.sub(lambda q: row.get(q[1].lower(), q[0]), t)  # noqa: E731

    def deep(x):
        return put(x) if isinstance(x, str) else [deep(y) for y in x] if isinstance(x, list) else {k: deep(y) for k, y in x.items()} if isinstance(x, dict) else x

    def item(c):
        new = m.get(s["swap"].get(c["id"], ""))
        if new and (admin or new.get("owner") == uid) and new["kind"] != "audio":
            long = c["dur"] if "dur" in c else (c["out"] - c["in"]) / c["speed"]  # the place on the timeline stays as long as it is
            old = m.get(c["media"]) or {}
            if s["same"] and new.get("duration", 0) > (old.get("duration") or 0) - 0.1:  # another film of the same scene: the clip stays cut as it is
                return {**c, "media": s["swap"][c["id"]]}
            c = {**c, "media": s["swap"][c["id"]], "in": 0}
            if "dur" not in c:
                got = long if new["kind"] == "image" else min(long, new.get("duration") or long)
                c.update(out=round(got, 4), speed=round(got / long, 5))
        return {**c, "gfx": deep(c["gfx"])} if c.get("gfx") else c
    texts = [{**{k: x for k, x in t.items() if k != "said"}, "text": put(t["text"])[:300]} if HOLE.search(t["text"]) else t for t in pr["texts"]]
    return {**pr, "texts": [t for t in texts if t["text"].strip()], "clips": [item(c) for c in pr["clips"]], "overlays": [item(o) for o in pr["overlays"]], "adjust": [item(a) for a in pr.get("adjust") or []]}


def squeezed(s: dict, secs: float, w: int, h: int, fps: float, sounds: int, mb: float = 0) -> tuple[dict, int, int]:
    """Bit rates (and a smaller picture when they are low) that keep a file under so many megabytes."""
    all_ = (mb or s["mb"]) * 1e6 * 8 * 0.985 / 1000 / max(0.1, secs) - 2
    ak = next(k for lo, k in ((2500, 320), (1200, 160), (700, 128), (350, 96), (180, 64), (0, 40)) if all_ >= lo) if sounds else 0
    ak = min(ak, s["akbps"]) if ak else 0
    v, (low, _) = all_ - ak * sounds, LOSSY[s["codec"]]
    if v < 40:
        raise studio.Problem(f"This film is too long for {s['mb']:g} MB. Choose a larger size or a shorter part.")
    short, k = min(w, h), 1.0
    if v * 1000 / (w * h * fps) < low:
        want = short * (v * 1000 / (w * h * fps) / low) ** 0.5
        k = min(1.0, next((q for q in (2160, 1440, 1080, 900, 720, 540, 480, 360, 240) if q <= want), 240) / short)
    W, H = round(w * k / 2) * 2, round(h * k / 2) * 2
    v = min(v, max(400, W * H * fps * 0.16 / 1000))  # more would not look better
    return {**s, "kbps": max(40, int(v)), "rc": "2p", "akbps": ak or s["akbps"], "ac": s["ac"] if s["ac"] in ("aac", "opus", "mp3") else "aac"}, W, H


def resolved(s: dict, pr: dict) -> dict:
    """"Same as Project" filled in from Project Settings when the job starts."""
    o = studio_set.of(pr)
    if not s["fps"] and o.get("tcm"):  # "Same as Project" with the speed of American television
        s = {**s, "ntsc": True, "df": s["df"] or o["tcm"] == "df"}
    par, (w, h) = s["par"] or float(o["par"]), (int(x) // 2 * 2 for x in str(o["res"]).split("x"))
    w, h = (s["w"], s["h"]) if s["w"] else (round(w / par / 2) * 2, h)
    return {**s, "w": w, "h": h, "cs": s["cs"] or o["cs"], "gm": s["gm"] or o["gm"], "conv": s["conv"] or o["cm"] != "yrgb",
            "nits": s["nits"] or int(o["nits"]), "white": s["white"] or int(o["white"]), "par": par}


# ── encoders of this PC ──
def encoders() -> dict:
    """Which encoders really work here: each one is tried on a few pictures (once, then remembered)."""
    if _enc:
        return _enc
    jobs = [(c, k, e) for c, l in D["encoders"].items() for k, e in l.items() if k != "vt" or os.name != "nt"]
    got: dict = {c: [] for c in D["encoders"]}

    def one(c, k, e):
        try:
            r = subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=c=gray:s=320x240:r=30:d=0.2", "-c:v", e, "-pix_fmt", "yuv420p" if k != "qsv" else "nv12", "-f", "null", "-"],
                               capture_output=True, creationflags=NO_WINDOW, timeout=30)
            if not r.returncode:
                got[c].append(k)
        except Exception:
            pass
    t = [threading.Thread(target=one, args=j, daemon=True) for j in jobs]
    [x.start() for x in t]
    [x.join(35) for x in t]
    _enc.update({c: sorted(l, key=list(D["encoders"][c]).index) for c, l in got.items()})
    return _enc


# ── the saved list ──
def _pub(j: dict) -> dict:
    return j


def queue(pid: str, uid: str, admin: bool) -> list:
    pr = studio.get(pid, uid, admin)
    l = pr.get("rq") or []
    if pid not in _work and any(j["st"] in ("running", "waiting") for j in l):  # Fulato Studio was closed while it rendered
        _edit(pid, lambda q: [j.update(st="cancelled", err="Fulato Studio was closed before this was finished.") for j in q if j["st"] in ("running", "waiting")])
        l = studio.get(pid, uid, admin).get("rq") or []
    return l


def _edit(pid: str, f) -> list:
    with _ql, studio._lock:
        pr = studio._read(studio._pp(pid))
        if not pr:
            raise studio.Problem("This project was not found.")
        q = pr.setdefault("rq", [])
        r = f(q)
        if isinstance(r, list) and r and isinstance(r[0], dict):
            pr["rq"] = r
        studio._write(studio._pp(pid), pr)
        return pr["rq"]


def _job(pid: str, jid: str, **kw) -> None:
    def f(q):
        for j in q:
            if j["id"] == jid:
                j.update(kw)
    _edit(pid, f)


def folder_of(s: dict, admin: bool) -> Path:
    """Where the file goes: the Edited folder, or on the owner's own PC any folder they chose."""
    d = studio.OUT_DIR
    if s["dir"] and admin:
        p = Path(s["dir"].strip().strip('"'))
        if not p.is_absolute() or not p.is_dir():
            raise studio.Problem(f"The folder {s['dir']} was not found.")
        d = p.resolve()
    return d / s["sub"] if s["sub"] else d


def add(pid: str, uid: str, admin: bool, jobs) -> list:
    studio.get(pid, uid, admin)
    new = []
    for x in jobs[:200] if isinstance(jobs, list) else []:
        s = spec(x)
        folder_of(s, admin)
        new.append({"id": secrets.token_hex(4), "s": s, "raw": x if len(json.dumps(x)) < 20000 else {}, "st": "ready", "at": time.time()})
    if not new:
        raise studio.Problem("There is nothing to add.")

    def f(q):
        if len(q) + len(new) > 300:
            raise studio.Problem("The queue is full. Remove some jobs first.")
        q.extend(new)
    _edit(pid, f)
    return new


def edit(pid: str, uid: str, admin: bool, jid: str, x: dict) -> list:
    studio.get(pid, uid, admin)
    s = spec(x)
    folder_of(s, admin)

    def f(q):
        for j in q:
            if j["id"] == jid:
                if j["st"] == "running":
                    raise studio.Problem("This job is rendering now.")
                for k in ("out", "err", "t0", "t1", "pct", "step", "files", "loud", "note", "health", "by"):
                    j.pop(k, None)
                j.update(s=s, raw=x, st="waiting" if j["st"] == "waiting" else "ready")
                return
        raise studio.Problem("This job is no longer in the queue.")
    return _edit(pid, f)


def remove(pid: str, uid: str, admin: bool, ids: list) -> list:
    studio.get(pid, uid, admin)

    def f(q):
        q[:] = [j for j in q if j["id"] not in ids or j["st"] == "running"]
    return _edit(pid, f)


def order(pid: str, uid: str, admin: bool, ids: list) -> list:
    studio.get(pid, uid, admin)

    def f(q):
        at = {k: i for i, k in enumerate(ids)}
        q.sort(key=lambda j: at.get(j["id"], 9999))
    return _edit(pid, f)


def start(pid: str, uid: str, admin: bool, ids=None) -> list:
    """Renders the given jobs (or all that are not done), one after another."""
    studio.get(pid, uid, admin)
    with _ql:
        if pid not in _work and pid in studio._renders:
            raise studio.Problem("This video is already exporting.")
        n = []

        def f(q):
            for j in q:
                if (j["id"] in ids if ids else j["st"] in ("ready", "failed", "cancelled")) and j["st"] not in ("running", "waiting"):
                    for k in ("out", "err", "t0", "t1", "pct", "step", "files", "loud", "note", "health", "by"):
                        j.pop(k, None)
                    j["st"] = "waiting"
                    n.append(j["id"])
        q = _edit(pid, f)
        if not n:
            raise studio.Problem("There is no job to render.")
        if pid not in _work:
            _halt.discard(pid)
            t = threading.Thread(target=_loop, args=(pid, uid, admin), daemon=True)
            _work[pid] = t
            t.start()
        return q


def stop(pid: str, uid: str, admin: bool) -> list:
    studio.get(pid, uid, admin)
    if pid in _work:
        _halt.add(pid)
        studio.cancel(pid, uid, admin)

    def f(q):
        for j in q:
            if j["st"] == "waiting":
                j["st"] = "ready"
    return _edit(pid, f)


def busy(pid: str) -> bool:
    return pid in _work


class _Stop(Exception):
    pass


def _loop(pid: str, uid: str, admin: bool) -> None:
    try:
        while True:
            with _ql:
                j = next((x for x in (studio._read(studio._pp(pid)) or {}).get("rq") or [] if x["st"] == "waiting"), None)
                if not j or pid in _halt:
                    _work.pop(pid, None)
                    return
            t0 = time.time()
            _job(pid, j["id"], st="running", t0=t0, pct=0, step="Getting ready")
            try:
                r = _render(pid, uid, admin, j)
                _job(pid, j["id"], st="done", pct=100, step="Done", t1=time.time(), **r)
                studio._update(pid, status="done", pct=100, step="Done", output=r["out"], finished=time.time())
                _after(pid, uid, admin, j["id"], {**r, "secs": time.time() - t0})
            except _Stop:
                _job(pid, j["id"], st="cancelled", t1=time.time(), step="")
                studio._update(pid, status="cancelled", step="Stopped", error="")
            except Exception as e:
                m = str(e)[:300] or "The export failed."
                _job(pid, j["id"], st="failed", t1=time.time(), err=m, step="")
                studio._update(pid, status="error", step="Stopped", error=m)
                _after(pid, uid, admin, j["id"], {"err": m})
            finally:
                studio._renders.pop(pid, None)
                studio._stopped.discard(pid)
    finally:
        _work.pop(pid, None)
        _halt.discard(pid)


def _after(pid: str, uid: str, admin: bool, jid: str, r: dict) -> None:
    """The things a person wants done when an export is ready. They can never make the export itself fail."""
    try:
        from . import studio_kit
        pr = studio._read(studio._pp(pid)) or {}
        last = pid not in _halt and (len(_work) <= 1 and not any(x["st"] == "waiting" for x in pr.get("rq") or []))
        said = studio_kit.after(uid, admin, r, last, str(pr.get("name") or ""))
        if said:
            _job(pid, jid, note=" ".join(x for x in (r.get("note"), said) if x)[:400])
    except Exception:
        pass


# ── one job ──
def _run(pid: str, args: list, secs: float = 0, tell=None, cwd=None) -> None:
    """FFmpeg as a process that the Stop button can end."""
    if pid in _halt or pid in studio._stopped:
        raise _Stop
    p = subprocess.Popen(["ffmpeg", "-hide_banner", "-v", "error", "-y", "-progress", "pipe:1", "-nostats", *args], cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                         text=True, encoding="utf-8", errors="ignore", creationflags=NO_WINDOW)
    studio._renders[pid] = p
    err: list = []
    t = threading.Thread(target=lambda: err.append(p.stderr.read()), daemon=True)
    t.start()
    last = 0.0
    for line in p.stdout:
        if tell and secs and line.startswith("out_time_us=") and time.time() - last > 0.5:
            last = time.time()
            try:
                tell(min(1.0, int(line[12:]) / 1e6 / secs))
            except ValueError:
                pass
    code = p.wait()
    t.join(5)
    if pid in _halt or pid in studio._stopped:
        raise _Stop
    if code:
        raise RuntimeError(((err or [""])[0].strip() or "FFmpeg failed.")[-260:])


def _loud(f: Path) -> dict:
    """What a finished sound really measures: whole-film loudness and true peak."""
    said = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(f), "-af", "ebur128=peak=true:framelog=quiet", "-f", "null", "-"], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
                          text=True, encoding="utf-8", errors="ignore", creationflags=NO_WINDOW).stderr.rsplit("Summary:", 1)[-1]
    i, tp = re.search(r"I:\s+(-?[\d.]+) LUFS", said), re.search(r"Peak:\s+(-?[\d.]+) dBFS", said)
    return {"i": float(i[1]), "tp": float(tp[1])} if i and tp else {}


def _srt(texts: list, a: float, b: float, vtt: bool) -> str:
    def f(t):
        ms = max(0, round(t * 1000))
        return f"{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d}{'.' if vtt else ','}{ms % 1000:03d}"
    l = sorted((t for t in texts if t["start"] < b and t["start"] + t["dur"] > a), key=lambda t: t["start"])
    out = []
    for i, t in enumerate(l):
        end = min(t["start"] + t["dur"], b, l[i + 1]["start"] if i + 1 < len(l) and l[i + 1]["start"] > t["start"] else 1e9)
        out.append(f"{i + 1}\n{f(max(t['start'], a) - a)} --> {f(end - a)}\n{t['text']}\n")
    return ("WEBVTT\n\n" if vtt else "") + "\n".join(out) if out else ""


def chapters(marks: list, color: str, a: float, b: float) -> list:
    """[seconds from the start, name] of the markers that become chapters; the first one always starts at 0."""
    l = [[round(max(0, m["t"] - a), 3), m.get("name") or f"Chapter {i + 1}"] for i, m in enumerate(marks) if a <= m["t"] < b - 0.05 and (color == "all" or m["color"].lower() == color.lower())]
    if l and l[0][0] > 0.05:
        l.insert(0, [0, "Start"])
    return l


def _meta(ch: list, secs: float) -> str:
    esc = lambda s: re.sub(r"([=;#\\\n])", r"\\\1", s)  # noqa: E731
    return ";FFMETADATA1\n" + "".join(f"[CHAPTER]\nTIMEBASE=1/1000\nSTART={round(t * 1000)}\nEND={round((ch[i + 1][0] if i + 1 < len(ch) else secs) * 1000)}\ntitle={esc(n)}\n" for i, (t, n) in enumerate(ch))


def _sounds(plan: dict, s: dict) -> list:
    """[label, plan] for every sound track of the file."""
    keys = sorted({it["key"] for it in plan["items"]}, key=lambda k: ("VOAB".find(k[0]), k))
    names = {"V": "Video", "O": "Overlays"}
    strips = (plan.get("mix") or {}).get("s") or {}
    lab = lambda k: strips.get(k, {}).get("name") or names.get(k) or f"Audio {int(k[1:] or 0) + 1}"  # noqa: E731
    only = lambda ks: {**plan, "items": [i for i in plan["items"] if i["key"] in ks]}  # noqa: E731
    each = [[lab(k), only({k})] for k in keys]
    t = s["trk"]
    if t == "all":
        return each
    role = lambda k: s["roles"].get(k) or ("dx" if k[0] in "VO" else "fx")  # noqa: E731
    if t == "roles":  # one stem for each kind of sound
        return [x for x in ([n, only({k for k in keys if role(k) == r})] for r, n in ROLES.items()) if x[1]["items"]]
    if t.startswith("r:"):  # M&E is everything a dubbed version keeps
        l = [["Music and effects" if t == "r:me" else ROLES[t[2:]], only({k for k in keys if (role(k) in ("mx", "fx") if t == "r:me" else role(k) == t[2:])})]]
    elif t.startswith("bus:"):
        l = [["Bus", only({k for k in keys if strips.get(k, {}).get("out") == t[4:]})]]
    elif t != "main":
        l = [[lab(t), only({t})]]
    else:
        l = [["Main", plan]]
    l = [x for x in l if x[1]["items"]]
    return l + (each if s["disc"] else [])


def _acodec(s: dict) -> list:
    a, sr = s["ac"], ["-ar", str(s["sr"])]
    if a == "pcm":
        return ["-c:a", {16: "pcm_s16le", 24: "pcm_s24le", 32: "pcm_f32le"}[s["bits"]], *sr]
    if a == "flac":
        return ["-c:a", "flac", "-sample_fmt", "s16" if s["bits"] == 16 else "s32", *(["-bits_per_raw_sample", "24"] if s["bits"] == 24 else []), *sr]
    return ["-c:a", {"aac": "aac", "mp3": "libmp3lame", "opus": "libopus"}[a], "-b:a", f"{s['akbps']}k", *sr]


def _tags(s: dict) -> list:
    pri = {"709": "bt709", "2020": "bt2020", "p3": "smpte432", "srgb": "bt709"}.get(s["cs"], "bt709")
    trc = {"709a": "bt709", "22": "bt470m", "24": "unknown", "pq": "smpte2084", "hlg": "arib-std-b67"}.get(s["gm"]) or ("iec61966-2-1" if s["cs"] == "srgb" else "bt709")
    return [pri, trc, "bt2020nc" if s["cs"] == "2020" else "bt709"]


_BRIEF = re.compile(r"net::ERR_(NO_BUFFER|CONNECTION|ADDRESS|INSUFFICIENT)|ECONNRESET|EADDRINUSE|ENOBUFS|Target closed|Session closed")


def _ten(s: dict) -> bool:
    """HDR needs 10 bits: H.265, AV1 and VP9 get them by themselves, unless another profile was chosen."""
    return s["prof"] in ("high10", "main10") or (s["gm"] in ("pq", "hlg") and s["codec"] in ("h265", "av1", "vp9") and not s["prof"])


# the corners of the color space as HDR10 writes them: green, blue, red
_CORNERS = {"2020": ((0.17, 0.797), (0.131, 0.046), (0.708, 0.292)), "p3": ((0.265, 0.69), (0.15, 0.06), (0.68, 0.32))}


def _hdr10(s: dict) -> str:
    """The brightness of the HDR master (Project Settings > Color Management). Only the CPU encoders can write it."""
    if s["gm"] != "pq" or not _ten(s) or not s.get("nits"):
        return ""
    k = _CORNERS.get(s["cs"], ((0.3, 0.6), (0.15, 0.06), (0.64, 0.33)))
    top, white = s["nits"], min(s["nits"], s.get("white") or 203)
    if s["codec"] == "h265":
        n = "".join(f"{c}({round(x * 50000)},{round(y * 50000)})" for c, (x, y) in zip("GBR", k))
        return f"hdr10=1:repeat-headers=1:master-display={n}WP(15635,16450)L({top * 10000},50):max-cll={white},{white}"
    n = "".join(f"{c}({x},{y})" for c, (x, y) in zip("GBR", k))
    return f"mastering-display={n}WP(0.3127,0.329)L({top},0.005):content-light={white},{white}" if s["codec"] == "av1" else ""


def _vcodec(s: dict, enc: str) -> tuple[list, str]:
    """Encoder arguments and the pixel format for one try."""
    c, br = s["codec"], ["-b:v", f"{s['kbps']}k", "-maxrate", f"{round(s['kbps'] * 1.5)}k", "-bufsize", f"{s['kbps'] * 2}k"] if s["kbps"] else []
    gop = ["-g", str(s["gop"])] if s["gop"] else []
    k = f"{s['kbps']}k"
    if br and s["rc"] == "cbr":
        br = ["-b:v", k, "-minrate", k, "-maxrate", k, "-bufsize", k]
    lace = ["-flags", "+ildct"] if s["scan"] else []
    if c == "prores":
        n = {"proxy": 0, "lt": 1, "422": 2, "hq": 3, "4444": 4}["4444" if s["alpha"] else s["prof"]]
        return ["-c:v", "prores_ks", "-profile:v", str(n), "-vendor", "apl0", *lace], "yuva444p10le" if s["alpha"] else "yuv444p10le" if n == 4 else "yuv422p10le"
    if c == "dnxhr":
        return ["-c:v", "dnxhd", "-profile:v", f"dnxhr_{s['prof']}"], studio_deliver.DNX[s["prof"]]
    if c == "vp9":
        return ["-c:v", "libvpx-vp9", "-row-mt", "1", "-cpu-used", "3", "-deadline", "good", *(br if s["rc"] == "cbr" else ["-b:v", k] if s["kbps"] else ["-crf", "24", "-b:v", "0"]), *gop, *(["-profile:v", "2"] if _ten(s) and not s["alpha"] else [])], "yuva420p" if s["alpha"] else "yuv420p10le" if _ten(s) else "yuv420p"
    ten, hdr = _ten(s), _hdr10(s)
    e = D["encoders"][c][enc]
    best = {"draft": 6, "looks": 0, "delivery": -4}[s["q"]]
    a = ["-c:v", e]
    if enc == "cpu":
        crf = {"h264": 18, "h265": 21, "av1": 27}[c] + best
        a += (["-preset", "7"] if c == "av1" else ["-preset", "veryfast" if s["q"] == "draft" else "medium"]) + (["-b:v", f"{s['kbps']}k"] if br and c == "av1" else br or ["-crf", str(crf)])
        if c == "h265":
            a += ["-x265-params", "log-level=error" + (":" + hdr if hdr else "") + (":strict-cbr=1" if s["rc"] == "cbr" else "")]
        elif c == "h264" and (s["scan"] or s["rc"] == "cbr"):
            a += [*(["-flags", "+ilme+ildct"] if s["scan"] else []), "-x264-params", ":".join([*(["bff=1" if s["scan"] == "bff" else "tff=1"] if s["scan"] else []), *(["nal-hrd=cbr", "force-cfr=1"] if s["rc"] == "cbr" else [])])]
        elif c == "av1" and hdr:
            a += ["-svtav1-params", hdr]
    elif enc == "nvenc":
        a += ["-preset", "p5" if s["q"] != "delivery" else "p7", *(br or ["-rc", "vbr", "-cq", str({"h264": 20, "h265": 23, "av1": 27}[c] + best), "-b:v", "0"])]
        if br and s["rc"]:
            a += ["-rc", "cbr"] if s["rc"] == "cbr" else ["-rc", "vbr", "-multipass", "fullres"]
    elif enc == "qsv":
        a += br or ["-global_quality", str(21 + best)]
    elif enc == "amf":
        a += [*br, *(["-rc", "cbr"] if s["rc"] == "cbr" else [])] or ["-rc", "cqp", "-qp_i", str(20 + best), "-qp_p", str(22 + best)]
    else:
        if br or platform.machine() == "arm64":
            a += br or ["-q:v", str(65 - best * 2)]
        else:  # Macs with an Intel chip know no quality, only a rate
            w, h, n = s["w"] or 1920, s["h"] or 1080, s["fps"] or 30
            a += ["-b:v", f"{round(w * h * n * (0.12 if c == 'h264' else 0.08) * 2 ** (-best / 6) / 1000)}k"]
    if s["prof"] or (ten and c == "h265"):
        a += ["-profile:v", s["prof"] or "main10"]
    if c == "h265" and s["fmt"] in ("mp4", "mov"):
        a += ["-tag:v", "hvc1"]
    return a + gop, ("yuv420p10le" if enc == "cpu" else "p010le") if ten else ("nv12" if enc == "qsv" else "yuv420p")


def _pass(va: list, s: dict, n: int) -> list:
    """Encoder arguments for one of two passes. The notes of the first pass lie in the working folder."""
    if s["codec"] != "h265":
        return [*va, "-pass", str(n), "-passlogfile", "two"]
    i = va.index("-x265-params")
    return [*va[:i + 1], va[i + 1] + f":pass={n}:stats=two.log", *va[i + 2:]]


def _shutter(s: dict, fps: int, slow: float) -> list:
    """Motion blur like a film camera: three pictures are worked out between every two, and as many are mixed as the shutter was open."""
    if not s["shut"]:
        return []
    k = {90: "1 1", 180: "1 2 1", 270: "1 2 2 1", 360: "1 2 2 3"}[s["shut"]]
    n, r = len(k.split()), f"{fps * 1000}/1001" if slow > 1 else str(fps)
    return ["tpad=stop_mode=clone:stop=3", f"minterpolate=fps={fps * 4000}/{1001 if slow > 1 else 1000}:mi_mode=mci:mc_mode=aobmc:me_mode=bidir:vsbmc=1", f"tmix=frames={n}:weights='{k}'",
            f"select='eq(mod(n,4),{n - 1})'", f"setpts=N/({r})/TB", f"fps={r}"]


def _fields(s: dict) -> list:
    """Two half pictures in a frame, or film stretched over American television (2:3)."""
    return {"tff": ["interlace=scan=tff:lowpass=complex", "setfield=tff"], "bff": ["interlace=scan=bff:lowpass=complex", "setfield=bff"], "pull": ["telecine=first_field=top:pattern=23", "setfield=tff"]}.get(s["scan"], [])


def _convert(s: dict, pri: str, trc: str, mat: str, rng: str, pix: str) -> list:
    """The picture is drawn in Rec.709. With "conv" it is really turned into the output colours; without it only the tags are written."""
    if not s.get("conv") or (pri == "bt709" and trc in ("bt709", "unknown")):
        return [f"scale=out_color_matrix={'bt2020' if mat == 'bt2020nc' else 'bt709'}:out_range={rng}", f"format={pix}"]
    p = {"bt709": "709", "bt2020": "2020", "smpte432": "smpte432"}[pri]
    t = {"bt709": "709", "unknown": "709", "bt470m": "bt470m", "smpte2084": "smpte2084", "arib-std-b67": "arib-std-b67", "iec61966-2-1": "iec61966-2-1"}[trc]
    m = "2020_ncl" if mat == "bt2020nc" else "709"
    r = "full" if rng == "pc" else "limited"
    hdr = trc in ("smpte2084", "arib-std-b67")
    return ["scale=in_color_matrix=bt709:out_color_matrix=bt709", "format=gbrpf32le", "zscale=pin=709:tin=709:min=gbr:rin=full:p=709:t=linear:m=gbr:r=full" + (f":npl={s['white']}" if hdr else ""),
            f"zscale=pin=709:tin=linear:min=gbr:rin=full:p={p}:t={t}:m={m}:r={r}" + (f":npl={s['white']}" if hdr else "") + ":d=error_diffusion", f"format={pix}"]


def _size(pr: dict, s: dict) -> tuple[dict, list, int, int]:
    """The project in the shape it is drawn in, the filter that brings it to the asked size, and that size."""
    w, h = s["w"] or pr["w"], s["h"] or pr["h"]
    par = s.get("par") or 1
    if abs(par - 1) > 0.001:  # stored narrower (or wider) than it is shown
        view, vf, W, H = _size(pr, {**s, "w": round(w * par / 2) * 2 if s["w"] else 0, "h": s["h"], "par": 1})
        w = w if s["w"] else round(W / par / 2) * 2
        return view, [*vf, f"scale={w}:{H}:flags=lanczos"], w, H
    same = abs(w / h - pr["w"] / pr["h"]) < 0.004
    if same or s["scale"] == "fill":
        view = pr if same else {**pr, "w": round(1080 * max(1, w / h) / 2) * 2, "h": round(1080 * max(1, h / w) / 2) * 2}
        return view, [] if (view["w"], view["h"]) == (w, h) else [f"scale={w}:{h}:flags=lanczos"], w, h
    if s["scale"] == "stretch":
        return pr, [f"scale={w}:{h}:flags=lanczos"], w, h
    pad = "black@0" if s["alpha"] else "black"
    if s["scale"] == "fit":
        return pr, [f"scale={w}:{h}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos", f"pad={w}:{h}:(ow-iw)/2:(oh-ih)/2:{pad}"], w, h
    return pr, [f"crop='min(iw,{w})':'min(ih,{h})'", f"pad={w}:{h}:(ow-iw)/2:(oh-ih)/2:{pad}"], w, h


def _unique(d: Path, base: str, ext: str) -> Path:
    n, out = 1, d / f"{base}{ext}"
    while out.exists():  # a finished file is never replaced
        n += 1
        out = d / f"{base} ({n}){ext}"
    return out


def _render(pid: str, uid: str, admin: bool, j: dict) -> dict:
    s = spec(j["s"]) if "chunk" not in j["s"] else j["s"]  # a job from before this version
    pr = filled(studio.get(pid, uid, admin), s, uid, admin)
    s = resolved(s, pr)
    if not pr["clips"] and not pr["texts"] and not pr["overlays"] and not (pr["audio"] and not s["on"]):
        raise studio.Problem("Add a clip or some text first.")
    fps = s["fps"] or pr.get("fps") or 30  # "Same as Project" follows Project Settings
    slow = 1.001 if s["ntsc"] and fps in (24, 30, 60) else 1  # 23.976, 29.97 and 59.94: the same frames, a thousandth slower
    if s["scan"] == "pull":
        fps = 24
    elif s["scan"]:  # two half pictures for every frame: drawn at twice the rate
        fps = {25: 50, 30: 60}.get(fps, fps)
        if fps not in (50, 60):
            raise studio.Problem("Interlaced video needs 25, 30, 50 or 60 frames per second. For 24 choose 2:3 pulldown.")
    total = max(studio.duration(pr), 0.5)
    a, b = s["part"] or [0, total]
    a, b = max(0, a - s["hnd"] / fps), min(total, b + s["hnd"] / fps)
    if b - a < (0.008 if s["fmt"] == "seq" and s["on"] else 0.1):
        raise studio.Problem("This part is outside the film.")
    secs = b - a
    folder = studio_set.work(pr, uid, admin)
    shutil.rmtree(folder, ignore_errors=True)
    view, vf, w, h = _size(pr, s)
    if s["proxy"]:
        view = {**view, "useProxy": True}
    p = studio_set.full(uid)
    hw = ["-hwaccel", "auto"] if p["hwdec"] else []
    caps = [t for t in pr["texts"] if t.get("cap")] or []
    if s["srt"] != "burn":
        view = {**view, "texts": [t for t in view["texts"] if not t.get("cap")]}
    if s["alpha"]:
        view = {**view, "bg": "transparent"}
    if s["txl"]:  # textless: no titles, no captions
        view = {**view, "texts": []}
    studio.composition(view, folder, min(view["w"], view["h"]))
    look = health.wanted(pr)
    texts = health.beside(view, folder, [a, b]) if look and s["on"] else lambda: []
    d = folder_of(s, admin)
    d.mkdir(parents=True, exist_ok=True)
    base = s["name"] or _name(pr["name"]) or "video"
    if s["src"] and pr["clips"]:
        at = studio.clip_starts(pr["clips"])
        i = max((k for k, t in enumerate(at) if t <= a + s["hnd"] / fps + 0.01), default=0)
        base = _name(Path((studio.media().get(pr["clips"][i]["media"]) or {}).get("name", base)).stem) or base
    if s["uniq"]:
        u = time.strftime("%Y%m%d-%H%M%S") + "-" + j["id"][:3]
        base = f"{u}_{base}" if s["uniq"] == "prefix" else f"{base}_{u}"
    ext = D["containers"][s["fmt"]]["ext"] if s["on"] else D["sound"][s["ac"]]
    out = _unique(d, base, ext)
    seq, gif = s["on"] and s["fmt"] == "seq", s["on"] and s["fmt"] == "gif"
    studio._update(pid, status="running", pct=0, step="Getting ready", output=str(out), started=time.time(), error="", batch=None, peak=None, range=[a, b], opts={"fmt": s["fmt"], "fps": fps})

    seen = []  # the last seconds of drawing, for the speed

    def tell(pct, step):
        n, now = round(secs * fps * min(1, pct / 90)), time.time()
        seen[:] = [x for x in seen if now - x[0] < 6 and x[1] <= n] + [(now, n)] if step == "Drawing frames" else []
        rate = (n - seen[0][1]) / (now - seen[0][0]) if len(seen) > 1 and now - seen[0][0] > 0.8 else 0
        _job(pid, j["id"], pct=round(pct, 1), step=step, frame=n, fps=fps, frames=round(secs * fps), rate=round(rate, 1), use=studio_load.now())
        studio._update(pid, pct=round(pct, 1), step=step)

    made, note, used = [], "", ""
    can = studio_set.allowed(uid, encoders())
    tmp = folder / "out"
    tmp.mkdir(exist_ok=True)
    master = None
    if s["on"]:
        if s.get("burn"):
            m = studio.media()
            names = [[round(t, 4), round(t + (c["out"] - c["in"]) / c["speed"], 4), (m.get(c["media"]) or {}).get("name", "")] for t, c in zip(studio.clip_starts(pr["clips"]), pr["clips"])]
            studio_deliver.burn(folder / "index.html", s, view, fps, names, time.strftime("%Y-%m-%d"), bool(s["df"] and slow > 1 and fps in (30, 60)))
        if s["scr"]:
            studio_deliver.screener(folder / "index.html", s["scr"], view)
        ten = s["codec"] in ("prores", "dnxhr") or _ten(s)
        kind = "png" if seq else "mov" if s["alpha"] or ten else "mp4"
        master = tmp / ("frames" if seq else "master." + kind)
        big = max(1.0, min(w, h) / min(view["w"], view["h"]))  # a larger film is drawn larger, a smaller one is made smaller at the end
        args = ["--fps", str(fps), "--quality", "draft" if s["q"] == "draft" else "delivery" if kind == "mp4" else "looks", "--no-sound", *([] if can.get("h264", []) != ["cpu"] else ["--no-gpu"]), *(["--encoders", ",".join(can["h264"])] if can.get("h264") else []), *studio_set.workers(uid), *(["--scale", str(round(big, 6))] if big > 1 else []),
                *(["--format", kind] if kind != "mp4" else []), *(["--profile", "4444" if s["alpha"] else "hq"] if kind == "mov" else []), *(["--alpha"] if s["alpha"] else [])]
        log = folder / "render.log"

        done: dict = {}  # what the engine says at the end

        def draw(dst, x0, x1, lo, hi, cut):
            for again in (False, True):
                if pid in _halt:
                    raise _Stop
                with log.open("w", encoding="utf-8", errors="ignore") as f:
                    p = subprocess.Popen(studio.engine_cmd("render", folder, "-o", dst, *args, *(["--start", str(round(x0, 3)), "--end", str(round(x1, 3))] if cut else [])), stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                                         encoding="utf-8", errors="ignore", env=studio.engine_env(), creationflags=NO_WINDOW)
                    studio._renders[pid] = p
                    last = 0.0
                    for line in p.stdout:
                        f.write(line)
                        if line.startswith("@done"):
                            done.update(json.loads(line.split(" ", 1)[1]))
                        if line.startswith("@progress") and time.time() - last > 0.5:
                            last = time.time()
                            try:
                                x = json.loads(line.split(" ", 1)[1])
                                tell((lo + (hi - lo) * x.get("pct", 0) / 100) * 90, {"capture": "Drawing frames", "encode": "Encoding"}.get(x.get("code"), "Getting ready"))
                            except (ValueError, KeyError):
                                pass
                    code = p.wait()
                if pid in _halt or pid in studio._stopped:
                    raise _Stop
                if not code and dst.exists():
                    return
                said = "\n".join(l for l in log.read_text(encoding="utf-8", errors="ignore").splitlines() if l.strip() and not l.startswith("@"))
                if not again and _BRIEF.search(said):  # Windows was out of connections for a moment, or the drawing window was closed: once more
                    time.sleep(3)
                    continue
                raise RuntimeError(("The PC was too busy to draw the picture. Press Retry. " if _BRIEF.search(said) else "") + (" ".join(said.splitlines()[-3:])[-280:] or "The picture could not be rendered."))
        whole = not (a > 0.001 or b < total - 0.001)
        if not s["chunk"] or seq or secs < s["chunk"] * 1.5:
            args += ["--keep", str(PARTS / pid)]
            draw(master, a, b, 0, 1, not whole)
            if had := done.get("kept"):
                note = f"{had / fps:.0f} of {secs:.0f} seconds were kept from the export that was stopped."
        else:  # part after part; the ones a stopped export left behind are taken as they are
            n = max(2, int(secs / s["chunk"] + 0.5))
            at = [a + i * s["chunk"] for i in range(n)] + [b]
            keep = PARTS / pid / engine_keep.key(folder, [*args, round(a, 3), round(b, 3), s["chunk"]])
            keep.mkdir(parents=True, exist_ok=True)
            os.utime(keep)
            had = 0
            for i in range(n):
                f = keep / f"{i:04}.{kind}"
                lo, hi = (at[i] - a) / secs, (at[i + 1] - a) / secs
                if f.is_file():
                    had += 1
                    tell(hi * 90, "Drawing frames")
                    continue
                new = keep / f"new.{kind}"
                new.unlink(missing_ok=True)
                draw(new, at[i], at[i + 1], lo, hi, True)
                new.replace(f)
            (keep / "all.txt").write_text("".join(f"file '{i:04}.{kind}'\n" for i in range(n)), encoding="utf-8")
            _run(pid, ["-f", "concat", "-safe", "0", "-i", str(keep / "all.txt"), "-map", "0:v:0", "-c", "copy", str(master)])
            note = f"{had} of {n} parts were kept from the export that was stopped." if had else ""
    # the sound
    wavs, loud = [], {}
    if s["aon"]:
        plan = json.loads((folder / "plan.json").read_text(encoding="utf-8"))
        tracks = _sounds(plan, s) if plan["items"] else []
        if not tracks and not s["on"]:
            raise studio.Problem("This video has no sound to export.")
        for i, (lab, pl) in enumerate(tracks):
            tell(90 + 2 * i / len(tracks), "Mixing sound")
            f = tmp / f"a{i}.wav"
            l = studio_mix.render(folder, pl, a, b, f, ["-c:a", "pcm_f32le"])
            if i == 0:
                loud = l
                if s["norm"] and l.get("i", -99) > -70:
                    gain = s["norm"]["i"] - l["i"]
                    g = tmp / "a0n.wav"  # a plain gain, and a limiter that only acts above the peak asked for
                    _run(pid, ["-i", str(f), "-af", f"volume={gain:.2f}dB,aresample=192000,alimiter=limit={10 ** ((s['norm']['tp'] - 0.2) / 20):.5f}:attack=2:release=60:level=disabled:latency=1,aresample=48000", "-c:a", "pcm_f32le", str(g)])
                    f, loud = g, _loud(g) or l
            if slow > 1 or s["chn"] != 2:
                g = tmp / f"a{i}c.wav"
                _run(pid, ["-i", str(f), "-af", ",".join([*(["aresample=48000", "asetrate=47952", "aresample=48000"] if slow > 1 else []), *studio_deliver.speakers({"ch": s["chn"]}, [])[1:]]), "-c:a", "pcm_f32le", str(g)])
                f = g
            wavs.append((lab, f))
    # subtitles and chapters
    sub = None
    if s["srt"] in ("srt", "vtt", "embed") and caps:
        txt = _srt([{**t, "start": t["start"] * slow, "dur": t["dur"] * slow} for t in caps] if slow > 1 else caps, a * slow, b * slow, s["srt"] == "vtt")
        if txt:
            if s["srt"] == "embed":
                sub = tmp / "sub.srt"
                sub.write_text(txt, encoding="utf-8")
            else:
                f = _unique(d, out.stem, "." + s["srt"])
                f.write_text(txt, encoding="utf-8")
                made.append(str(f))
    elif s["srt"] in ("srt", "vtt", "embed"):
        note = "There are no captions in this film, so no subtitles were made."
    ch = chapters(pr.get("marks") or [], s["ch"], a, b) if s["ch"] else []
    ch = [(t * slow, n) for t, n in ch] if slow > 1 else ch
    secs *= slow
    amap = [["-map", f"{i + (1 if s['on'] else 0)}:a"] for i in range(len(wavs))]
    part = tmp / ("final" + ext)
    if seq:
        for q in master.glob("audio.*"):  # the renderer adds its own sound; the chosen one is written below
            q.unlink()
        studio_deliver.post(master, out, {"fmt": s["codec"], "alpha": s["alpha"], "premul": s["premul"]}, w, h, min(w, h) if vf else 0)
        for i, (_, f) in enumerate(wavs):
            shutil.copy2(f, out / f"audio{i + 1}.wav")
        one = list(out.iterdir())
        if len(one) == 1 and secs < 1.5 / fps:  # a single frame is a picture, not a folder
            pic = _unique(d, base, one[0].suffix)
            shutil.move(str(one[0]), pic)
            out.rmdir()
            out = pic
    elif gif:
        g = f"fps={min(fps, 15)},scale={'640:-2' if w >= h else '-2:640'}:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4"
        _run(pid, ["-i", str(master), "-an", "-filter_complex", ",".join([*vf, g]), "-loop", "0", str(part)], secs, lambda x: tell(92 + x * 7, "Encoding"))
    else:
        ins = [*([*(hw if master.suffix == ".mp4" else []), *(["-r", f"{fps * 1000}/1001"] if slow > 1 else []), "-i", str(master)] if s["on"] else []), *(x for _, f in wavs for x in ("-i", str(f)))]
        n = len(wavs) + (1 if s["on"] else 0)
        maps, tail = (["-map", "0:v:0"] if s["on"] else []), []
        if sub:
            ins += ["-i", str(sub)]
            tail += ["-map", f"{n}:0", "-c:s", D["containers"][s["fmt"]]["subs"], "-disposition:s:0", "default"]
            n += 1
        if ch and (not s["on"] or D["containers"][s["fmt"]]["chapters"]) and ext not in (".wav", ".flac"):
            (tmp / "ch.txt").write_text(_meta(ch, secs), encoding="utf-8")
            ins += ["-f", "ffmetadata", "-i", str(tmp / "ch.txt")]
            tail += ["-map_metadata", str(n), "-map_chapters", str(n)]
        k = 0
        if s["mono"] and wavs:
            fc = ";".join(f"[{amap[i][1]}]asplit[x{i}][y{i}];[x{i}]pan=mono|c0=c0[l{i}];[y{i}]pan=mono|c0=c1[r{i}]" for i in range(len(wavs)))
            maps = ["-filter_complex", fc, *maps]
            for i, (lab, _) in enumerate(wavs):
                maps += ["-map", f"[l{i}]", "-map", f"[r{i}]"]
                tail += [f"-metadata:s:a:{k}", f"title={lab} left", f"-metadata:s:a:{k + 1}", f"title={lab} right"]
                k += 2
        else:
            for i, (lab, _) in enumerate(wavs):
                maps += amap[i]
                tail += [f"-metadata:s:a:{i}", f"title={lab}"]
        if not s["on"] and ext in (".wav", ".mp3", ".flac", ".opus") and len(wavs) * (2 if s["mono"] else 1) > 1:  # one stream a file: several files
            for i, (lab, f) in enumerate(wavs):
                for c in ("left", "right") if s["mono"] else ("",):
                    o = _unique(d, f"{out.stem} - {_name(lab)}{' ' + c if c else ''}", ext)
                    _run(pid, ["-i", str(f), *(["-af", f"pan=mono|c0=c{0 if c == 'left' else 1}"] if c else []), *_acodec(s), str(o)])
                    made.append(str(o))
            return {"out": made[0], "files": made[1:], "loud": loud, "size": sum(Path(x).stat().st_size for x in made), **({"health": health.report(pr, Path(made[0]), [a, b])} if look else {})}
        full = s
        if s["mb"]:
            s, w2, h2 = squeezed(full, secs, w, h, fps, len(wavs) * (2 if s["mono"] else 1))
            vf = [*vf, *([f"scale={w2}:{h2}:flags=lanczos"] if (w2, h2) != (w, h) else [])]
        ac = [*_acodec(s)] if wavs else ["-an"]
        if s["note"]:  # which AI tools helped: a remark inside the file
            tail += ["-metadata", f"comment={s['note']}"]
        fast = ["-movflags", "+faststart"] if s["net"] and ext in (".mp4", ".mov", ".m4a") else []
        if s["on"]:
            pri, trc, mat = _tags(s)
            rng = "pc" if s["lv"] == "full" else "tv"
            alt = can.get(s["codec"], [])
            if s["scan"] or (s["rc"] == "2p" and s["codec"] == "h265") or (s["mb"] and LOSSY[s["codec"]][1]):  # only the CPU encoders can
                alt = [e for e in alt if e == "cpu"] or alt
            if s["enc"] == "auto" and _hdr10(s):  # the brightness of the master goes into the file
                alt = [*(e for e in alt if e == "cpu"), *(e for e in alt if e != "cpu")]
            want = [s["enc"]] if s["enc"] != "auto" else []
            soft = s["codec"] == "h264" and s["prof"] in ("high10",)
            tries = [None] if s["codec"] not in D["encoders"] else ["cpu"] if soft else [*(x for x in want if x in alt), *(x for x in alt if x not in want)]
            bad = ""
            for i, e in enumerate([x for x in tries or ["cpu"] for _ in range(4 if s["mb"] else 1)]):
                va, pix = _vcodec(s, e or "cpu")
                f = [*vf, *(["premultiply=inplace=1"] if s["alpha"] and s["premul"] else []), *_shutter(s, fps, slow), *_convert(s, pri, trc, mat, rng, pix), f"setsar={round(s['par'] * 10000)}/10000", f"setparams=color_primaries={pri}:color_trc={trc}:colorspace={mat}:range={rng}", *_fields(s)]
                tag = ["-color_primaries", pri, "-color_trc", trc, "-colorspace", mat, "-color_range", rng]
                if ext in (".mov", ".mxf") and (s["df"] or s.get("tc0")):
                    tag += ["-timecode", s.get("tc0", "00:00:00") + (";00" if s["df"] and slow > 1 and fps in (30, 60) else ":00")]
                two = s["rc"] == "2p" and s["kbps"] and (s["codec"] == "vp9" or (e == "cpu" and s["codec"] in ("h264", "h265")))
                try:
                    if two:  # the first pass only measures the picture
                        _run(pid, [*ins, "-map", "0:v:0", "-vf", ",".join(f), *_pass(va, s, 1), "-an", "-f", "null", "-"], secs, lambda x: tell(92 + x * 3, "Measuring"), cwd=tmp)
                    _run(pid, [*ins, *maps, "-vf", ",".join(f), *(_pass(va, s, 2) if two else va), *tag, *ac, *tail, *fast, *(["-t", f"{secs:.4f}"] if s["shut"] else []), "-max_muxing_queue_size", "1024", str(part)], secs, lambda x: tell(92 + x * 7, "Encoding"), cwd=tmp if two else None)
                    if s["mb"]:
                        z = part.stat().st_size
                        if z > s["mb"] * 1e6 and i % 4 < 3:  # over by a little: once more with that much less
                            s = {**s, "kbps": max(30, int(s["kbps"] * min(0.96, s["mb"] * 1e6 / z * 0.97)))}
                            continue
                        if z > s["mb"] * 1e6:
                            raise studio.Problem(f"This film does not fit into {s['mb']:g} MB. Choose a larger size or a shorter part.")
                        note = " ".join(x for x in (note, f"{w2} x {h2} at {s['kbps']} Kb/s, to stay under {s['mb']:g} MB.") if x)
                    used = e or ""
                    if s["enc"] not in ("auto", e) and e and not s["mb"]:
                        note = f"{D['encoderNames'][s['enc']]} cannot make this file here; {D['encoderNames'][e]} was used."
                    bad = ""
                    break
                except RuntimeError as x:
                    bad = str(x)
            if bad:
                raise RuntimeError(bad)
        else:
            _run(pid, [*ins, *maps, *ac, *tail, *fast, str(part)], secs, lambda x: tell(92 + x * 7, "Encoding"))
    if not seq:
        if not part.exists() or not part.stat().st_size:
            raise RuntimeError("The file came out empty.")
        out = _unique(d, base, ext)
        shutil.move(str(part), out)
    made += _site(s, pr, out, ch, a)
    if s["cov"] and s["on"] and not out.is_dir() and pr.get("cover") is not None:
        made += _still(out, min(max(0, pr["cover"] - a), max(0, secs - 0.1)), min(w, h))
    shutil.rmtree(tmp, ignore_errors=True)
    engine_keep.prune(PARTS)
    if s["on"] and s["chunk"] and not seq:
        shutil.rmtree(keep, ignore_errors=True) if secs >= s["chunk"] * 1.5 else None
    size = sum(x.stat().st_size for x in out.rglob("*") if x.is_file()) if out.is_dir() else out.stat().st_size
    good = {}
    if look:
        studio._update(pid, pct=99, step="Checking the film")
        good = {"health": health.report(view, out, [a, b], bool(s.get("alpha")), texts())}
    return {"out": str(out), "files": made, "loud": loud, "size": size, **({"note": note} if note else {}), **({"by": D["encoderNames"][used]} if used else {}), **good}


def _still(out: Path, at: float, short: int) -> list:
    """One frame of the finished video as a picture beside it."""
    f = _unique(out.parent, f"{out.stem} - cover", ".jpg")
    subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{at:.3f}", "-i", str(out), "-frames:v", "1", "-vf", f"scale='if(gt(iw,ih),-2,{short})':'if(gt(iw,ih),{short},-2)'", "-q:v", "2", str(f)], capture_output=True, creationflags=NO_WINDOW, timeout=120)
    return [str(f)] if f.exists() else []


def _site(s: dict, pr: dict, out: Path, ch: list, a: float) -> list:
    """What an upload page asks for, saved beside the video: the text with its chapters, and a cover picture."""
    m, made = s.get("meta") or {}, []
    if not s["site"] or not s["on"] or out.is_dir():
        return made
    t = lambda x: f"{int(x) // 3600}:{int(x) // 60 % 60:02d}:{int(x) % 60:02d}" if x >= 3600 else f"{int(x) // 60}:{int(x) % 60:02d}"  # noqa: E731
    text = "\n\n".join(x for x in (m.get("title"), m.get("description") or m.get("caption"), "\n".join(f"{t(c)} {n}" for c, n in ch)) if x)
    if text:
        f = _unique(out.parent, f"{out.stem} - {s['site']} text", ".txt")
        f.write_text(text + "\n", encoding="utf-8")
        made.append(str(f))
    at = str(m.get("thumb") or "")
    if s["site"] == "youtube" and re.fullmatch(r"\d+(\.\d+)?", at):
        made += _still(out, max(0, float(at) - a), 720)
    return made


def reveal(pid: str, uid: str, admin: bool, jid: str) -> None:
    j = next((x for x in queue(pid, uid, admin) if x["id"] == jid), None)
    p = Path((j or {}).get("out") or "")
    if not j or not j.get("out") or not p.exists():
        raise studio.Problem("The file is no longer there.")
    studio.show_file(p)
