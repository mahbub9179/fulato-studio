"""The media of the studio: reading files, HDR to SDR, small copies of big videos, thumbnails. A part of studio.py."""
from __future__ import annotations

import json
import logging
import math
import os
import secrets
import subprocess
import threading
import time
from pathlib import Path

from . import sandbox, studio, studio_fast, studio_gfx


# ── media ────────────────────────────────────────────────────────────────────
def probe(path: Path) -> dict:
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries",
                          "format=duration:stream=codec_type,codec_name,width,height,pix_fmt,color_range,color_space,color_transfer,color_primaries:stream_side_data=rotation",
                          "-of", "json", str(path)], capture_output=True, text=True, timeout=30,
                         creationflags=studio.NO_WINDOW).stdout
    j = json.loads(out or "{}")
    st = j.get("streams", [])
    v = next((s for s in st if s.get("codec_type") == "video"), {})
    w, h = v.get("width", 0), v.get("height", 0)
    turn = next((round(-float(d["rotation"])) % 360 for d in v.get("side_data_list") or [] if d.get("rotation")), 0)  # clockwise
    if turn % 180 == 90:  # a phone held upright
        w, h = h, w
    return {"duration": round(float(j.get("format", {}).get("duration") or 0), 3), "w": w, "h": h, "has_audio": any(s.get("codec_type") == "audio" for s in st),
            "cv": color_gap(v), **({"hdr": 1} if v.get("color_transfer") in HDR else {}), **({"turn": turn} if turn else {})}


HDR = ("arib-std-b67", "smpte2084")  # iPhone and camera HDR (HLG, PQ)


SDR_SIDE = 1440  # lines on the short side of the large copy


def _from_hdr(src: Path, out: Path, wait=None) -> bool:
    """HDR footage as a normal picture (BT.709), its bright parts rolled off instead of cut: browsers, titles and exports then all
    show the same colors. The graphics card does it when it can. `wait`: says when the work has to stand still for something more important."""
    from . import studio_fast
    it = probe(src)
    k = min(1.0, SDR_SIDE / max(1, min(it["w"], it["h"])))
    card, vulkan, cpu = studio_fast.hdr_ways(max(2, round(it["w"] * k / 2) * 2), max(2, round(it["h"] * k / 2) * 2), it.get("turn", 0))
    nv, x264 = ["-c:v", "h264_nvenc", "-preset", "p5", "-cq", "18", "-b:v", "0"], ["-c:v", "libx264", "-preset", "veryfast", "-crf", "17"]
    for (hw, vf), enc in ((card, nv), (vulkan, nv), (vulkan, x264), (cpu, x264)):
        r = _patient(["ffmpeg", "-v", "error", "-nostdin", "-y", *hw, "-i", str(src), "-map", "0:v:0", "-map", "0:a:0?", "-vf", vf, *enc, "-g", "60", "-colorspace", "bt709", "-color_primaries", "bt709",
                            "-color_trc", "bt709", "-c:a", "aac", "-b:a", "256k", "-fps_mode", "passthrough", "-enc_time_base", "demux",  # every picture at its own time: a phone does not film at an even rate
                      "-movflags", "+faststart", str(out)], wait)
        if r == 0 and out.is_file() and probe(out)["duration"]:
            return True
    out.unlink(missing_ok=True)
    return False


def _patient(args: list, wait=None) -> int:
    """Runs a program that stands still for as long as wait() says so. Returns its exit code."""
    import psutil
    p = subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=studio.NO_WINDOW)
    try:
        sandbox.end_with_us(p)
    except Exception:
        pass
    still, end = False, time.time() + 4 * 3600
    try:
        while p.poll() is None and time.time() < end:
            if wait and bool(wait()) != still:
                still = not still
                try:
                    for q in (me := psutil.Process(p.pid), *me.children(recursive=True)):  # the real FFmpeg may be a child of the one we started
                        (q.suspend if still else q.resume)()
                except psutil.Error:
                    pass
            try:
                p.wait(0.5)
            except subprocess.TimeoutExpired:
                pass
    finally:
        if p.poll() is None:
            sandbox.kill(p)
            p.wait(10)
    return p.returncode


def hdr_wait(mid: str) -> bool:
    """True while there is no picture of HDR footage in normal colors yet: neither the small copy nor the large one."""
    return bool((studio.media().get(mid) or {}).get("hdr")) and mid in _proxy_busy


_sdr_locks: dict = {}
_sdr_todo: list = []
_sdr_on = threading.Event()
_sdr_need: list = []  # copies somebody waits for: these never stand still


def ensure_sdr(mid: str, later: bool = False) -> None:
    """The large copy of HDR footage in normal colors, made now if it is not there yet. Tools that work on a whole file need it; editing and exports
    do not. `later`: nobody waits for it, so it stands still while a film is exported."""
    with studio._lock:
        gate = _sdr_locks.setdefault(mid, threading.Lock())
        if not later:
            _sdr_need.append(mid)
    try:
        _make_sdr(mid, gate)
    finally:
        if not later:
            with studio._lock:
                _sdr_need.remove(mid)


def _make_sdr(mid: str, gate) -> None:
    with gate:
        it = studio.media().get(mid) or {}
        if not it.get("hdr") or it.get("orig") or it.get("kind") != "video":
            return
        done = studio.DERIVED / "sdr" / f"{mid}.mp4"
        done.parent.mkdir(parents=True, exist_ok=True)
        part = done.with_name(f"{mid}.part.mp4")
        if not _from_hdr(Path(it["path"]), part, lambda: bool(studio._renders) and mid not in _sdr_need):
            raise studio.Problem(f"The HDR colors of {it['name']} could not be read.")
        part.replace(done)
        info = probe(done)
        with studio._lock:
            l = studio.media()
            if mid in l:
                l[mid].pop("turn", None)
                l[mid].update({"orig": l[mid]["path"], "path": str(done), **info, "hdr": 0})
                studio._write(studio.MEDIA, l)


def _whole(pr: dict) -> set:
    """The files whose pixels are worked on before the film is drawn (a green background taken out, a LUT): these need their copy in normal colors.
    All other HDR footage gets its normal colors in the export itself, only the frames that are used."""
    out = set()
    for c in [*pr.get("clips", []), *(pr.get("overlays") or [])]:
        if (c.get("tf") or {}).get("key") or c.get("key") or c.get("lut"):
            out.add(c.get("media"))
        if c.get("sub"):
            out |= _whole({**(c.get("subx") or {}), "clips": c["sub"]})
    return out


def ensure_all(pr: dict) -> None:
    """The copies a film can't do without. Called before the lock is taken: a copy can need a minute, and writes to Media itself."""
    m = studio.media()
    for k in _whole(pr):
        if (m.get(k) or {}).get("hdr") and Path(m[k]["path"]).is_file():
            ensure_sdr(k)


def _sdr_later(mid: str) -> None:
    """The large copies are made one after another, once all small ones are done, so that they never hold up the editing."""
    with studio._lock:
        if mid not in _sdr_todo:
            _sdr_todo.append(mid)
        if _sdr_on.is_set():
            return
        _sdr_on.set()

    def go():
        while True:
            while _proxy_busy or studio._renders:
                time.sleep(1)
            with studio._lock:
                if not _sdr_todo:
                    _sdr_on.clear()
                    return
                m = _sdr_todo.pop(0)
            try:
                ensure_sdr(m, True)
            except Exception as e:  # tried again when it is needed
                logging.getLogger("fulato_studio").warning("HDR copy of %s: %s", m, e)
    threading.Thread(target=go, daemon=True, name="hdr-copies").start()


def color_gap(v: dict) -> list | int:
    """Browsers only trust the color tags of a video when all three are there. Without them they guess from the height and
    take "full range" for "limited", so the preview has more contrast than the export. Returns [codec, matrix, full range]
    for such a video, else 0."""
    space, known = v.get("color_space", "unknown"), lambda k: v.get(k, "unknown") not in ("unknown", "unspecified", "reserved")
    if not v or all(known(k) for k in ("color_space", "color_transfer", "color_primaries")) or space not in ("bt709", "bt470bg", "smpte170m", "unknown", "unspecified"):
        return 0
    full = v.get("color_range") == "pc" or str(v.get("pix_fmt", "")).startswith("yuvj")
    hd, old = int(v.get("height") or 0) >= 720, space in ("bt470bg", "smpte170m")
    if not full and not (old and hd) and not (space == "bt709" and not hd):
        return 0
    return [v.get("codec_name", ""), 1 if space == "bt709" or (hd and not old) else 5, int(full)]


def media() -> dict:
    return studio._read(studio.MEDIA, {}) or {}


def add_media(path: str | Path, uid: str = "") -> dict:
    p = Path(path)
    if not p.is_file():
        raise studio.Problem(f"File not found: {p.name}")
    ext, is_raw = p.suffix.lower(), False
    from . import studio_media
    if ext in studio_media.PHOTO_EXT:  # camera RAW, TIFF, HEIC: opened as a picture every page can show; the original stays
        folder = studio.DERIVED / "photos"
        folder.mkdir(parents=True, exist_ok=True)
        is_raw = ext in studio_media.RAW_EXT
        p = studio_media.photo_file(p, folder)
        ext = p.suffix.lower()
    kind = "video" if ext in studio.VIDEO_EXT else "audio" if ext in studio.AUDIO_EXT else "image" if ext in studio.IMAGE_EXT else ""
    if not kind:
        raise studio.Problem("Only video, audio and picture files can be added.")
    if kind == "video" and ext == ".webm" and p.name.split("-", 1)[-1].startswith(("Camera ", "Screen ")) and not probe(p)["duration"]:
        p = _fix_recording(p)  # a browser recording (camera or screen) carries no length: made into a normal mp4 once
    with studio._lock:
        m = studio.media()
        for mid, it in m.items():
            if str(p) in (it["path"], it.get("orig")) and it.get("owner", "") == uid:  # never hand one account's media to another
                return {"id": mid, **it}
        info = probe(p) if kind != "image" else {"duration": 0, "has_audio": False, **_image_size(p)}
        if kind == "video" and not info["duration"]:
            raise studio.Problem("That video could not be read.")
        mid = secrets.token_hex(5)
        m[mid] = {"path": str(p), "name": p.name, "kind": kind, **info, "added": time.time(), "owner": uid, **({"raw": True} if is_raw else {})}
        studio._write(studio.MEDIA, m)
    from . import studio_set
    if m[mid].get("cv") or m[mid].get("hdr") or (_big(m[mid]) and studio_set.full(uid)["autoproxy"]):
        make_proxy(mid)  # big, or shown in wrong colors by browsers: a copy for editing starts at once, in the background
    return {"id": mid, **m[mid]}


def by_ai(m: dict, what: str) -> dict:
    """Remembers that a file was made or changed by an AI tool, for the disclosure list of a film."""
    with studio._lock:
        l = studio.media()
        if m.get("id") in l and l[m["id"]].get("ai") != what:
            l[m["id"]]["ai"] = what
            studio._write(studio.MEDIA, l)
    return {**m, "ai": what}


def _fix_recording(p: Path) -> Path:
    out = p.with_suffix(".mp4")
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(p), "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-r", "30",
                        "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k",
                        "-movflags", "+faststart", str(out)], capture_output=True, creationflags=studio.NO_WINDOW, timeout=3600)
    if r.returncode or not out.is_file():
        raise studio.Problem("The recording could not be saved.")
    try:
        p.unlink()
    except OSError:
        pass
    return out


def _image_size(p: Path) -> dict:
    from PIL import Image
    with Image.open(p) as im:
        return {"w": im.width, "h": im.height}


def media_for(uid: str, admin: bool, pr: dict | None = None) -> dict:
    """The files a person may see: the ones they added, plus the ones the open project uses. Paths stay on the PC."""
    used = {c["media"] for c in (pr or {}).get("clips", []) + (pr or {}).get("audio", []) + (pr or {}).get("overlays", [])}
    own = {k: it for k, it in studio.media().items() if admin or it.get("owner") == uid or k in used}
    if new := [k for k, it in own.items() if it.get("kind") == "video" and "cv" not in it]:
        _learn(new)
    gone = lost(own)
    return {k: {**{x: v for x, v in it.items() if x != "path"}, **({"proxy": st} if (st := proxy_state(k, it)) else {}), **({"lost": True} if k in gone else {})} for k, it in own.items()}


def lost(items: dict) -> set:
    """The files that are no longer where they were. A drive that is not there is asked only once."""
    roots: dict = {}
    out = set()
    for k, it in items.items():
        p = Path(it.get("path") or "")
        if p.anchor not in roots:
            roots[p.anchor] = os.path.exists(p.anchor)
        if not roots[p.anchor] or not os.path.isfile(p):
            out.add(k)
    return out


# ── proxies: a 720p copy of a big video, made in the background, used only while editing ──
_proxy_busy: set = set()
_gate: list = []


def _proxy_gate():
    """As many copies at once as this computer can make without slowing the editor down (studio_fast.workers)."""
    with studio._lock:
        if not _gate:
            _gate.append(threading.BoundedSemaphore(studio_fast.workers()))
        return _gate[0]


def _big(it: dict) -> bool:
    return it.get("kind") == "video" and max(int(it.get("w") or 0), int(it.get("h") or 0)) > 1920


_learning = threading.Lock()


def _learn(mids: list) -> None:
    """Videos added before `color_gap` existed are looked at once, in the background."""
    if not _learning.acquire(blocking=False):
        return

    def run():
        try:
            for mid in mids:
                try:
                    gap = probe(studio.media_path(mid)).get("cv", 0)
                except Exception:
                    gap = 0
                with studio._lock:
                    m = studio.media()
                    if mid in m:
                        m[mid]["cv"] = gap
                        studio._write(studio.MEDIA, m)
                if gap:
                    make_proxy(mid)
        finally:
            _learning.release()
    threading.Thread(target=run, daemon=True).start()


def proxy_file(mid: str) -> Path:
    return studio.PROXIES / f"{mid}.mp4"


PROXY = {"540": (540, 26, 15), "720": (720, 24, 15), "1080": (1080, 22, 15), "720i": (720, 24, 1)}  # Project Settings > Optimized media format: height, quality, key frames


def proxy_state(mid: str, it: dict) -> str:
    """"ready", "making", "none" (needed, not made yet) or "" (none needed)."""
    if proxy_file(mid).is_file():
        return "ready"
    if mid in _proxy_busy:
        return "making"
    return "none" if _big(it) or it.get("cv") or it.get("hdr") else ""


def make_proxy(mid: str, fmt: str = "720", again: bool = False) -> str:
    """`again` replaces a proxy that was made in another format."""
    it = studio.media().get(mid)
    if not it or it.get("kind") != "video":
        raise studio.Problem("Only videos get a proxy.")
    with studio._lock:
        if again and mid not in _proxy_busy:
            proxy_file(mid).unlink(missing_ok=True)
        if mid in _proxy_busy or proxy_file(mid).is_file():
            return proxy_state(mid, it)
        _proxy_busy.add(mid)
    threading.Thread(target=_proxy_run, args=(mid, fmt), daemon=True).start()
    return "making"


def _tag_copy(src: Path, out: Path, gap: list) -> bool:
    """The same pictures with the missing color tags written in: nothing is encoded again, so nothing is lost."""
    codec, mat, full = gap
    f = {"h264": "h264_metadata=colour_primaries=1:transfer_characteristics=1:matrix_coefficients={}:video_full_range_flag={}",
         "hevc": "hevc_metadata=colour_primaries=1:transfer_characteristics=1:matrix_coefficients={}:video_full_range_flag={}",
         "av1": "av1_metadata=color_primaries=1:transfer_characteristics=1:matrix_coefficients={}:color_range={}"}.get(codec)
    if not f:
        return False
    if codec == "av1":
        full = "pc" if full else "tv"
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-map", "0:v:0", "-map", "0:a:0?", "-c", "copy", "-bsf:v", f.format(mat, full),
                        *(["-tag:v", "hvc1"] if codec == "hevc" else []), "-movflags", "+faststart", str(out)], capture_output=True, creationflags=studio.NO_WINDOW, timeout=3600)
    return r.returncode == 0 and out.is_file()


def _proxy_run(mid: str, fmt: str = "720") -> None:
    try:
        with _proxy_gate():
            src = studio.media_path(mid)
            studio.PROXIES.mkdir(parents=True, exist_ok=True)
            tmp = studio.PROXIES / f"{mid}.part.mp4"
            from . import studio_set
            hw = bool(studio_set.full((studio.media().get(mid) or {}).get("owner", ""))["hwdec"])
            z, crf, gop = PROXY.get(fmt, PROXY["720"])
            it = studio.media().get(mid) or {}
            hdr = bool(it.get("hdr")) and not it.get("orig")  # straight from the original; the large copy comes later
            gap, tags = 0 if hdr else it.get("cv"), ""
            if gap and not _big(it) and _tag_copy(src, tmp, gap):
                tmp.replace(proxy_file(mid))
                return
            if gap:
                tags = f":in_range={'pc' if gap[2] else 'tv'}:in_color_matrix={'bt709' if gap[1] == 1 else 'bt601'}:out_range=tv:out_color_matrix=bt709,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv"
                z = z if _big(it) else min(1080, int(it.get("h") or z), int(it.get("w") or z)) // 2 * 2
            if "turn" not in it and not it.get("orig"):
                it = {**it, "turn": probe(src).get("turn", 0)}  # added before this was kept
            if studio_fast.small_copy(src, tmp, int(it.get("w") or 0), int(it.get("h") or 0), z, crf, gop, hdr, int(it.get("turn") or 0), tags, hw):
                tmp.replace(proxy_file(mid))
            else:
                tmp.unlink(missing_ok=True)
            if hdr:
                _sdr_later(mid)
    except Exception as e:
        logging.getLogger("fulato_studio").warning("editing copy of %s: %s", mid, e)
    finally:
        _proxy_busy.discard(mid)


def _used(pr: dict) -> set:
    out = {c.get("media") for k in ("clips", "audio", "overlays") for c in pr.get(k) or []} | studio_gfx.media_of(pr)
    for c in pr.get("clips") or []:
        if c.get("sub"):  # what a compound clip was made of comes back with Break apart
            out |= _used({**(c.get("subx") or {}), "clips": c["sub"]})
    return out


def may_use(mid: str, uid: str, admin: bool) -> bool:
    """A file is open to an admin, to the account that added it, and to the owner of a project that uses it."""
    it = studio.media().get(mid)
    if not it:
        return False
    if admin or it.get("owner") == uid:
        return True
    for p in studio.PROJECTS.glob("*.json"):
        pr = studio._read(p)
        if pr and pr.get("owner") == uid and mid in _used(pr):
            return True
    return False


def media_path(mid: str) -> Path:
    it = studio.media().get(mid)
    if not it:
        raise studio.Problem("Media not found.")
    if not Path(it["path"]).is_file():
        raise studio.Problem(f"The file {it['name']} is missing. Find it again on the Media page.")
    return Path(it["path"])


def thumb(mid: str) -> Path:
    t = studio.THUMBS / f"{mid}.jpg"
    if mid in studio.media() and t.exists():  # stays, also while the file itself is missing
        return t
    src, it = studio.media_path(mid), studio.media()[mid]
    if not t.exists() and it["kind"] != "audio":
        studio.THUMBS.mkdir(parents=True, exist_ok=True)
        at = min(1.0, it.get("duration", 0) / 3) if it["kind"] == "video" else 0
        # a picture has no time to go to: with "-ss 0" ffmpeg writes nothing for it
        subprocess.run(["ffmpeg", "-v", "error", "-y", *(["-ss", str(at)] if at else []), "-i", str(src), "-frames:v", "1",
                        "-vf", "scale=320:-2", str(t)], timeout=60, creationflags=studio.NO_WINDOW)
    if not t.exists():
        raise studio.Problem("No picture for this file.")
    return t


def picture_at(mid: str, at: float) -> bytes:
    """One picture of a video as JPEG, from the small editing copy when there is one; b"" when it can't be made quickly."""
    it = studio.media().get(mid)
    if not it or it["kind"] != "video" or not math.isfinite(at):
        return b""
    small = proxy_file(mid)
    if not small.is_file() and it.get("hdr"):
        return b""  # its colors would be wrong
    at = max(0.0, min(at, (it.get("duration") or 0) - 0.05))
    try:
        r = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{at:.3f}", "-i", str(small if small.is_file() else studio.media_path(mid)), "-frames:v", "1", "-vf", "scale='min(1280,iw)':-2", "-q:v", "4", "-f", "image2pipe", "-c:v", "mjpeg", "-"],
                           capture_output=True, timeout=10, creationflags=studio.NO_WINDOW)
    except (subprocess.TimeoutExpired, studio.Problem):
        return b""
    return r.stdout
