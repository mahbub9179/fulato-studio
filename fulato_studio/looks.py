"""Color looks of a person, and the grade that makes a clip look like a reference picture.

* A saved look is the grade of a clip with a name: its settings and its color nodes. It is a small `.fulato-look.json` file that belongs to the
  person, not to a project, so it is there in every film and can be given to somebody else.
* match: samples a reference (a video or a picture) and the clip itself: brightness from the darkest to the lightest parts, warmth and tint in
  shadows, middle tones and highlights, and how strong the colors are. Then it works out the settings of the color page that bring the clip there.
  The formulas are the ones of the preview (app/src/grade.ts), so the result is an ordinary grade that can be changed by hand.
"""
from __future__ import annotations

import json
import math
import re
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np

from . import studio, studio_gfx, studio_shelf
from .studio import NO_WINDOW, Problem

END = ".fulato-look.json"
OWNER = "owner"  # AI apps work for the person at this computer
LUMA = np.array([0.2126, 0.7152, 0.0722], np.float32)


# ── saved looks ─────────────────────────────────────────────────────────────
def tidy(look, nodes=None) -> dict:
    """The parts of a look that exist, with legal values. Pictures and videos used by a node stay behind: they belong to a project."""
    g = studio_gfx.graph(nodes, {})
    return {"look": {k: v for k, v in studio._look(look).items() if k != "effects"}, **({"gfx": g} if g and g["n"] else {})}


def read(data: bytes) -> dict:
    """A .fulato-look.json file: {fulato_look: 1, name, look, gfx}."""
    try:
        d = json.loads(data)
        if not isinstance(d, dict) or "fulato_look" not in d:
            raise ValueError
    except ValueError:
        raise Problem(f"This is not a Fulato look. Choose a file that ends in {END}.") from None
    got = tidy(d.get("look"), d.get("gfx"))
    if not got["look"] and "gfx" not in got:
        raise Problem("There is no color grade in this look.")
    return {"fulato_look": 1, "name": " ".join(str(d.get("name") or "").split())[:60], **got}


def free(name: str, taken: list[str]) -> str:
    """The name, or with a number when it is taken: a look is found by its name."""
    base = " ".join(re.sub(r"[\x00-\x1f\"“”]", " ", name).split())[:52] or "My look"
    low, n, out = {x.lower() for x in [*taken, *studio.PRESETS]}, 2, base
    while out.lower() in low:
        out, n = f"{base} {n}", n + 1
    return out


def save(uid: str, name: str, look, nodes=None) -> dict:
    got = tidy(look, nodes)
    if not got["look"] and "gfx" not in got:
        raise Problem("This clip has no color grade yet. Change its colors first, then save the look.")
    return studio_shelf.add("look", (name or "My look") + ".json", json.dumps({"fulato_look": 1, "name": name, **got}).encode(), uid)


def mine(uid: str) -> list[dict]:
    """The looks of a person, the newest first."""
    out = []
    for x in studio_shelf.items("look", uid):
        try:
            out.append({**json.loads(studio_shelf.path("look", x["id"], uid).read_bytes()), "id": x["id"], "name": x["name"]})
        except (OSError, ValueError, AttributeError):
            continue
    return out


def named(uid: str, name: str) -> dict | None:
    low = str(name).strip().lower()
    return next((x for x in mine(uid) if low in (x["id"], x["name"].lower())), None)


def use(x: dict, one: dict) -> None:
    """Puts a saved look on a clip or an overlay. A look without nodes leaves the nodes of the clip alone."""
    blur = (x.get("look") or {}).get("effects")
    x["look"] = {**json.loads(json.dumps(one.get("look") or {})), **({"effects": blur} if blur else {})}
    if one.get("gfx"):
        x["gfx"] = json.loads(json.dumps(one["gfx"]))


def grade(x: dict, o: dict) -> dict:
    """The values an AI app gives, with a saved look in `grade` put on x already. The rest is left for the ordinary names."""
    one = None if o.get("grade") in (None, "", *studio.PRESETS) else named(OWNER, o["grade"])
    if not one:
        return o
    use(x, one)
    if "grade_amount" in o:
        x["look"]["intensity"] = max(0.0, min(1.0, float(o["grade_amount"] or 0)))
    return {k: v for k, v in o.items() if k not in ("grade", "grade_amount")}


def names() -> list[str]:
    return [x["name"] for x in studio_shelf.items("look", OWNER)]


# ── the formulas of the picture, as in app/src/grade.ts ─────────────────────
def _bell(d, w):
    return np.exp(-(d / w) ** 2)


def _towards(hue: float) -> np.ndarray:
    h = (hue / 360) % 1
    d = np.clip(np.abs((h + np.array([0, 2 / 3, 1 / 3])) % 1 * 6 - 3) - 1, 0, 1)
    d = d - d @ LUMA
    return (d / np.abs(d).max()).astype(np.float32)


def _primary(c: np.ndarray, g) -> np.ndarray:
    c = c * 2.0 ** g("exposure")
    y = np.clip(c @ LUMA, 0, 1)
    c = c + 0.35 * (g("shadows") * _bell(y, 0.36) + g("highlights") * _bell(1 - y, 0.36))[..., None]
    lo, hi = 0.18 * g("blacks"), 1 - 0.18 * g("whites")
    c = (c - lo) / (hi - lo)
    T, t = g("temperature"), g("tint")
    c = c + np.array([T * .08 + t * .04, -t * .08, t * .04 - T * .08], np.float32)
    c = (c - 0.5) * (1 + g("contrast")) + 0.5
    y = (c @ LUMA)[..., None]
    v = g("vibrance")
    more = 1 + g("saturation")
    if v:
        q = np.clip(c, 0, 1)
        mx, mn = q.max(-1), q.min(-1)
        d = np.where(mx - mn > 1e-5, mx - mn, 1)
        h = np.where(mx == q[..., 0], ((q[..., 1] - q[..., 2]) / d) % 6, np.where(mx == q[..., 1], (q[..., 2] - q[..., 0]) / d + 2, (q[..., 0] - q[..., 1]) / d + 4)) / 6
        h = np.where(mx - mn > 1e-5, h % 1, 0)
        step = lambda a, b, x: (lambda k: k * k * (3 - 2 * k))(np.clip((x - a) / (b - a), 0, 1))  # noqa: E731
        skin = _bell(h - .065, .05) * step(.08, .25, np.where(mx > 1e-5, (mx - mn) / np.maximum(mx, 1e-5), 0)) * step(.15, .5, y[..., 0])
        s = np.clip(c.max(-1) - c.min(-1), 0, 1)
        more = ((1 + v * (1 - .7 * s) * (1 - .45 * skin)) * more)[..., None]
    return y + (c - y) * np.maximum(0, more)


def draw(x: np.ndarray, look: dict) -> np.ndarray:
    """Colors (0..1, the last axis is red, green, blue) with the sliders and the wheels of a look."""
    adj, wh = look.get("adjust") or {}, look.get("wheels") or {}
    c = _primary(x, lambda k: float(adj.get(k) or 0))
    y = np.clip(c @ LUMA, 0, 1)
    d, l = _bell(y, .38), _bell(1 - y, .38)
    m = np.maximum(0, 1 - d - l)
    a = d + m + l
    for z, part in (("shadows", d), ("midtones", m), ("highlights", l)):
        w = wh.get(z) or {}
        if w.get("amount") or w.get("level"):
            c = c + (part / a)[..., None] * (.18 * float(w.get("amount") or 0) * _towards(float(w.get("hue") or 0)) + .25 * float(w.get("level") or 0))
    k = look.get("intensity")
    k = 1.0 if k is None else float(k)
    return x * (1 - k) + np.clip(c, 0, 1) * k


# ── sampling and matching ───────────────────────────────────────────────────
W, H, LOOKS_AT, POINTS = 96, 54, 10, 9000


def pixels(f: Path, still: bool, a: float, b: float) -> np.ndarray:
    """Colors (N x 3, 0..1) from up to ten moments between a and b. Black bars around the picture do not count."""
    times = [None] if still else [a + (b - a) * (i + 0.5) / LOOKS_AT for i in range(LOOKS_AT)]

    def one(t):
        r = subprocess.run(["ffmpeg", "-v", "error", *([] if t is None else ["-ss", f"{max(0.0, t):.3f}"]), "-i", str(f), "-frames:v", "1", "-an",
                            "-vf", f"scale={W}:{H}:flags=area,format=rgb24", "-f", "rawvideo", "-"], capture_output=True, timeout=60, creationflags=NO_WINDOW)
        return np.frombuffer(r.stdout, np.uint8).reshape(H, W, 3) if len(r.stdout) == W * H * 3 else None
    with ThreadPoolExecutor(4) as ex:
        got = [x for x in ex.map(one, times) if x is not None]
    if not got:
        raise Problem(f"The picture of {f.name} could not be read.")
    x = np.stack(got).astype(np.float32) / 255
    lit = x.max(axis=(0, 3)) > 0.07  # rows and columns with something in them, in any of the pictures
    if lit.any():
        r, c = np.where(lit.any(1))[0], np.where(lit.any(0))[0]
        x = x[:, r[0]:r[-1] + 1, c[0]:c[-1] + 1]
    x = x.reshape(-1, 3)
    return x if len(x) <= POINTS else x[np.random.default_rng(7).permutation(len(x))[:POINTS]]


AT = (0.02, 0.1, 0.25, 0.5, 0.75, 0.9, 0.98)
GOOD = np.array([.02] * 7 + [.03] * 3 + [.015, .012] * 3, np.float32)  # a difference nobody sees, for each number of stats()


def stats(x: np.ndarray) -> np.ndarray:
    """Seven steps of brightness, the strength of the colors and their warmth and tint in the dark, middle and light third."""
    x = np.clip(x, 0, 1)
    y = x @ LUMA
    o = np.argsort(y, kind="stable")
    n = len(o)
    s = x.max(-1) - x.min(-1)
    sat, cast = [], []
    for i in range(3):
        k = o[i * n // 3:(i + 1) * n // 3]
        sat.append(s[k].mean())
        p = x[k[np.argsort(s[k], kind="stable")[:max(1, len(k) // 2)]]]  # a red dress is not a warm light: only the paler half counts here
        cast += [(p[:, 0] - p[:, 2]).mean(), (p[:, 1] - (p[:, 0] + p[:, 2]) / 2).mean()]
    return np.array([*np.quantile(y, AT), *sat, *cast], np.float32)


MOVES = (("exposure", 1.5), ("contrast", .8), ("highlights", .8), ("shadows", .8), ("whites", .7), ("blacks", .7), ("temperature", 1), ("tint", 1),
         ("saturation", 1), ("su", .8), ("sv", .8), ("hu", .8), ("hv", .8))
TOP = np.array([v for _, v in MOVES])
CARE = 10


def _as_look(p: np.ndarray) -> dict:
    v = dict(zip((k for k, _ in MOVES), p))
    out: dict = {"adjust": {k: round(float(v[k]), 3) for k, _ in MOVES[:9] if abs(v[k]) >= .005}, "wheels": {}}
    for z, a, b in (("shadows", v["su"], v["sv"]), ("highlights", v["hu"], v["hv"])):
        if math.hypot(a, b) >= .01:
            out["wheels"][z] = {"hue": round(math.degrees(math.atan2(b, a)) % 360, 1) % 360, "amount": round(min(1.0, math.hypot(a, b)), 3), "level": 0}
    return out


def _error(p, x, want, care):
    v = dict(zip((k for k, _ in MOVES), p))
    look = {"adjust": v, "wheels": {z: {"hue": math.degrees(math.atan2(b, a)) % 360, "amount": math.hypot(a, b)} for z, a, b in (("shadows", v["su"], v["sv"]), ("highlights", v["hu"], v["hv"]))}}
    # the second part keeps every slider near its middle. CARE was measured on pairs of different shots with a known grade: less of it
    # copies what the reference shows (a sea, a wall) and not only its light
    return np.concatenate([(stats(draw(x, look)) - want) / GOOD, care * p / TOP])


def solve(x: np.ndarray, want: np.ndarray) -> dict:
    """The look that brings the colors x to the numbers `want` (Levenberg-Marquardt, inside the limits of the sliders)."""
    p, damp, care = np.zeros(len(MOVES)), 1.0, np.full(len(MOVES), float(CARE))
    if want[7:10].max() < .03:  # a black and white picture: all the way, not most of it
        care[8] = 0
    p[9:] = .01  # a wheel has no direction in its middle
    e = _error(p, x, want, care)
    for _ in range(30):
        J = np.stack([(_error(p + d, x, want, care) - e) / .01 for d in np.eye(len(p)) * .01], 1)
        A, b = J.T @ J, J.T @ e
        for _ in range(6):
            q = np.clip(p - np.linalg.solve(A + damp * np.diag(np.diag(A) + 1e-6), b), -TOP, TOP)
            f = _error(q, x, want, care)
            if f @ f < e @ e:
                break
            damp *= 4
        else:
            break
        better = 1 - (f @ f) / (e @ e)
        p, e, damp = q, f, max(1e-4, damp / 4)
        if better < 1e-3:
            break
    return _as_look(p)


def told(s: np.ndarray) -> dict:
    """The numbers in words, 0 to 100."""
    r = lambda v: round(float(v) * 100, 1)  # noqa: E731
    return {"brightness": r(s[3]), "contrast": r(s[5] - s[1]), "color": r(s[7:10].mean()), "warmth": {"shadows": r(s[10]), "highlights": r(s[14])}}


def far(a: np.ndarray, b: np.ndarray) -> float:
    """How far apart two pictures are: 1 is a difference that is just about seen."""
    return float(np.sqrt((((a - b) / GOOD) ** 2).mean()))


def source(uid: str, admin: bool, ref: str) -> tuple[Path, bool, float]:
    """The file of a reference: something in Media, a find of My Libraries, or a path inside one of those folders. No other file is opened."""
    from . import libraries
    ref = str(ref or "").strip()
    m = studio.media()
    if ref in m and studio.may_use(ref, uid, admin):
        if m[ref]["kind"] not in ("video", "image"):
            raise Problem("The reference has to be a video or a picture.")
        return seen(ref), m[ref]["kind"] == "image", float(m[ref].get("duration") or 0)
    f = libraries._file(uid, ref) if re.fullmatch(r"local-[0-9a-f]{16}", ref) else libraries.inside(uid, ref)
    if not f:
        raise Problem("The reference is an id of Media, an id from find_local_media, or the path of a file in a folder of My Libraries. Another file: import_media first, then use its id. "
                      "The person adds a folder in the editor: Media page, My Libraries.")
    kind = libraries.KINDS.get(f.suffix.lower())
    if kind not in ("video", "image"):
        raise Problem("The reference has to be a video or a picture.")
    if kind == "image":
        return f, True, 0.0
    info = studio.probe(f)
    if info.get("hdr"):
        raise Problem("This reference has HDR colors. Add it with import_media first, then use its id.")
    return f, False, float(info.get("duration") or 0)


def seen(mid: str) -> Path:
    """The file with the colors a person sees: for HDR footage its copy in normal colors."""
    f = studio.proxy_file(mid)
    return f if studio.media()[mid].get("hdr") and f.is_file() else studio.media_path(mid)


def match(pr: dict, ids: list[str], file: tuple[Path, bool, float], strength: float = 1, part=None) -> tuple[dict, list[dict]]:
    """Grades for clips and overlays of a film: {id: look}, and what changed in numbers."""
    f, still, long = file
    a, b = (max(0.0, float(part[0])), min(long, float(part[1]))) if part and not still else (0.0, long)
    if not still and b - a < .04:
        raise Problem("The part of the reference has to lie inside the file, its end after its start.")
    want, k = stats(pixels(f, still, a, b)), max(0.0, min(1.0, float(strength)))
    m, looks, out = studio.media(), {}, []
    for x in [*pr["clips"], *pr.get("overlays", [])]:
        if x["id"] not in ids:
            continue
        it = m.get(x["media"]) or {}
        if it.get("kind") not in ("video", "image"):
            raise Problem(f"{x['id']} has no picture whose colors can be matched.")
        t0 = float(x.get("in") or 0)
        t1 = float(x["out"]) if "out" in x else t0 + float(x.get("dur") or 1)
        have = pixels(seen(x["media"]), it["kind"] == "image", t0, min(t1, float(it.get("duration") or t1)) if it["kind"] == "video" else t1)
        got = solve(have, want)
        after = stats(draw(have, {**got, "intensity": k}))
        old = x.get("look") or {}
        looks[x["id"]] = {**{q: old[q] for q in ("details", "effects") if q in old}, **{q: v for q, v in got.items() if v}, "intensity": round(k, 3)}
        out.append({"id": x["id"], "before": told(stats(have)), "after": told(after), "difference": [round(far(stats(have), want), 1), round(far(after, want), 1)]})
    if missing := [i for i in ids if i not in looks]:
        raise Problem(f"There is no clip or overlay with the id {missing[0]}.")
    return looks, [{"reference": told(want)}, *out]
