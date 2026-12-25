"""The studio's deeper tools for AI apps: work on one file (background, slow motion, repairs, AI tools), tracking,
several cameras, dubbing, effect chains, and every setting a person can reach in the editor.

Each of them calls the function the editor itself uses, so a result looks the same whoever asked for it.
"""
from __future__ import annotations

import copy
import difflib
import io
import json
import time
from pathlib import Path

from . import ai_edit, studio, studio_gfx, studio_mix

Problem = ai_edit.Problem
UID, ADMIN = "owner", True
HELP: dict = json.loads(Path(__file__).with_name("gfx_help.json").read_text(encoding="utf-8"))

WORK = {
    "remove_background": "cuts the person or thing out; with only_main just the main person, not others or a building behind; the result is see-through (put it on top with add_overlay, or give a clip a new background)",
    "stabilize": "steadies a shaky shot", "reverse": "plays backwards", "freeze_frame": "the picture at `at` seconds, as an image",
    "slow_motion": "smooth slow motion with new in-between frames: times 2, 4 or 8, from start to end (at most 20 s)",
    "speed_curve": f"speed that changes along the way, from start to end; curve: {', '.join(studio.RAMPS)}",
    "motion_blur": "movement smears; amount 2 to 8", "remove_flicker": "evens out flickering light", "retouch_face": "smoother skin; amount 0 to 100, brighten 0 to 100",
    "sharpen_x2": "a sharper copy twice as big (AI)", "separate_sound": "voice only and music only, as two sounds (AI)",
    "remove_object": "fills in what is inside boxes, from start to end (AI)", "extend_picture": "a new shape, with the new space made up around the picture (AI); shape, prompt",
    "loop": "a clip that repeats without a visible seam, from start to end; amount = seconds of blending",
}


PART = ("slow_motion", "speed_curve", "remove_object", "loop")  # the tools that can take a part of a file


def _unused(do: str, a: dict) -> dict:
    """Says so when a part was asked for and the tool takes the whole file."""
    odd = [k for k in ("start", "end") if a.get(k) is not None and do not in PART and not (k == "start" and do in ("freeze_frame", "extend_picture"))]
    return {"not_used": f"{' and '.join(odd)}: {do} always takes the whole file. Set in and out of the clip on the timeline to use a part of it."} if odd else {}


def work(a: dict) -> dict:
    """One tool on one file: always a new file in Media."""
    mid, do = ai_edit.media_id(a["media"]), ai_edit.pick(a["do"], WORK, "tool")
    it = studio.media()[mid]
    n = lambda k, d=0.0: ai_edit.num(a, k, d)  # noqa: E731
    lo, hi = n("start"), n("end", it.get("duration") or 0)
    if do in ("slow_motion", "speed_curve", "loop") and not hi > lo:
        raise Problem("end must be after start.")
    made = lambda op, at=0.0, to=0.0: studio.derive(mid, op, at, UID, ADMIN, to)  # noqa: E731
    from . import studio_kit, studio_tools
    if do == "slow_motion":
        t = int(n("times", 2))
        if t not in (2, 4, 8):
            raise Problem("times is 2, 4 or 8.")
        got = made(f"smooth-{t}", lo, hi)
    elif do == "speed_curve":
        got = made("ramp-" + ai_edit.pick(a.get("curve", "montage"), studio.RAMPS, "speed curve"), lo, hi)
    elif do == "retouch_face":
        got = made(f"retouch-{max(0, min(100, int(n('amount', 40))))}-{max(0, min(100, int(n('brighten', 10))))}")
    elif do == "motion_blur":
        got = made(f"mblur-{max(2, min(8, int(n('amount', 4))))}")
    elif do == "freeze_frame":
        got = made("freeze", n("at", lo))
    elif do in ("remove_background", "stabilize", "reverse", "remove_flicker"):
        got = made({"remove_background": "cutout-main" if a.get("only_main") else "cutout", "remove_flicker": "deflicker"}.get(do, do))
    elif do == "sharpen_x2":
        got = studio_tools.upscale(mid, UID, ADMIN)
    elif do == "separate_sound":
        got = studio_tools.separate(mid, UID, ADMIN)
    elif do == "remove_object":
        got = studio_tools.remove(mid, _mask(a.get("boxes")), lo, hi, UID, ADMIN)
    elif do == "extend_picture":
        got = studio_tools.expand(mid, ai_edit.pick(a.get("shape", "9:16"), studio_tools.SHAPES, "shape"), str(a.get("prompt") or ""), n("at", lo), UID, ADMIN)
    else:
        got = _done(studio_kit.loop(mid, lo, hi, n("amount", 1), UID, ADMIN))
    out = _items(got)
    if not out:
        raise Problem("Nothing came out of that.")
    return {"made": out, **_unused(do, a), "next": "The first file is unchanged. Use the new one with add_clip, add_overlay or add_audio, or put it in place of a clip: set {id, media, in: 0, out: its seconds}."}


def _done(j: dict) -> dict:
    """What a background media job made, once it is ready."""
    from . import studio_media
    while (now := studio_media.job(UID)).get("id") == j["id"] and now["status"] == "running":
        time.sleep(0.3)
    if now.get("id") != j["id"] or now["status"] != "done":
        raise Problem(now.get("error") or "It was stopped.")
    return now["result"]


def _items(v) -> list[dict]:
    """The new media in an answer, whatever shape the tool gives it in."""
    if isinstance(v, dict) and "id" in v and "kind" in v:
        return [{"id": v["id"], "name": v["name"], "kind": v["kind"], **({"seconds": round(v["duration"], 2)} if v.get("duration") and v["kind"] != "image" else {}), **({"size": f"{v['w']}x{v['h']}"} if v.get("w") else {})}]
    return [x for q in (v.values() if isinstance(v, dict) else v if isinstance(v, list) else []) for x in _items(q)]


def _box(v, what: str = "box") -> list[float]:
    try:
        b = [float(x) for x in v]
    except (TypeError, ValueError):
        b = []
    if len(b) != 4 or not all(0 <= x <= 1 for x in b) or b[2] < 0.005 or b[3] < 0.005:
        raise Problem(f"{what} is [left, top, width, height], each from 0 to 1 of the picture.")
    return b


def _mask(boxes) -> bytes:
    from PIL import Image, ImageDraw
    if not isinstance(boxes, list) or not boxes:
        raise Problem("Give boxes: [[left, top, width, height], ...], each from 0 to 1 of the picture. view_media shows where things are.")
    im = Image.new("L", (1024, 1024), 0)
    d = ImageDraw.Draw(im)
    for b in boxes[:20]:
        x, y, w, h = _box(b, "Each box")
        d.rectangle([x * 1024, y * 1024, (x + w) * 1024, (y + h) * 1024], fill=255)
    f = io.BytesIO()
    im.save(f, "PNG")
    return f.getvalue()


# ── where a clip's picture is on the frame (clipGeo in app/src/edit/model.tsx) ───
def _geo(c: dict, m: dict, W: int, H: int):
    tf, kf = c.get("tf") or {}, c.get("kf") or {}
    k = (min if c.get("fit") == "contain" else max)(W / m["w"], H / m["h"])
    kx, ky = (W / m["w"], H / m["h"]) if c.get("fit") == "fill" else (k, k)
    ox, oy = (W - m["w"] * kx) * c.get("fx", 0.5), (H - m["h"] * ky) * c.get("fy", 0.5)

    def key(name: str, t: float, rest: float) -> float:
        pts = kf.get(name)
        if not pts:
            return rest
        if t <= pts[0][0]:
            return pts[0][1]
        for p, q in zip(pts, pts[1:]):
            if t <= q[0]:
                return p[1] + (q[1] - p[1]) * studio._kf_ease(p, (t - p[0]) / (q[0] - p[0]) if q[0] > p[0] else 1)
        return pts[-1][1]

    def at(t: float):
        s = key("s", t, tf.get("s", 1))
        return s * (-1 if tf.get("fh") else 1), s * (-1 if tf.get("fv") else 1), key("x", t, tf.get("x", 0)) * W, key("y", t, tf.get("y", 0)) * H

    def frame(u: float, v: float, t: float) -> tuple[float, float]:
        sx, sy, tx, ty = at(t)
        return (W / 2 + tx + (ox + u * m["w"] * kx - W / 2) * sx) / W, (H / 2 + ty + (oy + v * m["h"] * ky - H / 2) * sy) / H

    def media(x: float, y: float, t: float) -> tuple[float, float]:
        sx, sy, tx, ty = at(t)
        return ((W / 2 + (x * W - W / 2 - tx) / sx) - ox) / (m["w"] * kx), ((H / 2 + (y * H - H / 2 - ty) / sy) - oy) / (m["h"] * ky)
    return frame, media


def follow(pr: dict, a: dict):
    """A text or an overlay follows a face or a thing in the clip under it. Gives the change to make."""
    kind, k = ai_edit.find(pr, a["item"])
    if kind not in ("texts", "overlays"):
        raise Problem("Texts and overlays can follow something. For a clip, keep_subject_in_frame does that.")
    x = pr[kind][k]
    st = studio.clip_starts(pr["clips"])
    i = next((j for j, (s, c) in enumerate(zip(st, pr["clips"])) if s - 0.001 <= x["start"] < s + ai_edit.length(c) - 0.05), None)
    c = pr["clips"][i] if i is not None else None
    m = studio.media().get(c["media"]) if c else None
    if not m or m["kind"] != "video" or not m.get("w"):
        raise Problem("There is no video clip under this item at its start.")
    frame, inside = _geo(c, m, pr["w"], pr["h"])
    t0, end = x["start"] - st[i], min(x["start"] + x["dur"], st[i] + ai_edit.length(c))
    face, box = bool(a.get("face")), None
    if a.get("box") is not None:
        b = _box(a["box"])
        (u0, v0), (u1, v1) = inside(b[0], b[1], t0), inside(b[0] + b[2], b[1] + b[3], t0)
        cut = lambda v: max(0.0, min(1.0, v))  # noqa: E731
        box = [cut(min(u0, u1)), cut(min(v0, v1)), abs(u1 - u0), abs(v1 - v0)]
        box[2], box[3] = min(box[2], 1 - box[0]), min(box[3], 1 - box[1])
    elif not face:
        raise Problem("Say what to follow: face: true, or box [left, top, width, height] around it on the film at the item's start. view_project shows the frame.")
    sp = c.get("speed") or 1
    r = studio.track(c["media"], c["in"] + t0 * sp, c["in"] + (end - st[i]) * sp, box, face, UID, ADMIN)
    pts = [(st[i] + (t - c["in"]) / sp - x["start"], *frame(u, v, (t - c["in"]) / sp)) for t, u, v in r["pts"]]
    dx, dy = (0.0, 0.0) if a.get("centered") else (x["x"] - pts[0][1], x["y"] - pts[0][2])
    path = [[round(t, 3), round(u + dx, 4), round(v + dy, 4)] for t, u, v in pts]

    def go(q: dict) -> list[str]:
        kd, n = ai_edit.find(q, x["id"])
        q[kd][n]["path"] = path
        return [x["id"]]
    return go, {"followed_seconds": round(path[-1][0] - path[0][0], 2), "lost_share": r["lost"], **({"warning": "It lost sight of it for a while. Look at the result with view_project."} if r["lost"] > 0.2 else {})}


def cameras(pr: dict, a: dict):
    """Several cameras that filmed the same moment: lined up by their sound and cut to whoever speaks."""
    from . import studio_smart
    ids = [ai_edit.media_id(x) for x in a["media"]]
    ang = studio.multicam(ids, UID, ADMIN)["angles"]
    m = studio.media()
    lo = max(x["off"] for x in ang)
    hi = min(x["off"] + m[x["media"]]["duration"] for x in ang)
    lo, hi = max(lo, ai_edit.num(a, "start", lo)), min(hi, ai_edit.num(a, "end", hi))
    if hi - lo < 1:
        raise Problem("These videos do not show the same moment, or their sound is too different to line them up.")
    wide = next((i for i, x in enumerate(ids) if a.get("wide") and x == ai_edit.media_id(a["wide"])), None)
    pairs = [{"media": x["media"], "off": x["off"]} for x in ang]
    snd = ai_edit.media_id(a["sound"]) if a.get("sound") else None
    if snd and snd not in ids:
        raise Problem("sound is one of the cameras.")
    if step := ai_edit.num(a, "every", 0):
        order = [i for i in range(len(pairs)) if i != wide] if wide is not None and len(pairs) > 2 else list(range(len(pairs)))
        cuts = [[i * max(0.3, step), order[i % len(order)]] for i in range(int((hi - lo) / max(0.3, step)) + 1)]
    else:
        try:
            cuts = studio_smart.switch(pairs, lo, hi, ai_edit.num(a, "shortest", 2), wide, 0, UID, ADMIN)["cuts"] or [[0, 0]]
        except Problem as e:
            raise Problem(f"{e} Or give “every”: a new camera every so many seconds.") from None
    cuts[0][0] = 0

    def go(q: dict) -> list[str]:
        made = []
        for j, (t, n) in enumerate(cuts):
            e = cuts[j + 1][0] if j + 1 < len(cuts) else hi - lo
            if e - t < 0.05:
                continue
            c = {"id": ai_edit.new_id(), "media": pairs[n]["media"], "in": lo + t - pairs[n]["off"], "out": lo + e - pairs[n]["off"], "speed": 1, "volume": 0, "fit": "cover", "mc": {"angles": pairs, "a": n}}
            q["clips"].append(c)
            made.append(c["id"])
        s = studio.clip_starts(q["clips"])[-len(made)]
        at = lo - pairs[0]["off"] if snd is None else lo - next(x["off"] for x in pairs if x["media"] == snd)
        return made + ai_edit.step(q, {"op": "add_audio", "media": snd or pairs[0]["media"], "start": s, "in": at, "out": at + hi - lo})
    weak = [m[x["media"]]["name"] for x in ang if x["sure"] < 0.2]
    return go, {"cameras": [{"file": m[x["media"]]["name"], "starts_after_first": x["off"], "sure": x["sure"]} for x in ang], "cuts": len(cuts), "seconds": round(hi - lo, 2),
                **({"warning": f"Not sure about: {', '.join(weak)}. Compare the lips in view_project."} if weak else {})}


def dub_languages() -> list[str]:
    from .studio_tools import DUB
    return list(DUB)


def dub(asst, pr: dict, a: dict):
    """The captions spoken in another language at the same moments. The calling AI translates: this only gives and takes the sentences."""
    from . import studio_tools
    lang = ai_edit.pick(a["language"], studio_tools.DUB, "language")
    caps = [{"text": x["text"], "start": x["start"], "end": x["start"] + x["dur"]} for x in pr["texts"] if x.get("cap") and not x.get("tr")]
    if not caps:
        raise Problem("Make captions first (add_captions): they say what is spoken and when.")
    say = studio_tools.dub_groups(caps)
    if not a.get("lines"):
        return None, {"sentences": [{"seconds": round(g["end"] - g["start"], 1), "text": g["text"]} for g in say],
                      "next": f"Translate every sentence into {lang}, about as long to say as its seconds, and call this tool again with lines: the translations in the same order ({len(say)})."}
    if not isinstance(a["lines"], list) or len(a["lines"]) != len(say) or not all(isinstance(x, str) and x.strip() for x in a["lines"]):
        raise Problem(f"lines must hold {len(say)} translated sentences, in the order they were given.")
    # one group each, so the voice says them as they were translated
    r = studio_tools.dub(asst, [{**g, "text": t.strip().rstrip(".") + "."} for g, t in zip(say, a["lines"])], lang, "", bool(a.get("man")), UID, ADMIN, True)
    it = r["media"]

    def go(q: dict) -> list[str]:
        for c in q["clips"]:
            c["volume"] = round(max(0, min(1, ai_edit.num(a, "original_volume", 0))), 2)
        return ai_edit.step(q, {"op": "add_audio", "media": it["id"], "start": 0, "out": it["duration"]})
    return go, {"voice": it["name"], "seconds": round(it["duration"], 2)}


# ── effect chains (the Effects page's nodes) ──────────────────────────────────
def nodes(search: str = "") -> dict:
    """The effects by group, or one described with all its settings."""
    q = search.lower().strip()
    if not q:
        by: dict = {}
        for k, v in HELP.items():
            by.setdefault(v["cat"], []).append(f"{k} ({v['name']})")
        return {"effects": by, "next": "Search for an id or a word to see what it does and its settings."}
    hit = [q] if q in HELP else [k for k, v in HELP.items() if q in f"{v['name']} {v['desc']} {v['words']}".lower()][:12]
    if not hit:
        return {"found": "nothing", "try": "glow, blur, key, light, particles, film, 3d, shader"}
    out = {}
    for k in hit:
        spec, label = studio_gfx.KINDS[k]["p"], HELP[k]["p"]
        out[k] = {"name": HELP[k]["name"], "what": HELP[k]["desc"], "values": {p: " ".join(str(x) for x in (label.get(p, p), "|".join(map(str, s["o"])) if s.get("o") else f"{s['lo']}..{s['hi']}" if "lo" in s else "",
                                                                                                     f"normal {json.dumps(s['d'])}" if s["t"] != "x" else "") if x != "") for p, s in spec.items() if p in label}}
    return {"effects": out}


def chain(pr: dict, o: dict, ids: list[str]) -> list[str]:
    """The step `effect`: a row of effect nodes on clips, overlays or adjustment layers."""
    want = o.get("nodes")
    if want in (None, []):
        if ids == ["film"]:
            pr["gtl"] = {"n": [], "l": []}
        for i in ids if ids != ["film"] else []:
            kind, k = ai_edit.find(pr, i)
            pr[kind][k].pop("gfx", None)
        return ids
    if not isinstance(want, list) or len(want) > 40:
        raise Problem("nodes is a list of effects: [{name, values, keyframes?, mix?, blend?, windows?}].")
    names = {**{k: k for k in studio_gfx.KINDS}, **{v["name"].lower(): k for k, v in HELP.items()}}
    m, ns, ls, last = studio.media(), [], [], "in"
    for j, w in enumerate(want):
        w = {"name": w} if isinstance(w, str) else w
        if not isinstance(w, dict):
            raise Problem("Every node is an object with a name.")
        k = names.get(str(w.get("name") or "").lower())
        if not k:
            near = difflib.get_close_matches(str(w.get("name")).lower(), names, 5, 0.4)
            raise Problem(f"There is no effect “{w.get('name')}”. Close: {', '.join(near) or 'see options kind=nodes'}.")
        spec, vals = studio_gfx.KINDS[k]["p"], w.get("values") or {}
        for p, v in vals.items():
            if p not in spec:
                raise Problem(f"“{k}” has no value “{p}”. It has: {', '.join(spec)}.")
            if spec[p]["t"] != "x" and studio_gfx._param(spec[p], v, m) is None:
                raise Problem(f"“{p}” of “{k}” can't be {json.dumps(v)[:60]}: options kind=nodes search={k} shows what fits.")
        x = {"id": f"a{j}", "k": k, "name": HELP[k]["name"], "x": 240 * (j + 1), "y": 0, "p": vals, "kf": w.get("keyframes") or {}, "win": w.get("windows") or [], "q": w.get("pick"), "mod": w.get("moves") or {}}
        for q in ("mix", "blend"):
            if w.get(q) is not None:
                x[q] = w[q]
        c = studio_gfx.node(x, m)
        if not c:
            raise Problem(f"The settings of “{k}” do not fit.")
        if lost := [p for p in x["kf"] if p not in (c.get("kf") or {})] or (["windows"] if x["win"] and len(c.get("win") or []) != len(x["win"]) else []):
            raise Problem(f"“{k}”: {lost[0]} does not fit. Keyframes are {{value: [[seconds, number], ...]}}; windows are [{{t: circle|rect|poly, x, y, w, h, soft, inv}}].")
        ns.append(c)
        if studio_gfx.KINDS[k]["ins"] == 0:  # it draws a picture of its own: over what is there
            ns.append(studio_gfx.node({"id": f"m{j}", "k": "merge", "x": 240 * (j + 1), "y": 140, "p": {}, **({"blend": w["blend"]} if w.get("blend") else {})}, m))
            ls += [{"a": last, "b": f"m{j}", "i": 0}, {"a": c["id"], "b": f"m{j}", "i": 1}]
            last = f"m{j}"
        else:
            ls.append({"a": last, "b": c["id"], "i": 0})
            last = c["id"]
    g = {"n": ns, "l": [*ls, {"a": last, "b": "out", "i": 0}]}
    if ids == ["film"]:
        pr["gtl"] = g
        return []
    for i in ids:
        kind, k = ai_edit.find(pr, i)
        if kind not in ("clips", "overlays", "adjust"):
            raise Problem("Effects go on clips, overlays and adjustment layers.")
        pr[kind][k]["gfx"] = copy.deepcopy(g)
    return ids


# ── everything else a person can set ──────────────────────────────────────────
def deep() -> str:
    fx = "; ".join(f"{k} {{{', '.join(f'{p} {lo:g}..{hi:g}' for p, (lo, hi, _) in v.items())}}}" for k, v in studio_mix.FX.items())
    return f"""More settings, as the project keeps them. Give them in a step: set {{id, more: {{...}}}}, or for the whole film project {{more: {{...}}}}. The answer names what was not used.

Clip:
- mk shape mask {{s: {'|'.join(studio.MASKS)}, x, y (0..1), w, h (share of the frame's width), r degrees, f softness 0..1, inv}}
- tf {{s, x, y, r, op, fh, fv, blend: {'|'.join(studio.BLENDS)}, crop {{l, r, t, b}}, mask: rect|ellipse, key: "#00ff00" (green screen), keyStrength 0.02..0.6}} (the whole object: give the values you keep, too)
- kf {{s|x|y|r|op: [[seconds in the clip, value, x1, y1, x2, y2], ...]}}: the last four are the easing to the next keyframe; one -1 instead holds the value
- lut {{id, amt}}   voice {{fx: {'|'.join(list(studio_ai_voices())[:60])}, loud, eq [low, mid, high in dB], ...}}
- fx, fy 0..1: which part of the picture stays when it is cropped to the frame

Sound of a clip, overlay or sound item: sfx, a channel strip:
- {{g dB, pan -1..1, eq [{{t: hp|ls|pk|hs|lp|no, f Hz, g dB, q}}], gate {{th, ra, at, ho, re}}, comp {{th, ra, at, re, kn, mk}}, lim {{ce, re}}, fx [{{id, k, p}}], au {{g|pan: [[seconds, value], ...]}}}}
- sound effects (k and p): {fx}

Text, overlay: path [[seconds after its start, x, y], ...] moves it along a line; look (overlays) as on clips; key "#00ff00" on an overlay takes a green screen away.
To mix one picture into another (a light leak, dust, a texture) with a blend mode: the step effect on the clip with nodes [{{name: media, values: {{m: media id}}, blend: screen}}].
Every item: col "#rrggbb" its color on the timeline, off true hides it, row its track (0 first).

Whole film (project more):
- mix {{s: {{V (clips), O (overlays), A1, A2 ... : channel strip}}, m: channel strip of everything, b: [{{id: B1, name}}]}}
- master {{lufs: -40..-5}}   cover: seconds of the cover picture   tracks {{T|O|V|A: {{lock, mute, hide}}}}
- gtl: effects over the whole film: use the step effect with ids "film"."""


def studio_ai_voices() -> dict:
    from . import studio_ai
    return studio_ai.VOICE_FX


CLOSED = {"id", "owner", "clips", "texts", "audio", "overlays", "adjust", "marks", "export", "prod", "set", "ai_at", "w", "h"}


def more(x: dict, v, film: bool = False) -> None:
    if not isinstance(v, dict) or not v:
        raise Problem("more is an object of settings: options kind=settings lists them.")
    if bad := (set(v) & (CLOSED if film else {"id", "media", "start"})):
        raise Problem(f"“{sorted(bad)[0]}” can't be set with more.")
    x.update(copy.deepcopy(v))


def unused(pr: dict, steps: list) -> list[str]:
    """Settings given with `more` that the project did not take, or took as another value."""
    out = []

    def look(want, got, at: str) -> None:
        if isinstance(want, dict):
            for k, w in want.items():
                look(w, got.get(k) if isinstance(got, dict) else None, f"{at}.{k}")
        elif isinstance(want, list):
            if not isinstance(got, list) or len(got) != len(want):
                out.append(at)
            else:
                for i, (w, g) in enumerate(zip(want, got)):
                    look(w, g, f"{at}[{i}]")
        elif want not in (None, False, 0, "") and not (got == want or (isinstance(want, (int, float)) and isinstance(got, (int, float)) and abs(want - got) < 0.002)):
            out.append(at)
    for s in steps:
        if isinstance(s, dict) and isinstance(s.get("more"), dict):
            if s.get("op") == "project":
                look(s["more"], pr, "project")
            else:
                for i in ai_edit._ids(s) if s.get("ids") not in ("clips", "captions") else []:
                    try:
                        kind, k = ai_edit.find(pr, i)
                    except Problem:
                        continue
                    look(s["more"], pr[kind][k], i)
    return out[:20]
