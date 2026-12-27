"""Keeps the subject in the picture when a film gets another shape. Faces are found several times a second, and the frame follows them like the camera of a
calm operator: it rests while the person stays near the middle, moves softly when they walk, never shakes, and starts afresh at every cut."""
from __future__ import annotations

import hashlib
import json
import os
import subprocess
from pathlib import Path

import numpy as np

from . import sandbox

W = 640  # the faces are looked for in pictures this wide
MOST = 180  # keyframes of one clip
REST = 0.13  # how far from the middle the subject may go before the frame follows, as a share of the frame
SOFT = 0.45  # seconds: how softly it starts and stops
NO_WINDOW = 0x08000000 if os.name == "nt" else 0


class Faces:
    """The face finder that comes with the studio; OpenCV's own when that model is not there."""

    def __init__(self):
        from .studio_fix import MP_DIR
        self.det = self.casc = None
        model = MP_DIR / "blaze_face_short_range.tflite"
        try:
            if not model.is_file():
                raise FileNotFoundError(model)
            from mediapipe.tasks import python as mpt
            from mediapipe.tasks.python import vision
            self.det = vision.FaceDetector.create_from_options(vision.FaceDetectorOptions(base_options=mpt.BaseOptions(model_asset_path=str(model)), min_detection_confidence=0.6))
        except Exception:  # no model, or a system that mediapipe does not run on
            import cv2
            self.casc = cv2.CascadeClassifier(cv2.data.haarcascades + "haarcascade_frontalface_default.xml")

    def __call__(self, a: np.ndarray) -> list[tuple]:
        """Boxes (left, top, width, height) as shares of the picture, and how sure it is."""
        import cv2
        h, w = a.shape[:2]
        if self.casc is not None:
            return [(x / w, y / h, bw / w, bh / h) for x, y, bw, bh in self.casc.detectMultiScale(cv2.cvtColor(a, cv2.COLOR_RGB2GRAY), 1.15, 6, minSize=(max(18, h // 14),) * 2)]
        import mediapipe as mp
        out, side = [], min(w, h)
        for x in sorted({0, (w - side) // 2, w - side}) if w >= h else [0]:  # the model sees a square, so a wide picture is looked at in three parts
            for y in [0] if w >= h else sorted({0, (h - side) // 2, h - side}):
                for d in self.det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(a[y:y + side, x:x + side]))).detections:
                    b = d.bounding_box
                    f = ((x + b.origin_x) / w, (y + b.origin_y) / h, b.width / w, b.height / h, d.categories[0].score)
                    cx, cy = f[0] + f[2] / 2, f[1] + f[3] / 2
                    if not any(q[0] < cx < q[0] + q[2] and q[1] < cy < q[1] + q[3] for q in out):
                        out.append(f)
        return out

    def close(self) -> None:
        if self.det:
            self.det.close()


def follow(faces: list[list[tuple]]) -> list[tuple | None]:
    """One face through all moments: a large one, and the same one as long as it is there (the best way through all of them)."""
    n, best, back = len(faces), [], []
    for i in range(n):
        size = max((f[2] for f in faces[i]), default=1)
        here, frm = [], []
        for f in faces[i]:
            v, k = -1.2 * (1 - f[2] / size) + 2 * ((f[4] if len(f) > 4 else 1) - 1), -1
            j = next((j for j in range(i - 1, max(-1, i - 9), -1) if faces[j]), None)
            if j is not None:
                cost = [best[j][q] - 5 * (abs(f[0] + f[2] / 2 - g[0] - g[2] / 2) + 0.5 * abs(f[1] + f[3] / 2 - g[1] - g[3] / 2)) for q, g in enumerate(faces[j])]
                k = int(np.argmax(cost))
                v, k = v + cost[k], (j, k)
            here.append(v)
            frm.append(k)
        best.append(here)
        back.append(frm)
    out: list[tuple | None] = [None] * n
    i = next((i for i in range(n - 1, -1, -1) if faces[i]), None)
    if i is None:
        return out
    k = int(np.argmax(best[i]))
    while True:
        out[i] = faces[i][k]
        if back[i][k] == -1:
            i = next((q for q in range(i - 1, -1, -1) if faces[q]), None)
            if i is None:
                return out
            k = int(np.argmax(best[i]))
        else:
            i, k = back[i][k]


def steady(x: np.ndarray, dt: float, part: float) -> np.ndarray:
    """Where the middle of the frame is, for a subject at x (0 to 1): at rest while the subject stays near, soft when it goes."""
    n = len(x)
    if n > 4:  # one wrong find does not move the camera
        p = np.pad(x, 2, mode="edge")
        x = np.median(np.stack([p[i:i + n] for i in range(5)]), axis=0)
    lim = part * REST
    if np.percentile(x, 97) - np.percentile(x, 3) < 2.2 * lim:
        return np.full(n, float(np.median(x)))
    cam, at = np.empty(n), float(np.median(x[: max(1, round(0.8 / dt))]))
    going = False
    for i, v in enumerate(x):
        d = v - at
        if abs(d) > lim:
            going = True
        if going:
            at += d * min(1.0, dt / 0.35)  # it goes all the way to the middle, then rests again
            if abs(v - at) < lim * 0.12:
                going = False
        cam[i] = at
    r = max(1, round(3 * SOFT / dt))
    k = np.exp(-0.5 * (np.arange(-r, r + 1) * dt / SOFT) ** 2)
    ahead = np.r_[cam[min(n - 1, round(0.2 / dt)):], np.full(min(n - 1, round(0.2 / dt)), cam[-1])]  # the film is known beforehand: the frame is not late
    return np.convolve(np.pad(ahead, r, mode="edge"), k / k.sum(), "valid")


def thin(t: np.ndarray, v: np.ndarray, most: int) -> list[int]:
    """The points that are needed to draw the line (Douglas and Peucker), not more than `most`."""
    tol = 0.0015
    while True:
        keep, todo = {0, len(t) - 1}, [(0, len(t) - 1)]
        while todo:
            a, b = todo.pop()
            if b - a < 2:
                continue
            d = np.abs(v[a:b + 1] - (v[a] + (v[b] - v[a]) * (t[a:b + 1] - t[a]) / max(1e-9, t[b] - t[a])))
            i = a + int(d.argmax())
            if d.max() > tol:
                keep.add(i)
                todo += [(a, i), (i, b)]
        if len(keep) <= max(2, most):
            return sorted(keep)
        tol *= 1.6


def _shots(small: np.ndarray, rate: float) -> list[int]:
    """The first picture of every shot after the first one."""
    from .measure import _curve
    if len(small) < 3:
        return []
    pix, col = _curve(small)
    out = []
    for i in range(len(pix)):
        near = np.r_[pix[max(0, i - 6):i], pix[i + 1:i + 7]]
        if pix[i] > 0.05 and pix[i] > 2.5 * float(np.median(near) if len(near) else 0) + 0.02 and col[i] > 0.12 and (not out or i + 1 - out[-1] > rate * 0.3):
            out.append(i + 1)
    return out


def _pictures(src: Path, a: float, b: float, rate: float, w: int, h: int):
    """Small pictures of a part of a file, one after another. The graphics card opens and shrinks them when it can: six times as fast for 4K."""
    from . import studio, studio_fast
    pick, end = f"fps={rate}:round=near", "format=rgb24"
    turn = studio.probe(src).get("turn", 0)
    x, y = (h, w) if turn in (90, 270) else (w, h)
    spin = f",{studio_fast.TURN[turn]}" if turn in studio_fast.TURN else ""
    ways = [(["-hwaccel", "cuda", "-hwaccel_output_format", "cuda", *(["-display_rotation:v:0", "0"] if turn else [])], f"{pick},scale_cuda={x}:{y}:format=yuv420p,hwdownload,format=yuv420p{spin},{end}")] if studio_fast.cuda() else []
    for first, vf in [*ways, ([], f"{pick},scale={w}:{h}:flags=area,{end}")]:
        p = subprocess.Popen(["ffmpeg", "-v", "error", "-nostdin", *first, "-ss", f"{a:.3f}", "-t", f"{max(0.05, b - a):.3f}", "-i", str(src), "-an", "-sn", "-vf", vf, "-f", "rawvideo", "-"],
                             stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, creationflags=NO_WINDOW)
        n = 0
        try:
            while len(buf := p.stdout.read(w * h * 3)) == w * h * 3:
                n += 1
                yield np.frombuffer(buf, np.uint8).reshape(h, w, 3)
        finally:
            p.stdout.close()
            sandbox.kill(p)
            p.wait()
        if n:
            return


def look(src: Path, a: float, b: float, w: int, h: int, step=None) -> dict:
    """Watches a part of a file: the moments, the face at each (or None) and where a new shot begins (exact to a picture)."""
    import cv2
    rate = 8.0 if b - a <= 240 else 5.0 if b - a <= 900 else 3.0
    H = max(2, round(W * h / max(1, w) / 2) * 2) if w >= h else W
    ww = W if w >= h else max(2, round(W * w / max(1, h) / 2) * 2)
    faces, small, some, find = [], [], [], Faces()
    every = max(1, round(rate / 2))
    try:
        for f in _pictures(src, a, b, rate, ww, H):
            if len(faces) % every == 0:  # for the parts without a face
                some.append(cv2.resize(f, (160, max(2, round(160 * H / ww / 2) * 2)), interpolation=cv2.INTER_AREA))
            faces.append(find(f))
            small.append(cv2.resize(f, (96, 54), interpolation=cv2.INTER_AREA).astype(np.float32) / 255)
            if step and len(faces) % 40 == 0:
                step(min(1.0, len(faces) / max(1, (b - a) * rate)))
    finally:
        find.close()
    if not faces:
        return {"t": np.zeros(0), "faces": [], "new": [], "at": [], "some": [], "every": 1}
    new, at = [], []
    for i in _shots(np.stack(small), rate):  # the picture where the new shot begins
        lo, exact = a + (i - 1) / rate - 0.04, a + (i - 0.5) / rate
        q = np.array(list(_pictures(src, max(a, lo), min(b, lo + 1 / rate + 0.12), 60, 96, 54)), np.float32)
        if len(q) > 1:
            d = np.abs(np.diff(q, axis=0)).mean((1, 2, 3)) / 255
            exact = max(a, lo) + (int(d.argmax()) + 1) / 60
            if len(d) > 5 and np.sort(d)[-3] > 0.4 * d.max():
                continue  # the change goes over many pictures: a quick turn of the camera, not a cut
        new.append(i)
        at.append(exact)
    return {"t": a + np.arange(len(faces)) / rate, "faces": faces, "new": new, "at": at, "some": some, "every": every}


def frame(src: Path, kind: str, a: float, b: float, size: tuple[int, int], to: tuple[int, int], speed: float = 1, still: bool = False, step=None) -> dict:
    """The framing of a clip in a frame of the size `to`: {"fx", "fy"} and, when the frame has to move, {"kf": {"fx": [...]}} in seconds of the clip."""
    from . import studio_ai
    (w, h), (fw, fh) = size, to
    part = (fw / fh) / (w / h)  # how much of the picture is seen, side to side (below 1) or top to bottom (above 1)
    wide = part < 1
    if not wide:
        part = 1 / part
    if part > 0.995:
        return {"fx": 0.5, "fy": 0.5}
    axis = 0 if wide else 1
    key = "fx" if wide else "fy"
    lean = 0.5 if wide else 0.4  # a face sits a little above the middle

    def place(c):
        return np.clip((np.asarray(c) - part * lean) / (1 - part), 0, 1)
    if kind != "video":
        x, y, face = studio_ai.subject(src, 0, 0.2, w, h)
        return {"fx": 0.5, "fy": 0.5, key: round(float(place((x, y)[axis])), 3)}
    got = look(src, a, b, w, h, step)
    n, faces = len(got["t"]), got["faces"]
    ends = [0, *got["new"], n]
    starts, rows = [a, *got["at"]], []
    for i, (p, q) in enumerate(zip(ends, ends[1:])):
        one = follow(faces[p:q])
        have = [k for k, f in enumerate(one) if f]
        s0, s1 = starts[i], starts[i + 1] if i + 1 < len(starts) else b
        if q <= p:
            rows.append((s0, np.array([0.0]), np.array([0.5])))
        elif len(have) < max(1, 0.15 * (q - p)):  # no face in this shot: what stands out most, and the frame rests
            some = got["some"][-(-p // got["every"]):-(-q // got["every"])]
            x, y, _ = studio_ai.subject(src, s0 + 0.04, max(s0 + 0.24, s1 - 0.04), w, h, np.stack(some) if some else None)
            rows.append((s0, np.array([0.0]), np.array([float(place((x, y)[axis]))])))
        else:
            mid = np.interp(np.arange(q - p), have, [one[k][axis] + one[k][axis + 2] / 2 for k in have])
            dt = float(got["t"][1] - got["t"][0]) if n > 1 else 0.1
            v = place(steady(mid, dt, part))
            rows.append((s0, np.maximum(0, got["t"][p:q] - s0), v))
    flat = [v for _, _, v in rows]
    first = round(float(flat[0][0] if len(flat[0]) == 1 else np.median(flat[0])), 3)
    if still or all(np.ptp(v) < 0.004 for v in flat) and max(abs(float(v[0]) - float(flat[0][0])) for v in flat) < 0.02:
        return {"fx": 0.5, "fy": 0.5, key: first if not still else round(float(np.median(np.concatenate(flat))), 3)}
    pts = []
    for i, (s0, t, v) in enumerate(rows):
        t0 = (s0 - a) / speed
        for k in thin(t, v, max(2, MOST // len(rows) - 1)) if len(v) > 1 and np.ptp(v) >= 0.004 else [0]:
            pts.append([round(t0 + float(t[k]) / speed, 3), round(float(v[k]), 4)])
        if i + 1 < len(rows):
            pts[-1] = [*pts[-1][:2], -1]  # it stays there until the cut
    out: list = []
    for q in pts[:200]:
        if out and q[0] <= out[-1][0]:
            out[-1] = q
        else:
            out.append(q)
    return {"fx": 0.5, "fy": 0.5, key: round(out[0][1], 3), "kf": {key: out}}


def clip(c: dict, it: dict, to: tuple[int, int], still: bool = False, step=None, look_only: bool = False) -> dict | None:
    """The framing of a clip of a film in a frame of the size `to`. The answer is kept, so that a second time costs nothing. `look_only`: only a kept answer."""
    from . import studio
    if abs((it.get("w") or 1) / max(1, it.get("h") or 1) - to[0] / to[1]) < 0.005 or c.get("fit", "cover") != "cover":
        return {"fx": 0.5, "fy": 0.5}
    try:
        stamp = Path(it["path"]).stat().st_mtime_ns
    except OSError:
        return {"fx": 0.5, "fy": 0.5}
    a, b = (c["in"], c["out"]) if it["kind"] == "video" else (0, 1)
    key = hashlib.sha1(json.dumps([1, c["media"], stamp, round(a, 3), round(b, 3), round(to[0] / to[1], 4), c.get("speed") or 1, still]).encode()).hexdigest()[:20]
    f = studio.DERIVED / "framing" / f"{key}.json"
    if (had := studio._read(f)) is not None:
        return had
    if look_only:
        return None
    copy = studio.proxy_file(c["media"])  # the small copy for editing shows the same, and is read much faster
    got = frame(copy if it["kind"] == "video" and copy.is_file() else Path(it["path"]), it["kind"], a, b, (it["w"], it["h"]), to, c.get("speed") or 1, still, step)
    f.parent.mkdir(parents=True, exist_ok=True)
    studio._write(f, got)
    return got


def _same_place(c: dict, it: dict, was: tuple[int, int], to: tuple[int, int]) -> dict | None:
    """Framing that was chosen for one shape, carried over to another one: the same thing stays in the middle."""
    r = it["w"] / max(1, it["h"])
    p, q = (was[0] / was[1]) / r, (to[0] / to[1]) / r
    if (p < 1) != (q < 1) or p == 1 or q > 0.995 and q < 1.005:
        return None
    key = "fx" if p < 1 else "fy"
    p, q = (p, q) if p < 1 else (1 / p, 1 / q)
    pts = (c.get("kf") or {}).get(key)
    if not pts and abs(c.get(key, 0.5) - 0.5) < 1e-6:
        return None

    def on(v):
        return round(float(min(1, max(0, (v * (1 - p) + p / 2 - q / 2) / (1 - q)))), 4)
    return {"fx": 0.5, "fy": 0.5, key: on(c.get(key, 0.5)), **({"kf": {key: [[t, on(v), *z] for t, v, *z in pts]}} if pts else {})}


def film(pr: dict, to: tuple[int, int], media: dict, step=None, look_only: bool = False) -> list | None:
    """The clips of a film, framed for another shape. What was framed by hand or followed somebody keeps its subject; the others are looked at."""
    out, n = [], len(pr["clips"])
    for i, c in enumerate(pr["clips"]):
        it = media.get(c["media"]) or {}
        if it.get("kind") not in ("video", "image") or c.get("fit", "cover") != "cover" or not it.get("w"):
            out.append(c)
            continue
        got = _same_place(c, it, (pr["w"], pr["h"]), to) or clip(c, it, to, bool(c.get("ramp")), (lambda k, i=i: step((i + k) / n)) if step else None, look_only)
        if got is None:
            return None
        kf = {k: v for k, v in (c.get("kf") or {}).items() if k not in ("fx", "fy")} | (got.get("kf") or {})
        out.append({**{k: v for k, v in c.items() if k != "kf"}, "fx": got["fx"], "fy": got["fy"], **({"kf": kf} if kf else {})})
        if step:
            step((i + 1) / n)
    return out
