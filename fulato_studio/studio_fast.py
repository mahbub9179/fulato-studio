"""Quick work on big files: which encoder of this computer really works, and how a small editing copy is made from a big video.

Every way is tried in turn, from the graphics card down to the processor alone, so the result is the same everywhere and only the time differs."""
from __future__ import annotations

import os
import platform
import subprocess
import sys
import threading
from pathlib import Path

NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
_lock = threading.Lock()
_found: dict = {}
VAAPI = "/dev/dri/renderD128"
# name: (arguments before the input, end of the filter chain, how a quality 0 (best) to 51 is given)
H264 = {"h264_nvenc": ([], "", lambda q, fast: ["-preset", "p1" if fast else "p5", "-rc", "vbr", "-cq", str(q), "-b:v", "0"]),
        "h264_videotoolbox": ([], "", lambda q, fast: ["-q:v", str(max(20, 100 - q * 2)), "-allow_sw", "0"] if platform.machine() == "arm64" else ["-b:v", f"{round(18000 * 2 ** ((19 - q) / 6))}k", "-allow_sw", "0"]),  # Macs with an Intel chip know no quality, only a rate
        "h264_amf": ([], ",format=nv12", lambda q, fast: ["-quality", "speed" if fast else "balanced", "-rc", "cqp", "-qp_i", str(q), "-qp_p", str(min(51, q + 2))]),
        "h264_qsv": ([], ",format=nv12", lambda q, fast: ["-preset", "veryfast" if fast else "medium", "-global_quality", str(max(1, q))]),
        "h264_vaapi": (["-vaapi_device", VAAPI], ",format=nv12,hwupload", lambda q, fast: ["-qp", str(q)]),
        "libx264": ([], "", lambda q, fast: ["-preset", "veryfast" if fast else "medium", "-crf", str(q)])}
KIND = {"h264_nvenc": "nvenc", "h264_videotoolbox": "vt", "h264_amf": "amf", "h264_qsv": "qsv", "h264_vaapi": "vaapi", "libx264": "cpu"}  # as in deliver.json
NAMES = {"nvenc": "NVIDIA NVENC", "amf": "AMD AMF", "qsv": "Intel QuickSync", "vt": "Apple VideoToolbox", "vaapi": "VAAPI", "cpu": "Processor"}


def run(args: list, timeout: float = 4 * 3600) -> bool:
    return subprocess.run(["ffmpeg", "-v", "error", "-nostdin", "-y", *map(str, args)], capture_output=True, creationflags=NO_WINDOW, timeout=timeout).returncode == 0


def real(name: str, codec: str = "h264") -> str:
    """The FFmpeg name of the same encoder for H.265."""
    return name if codec == "h264" else name.replace("libx264", "libx265").replace("h264_", "hevc_")


def works(name: str, codec: str = "h264", w: int = 640, h: int = 360) -> bool:
    """A real test encode of a few pictures: a name in FFmpeg's list says nothing about this computer, and a card that makes HD may refuse
    a very small or a very large picture."""
    if name == "libx264":
        return True
    pre, tail, q = H264[name]
    try:
        return run([*pre, "-f", "lavfi", "-i", f"color=c=gray:s={w}x{h}:r=30:d=0.2", "-vf", "format=yuv420p" + tail, "-c:v", real(name, codec), *q(24, True), "-f", "null", "-"], 30)
    except (OSError, subprocess.TimeoutExpired):
        return False


def encoder(codec: str = "h264", w: int = 640, h: int = 360, only: tuple = ()) -> str:
    """The quickest encoder that really works here for pictures of this size, found once: a key of H264. The processor is always the last one.
    `only`: the kinds the person allows (KIND)."""
    key = (codec, w, h, tuple(only))
    with _lock:
        if key not in _found:
            here = {"h264_videotoolbox": sys.platform == "darwin", "h264_amf": sys.platform != "darwin", "h264_qsv": sys.platform != "darwin", "h264_vaapi": os.path.exists(VAAPI) and (not only or set(only) - {"cpu"})}
            _found[key] = next(k for k in H264 if k == "libx264" or here.get(k, True) and (not only or k == "h264_vaapi" or KIND[k] in only) and works(k, codec, w, h))
        return _found[key]


def cuda() -> bool:
    """True when the graphics card can also open and shrink the video itself."""
    with _lock:
        if "cuda" not in _found:
            _found["cuda"] = False
            try:
                _found["cuda"] = run(["-init_hw_device", "cuda=cu:0", "-filter_hw_device", "cu", "-f", "lavfi", "-i", "color=c=gray:s=640x360:r=30:d=0.1", "-vf", "format=nv12,hwupload,scale_cuda=320:180", "-f", "null", "-"], 30)
            except (OSError, subprocess.TimeoutExpired):
                pass
        return _found["cuda"]


def vulkan() -> bool:
    with _lock:
        if "vulkan" not in _found:
            try:
                _found["vulkan"] = run(["-init_hw_device", "vulkan=vk:0", "-f", "lavfi", "-i", "color=c=gray:s=320x180:r=30:d=0.1", "-vf", "libplacebo=w=160:h=90:format=yuv420p", "-f", "null", "-"], 30)
            except (OSError, subprocess.TimeoutExpired):
                _found["vulkan"] = False
        return _found["vulkan"]


def workers() -> int:
    """How many videos are worked on at once: three on a card with room for them, two on a quick processor, else one."""
    if encoder() == "h264_nvenc":
        try:
            r = subprocess.run(["nvidia-smi", "--query-gpu=memory.free", "--format=csv,noheader,nounits"], capture_output=True, text=True, creationflags=NO_WINDOW, timeout=10).stdout
            free = max(int(x) for x in r.split())
            return 3 if free > 5000 else 2 if free > 2500 else 1
        except (OSError, ValueError, subprocess.TimeoutExpired):
            return 2
    return 2 if (os.cpu_count() or 1) >= 8 or encoder() != "libx264" else 1


TURN = {90: "transpose=clock", 180: "hflip,vflip", 270: "transpose=cclock"}
TO_SDR = "tonemapping=bt.2390:colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv:format=yuv420p"  # the same curve as the full-size copy
TO_SDR_CPU = "zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p"


def hdr_ways(w: int, h: int, turn: int = 0, first: str = "", deep: bool = False) -> list:
    """How HDR footage becomes a normal picture of w x h, quickest way first: [(arguments before the input, filters)]. `w`, `h`: as it is shown;
    `turn`: how far a phone turned it; `first`: filters that choose the frames, so that only those are converted."""
    sdr = TO_SDR.replace("yuv420p", "yuv420p10le") if deep else TO_SDR
    first, vk = first and first + ",", ["-init_hw_device", "vulkan=vk:0", "-filter_hw_device", "vk"]
    return [([*vk, "-hwaccel", "vulkan", "-hwaccel_device", "vk", "-hwaccel_output_format", "vulkan", "-display_rotation:v:0", "0"],  # opened, turned, shrunk and colored without leaving the card
             f"{first}libplacebo=rotate={turn % 360}:w={w}:h={h}:{sdr}"),
            ([*vk, "-hwaccel", "auto"], f"{first}libplacebo=w={w}:h={h}:{sdr}"),
            ([], f"{first}scale={w}:{h}:flags=bicubic,{TO_SDR_CPU}")]


def small_copy(src: Path, out: Path, w: int, h: int, short: int, quality: int, gop: int, hdr: bool, turn: int = 0, tags: str = "", hw: bool = True) -> bool:
    """A small H.264 copy for editing, straight from the original. `w`, `h`: the size as it is shown; `turn`: how far a phone turned it."""
    k = min(1.0, short / max(1, min(w, h)))
    W, H = max(2, round(w * k / 2) * 2), max(2, round(h * k / 2) * 2)
    enc = encoder() if hw else "libx264"
    pre, tail, q = H264[enc]
    turn = turn % 360
    end = ["-c:v", enc, *q(quality, True), "-g", str(gop), "-pix_fmt", "yuv420p"] if not tail else ["-c:v", enc, *q(quality, True), "-g", str(gop)]
    end += [*(["-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"] if hdr else []), "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", out]
    maps, ways = ["-map", "0:v:0", "-map", "0:a:0?"], []
    if hw and cuda() and enc == "h264_nvenc" and not tags:
        a, b = (H, W) if turn in (90, 270) else (W, H)  # the card shrinks the picture as it lies in the file, then it is turned
        still = ["-display_rotation:v:0", "0"] if turn else []
        spin = f",{TURN[turn]}" if turn in TURN else ""
        if hdr and vulkan():  # all of it on the card; else colors change on the small picture: a tenth of the work of doing it in 4K
            ways.append(hdr_ways(W, H, turn)[0])
            ways.append((["-init_hw_device", "vulkan=vk:0", "-init_hw_device", "cuda=cu:0", "-filter_hw_device", "vk", "-hwaccel", "cuda", "-hwaccel_device", "cu", "-hwaccel_output_format", "cuda", *still],
                         f"scale_cuda={a}:{b}:format=p010le,hwdownload,format=p010le,libplacebo={TO_SDR}{spin}"))
        elif hdr:
            ways.append((["-hwaccel", "cuda", "-hwaccel_output_format", "cuda", *still], f"scale_cuda={a}:{b}:format=p010le,hwdownload,format=p010le,{TO_SDR_CPU}{spin}"))
        else:
            ways.append((["-hwaccel", "cuda", "-hwaccel_output_format", "cuda", *still], f"scale_cuda={a}:{b}:format=yuv420p" + (f",hwdownload,format=yuv420p{spin}" if spin else "")))
    if hdr and hw and vulkan():  # what the card cannot read (ProRes, for example): shrunk by the processor, the colors still on the card
        ways.append((["-init_hw_device", "vulkan=vk:0", "-filter_hw_device", "vk", "-hwaccel", "auto"], f"scale={W}:{H}:flags=bicubic,format=p010le,libplacebo={TO_SDR}"))
    for accel in (["-hwaccel", "auto"], []) if hw else ([],):
        ways.append((accel, f"scale={W}:{H}:flags=bicubic{tags}" + (f",{TO_SDR_CPU}" if hdr else "")))
    for first, vf in ways:
        if run([*pre, *first, "-i", src, *maps, "-vf", vf + tail, *(end if "scale_cuda" not in vf or "hwdownload" in vf else [x for i, x in enumerate(end) if x not in ("-pix_fmt", "yuv420p")])]) and out.is_file() and out.stat().st_size:
            return True
    if enc != "libx264":  # the card gave up in the middle: the processor always can
        return small_copy(src, out, w, h, short, quality, gop, hdr, turn, tags, False)
    out.unlink(missing_ok=True)
    return False
