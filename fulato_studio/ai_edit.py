"""The editing steps an AI app can ask for, applied to a copy of the project. studio.save() then checks every value again.

Everything is non-destructive: the person's video files are never changed, only the project that says how to play them."""
from __future__ import annotations

import copy
import difflib
import re
import secrets

from . import camera, studio
from .accounts import Problem

LISTS = ("clips", "texts", "audio", "overlays", "adjust", "marks")
CAPTIONS = {  # the caption looks of the editor
    "clean": {"color": "#ffffff", "stroke": True, "anim": "pop", "size": 64},
    "highlight": {"color": "#ffffff", "hl": "#facc15", "stroke": True, "anim": "words", "size": 76},
    "words": {"color": "#ffffff", "stroke": True, "anim": "words", "size": 72},
    "boxed": {"color": "#ffffff", "bg": "#000000", "font": "sans", "stroke": False, "anim": "fade", "size": 56},
    "karaoke": {"color": "#ffffff", "hl": "#22d3ee", "wm": "none", "stroke": True, "anim": "words", "size": 70},
    "spotlight": {"color": "#9ca3af", "hl": "#ffffff", "said": "#ffffff", "wm": "none", "stroke": True, "anim": "words", "size": 70},
    "red-box": {"color": "#ffffff", "hl": "#ffffff", "hbg": "#ef4444", "wm": "none", "stroke": True, "anim": "words", "size": 68},
    "purple-box": {"color": "#ffffff", "hl": "#ffffff", "hbg": "#7c3aed", "wm": "rise", "stroke": True, "anim": "words", "size": 68},
    "green-pop": {"color": "#ffffff", "hl": "#4ade80", "wm": "pop", "stroke": True, "anim": "words", "size": 78},
    "slam": {"color": "#ffffff", "hl": "#f97316", "wm": "slam", "stroke": True, "anim": "words", "size": 84},
    "bounce": {"color": "#fde047", "wm": "bounce", "stroke": True, "anim": "words", "size": 76},
    "yellow-box": {"color": "#111111", "bg": "#facc15", "stroke": False, "anim": "pop", "size": 60},
    **{k: {"color": "#ffffff", "bg": "", "font": "bold", "stroke": False, "anim": "none", "size": 76, "dz": k} for k, d in studio.DESIGNS.items() if d["cat"] == "caption"},  # designed captions
}
OPS = ("add_clip", "add_text", "add_audio", "add_overlay", "add_adjustment", "add_marker", "split", "cut", "delete", "move", "set", "transition",
       "zoom", "camera_move", "clear_captions", "project", "effect", "cut_to_beats", "compound", "break_apart", "track", "code")



def text_box(x: dict, w: int, h: int) -> tuple[float, float, float, float]:
    """About how much of the picture a text takes: left, top, right, bottom in pixels."""
    lines = [" ".join(part.split()) for part in x["text"].split("\n")] or [""]
    size, d = x["size"], studio.DESIGNS.get(x.get("dz") or "")
    wide = max(len(re.sub(r"[\u0981-\u0983\u09bc-\u09cd\u0300-\u036f\u093a-\u094f\u064b-\u065f]", "", s)) for s in lines) * size * 0.56
    if d and d["lay"] != "flow" and len(lines) == 1 and " " in lines[0]:
        wide, tall = wide * 0.68, size * 2.2
    else:
        tall = size * 1.25 * sum(max(1, -(-int(len(s) * size * 0.56) // int(w * 0.9))) for s in lines)
    wide = min(wide, w * 0.9)
    cx, cy = x["x"] * w, x["y"] * h
    left = cx if x.get("al") == "l" else cx - wide if x.get("al") == "r" else cx - wide / 2
    return left, cy - tall / 2, left + wide, cy + tall / 2


def on_top(a: dict, b: dict, w: int, h: int) -> bool:
    """Whether two texts would be written over each other: at the same time and in the same place."""
    if a.get("off") or b.get("off") or min(a["start"] + a["dur"], b["start"] + b["dur"]) - max(a["start"], b["start"]) < 0.02:
        return False
    p, q = text_box(a, w, h), text_box(b, w, h)
    across, down = min(p[2], q[2]) - max(p[0], q[0]), min(p[3], q[3]) - max(p[1], q[1])
    return across > 0.08 * min(p[2] - p[0], q[2] - q[0]) and down > 0.12 * min(p[3] - p[1], q[3] - q[1])


def untangle(pr: dict, touched: set) -> list[str]:
    """No text is ever written over another one. Of two that meet, a copy is taken away, a text that is nearly over ends sooner,
    and otherwise the newer one moves to a free place. Only texts of this edit are changed for it, or make another one end sooner."""
    said, w, h = [], pr["w"], pr["h"]
    for _ in range(3):
        texts, again = sorted(pr["texts"], key=lambda x: x["start"]), False
        for i, a in enumerate(texts):
            for b in texts[i + 1:]:
                if b["start"] >= a["start"] + a["dur"]:
                    break
                if not (a["id"] in touched or b["id"] in touched) or not any(x["id"] == a["id"] for x in pr["texts"]) or not any(x["id"] == b["id"] for x in pr["texts"]) or not on_top(a, b, w, h):
                    continue
                again, name = True, f"“{b['text'][:30]}”"
                if a["text"] == b["text"] and abs(a["start"] - b["start"]) < 0.3:
                    old = a if b["id"] in touched else b
                    pr["texts"] = [x for x in pr["texts"] if x["id"] != old["id"]]
                    said.append(f"{name} was there twice, so one was taken away")
                elif b["start"] - a["start"] >= 0.3 and ((a.get("cap") and b.get("cap")) or a["start"] + a["dur"] - b["start"] <= 0.6):
                    a["dur"] = round(b["start"] - a["start"], 3)
                    said.append(f"“{a['text'][:30]}” now ends when {name} begins")
                else:
                    mover, stay = (b, a) if b["id"] in touched else (a, b)
                    p, q = text_box(mover, w, h), text_box(stay, w, h)
                    half, was = (p[3] - p[1]) / 2, mover["y"]
                    others = [x for x in pr["texts"] if x["id"] != mover["id"]]
                    for y in sorted(((q[3] + half + 0.012 * h) / h, (q[1] - half - 0.012 * h) / h), key=lambda v: abs(v - was)):
                        mover["y"] = round(y, 4)
                        if half / h + 0.03 <= y <= 0.97 - half / h and not any(on_top(mover, x, w, h) for x in others):
                            said.append(f"“{mover['text'][:30]}” moved to y {mover['y']:.2f}, because “{stay['text'][:30]}” is in that place")
                            break
                    else:
                        mover["y"] = was
                        raise Problem(f"“{mover['text'][:40]}” would lie over “{stay['text'][:40]}” at {max(a['start'], b['start']):.1f} s and there is no free place. Give it another time.")
        if not again:
            break
    return said[:20]


def new_id() -> str:
    return secrets.token_hex(4)


def pick(v, names, what: str) -> str:
    """A name from a list, or an error that says which names are close."""
    if v in names:
        return v
    near = difflib.get_close_matches(str(v), list(names), 6, 0.45)
    raise Problem(f"There is no {what} called “{str(v)[:40]}”." + (f" Close names: {', '.join(near)}." if near else "") + " The options tool lists them all.")


def num(o: dict, k: str, d=None) -> float:
    v = o.get(k, d)
    if v is None:
        raise Problem(f"“{k}” is missing.")
    try:
        v = float(v)
    except (TypeError, ValueError):
        raise Problem(f"“{k}” must be a number.") from None
    if v != v or abs(v) > 1e6:
        raise Problem(f"“{k}” is not a usable number.")
    return v


def length(c: dict) -> float:
    return (c["out"] - c["in"]) / (c.get("speed") or 1)


def item_len(kind: str, x: dict) -> float:
    return length(x) if kind == "clips" else x["out"] - x["in"] if kind == "audio" else x.get("dur") or 0


def find(pr: dict, iid) -> tuple[str, int]:
    for k in LISTS:
        for i, x in enumerate(pr.get(k) or []):
            if x["id"] == iid:
                return k, i
    raise Problem(f"There is no item with the id “{str(iid)[:20]}”. Read the project again to see the ids.")


def media_id(v) -> str:
    """A media id, or the exact name of a file that is in Media."""
    if str(v).startswith("local-"):  # found with find_local_media: used where it is
        from . import libraries
        return libraries.take("owner", str(v))
    m = studio.media()
    if v in m:
        return v
    hit = [k for k, it in m.items() if it["name"] == v]
    if hit:
        return hit[-1]
    raise Problem(f"“{str(v)[:60]}” is not in Media. Add it with import_media first.")


# ── cutting ───────────────────────────────────────────────────────────────────
def _kf_cut(kf: dict, at: float, first: bool) -> dict:
    return {k: camera.cut(pts, at)[0 if first else 1] for k, pts in (kf or {}).items() if pts}


def _parts(c: dict, at: float) -> tuple[dict, dict]:
    """A clip cut in two at `at` seconds after its start."""
    if c.get("ramp"):
        raise Problem("This clip has a speed curve. Remove it (set ramp to null) before cutting the clip.")
    cut = c["in"] + at * (c.get("speed") or 1)
    a, b = {**copy.deepcopy(c), "out": cut, "fadeOut": 0}, {**copy.deepcopy(c), "id": new_id(), "in": cut, "fadeIn": 0, "trans": None}
    if c.get("kf"):
        a["kf"], b["kf"] = _kf_cut(c["kf"], at, True), _kf_cut(c["kf"], at, False)
    ca = c.get("ca") or {}
    a["ca"], b["ca"] = {k: v for k, v in ca.items() if k != "out"}, {k: v for k, v in ca.items() if k not in ("in", "lo")}
    return a, b


def _free_parts(kind: str, x: dict, at: float) -> tuple[dict, dict]:
    a, b = copy.deepcopy(x), {**copy.deepcopy(x), "id": new_id(), "start": x["start"] + at}
    if kind == "audio":
        a["out"] = b["in"] = x["in"] + at
        a["fadeOut"] = b["fadeIn"] = 0
    else:
        a["dur"], b["dur"] = at, x["dur"] - at
        if kind == "overlays" and (studio.media().get(x["media"]) or {}).get("kind") == "video":
            b["in"] = (x.get("in") or 0) + at
        if kind in ("texts", "overlays"):
            a["out"], b["anim"] = "none", "none"
            if x.get("kf"):
                a["kf"], b["kf"] = _kf_cut(x["kf"], at, True), _kf_cut(x["kf"], at, False)
    return a, b


def split(pr: dict, at: float, ids: list | None = None) -> list[str]:
    made = []
    for kind in (("clips",) if not ids else LISTS[:5]):
        st = studio.clip_starts(pr["clips"]) if kind == "clips" else []
        for i in reversed(range(len(pr.get(kind) or []))):
            x = pr[kind][i]
            s = st[i] if st else x["start"]
            if (ids and x["id"] not in ids) or not s + 0.04 < at < s + item_len(kind, x) - 0.04:
                continue
            a, b = _parts(x, at - s) if kind == "clips" else _free_parts(kind, x, at - s)
            pr[kind][i:i + 1] = [a, b]
            made.append(b["id"])
    if not made:
        raise Problem(f"Nothing can be split at {at:g} s: it is not inside a clip.")
    return made


def cut(pr: dict, a: float, b: float) -> None:
    """Takes a stretch of time out of the whole film: clips, titles, sounds and markers close up."""
    if b - a < 0.02:
        raise Problem("The part to cut must have an end after its start.")
    old = studio.clip_starts(pr["clips"])
    ends = [s + length(c) for s, c in zip(old, pr["clips"])]
    out, marks = [], []  # marks: (old time, new time) at the edges of what stays
    for c, s, e in zip(pr["clips"], old, ends):
        lo, hi = max(a, s), min(b, e)
        if hi - lo < 0.02:
            out.append(c)
            marks.append((c["id"], s, e, 0.0))
            continue
        left, right = lo - s, e - hi
        if left >= 0.04 and right >= 0.04:
            x, rest = _parts(c, left)
            _, y = _parts(rest, hi - lo)
            out += [x, y]
            marks += [(x["id"], s, lo, 0.0), (y["id"], hi, e, 0.0)]
        elif left >= 0.04:
            out.append(_parts(c, left)[0])
            marks.append((c["id"], s, lo, 0.0))
        elif right >= 0.04:
            y = {**_parts(c, hi - s)[1], "id": c["id"], "trans": c.get("trans")}
            out.append(y)
            marks.append((c["id"], hi, e, 0.0))
    had = bool(pr["clips"])
    pr["clips"] = out
    gone = b - a
    move = lambda t: t if t <= a else a if t < b else t - gone  # noqa: E731
    if had and a >= max(ends):  # after the main track: only free items are there
        pass
    for k in ("texts", "overlays", "adjust", "audio"):
        keep = []
        for x in pr.get(k) or []:
            s, e = x["start"], x["start"] + item_len(k, x)
            if k == "audio" and x.get("duck") is not None and s <= a and e >= b:  # music goes on: only its end comes earlier
                x["out"] = max(x["in"] + 0.1, x["out"] - gone)
                keep.append(x)
            elif s >= a - 0.01 and e <= b + 0.01:
                continue
            elif e <= a or s >= b:
                keep.append({**x, "start": move(s)})
            elif k == "audio" or (k == "overlays" and (studio.media().get(x["media"]) or {}).get("kind") == "video"):
                if s < a - 0.04:
                    keep.append(_free_parts(k, x, a - s)[0])
                if e > b + 0.04:
                    y = _free_parts(k, x, b - s)[1]
                    keep.append({**y, "start": a, **({"id": x["id"]} if s >= a - 0.04 else {})})
            else:
                keep.append({**x, "start": move(s), "dur": max(0.2, move(e) - move(s))})
        pr[k] = keep
    pr["marks"] = [{**x, "t": move(x["t"])} for x in pr.get("marks") or [] if not a < x["t"] < b]


def _film(pr: dict) -> float:
    """Where the last clip ends (0 without clips)."""
    return studio.clip_starts(pr["clips"])[-1] + length(pr["clips"][-1]) if pr["clips"] else 0.0


def _open(pr: dict, at: float, by: float) -> None:
    """Makes room: whatever starts at or after `at` moves `by` seconds later (or earlier, when `by` is below 0)."""
    for k in ("texts", "overlays", "adjust", "audio"):
        for x in pr.get(k) or []:
            if x["start"] >= at - 0.01:
                x["start"] += by
    for x in pr.get("marks") or []:
        if x["t"] >= at - 0.01:
            x["t"] += by


# ── values ────────────────────────────────────────────────────────────────────
def _animation(v) -> dict:
    v = v if isinstance(v, dict) else {}
    M = studio.MOTION
    return {k: pick(v[k], M[k], f"{k} animation") for k in ("in", "out", "loop") if v.get(k) and v[k] != "none"}


SLIDERS = {"adjust": studio.ADJUST, "details": studio.DETAILS, "blur": studio.EFFECTS}
PLAIN = {"speed": (0.25, 4), "volume": (0, 2), "filter_amount": (0, 1), "grade_amount": (0, 1)}


def ranges(group: str, *only) -> str:
    """The sliders of a group with their ends, for the tool description: "exposure -2 to 2, contrast -1 to 1"."""
    return ", ".join(f"{k} {lo:g} to {hi:g}" for k, (lo, hi) in SLIDERS[group].items() if not only or k in only)


def outside(steps: list) -> list[str]:
    """Slider values beyond their ends, in words. The project keeps the nearest end; the AI app has to know."""
    out = []

    def look(i: int, name: str, v, lo: float, hi: float) -> None:
        if isinstance(v, (int, float)) and not isinstance(v, bool) and not lo <= v <= hi:
            out.append(f"Step {i}: {name} {v:g} is outside {lo:g} to {hi:g}, {max(lo, min(hi, v)):g} was used.")
    for i, s in enumerate(steps, 1):
        if not isinstance(s, dict) or s.get("op") not in ("set", "add_clip", "add_overlay", "add_audio"):
            continue
        for group, sliders in SLIDERS.items():
            for k, v in (s[group].items() if isinstance(s.get(group), dict) else ()):
                if k in sliders:
                    look(i, k, v, *sliders[k])
        for k, ends in PLAIN.items():
            look(i, k, s.get(k), *ends)
    return out[:40]


def _look(old: dict, o: dict) -> dict:
    look = copy.deepcopy(old or {})
    if "filter" in o:
        look.pop("filter", None)
        look.pop("famt", None)
        if o["filter"] and o["filter"] != "none":
            look.update(filter=pick(o["filter"], studio.FILTERS, "filter"), famt=num(o, "filter_amount", 1))
    elif "filter_amount" in o and look.get("filter"):
        look["famt"] = num(o, "filter_amount")
    if "grade" in o:
        from . import looks
        look["preset"] = pick(o["grade"] or "neutral", (*studio.PRESETS, *looks.names()) if o["grade"] else studio.PRESETS, "color grade")
        look["intensity"] = num(o, "grade_amount", 1)
    for group, names in (("adjust", studio.ADJUST), ("details", studio.DETAILS), ("blur", studio.EFFECTS)):
        if isinstance(o.get(group), dict):
            key = "effects" if group == "blur" else group
            look[key] = {**(look.get(key) or {}), **{pick(k, names, f"{group} control"): v for k, v in o[group].items()}}
    return look


def _own_style(v) -> dict | None:
    if not v or v == "none":
        return None
    if not isinstance(v, dict):
        raise Problem("css is an object such as {\"color\": \"#fff\", \"text-shadow\": \"0 .05em .2em #000\"}.")
    v = {re.sub(r"(?<=[a-z])[A-Z]", lambda m: "-" + m[0].lower(), str(k).strip()) if "-" not in str(k) else k: x for k, x in v.items()}  # backgroundClip is background-clip
    good = studio.text_css(v)
    if bad := [k for k in v if ("background-clip" if k == "-webkit-background-clip" else str(k).strip().lower()) not in good]:
        raise Problem(f"“{bad[0]}: {str(v[bad[0]])[:80]}” can't be used in a text style. Properties: {', '.join(studio.TEXT_CSS)}. No quotes, files, variables or web addresses.")
    return v


LOOKS = ("filter", "filter_amount", "grade", "grade_amount", "adjust", "details", "blur")
CLIP = {"in", "out", "speed", "volume", "fit", "motion", "fadeIn", "fadeOut", "denoise", "bgblur", "fx", "fy", "off", "ramp", "voice", "lut"}
TEXT = {"text", "start", "dur", "x", "y", "size", "color", "bg", "font", "anim", "out", "loop", "stroke", "hl", "hbg", "said", "wm", "tfx", "css", "dz", "big", "acc", "al", "arc", "row", "off", "rd"}
AUDIO = {"start", "in", "out", "volume", "fadeIn", "fadeOut", "duck", "denoise", "row", "off", "voice"}
OVER = {"start", "dur", "in", "x", "y", "w", "opacity", "round", "anim", "out", "volume", "key", "keyStrength", "row", "off"}
ADJ = {"start", "dur", "b", "c", "s", "h", "w", "g", "bl", "row", "off"}
MARK = {"t", "name", "color", "note", "dur"}
KEYS = {"clips": CLIP, "texts": TEXT, "audio": AUDIO, "overlays": OVER, "adjust": ADJ, "marks": MARK}
ALIAS = {"duration": "dur", "font_size": "size", "animation_in": "anim", "fade_in": "fadeIn", "fade_out": "fadeOut", "width": "w", "text_effect": "tfx", "design": "dz", "big_word": "big", "accent": "acc",
         "highlight": "hl", "highlight_box": "hbg", "background": "bg", "outline": "stroke", "word_move": "wm", "animation_out": "out", "track": "row"}
COLOR = re.compile(r"#[0-9a-fA-F]{6}")


def values(kind: str, x: dict, o: dict) -> dict:
    """The asked values, checked by name, put on item x."""
    o = {(ALIAS.get(k, k) if not (kind == "adjust" and k == "width") and not (k == "animation_out" and kind in ("clips", "audio")) else k): v for k, v in o.items()}
    if kind in ("clips", "overlays") and o.get("grade"):
        from . import looks
        o = looks.grade(x, o)
    for k, v in o.items():
        if k in ("op", "id", "ids", "media", "at", "index", "ripple", "captions", "style"):
            continue
        if kind in ("clips", "overlays") and k in LOOKS:
            x["look"] = _look(x.get("look"), {q: o[q] for q in LOOKS if q in o})
        elif kind == "clips" and k == "effects":
            x["efx"] = [{"id": pick(e if isinstance(e, str) else (e or {}).get("name") or (e or {}).get("id"), studio.EFX, "effect"),
                         "amt": 0.7 if isinstance(e, str) else e.get("amount", e.get("amt", 0.7))} for e in (v or [])]
        elif kind == "clips" and k == "animation":
            x["ca"] = _animation(v)
        elif kind == "clips" and k == "transform":
            if not isinstance(v, dict):
                raise Problem("transform is an object: scale, x, y, rotate, opacity, flip_h, flip_v, crop.")
            names = {"scale": "s", "rotate": "r", "opacity": "op", "flip_h": "fh", "flip_v": "fv"}
            x["tf"] = {**(x.get("tf") or {}), **{names.get(q, q): w for q, w in v.items()}}
        elif kind in ("clips", "texts", "overlays") and k == "keyframes":
            names = {"scale": "s", "rotate": "r", "opacity": "op"}
            x["kf"] = {names.get(q, q): w for q, w in (v or {}).items()}
        elif k not in KEYS[kind]:
            raise Problem(f"“{k}” can't be set on this item. It takes: {', '.join(sorted(KEYS[kind] | (set(LOOKS) if kind in ('clips', 'overlays') else set()) | ({'effects', 'animation', 'transform', 'keyframes'} if kind == 'clips' else {'keyframes'} if kind in ('texts', 'overlays') else set())))}.")
        else:
            if kind == "texts" and k == "css":
                v = _own_style(v)
            elif kind == "texts" and k == "tfx":
                x.pop("css", None)  # a ready style takes the place of a written one
            if kind == "texts" and v and k in ("css", "tfx"):
                x.pop("dz", None)
            if kind == "texts" and v:
                if k == "dz":
                    v = pick(v, studio.DESIGNS, "text design")
                    x["stroke"], x["bg"], x["anim"] = False, "", "none"
                    x.pop("css", None)
                    x.pop("tfx", None)
                elif k == "tfx":
                    pick(v, studio.TEXTFX, "text effect")
                elif k == "anim":
                    pick(v, studio.ANIMS, "text animation")
                elif k == "out":
                    pick(v, studio.OUTS, "closing animation")
                elif k == "loop":
                    pick(v, studio.LOOPS, "repeating animation")
                elif k == "wm":
                    pick(v, studio.WORD_MOVES, "word move")
            if kind == "clips" and k == "motion":
                pick(v, studio.MOTIONS, "camera move")
            if k in ("color", "bg", "hl", "hbg", "said", "key") and v and not COLOR.fullmatch(str(v)):
                raise Problem(f"“{k}” is a color such as #ffcc00.")
            x[k] = v
    return x


# ── the steps ─────────────────────────────────────────────────────────────────
def _add_clip(pr: dict, o: dict) -> list[str]:
    mid = media_id(o.get("media"))
    it = studio.media()[mid]
    if it["kind"] == "audio":
        raise Problem(f"“{it['name']}” is a sound. Use add_audio.")
    a = num(o, "in", 0)
    b = num(o, "out", it["duration"] if it["kind"] == "video" else a + num(o, "duration", o.get("dur", 3)))
    if it["kind"] == "video" and not 0 <= a < b <= it["duration"] + 0.05:
        raise Problem(f"“{it['name']}” is {it['duration']:.2f} s long, so in {a:g} and out {b:g} do not fit.")
    c = {"id": new_id(), "media": mid, "in": a, "out": b, "speed": 1, "volume": 1, "fit": "cover"}
    values("clips", c, {k: v for k, v in o.items() if k not in ("in", "out", "duration", "dur", "start")})
    st = studio.clip_starts(pr["clips"])
    at = o.get("at", o.get("start"))
    if o.get("index") is not None:
        i = max(0, min(int(num(o, "index")), len(pr["clips"])))
    elif at is not None:
        t = num({"at": at}, "at")
        inside = next((j for j, (s, x) in enumerate(zip(st, pr["clips"])) if s + 0.05 < t < s + length(x) - 0.05), None)
        if inside is not None:
            split(pr, t)
            st = studio.clip_starts(pr["clips"])
        i = next((j for j, s in enumerate(st) if s >= t - 0.05), len(pr["clips"]))
    else:
        i = len(pr["clips"])
    if o.get("ripple", True) and i < len(pr["clips"]):
        _open(pr, st[i], length(c))
    pr["clips"].insert(i, c)
    return [c["id"]]


LANE = {"texts": "T", "audio": "A", "overlays": "O", "adjust": "O"}


def _on_track(pr: dict, kind: str, x: dict, want=None) -> None:
    """Puts an item on a track: by its number, by its name, or on the one its kind of thing belongs on. A name that is not there yet makes
    a new track, and where a track is taken at that time the next one of the same name is used, so nothing hides another."""
    lane, end = LANE[kind], x["start"] + item_len(kind, x)
    if isinstance(want, (int, float)) or str(want or "").isdigit():
        x["row"] = max(0, min(studio.MAX_ROWS - 1, int(want)))
        return
    name = " ".join(str(want or "").split())[:20]
    if not name:
        if kind == "audio":
            name = "Music" if x.get("duck") or end - x["start"] > 20 else "Voice" if "voice" in str(studio.media()[x["media"]]["name"]).lower() else "Sounds"
        elif kind == "texts":
            name = "Captions" if x.get("cap") else "Titles"
        else:
            name = "Looks" if kind == "adjust" else "Overlays"
    here = [y for k, l in LANE.items() if l == lane for y in pr.get(k) or [] if y is not x]
    size = {id(y): item_len(k, y) for k, l in LANE.items() if l == lane for y in pr.get(k) or []}
    rows = pr.setdefault("tracks", {}).setdefault("rows", {})
    used = {int(y.get("row") or 0) for y in here}
    for n in range(1, studio.MAX_ROWS + 1):
        label = name if n == 1 else f"{name} {n}"
        r = next((int(k[1:]) - 1 for k, v in rows.items() if k[0] == lane and str(v.get("name") or "").lower() == label.lower()), None)
        if r is None:
            r = next((i for i in range(studio.MAX_ROWS) if i not in used and not (rows.get(f"{lane}{i + 1}") or {}).get("name")), studio.MAX_ROWS - 1)
            rows[f"{lane}{r + 1}"] = {**(rows.get(f"{lane}{r + 1}") or {}), "name": label}
        elif any(int(y.get("row") or 0) == r and y["start"] < end - 0.01 and y["start"] + size[id(y)] > x["start"] + 0.01 for y in here):
            continue
        x["row"] = r
        return


def _add_free(pr: dict, kind: str, o: dict) -> list[str]:
    start = num(o, "start", o.get("at", 0))
    if kind == "texts":
        txt = str(o.get("text") or "").strip()
        if not txt:
            raise Problem("The text is empty.")
        x = {"id": new_id(), "text": txt, "start": start, "dur": 3, "x": 0.5, "y": 0.5, "size": 80, "color": "#ffffff", "bg": "", "font": "bold", "anim": "pop", "stroke": True}
        if o.get("style"):
            x.update(CAPTIONS[pick(o["style"], CAPTIONS, "caption style")])
        if o.get("captions"):
            x["cap"] = True
    elif kind == "adjust":
        x = {"id": new_id(), "start": start, "dur": 3}
    else:
        mid = media_id(o.get("media"))
        it = studio.media()[mid]
        if kind == "audio":
            if it["kind"] == "image" or (it["kind"] == "video" and not it.get("has_audio")):
                raise Problem(f"“{it['name']}” has no sound.")
            a = num(o, "in", 0)
            film = _film(pr)  # with no length given, a sound stops with the picture instead of playing on over black
            b = num(o, "out", min(it["duration"], a + num(o, "duration", o.get("dur", film - start if film - start > 0.3 else it["duration"]))))
            x = {"id": new_id(), "media": mid, "start": start, "in": a, "out": b, "volume": 1}
            o = {k: v for k, v in o.items() if k not in ("in", "out", "duration", "dur")}
        else:
            if it["kind"] == "audio":
                raise Problem(f"“{it['name']}” is a sound. Use add_audio.")
            x = {"id": new_id(), "media": mid, "start": start, "dur": min(it["duration"], 5) if it["kind"] == "video" else 4, "in": 0, "x": 0.5, "y": 0.5, "w": 0.4, "opacity": 1, "anim": "pop"}
            if o.get("fill") and it.get("w") and it.get("h"):  # wide enough that no edge of the picture under it shows
                x.update(w=round(min(4, max(1, it["w"] / it["h"] * pr["h"] / pr["w"])) + 0.002, 3), anim="none")
            o = {k: v for k, v in o.items() if k != "fill"}
    on = o.get("track", o.get("row"))
    values(kind, x, {k: v for k, v in o.items() if k not in ("start", "track", "row")})
    _on_track(pr, kind, x, on)
    pr.setdefault(kind, []).append(x)
    return [x["id"]]


def track(pr: dict, o: dict) -> list[str]:
    """A whole track: its name, its switches and its place among the tracks of its kind. T1 is the first text track, O1 of overlays, A1 of sound, V the main video."""
    want = str(o.get("track") or "").strip()
    trk = pr["tracks"] = pr.get("tracks") or {}
    rows = trk.setdefault("rows", {})
    kinds = {"T": ["texts"], "O": ["overlays", "adjust"], "A": ["audio"]}
    n = {k: 1 + max([int(x.get("row") or 0) for q in l for x in pr.get(q) or []], default=0) for k, l in kinds.items()}
    m = re.fullmatch(r"([TOA])([1-9]\d*)|(V)1?", want.upper())
    key = (m[3] or m[1] + m[2]) if m else next((k for k, x in rows.items() if want and str(x.get("name") or "").lower() == want.lower() and k[0] in n and int(k[1:]) <= n[k[0]]), "")
    if not key or (key != "V" and int(key[1:]) > n[key[0]]):
        raise Problem("There is no such track. This project has " + ", ".join([f"{k}{i + 1}" + (f" ({rows[f'{k}{i + 1}']['name']})" if (rows.get(f"{k}{i + 1}") or {}).get("name") else "") for k in n for i in range(n[k])] + ["V"]) + ".")
    lane, r = key[0], int(key[1:] or 1) - 1
    own = lambda i: trk.setdefault(lane, {}) if i == 0 else rows.setdefault(f"{lane}{i + 1}", {})  # noqa: E731
    if o.get("name") is not None and lane != "V":
        rows.setdefault(key, {})["name"] = " ".join(str(o["name"]).split())[:24]
    for k in ("mute", "hide", "lock"):
        if o.get(k) is not None:
            own(r)[k] = bool(o[k])
    strips = pr.setdefault("mix", {}).setdefault("s", {}) if lane == "A" and (o.get("solo") is not None or o.get("to") is not None) else {}
    if o.get("solo") is not None:
        if lane == "A":
            s = strips.setdefault(f"A{r}", {})
            s["solo"] = True
            if not o["solo"]:
                s.pop("solo")
        else:
            own(r)["solo"] = bool(o["solo"])
        if o["solo"]:
            own(r)["mute" if lane == "A" else "hide"] = False
    if o.get("to") is not None:
        if lane == "V":
            raise Problem("The main video track has no other place.")
        to = int(num(o, "to")) - 1
        if not 0 <= to < n[lane]:
            raise Problem(f"to is a place from 1 to {n[lane]}.")
        order = list(range(n[lane]))
        order.insert(to, order.pop(r))
        at = {old: i for i, old in enumerate(order)}
        for q in kinds[lane]:
            for x in pr.get(q) or []:
                x["row"] = at[int(x.get("row") or 0)]
            if pr.get(q):
                pr[q].sort(key=lambda x: x["row"])
        flags = ("lock", "mute", "hide", "solo")
        was = [({k: v for k, v in (rows.get(f"{lane}{i + 1}") or {}).items() if k not in flags}, {k: v for k, v in own(i).items() if k in flags}) for i in order]
        for i, (look, sw) in enumerate(was):
            rows[f"{lane}{i + 1}"] = look if i == 0 else {**look, **sw}
            if i == 0:
                trk[lane] = sw
        if lane == "A":
            new = lambda d: {f"A{at[int(k[1:])]}" if re.fullmatch(r"A\d+", k) and int(k[1:]) in at else k: v for k, v in d.items()}  # noqa: E731
            pr["mix"]["s"] = new(strips)
            prod = pr.get("prod") or {}
            if prod.get("roles"):
                prod["roles"] = new(prod["roles"])
            if (prod.get("lang") or {}).get("a"):
                prod["lang"]["a"] = new(prod["lang"]["a"])
    return []


def _ids(o: dict) -> list[str]:
    v = o.get("ids", o.get("id"))
    v = v if isinstance(v, list) else [v] if v else []
    if not v:
        raise Problem("Say which item: “id” or “ids”.")
    return v


def step(pr: dict, o: dict) -> list[str]:
    """One step on the project (changed in place). Gives the ids it made or changed."""
    if not isinstance(o, dict) or "op" not in o:
        raise Problem("Every step needs “op”.")
    op = pick(o["op"], OPS, "step")
    if op == "add_clip":
        return _add_clip(pr, o)
    if op in ("add_text", "add_audio", "add_overlay", "add_adjustment"):
        return _add_free(pr, {"add_text": "texts", "add_audio": "audio", "add_overlay": "overlays", "add_adjustment": "adjust"}[op], o)
    if op == "code":
        from . import film_code
        ids, o["_said"] = film_code.change(pr, o)
        return ids
    if op == "add_marker":
        x = {"id": new_id(), "t": num(o, "t", o.get("at", o.get("start"))), "name": str(o.get("name") or "")[:60], "note": str(o.get("note") or "")[:300], **({"color": o["color"]} if o.get("color") else {})}
        pr.setdefault("marks", []).append(x)
        return [x["id"]]
    if op == "split":
        return split(pr, num(o, "at"), _ids(o) if o.get("id") or o.get("ids") else None)
    if op == "cut":
        parts = o.get("ranges") or [[num(o, "start"), num(o, "end")]]
        for a, b in sorted(([float(x[0]), float(x[1])] for x in parts), reverse=True):  # from the end, so the other times stay true
            cut(pr, a, b)
        return []
    if op == "delete":
        for i in _ids(o):
            kind, k = find(pr, i)
            if kind == "clips" and o.get("ripple", True):  # titles and sounds over the clip go with it
                s = studio.clip_starts(pr["clips"])[k]
                cut(pr, s + studio.overlap(pr["clips"], k), s + length(pr["clips"][k]))
            if any(x["id"] == i for x in pr[kind]):
                pr[kind] = [x for x in pr[kind] if x["id"] != i]
        return []
    if op == "move":
        i = _ids(o)[0]
        kind, k = find(pr, i)
        if kind == "clips":
            c = pr["clips"].pop(k)
            to = int(num(o, "index")) if o.get("index") is not None else next((j for j, s in enumerate(studio.clip_starts(pr["clips"])) if s >= num(o, "start") - 0.05), len(pr["clips"]))
            pr["clips"].insert(max(0, min(to, len(pr["clips"]))), c)
        else:
            pr[kind][k]["t" if kind == "marks" else "start"] = max(0, num(o, "start", o.get("t")))
            if o.get("track") is not None:
                _on_track(pr, kind, pr[kind][k], o["track"])
        return [i]
    if op == "effect":
        from . import ai_more
        return ai_more.chain(pr, o, ["film"] if o.get("ids", o.get("id")) == "film" else [x["id"] for x in pr["clips"]] if o.get("ids") == "clips" else _ids(o))
    if op == "set":
        ids = [x["id"] for x in pr["clips"]] if o.get("ids") == "clips" else [x["id"] for x in pr["texts"] if x.get("cap")] if o.get("ids") == "captions" else _ids(o)
        for i in ids:
            kind, k = find(pr, i)
            x, was = pr[kind][k], None
            if kind == "clips":
                was = studio.clip_starts(pr["clips"])[k] + length(x)
            if o.get("style") and kind == "texts":
                x.pop("css", None)
                x.update(CAPTIONS[pick(o["style"], CAPTIONS, "caption style")])
            if o.get("media"):
                x["media"] = media_id(o["media"])
            values(kind, x, {q: w for q, w in o.items() if q != "more"})
            if "more" in o:
                from . import ai_more
                ai_more.more(x, o["more"])
            if kind == "clips" and x["out"] - x["in"] < 0.05:
                raise Problem("The clip's out must be after its in.")
            if was is not None and o.get("ripple", True) and k + 1 < len(pr["clips"]):  # a new length moves what comes after it
                d = studio.clip_starts(pr["clips"])[k] + length(x) - was
                if abs(d) > 0.01:
                    _open(pr, was, d)
        return list(ids)
    if op == "transition":
        kind = pick(o.get("kind", "fade"), studio.TRANS, "transition")
        ids = [c["id"] for c in pr["clips"][1:]] if o.get("ids", o.get("id")) in ("all", None) else _ids(o)
        for i in ids:
            k, n = find(pr, i)
            if k != "clips":
                raise Problem("Transitions go on clips: the id is the clip that comes in.")
            if n == 0:
                raise Problem("The first clip has nothing before it. Use its “animation” instead.")
            was = studio.clip_starts(pr["clips"])[n]
            pr["clips"][n]["trans"] = {"kind": kind, "dur": num(o, "duration", o.get("dur", 0.5))}
            d = studio.clip_starts(pr["clips"])[n] - was  # most transitions pull the clip over the one before it: its captions and sounds come along
            if o.get("ripple", True) and abs(d) > 0.001:
                _open(pr, was, d)
        return ids
    if op in ("camera_move", "zoom"):  # the camera goes to a point of a clip, and back
        if op == "zoom":  # the short form: there and back in one length
            at, dur, r = num(o, "at", o.get("start")), num(o, "duration", o.get("dur", 2)), o.get("ease", 0.35)
        else:
            at = num(o, "start", o.get("at"))
            extra = [k for k in o if k not in ("op", "at", *camera.KEYS)]
            if extra:
                raise Problem(f"camera_move has no value “{str(extra[0])[:30]}”. It has: {', '.join(camera.KEYS)}.")
        st = studio.clip_starts(pr["clips"])
        n = next((j for j, (s, c) in enumerate(zip(st, pr["clips"])) if s - 1e-6 <= at < s + length(c)), None)
        if n is None:
            raise Problem(f"There is no clip at {at:g} s.")
        c, a = pr["clips"][n], max(0.0, at - st[n])
        if op == "zoom":
            all_, name = min(length(c) - a, dur), r if isinstance(r, str) else "smooth"
            if all_ < 0.2:
                raise Problem("The zoom is too short.")
            r = min(num(o, "ease", 0.35) if not isinstance(r, str) else 0.35, all_ / 2)
            o = {"to_scale": num(o, "to", 1.25), "x": o.get("x"), "y": o.get("y"), "duration": r, "hold": all_ - 2 * r, "return_duration": r, "ease": name}
        c["kf"] = camera.move(c, length(c), a, o)
        return [c["id"]]
    if op == "cut_to_beats":
        from . import beatcut, studio_ai
        mid = beatcut.song(pr, media_id(o["media"]) if o.get("media") else "")
        was = [c["id"] for c in pr["clips"]]
        beatcut.cut(pr, studio_ai.beats_of(mid)["beats"], mid, int(num(o, "every", 1)), num(o, "punch", 0))
        return was
    if op == "compound":
        if not isinstance(o.get("_made"), dict):
            raise Problem("A compound clip is made with edit_project.")
        return [studio.place(pr, _ids(o), o["_made"])]
    if op == "break_apart":
        return studio.apart(pr, _ids(o)[0])
    if op == "clear_captions":
        pr["texts"] = [x for x in pr["texts"] if not x.get("cap")]
        return []
    if op == "track":
        return track(pr, o)
    # project
    if o.get("name"):
        pr["name"] = str(o["name"])
    if o.get("aspect"):
        pr["aspect"] = pick(o["aspect"], studio.SIZES, "shape")
    if o.get("background"):
        if not COLOR.fullmatch(str(o["background"])):
            raise Problem("The background is a color such as #101820.")
        pr["bg"] = o["background"]
    if o.get("loudness") is not None:
        pr["master"] = {"lufs": num(o, "loudness")}
    if "more" in o:
        from . import ai_more
        ai_more.more(pr, o["more"], True)
    return []


# ── what the AI reads ─────────────────────────────────────────────────────────
def _short(v):
    return round(v, 3) if isinstance(v, float) else v


def view(pr: dict, full: bool = False) -> dict:
    """The timeline in few words: times in seconds, and only the values that are not the normal ones."""
    m = studio.media()
    name = lambda k: (m.get(k) or {}).get("name", "missing file")  # noqa: E731
    plain = {"speed": 1, "volume": 1, "fit": "cover", "motion": "none", "opacity": 1, "bg": "", "out": "", "loop": "", "row": 0, "fadeIn": 0, "fadeOut": 0, "round": False, "key": "",
             "denoise": False, "bgblur": False, "fx": 0.5, "fy": 0.5, "off": False, "hl": "", "hbg": "", "said": "", "tfx": "", "wm": "pop", "keyStrength": 0.15, "ramp": None, "orig": ""}
    slim = lambda x, keys: {k: _short(x[k]) for k in keys if k in x and x[k] != plain.get(k, "\0") and x[k] not in (None, {}, [])}  # noqa: E731
    st = studio.clip_starts(pr["clips"])
    clips = []
    for i, (c, s) in enumerate(zip(pr["clips"], st)):
        v = {"id": c["id"], "media": c["media"], "file": name(c["media"]), "start": _short(s), "end": _short(s + length(c)), "in": c["in"], "out": c["out"], **slim(c, sorted(CLIP - {"in", "out", "voice", "lut"}))}
        if c.get("look"):
            v["look"] = c["look"]
        if c.get("sub"):
            v["compound"] = {"clips": len(c["sub"]), **{k: len(x) for k, x in (c.get("subx") or {}).items()}}
        if c.get("efx"):
            v["effects"] = [{"name": e["id"], "amount": e["amt"]} for e in c["efx"]]
        if c.get("ca"):
            v["animation"] = c["ca"]
        if c.get("kf"):
            v["keyframes"] = c["kf"] if full else sorted(c["kf"])
        if i and (c.get("trans") or {}).get("kind", "none") != "none":
            v["transition"] = c["trans"]
        tf = {k: x for k, x in (c.get("tf") or {}).items() if x not in (0, 1, False, "", "normal", "rect", 0.15, {"l": 0, "r": 0, "t": 0, "b": 0}) or (k == "s" and x != 1)}
        if tf:
            v["transform"] = tf
        clips.append(v)
    caps = [x for x in pr["texts"] if x.get("cap")]
    texts = [x for x in pr["texts"] if full or not x.get("cap")]
    moves = lambda x: {"keyframes": x["kf"] if full else sorted(x["kf"])} if x.get("kf") else {}  # noqa: E731
    row = lambda k, keys: [{"id": x["id"], **({"media": x["media"], "file": name(x["media"])} if "media" in x else {}), **slim(x, sorted(keys)), **moves(x)} for x in pr.get(k) or []]  # noqa: E731
    out = {"id": pr["id"], "name": pr["name"], "size": f"{pr['w']}x{pr['h']}", "fps": pr.get("fps", 30), "duration": studio.duration(pr), "clips": clips,
           "texts": [{"id": x["id"], **slim(x, sorted(TEXT)), **({"caption": True} if x.get("cap") else {}), **moves(x)} for x in texts],
           "audio": row("audio", AUDIO - {"voice"}), "overlays": row("overlays", OVER), "adjustments": row("adjust", ADJ), "markers": row("marks", MARK)}
    if caps and not full:
        out["captions"] = {"count": len(caps), "first": caps[0]["text"], "last_ends": _short(max(x["start"] + x["dur"] for x in caps)), "note": "Ask for detail=full to see each one."}
    trk = pr.get("tracks") or {}
    sw = {**{f"{k}1" if k != "V" else k: {**((trk.get("rows") or {}).get(f"{k}1") or {}), **(trk.get(k) or {})} for k in "TOVA"}, **{k: v for k, v in (trk.get("rows") or {}).items() if k[1:] != "1"}}
    for k, s in ((pr.get("mix") or {}).get("s") or {}).items():
        if s.get("solo") and re.fullmatch(r"A\d+", k):
            sw.setdefault(f"A{int(k[1:]) + 1}", {})["solo"] = True
    if said := {k: x for k, v in sw.items() if (x := {a: b for a, b in v.items() if a in ("name", "mute", "hide", "solo", "lock") and b})}:
        out["tracks"] = said
    film = _film(pr)
    if film and out["duration"] - film > 0.25:
        out["warning"] = f"The last clip ends at {film:.2f} s but the project goes on to {out['duration']:.2f} s, so the end is black."
    ex = pr.get("export") or {}
    if ex.get("status"):
        out["export"] = {k: ex.get(k) for k in ("status", "pct", "step", "error", "output") if ex.get(k) is not None}
    return {k: v for k, v in out.items() if v != []}
