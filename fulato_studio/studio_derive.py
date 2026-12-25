"""Copies made from a media file: green screen, reversed, steady, slow, curve speed. A part of studio.py."""
from __future__ import annotations

import os
import re
import subprocess
from pathlib import Path

from . import studio


def _keyed(src: Path, mid: str, color: str, strength: float, kind: str) -> Path:
    """A copy of an overlay with its green (or any colour) background made see-through. Made once and kept."""
    studio.KEYED.mkdir(parents=True, exist_ok=True)
    tag = f"{mid}-{color[1:]}-{int(strength * 100)}"
    if kind == "image":
        out = studio.KEYED / f"{tag}.png"
        if not out.exists():
            from PIL import Image
            im = Image.open(src).convert("RGBA")
            kr, kg, kb = (int(color[i:i + 2], 16) for i in (1, 3, 5))
            lim = 442 * strength * 1.6
            px = [(r, g, b, 0 if ((r - kr) ** 2 + (g - kg) ** 2 + (b - kb) ** 2) ** 0.5 < lim else a)
                  for r, g, b, a in im.getdata()]
            im.putdata(px)
            im.save(out)
        return out
    out = studio.KEYED / f"{tag}.webm"
    if not out.exists():
        tmp = out.with_suffix(".part.webm")
        r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-vf",
                            f"scale='min(1280,iw)':-2,chromakey=0x{color[1:]}:{strength}:0.08,format=yuva420p",
                            "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-auto-alt-ref", "0", "-b:v", "5M",
                            "-deadline", "realtime", "-cpu-used", "8", "-an", str(tmp)],
                           capture_output=True, text=True, creationflags=studio.NO_WINDOW)
        if r.returncode or not tmp.exists():
            raise studio.Problem("Could not remove the background colour: " + r.stderr.strip()[-200:])
        os.replace(tmp, out)
    return out


def _ff(args: list, out: Path, what: str) -> Path:
    tmp = out.with_name(out.stem + ".part" + out.suffix)
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", *args, str(tmp)], capture_output=True, text=True, creationflags=studio.NO_WINDOW)
    if r.returncode or not tmp.exists():
        tmp.unlink(missing_ok=True)
        raise studio.Problem(f"Could not {what}: " + (r.stderr.strip()[-200:] or "ffmpeg failed"))
    os.replace(tmp, out)
    return out


def derive(mid: str, op: str, at: float, uid: str, admin: bool, to: float = 0) -> dict:
    """Make a new media item from one the user owns: reversed or stabilised video, or a still frame.
    Made once and kept; the original file is never changed."""
    if not studio.may_use(mid, uid, admin):
        raise studio.Problem("Media not found.")
    it = studio.media().get(mid)
    if not it:
        raise studio.Problem("Media not found.")
    if it["kind"] == "video" and it.get("hdr") and not it.get("orig") and op != "freeze":  # work on a whole file: from its copy in normal colors
        studio.ensure_sdr(mid)
        it = studio.media()[mid]
    src, stem = Path(it["path"]), Path(it["name"]).stem[:60]
    folder = studio.DERIVED / mid
    folder.mkdir(parents=True, exist_ok=True)
    enc = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p"]
    snd = ["-c:a", "aac", "-b:a", "192k"] if it.get("has_audio") else ["-an"]
    if op == "freeze":
        if it["kind"] == "image":
            return {"id": mid, **it}
        if it["kind"] != "video":
            raise studio.Problem("Pick a video clip.")
        t = max(0.0, min(float(at), max(0.0, it["duration"] - 0.05)))
        out = folder / f"{stem} frame {t:.2f}s.png"
        if not out.exists():
            from . import studio_fast
            now = studio.probe(src) if it.get("hdr") else {}
            ways = studio_fast.hdr_ways(now["w"], now["h"], now.get("turn") or 0) if now.get("hdr") else [([], "")]
            for i, (pre, vf) in enumerate(ways):
                try:
                    _ff([*pre, "-ss", f"{t:.3f}", "-i", str(src), "-frames:v", "1", *(["-vf", vf] if vf else [])], out, "grab the frame")
                    break
                except studio.Problem:
                    if i == len(ways) - 1:
                        raise
    elif op == "reverse":
        if it["kind"] != "video":
            raise studio.Problem("Only videos can be reversed.")
        out = folder / f"{stem} reversed.mp4"
        if not out.exists():
            # reverse in 4-second pieces so long clips do not fill the memory, then join them last-first
            parts, k, dur = [], 0, it["duration"]
            while k * 4 < dur:
                pp = folder / f"rev{k:04d}.mp4"
                _ff(["-ss", str(k * 4), "-t", "4", "-i", str(src), "-vf", "reverse",
                     *(["-af", "areverse"] if it.get("has_audio") else []), *enc, *snd], pp, "reverse the video")
                parts.append(pp)
                k += 1
            lst = folder / "rev.txt"
            lst.write_text("".join(f"file '{p.name}'\n" for p in reversed(parts)), encoding="utf-8")
            try:
                _ff(["-f", "concat", "-safe", "0", "-i", str(lst), "-c", "copy"], out, "reverse the video")
            finally:
                for p in parts:
                    p.unlink(missing_ok=True)
                lst.unlink(missing_ok=True)
    elif op == "stabilize":
        if it["kind"] != "video":
            raise studio.Problem("Only videos can be stabilised.")
        out = folder / f"{stem} steady.mp4"
        if not out.exists():
            # two passes (vidstab): measure the shake, then move each frame back along a smoothed path and zoom
            # in just enough to hide the edges. The measurements file sits next to the output (a plain name, so
            # ffmpeg's filter text needs no Windows-path escaping).
            trf = folder / "shake.trf"
            r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-vf", "vidstabdetect=shakiness=6:accuracy=12:result=shake.trf",
                                "-f", "null", "-"], cwd=folder, capture_output=True, text=True, creationflags=studio.NO_WINDOW)
            if r.returncode or not trf.exists():
                _ff(["-i", str(src), "-vf", "deshake=rx=48:ry=48:edge=mirror,scale=trunc(iw/2)*2:trunc(ih/2)*2", *enc, *snd], out, "stabilise the video")
            else:
                try:
                    tmp = folder / "steady.part.mp4"
                    r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-vf",
                                        "vidstabtransform=input=shake.trf:smoothing=24:optzoom=1:zoomspeed=0.2:interpol=bicubic,unsharp=5:5:0.6,scale=trunc(iw/2)*2:trunc(ih/2)*2",
                                        *enc, *snd, tmp.name], cwd=folder, capture_output=True, text=True, creationflags=studio.NO_WINDOW)
                    if r.returncode or not tmp.exists():
                        tmp.unlink(missing_ok=True)
                        raise studio.Problem("Could not stabilise the video: " + (r.stderr.strip()[-200:] or "ffmpeg failed"))
                    os.replace(tmp, out)
                finally:
                    trf.unlink(missing_ok=True)
    elif op in ("cutout", "cutout-main"):  # -main: only the person whose face counts most, not the others or a building
        from . import cutout
        if it["kind"] not in ("video", "image"):
            raise studio.Problem("Pick a video or picture clip.")
        main = op == "cutout-main"
        out = folder / f"{stem}{' main' if main else ''} cutout.{'png' if it['kind'] == 'image' else 'webm'}"
        if not out.exists():
            try:
                if it["kind"] == "image":
                    cutout.cut_image(src, out, main)
                else:
                    cutout.cut_video(src, out, float(it.get("duration") or 0), bool(it.get("has_audio")), main)
            except studio.Problem:
                raise
            except Exception as e:  # noqa: BLE001 - shown to the user
                raise studio.Problem(str(e)[:300] or "Could not remove the background.")
    elif op == "deflicker":
        if it["kind"] != "video":
            raise studio.Problem("Remove flicker works on video clips.")
        out = folder / f"{stem} deflickered.mp4"
        if not out.exists():  # evens out the brightness from frame to frame (lights on mains power, time-lapses)
            _ff(["-i", str(src), "-vf", "deflicker=size=9:mode=pm,scale=trunc(iw/2)*2:trunc(ih/2)*2", *enc, *snd], out, "remove the flicker")
    elif re.fullmatch(r"mblur-[2-8]", op):
        if it["kind"] != "video":
            raise studio.Problem("Motion blur works on video clips.")
        n = int(op[6:])
        out = folder / f"{stem} motion blur {n}.mp4"
        if not out.exists():  # each frame blended with its neighbours: movement smears, still parts stay sharp
            w = " ".join(str(min(k + 1, n - k)) for k in range(n))
            _ff(["-i", str(src), "-vf", f"tmix=frames={n}:weights='{w}',scale=trunc(iw/2)*2:trunc(ih/2)*2", *enc, *snd], out, "add motion blur")
    elif re.fullmatch(r"retouch-\d{1,3}-\d{1,3}(-[fsc]-\d{1,3}-\d{1,3})?", op):
        from . import studio_fix
        if it["kind"] not in ("video", "image"):
            raise studio.Problem("Face retouch works on video and picture clips.")
        bits = op.split("-")[1:]
        sm, br = (min(100, int(v)) for v in bits[:2])
        where, slim, body = (bits[2], min(100, int(bits[3])), min(100, int(bits[4]))) if len(bits) == 5 else ("c", 0, 0)
        if not (sm or br or slim or body):
            raise studio.Problem("Turn up one of the sliders first.")
        tag = f"{sm}-{br}" if len(bits) == 2 else f"{sm}-{br}-{where}-{slim}-{body}"
        out = folder / f"{stem} retouch {tag}.{'png' if it['kind'] == 'image' else 'mp4'}"
        if not out.exists():
            studio_fix.retouch(src, out, sm, br, where, slim, body)
    elif op.startswith("ramp-") and op[5:] in RAMPS:
        if it["kind"] != "video":
            raise studio.Problem("Curve speed works on video clips.")
        a = max(0.0, min(float(at), it["duration"] - 0.2))
        b = max(a + 0.2, min(float(to or it["duration"]), it["duration"]))
        out = folder / f"{stem} {op} {a:.2f}-{b:.2f}.mp4"
        if not out.exists():
            _ramp(src, out, a, b, RAMPS[op[5:]], folder, enc, snd, bool(it.get("has_audio")))
    elif op in SMOOTH:
        if it["kind"] != "video":
            raise studio.Problem("Smooth slow motion works on video clips.")
        k = SMOOTH[op]
        a = max(0.0, min(float(at), it["duration"] - 0.2))
        b = max(a + 0.2, min(float(to or it["duration"]), it["duration"], a + 20))
        out = folder / f"{stem} smooth {k}x {a:.2f}-{b:.2f}.mp4"
        if not out.exists():
            fps = max(24, min(60, round(_fps(src) or 30)))
            # new in-between frames from the optical flow between frames (RAFT on the GPU), so it plays smooth, not in steps
            from . import studio_flow, studio_tools
            with studio_tools._gpu:
                try:
                    studio_flow.slow(src, out, a, b, k, fps, bool(it.get("has_audio")), enc, ["-c:a", "aac", "-b:a", "192k"])
                except studio_flow.FlowError as e:
                    raise studio.Problem(str(e))
    else:
        raise studio.Problem("Unknown tool.")
    return studio.add_media(out, uid)


SMOOTH = {"smooth-2": 2, "smooth-4": 4, "smooth-8": 8}  # smooth slow motion: how many times slower (at most 20 s of the source)


def _fps(src: Path) -> float:
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=avg_frame_rate", "-of", "csv=p=0", str(src)],
                       capture_output=True, text=True, creationflags=studio.NO_WINDOW)
    try:
        n, d = (r.stdout.strip() or "0/1").split("/")
        return float(n) / float(d or 1)
    except (ValueError, ZeroDivisionError):
        return 0.0


# Curve speed presets: speed at evenly spaced points across the clip (smoothly joined).
RAMPS = {"montage": [1, 3, 0.4, 3, 1], "hero": [2.5, 2.5, 0.3, 2.5, 2.5], "bullet": [3, 0.25, 0.25, 0.25, 3],
         "jump": [1, 1, 6, 1, 1], "flash-in": [5, 2, 1, 1, 1], "flash-out": [1, 1, 1, 2, 5]}


def ramp_speed(pts: list, u: float) -> float:
    """Speed at position u (0..1) of the clip: cosine-smoothed between the preset points."""
    import math
    x = max(0.0, min(1.0, u)) * (len(pts) - 1)
    i = min(int(x), len(pts) - 2)
    k = (1 - math.cos((x - i) * math.pi)) / 2
    return pts[i] + (pts[i + 1] - pts[i]) * k


def _atempo(sp: float) -> str:
    """atempo only takes 0.5..2 per stage, so chain stages."""
    st = []
    while sp > 2:
        st.append("atempo=2"); sp /= 2
    while sp < 0.5:
        st.append("atempo=0.5"); sp /= 0.5
    st.append(f"atempo={sp:.4f}")
    return ",".join(st)


def _ramp(src: Path, out: Path, a: float, b: float, pts: list, folder: Path, enc: list, snd: list, has_audio: bool) -> None:
    """Cut [a, b] into short pieces, play each at its curve speed, then join them."""
    n = max(8, min(40, int((b - a) * 4)))
    parts = []
    try:
        for k in range(n):
            s0, ln = a + (b - a) * k / n, (b - a) / n
            sp = ramp_speed(pts, (k + 0.5) / n)
            pp = folder / f"ramp{k:03d}.mp4"
            _ff(["-ss", f"{s0:.4f}", "-t", f"{ln:.4f}", "-i", str(src),
                 "-vf", f"setpts=(PTS-STARTPTS)/{sp:.4f},fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2",
                 *(["-af", f"asetpts=PTS-STARTPTS,{_atempo(sp)}"] if has_audio else []), *enc, *snd], pp, "change the speed")
            parts.append(pp)
        lst = folder / "ramp.txt"
        lst.write_text("".join(f"file '{x.name}'\n" for x in parts), encoding="utf-8")
        try:
            _ff(["-f", "concat", "-safe", "0", "-i", str(lst), "-c", "copy"], out, "change the speed")
        finally:
            lst.unlink(missing_ok=True)
    finally:
        for x in parts:
            x.unlink(missing_ok=True)


def _clean(mid: str) -> Path:
    from . import studio_ai
    return studio_ai.clean(mid)
