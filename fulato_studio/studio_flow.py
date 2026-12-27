"""Smooth slow motion: new in-between frames made from the optical flow between frames, on the GPU.

The flow comes from RAFT (torchvision, BSD licence; weights from download.pytorch.org, checked by SHA-256).
For each pair of frames the flow both ways is found at a reduced size, the in-between flows are estimated
from it (linear motion), both frames are warped to the in-between moment and blended; where the two warped
frames disagree (something was hidden in one of them) the nearer frame is used."""
from __future__ import annotations

import hashlib
import subprocess
import threading
import urllib.request
from pathlib import Path

from . import sandbox
from .config import ROOT

RAFT_URL = "https://download.pytorch.org/models/raft_large_C_T_SKHT_V2-ff5fadd5.pth"
RAFT_SHA = "ff5fadd56d26b40647388883af1547351ea17868b765c05b27231e72dd16a322"
RAFT_BYTES = 21106607
RAFT_FILE = ROOT / "data" / "models" / "raft" / "raft_large_C_T_SKHT_V2-ff5fadd5.pth"
NO_WINDOW = 0x08000000
_net = None
_load = threading.Lock()


class FlowError(Exception):
    pass


def _sha(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()


def _weights() -> Path:
    if RAFT_FILE.is_file() and RAFT_FILE.stat().st_size == RAFT_BYTES and _sha(RAFT_FILE) == RAFT_SHA:
        return RAFT_FILE
    RAFT_FILE.parent.mkdir(parents=True, exist_ok=True)
    tmp = RAFT_FILE.with_suffix(".part")
    try:
        urllib.request.urlretrieve(RAFT_URL, tmp)
    except OSError as e:
        tmp.unlink(missing_ok=True)
        raise FlowError("The motion model could not be downloaded. Check the internet connection.") from e
    if tmp.stat().st_size != RAFT_BYTES or _sha(tmp) != RAFT_SHA:
        tmp.unlink(missing_ok=True)
        raise FlowError("The downloaded motion model did not match its checksum, so it was not used.")
    tmp.replace(RAFT_FILE)
    return RAFT_FILE


def _model():
    global _net
    with _load:
        if _net is None:
            import torch
            from torchvision.models.optical_flow import raft_large
            if not torch.cuda.is_available():
                raise FlowError("Smooth slow motion needs an NVIDIA graphics card.")
            net = raft_large(weights=None, progress=False)
            net.load_state_dict(torch.load(_weights(), map_location="cpu", weights_only=True))
            _net = net.eval().cuda()
        return _net


def _probe(src: Path) -> tuple[int, int]:
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height",
                        "-of", "csv=p=0", str(src)], capture_output=True, text=True, creationflags=NO_WINDOW)
    w, h = (int(x) for x in r.stdout.strip().split(",")[:2])
    return w, h


def slow(src: Path, out: Path, a: float, b: float, k: int, fps: int, audio: bool, enc: list, snd: list, step=None) -> None:
    """Frames a..b of src played k times slower at fps, with k-1 new frames between each pair."""
    import numpy as np
    import torch
    import torch.nn.functional as F

    net = _model()
    w, h = _probe(src)
    w2, h2 = w - w % 2, h - h % 2
    s = min(1.0, 960 / max(w2, h2))  # the flow is found at most 960 px wide, then scaled up
    fw, fh = max(64, int(w2 * s) // 8 * 8), max(64, int(h2 * s) // 8 * 8)
    rd = subprocess.Popen(["ffmpeg", "-v", "error", "-ss", f"{a:.3f}", "-t", f"{b - a:.3f}", "-i", str(src), "-vf",
                           f"fps={fps},scale={w2}:{h2}", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
                          stdout=subprocess.PIPE, creationflags=NO_WINDOW)
    tmp = out.with_name(out.stem + ".part" + out.suffix)
    af = ",".join(["atempo=0.5"] * {2: 1, 4: 2, 8: 3}[k])
    wr = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w2}x{h2}", "-r", str(fps),
                           "-i", "-", *(["-ss", f"{a:.3f}", "-t", f"{b - a:.3f}", "-i", str(src), "-map", "0:v", "-map", "1:a:0?",
                                         "-af", af] if audio else []), *enc, *(snd if audio else ["-an"]), "-shortest", str(tmp)],
                          stdin=subprocess.PIPE, creationflags=NO_WINDOW)
    size = w2 * h2 * 3
    total = max(1, int((b - a) * fps))
    ys, xs = torch.meshgrid(torch.arange(h2, device="cuda"), torch.arange(w2, device="cuda"), indexing="ij")
    base = torch.stack((xs, ys), 0).float()[None]  # 1x2xHxW pixel grid

    def tens(buf):
        return torch.from_numpy(np.frombuffer(buf, np.uint8).copy()).cuda().view(h2, w2, 3).permute(2, 0, 1)[None].float() / 255

    def warp(img, flow):  # backward warp: sample img at grid + flow
        g = base + flow
        g = torch.stack((g[:, 0] / (w2 - 1) * 2 - 1, g[:, 1] / (h2 - 1) * 2 - 1), -1)
        return F.grid_sample(img, g, mode="bilinear", padding_mode="border", align_corners=True)

    try:
        prev = rd.stdout.read(size)
        if len(prev) < size:
            raise FlowError("No picture could be read from that part of the clip.")
        i0, n = tens(prev), 0
        with torch.inference_mode():
            while True:
                nxt = rd.stdout.read(size)
                wr.stdin.write(prev)
                if len(nxt) < size:
                    for _ in range(k - 1):  # hold the last frame so the length stays k times
                        wr.stdin.write(prev)
                    break
                i1 = tens(nxt)
                small = F.interpolate(torch.cat((i0, i1)), size=(fh, fw), mode="bilinear", align_corners=False) * 2 - 1
                fl = net(torch.cat((small[:1], small[1:])).contiguous(), torch.cat((small[1:], small[:1])).contiguous(), num_flow_updates=12)[-1]
                fl = F.interpolate(fl, size=(h2, w2), mode="bilinear", align_corners=False)
                fl[:, 0] *= w2 / fw
                fl[:, 1] *= h2 / fh
                f01, f10 = fl[:1], fl[1:]
                still = torch.exp(-(i0 - i1).abs().amax(1, keepdim=True) / 0.03)  # what does not move stays exactly as it is
                still = -F.max_pool2d(-still, 5, 1, 2)  # ...but not right next to something that moves
                for j in range(1, k):
                    t = j / k
                    ft0 = -(1 - t) * t * f01 + t * t * f10
                    ft1 = (1 - t) * (1 - t) * f01 - t * (1 - t) * f10
                    w0, w1 = warp(i0, ft0), warp(i1, ft1)
                    conf = torch.exp(-(w0 - w1).abs().mean(1, keepdim=True) / 0.08)
                    mid = conf * ((1 - t) * w0 + t * w1) + (1 - conf) * (w0 if t < 0.5 else w1)
                    mid = still * ((1 - t) * i0 + t * i1) + (1 - still) * mid
                    wr.stdin.write((mid[0].clamp(0, 1) * 255).round().byte().permute(1, 2, 0).contiguous().cpu().numpy().tobytes())
                prev, i0, n = nxt, i1, n + 1
                if step:
                    step(min(99, int(n * 100 / total)))
        wr.stdin.close()
        if wr.wait() != 0 or not tmp.is_file():
            raise FlowError("The slow-motion clip could not be saved.")
        tmp.replace(out)
    finally:
        try:
            sandbox.kill(rd)
        except OSError:
            pass
        if wr.poll() is None:
            try:
                wr.stdin.close()
            except OSError:
                pass
            sandbox.kill(wr)
        tmp.unlink(missing_ok=True)
        torch.cuda.empty_cache()
