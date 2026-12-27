"""The Production menu of the Video Studio: what a project remembers about its making (stage, notes, dates, credits, script),
and the work around a film: the quality scan, effect plates, copies in other formats, the archive, sync tones, and bridges to
programs that Fulato Studio does not contain itself (cinema packages, camera RAW, Dolby Vision, AAF).

Everything runs on this PC with FFmpeg. A bridge only ever starts one of the known programs below, never a command a page sends."""
from __future__ import annotations

import base64
import csv
import hashlib
import io
import json
import re
import secrets
import shutil
import subprocess
import threading
import time
from pathlib import Path

from . import sandbox, studio, studio_ai, studio_deliver, studio_media

NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
Problem, _num = studio.Problem, studio._num
# what the project field `prod` may hold; the texts are only shown, never run
KEYS = ("stage", "lock", "ver", "snaps", "notes", "miles", "round", "rounds", "secs", "client", "scope", "credits", "roll", "script", "bp", "target",
        "eye", "aitag", "lang", "roles", "backup", "screener", "ai", "check", "ab", "pal", "rights", "tele", "spk", "tpl", "thumb", "board")
LOCKS = studio.DATA / "locks.json"
_open: set[tuple[str, str]] = set()  # (account, project) pairs whose password was typed since Fulato Studio started
_tries: dict[str, list[float]] = {}


def _walk(v, depth: int = 0):
    """Plain data only, of a sane size."""
    if isinstance(v, bool) or v is None:
        return v
    if isinstance(v, (int, float)):
        return round(v, 4) if v == v and abs(v) < 1e12 else 0
    if isinstance(v, str):
        return re.sub(r"[\x00-\x08\x0b-\x1f]+", " ", v)[:4000]
    if depth > 6:
        return None
    if isinstance(v, list):
        return [_walk(x, depth + 1) for x in v[:5000]]
    if isinstance(v, dict):
        return {str(k)[:60]: _walk(x, depth + 1) for k, x in list(v.items())[:2000]}
    return None


def clean(v) -> dict:
    """What a project keeps about its making. Too much of it (over 2 MB) is refused rather than cut in half."""
    if not isinstance(v, dict):
        return {}
    out = {k: _walk(v[k]) for k in KEYS if v.get(k) not in (None, "", [], {}, False, 0)}
    if len(json.dumps(out)) > 2_000_000:
        raise Problem("The script and notes of this project are too long to save.")
    return out


# ── a project with a password ────────────────────────────────────────────────
def locked(pid: str, uid: str) -> bool:
    return pid in (studio._read(LOCKS) or {}) and (uid, pid) not in _open


def lock_state(pid: str) -> bool:
    return pid in (studio._read(LOCKS) or {})


def set_lock(pid: str, uid: str, admin: bool, password: str) -> dict:
    """Puts a password on a project. Only its hash is kept; nobody, not even the owner of this PC, can read it back."""
    from . import accounts
    studio.get(pid, uid, admin)
    if len(password) < 6:
        raise Problem("Use at least 6 characters.")
    salt, h = accounts._hash(password)
    with studio._lock:
        l = studio._read(LOCKS) or {}
        l[pid] = {"salt": salt, "hash": h}
        LOCKS.parent.mkdir(parents=True, exist_ok=True)
        studio._write(LOCKS, l)
    _open.add((uid, pid))
    return {"locked": True}


def unlock(pid: str, uid: str, password: str, off: bool = False) -> dict:
    from . import accounts
    l = studio._read(LOCKS) or {}
    if pid not in l:
        return {"locked": False}
    now = time.time()
    t = _tries[f"{uid}:{pid}"] = [x for x in _tries.get(f"{uid}:{pid}", []) if now - x < 300]
    if len(t) >= 8:
        raise Problem("Too many wrong passwords. Wait five minutes.")
    if not accounts._check(password, l[pid]["salt"], l[pid]["hash"]):
        t.append(now)
        raise Problem("This is not the password of the project.")
    t.clear()
    _open.add((uid, pid))
    if off:
        with studio._lock:
            l = studio._read(LOCKS) or {}
            l.pop(pid, None)
            studio._write(LOCKS, l)
    return {"locked": not off}


def forget(pid: str) -> None:
    """A deleted project takes its password with it."""
    with studio._lock:
        l = studio._read(LOCKS) or {}
        if l.pop(pid, None):
            studio._write(LOCKS, l)


# ── who else has the project open ────────────────────────────────────────────
_here: dict[str, dict[str, dict]] = {}  # project -> window -> who, when it last asked, how often it saved and when that was
_here_lock = threading.Lock()


def here(pid: str, uid: str, admin: bool, win: str, saves: int, loads: int = 0, bye: bool = False) -> dict:
    """The other windows with this project, and whether one of them saved after this one did."""
    from . import accounts
    studio.get(pid, uid, admin)
    if not re.fullmatch(r"[a-z0-9]{4,16}", win or ""):
        raise Problem("Unknown window.")
    now = time.time()
    with _here_lock:
        l = _here[pid] = {k: x for k, x in _here.get(pid, {}).items() if now - x["at"] < 90}
        if bye:
            l.pop(win, None)
            if not l:
                _here.pop(pid, None)
            return {"others": [], "newer": ""}
        if win not in l and len(l) >= 50:
            raise Problem("Too many windows.")
        mine = l.setdefault(win, {"uid": uid, "n": saves, "loads": loads, "wrote": now if saves else 0, "knows": now, "at": now})
        if saves > mine["n"]:
            mine["wrote"] = mine["knows"] = now
        if loads != mine["loads"]:  # this window has just read the project again
            mine["knows"] = now
        mine.update(n=saves, loads=loads, at=now, uid=uid)
        rest = [dict(x) for k, x in l.items() if k != win]
        late = max((x for x in rest if x["wrote"] > mine["knows"]), key=lambda x: x["wrote"], default=None)

    def name(u: str) -> str:
        try:
            return str((accounts._find(accounts.users(), uid=u) or {}).get("first") or "") or "Someone"
        except Exception:
            return "Someone"
    return {"others": [{"name": name(x["uid"]), "same": x["uid"] == uid} for x in rest], "newer": name(late["uid"]) if late else ""}


# ── programs Fulato Studio can hand work to when they are installed ─────────────────
TOOLS = {
    "dcp": {"name": "DCP-o-matic", "what": "Cinema package (DCP)", "need": "DCP-o-matic 2 (free, dcpomatic.com)", "exe": ("dcpomatic2_create", "dcpomatic2_cli"), "dirs": ("DCP-o-matic 2/bin",)},
    "imf": {"name": "asdcplib", "what": "Streaming package (IMF)", "need": "asdcplib tools with as-02-wrap (free)", "exe": ("as-02-wrap",), "dirs": ("asdcplib/bin",)},
    "braw": {"name": "Blackmagic RAW", "what": "BRAW video", "need": "braw-decode (free) with the Blackmagic RAW SDK", "exe": ("braw-decode",), "dirs": ("braw-decode",)},
    "red": {"name": "REDCINE-X PRO", "what": "R3D video", "need": "REDline, part of REDCINE-X PRO (free from RED)", "exe": ("REDline",), "dirs": ("REDCINE-X PRO 64-bit", "REDCINE-X PRO")},
    "arri": {"name": "ARRI Reference Tool", "what": "ARRIRAW video", "need": "art-cmd, part of the ARRI Reference Tool (free from ARRI)", "exe": ("art-cmd",), "dirs": ("ARRI/ART-CMD", "art-cmd/bin")},
    "dovi": {"name": "dovi_tool", "what": "Dolby Vision metadata", "need": "dovi_tool (free) and an RPU file from a Dolby Vision grade", "exe": ("dovi_tool",), "dirs": ("dovi_tool",)},
    "hdr10p": {"name": "hdr10plus_tool", "what": "HDR10+ metadata", "need": "hdr10plus_tool (free) and a JSON file from an HDR10+ grade", "exe": ("hdr10plus_tool",), "dirs": ("hdr10plus_tool",)},
    "aaf": {"name": "pyaaf2", "what": "AAF for Avid and Pro Tools", "need": "the Python package pyaaf2 (free) in Fulato Studio's .venv folder", "exe": (), "dirs": ()},
}
RAW_EXT = {".braw": "braw", ".r3d": "red", ".ari": "arri", ".arx": "arri"}


def tool(k: str) -> list[str]:
    """Where a known program is, or an empty list."""
    t = TOOLS[k]
    if k == "aaf":
        from importlib.util import find_spec
        return ["pyaaf2"] if find_spec("aaf2") else []
    out = []
    for e in t["exe"]:
        p = shutil.which(e)
        for base in (studio.DATA / "tools", Path("C:/Program Files"), Path("C:/Program Files (x86)")):
            for d in t["dirs"]:
                f = base / d / f"{e}.exe"
                if not p and f.is_file():
                    p = str(f)
        if not p:
            return []
        out.append(p)
    return out


def tools() -> list[dict]:
    return [{"id": k, "name": t["name"], "what": t["what"], "need": t["need"], "ready": bool(tool(k))} for k, t in TOOLS.items()]


# ── the state of this PC while working ───────────────────────────────────────
_last: dict = {}


def monitor() -> dict:
    import psutil
    now, d = time.time(), psutil.disk_io_counters()
    m = psutil.virtual_memory()
    was = _last.get("disk")
    _last["disk"] = (now, d.read_bytes, d.write_bytes) if d else None
    secs = now - was[0] if was else 0
    out = {"cpu": psutil.cpu_percent(None), "ram": m.percent, "ramUsed": round((m.total - m.available) / 1024 ** 3, 1), "ramAll": round(m.total / 1024 ** 3, 1),
           "read": round((d.read_bytes - was[1]) / secs / 1e6, 1) if was and secs > 0.2 else 0, "write": round((d.write_bytes - was[2]) / secs / 1e6, 1) if was and secs > 0.2 else 0, "gpu": None}
    if shutil.which("nvidia-smi") and now - _last.get("gpuBad", 0) > 300:
        try:
            r = subprocess.run(["nvidia-smi", "--query-gpu=utilization.gpu,memory.used,memory.total,utilization.encoder,utilization.decoder", "--format=csv,noheader,nounits"],
                               capture_output=True, text=True, timeout=4, creationflags=NO_WINDOW).stdout.splitlines()[0].split(",")
            n = [float(x) if re.fullmatch(r"\s*[\d.]+\s*", x) else 0 for x in r]
            out["gpu"] = {"use": n[0], "used": round(n[1] / 1024, 1), "all": round(n[2] / 1024, 1), "enc": n[3], "dec": n[4]}
        except Exception:
            _last["gpuBad"] = now
    return out


# ── folders for a new production ─────────────────────────────────────────────
FOLDERS = ["01_Project", "02_Footage/Day_01/A_Cam", "02_Footage/Day_01/B_Cam", "02_Footage/Day_01/Sound", "03_Proxies", "04_Audio/Dialogue", "04_Audio/Music", "04_Audio/SFX", "05_Graphics/Titles", "05_Graphics/Stills",
           "06_VFX/Plates", "06_VFX/Renders", "07_Color/LUTs", "07_Color/Stills", "08_Exports/Review", "08_Exports/Masters", "09_Documents/Script", "09_Documents/Releases", "10_Archive"]


def _safe(s: str, n: int = 80) -> str:
    return re.sub(r'[<>:"/\\|?*\x00-\x1f]+', "", str(s or "")).strip(" .")[:n]


def folders(base: str, name: str, admin: bool) -> dict:
    if not admin:
        raise Problem("Only the owner of this PC can make folders on it.")
    from . import studio_set
    root = studio_set.folder(base) / (_safe(name) or "New production")
    new = [d for d in FOLDERS if not (root / d).is_dir()]
    for d in new:
        (root / d).mkdir(parents=True, exist_ok=True)
    return {"folder": str(root), "made": len(new), "all": len(FOLDERS)}


# ── running FFmpeg for one job ───────────────────────────────────────────────
def _ff(j: dict, args: list, secs: float = 0, a: float = 0, b: float = 100, cwd=None) -> None:
    """One FFmpeg run that shows its progress between a and b percent and stops when asked to."""
    p = subprocess.Popen(["ffmpeg", "-v", "error", "-nostdin", "-y", "-progress", "pipe:1", *args], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8", errors="ignore", creationflags=NO_WINDOW, cwd=cwd)
    said: list[str] = []
    t = threading.Thread(target=lambda: said.extend(p.stderr), daemon=True)
    t.start()
    for line in p.stdout:
        if j.get("stop"):
            sandbox.kill(p)
            break
        if secs and line.startswith("out_time_us=") and line[12:].strip().isdigit():
            j["pct"] = round(a + (b - a) * min(1, int(line[12:]) / 1e6 / secs), 1)
    p.wait()
    t.join(2)
    if j.get("stop"):
        raise Problem("Stopped.")
    if p.returncode:
        raise Problem(" ".join("".join(said).split())[-240:] or "FFmpeg could not do this.")


def _new_dir(name: str) -> Path:
    out, n = studio.OUT_DIR / name, 1
    while out.exists():
        n += 1
        out = studio.OUT_DIR / f"{name} {n}"
    out.mkdir(parents=True)
    return out


def _tc(t: float, fps: float) -> str:
    n = max(0, round(t * fps))
    r = max(1, round(fps))
    s = n // r
    return f"{s // 3600:02d}:{s // 60 % 60:02d}:{s % 60:02d}:{n % r:02d}"


def _csv(p: Path, rows: list[list]) -> None:
    b = io.StringIO()
    w = csv.writer(b)
    for r in rows:  # a cell that starts like a formula is written as text
        w.writerow([f"'{x}" if isinstance(x, str) and x[:1] in "=+-@" else x for x in r])
    p.write_text("\ufeff" + b.getvalue(), encoding="utf-8", newline="")


# ── the quality scan ─────────────────────────────────────────────────────────
def _find(rx: str, said: str) -> list:
    return [[float(x) for x in m.groups()] for m in re.finditer(rx, said)]


def scan_file(path: str, a: float, d: float, video: bool, audio: bool) -> list[dict]:
    """Looks through one part of a file. Times count from the start of that part."""
    out: list[dict] = []
    if video:
        r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-ss", f"{a:.3f}", "-t", f"{d:.3f}", "-i", path, "-an", "-vf",
                            "scale=480:-2,blackdetect=d=0.02:pic_th=0.985:pix_th=0.05,freezedetect=n=0.0004:d=0.4,cropdetect=limit=0.06:round=2:reset=0,signalstats,metadata=print:file=-:key=lavfi.signalstats.BRNG", "-f", "null", "-"],
                           capture_output=True, text=True, encoding="utf-8", errors="ignore", creationflags=NO_WINDOW, timeout=7200)
        e = r.stderr
        for s, x, n in _find(r"black_start:([\d.]+) black_end:([\d.]+) black_duration:([\d.]+)", e):
            out.append({"k": "black", "t": s, "d": n})
        st = _find(r"freeze_start: ([\d.]+)", e)
        du = _find(r"freeze_duration: ([\d.]+)", e)
        dark = [(x["t"] - 0.05, x["t"] + x["d"] + 0.05) for x in out]
        for i, (s,) in enumerate(st):  # a frozen black picture is already reported as black
            n = du[i][0] if i < len(du) else max(0.0, d - s)
            if not any(p <= s and s + n <= q for p, q in dark):
                out.append({"k": "freeze", "t": s, "d": n})
        c = re.findall(r"crop=(\d+):(\d+):(\d+):(\d+)", e)
        size = re.search(r"Video:.*? (\d{2,5})x(\d{2,5})", e)
        if c and size:
            w, h, sw = int(c[-1][0]), int(c[-1][1]), 480
            sh = 480 * int(size[2]) / int(size[1])
            if w > 40 and h > 40 and (w < sw * 0.97 or h < sh * 0.97):
                out.append({"k": "bars", "t": 0, "d": d, "v": [round(w / sw, 3), round(h / sh, 3)]})
        t, bad, peak = 0.0, None, 0.0
        for line in r.stdout.splitlines():
            if m := re.search(r"pts_time:([\d.]+)", line):
                t = float(m[1])
            elif m := re.search(r"BRNG=([\d.]+)", line):
                v = float(m[1])
                if v > 0.02:
                    bad, peak = t if bad is None else bad, max(peak, v)
                elif bad is not None:
                    out.append({"k": "range", "t": bad, "d": max(0.04, t - bad), "v": round(peak * 100, 1)})
                    bad, peak = None, 0.0
        if bad is not None:
            out.append({"k": "range", "t": bad, "d": max(0.04, d - bad), "v": round(peak * 100, 1)})
    if audio:
        import numpy as np
        raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{a:.3f}", "-t", f"{min(d, 3600):.3f}", "-i", path, "-vn", "-ac", "1", "-ar", "48000", "-f", "f32le", "-"], capture_output=True, creationflags=NO_WINDOW, timeout=3600).stdout
        x = np.frombuffer(raw[: len(raw) // 4 * 4], dtype=np.float32)
        out += sound_faults(x, 48000)
    return out


def sound_faults(x, sr: int) -> list[dict]:
    """Clipped tops (three or more samples pressed flat against full scale) and clicks (one sudden jump in quieter sound)."""
    import numpy as np
    out: list[dict] = []
    if len(x) < sr // 20:
        return out

    def groups(at, gap, k):
        if len(at):
            cut = np.flatnonzero(np.diff(at) > gap)
            for s, e in zip(np.r_[0, cut + 1], np.r_[cut, len(at) - 1]):
                out.append({"k": k, "t": round(float(at[s]) / sr, 3), "d": round(max(0.02, float(at[e] - at[s]) / sr), 3)})
    hot = np.abs(x) >= 0.995
    run = hot[:-2] & hot[1:-1] & hot[2:]
    groups(np.flatnonzero(run), sr // 4, "clip")
    y = np.abs(np.diff(x, 2))  # a click is a corner in the wave: its second difference stands far above the rest around it
    n = sr // 50
    m = len(y) // n
    if m > 3:
        lev = np.sqrt((y[: m * n].reshape(m, n) ** 2).mean(1))
        near = np.maximum(np.median(np.stack([np.roll(lev, s) for s in (-3, -2, -1, 1, 2, 3)]), 0), 1e-4)
        top = y[: m * n].reshape(m, n)
        big = top.max(1)
        many = (top > big[:, None] * 0.35).sum(1)  # a drum hit has many big samples, a click only a few
        at = np.flatnonzero((big > near * 28) & (big > 0.12) & (many <= 6))
        groups(at * n + top[at].argmax(1) if len(at) else at, sr // 10, "click")
    return out


def scan(pid: str, uid: str, admin: bool) -> dict:
    """The picture and the sound of every clip, at the places the film uses. The page adds what it knows about the cut itself."""
    pr, m = studio.get(pid, uid, admin), studio.media()
    parts = [(c, t, c["in"], c["out"] - c["in"], c["speed"], c["volume"] > 0, "clip") for c, t in zip(pr["clips"], studio.clip_starts(pr["clips"])) if not c.get("off")]
    parts += [(o, o["start"], o["in"], o["dur"], 1, o.get("volume", 0) > 0, "overlay") for o in pr["overlays"] if not o.get("off")]
    parts += [(a, a["start"], a["in"], a["out"] - a["in"], 1, a["volume"] > 0, "audio") for a in pr["audio"] if not a.get("off")]

    def work(j):
        out, tot = [], sum(x[3] for x in parts) or 1
        done = 0.0
        for x, at, a, d, sp, loud, kind in parts:
            if j["stop"]:
                break
            it = m.get(x["media"]) or {}
            j.update(step=str(it.get("name", ""))[:60], pct=round(done * 100 / tot, 1))
            done += d
            if not it or not Path(it["path"]).is_file() or it["kind"] == "image":
                continue
            for f in scan_file(it["path"], a, d, it["kind"] == "video", loud and (it["kind"] == "audio" or bool(it.get("has_audio")))):
                out.append({**f, "t": round(at + f["t"] / sp, 3), "d": round(f["d"] / sp, 3), "id": x["id"], "kind": kind, "name": it.get("name", "")})
        if not j["stop"]:
            from . import ai_tools, lint
            try:
                j.update(step="Titles, fonts and scenes", pct=90)
                for f in lint.film(pr, lambda p, ts: ai_tools._shots(p, ts, 540), files=False):
                    if f["rule"] in ("missing-file", "missing-id") and "scene" not in f:
                        continue  # the page says this all the time
                    out.append({"k": "lint", "t": f.get("at") or 0, "d": 0, "id": f.get("id") or "", **f})
            except (Problem, ai_tools.Problem, RuntimeError, OSError) as e:
                out.append({"k": "lint", "t": 0, "d": 0, "level": "note", "rule": "code", "what": f"The titles and scenes could not be checked: {str(e)[:200]}"})
        return {"found": sorted(out, key=lambda q: q["t"])[:2000]}
    if not parts:
        raise Problem("There is nothing on the timeline yet.")
    return studio_media._start(uid, "scan", work)


def scan_export(pid: str, jid: str, uid: str, admin: bool, want: dict) -> dict:
    """A finished file of this project: picture, sound, loudness, length, and whether sound and picture are equally long."""
    from . import studio_render
    j0 = next((x for x in studio_render.queue(pid, uid, admin) if x["id"] == jid and x.get("out")), None)
    f = Path(j0["out"]) if j0 else None
    if not f or not f.is_file():
        raise Problem("This file is no longer there.")

    def work(j):
        j.update(step=f.name[:60], pct=5)
        q = json.loads(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=codec_type,duration,width,height,r_frame_rate,start_time:format=duration", "-of", "json", str(f)], capture_output=True, text=True, creationflags=NO_WINDOW).stdout or "{}")
        s = {x["codec_type"]: x for x in reversed(q.get("streams") or [])}
        v, a, d = s.get("video"), s.get("audio"), float((q.get("format") or {}).get("duration") or 0)
        out = scan_file(str(f), 0, d, bool(v), bool(a)) if d else []
        j.update(pct=70)
        if v and a and v.get("duration") and a.get("duration"):
            gap = float(a["duration"]) - float(v["duration"])
            if abs(gap) > 0.08:
                out.append({"k": "av", "t": max(0, d - 1), "d": 0, "v": round(gap, 3)})
        l = studio_render._loud(f) if a else {}
        if l and want.get("tp") is not None and l["tp"] > _num(want["tp"], -20, 3, -1) + 0.1:
            out.append({"k": "peak", "t": 0, "d": d, "v": l["tp"]})
        if l and want.get("i") is not None and abs(l["i"] - _num(want["i"], -60, 0, -14)) > 1:
            out.append({"k": "loud", "t": 0, "d": d, "v": l["i"]})
        return {"found": sorted(out, key=lambda q: q["t"])[:2000], "file": f.name, "dur": d, "loud": l, "size": [v.get("width"), v.get("height")] if v else None}
    return studio_media._start(uid, "scan", work)


# ── plates for visual effects ────────────────────────────────────────────────
PLATE = {"prores4444": (".mov", ["-c:v", "prores_ks", "-profile:v", "4", "-vendor", "apl0", "-pix_fmt", "yuv444p10le"]), "proreshq": (".mov", ["-c:v", "prores_ks", "-profile:v", "3", "-vendor", "apl0", "-pix_fmt", "yuv422p10le"]),
         "dpx": ("", ["-c:v", "dpx", "-pix_fmt", "gbrp10be"]), "exr": ("", ["-c:v", "exr", "-pix_fmt", "gbrpf32le", "-compression", "zip16"])}


def plates(pid: str, uid: str, admin: bool, v: dict) -> dict:
    """The untouched pictures of chosen clips with extra frames at both ends, a small reference film and a count sheet."""
    pr, m = studio.get(pid, uid, admin), studio.media()
    fmt = v.get("fmt") if v.get("fmt") in PLATE else "prores4444"
    h, pre = int(_num(v.get("handles"), 0, 120, 8)), _safe(v.get("prefix"), 20) or "VFX"
    want, fps = set(map(str, v.get("ids") or [])), float(pr.get("fps") or 30)
    l = [(c, t) for c, t in zip(pr["clips"], studio.clip_starts(pr["clips"])) if c["id"] in want and m.get(c["media"], {}).get("kind") == "video" and Path(m[c["media"]]["path"]).is_file()]
    notes = v.get("notes") if isinstance(v.get("notes"), dict) else {}
    if not l:
        raise Problem("Choose at least one video clip.")

    def work(j):
        out = _new_dir(f"{_safe(pr['name']) or 'video'} VFX plates")
        rows = [["Shot ID", "Clip", "Reel", "Source in", "Source out", "Handle in", "Handle out", "Record in", "Record out", "Frames", "With handles", "Frame rate", "Size", "Speed", "Files", "Notes"]]
        for i, (c, at) in enumerate(l):
            it, sid = m[c["media"]], f"{pre}_{(i + 1) * 10:04d}"
            f = studio._fps(Path(it["path"])) or fps
            a, b = max(0.0, c["in"] - h / f), min(it["duration"], c["out"] + h / f)
            ext, enc = PLATE[fmt]
            if ext:
                target = str(out / f"{sid}_plate_v001{ext}")
            else:
                (out / f"{sid}_plate_v001").mkdir()
                target = str(out / f"{sid}_plate_v001" / f"{sid}_plate_v001.%07d.{fmt}")
                enc = [*enc, "-start_number", "1001"]
            j.update(step=sid, pct=round(i * 100 / len(l), 1))
            _ff(j, ["-ss", f"{a:.4f}", "-t", f"{b - a:.4f}", "-i", it["path"], "-map", "0:v:0", "-an", *enc, target], b - a, i * 100 / len(l), (i + 0.8) * 100 / len(l))
            _ff(j, ["-ss", f"{a:.4f}", "-t", f"{b - a:.4f}", "-i", it["path"], "-map", "0:v:0", "-map", "0:a:0?", "-vf", "scale='min(1280,iw)':-2", "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p", "-c:a", "aac", str(out / f"{sid}_ref.mp4")])
            n = round((c["out"] - c["in"]) * f)
            rows.append([sid, it["name"], _safe(str(notes.get(c["media"] + ":reel") or ""), 40) or Path(it["name"]).stem[:32], _tc(c["in"], f), _tc(c["out"], f), round((c["in"] - a) * f), round((b - c["out"]) * f), _tc(at, fps), _tc(at + (c["out"] - c["in"]) / c["speed"], fps),
                         n, round((b - a) * f), round(f, 3), f"{it['w']}x{it['h']}", f"{round(c['speed'] * 100)}%", Path(target).name if ext else f"{sid}_plate_v001/", str(notes.get(c["id"]) or "")[:300]])
        _csv(out / "count sheet.csv", rows)
        return {"folder": str(out) if admin else out.name, "n": len(l)}
    return studio_media._start(uid, "plates", work)


# ── copies in other formats ──────────────────────────────────────────────────
COPY = {
    "h264": ("H.264 MP4", ".mp4", ["-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart"]),
    "h265": ("H.265 MP4", ".mp4", ["-c:v", "libx265", "-preset", "medium", "-crf", "21", "-tag:v", "hvc1", "-pix_fmt", "yuv420p", "-x265-params", "log-level=error", "-c:a", "aac", "-b:a", "256k"]),
    "small": ("H.264 720p, small", ".mp4", ["-vf", "scale=-2:'min(720,ih)'", "-c:v", "libx264", "-preset", "veryfast", "-crf", "25", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart"]),
    "prores": ("ProRes 422", ".mov", ["-c:v", "prores_ks", "-profile:v", "2", "-vendor", "apl0", "-pix_fmt", "yuv422p10le", "-c:a", "pcm_s24le"]),
    "proreshq": ("ProRes 422 HQ", ".mov", ["-c:v", "prores_ks", "-profile:v", "3", "-vendor", "apl0", "-pix_fmt", "yuv422p10le", "-c:a", "pcm_s24le"]),
    "prores4444": ("ProRes 4444", ".mov", ["-c:v", "prores_ks", "-profile:v", "4", "-vendor", "apl0", "-pix_fmt", "yuva444p10le", "-c:a", "pcm_s24le"]),
    "dnxhr": ("DNxHR HQ", ".mov", ["-c:v", "dnxhd", "-profile:v", "dnxhr_hq", "-pix_fmt", "yuv422p", "-c:a", "pcm_s24le"]),
    "dnxhqx": ("DNxHR HQX MXF", ".mxf", ["-c:v", "dnxhd", "-profile:v", "dnxhr_hqx", "-pix_fmt", "yuv422p10le", "-c:a", "pcm_s24le", "-ar", "48000"]),
    "wav": ("WAV sound, 48 kHz 24-bit", ".wav", ["-vn", "-c:a", "pcm_s24le", "-ar", "48000"]),
    "mp3": ("MP3 sound", ".mp3", ["-vn", "-c:a", "libmp3lame", "-b:a", "320k"]),
}


def transcode(ids: list, fmt: str, add: bool, uid: str, admin: bool) -> dict:
    m = studio.media()
    l = [m[i] for i in dict.fromkeys(map(str, ids)) if i in m and studio.may_use(i, uid, admin) and Path(m[i]["path"]).is_file() and m[i]["kind"] != "image"]
    if fmt not in COPY:
        raise Problem("Unknown format.")
    name, ext, args = COPY[fmt]
    if ext in (".wav", ".mp3"):
        l = [x for x in l if x["kind"] == "audio" or x.get("has_audio")]
    else:
        l = [x for x in l if x["kind"] == "video"]
    if not l:
        raise Problem("Choose files that fit this format.")

    def work(j):
        out, made, bad = _new_dir(f"Converted {name.split(',')[0]}"), [], []
        for i, it in enumerate(l):
            f = out / f"{_safe(Path(it['name']).stem) or 'file'}{ext}"
            k = 1
            while f.exists():
                k += 1
                f = out / f"{_safe(Path(it['name']).stem) or 'file'} {k}{ext}"
            j.update(step=f"{i + 1} / {len(l)}: {it['name']}"[:70])
            try:
                _ff(j, ["-i", it["path"], "-map", "0:v:0?", "-map", "0:a?", *args, str(f)], it["duration"], i * 100 / len(l), (i + 1) * 100 / len(l))
                made.append(f)
            except Problem as e:
                if j["stop"]:
                    f.unlink(missing_ok=True)
                    raise
                bad.append(f"{it['name']}: {e}")
        if not made:
            raise Problem(bad[0][:280])
        new = [studio.add_media(f, uid)["id"] for f in made] if add else []
        return {"folder": str(out) if admin else out.name, "n": len(made), "bad": bad, "added": new}
    return studio_media._start(uid, "transcode", work)


# ── sync tones and room tone ─────────────────────────────────────────────────
def tone(kind: str, v: dict, uid: str, admin: bool) -> dict:
    """A one-frame 1 kHz beep, or a long piece of quiet room made from the calmest second of a recording."""
    folder = studio.DERIVED / "tones"
    folder.mkdir(parents=True, exist_ok=True)
    if kind == "pop":
        f = _num(v.get("fps"), 12, 120, 24)
        out = folder / f"2-pop {f:g} fps.wav"  # one frame of tone, then silence, so it is long enough for a clip
        if not out.exists():
            studio._ff(["-f", "lavfi", "-i", f"sine=frequency=1000:sample_rate=48000:duration={1 / f:.5f}", "-af", "volume=8dB,apad=whole_dur=0.5", "-ac", "2", "-c:a", "pcm_s24le"], out, "make the sync beep")
        return {"media": _pub(studio.add_media(out, uid))}
    import numpy as np
    mid, secs = str(v.get("media") or ""), round(_num(v.get("secs"), 1, 600, 30), 1)
    if not studio.may_use(mid, uid, admin) or mid not in studio.media():
        raise Problem("Media not found.")
    it = studio.media()[mid]
    if it["kind"] == "image" or (it["kind"] == "video" and not it.get("has_audio")):
        raise Problem("Choose a clip or sound that was recorded in the room.")
    raw = subprocess.run(["ffmpeg", "-v", "error", "-t", "900", "-i", it["path"], "-vn", "-ac", "1", "-ar", "48000", "-f", "f32le", "-"], capture_output=True, creationflags=NO_WINDOW).stdout
    x, sr = np.frombuffer(raw[: len(raw) // 4 * 4], dtype=np.float32), 48000
    y, at = room(x, sr, secs)
    out = folder / f"Room tone {_safe(Path(it['name']).stem, 40)} {secs:g}s {hashlib.sha1((mid + str(secs)).encode()).hexdigest()[:6]}.wav"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(sr), "-ac", "1", "-i", "-", "-ac", "2", "-c:a", "pcm_s24le", str(out)], input=y.astype(np.float32).tobytes(), creationflags=NO_WINDOW, check=True)
    return {"media": _pub(studio.add_media(out, uid)), "at": at}


def bars(mid: str, meter: int, phrase: int, uid: str, admin: bool) -> dict:
    """The beats of a piece of music, which of them starts a bar (the low notes are strongest there) and which bar starts a phrase (the sound changes most there)."""
    import numpy as np
    if not studio.may_use(mid, uid, admin) or mid not in studio.media():
        raise Problem("Media not found.")
    r = studio_ai.beats_of(mid)
    b, meter, phrase = r["beats"], int(_num(meter, 2, 12, 4)), int(_num(phrase, 2, 32, 8))
    if len(b) < meter * 2:
        raise Problem("No steady beat was found in this sound.")
    raw = subprocess.run(["ffmpeg", "-v", "error", "-t", "1200", "-i", studio.media()[mid]["path"], "-vn", "-ac", "1", "-ar", "11025", "-f", "f32le", "-"], capture_output=True, creationflags=NO_WINDOW).stdout
    x, sr, n = np.frombuffer(raw[: len(raw) // 4 * 4], dtype=np.float32), 11025, 2048
    edge = np.array([0, 160, 400, 1000, 2500, 5512]) * n / sr
    win = np.hanning(n)

    def band(t: float):
        s = x[max(0, int((t - 0.02) * sr)):][:n]
        f = np.abs(np.fft.rfft(np.pad(s, (0, n - len(s))) * win)) ** 2
        return np.array([f[int(a): max(int(a) + 1, int(z))].sum() for a, z in zip(edge[:-1], edge[1:])])
    e = np.log10(np.array([band(t) for t in b]) + 1e-6)
    low = e[:, 0] - e[:, 0].mean()
    jump = np.r_[0, np.abs(np.diff(e, axis=0)).mean(1)]
    down = int(np.argmax([low[k::meter].mean() + 0.6 * jump[k::meter].mean() for k in range(meter)]))
    bar = np.array([e[i: i + meter].mean(0) for i in range(down, len(b) - meter + 1, meter)])
    new = np.r_[0, np.abs(np.diff(bar, axis=0)).mean(1)] if len(bar) > 1 else np.zeros(1)
    k = min(phrase, len(new))
    score = [new[i::phrase].mean() for i in range(k)]
    first = int(np.argmax(score)) if len(score) and max(score) > 1.25 * (float(np.mean(score)) + 1e-9) else 0
    return {**r, "down": down, "phrase": first}


def _pub(m: dict) -> dict:
    return {k: v for k, v in m.items() if k != "path"}


def room(x, sr: int, secs: float):
    """The calmest stretch of a recording, laid over itself in random pieces with equal-power fades so no loop is heard."""
    import numpy as np
    n = sr // 10
    m = len(x) // n
    if m < 6:
        raise Problem("This recording is too short.")
    lev = np.sqrt((x[: m * n].reshape(m, n) ** 2).mean(1)) + 1e-7
    w = max(5, min(15, m // 3))  # half a second to a second and a half
    # every tenth of a second in the stretch has to be calm: one loud moment rules it out
    peak = np.array([lev[i: i + w].max() for i in range(m - w + 1)])
    real = np.array([lev[i: i + w].min() for i in range(m - w + 1)]) > 1e-6  # digital silence is not a room
    if not real.any():
        raise Problem("This recording has no quiet room sound, only digital silence.")
    i = int(np.where(real, peak, np.inf).argmin())
    s = x[i * n: (i + w) * n]
    fade, want = int(0.12 * sr), int(secs * sr)
    out, rng, at = np.zeros(want + len(s)), np.random.default_rng(7), 0
    up = np.sin(np.linspace(0, np.pi / 2, fade))
    while at < want:
        size = int(len(s) * rng.uniform(0.6, 1))
        p = s[(k := int(rng.integers(0, len(s) - size + 1))): k + size].astype(np.float64).copy()
        if rng.random() < 0.5:
            p = p[::-1]
        if at:
            p[:fade] *= up
        p[-fade:] *= up[::-1]
        out[at: at + size] += p
        at += size - fade
    out = out[:want]
    out[:fade // 2] *= np.linspace(0, 1, fade // 2)
    out[-fade // 2:] *= np.linspace(1, 0, fade // 2)
    return out, round(i / 10, 1)


# ── a project for the shelf ──────────────────────────────────────────────────
def _sum(p: Path, j: dict, kind: str) -> str:
    if kind == "sha256":
        return studio_media._sum(p, j, hashlib.sha256)
    from .xxh64 import Xxh64  # compiled on first use: a few seconds
    return studio_media._sum(p, j, Xxh64)


def archive(pid: str, uid: str, admin: bool, v: dict) -> dict:
    """Project, files, LUTs, fonts, finished films and papers in one folder, every copy checked, with a list of checksums."""
    pr, m = studio.get(pid, uid, admin), studio.media()
    kind = "sha256" if v.get("sum") == "sha256" else "xxh64"
    use = {x["media"] for k in ("clips", "audio", "overlays") for x in pr[k]} | {a["media"] for c in pr["clips"] for a in (c.get("mc") or {}).get("angles", [])} | {s["media"] for c in pr["clips"] for s in [*(c.get("sub") or []), *(c.get("subx") or {}).get("audio", []), *(c.get("subx") or {}).get("overlays", [])]}
    files = [(Path(m[k]["path"]), "media", m[k]["name"]) for k in sorted(use) if k in m and Path(m[k]["path"]).is_file()]
    lost = [m[k]["name"] if k in m else k for k in sorted(use) if k not in m or not Path(m[k]["path"]).is_file()]
    if v.get("luts", True):
        ids = set(re.findall(r'"([0-9a-f]{8,40})"', json.dumps([c.get("lut") for c in pr["clips"]] + [c.get("gfx") for c in pr["clips"]])))
        files += [(f, "luts", f.name) for f in studio_ai.LUTS.glob("*.cube") if f.stem in ids]
    if v.get("masters", True):
        files += [(Path(x), "masters", Path(x).name) for q in pr.get("rq") or [] if q.get("st") == "done" for x in [q.get("out"), *(q.get("files") or [])] if x and Path(x).is_file()]
    papers = [(re.sub(r"[^\w .()-]", "", str(k))[:80], str(t)[:3_000_000]) for k, t in list((v.get("papers") or {}).items())[:20]] if isinstance(v.get("papers"), dict) else []
    fonts = sorted({t.get("font", "sans") for t in pr["texts"]})
    from . import studio_kit
    own = studio_kit.font_files(pr)  # a font whose maker forbids passing it on is only named
    files += [(f, "fonts", f"{v['family']} {v['style']}{f.suffix}") for v, f in own if v.get("embed", True)]
    named = sorted(studio_kit.fonts_of(pr) - {v["family"] for v, _ in own if v.get("embed", True)})

    def work(j):
        out = _new_dir(f"{_safe(pr['name']) or 'video'} archive")
        lines, tot, done, seen = [], sum(f.stat().st_size for f, *_ in files) or 1, 0, set()
        keep = {k: x for k, x in pr.items() if k not in ("export", "rq", "owner")}
        (out / "project").mkdir()
        (out / "project" / f"{_safe(pr['name']) or 'video'}.fulato").write_text(json.dumps({"fulato": 1, "project": keep, "files": {k: m[k]["name"] for k in use if k in m}}, ensure_ascii=False), encoding="utf-8")
        for n, t in papers:
            (out / "papers").mkdir(exist_ok=True)
            (out / "papers" / n).write_text(t, encoding="utf-8")
        if fonts or named:
            (out / "fonts.txt").write_text("Fonts used by the texts:\n" + "\n".join(f"{f}: {studio.FONTS[f]}" for f in fonts if f in studio.FONTS) + ("\nNot in this folder, install them on the other PC:\n" + "\n".join(named) if named else ""), encoding="utf-8")
        for src, d, name in files:
            t, k = out / d / (_safe(name, 140) or src.name), 1
            while str(t).lower() in seen:
                k += 1
                t = out / d / f"{_safe(Path(name).stem, 130)} {k}{src.suffix}"
            seen.add(str(t).lower())
            t.parent.mkdir(exist_ok=True)
            j.update(step=t.name[:60], pct=round(done * 100 / tot, 1))
            shutil.copy2(src, t)
            if _sum(src, j, kind) != _sum(t, j, kind):
                raise Problem(f"The copy of {t.name} is not the same as the original.")
            done += src.stat().st_size
        for f in sorted(x for x in out.rglob("*") if x.is_file()):
            lines.append(f"{_sum(f, j, kind)}  {f.relative_to(out).as_posix()}")
        (out / f"manifest.{kind}").write_text("\n".join(lines) + "\n", encoding="utf-8")
        return {"folder": str(out) if admin else out.name, "n": len(files), "size": sum(f.stat().st_size for f in out.rglob("*") if f.is_file()), "lost": lost, "sum": kind}
    if not files and not papers:
        raise Problem("This project has no files yet.")
    return studio_media._start(uid, "archive", work)


# ── packages and camera files through other programs ─────────────────────────
def package(pid: str, jid: str, kind: str, uid: str, admin: bool, v: dict) -> dict:
    """Hands a finished master of this project to the program that makes a cinema or streaming package."""
    if not admin:
        raise Problem("Only the owner of this PC can start other programs on it.")
    if kind not in ("dcp", "imf") or not (exe := tool(kind)):
        raise Problem(f"{TOOLS.get(kind, TOOLS['dcp'])['need']} is not on this PC yet.")
    from . import studio_render
    q = next((x for x in studio_render.queue(pid, uid, admin) if x["id"] == jid and x.get("out")), None)
    f = Path(q["out"]) if q else None
    if not f or not f.is_file():
        raise Problem("Export a master first, then choose it here.")
    ratio = {"flat": "185", "scope": "239"}.get(str(v.get("shape")), "185")

    def work(j):
        out = _new_dir(f"{_safe(f.stem)} {kind.upper()}")
        j.update(step=TOOLS[kind]["name"], pct=10)
        cmds = [[exe[0], "-o", str(out), "-n", _safe(f.stem, 60), "-c", _safe(v.get("type"), 4) or "FTR", "--container-ratio", ratio, str(f)], [exe[1], str(out)]] if kind == "dcp" else [[exe[0], str(f), str(out / (f.stem + ".mxf"))]]
        for i, c in enumerate(cmds):
            _other(j, c)
            j.update(pct=round(10 + 85 * (i + 1) / len(cmds)))
        return {"folder": str(out)}
    return studio_media._start(uid, "package", work)


def _other(j: dict, cmd: list) -> None:
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="ignore", creationflags=NO_WINDOW)
    said: list[str] = []
    t = threading.Thread(target=lambda: said.extend(p.stdout), daemon=True)
    t.start()
    while p.poll() is None:
        if j["stop"]:
            sandbox.kill(p)
        time.sleep(0.2)
    t.join(2)
    if j["stop"]:
        raise Problem("Stopped.")
    if p.returncode:
        raise Problem(f"{Path(cmd[0]).stem}: {' '.join(''.join(said).split())[-220:] or 'it stopped with an error.'}")


def develop(path: str, uid: str, admin: bool) -> dict:
    """A camera RAW film turned into ProRes 422 HQ by its maker's own program, then added to the media."""
    if not admin:
        raise Problem("Only the owner of this PC can open files by their folder.")
    f = Path(str(path).strip().strip('"'))
    k = RAW_EXT.get(f.suffix.lower())
    if not k or not f.is_file():
        raise Problem("Choose a .braw, .r3d, .ari or .arx file.")
    if not (exe := tool(k)):
        raise Problem(f"To open {TOOLS[k]['what']}, install {TOOLS[k]['need']}. Fulato Studio finds it by itself.")

    def work(j):
        d = studio.DERIVED / "raw"
        d.mkdir(parents=True, exist_ok=True)
        out = d / f"{_safe(f.stem)} {hashlib.sha1(str(f).encode()).hexdigest()[:6]}.mov"
        j.update(step=f.name[:60], pct=10)
        if not out.exists():
            if k == "braw":
                w, h, r = (int(x) for x in re.findall(r"\d+", subprocess.run([exe[0], "-n", str(f)], capture_output=True, text=True, creationflags=NO_WINDOW).stdout)[:3])
                a = subprocess.Popen([exe[0], "-c", "rgba", str(f)], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, creationflags=NO_WINDOW)
                b = subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", f"{w}x{h}", "-r", str(r), "-i", "-", *COPY["proreshq"][2], str(out)], stdin=a.stdout, capture_output=True, text=True, creationflags=NO_WINDOW)
                a.wait()
                if b.returncode:
                    raise Problem(b.stderr[-200:])
            elif k == "red":
                _other(j, [exe[0], "--i", str(f), "--outDir", str(d), "--o", out.stem, "--format", "201", "--PRcodec", "1"])
            else:
                _other(j, [exe[0], "process", "--input", str(f), "--output", str(out), "--video-codec", "prores422hq"])
        if not out.is_file():
            raise Problem("The other program finished but made no file.")
        return {"added": [studio.add_media(out, uid)["id"]]}
    return studio_media._start(uid, "develop", work)


def meta_file(src: Path, out: Path, kind: str, data: Path) -> None:
    """Dolby Vision (an RPU file) or HDR10+ (a JSON file) written into a finished H.265 film."""
    exe = tool(kind)
    if not exe:
        raise Problem(f"{TOOLS[kind]['need']} is not on this PC yet.")
    if not data.is_file():
        raise Problem("The metadata file was not found.")
    raw, new = out.with_suffix(".in.hevc"), out.with_suffix(".out.hevc")
    try:
        run = lambda c: subprocess.run(c, capture_output=True, text=True, encoding="utf-8", errors="ignore", creationflags=NO_WINDOW)  # noqa: E731
        fps = studio._fps(src)
        for c in (["ffmpeg", "-v", "error", "-y", "-i", str(src), "-map", "0:v:0", "-c", "copy", "-bsf:v", "hevc_mp4toannexb", "-f", "hevc", str(raw)],
                  [exe[0], "inject-rpu", "-i", str(raw), "--rpu-in", str(data), "-o", str(new)] if kind == "dovi" else [exe[0], "inject", "-i", str(raw), "-j", str(data), "-o", str(new)],
                  ["ffmpeg", "-v", "error", "-y", "-r", str(fps), "-i", str(new), "-i", str(src), "-map", "0:v:0", "-map", "1:a?", "-map", "1:s?", "-c", "copy", "-tag:v", "hvc1", "-strict", "unofficial", str(out)]):
            r = run(c)
            if r.returncode:
                raise Problem(f"{TOOLS[kind]['name']}: {(r.stderr or r.stdout or '').strip()[-200:]}")
    finally:
        raw.unlink(missing_ok=True)
        new.unlink(missing_ok=True)


def whose(pid: str, mid: str, uid: str, admin: bool) -> dict:
    """Which reviewer got the copy that was found somewhere: its faint pattern is compared with every copy of this project."""
    pr, it = studio.get(pid, uid, admin), studio.media().get(mid) or {}
    if not it or not studio.may_use(mid, uid, admin) or it.get("kind") != "video" or not Path(it["path"]).is_file():
        raise Problem("Choose a video of your library.")
    l = [x for x in ((pr.get("prod") or {}).get("screener") or {}).get("list", []) if isinstance(x, dict) and x.get("code")]
    if not l:
        raise Problem("No screener copies were made from this project yet.")

    def work(j):
        j.update(step=str(it.get("name", ""))[:60], pct=20)
        got = dict(studio_deliver.whose(Path(it["path"]), {x["code"]: 1 for x in l}, float(it.get("duration") or 60)))
        return {"list": sorted([{"name": x.get("name", ""), "mail": x.get("mail", ""), "at": x.get("at"), "v": got.get(x["code"], 0)} for x in l], key=lambda q: -q["v"])[:5]}
    return studio_media._start(uid, "whose", work)


def hdr_meta(pid: str, jid: str, kind: str, data: str, uid: str, admin: bool) -> dict:
    """Dolby Vision or HDR10+ data of the colorist, written into a finished H.265 export. The export itself stays as it is."""
    import base64

    from . import studio_render
    if not admin:
        raise Problem("Only the owner of this PC can start other programs on it.")
    if kind not in ("dovi", "hdr10p") or not tool(kind):
        raise Problem(f"{TOOLS.get(kind, TOOLS['dovi'])['need']} is not on this PC yet.")
    q = next((x for x in studio_render.queue(pid, uid, admin) if x["id"] == jid and x.get("out")), None)
    f = Path(q["out"]) if q else None
    if not f or not f.is_file() or q["s"].get("codec") != "h265":
        raise Problem("Choose a finished H.265 export.")
    raw = base64.b64decode(data or "", validate=True)
    if not raw:
        raise Problem("Choose the metadata file first.")

    def work(j):
        j.update(step=TOOLS[kind]["name"], pct=10)
        d = studio.DATA / f"meta-{secrets.token_hex(6)}{'.bin' if kind == 'dovi' else '.json'}"
        d.write_bytes(raw)
        try:
            out = f.with_name(f"{f.stem} {'Dolby Vision' if kind == 'dovi' else 'HDR10+'}.mp4")
            n = 1
            while out.exists():
                n += 1
                out = f.with_name(f"{f.stem} {'Dolby Vision' if kind == 'dovi' else 'HDR10+'} ({n}).mp4")
            meta_file(f, out, kind, d)
        finally:
            d.unlink(missing_ok=True)
        return {"folder": str(out.parent), "file": out.name}
    return studio_media._start(uid, "package", work)


def aaf(pid: str, uid: str, admin: bool) -> dict:
    """The cut as an AAF for Avid and Pro Tools, when the free package pyaaf2 is installed. Files are linked, not copied."""
    if not tool("aaf"):
        raise Problem(f"To write AAF, install {TOOLS['aaf']['need']}. Until then use the sound turnover (WAV stems with an EDL) or OTIO.")
    import aaf2
    pr, m = studio.get(pid, uid, admin), studio.media()
    fps = int(pr.get("fps") or 30)
    out = studio.OUT_DIR / f"{_safe(pr['name']) or 'video'}.aaf"
    fr = lambda t: max(1, round(t * fps))  # noqa: E731
    with aaf2.open(str(out), "w") as f:
        comp = f.create.CompositionMob(_safe(pr["name"]) or "video")
        comp.usage = "Usage_TopLevel"
        f.content.mobs.append(comp)
        masters: dict = {}

        def clip(mid, kind, a, d):
            it, key = m[mid], (mid, kind)
            if key not in masters:
                src = f.create.SourceMob()
                src.name = it["name"]
                src.descriptor = f.create.ImportDescriptor()
                loc = f.create.NetworkLocator()
                loc["URLString"].value = Path(it["path"]).as_uri()
                src.descriptor["Locator"].append(loc)
                f.content.mobs.append(src)
                s1 = src.create_empty_sequence_slot(fps, media_kind=kind)
                fill = f.create.Filler(kind, fr(it["duration"] or 3600))
                s1.segment.components.append(fill)
                mst = f.create.MasterMob(it["name"])
                f.content.mobs.append(mst)
                s2 = mst.create_empty_sequence_slot(fps, media_kind=kind)
                s2.segment.components.append(src.create_source_clip(s1.slot_id, 0, fr(it["duration"] or 3600), kind))
                masters[key] = (mst, s2.slot_id)
            mst, sl = masters[key]
            return mst.create_source_clip(sl, round(a * fps), fr(d), kind)
        v = comp.create_empty_sequence_slot(fps, media_kind="picture")
        for c in pr["clips"]:
            v.segment.components.append(clip(c["media"], "picture", c["in"], (c["out"] - c["in"]) / c["speed"]))
        for row in sorted({a.get("row") or 0 for a in pr["audio"]}):
            s, at = comp.create_empty_sequence_slot(fps, media_kind="sound"), 0.0
            for a in sorted((x for x in pr["audio"] if (x.get("row") or 0) == row), key=lambda x: x["start"]):
                if a["start"] > at + 0.5 / fps:
                    s.segment.components.append(f.create.Filler("sound", fr(a["start"] - at)))
                s.segment.components.append(clip(a["media"], "sound", a["in"], a["out"] - a["in"]))
                at = a["start"] + a["out"] - a["in"]
    return {"file": str(out) if admin else out.name}


# ── papers ───────────────────────────────────────────────────────────────────
def paper(title: str, md: str) -> dict:
    """A sheet (cue sheet, change list, summary) as a real PDF."""
    from . import office
    if not md.strip() or len(md) > 2_000_000:
        raise Problem("There is nothing to print.")
    return {"pdf": base64.b64encode(office.build_pdf(str(title)[:120] or "Sheet", md)).decode()}


_SPELL = r"""
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
Add-Type -AssemblyName PresentationFramework
$in = [Console]::In.ReadToEnd() | ConvertFrom-Json
$box = New-Object Windows.Controls.TextBox
$box.AcceptsReturn = $true
$box.Language = [Windows.Markup.XmlLanguage]::GetLanguage($in.lang)
$box.SpellCheck.IsEnabled = $true
$out = @()
$n = 0
foreach ($t in $in.texts) {
  $box.Text = [string]$t
  $at = 0
  while ($at -lt $box.Text.Length) {
    $i = $box.GetNextSpellingErrorCharacterIndex($at, [Windows.Documents.LogicalDirection]::Forward)
    if ($i -lt 0) { break }
    $l = $box.GetSpellingErrorLength($i)
    if ($l -lt 1) { break }
    $e = $box.GetSpellingError($i)
    $s = @()
    if ($e) { $s = @($e.Suggestions | Select-Object -First 3) }
    $out += [pscustomobject]@{ i = $n; word = $box.Text.Substring($i, $l); say = $s }
    $at = $i + $l
  }
  $n++
}
ConvertTo-Json -InputObject @($out) -Depth 4 -Compress
"""


def spell(texts, lang: str) -> dict:
    """Misspelled words of titles and subtitles, found by the checker that is part of Windows. Nothing leaves this PC."""
    import os
    if os.name != "nt":
        raise Problem("The spelling check needs Windows.")
    lang = lang if lang in ("en-US", "en-GB", "fr-FR", "de-DE", "es-ES") else "en-US"
    l = [str(x)[:400] if re.search(r"[A-Za-z]", str(x)) else "" for x in (texts if isinstance(texts, list) else [])[:500]]
    if not any(l):
        return {"bad": []}
    code = base64.b64encode(_SPELL.encode("utf-16-le")).decode()
    try:
        r = subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-STA", "-EncodedCommand", code], input=json.dumps({"lang": lang, "texts": l}).encode(),
                           capture_output=True, timeout=60, creationflags=NO_WINDOW)
        got = json.loads(r.stdout.decode("utf-8", "replace").strip().lstrip("\ufeff") or "null")
    except (OSError, ValueError, subprocess.TimeoutExpired):
        got = None
    if got is None:
        raise Problem("The spelling check of Windows did not answer.")
    got = got if isinstance(got, list) else [got]
    # names and brand words in capitals, words with digits and other scripts are left alone
    return {"bad": [{"i": int(x["i"]), "word": str(x["word"]), "say": [str(s) for s in (x.get("say") or [])]} for x in got if isinstance(x, dict) and re.fullmatch(r"[^\W\d_][^\W\d_'’-]+", str(x.get("word", ""))) and not str(x["word"]).isupper()][:300]}


def do(what: str, body: dict, uid: str, admin: bool) -> dict:
    pid, s = str(body.get("project") or ""), lambda k: str(body.get(k) or "")
    if what in ("unlock", "lock", "locked"):
        if what == "locked":
            return {"locked": lock_state(pid), "closed": locked(pid, uid)}
        return set_lock(pid, uid, admin, s("password")) if what == "lock" else unlock(pid, uid, s("password"), bool(body.get("off")))
    if what == "tools":
        return {"tools": tools(), "admin": admin, "formats": [[k, v[0]] for k, v in COPY.items()]}
    if what == "monitor":
        return monitor()
    if what == "pdf":
        return paper(s("title"), s("text"))
    if what == "here":
        return here(pid, uid, admin, s("win"), int(_num(body.get("saves"), 0, 1e9, 0)), int(_num(body.get("loads"), 0, 1e9, 0)), bool(body.get("bye")))
    if what == "spell":
        return spell(body.get("texts"), s("lang"))
    if what == "folders":
        return folders(s("folder"), s("name"), admin)
    if what == "tone":
        return tone(s("kind"), body, uid, admin)
    if what == "beats":
        return bars(s("media"), body.get("meter"), body.get("bars"), uid, admin)
    if what == "aaf":
        return aaf(pid, uid, admin)
    if what == "snapshot":
        pr = studio.get(pid, uid, admin)
        with studio._lock:
            studio._snapshot(pr, studio_media._txt(body.get("label"), 80), force=True, pin=bool(body.get("pin")))
        return {"versions": studio.history(pid, uid, admin)}
    jobs = {"scan": lambda: scan(pid, uid, admin), "scanfile": lambda: scan_export(pid, s("job"), uid, admin, body.get("want") if isinstance(body.get("want"), dict) else {}), "plates": lambda: plates(pid, uid, admin, body),
            "transcode": lambda: transcode(body.get("ids") if isinstance(body.get("ids"), list) else [], s("fmt"), bool(body.get("add")), uid, admin), "archive": lambda: archive(pid, uid, admin, body),
            "package": lambda: package(pid, s("job"), s("kind"), uid, admin, body), "develop": lambda: develop(s("path"), uid, admin),
            "whose": lambda: whose(pid, s("media"), uid, admin), "hdrmeta": lambda: hdr_meta(pid, s("job"), s("kind"), s("data"), uid, admin)}
    if what not in jobs:
        raise Problem("Unknown action.")
    return {"job": jobs[what]()}
