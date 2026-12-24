"""Clip fixes for the Video Studio editor, made on this PC with what is already here (numpy, torch, ffmpeg):

* colour match: the grade (exposure, temperature, tint, contrast, saturation) that makes one clip look like another.
  It is solved with the same formulas as the preview (app/src/grade.ts) and the export, and comes back as a normal
  grade, so the user can still change or undo it.
* face retouch: smooth skin and a brighter face, as a new copy of the clip (the original is kept). Faces and body skin
  are found with MediaPipe (or, in the older mode, skin by its colour) and smoothed with an edge-preserving (guided)
  filter so eyes, hair and edges stay sharp. Faces and bodies can also be made slimmer (a smooth warp).

Run as `python -m fulato_studio.studio_fix retouch <src> <out> <smooth 0-100> <bright 0-100>` for the heavy part (own
process, so the GPU memory is freed when it ends).
"""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

import numpy as np

from .config import ROOT
from . import studio
from .studio import Problem, NO_WINDOW

KEYS = ("exposure", "temperature", "tint", "contrast", "saturation")
LIM = {"exposure": 1.5, "temperature": 1.0, "tint": 1.0, "contrast": 1.0, "saturation": 1.0}
LUMA = np.array([0.2126, 0.7152, 0.0722])


# ── colour match ─────────────────────────────────────────────────────────────
def _frames(mid: str, a: float, b: float, n: int = 6) -> np.ndarray:
    """A few small frames from the part of the file a clip uses (0..1 RGB, shape N x 72 x 128 x 3)."""
    it = studio.media()[mid]
    src = studio.media_path(mid)
    times = [0.0] if it["kind"] == "image" else list(np.linspace(a + (b - a) * 0.08, b - (b - a) * 0.08, n))
    out = []
    for t in times:
        r = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{max(0.0, t):.3f}", "-i", str(src), "-frames:v", "1",
                            "-vf", "scale=128:72", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
                           capture_output=True, timeout=60, creationflags=NO_WINDOW)
        if len(r.stdout) == 128 * 72 * 3:
            out.append(np.frombuffer(r.stdout, np.uint8).reshape(72, 128, 3))
    if not out:
        raise Problem("Could not read the pictures of the clip.")
    return np.stack(out).astype(np.float32) / 255.0


def primary(x: np.ndarray, adj: dict) -> np.ndarray:
    """grade.ts `primary()` for the five keys colour match uses (same order and numbers)."""
    g = lambda k: float(adj.get(k) or 0)  # noqa: E731
    x = x * 2.0 ** g("exposure")
    T, t = g("temperature"), g("tint")
    x = x + np.array([T * .08 + t * .04, -t * .08, -(T * .08 - t * .04)], np.float32)
    x = (x - .5) * max(0.0, 1 + g("contrast")) + .5
    sl = (x @ LUMA)[..., None]
    return sl + (x - sl) * max(0.0, 1 + g("saturation"))


def _stats(x: np.ndarray) -> np.ndarray:
    y = np.clip(x, 0, 1)
    l = y @ LUMA
    sat = y.max(-1) - y.min(-1)
    return np.array([l.mean(), l.std(), sat.mean(), (y[..., 0] - y[..., 2]).mean(), (y[..., 1] - (y[..., 0] + y[..., 2]) / 2).mean()])


def match(mid: str, a: float, b: float, ref: str, ra: float, rb: float, ref_adjust: dict, uid: str, admin: bool) -> dict:
    """The five grade values that make clip `mid` (a..b) look like clip `ref` (ra..rb, with its own grade)."""
    for m in (mid, ref):
        if not studio.may_use(m, uid, admin) or studio.media().get(m, {}).get("kind") not in ("video", "image"):
            raise Problem("Pick two video or picture clips.")
    want = _stats(primary(_frames(ref, ra, rb), {k: ref_adjust.get(k, 0) for k in KEYS if isinstance(ref_adjust.get(k, 0), (int, float))}))
    x = _frames(mid, a, b)
    p = np.zeros(len(KEYS))
    scale = np.array([0.25, 0.25, 0.25, 0.04, 0.04])  # how much each stat matters (luma, spread, saturation, warm, green)

    def err(q):
        return (_stats(primary(x, dict(zip(KEYS, q)))) - want) / scale
    for _ in range(12):  # Gauss-Newton with a small damping, inside the slider limits
        e = err(p)
        J = np.stack([(err(p + d) - e) / 1e-3 for d in np.eye(len(KEYS)) * 1e-3], 1)
        step = np.linalg.solve(J.T @ J + 0.02 * np.eye(len(KEYS)), J.T @ e)
        p = np.clip(p - step, [-LIM[k] for k in KEYS], [LIM[k] for k in KEYS])
        if np.abs(step).max() < 1e-3:
            break
    return {k: round(float(v), 3) for k, v in zip(KEYS, p)}


# ── face retouch ─────────────────────────────────────────────────────────────
def _box(x, r: int):
    import torch.nn.functional as F
    return F.avg_pool2d(F.pad(x, (r, r, r, r), mode="replicate"), 2 * r + 1, stride=1)


def _retouch(img, smooth: float, bright: float, area=None):
    """img: torch tensor 1 x 3 x H x W, 0..1. Smooths and lifts skin (or the given area); everything else stays as it was."""
    import torch
    H = img.shape[-2]
    k = max(2, H // 180)
    if area is not None:
        skin = _box(torch.clamp(area, 0, 1), k)
    else:
        r, g, b = img[:, 0:1], img[:, 1:2], img[:, 2:3]
        y = 0.299 * r + 0.587 * g + 0.114 * b
        cr = (r - y) * 0.713 + 0.5
        cb = (b - y) * 0.564 + 0.5
        soft = lambda v, lo, hi, w: torch.clamp((v - lo) / w, 0, 1) * torch.clamp((hi - v) / w, 0, 1)  # noqa: E731
        skin = soft(cr, 0.53, 0.70, 0.03) * soft(cb, 0.33, 0.52, 0.03) * torch.clamp((y - 0.12) / 0.1, 0, 1)
        skin = _box(_box(skin, k), k)  # soft edges, no blocks
    # guided filter (each channel guides itself): flat areas get smooth, edges keep their contrast
    rad, eps = max(3, H // 90), (0.04 + 0.1 * smooth) ** 2
    m = _box(img, rad)
    var = _box(img * img, rad) - m * m
    A = var / (var + eps)
    B = m - A * m
    sm = _box(A, rad) * img + _box(B, rad)
    w = skin * (0.35 + 0.6 * smooth) * (1 if smooth > 0 else 0)
    out = img * (1 - w) + sm * w
    if bright > 0:  # lift the face gently, more in its darker parts, a touch warmer
        lift = skin * bright * 0.16
        out = out + lift * (1 - out) * torch.tensor([1.0, 0.96, 0.9], device=img.device).view(1, 3, 1, 1)
    return torch.clamp(out, 0, 1)


# ── people: where faces and skin are (MediaPipe), for face-only retouch and slimming ──
MP_DIR = ROOT / "data" / "models" / "mediapipe"


class People:
    """Per frame: face skin, body skin and person maps (H x W, 0..1, smoothed over time) and the faces' points."""

    def __init__(self, dev):
        from mediapipe.tasks import python as mpt
        from mediapipe.tasks.python import vision
        seg_m, face_m = MP_DIR / "selfie_multiclass_256x256.tflite", MP_DIR / "face_landmarker.task"
        if not seg_m.is_file() or not face_m.is_file():
            raise RuntimeError("The face and body models are not on this PC; run scripts/get-models.py")
        self.seg = vision.ImageSegmenter.create_from_options(vision.ImageSegmenterOptions(
            base_options=mpt.BaseOptions(model_asset_path=str(seg_m)), output_confidence_masks=True, output_category_mask=False))
        self.face = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(
            base_options=mpt.BaseOptions(model_asset_path=str(face_m)), num_faces=6))
        self.dev, self.prev, self.pts_prev = dev, None, []

    def __call__(self, rgb: np.ndarray):
        import mediapipe as mp
        import torch
        import torch.nn.functional as F
        h, w = rgb.shape[:2]
        s = min(1.0, 640 / max(h, w))
        small = np.ascontiguousarray(rgb) if s == 1 else np.ascontiguousarray(
            F.interpolate(torch.from_numpy(rgb.copy()).permute(2, 0, 1)[None].float(), scale_factor=s, mode="area")[0].permute(1, 2, 0).byte().numpy())
        im = mp.Image(image_format=mp.ImageFormat.SRGB, data=small)
        conf = self.seg.segment(im).confidence_masks  # 0 background, 1 hair, 2 body skin, 3 face skin, 4 clothes, 5 other
        m = torch.from_numpy(np.stack([conf[k].numpy_view()[..., 0] if conf[k].numpy_view().ndim == 3 else conf[k].numpy_view()
                                       for k in (3, 2, 0)])).float()[None].to(self.dev)
        m = F.interpolate(m, size=(h, w), mode="bilinear", align_corners=False)
        m = torch.stack([m[:, 0], m[:, 1], 1 - m[:, 2]], 1)  # face skin, body skin, person
        m = m if self.prev is None else self.prev * 0.45 + m * 0.55  # steady from frame to frame
        self.prev = m
        faces = []
        for lm in self.face.detect(im).face_landmarks:
            faces.append(np.array([[p.x * w, p.y * h] for p in lm], np.float32))
        if self.pts_prev and len(self.pts_prev) == len(faces):  # match by order (MediaPipe keeps it steady) and smooth
            faces = [a * 0.5 + b * 0.5 if a.shape == b.shape else a for a, b in zip(faces, self.pts_prev)]
        self.pts_prev = faces
        return m[:, 0:1], m[:, 1:2], m[:, 2:3], faces


def _slim(img, faces, person, slim: float, body: float):
    """Narrower faces (lower cheeks and jaw pulled in) and a narrower body, as one smooth warp."""
    import torch
    import torch.nn.functional as F
    _, _, H, W = img.shape
    ys = torch.arange(H, device=img.device, dtype=torch.float32)[:, None]
    xs = torch.arange(W, device=img.device, dtype=torch.float32)[None, :]
    dx = torch.zeros(H, W, device=img.device)
    face_zone = torch.zeros(H, W, device=img.device)
    for f in faces if slim > 0 or body > 0 else []:
        cx, top, chin = f[1, 0], (f[33, 1] + f[263, 1]) / 2, f[152, 1]
        hw = max(4.0, abs(f[454, 0] - f[234, 0]) / 2)
        fh = max(4.0, chin - top)
        u = (xs - float(cx)) / (hw * 1.15)
        vy = torch.clamp((ys - float(top)) / fh, 0, 1) * torch.clamp((float(chin) + fh * 0.35 - ys) / (fh * 0.35), 0, 1)
        prof = u * torch.exp(-(u * u) * 0.9)
        dx += slim * 0.38 * hw * prof * vy
        face_zone = torch.maximum(face_zone, torch.exp(-((xs - float(cx)) / (hw * 1.6)) ** 2 - ((ys - float((top + chin) / 2)) / (fh * 1.5)) ** 2))
    if body > 0:
        p = person[0, 0]
        tot = p.sum()
        if tot > H * W * 0.01:
            cx = float((p * xs).sum() / tot)
            hw = max(8.0, float(torch.sqrt((p * (xs - cx) ** 2).sum() / tot)) * 1.7)
            k = max(3, (W // 30) | 1)
            near = F.avg_pool2d(F.avg_pool2d(p[None, None], k, 1, k // 2), k, 1, k // 2)[0, 0]  # the body and a little around it
            u = (xs - cx) / hw
            dx += body * 0.32 * hw * u * torch.exp(-(u * u) * 0.5) * near * (1 - face_zone * 0.85)
    if not bool(dx.abs().max() > 0.05):
        return img
    gx = (xs + dx) / (W - 1) * 2 - 1
    gy = (ys.expand(H, W)) / (H - 1) * 2 - 1
    grid = torch.stack([gx.expand(H, W), gy], -1)[None]
    return F.grid_sample(img, grid, mode="bilinear", padding_mode="border", align_corners=True)


def _one(t, rgb, people, smooth: float, bright: float, where: str, slim: float, body: float):
    """One frame: t is 1 x 3 x H x W (0..1) on the device, rgb the same frame as uint8 H x W x 3."""
    if people is None:
        return _retouch(t, smooth, bright) if smooth or bright else t
    face, skin, person, faces = people(rgb)
    if smooth or bright:
        t = _retouch(t, smooth, bright, face if where == "f" else (face + skin).clamp(0, 1))
    return _slim(t, faces, person, slim, body) if slim or body else t


def retouch_file(src: Path, out: Path, smooth: float, bright: float, where: str = "c", slim: float = 0, body: float = 0) -> None:
    """where: f = faces only, s = face and body skin (both found with MediaPipe), c = any skin-coloured area."""
    import torch
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    people = People(dev) if where in ("f", "s") or slim or body else None
    if src.suffix.lower() in studio.IMAGE_EXT:
        from PIL import Image
        rgb = np.asarray(Image.open(src).convert("RGB"))
        t = torch.from_numpy(rgb.astype(np.float32) / 255).permute(2, 0, 1)[None].to(dev)
        with torch.no_grad():
            res = (_one(t, rgb, people, smooth, bright, where, slim, body)[0].permute(1, 2, 0).cpu().numpy() * 255 + 0.5).astype(np.uint8)
        Image.fromarray(res).save(out)
        return
    info = json.loads(subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,avg_frame_rate",
                                      "-of", "json", str(src)], capture_output=True, text=True, creationflags=NO_WINDOW).stdout)["streams"][0]
    w, h = int(info["width"]) // 2 * 2, int(info["height"]) // 2 * 2
    num, den = (info.get("avg_frame_rate") or "30/1").split("/")
    fps = round(float(num) / max(1.0, float(den)), 3) if float(num) else 30.0
    dec = subprocess.Popen(["ffmpeg", "-v", "error", "-i", str(src), "-vf", f"fps={fps},scale={w}:{h}", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
                           stdout=subprocess.PIPE, creationflags=NO_WINDOW)
    tmp = out.with_name(out.stem + ".part" + out.suffix)
    enc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{w}x{h}", "-r", str(fps), "-i", "-",
                            "-i", str(src), "-map", "0:v", "-map", "1:a?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
                            "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-shortest", str(tmp)], stdin=subprocess.PIPE, creationflags=NO_WINDOW)
    n = w * h * 3
    with torch.no_grad():
        while True:
            buf = dec.stdout.read(n)
            if len(buf) < n:
                break
            rgb = np.frombuffer(buf, np.uint8).reshape(h, w, 3)
            t = torch.from_numpy(rgb.copy()).to(dev).permute(2, 0, 1)[None].float() / 255
            res = (_one(t, rgb, people, smooth, bright, where, slim, body) * 255 + 0.5).to(torch.uint8)[0].permute(1, 2, 0).contiguous().cpu().numpy()
            enc.stdin.write(res.tobytes())
    enc.stdin.close()
    dec.wait()
    if enc.wait() or not tmp.exists():
        tmp.unlink(missing_ok=True)
        raise RuntimeError("encoding failed")
    tmp.replace(out)


def retouch(src: Path, out: Path, smooth: int, bright: int, where: str = "c", slim: int = 0, body: int = 0) -> None:
    """Runs the retouch in its own process (GPU memory is given back when it ends)."""
    py = ROOT / ".venv" / "Scripts" / "python.exe"
    r = subprocess.run([str(py if py.exists() else sys.executable), "-m", "fulato_studio.studio_fix", "retouch", str(src), str(out), str(smooth), str(bright),
                        where, str(slim), str(body)],
                       cwd=ROOT, capture_output=True, text=True, encoding="utf-8", errors="replace", creationflags=NO_WINDOW, timeout=7200)
    if r.returncode or not out.exists():
        raise Problem("Could not retouch the clip: " + ((r.stderr or "").strip().splitlines() or ["failed"])[-1][:200])


if __name__ == "__main__":
    if len(sys.argv) in (6, 9) and sys.argv[1] == "retouch":
        more = sys.argv[6:] if len(sys.argv) == 9 else ["c", "0", "0"]
        retouch_file(Path(sys.argv[2]), Path(sys.argv[3]), int(sys.argv[4]) / 100, int(sys.argv[5]) / 100, more[0], int(more[1]) / 100, int(more[2]) / 100)
