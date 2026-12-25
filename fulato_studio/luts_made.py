"""The LUTs that are always there. They are our own: each one is a short recipe below, and its .cube file is worked out from it the first time
it is used. So nothing has to be downloaded, and what is made with them belongs to whoever made it."""
from __future__ import annotations

import hashlib
import threading
from pathlib import Path

import numpy as np

SIZE = 33
Y = np.array([0.2126, 0.7152, 0.0722])
_lock = threading.Lock()

# con: contrast around the middle, exp: stops, gam: gamma of the middle tones, sat: saturation, vib: more for weak colors than for strong ones,
# sh / mid / hi: color of the shadows, middle tones and highlights as (r, g, b) added, fade: lifts black, cap: brings white down,
# hue: {center in degrees: (width, turn in degrees, saturation, brightness)}, mono: weights of r, g, b for black and white, tone: color put on it
LUTS: list[tuple[str, str, dict]] = [
    ("Cinema", "Teal and Orange", dict(con=.18, sh=(-.035, .012, .045), hi=(.045, .012, -.04), hue={200: (70, -6, 1.1, 0), 25: (40, 0, 1.12, .01)})),
    ("Cinema", "Teal and Orange Soft", dict(con=.08, sh=(-.02, .008, .028), hi=(.028, .01, -.022), fade=.02)),
    ("Cinema", "Blockbuster", dict(con=.3, sat=.92, sh=(-.05, .005, .05), hi=(.05, .02, -.045), hue={120: (60, 25, .6, -.02), 25: (40, 0, 1.2, .01)})),
    ("Cinema", "Desert Epic", dict(con=.16, exp=.05, sat=.95, mid=(.035, .012, -.035), hi=(.03, .015, -.03), hue={220: (60, -18, .75, 0)})),
    ("Cinema", "Cold Thriller", dict(con=.24, exp=-.12, sat=.68, sh=(-.03, .002, .035), mid=(-.02, .004, .02))),
    ("Cinema", "Green Room", dict(con=.2, sat=.72, sh=(-.02, .025, -.004), mid=(-.012, .02, -.012), hi=(.01, .015, -.02))),
    ("Cinema", "Silver Print", dict(con=.38, sat=.45, sh=(-.006, 0, .008), hi=(.008, .004, -.004))),
    ("Cinema", "Golden Drama", dict(con=.22, sat=.95, sh=(.012, -.002, -.015), mid=(.03, .008, -.03), hi=(.03, .018, -.04), cap=.02)),
    ("Cinema", "Deep Blue Night", dict(con=.12, exp=-.45, sat=.6, sh=(-.02, 0, .05), mid=(-.045, -.005, .055), cap=.1)),
    ("Cinema", "Neon City", dict(con=.22, sat=1.15, sh=(.02, -.03, .06), mid=(.015, -.02, .025), hi=(.02, -.005, .015), hue={190: (50, 6, 1.25, 0), 320: (50, -4, 1.25, 0)})),
    ("Film", "Warm Negative", dict(con=.1, sat=.94, sh=(.006, .01, .004), mid=(.02, .006, -.018), hi=(.018, .01, -.02), fade=.025, cap=.015, hue={120: (60, -10, .82, 0)})),
    ("Film", "Cool Negative", dict(con=.12, sat=.9, sh=(-.012, .006, .022), mid=(-.004, .004, .006), hi=(.01, .008, -.006), fade=.02)),
    ("Film", "Slide Film", dict(con=.3, sat=1.22, exp=-.03, hue={220: (60, 4, 1.15, -.03), 120: (60, -6, 1.1, -.02)})),
    ("Film", "Portrait Film", dict(con=.05, exp=.08, sat=.92, mid=(.014, .003, -.006), hi=(.012, .006, 0), fade=.015, hue={25: (35, 3, .95, .015), 120: (60, -8, .8, 0)})),
    ("Film", "Street Film", dict(con=.26, sat=.86, sh=(-.008, .004, .012), hi=(.012, .008, -.01), hue={0: (30, 0, 1.12, 0)})),
    ("Film", "Expired Roll", dict(con=-.04, sat=.8, sh=(.03, .004, .035), mid=(.012, -.002, .004), hi=(.014, .02, -.04), fade=.06, cap=.03)),
    ("Film", "Print Film", dict(con=.24, sat=1.02, sh=(-.012, .004, .016), hi=(.02, .012, -.018), cap=.03)),
    ("Film", "Tungsten Film", dict(con=.14, sat=.92, sh=(-.03, .002, .045), mid=(-.02, 0, .028), hi=(.03, .015, -.02))),
    ("Vintage", "Faded Summer", dict(con=-.1, exp=.08, sat=.82, mid=(.024, .008, -.014), hi=(.02, .012, -.03), fade=.07, cap=.02)),
    ("Vintage", "Seventies", dict(con=.02, sat=.84, sh=(.03, .008, -.012), mid=(.035, .012, -.035), hi=(.01, .006, -.05), fade=.05, cap=.05, hue={220: (70, -20, .7, 0)})),
    ("Vintage", "Eighties", dict(con=.12, sat=1.12, sh=(.025, -.01, .045), hi=(.02, -.004, .008), fade=.03)),
    ("Vintage", "Old Postcard", dict(con=-.02, sat=.62, sh=(.02, .012, -.002), mid=(.02, .014, -.02), hi=(.01, .008, -.06), fade=.08, cap=.06)),
    ("Vintage", "Home Video", dict(con=-.06, sat=1.06, exp=.05, sh=(.004, .01, .02), hi=(.015, .004, .01), fade=.045, cap=.03)),
    ("Vintage", "Matte", dict(con=.02, sat=.88, fade=.09, cap=.03)),
    ("Vintage", "Dusty Rose", dict(con=-.02, sat=.8, sh=(.022, .002, .016), mid=(.026, -.002, .008), hi=(.016, .004, 0), fade=.05)),
    ("Clean", "Clean Pop", dict(con=.12, vib=.35, exp=.03)),
    ("Clean", "Bright and Airy", dict(con=-.02, exp=.28, sat=.92, vib=.15, sh=(.008, .01, .014), hi=(.004, .002, 0), hue={25: (35, 0, .92, .02)})),
    ("Clean", "Crisp", dict(con=.22, sat=1.04)),
    ("Clean", "Soft Contrast", dict(con=-.14, sat=1.04, fade=.01)),
    ("Clean", "Skin Glow", dict(con=.04, exp=.08, vib=.12, hue={22: (30, 2, 1.04, .03), 120: (70, 0, .9, 0)}, hi=(.01, .004, -.004))),
    ("Clean", "Warm Up", dict(mid=(.026, .006, -.026), hi=(.014, .004, -.018))),
    ("Clean", "Cool Down", dict(mid=(-.022, .001, .026), hi=(-.01, .002, .012))),
    ("Clean", "Quiet Colors", dict(con=.06, sat=.72)),
    ("Clean", "Strong Colors", dict(con=.1, sat=1.15, vib=.3)),
    ("Places", "Golden Hour", dict(con=.08, exp=.05, sh=(.012, 0, -.006), mid=(.045, .014, -.045), hi=(.03, .014, -.035), hue={220: (60, -8, .85, 0)})),
    ("Places", "Blue Hour", dict(con=.08, exp=-.16, sat=.92, sh=(-.012, 0, .035), mid=(-.03, -.004, .042), hi=(.012, .002, .008))),
    ("Places", "Tropical Sea", dict(con=.12, vib=.3, hue={195: (55, -10, 1.3, .015), 120: (50, 8, 1.1, 0)})),
    ("Places", "Forest", dict(con=.14, sat=.96, sh=(-.012, .01, .004), hue={110: (60, 14, .92, -.03), 60: (30, -6, .85, 0)})),
    ("Places", "Autumn", dict(con=.1, mid=(.018, .004, -.02), hue={90: (60, -38, 1.05, 0), 35: (30, -4, 1.18, 0)})),
    ("Places", "City at Night", dict(con=.2, exp=.06, sat=.96, sh=(-.025, .004, .04), hi=(.035, .014, -.03), hue={25: (35, 0, 1.12, 0)})),
    ("Places", "Snow", dict(con=.12, exp=.14, sat=.82, sh=(-.008, .002, .022), mid=(-.01, .002, .016))),
    ("Places", "Food", dict(con=.12, exp=.08, vib=.2, mid=(.018, .006, -.014), hue={15: (35, 3, 1.15, .01), 110: (50, 0, 1.08, 0), 220: (60, 0, .7, 0)})),
    ("Places", "Rainy Day", dict(con=.06, exp=-.06, sat=.66, sh=(-.01, .006, .018), mid=(-.012, .004, .012), fade=.02)),
    ("Black and White", "Neutral", dict(mono=(.3, .59, .11), con=.08)),
    ("Black and White", "High Contrast", dict(mono=(.4, .5, .1), con=.48)),
    ("Black and White", "Red Filter", dict(mono=(.85, .2, -.05), con=.2)),
    ("Black and White", "Soft Portrait", dict(mono=(.5, .42, .08), con=-.04, exp=.08, fade=.03)),
    ("Black and White", "Sepia", dict(mono=(.35, .55, .1), con=.06, fade=.03, tone=(.055, .012, -.05))),
    ("Black and White", "Selenium", dict(mono=(.3, .59, .11), con=.2, tone=(.012, -.008, .02))),
    ("Black and White", "Cold Steel", dict(mono=(.25, .6, .15), con=.24, tone=(-.02, .002, .026))),
]
IDS = {hashlib.sha1(f"fulato lut {n}".encode()).hexdigest()[:10]: (cat, n, r) for cat, n, r in LUTS}


def _hsv(c: np.ndarray) -> tuple:
    mx, mn = c.max(-1), c.min(-1)
    d = mx - mn
    safe = np.where(d == 0, 1, d)
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    h = np.where(mx == r, ((g - b) / safe) % 6, np.where(mx == g, (b - r) / safe + 2, (r - g) / safe + 4)) * 60
    return np.where(d == 0, 0, h), d, mx


def _turn(c: np.ndarray, deg: np.ndarray) -> np.ndarray:
    """Hue turned around the gray axis."""
    a = np.radians(deg)[..., None]
    k = 1 / np.sqrt(3)
    dot = c.sum(-1, keepdims=True) * k
    cross = np.stack([c[..., 2] - c[..., 1], c[..., 0] - c[..., 2], c[..., 1] - c[..., 0]], -1) * k
    return c * np.cos(a) + cross * np.sin(a) + k * dot * (1 - np.cos(a))


def grade(c: np.ndarray, r: dict) -> np.ndarray:
    """The recipe, on colors from 0 to 1 (any shape that ends in 3)."""
    c = c.astype(np.float64) * 2 ** (r.get("exp", 0) / 2.2)
    if r.get("exp", 0) > 0:  # brighter without hard edges at white
        c = np.where(c > .8, .8 + .2 * (1 - np.exp(-(c - .8) / .2)) / (1 - np.exp(-(2 ** (r["exp"] / 2.2) - .8) / .2)), c)
    c = np.clip(c, 0, 1)
    if "mono" in r:
        c = np.repeat(np.clip(c @ np.array(r["mono"], float), 0, 1)[..., None], 3, -1)
    for mid, (wide, turn, sat, up) in r.get("hue", {}).items():
        h, chroma, _ = _hsv(c)
        near = np.abs((h - mid + 180) % 360 - 180)
        w = np.where(near < wide, .5 + .5 * np.cos(np.pi * near / wide), 0) * np.clip(chroma * 3, 0, 1)
        c = _turn(c, w * turn)
        y = (c @ Y)[..., None]
        c = np.clip(y + (c - y) * (1 + w[..., None] * (sat - 1)) + (w * up)[..., None], 0, 1)
    k = r.get("con", 0)
    if k > 0:  # an S curve that keeps black, middle gray and white
        s = np.where(c < .45, .45 * (c / .45) ** 1.9, 1 - .55 * ((1 - c) / .55) ** 1.9)
        c = c + (s - c) * min(1, k * 1.6)
    elif k < 0:
        c = c + (.45 + (c - .45) * .5 - c) * min(1, -k * 1.4)
    y = (c @ Y)[..., None]
    sat = r.get("sat", 1) + r.get("vib", 0) * (1 - np.clip(_hsv(c)[1] * 1.6, 0, 1))[..., None]
    c = y + (c - y) * sat
    y = np.clip(y, 0, 1)
    c = c + np.array(r.get("sh", (0, 0, 0))) * (1 - y) ** 2 * np.minimum(1, y * 6 + .25) + np.array(r.get("mid", (0, 0, 0))) * 4 * y * (1 - y) + np.array(r.get("hi", (0, 0, 0))) * y ** 2
    if "tone" in r:
        c = c + np.array(r["tone"]) * (4 * y * (1 - y) * .8 + .1)
    lo, hi = r.get("fade", 0), 1 - r.get("cap", 0)
    return np.clip(lo + np.clip(c, 0, 1) * (hi - lo), 0, 1)


def table(lid: str, n: int = SIZE) -> np.ndarray:
    """n x n x n x 3, red runs fastest, as in a .cube file."""
    v = np.linspace(0, 1, n)
    b, g, r = np.meshgrid(v, v, v, indexing="ij")
    return grade(np.stack([r, g, b], -1), IDS[lid][2])


def file(lid: str, folder: Path) -> Path:
    """The .cube of one of ours, worked out the first time."""
    f = folder / f"{lid}.cube"
    with _lock:
        if not f.is_file():
            folder.mkdir(parents=True, exist_ok=True)
            new = f.with_suffix(".new")
            rows = "\n".join("%.5f %.5f %.5f" % tuple(x) for x in table(lid).reshape(-1, 3))
            new.write_text(f'TITLE "Fulato {IDS[lid][1]}"\nLUT_3D_SIZE {SIZE}\n{rows}\n', encoding="utf-8", newline="\n")
            new.replace(f)
    return f


def every() -> list[dict]:
    return [{"id": k, "name": n, "size": SIZE, "cat": cat, "ours": True} for k, (cat, n, _) in IDS.items()]
