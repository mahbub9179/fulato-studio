"""Thumbnails: the best moments of a film, a face that is easy to see, the person in front of a calm background, and big designed words.

* moments: looks through the parts of the files that are in the film. A picture is good when it is sharp (not smeared by movement), well lit, and
  shows a face with open eyes and an expression. Around the best ones every picture is looked at once more.
* lift: light and contrast for the face, only as much as it needs, and never flat: skin keeps its own tone.
* plan: one thumbnail as a few numbers (frame, zoom, words with their place). The Thumbnail Studio opens the same numbers, so all of it can be
  changed by hand. The words go where they are largest without touching the face.
* draw: the finished picture.
"""
from __future__ import annotations

import io
import re
import secrets
import shutil
import subprocess
import tempfile
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

from . import reframe, studio
from .studio import NO_WINDOW, Problem

SIZES = {"16:9": (1280, 720), "9:16": (1080, 1920), "1:1": (1080, 1080)}
DESIGNS = ("power", "slab", "solid", "sticker")  # for one after another, when none is chosen
SIDE, MOST_PARTS, NEAR = 640, 48, 0.4
_one = threading.Semaphore(2)


# ── the best moments ────────────────────────────────────────────────────────
class Look:
    """Eyes and expression of a face. Without the model nothing is known about them (None)."""

    def __init__(self):
        from .studio_fix import MP_DIR
        self.det, model = None, MP_DIR / "face_landmarker.task"
        try:
            if model.is_file():
                from mediapipe.tasks import python as mpt
                from mediapipe.tasks.python import vision
                self.det = vision.FaceLandmarker.create_from_options(vision.FaceLandmarkerOptions(base_options=mpt.BaseOptions(model_asset_path=str(model)), num_faces=1,
                                                                                                  min_face_detection_confidence=0.3, output_face_blendshapes=True))
        except Exception:  # a system that mediapipe does not run on
            self.det = None

    def __call__(self, a: np.ndarray, box: tuple) -> tuple[float, float] | None:
        """(how open the eyes are, how strong the expression is), each 0 to 1."""
        if not self.det:
            return None
        import cv2
        import mediapipe as mp
        h, w = a.shape[:2]
        cx, cy, r = (box[0] + box[2] / 2) * w, (box[1] + box[3] / 2) * h, 0.95 * max(box[2] * w, box[3] * h)
        l, t, r2, b = (int(max(0, cx - r)), int(max(0, cy - r)), int(min(w, cx + r)), int(min(h, cy + r)))
        if r2 - l < 24 or b - t < 24:
            return None
        cut = a[t:b, l:r2]
        k = 320 / max(cut.shape[:2])
        got = self.det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(cv2.resize(cut, None, fx=k, fy=k, interpolation=cv2.INTER_CUBIC if k > 1 else cv2.INTER_AREA))))
        if not got.face_blendshapes:
            return None
        s = {c.category_name: c.score for c in got.face_blendshapes[0]}
        both = lambda n: (s.get(n + "Left", 0) + s.get(n + "Right", 0)) / 2  # noqa: E731
        return 1 - max(s.get("eyeBlinkLeft", 0), s.get("eyeBlinkRight", 0)), min(1.0, max(both("mouthSmile"), 1.1 * s.get("jawOpen", 0), both("eyeWide"), 0.8 * s.get("browInnerUp", 0)))

    def close(self) -> None:
        if self.det:
            self.det.close()


def judge(a: np.ndarray, find, look) -> dict:
    """What can be said about one picture (RGB)."""
    import cv2
    h, w = a.shape[:2]
    g = cv2.cvtColor(a, cv2.COLOR_RGB2GRAY)
    faces = [f for f in find(a) if f[3] * h >= 26]
    box = max(faces, key=lambda f: f[2] * f[3] * (f[4] if len(f) > 4 else 1), default=None)
    part, side = g, 480
    if box:
        l, t, r, b = (int(max(0, box[0]) * w), int(max(0, box[1]) * h), int(min(1, box[0] + box[2]) * w), int(min(1, box[1] + box[3]) * h))
        if r - l < 16 or b - t < 16:
            box = None
        else:
            part, side = g[t:b, l:r], 128
    k = side / max(part.shape)
    small = cv2.GaussianBlur(cv2.resize(part, None, fx=k, fy=k, interpolation=cv2.INTER_AREA if k < 1 else cv2.INTER_CUBIC), (0, 0), 0.8)  # grain is not sharpness
    sharp = float(cv2.Laplacian(small, cv2.CV_64F).var()) / max(60.0, float(small.std()) ** 2) * 100
    mean = float(part.mean()) / 255
    light = float(np.clip((mean - 0.04) / 0.26, 0.15, 1) * np.clip((0.97 - mean) / 0.17, 0.2, 1) * np.clip(g.std() / 36, 0.35, 1))
    out = {"sharp": sharp, "light": light, "face": tuple(float(v) for v in box[:4]) if box else None, "eyes": None, "mood": 0.0, "tiny": cv2.resize(g, (16, 9), interpolation=cv2.INTER_AREA).astype(float)}
    if box and (s := look(a, box)):
        out["eyes"], out["mood"] = float(s[0]), float(s[1])
    return out


def score(q: dict, top: float) -> float:
    """0 to 1. `top`: how sharp the sharpest picture of the same kind in this file is."""
    v = (0.35 * min(1.0, (q["sharp"] / 60) ** 0.5) + 0.65 * min(1.0, q["sharp"] / max(1e-6, top)) ** 0.6) * q["light"]
    if not q["face"]:
        return 0.4 * v
    x, y, w, h = q["face"]
    v *= 0.72 + 0.28 * min(1.0, h / 0.3)
    if x < 0.005 or y < 0.005 or x + w > 0.995 or y + h > 0.995:
        v *= 0.6  # the edge cuts it off
    if q["eyes"] is None:
        return v * 0.7  # turned away
    return v * (1.0 if q["eyes"] > 0.62 else 0.3 if q["eyes"] < 0.45 else 0.3 + 0.7 * (q["eyes"] - 0.45) / 0.17) * (0.8 + 0.2 * q["mood"])


def _keys(src: Path, a: float, b: float, w: int, h: int) -> list[tuple[float, np.ndarray]]:
    """The complete pictures of a file (keyframes) with their times: a long film is looked through in a moment, and they are the cleanest ones."""
    with tempfile.TemporaryFile() as said:
        r = subprocess.run(["ffmpeg", "-nostdin", "-hide_banner", "-skip_frame", "nokey", "-ss", f"{a:.3f}", "-t", f"{max(0.05, b - a):.3f}", "-i", str(src), "-an", "-sn",
                            "-vf", f"scale={w}:{h}:flags=area,format=rgb24,showinfo", "-fps_mode", "passthrough", "-frames:v", "400", "-f", "rawvideo", "-"], stdout=subprocess.PIPE, stderr=said, creationflags=NO_WINDOW)
        said.seek(0)
        t = [float(x) for x in re.findall(rb"pts_time:\s*(-?[\d.]+)", said.read())]
    n = len(r.stdout) // (w * h * 3)
    return [(a + t[i], np.frombuffer(r.stdout, np.uint8, w * h * 3, i * w * h * 3).reshape(h, w, 3)) for i in range(min(n, len(t)))]


def _source(mid: str) -> tuple[Path, int, int]:
    from .studio_files import proxy_file
    src = proxy_file(mid)
    src = src if src.is_file() else studio.media_path(mid)
    it = studio.probe(src)
    k = SIDE / max(it["w"], it["h"], 1)
    return src, max(2, round(it["w"] * min(1, k) / 2) * 2), max(2, round(it["h"] * min(1, k) / 2) * 2)


def _part(mid: str, a: float, b: float) -> list[tuple[float, dict]]:
    src, w, h = _source(mid)
    find, look = reframe.Faces(), Look()
    try:
        got = _keys(src, a, b, w, h) if b - a > 12 else []
        if len(got) < min(12, (b - a) / 4):  # few complete pictures: go through it evenly
            rate = 3.0 if b - a <= 20 else max(0.2, 60 / (b - a))
            got = [(a + i / rate, f) for i, f in enumerate(reframe._pictures(src, a, b, rate, w, h))]
        if len(got) > 90:
            got = [got[round(i)] for i in np.linspace(0, len(got) - 1, 90)]
        return [(t, judge(f, find, look)) for t, f in got]
    finally:
        find.close()
        look.close()


def _closer(mid: str, t: float, a: float, b: float, was: dict) -> tuple[float, dict]:
    """Every picture around a good one, for the one where nothing moves and the eyes are open."""
    src, w, h = _source(mid)
    lo, hi, rate = max(a, t - NEAR), min(b, t + NEAR), 15.0
    find, look = reframe.Faces(), Look()
    try:
        got = [(lo + i / rate, judge(f, find, look)) for i, f in enumerate(reframe._pictures(src, lo, hi, rate, w, h))] if hi - lo > 0.1 else []
    finally:
        find.close()
        look.close()
    if was["face"]:
        got = [x for x in got if x[1]["face"]]
    if not got:
        return t, was
    top = max(q["sharp"] for _, q in got)
    return max(got, key=lambda x: score(x[1], top))


def moments(parts: list[tuple], count: int = 8, step=None) -> list[dict]:
    """The best moments of these parts [(media id, from, to)]: [{m, t, score, face, eyes, mood}], the best first, each one different from the others."""
    parts = [(m, max(0.0, float(a)), float(b)) for m, a, b in parts if b - a > 0.04]
    if len(parts) > MOST_PARTS:
        parts = [parts[round(i)] for i in np.linspace(0, len(parts) - 1, MOST_PARTS)]
    if not parts:
        raise Problem("There is no video here to find a picture in.")
    seen, done = [], [0]

    def go(p):
        try:
            r = _part(*p)
        except (OSError, Problem, ValueError):
            r = []
        done[0] += 1
        if step:
            step(0.7 * done[0] / len(parts))
        return [(p, t, q) for t, q in r]
    with ThreadPoolExecutor(3) as pool:
        for r in pool.map(go, parts):
            seen += r
        if not seen:
            raise Problem("This video could not be read.")
        tops = {}
        for p, _, q in seen:
            k = (p[0], bool(q["face"]))
            tops[k] = max(tops.get(k, 0), q["sharp"])
        rate = lambda p, q: score(q, tops[(p[0], bool(q["face"]))])  # noqa: E731
        pick = []
        for other, gap in ((9, 2 * NEAR), (2.5, 1.5)):  # when somebody sits and talks for the whole film, a small difference has to do
            for p, t, q in sorted(seen, key=lambda x: -rate(x[0], x[2])):
                if len(pick) >= count:
                    break
                if all(abs(q["tiny"] - y["tiny"]).mean() > other and (p[0] != o[0] or abs(t - s) > gap) for o, s, y in pick):
                    pick.append((p, t, q))
        near = list(pool.map(lambda x: _closer(x[0][0], x[1], x[0][1], x[0][2], x[2]), pick))
    if step:
        step(1.0)
    out = []
    for (p, _, _), (t, q) in zip(pick, near):
        out.append({"m": p[0], "t": round(max(p[1], min(t, p[2] - 0.02)), 3), "score": round(100 * min(1.0, max(0.0, score(q, max(tops[(p[0], bool(q["face"]))], q["sharp"]) if (p[0], bool(q["face"])) in tops else q["sharp"])))),
                    "face": bool(q["face"]), "eyes": None if q["eyes"] is None else q["eyes"] > 0.5, "mood": round(q["mood"], 2)})
    return sorted(out, key=lambda x: -x["score"])


def used(pr: dict) -> list[tuple]:
    """The parts of video files that can be seen in a film."""
    out = []
    for c in pr["clips"]:
        it = studio.media().get(c.get("media"))
        if it and it["kind"] == "video" and not c.get("off") and not c.get("gap"):
            out.append((c["media"], c["in"], c["out"]))
    return out


# ── the picture itself ──────────────────────────────────────────────────────
def frame(mid: str, t: float = 0, clip: dict | None = None, side: int = 1920):
    """One picture of a file as large as it is (longest side at most 1920), with the colors and effects of its clip, drawn by the export's own engine."""
    from .engine import stills
    it = studio.media().get(mid)
    if not it or it["kind"] == "audio":
        raise Problem("Choose a video or a picture.")
    k = min(1.0, side / max(it["w"], it["h"], 1))
    w, h = max(2, round(it["w"] * k / 2) * 2), max(2, round(it["h"] * k / 2) * 2)
    end = it.get("duration") or 5
    still = it["kind"] == "image"
    a = 0 if still else max(0.0, min(t - 0.5, end - 1.0))
    look = {x: clip[x] for x in ("look", "gfx") if clip and clip.get(x)}
    c = {"id": "c0", "media": mid, "in": a, "out": 2.0 if still else min(end, a + 1.6), "speed": 1, "volume": 0, "fit": "cover", "fx": 0.5, "fy": 0.5, **look}
    pr = {"id": "thumb00000", "name": "Thumbnail", "w": w, "h": h, "fps": 30, "bg": "#000000", "clips": [c], "texts": [], "overlays": [], "audio": [], "adjust": [], "tracks": {}}
    folder = studio.RENDERS / f"thumb-{secrets.token_hex(4)}"
    try:
        studio.composition(pr, folder)
        got, _ = stills.stills(folder, [max(0.0, (1.0 if still else t) - a)])
    except (RuntimeError, OSError) as e:
        raise Problem("The picture could not be made: " + str(e)[-200:]) from None
    finally:
        shutil.rmtree(folder, ignore_errors=True)
    if not got:
        raise Problem("The picture could not be made.")
    return got[0][1].convert("RGB")


def face_of(im) -> tuple | None:
    """The main face of a picture: (left, top, width, height) as shares."""
    import cv2
    a = np.asarray(im.convert("RGB"))
    k = min(1.0, 960 / max(a.shape[:2]))
    a = cv2.resize(a, None, fx=k, fy=k, interpolation=cv2.INTER_AREA) if k < 1 else a
    find = reframe.Faces()
    try:
        f = max(find(a), key=lambda f: f[2] * f[3] * (f[4] if len(f) > 4 else 1), default=None)
    finally:
        find.close()
    return tuple(float(v) for v in f[:4]) if f else None


def lift(im, box: tuple | None = None, much: float = 1.0):
    """More light and depth for a face that needs it. A face that is well lit stays as it is, and light skin and dark skin stay what they are."""
    import cv2
    from PIL import Image
    a = np.asarray(im.convert("RGB")).astype(np.float32) / 255
    h, w = a.shape[:2]
    y = a @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    lo, hi = np.percentile(y[::4, ::4], (0.5, 99.5))
    lo, hi = min(lo, 0.06) * much, 1 - (1 - max(hi, 0.86)) * much  # the darkest and the lightest parts reach their ends, a little
    a = np.clip((a - lo) / (hi - lo), 0, 1)
    if box:
        x0, y0, bw, bh = box
        l, t, r, b = int(max(0, x0 + bw * 0.2) * w), int(max(0, y0 + bh * 0.25) * h), int(min(1, x0 + bw * 0.8) * w), int(min(1, y0 + bh * 0.85) * h)
        skin = a[t:b, l:r] @ np.array([0.2126, 0.7152, 0.0722], np.float32)
        if skin.size > 64:
            is_now = float(np.median(skin))
            ev = float(np.clip(np.log2(0.5 / max(0.02, is_now)) * 0.55, -0.15, 0.9)) * much if is_now < 0.44 or is_now > 0.8 else 0.0
            gx, gy = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32))
            d = np.sqrt(((gx - (x0 + bw / 2) * w) / max(1, bw * w * 0.95)) ** 2 + ((gy - (y0 + bh / 2) * h) / max(1, bh * h * 1.05)) ** 2)
            m = np.clip(1.55 - d, 0, 1)
            m = (m * m * (3 - 2 * m))[..., None]
            up = 1 - (1 - a) ** (2 ** ev) if ev > 0 else a * 2 ** ev  # the lightest spots never burn out
            a = a + (up - a) * m
            soft = cv2.GaussianBlur(a, (0, 0), max(2.0, bh * h * 0.09))
            a = np.clip(a + (a - soft) * 0.22 * much * m, 0, 1)  # depth
            fine = cv2.GaussianBlur(a, (0, 0), max(0.8, bh * h * 0.006))
            a = np.clip(a + (a - fine) * 0.35 * much * m, 0, 1)  # eyes and hair
    return Image.fromarray((a * 255 + 0.5).astype(np.uint8))


def behind(im, cut):
    """The background without the person who was cut out of it."""
    import cv2
    from PIL import Image
    a, m = np.asarray(im.convert("RGB")), np.asarray(cut.getchannel("A").resize(im.size))
    h, w = a.shape[:2]
    k = 420 / max(h, w)
    s, n = cv2.resize(a, None, fx=k, fy=k, interpolation=cv2.INTER_AREA), cv2.resize(m, None, fx=k, fy=k, interpolation=cv2.INTER_AREA)
    n = cv2.dilate((n > 12).astype(np.uint8), np.ones((9, 9), np.uint8))
    if n.mean() > 0.97:
        return Image.fromarray(cv2.resize(cv2.GaussianBlur(s, (0, 0), 40), (w, h), interpolation=cv2.INTER_CUBIC))
    full = cv2.inpaint(s, n, 7, cv2.INPAINT_TELEA)
    full = np.where(n[..., None] > 0, cv2.GaussianBlur(full, (0, 0), 7), full)
    e = cv2.GaussianBlur(cv2.resize(n.astype(np.float32), (w, h), interpolation=cv2.INTER_LINEAR), (0, 0), max(1.0, 3 / k))[..., None]
    e = np.clip(e * 1.6, 0, 1)
    return Image.fromarray((cv2.resize(full, (w, h), interpolation=cv2.INTER_CUBIC) * e + a * (1 - e)).clip(0, 255).astype(np.uint8))


# ── the words ───────────────────────────────────────────────────────────────
def breaks(text: str) -> list[str]:
    """The same words on one, two, three or four lines of about the same length."""
    text = " ".join(text.replace("\n", " \n ").split(" ")).strip()
    if "\n" in text:
        return ["\n".join(" ".join(x.split()) for x in text.split("\n") if x.strip())]
    w, out = text.split(), []
    for n in range(1, min(4, len(w)) + 1):
        best = None

        def cuts(i, left):
            if left == 1:
                yield [w[i:]]
                return
            for j in range(i + 1, len(w) - left + 2):
                for r in cuts(j, left - 1):
                    yield [w[i:j], *r]
        for c in cuts(0, n) if len(w) <= 14 else [[w[round(i * len(w) / n):round((i + 1) * len(w) / n)] for i in range(n)]]:
            long = [len(" ".join(x)) for x in c]
            q = (max(long), -min(long))
            if best is None or q < best[0]:
                best = (q, c)
        out.append("\n".join(" ".join(x) for x in best[1]))
    return out


def words(looks: list[dict]) -> list:
    """Designed words as see-through pictures without an empty border. Each: {text, dz, size (px), big, acc, color}."""
    from .engine import stills
    out, small = [], []
    wide = int(max(1600, max(x["size"] for x in looks) * 14))
    pr = {"id": "thumb00000", "name": "Words", "w": min(4096, wide), "h": min(4096, max(900, int(max(x["size"] * (x["text"].count("\n") + 2) for x in looks) * 2.6))), "fps": 30, "bg": "transparent",
          "clips": [], "audio": [], "overlays": [], "adjust": [], "tracks": {}, "texts": []}
    for i, x in enumerate(looks):
        pr["texts"].append({"id": f"t{i}", "text": x["text"], "dz": x["dz"], "start": i * 4, "dur": 4, "x": 0.5, "y": 0.5, "size": x["size"], "color": x.get("color") or "#ffffff", "bg": "", "font": x.get("font") or "bold",
                            "anim": "none", "stroke": False, **({"big": x["big"]} if x.get("big") else {}), **({"acc": x["acc"]} if x.get("acc") else {})})
    with tempfile.TemporaryDirectory(prefix="fulato-words-") as d:
        studio.composition(pr, Path(d))
        got, _ = stills.stills(Path(d), [i * 4 + 2.6 for i in range(len(looks))])
    for _, im in got:
        im = im.convert("RGBA")
        small.append(im.getchannel("A").point(lambda v: 255 if v > 10 else 0).getbbox())
        out.append(im.crop(small[-1]) if small[-1] else im.crop((0, 0, 2, 2)))
    return out


def png(im) -> bytes:
    b = io.BytesIO()
    im.save(b, "PNG")
    return b.getvalue()


# ── one thumbnail as numbers ────────────────────────────────────────────────
def _place(size: tuple, W: int, H: int, face: tuple | None, z: float, want: tuple, touch: tuple = (True, True, True, True)) -> tuple[float, float]:
    """Where the left top corner of a picture lies so that its face is at `want`. `touch`: the edges (left, top, right, bottom) that must not come into view."""
    k = max(W / size[0], H / size[1]) * z
    w, h = size[0] * k, size[1] * k
    cx, cy = (face[0] + face[2] / 2, face[1] + face[3] / 2) if face else (0.5, 0.42)
    x, y = want[0] * W - cx * w, want[1] * H - cy * h
    if touch[2]:
        x = max(x, W - w)
    if touch[0]:
        x = min(x, 0.0)
    if touch[3]:
        y = max(y, H - h)
    if touch[1]:
        y = min(y, 0.0)
    return x, y


def _edges(cut) -> tuple[bool, bool, bool, bool]:
    a = np.asarray(cut.getchannel("A"))
    return tuple(bool((e > 128).mean() > 0.01) for e in (a[:, 0], a[0], a[:, -1], a[-1]))


def _over(a: tuple, b: tuple) -> float:
    return max(0.0, min(a[2], b[2]) - max(a[0], b[0])) * max(0.0, min(a[3], b[3]) - max(a[1], b[1]))


def _rooms(W: int, H: int, face: tuple | None) -> list[tuple]:
    """Places for the words around the face (left, top, right, bottom): never on it, and not under the time that sites write into the corner."""
    e = 0.045 * min(W, H)
    full = (e, e, W - e, H - e - (0.06 * H if W > H else 0))
    if W < H:  # phones put buttons at the bottom and on the right side
        full = (e, 0.08 * H, W - e, 0.82 * H)
    if not face:
        return [(full[0], H * 0.42, full[2], full[3]), full]
    g = 0.03 * min(W, H)
    l, t, r, b = face[0] - g, face[1] - g, face[2] + g, face[3] + g
    return [q for q in ((full[0], full[1], l, full[3]), (r, full[1], full[2], full[3]), (full[0], b, full[2], full[3]), (full[0], full[1], full[2], t)) if q[2] - q[0] > 0.16 * W and q[3] - q[1] > 0.1 * H]


def layout(size: tuple, W: int, H: int, face: tuple | None, title: str, dz: str, big: str = "", acc: str = "", cut=None, free: bool = False) -> dict:
    """The numbers of one thumbnail: how the frame is cropped, where the person stands, and the words with their size and place."""
    k = max(W / size[0], H / size[1])
    tall = H > W
    goal = 0.2 if tall else 0.36
    z = float(np.clip(goal * H / max(1.0, face[3] * size[1] * k), 1, max(1.0, min(1.9, 1.35 / k)))) if face else 1.0
    y = 0.33 if tall else 0.5
    asks = [(0.5, y)] if tall or W == H or not title else [(0.7, y), (0.3, y)] if not face or face[0] + face[2] / 2 >= 0.5 else [(0.3, y), (0.7, y)]
    touch = _edges(cut) if free and cut is not None else (True,) * 4
    img = words([{"text": s, "dz": dz, "size": 120, "big": big, "acc": acc} for s in breaks(title)]) if title else []
    ink = [float((np.asarray(im.getchannel("A")) > 128).sum()) for im in img]
    best = None
    for n, want in enumerate(asks):
        px, py = _place(size, W, H, face, z, want, touch)
        w, h = size[0] * k * z, size[1] * k * z
        box = (px + face[0] * w, py + (face[1] - face[3] * 0.18) * h, px + (face[0] + face[2]) * w, py + (face[1] + face[3]) * h) if face else None  # with the hair
        now = {"z": z, "px": px, "py": py, "box": box, "word": None, "q": 0.0}
        for room in _rooms(W, H, box) if img else []:
            rw, rh = room[2] - room[0], room[3] - room[1]
            for s, im, there in zip(breaks(title), img, ink):
                f = min(rw / im.width, rh * (0.62 if tall else 0.9) / im.height, 0.3 * H * (0.55 if tall else 1) / 120)
                q = f * (f * f * there / (W * H)) ** 0.25 * (1 - 0.06 * n)
                if box and tall and room[1] > box[3] - 1:
                    q *= 1.25  # under the face, where the eye goes next
                if q > now["q"] * 1.04:  # more lines only when that makes the words larger
                    x = (room[0] + room[2]) / 2 if tall or room[2] - room[0] > 0.8 * W else room[0] + f * im.width / 2 if room[0] < W * 0.2 else room[2] - f * im.width / 2
                    yy = (room[1] + room[3]) / 2 if not tall else room[1] + f * im.height / 2 + 0.03 * H if box and room[1] > box[3] - 1 else (room[1] + room[3]) / 2
                    now.update(q=q, word={"text": s, "dz": dz, "size": 120 * f / H, "x": x / W, "y": min(yy, room[3] - f * im.height / 2) / H, "big": big, "acc": acc, "w": f * im.width / W, "h": f * im.height / H})
        if best is None or now["q"] > best["q"] * 1.02:
            best = now
    return best


def draw(W: int, H: int, bg, cut, at: dict, blur: float = 0, dark: float = 0, line: str = "#ffffff", lw: float = 0.007, free: bool = False, plain: str = ""):
    """The finished picture. `free`: the person stands apart from the background, which fills the picture by itself."""
    from PIL import Image, ImageFilter
    k = max(W / bg.width, H / bg.height)
    z, px, py = at["z"], at["px"], at["py"]
    lay = lambda im, z, x, y: im.resize((max(1, round(im.width * k * z)), max(1, round(im.height * k * z))), Image.LANCZOS)  # noqa: E731
    out = Image.new("RGB", (W, H), "#15171c")
    if plain:
        yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
        d = np.clip(np.hypot((xx - W * 0.5) / W, (yy - H * 0.4) / H) * 1.25, 0, 1)[..., None]
        c = np.array([int(plain[i:i + 2], 16) for i in (1, 3, 5)], np.float32)
        out = Image.fromarray((c * 1.12 * (1 - d) + c * 0.34 * d).clip(0, 255).astype(np.uint8))
    elif free:
        b = lay(bg, 1.08, 0, 0)
        out.paste(b, (round((W - b.width) / 2), round((H - b.height) / 2)))
    else:
        out.paste(lay(bg, z, px, py), (round(px), round(py)))
    if blur > 0 and not plain:
        out = out.filter(ImageFilter.GaussianBlur(blur * H * 0.05))
    word = at.get("word")
    if word or dark:  # darker towards the words, so that they stand out on any picture
        xx = np.linspace(0, 1, W, dtype=np.float32)[None, :] if W > H else np.linspace(0, 1, H, dtype=np.float32)[:, None]
        m = (word["x"] if W > H else word["y"]) if word else 0.5
        shade = 0.42 * np.clip(1.15 - np.abs(xx - m) * 1.9, 0, 1) if word else np.zeros_like(xx)
        out = Image.fromarray((np.asarray(out).astype(np.float32) * ((1 - np.broadcast_to(shade, (H, W))[..., None]) * (1 - 0.85 * dark))).clip(0, 255).astype(np.uint8))
    if cut is not None:
        c = lay(cut, z, px, py)
        full = Image.new("RGBA", (W, H))
        full.paste(c, (round(px), round(py)))
        if lw > 0:
            import cv2
            r = max(1, round(lw * H))
            a = cv2.dilate(np.asarray(full.getchannel("A")), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1)))
            a = Image.fromarray(cv2.GaussianBlur(a, (0, 0), 0.8))
            out.paste(Image.new("RGB", (W, H), "#000000"), (0, round(0.008 * H)), a.filter(ImageFilter.GaussianBlur(0.02 * H)).point(lambda v: int(v * 0.55)))
            out.paste(Image.new("RGB", (W, H), line), (0, 0), a)
        out.paste(full, (0, 0), full)
    if word:
        im, = words([{**word, "size": word["size"] * H}])
        out.paste(im, (round(word["x"] * W - im.width / 2), round(word["y"] * H - im.height / 2)), im)
    return out


# ── all of it ───────────────────────────────────────────────────────────────
def _at(pr: dict, sec: float) -> dict:
    """The clip under a moment of the film, and the moment in its file."""
    st = studio.clip_starts(pr["clips"])
    for s, c in reversed(list(zip(st, pr["clips"]))):
        if s <= sec + 1e-3 and not c.get("off") and not c.get("gap") and c.get("media") in studio.media():
            still = studio.media()[c["media"]]["kind"] == "image"
            return {"m": c["media"], "t": 0.0 if still else min(c["out"] - 0.03, c["in"] + (sec - s) * (c.get("speed") or 1))}
    raise Problem("There is no picture at this moment of the film.")


def make(pr: dict, o: dict, step=None) -> list[dict]:
    """Finished thumbnails of a film: [{im, m, t, title, design, ...}]. o: title, big_word, design, accent, shape, at (seconds in the film), media + time, cutout, background (keep, blur, clean), lift, count."""
    from . import cutout
    shape = o.get("shape") or ("9:16" if pr["h"] > pr["w"] else "16:9")
    W, H = SIZES[shape]
    n = max(1, min(4, int(o.get("count") or 1)))
    if o.get("media"):
        pick = [{"m": o["media"], "t": float(o.get("time") or 0)}]
    elif o.get("at") is not None:
        pick = [_at(pr, float(o["at"]))]
    elif parts := used(pr):
        pick = moments(parts, max(3, n), lambda v: step and step(0.6 * v))
    else:
        pick = [{"m": c["media"], "t": 0.0} for c in pr["clips"] if (studio.media().get(c.get("media")) or {}).get("kind") == "image"][:n]
        if not pick:
            raise Problem("There is no video or picture in this film to make a thumbnail from.")
    title, want = " ".join(str(o.get("title") or "").split(" ")).strip()[:90], bool(o.get("cutout"))
    back = o.get("background") or ("blur" if want else "keep")
    if want and not cutout.installed():
        raise Problem("The background remover is not on this computer yet (178 MB). Get it once in AI Tools, Remove background, or make the thumbnail without cutout.")
    out, made = [], {}
    for i in range(n):
        p = pick[i % len(pick)]
        dz = o.get("design") or DESIGNS[i % len(DESIGNS)]
        if (p["m"], p["t"]) not in made:
            clip = next((c for c in pr["clips"] if c.get("media") == p["m"] and c["in"] - 0.05 <= p["t"] <= c["out"] + 0.05), None)
            im = frame(p["m"], p["t"], clip)
            face = face_of(im)
            im = lift(im, face) if o.get("lift", True) else im
            cut = None
            if want:
                with _one:
                    cut = cutout.cut_pil(im, bool(face))
            made[(p["m"], p["t"])] = (im, face, cut, behind(im, cut) if cut is not None and back != "keep" else im)
        im, face, cut, bg = made[(p["m"], p["t"])]
        free = cut is not None and back != "keep"
        at = layout(im.size, W, H, face, title, dz, str(o.get("big_word") or ""), str(o.get("accent") or ""), cut, free)
        d = draw(W, H, bg, cut, at, 0.35 if back == "blur" and free else 0, line=o.get("outline") or "#ffffff", free=free, plain=(o.get("accent") or studio.DESIGNS[dz]["b"]) if back == "clean" and free else "")
        out.append({"im": d, "m": p["m"], "t": p["t"], "face": bool(face), "design": dz, "word": at["word"], "score": p.get("score"), "box": at["box"]})
        if step:
            step(0.6 + 0.4 * (i + 1) / n)
    return out
