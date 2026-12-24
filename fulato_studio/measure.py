"""Exact facts about a video or a sound: cuts, moments of change, light and color, faces, movement and sound. Everything runs on this computer."""
from __future__ import annotations

import json
import re
import subprocess
from pathlib import Path

import numpy as np

from .studio import NO_WINDOW

W, H, RATE = 96, 54, 12.5


def _frames(src: Path, a: float, b: float, w: int = W, h: int = H, rate: float = RATE) -> np.ndarray:
    """Small pictures of the part, evenly in time: (n, h, w, 3), 0 to 1."""
    r = subprocess.run(["ffmpeg", "-v", "error", "-nostdin", "-ss", f"{a:.3f}", "-t", f"{max(0.05, b - a):.3f}", "-i", str(src), "-an", "-sn", "-vf", f"fps={rate},scale={w}:{h}:flags=area,format=rgb24", "-f", "rawvideo", "-"],
                       capture_output=True, creationflags=NO_WINDOW, timeout=900)
    n = len(r.stdout) // (w * h * 3)
    if not n:
        raise RuntimeError("No pictures could be read from this part. " + r.stderr.decode("utf-8", "replace").strip()[-200:])
    return np.frombuffer(r.stdout[:n * w * h * 3], np.uint8).reshape(n, h, w, 3).astype(np.float32) / 255


def _curve(f: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """From each picture to the next: how much the picture and how much its colors as a whole change."""
    pix = np.abs(np.diff(f, axis=0)).mean((1, 2, 3))
    hist = np.stack([np.concatenate([np.histogram(x[..., c], 24, (0, 1))[0] for c in range(3)]) for x in f]) / (f.shape[1] * f.shape[2])
    return pix, np.abs(np.diff(hist, axis=0)).sum(1) / 6


def cuts(src: Path, a: float, b: float) -> dict:
    f = _frames(src, a, b, rate=25 if b - a < 600 else RATE)
    rate = 25 if b - a < 600 else RATE
    pix, col = _curve(f)
    at = []
    for i in range(len(pix)):
        near = np.r_[pix[max(0, i - 8):i], pix[i + 1:i + 9]]
        usual = float(np.median(near)) if len(near) else 0
        if pix[i] > 0.05 and pix[i] > 3.2 * usual + 0.02 and col[i] > 0.12 and (not at or i - at[-1] > rate * 0.2):
            at.append(i)
    ts = [round(a + (i + 1) / rate, 2) for i in at]
    ends = [round(a, 2), *ts, round(b, 2)]
    shots = [{"start": x, "end": y, "seconds": round(y - x, 2)} for x, y in zip(ends, ends[1:])]
    light, black = f.mean((1, 2, 3)), []
    for i, v in enumerate(light):
        if v < 0.02:
            t = round(a + i / rate, 2)
            if black and t - black[-1][1] < 2 / rate + 0.01:
                black[-1][1] = t
            else:
                black.append([t, t])
    s = [x["seconds"] for x in shots]
    return {"cuts": ts, "shots": shots, "typical_shot_seconds": round(float(np.median(s)), 2), "shortest": min(s), "longest": max(s), **({"black": [x for x in black if x[1] > x[0]][:20]} if black else {})}


def changes(src: Path, a: float, b: float) -> dict:
    """Moments when something comes, goes or jumps, and where in the picture."""
    f = _frames(src, a, b)
    d = np.abs(np.diff(f, axis=0)).mean(3)
    much = d.mean((1, 2))
    usual = np.array([np.median(much[max(0, i - 12):i + 13]) for i in range(len(much))])
    peak = [i for i in range(len(much)) if much[i] > 0.008 and much[i] > 2 * usual[i] + 0.004 and much[i] == much[max(0, i - 3):i + 4].max()]
    rows, cols, out = ("top", "middle", "bottom"), ("left", "center", "right"), []
    for i in sorted(sorted(peak, key=lambda i: -much[i])[:60]):
        g = d[i][:H // 3 * 3, :W // 3 * 3].reshape(3, H // 3, 3, W // 3).mean((1, 3))
        y, x = np.unravel_index(g.argmax(), g.shape)
        out.append({"at": round(a + (i + 1) / RATE, 2), "much": round(float(much[i]), 3), "where": "everywhere" if g.min() > g.max() * 0.5 else f"{rows[y]} {cols[x]}"})
    return {"changes": out, "calm_level": round(float(np.median(much)), 4)}


def _look(f: np.ndarray) -> dict:
    y = f @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    top, low = f.max(3), f.min(3)
    sat = np.where(top > 0.02, (top - low) / np.maximum(top, 1e-3), 0)
    mid = f[(y > 0.2) & (y < 0.85)]
    mid = mid.mean(0) if len(mid) else f.reshape(-1, 3).mean(0)
    import cv2
    p = f.reshape(-1, 3)
    p = p[np.random.default_rng(1).choice(len(p), min(6000, len(p)), False)].astype(np.float32)
    cv2.setRNGSeed(1)
    _, tag, mean = cv2.kmeans(p, 5, None, (3, 30, 0.002), 2, cv2.KMEANS_PP_CENTERS)
    n = np.bincount(tag[:, 0], minlength=5)
    return {"brightness": round(float(y.mean()), 3), "contrast": round(float(y.std()), 3), "darkest": round(float(np.percentile(y, 1)), 3), "brightest": round(float(np.percentile(y, 99)), 3), "saturation": round(float(sat.mean()), 3),
            "warmth": round(float(mid[0] - mid[2]), 3), "green_magenta": round(float(mid[1] - (mid[0] + mid[2]) / 2), 3),
            "main_colors": [{"color": "#" + "".join(f"{round(float(np.clip(v, 0, 1)) * 255):02x}" for v in mean[i]), "share": round(float(n[i] / n.sum()), 2)} for i in n.argsort()[::-1]]}


def look(src: Path, a: float, b: float, other: Path | None = None, other_len: float = 0) -> dict:
    def of(s, x, y):
        return _look(_frames(s, x, y, 192, 108, max(0.1, min(5, 16 / max(0.2, y - x)))))
    one = of(src, a, b)
    if not other:
        return {**one, "scale": "0 is black or none, 1 is white or full. warmth above 0 is orange, below 0 is blue."}
    two = of(other, 0, other_len)
    dif = {k: round(two[k] - one[k], 3) for k in one if k != "main_colors"}
    words = {"brightness": ("brighter", "darker"), "contrast": ("more contrast", "less contrast"), "saturation": ("stronger colors", "weaker colors"), "warmth": ("warmer", "cooler"), "darkest": ("lighter blacks", "deeper blacks"), "green_magenta": ("greener", "more magenta")}
    said = [words[k][0 if v > 0 else 1] for k, v in dif.items() if k in words and abs(v) > 0.02]
    return {"this": one, "other": two, "other_minus_this": dif, "to_match_the_other": ", ".join(said) or "they are very close already"}


def faces(src: Path, a: float, b: float) -> dict:
    from PIL import Image

    from .review import _faces
    rate = min(2.0, 40 / max(0.5, b - a))
    f = _frames(src, a, b, 640, 360, rate)  # shares of the picture come out right whatever its shape is
    out = []
    for i, x in enumerate(f):
        l = _faces(Image.fromarray((x * 255).astype(np.uint8)))
        out.append({"at": round(a + i / rate, 2), "faces": [{"x": round((q[0] + q[2] / 2) / 640, 3), "y": round((q[1] + q[3] / 2) / 360, 3), "w": round(q[2] / 640, 3), "h": round(q[3] / 360, 3)} for q in sorted(l, key=lambda q: -q[2] * q[3])[:4]]})
    main = [x["faces"][0] for x in out if x["faces"]]
    if not main:
        return {"faces": "No face was found.", "looked_at": len(out)}
    m = {k: round(float(np.median([q[k] for q in main])), 3) for k in "xywh"}
    return {"share_of_time": round(len(main) / len(out), 2), "main_face": m, "space_above": round(m["y"] - m["h"] / 2, 3), "most_at_once": max(len(x["faces"]) for x in out), "moments": out, "scale": "x, y is the middle of the face. 0 is left or top, 1 is right or bottom."}


def movement(src: Path, a: float, b: float, other: Path, other_len: float) -> dict:
    def of(s, x, y):
        pix, _ = _curve(_frames(s, x, y))
        n = max(1, len(pix) // 3)
        return np.array([v.mean() for v in np.array_split(pix, n)])
    one, two = of(src, a, b), of(other, 0, min(other_len, b - a))
    n = min(len(one), len(two))
    x, y = one[:n], two[:n]
    like = float(np.corrcoef(x, y)[0, 1]) if n > 3 and x.std() > 1e-6 and y.std() > 1e-6 else 0.0
    step = 3 / RATE
    return {"this_moves": round(float(x.mean()), 4), "other_moves": round(float(y.mean()), 4), "same_rhythm": round(like, 2), "step_seconds": round(step, 2), "this_curve": [round(float(v), 3) for v in x[:400]], "other_curve": [round(float(v), 3) for v in y[:400]],
            "far_apart_at": [round(a + i * step, 2) for i in np.argsort(-np.abs(x - y))[:6]], "scale": "same_rhythm: 1 is the same, 0 is unrelated. moves: 0 is a still picture."}


def sound(src: Path, a: float, b: float) -> dict:
    import librosa
    r = subprocess.run(["ffmpeg", "-v", "error", "-nostdin", "-ss", f"{a:.3f}", "-t", f"{b - a:.3f}", "-i", str(src), "-vn", "-ac", "1", "-ar", "22050", "-f", "f32le", "-"], capture_output=True, creationflags=NO_WINDOW, timeout=900)
    x = np.frombuffer(r.stdout[:len(r.stdout) // 4 * 4], np.float32)
    if len(x) < 2205:
        return {"sound": "This file has no sound here."}
    e = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-nostdin", "-ss", f"{a:.3f}", "-t", f"{b - a:.3f}", "-i", str(src), "-vn", "-af", "ebur128=peak=true", "-f", "null", "-"], capture_output=True, text=True, encoding="utf-8", errors="replace",
                       creationflags=NO_WINDOW, timeout=900).stderr
    num = lambda p: float(m[-1]) if (m := re.findall(p, e)) else None  # noqa: E731
    hop = 512
    env = librosa.onset.onset_strength(y=x, sr=22050, hop_length=hop)
    hits = librosa.onset.onset_detect(onset_envelope=env, sr=22050, hop_length=hop, units="frames")
    tempo, beats = librosa.beat.beat_track(onset_envelope=env, sr=22050, hop_length=hop)
    n = 2205
    level = np.sqrt((x[:len(x) // n * n].reshape(-1, n) ** 2).mean(1) + 1e-12)
    db = 20 * np.log10(level)
    quiet, run = [], None
    for i, v in enumerate([*db, 0]):
        if v < max(-48, float(np.percentile(db, 95)) - 38) and i < len(db):
            run = i if run is None else run
        elif run is not None:
            if i - run >= 4:
                quiet.append([round(a + run / 10, 1), round(a + i / 10, 1)])
            run = None
    spec = np.abs(np.fft.rfft(x[:22050 * 60])) ** 2
    f = np.fft.rfftfreq(min(len(x), 22050 * 60), 1 / 22050)
    part = lambda lo, hi: round(float(spec[(f >= lo) & (f < hi)].sum() / max(spec.sum(), 1e-9)), 2)  # noqa: E731
    top = float(env.max() or 1)
    return {"loudness_lufs": num(r"I:\s+(-?[\d.]+) LUFS"), "true_peak_db": num(r"Peak:\s+(-?[\d.]+) dBFS"), "loudness_range": num(r"LRA:\s+(-?[\d.]+) LU"), "beats_per_minute": round(float(np.atleast_1d(tempo)[0]), 1),
            "beats": [round(a + float(t), 2) for t in librosa.frames_to_time(beats, sr=22050, hop_length=hop)][:400], "hits": [{"at": round(a + float(librosa.frames_to_time(i, sr=22050, hop_length=hop)), 2), "strong": round(float(env[i]) / top, 2)} for i in hits][:400],
            "silence": quiet[:60], "balance": {"low": part(20, 250), "middle": part(250, 4000), "high": part(4000, 11025)}, "envelope": {"per_second": 10, "db": [round(float(v)) for v in db[:1200]]}}


def file(what: str, src: Path, a: float, b: float, other: Path | None = None, other_len: float = 0) -> dict:
    if what in ("look", "movement"):
        return look(src, a, b, other, other_len) if what == "look" else movement(src, a, b, other, other_len)
    return {"cuts": cuts, "changes": changes, "face": faces, "sound": sound}[what](src, a, b)


def small(got: dict, most: int = 30000) -> str:
    """As text that is not too long: the longest lists go first."""
    s = json.dumps(got, ensure_ascii=False, separators=(",", ":"))
    for k in ("envelope", "this_curve", "other_curve", "moments", "hits", "beats"):
        if len(s) > most and k in got:
            got = {x: v for x, v in got.items() if x != k}
            s = json.dumps(got, ensure_ascii=False, separators=(",", ":"))
    return s[:most]
