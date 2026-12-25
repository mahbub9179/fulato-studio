"""Repairs, small moving pictures, file checks and the speed of this PC. A part of studio_kit.py."""
from __future__ import annotations

import os
import re
import shutil
import subprocess
import time
from pathlib import Path

from . import studio, studio_kit, studio_media


# ── repairs ──────────────────────────────────────────────────────────────────
def frame_times(path: str, secs: float = 60) -> dict:
    """How even the frames of a video are."""
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "packet=pts_time", "-read_intervals", f"%+{secs:g}", "-of", "csv=p=0", path], capture_output=True, text=True, creationflags=studio_kit.NO_WINDOW)
    t = sorted(float(x.strip(",")) for x in r.stdout.split() if re.fullmatch(r"-?[\d.]+,?", x))
    d = sorted(b - a for a, b in zip(t, t[1:]) if b > a)
    if len(d) < 10:
        return {"vfr": False, "fps": 0, "min": 0, "max": 0, "odd": 0}
    mid = d[len(d) // 2]
    odd = sum(1 for x in d if abs(x - mid) > max(0.0025, mid * 0.12)) / len(d)
    avg = (len(t) - 1) / (t[-1] - t[0])
    return {"vfr": odd > 0.01, "fps": round(avg, 3), "min": round(1 / d[-1], 2), "max": round(1 / d[0], 2), "odd": round(odd * 100, 1)}


_even: dict[str, dict] = {}


def vfr(ids: list, uid: str, admin: bool) -> dict:
    out = []
    for mid in ids[:200]:
        it = studio_kit._own(str(mid), uid, admin)
        if it["kind"] != "video" or not Path(it["path"]).is_file():
            continue
        k = f"{mid}:{Path(it['path']).stat().st_mtime}"
        r = _even.get(k) or _even.setdefault(k, frame_times(it["path"]))
        near = min((24, 25, 30, 50, 60), key=lambda f: abs(f - r["fps"])) if r["fps"] else 30
        out.append({"id": mid, "name": it["name"], **r, "to": near})
    return {"l": out}


def cfr(ids: list, fps: float, uid: str, admin: bool) -> dict:
    """Even copies of videos with uneven frame times (screen and phone recordings), with the sound kept in step."""
    its = [(str(m), studio_kit._own(str(m), uid, admin)) for m in ids[:50]]

    def work(j):
        out = {}
        for n, (mid, it) in enumerate(its):
            r = frame_times(it["path"])
            f = int(fps) if fps else min((24, 25, 30, 50, 60), key=lambda q: abs(q - (r["fps"] or 30)))
            j["step"] = f"Making {it['name'][:60]} even"
            p = studio_kit._made(f"{studio_kit._safe(Path(it['name']).stem, 60)} {f} fps.mp4")
            studio_kit._ff(j, ["-i", it["path"], "-map", "0:v:0", "-map", "0:a:0?", "-vf", f"fps={f}:round=near", "-fps_mode", "cfr", "-c:v", "libx264", "-preset", "fast", "-crf", "16", "-pix_fmt", "yuv420p", "-af", "aresample=async=1000:first_pts=0", "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", str(p)],
                it["duration"], 100 * n / len(its), 100 * (n + 1) / len(its))
            out[mid] = studio_kit._add(p, uid)
        return {"swap": out}
    return studio_media._start(uid, "cfr", work)


def _lag(x, y, sr: int, most: float) -> tuple[float, float]:
    """How many seconds later y is than x, and how sure that is."""
    import numpy as np
    n = 1 << int(np.ceil(np.log2(len(x) + len(y))))
    X, Y = np.fft.rfft(x, n), np.fft.rfft(y, n)
    g = Y * np.conj(X)
    c = np.fft.irfft(g / (np.abs(g) + 1e-9), n)
    m = min(int(most * sr), n // 2 - 1, max(len(x), len(y)))  # further than that the two do not touch
    c = np.r_[c[-m:], c[:m + 1]]
    k = int(np.argmax(c))
    p = 0.0
    if 0 < k < len(c) - 1:
        a, b, q = c[k - 1], c[k], c[k + 1]
        p = 0.5 * (a - q) / (a - 2 * b + q) if abs(a - 2 * b + q) > 1e-12 else 0
    return (k + p - m) / sr, float(c[k] / (np.std(c) + 1e-12))


def drift(cam: str, rec: str, uid: str, admin: bool) -> dict:
    """Two recorders of one scene, each with its own clock: where the second one starts, and how much faster it runs."""
    a, b = studio_kit._own(cam, uid, admin), studio_kit._own(rec, uid, admin)
    sr = 8000
    x, y = studio_kit._pcm(a["path"], sr, 0, 5400), studio_kit._pcm(b["path"], sr, 0, 5400)
    if min(len(x), len(y)) < sr * 20:
        raise studio_kit.Problem("Both recordings must have sound and be at least 20 seconds long.")
    from numpy import median
    off, sure = _lag(x, y, sr, min(600, max(len(x), len(y)) / sr))
    if sure < 12:
        raise studio_kit.Problem("These two recordings do not sound like the same scene.")
    w, pts = 12 * sr, []
    last = min(len(x), len(y) - int(off * sr)) - w
    for i in range(24):
        s = int(max(0, -off * sr) + (last - max(0, -off * sr)) * i / 23)
        k = s + int(round(off * sr))
        if s < 0 or k < 0 or k + w > len(y) or s + w > len(x):
            continue
        d, q = _lag(x[s:s + w], y[k:k + w], sr, 1.5)
        if q > 10:
            pts.append((s / sr, off + d))
    if len(pts) < 4:
        raise studio_kit.Problem("Too little clear sound to measure the clocks.")
    sl = median([(q[1] - p[1]) / (q[0] - p[0]) for i, p in enumerate(pts) for q in pts[i + 1:] if q[0] - p[0] > 5])
    at = median([o - sl * t for t, o in pts])
    secs = min(len(x), len(y)) / sr
    return {"offset": round(float(at), 4), "ppm": round(float(sl) * 1e6, 1), "late": round(float(sl) * secs, 3), "secs": round(secs, 1), "points": [[round(t, 1), round(float(o - at), 4)] for t, o in pts]}


def undrift(rec: str, ppm: float, uid: str, admin: bool) -> dict:
    """The second recording, stretched by a hair so its clock runs like the camera's. The steps are 5 parts in a million fine: under half a frame an hour."""
    it = studio_kit._own(rec, uid, admin)
    k = 1 + max(-20000, min(20000, ppm)) / 1e6

    def work(j):
        j["step"] = "Correcting the clock"
        p = studio_kit._made(f"{studio_kit._safe(Path(it['name']).stem, 60)} in step.wav")
        studio_kit._ff(j, ["-i", it["path"], "-vn", "-af", f"aresample=192000,asetrate={round(192000 * k)},aresample=48000", "-c:a", "pcm_s24le", str(p)], it["duration"])
        return {"media": studio_kit._add(p, uid)}
    return studio_media._start(uid, "drift", work)


def loop(mid: str, a: float, b: float, over: float, uid: str, admin: bool) -> dict:
    """A piece whose end melts into its own beginning, so it can repeat forever."""
    it = studio_kit._own(mid, uid, admin)
    if it["kind"] == "image":
        raise studio_kit.Problem("A picture already repeats without a seam.")
    a, b = max(0, a), min(it["duration"], b or it["duration"])
    x = min(over, (b - a) / 2 - 0.05)
    if x < 0.05:
        raise studio_kit.Problem("This part is too short to loop.")

    def work(j):
        j["step"] = "Blending the seam"
        snd, vid = it["kind"] == "audio" or bool(it.get("has_audio")), it["kind"] == "video"
        p = studio_kit._made(f"{studio_kit._safe(Path(it['name']).stem, 60)} loop{'.mp4' if vid else '.wav'}")
        n = b - a - x  # the end [n, n+x] fades into the start [0, x]; the loop is the picture from x to the end of that fade
        f = []
        if vid:
            f += [f"[0:v]trim={a}:{b},setpts=PTS-STARTPTS,settb=AVTB,format=yuv420p,split[v1][v2]", f"[v1]trim={x}:{b - a},setpts=PTS-STARTPTS[m]", f"[v2]trim=0:{x},setpts=PTS-STARTPTS[s]", f"[m][s]xfade=transition=fade:duration={x}:offset={n - x}[v]"]
        if snd:
            f += [f"[0:a]atrim={a}:{b},asetpts=PTS-STARTPTS,asplit[a1][a2]", f"[a1]atrim={x}:{b - a},asetpts=PTS-STARTPTS[n]", f"[a2]atrim=0:{x},asetpts=PTS-STARTPTS[t]", f"[n][t]acrossfade=d={x}:c1=qsin:c2=qsin[a]"]
        studio_kit._ff(j, ["-i", it["path"], "-filter_complex", ";".join(f), *(["-map", "[v]", "-c:v", "libx264", "-preset", "fast", "-crf", "16", "-r", str(round(frame_times(it["path"], 10)["fps"] or 30, 3))] if vid else []), *(["-map", "[a]"] + (["-c:a", "aac", "-b:a", "256k"] if vid else ["-c:a", "pcm_s24le"]) if snd else []),
                *(["-movflags", "+faststart"] if vid else []), str(p)], b - a)
        return {"media": studio_kit._add(p, uid)}
    return studio_media._start(uid, "loop", work)


# ── small moving pictures ────────────────────────────────────────────────────
def small(v: dict, uid: str, admin: bool) -> dict:
    """A GIF or an animated WebP from a clip or an exported film, with its size kept under a limit when one is given."""
    src = _source(v, uid, admin)
    kind, fps, w, colors = "webp" if v.get("kind") == "webp" else "gif", int(studio_kit._num(v.get("fps"), 2, 50, 15)), int(studio_kit._num(v.get("w"), 64, 1920, 480)), int(studio_kit._num(v.get("colors"), 4, 256, 128))
    dith, q, loops, most = v.get("dither") if v.get("dither") in ("none", "bayer", "floyd_steinberg", "sierra2_4a") else "sierra2_4a", int(studio_kit._num(v.get("q"), 1, 100, 75)), int(studio_kit._num(v.get("loop"), 0, 100, 0)), studio_kit._num(v.get("mb"), 0, 200, 0)
    a, b = studio_kit._num(v.get("a"), 0, 36000, 0), studio_kit._num(v.get("b"), 0, 36000, 0)

    def work(j):
        secs = (b or studio.probe(src)["duration"]) - a
        if secs <= 0.05:
            raise studio_kit.Problem("This part is too short.")
        d, W, F, C, Q, n = _export_dir(uid, admin), w, fps, colors, q, 0
        out = studio_render_unique(d, studio_kit._safe(v.get("name") or src.stem, 80) or "small", "." + kind)
        tmp = studio_kit._made("small." + kind)
        while True:
            j["step"] = "Making the file" if not n else f"Making it smaller, try {n + 1}"
            s = f"fps={F},scale='min({W},iw)':-2:flags=lanczos"
            fc = f"{s},split[a][b];[a]palettegen=max_colors={C}:stats_mode=diff[p];[b][p]paletteuse=dither={dith}{':bayer_scale=3' if dith == 'bayer' else ''}:diff_mode=rectangle" if kind == "gif" else s
            enc = ["-loop", str(loops - 1 if loops else 0) if loops != 1 else "-1"] if kind == "gif" else ["-c:v", "libwebp_anim", "-quality", str(Q), "-compression_level", "5", "-loop", str(loops)]
            studio_kit._ff(j, [*(["-ss", str(a)] if a else []), "-t", str(secs), "-i", str(src), "-an", "-filter_complex", fc, *enc, str(tmp)], secs, 0, 98)
            mb = tmp.stat().st_size / 1e6
            if not most or mb <= most or n >= 7:
                break
            k, n = most / mb, n + 1  # fewer colors first, then fewer frames, then a smaller picture
            if kind == "gif" and C > 48 and k > 0.6:
                C = max(48, int(C * k * 0.9))
            elif kind == "webp" and Q > 35:
                Q = max(30, int(Q * max(0.6, k)))
            elif F > 10 and k > 0.5:
                F = max(8, int(F * max(0.6, k)))
            else:
                W = max(120, int(W * max(0.5, k ** 0.5) * 0.95) // 2 * 2)
        shutil.move(str(tmp), out)
        return {"out": str(out), "mb": round(mb, 2), "w": W, "fps": F, "colors": C, "q": Q, "ok": not most or mb <= most}
    return studio_media._start(uid, "small", work)


def studio_render_unique(d: Path, base: str, ext: str) -> Path:
    from . import studio_render
    return studio_render._unique(d, base, ext)


def _export_dir(uid: str, admin: bool) -> Path:
    studio.OUT_DIR.mkdir(parents=True, exist_ok=True)
    return studio.OUT_DIR


def _source(v: dict, uid: str, admin: bool) -> Path:
    if v.get("media"):
        return Path(studio_kit._own(str(v["media"]), uid, admin)["path"])
    from . import studio_render
    j = next((x for x in studio_render.queue(str(v.get("project") or ""), uid, admin) if x["id"] == v.get("job")), None)
    f = Path((j or {}).get("out") or "")
    if not j or not f.is_file():
        raise studio_kit.Problem("This export was not found.")
    return f


# ── are the files whole? ─────────────────────────────────────────────────────
def check(pid: str, deep: bool, uid: str, admin: bool) -> dict:
    """Opens every file of a project, and with `deep` reads each one to its end."""
    pr = studio.get(pid, uid, admin)
    ids = [m for m in sorted(studio._used(pr)) if m in studio.media()]

    def work(j):
        out, m = [], studio.media()
        for n, mid in enumerate(ids):
            if j["stop"]:
                break
            it, p = m[mid], Path(m[mid]["path"])
            j.update(step=f"Checking {it['name'][:60]}", pct=round(100 * n / max(1, len(ids)), 1))
            o = {"id": mid, "name": it["name"], "kind": it["kind"], "size": 0, "state": "ok", "say": ""}
            if not p.is_file():
                o.update(state="gone", say="The file is not where it was.")
            else:
                o["size"] = p.stat().st_size
                if not o["size"]:
                    o.update(state="bad", say="The file is empty.")
                elif it["kind"] != "image":
                    now = studio.probe(p)
                    if not now["duration"]:
                        o.update(state="bad", say="The file cannot be opened.")
                    elif abs(now["duration"] - (it.get("duration") or 0)) > 0.25:
                        o.update(state="changed", say=f"It is {now['duration']:.1f} s long now, and was {it.get('duration') or 0:.1f} s when it was added.")
                    else:
                        r = subprocess.run(["ffmpeg", "-v", "error", "-xerror" if not deep else "-nostdin", *([] if deep else ["-sseof", "-3"]), "-i", str(p), "-map", "0:v?", "-map", "0:a?", "-f", "null", "-"], capture_output=True, text=True, encoding="utf-8", errors="ignore", creationflags=studio_kit.NO_WINDOW)
                        bad = [x for x in r.stderr.splitlines() if x.strip() and not re.search(r"deprecated|non monoton|DTS", x)]
                        if bad or r.returncode:
                            o.update(state="hurt", say=f"{len(bad) or 1} damaged place{'s' if len(bad) > 1 else ''}. The export may show errors there.")
                else:
                    try:
                        from PIL import Image
                        with Image.open(p) as im:
                            im.load()
                    except Exception:
                        o.update(state="bad", say="The picture is damaged.")
            out.append(o)
        return {"l": out, "size": sum(x["size"] for x in out)}
    return studio_media._start(uid, "check", work)


def show(path: str, admin: bool, local: bool) -> dict:
    """Opens the folder of a finished file. Only files in the export folder, and only for the owner sitting at this PC."""
    p, home = Path(path).resolve(), studio.OUT_DIR.resolve()
    if not (admin and local):
        raise studio_kit.Problem("The folder can only be opened at the PC itself.")
    if not p.is_file() or not p.is_relative_to(home):
        raise studio_kit.Problem("The file is no longer there.")
    studio.show_file(p)
    return {"ok": True}


def broken(uid: str, admin: bool) -> dict:
    """Projects whose file cannot be read any more (a power cut, a full disk), with the last good version of each."""
    out = []
    for f in studio.PROJECTS.glob("*.json"):
        if studio._read(f):
            continue
        good, n, name, owner, at = None, 0, "", "", 0
        for h in sorted((studio.HISTORY / f.stem).glob("*.json"), reverse=True):
            v = studio._read(h) or {}
            q = v.get("project")
            if isinstance(q, dict) and isinstance(q.get("clips"), list):
                n += 1
                if not good:
                    good, name, owner, at = h, q.get("name", ""), q.get("owner", ""), v.get("at", 0)
        if admin or owner and owner == uid:
            out.append({"id": f.stem, "name": name, "at": at, "n": n, "file": str(good or "")})
    return {"l": out}


def mend(pid: str, uid: str, admin: bool) -> dict:
    """The last good version takes the place of a project file that cannot be read. The damaged file is kept beside it."""
    x = next((q for q in broken(uid, admin)["l"] if q["id"] == pid), None)
    if not x or not x["file"]:
        raise studio_kit.Problem("There is no earlier version of this project.")
    f = studio.PROJECTS / f"{pid}.json"
    if f.is_file():
        shutil.copy2(f, f.with_suffix(".damaged"))
    q = (studio._read(Path(x["file"])) or {})["project"]
    studio._write(f, {**q, "id": pid, "export": {}, "updated": time.time()})
    return {"id": pid, "name": q.get("name", "")}


def fuzzy(folder: str, uid: str, admin: bool) -> dict:
    """Files in a folder that look like the missing ones although their name changed: same length, picture size and frame content decide."""
    import difflib
    studio_kit._owner(admin, "look through its folders")
    root = Path(str(folder).strip().strip('"'))
    if not (root.is_absolute() and root.is_dir()):
        raise studio_kit.Problem("The folder was not found.")
    allm = studio.media()
    lost = {k: allm[k] for k in studio.lost(allm)}
    kinds = {"video": studio.VIDEO_EXT, "audio": studio.AUDIO_EXT, "image": studio.IMAGE_EXT}
    got: dict[str, list] = {k: [] for k in lost}

    def work(j):
        end, n, full = time.time() + 240, 0, True
        for at, _, files in os.walk(root):
            for name in files:
                if j["stop"] or time.time() > end:
                    full = False
                    break
                p = Path(at) / name
                want = [k for k, it in lost.items() if p.suffix.lower() in kinds[it["kind"]]]
                if not want:
                    continue
                n += 1
                j.update(step=f"Comparing {name[:60]}", pct=min(95, n / 5))
                try:
                    kind = lost[want[0]]["kind"]
                    now = studio._image_size(p) if kind == "image" else studio.probe(p)
                except Exception:
                    continue
                for k in want:
                    it = lost[k]
                    nm = difflib.SequenceMatcher(None, Path(it["path"]).stem.lower(), p.stem.lower()).ratio()
                    size = (now.get("w"), now.get("h")) == (it.get("w"), it.get("h"))
                    if it["kind"] == "image":
                        s = 0.55 * size + 0.45 * nm if size or nm > 0.8 else 0
                    else:
                        d = abs(now["duration"] - (it.get("duration") or 0))
                        s = (0.6 if d < 0.05 else 0.45 if d < 0.3 else 0) + 0.15 * size + 0.25 * nm if d < 0.3 or nm > 0.85 else 0
                    if s > 0.45:
                        got[k].append({"path": str(p), "name": p.name, "sure": round(min(1, s) * 100)})
        return {"l": [{"id": k, "name": lost[k]["name"], "kind": lost[k]["kind"], "found": sorted(v, key=lambda x: -x["sure"])[:5]} for k, v in got.items()], "all": full}
    return studio_media._start(uid, "fuzzy", work)


def relink(pairs: dict, uid: str, admin: bool) -> dict:
    studio_kit._owner(admin, "choose files on it")
    with studio._lock:
        m, n = studio.media(), 0
        for mid, p in list(pairs.items())[:500]:
            f = Path(str(p))
            if mid in m and f.is_absolute() and f.is_file() and f.suffix.lower() in studio.VIDEO_EXT | studio.AUDIO_EXT | studio.IMAGE_EXT:
                m[mid]["path"], n = str(f), n + 1
        studio._write(studio.MEDIA, m)
    return {"n": n}


# ── how fast this PC makes films ─────────────────────────────────────────────
_REAL = [("1080p 30", "1920x1080", 30), ("4K 30", "3840x2160", 30)]


def _cpu() -> str:
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"HARDWARE\DESCRIPTION\System\CentralProcessor\0") as k:
            return re.sub(r"\s+", " ", re.sub(r"\((R|TM)\)", "", str(winreg.QueryValueEx(k, "ProcessorNameString")[0]))).strip()[:80]
    except Exception:
        import platform
        return platform.processor()[:80]


def bench(uid: str) -> dict:
    """Encodes the same four seconds with every encoder of this PC."""
    from . import studio_render

    def work(j):
        import psutil
        can, D, out = studio_render.encoders(), studio_render.D, []
        jobs = [(c, e, r) for c in ("h264", "h265", "av1") for e in can.get(c, []) for r in _REAL if not (c == "av1" and e == "cpu" and r[1] != "1920x1080")]
        for n, (c, e, (name, size, fps)) in enumerate(jobs):
            if j["stop"]:
                break
            j.update(step=f"{c.upper()} on {D['encoderNames'][e]}, {name}", pct=round(100 * n / len(jobs), 1))
            va, pix = studio_render._vcodec(studio_render.spec({"fmt": "mp4", "codec": c, "enc": e}), e)
            t0 = time.time()
            r = subprocess.run(["ffmpeg", "-v", "error", "-nostdin", "-f", "lavfi", "-i", f"testsrc2=size={size}:rate={fps}:duration=4", "-vf", f"format={pix}", *va, "-an", "-f", "null", "-"], capture_output=True, creationflags=studio_kit.NO_WINDOW, timeout=300)
            t = time.time() - t0
            out.append({"codec": c, "enc": e, "name": D["encoderNames"][e], "size": name, "fps": round(4 * fps / t, 1) if not r.returncode else 0, "x": round(4 / t, 2) if not r.returncode else 0})
        gpu = ""
        if shutil.which("nvidia-smi"):
            gpu = subprocess.run(["nvidia-smi", "--query-gpu=name", "--format=csv,noheader"], capture_output=True, text=True, creationflags=studio_kit.NO_WINDOW).stdout.strip().splitlines()[:1]
            gpu = gpu[0] if gpu else ""
        r = {"l": out, "at": round(time.time()), "pc": {"cpu": _cpu(), "cores": psutil.cpu_count(False) or 0, "threads": os.cpu_count() or 0, "ram": round(psutil.virtual_memory().total / 1024 ** 3), "gpu": gpu}}
        if not j["stop"]:
            studio_kit._keep(uid, bench=r)
        return r
    return studio_media._start(uid, "bench", work)


# ── add-on packs ─────────────────────────────────────────────────────────────
PACKS = studio_kit.ROOT / "packs"
