"""Node graphs of the Video Studio: checks what a project file holds, and writes them into the export page.

The pictures themselves are made by fulato_studio/gfx.js, which is the editor's own engine (app/src/gfx) built for the export
page, so the preview and the export run the same shaders. fulato_studio/gfx.json is the list of tools both sides know.
"""
from __future__ import annotations

import html
import json
import math
import re
from pathlib import Path

_HERE = Path(__file__).parent
_ALL = json.loads((_HERE / "gfx.json").read_text(encoding="utf-8"))
KINDS: dict = _ALL["kinds"]
BLENDS = set(_ALL["blends"])
_HEX = re.compile(r"#[0-9a-fA-F]{6}")
_ID = re.compile(r"[A-Za-z0-9_-]{1,24}")
_KEY = re.compile(r"[A-Za-z][A-Za-z0-9]{0,7}(\.[a-z0-9]{1,5})?")
MAX_NODES, MAX_BYTES = 150, 900_000


def _n(v, lo=-1e6, hi=1e6, d=0.0) -> float:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return d
    return round(max(lo, min(hi, f)), 5) if math.isfinite(f) else d


def _plain(v, depth: int = 0, left: list | None = None):
    """A free-form setting (points, brush strokes, 3D objects): only numbers, short text, lists and dicts, within a size."""
    left = left if left is not None else [60_000]
    left[0] -= 1
    if left[0] < 0 or depth > 7:
        return None
    if v is None or isinstance(v, bool):
        return v
    if isinstance(v, (int, float)):
        return _n(v)
    if isinstance(v, str):
        return v[:2000]
    if isinstance(v, list):
        return [_plain(x, depth + 1, left) for x in v[:20_000]]
    if isinstance(v, dict):
        return {str(k)[:24]: _plain(x, depth + 1, left) for k, x in list(v.items())[:60]}
    return None


_FONT = re.compile(r"[\w .&+'-]{1,60}")  # the name of a font family that is not built in


def _param(q: dict, v, m: dict):
    """One setting of a tool, or None when the value is not usable (the tool then uses its own default)."""
    t = q["t"]
    lo, hi = q.get("lo", -1e6), q.get("hi", 1e6)
    if t in ("n", "a"):
        return _n(v, lo, hi, q["d"]) if isinstance(v, (int, float)) and not isinstance(v, bool) else None
    if t == "b":
        return bool(v)
    if t == "c":
        return v if isinstance(v, str) and _HEX.fullmatch(v) else None
    if t == "s":
        return v if v in q.get("o", []) or (q.get("free") and _FONT.fullmatch(str(v or ""))) else None
    if t in ("p", "v"):
        n = len(q["d"])
        return [_n(x, lo, hi, d) for x, d in zip(v, q["d"])] if isinstance(v, list) and len(v) == n else None
    if t == "t":
        return str(v)[:1000]
    if t == "m":
        return str(v) if str(v) in m else None
    return _plain(v)


def _kf(v) -> dict:
    out = {}
    for k, pts in list(v.items())[:200] if isinstance(v, dict) else []:
        if not _KEY.fullmatch(str(k)) or not isinstance(pts, list):
            continue
        ok = {}
        for q in pts[:2000]:
            if isinstance(q, list) and len(q) in (2, 3, 6):
                ez = [-1] if len(q) == 3 and q[2] == -1 else [_n(q[2], 0, 1), _n(q[3], -2, 3), _n(q[4], 0, 1, 1), _n(q[5], -2, 3, 1)] if len(q) == 6 else []
                ok[_n(q[0], 0, 36000)] = [_n(q[1]), *ez]
        if ok:
            out[k] = [[t, *ok[t]] for t in sorted(ok)]
    return out


def _mods(v) -> dict:
    out = {}
    for k, x in list(v.items())[:200] if isinstance(v, dict) else []:
        if _KEY.fullmatch(str(k)) and isinstance(x, dict) and x.get("m") in ("shake", "perturb", "wave", "bounce", "audio", "expr"):
            out[k] = {"m": x["m"], **{q: _n(x[q]) for q in ("a", "f", "ph") if q in x}, **({"x": str(x.get("x"))[:400]} if x.get("x") else {})}
    return out


def _wins(v) -> list:
    out = []
    for w in v[:16] if isinstance(v, list) else []:
        if not isinstance(w, dict) or w.get("t") not in ("circle", "rect", "poly", "curve", "grad"):
            continue
        o = {"t": w["t"], "x": _n(w.get("x"), -4, 5, 0.5), "y": _n(w.get("y"), -4, 5, 0.5), "w": _n(w.get("w"), 0, 8, 0.5), "h": _n(w.get("h"), 0, 8, 0.5),
             "r": _n(w.get("r"), -3600, 3600), "soft": _n(w.get("soft"), 0, 2, 0.1)}
        if w.get("op") in ("add", "sub", "and"):
            o["op"] = w["op"]
        for k in ("in", "o"):
            if k in w:
                o[k] = _n(w[k], 0, 2)
        for k in ("inv", "off"):
            if w.get(k):
                o[k] = True
        if isinstance(w.get("pts"), list):
            o["pts"] = [[_n(q[0], -4, 5), _n(q[1], -4, 5)] for q in w["pts"][:128] if isinstance(q, list) and len(q) == 2]
        if isinstance(w.get("path"), list):
            o["path"] = [[_n(x) for x in q] for q in w["path"][:7200] if isinstance(q, list) and len(q) == 5]
        out.append(o)
    return out


def _qual(v) -> dict | None:
    if not isinstance(v, dict) or v.get("m") not in ("hsl", "rgb", "lum", "3d"):
        return None
    o: dict = {"m": v["m"]}
    for k in ("h", "s", "l", "r", "g", "b"):
        if isinstance(v.get(k), list) and len(v[k]) == 3:
            o[k] = [_n(x, -2, 2) for x in v[k]]
    if isinstance(v.get("pts"), list):
        o["pts"] = [[_n(x, 0, 2) for x in q] for q in v["pts"][:32] if isinstance(q, list) and len(q) == 3]
    for k in ("tol", "soft", "blur", "lo", "hi", "grow"):
        if k in v:
            o[k] = _n(v[k], -200, 200)
    for k in ("inv", "off"):
        if v.get(k):
            o[k] = True
    return o


def node(v, m: dict, depth: int = 0) -> dict | None:
    if not isinstance(v, dict) or v.get("k") not in KINDS or not _ID.fullmatch(str(v.get("id", ""))) or v["id"] in ("in", "out"):
        return None
    spec = KINDS[v["k"]]["p"]
    p = {}
    for k, x in (v.get("p") or {}).items() if isinstance(v.get("p"), dict) else []:
        q = spec.get(k)
        c = _param(q, x, m) if q else _plain(x) if v["k"] == "corr" and k in ("cv", "wp") else None
        if c is not None:
            p[k] = c
    o = {"id": str(v["id"]), "k": v["k"], "x": _n(v.get("x"), -20000, 20000), "y": _n(v.get("y"), -20000, 20000), "p": p}
    if v.get("name"):
        o["name"] = str(v["name"])[:40]
    if isinstance(v.get("col"), str) and _HEX.fullmatch(v["col"]):
        o["col"] = v["col"]
    for k in ("off", "kinv", "bm"):
        if v.get(k):
            o[k] = True
    for k, x in (("kf", _kf(v.get("kf"))), ("mod", _mods(v.get("mod"))), ("win", _wins(v.get("win"))), ("q", _qual(v.get("q")))):
        if x:
            o[k] = x
    for k, lo, hi in (("mix", 0, 1), ("kg", 0, 10), ("ko", -1, 1)):
        if k in v and v[k] is not None:
            o[k] = _n(v[k], lo, hi, 1)
    if v.get("blend") in BLENDS and v["blend"] != "normal":
        o["blend"] = v["blend"]
    if v.get("sh") and _ID.fullmatch(str(v["sh"])):
        o["sh"] = str(v["sh"])
    if v["k"] == "comp" and depth < 4:
        s = graph(v.get("sub"), m, depth + 1)
        if s:
            o["sub"] = s
    return o


def graph(v, m: dict, depth: int = 0) -> dict | None:
    """A checked node graph, or None when there is none."""
    if not isinstance(v, dict) or not isinstance(v.get("n"), list) or not isinstance(v.get("l"), list):
        return None
    ns, ids = [], {"in", "out"}
    for x in v["n"][:MAX_NODES]:
        c = node(x, m, depth)
        if c and c["id"] not in ids:
            ids.add(c["id"])
            ns.append(c)
    ls, used = [], set()
    for e in v["l"][: MAX_NODES * 10]:
        if not isinstance(e, dict) or e.get("a") not in ids or e.get("b") not in ids or e["a"] == "out" or e["b"] == "in" or e["a"] == e["b"]:
            continue
        i = int(_n(e.get("i"), 0, 9))
        if (e["b"], i) not in used:
            used.add((e["b"], i))
            ls.append({"a": e["a"], "b": e["b"], "i": i})
    o = {"n": ns, "l": ls, **({"off": True} if v.get("off") else {})}
    return o if depth or len(json.dumps(o)) <= MAX_BYTES else None


def of(v: dict, m: dict) -> dict:
    """The graph fields of a clip, an overlay or an adjustment layer."""
    g = graph(v.get("gfx"), m)
    return {"gfx": g} if g and (g["n"] or g.get("off")) else {}


def clip(c: dict, m: dict, look) -> dict:
    """Graph, group and versions of a clip on the main track. `look` checks a colour look."""
    o = of(c, m)
    if c.get("grp") and _ID.fullmatch(str(c["grp"])):
        o["grp"] = str(c["grp"])
    vs = []
    for x in (c.get("vers") or [])[:20] if isinstance(c.get("vers"), list) else []:
        if isinstance(x, dict):
            vs.append({"id": str(x.get("id") or "")[:12], "name": str(x.get("name") or "Version")[:30], "look": look(x.get("look")), **of(x, m)})
    if vs:
        o["vers"] = vs
        o["ver"] = str(c.get("ver") or "")[:12]
    return o


def project(body: dict, old: dict, m: dict) -> dict:
    """What all clips share: shared nodes, groups and the timeline's own graph."""
    out: dict = {}
    share = {}
    src = body.get("gshare", old.get("gshare"))
    for k, x in list(src.items())[:200] if isinstance(src, dict) else []:
        c = node({**x, "id": "s"}, m) if isinstance(x, dict) and _ID.fullmatch(str(k)) else None
        if c:
            share[k] = {q: w for q, w in c.items() if q not in ("id", "x", "y", "sh")}
    out["gshare"] = share
    groups = []
    for x in (body.get("groups", old.get("groups")) or [])[:100]:
        if isinstance(x, dict) and _ID.fullmatch(str(x.get("id", ""))):
            groups.append({"id": str(x["id"]), "name": str(x.get("name") or "Group")[:30],
                           **({"col": x["col"]} if isinstance(x.get("col"), str) and _HEX.fullmatch(x["col"]) else {}),
                           **{k: g for k in ("pre", "post") if (g := graph(x.get(k), m))}})
    out["groups"] = groups
    out["gtl"] = graph(body.get("gtl", old.get("gtl")), m)
    return out


# ── what a graph uses ──
def _nodes(g: dict | None, share: dict | None = None) -> list[dict]:
    out = []
    for n in (g or {}).get("n", []):
        s = (share or {}).get(n.get("sh")) if n.get("sh") else None
        out.append({**n, **s, "id": n["id"]} if s else n)
        out += _nodes(n.get("sub"), share)
    return out


def _graphs(pr: dict) -> list[dict]:
    gs = [x.get("gfx") for k in ("clips", "overlays", "adjust") for x in pr.get(k) or []]
    gs += [v.get("gfx") for c in pr.get("clips") or [] for v in c.get("vers") or []]
    return [g for g in [*gs, *[g.get(k) for g in pr.get("groups") or [] for k in ("pre", "post")], pr.get("gtl")] if g]


def media_of(pr: dict) -> set:
    """Files used inside graphs."""
    ns = [n for g in _graphs(pr) for n in _nodes(g)] + list((pr.get("gshare") or {}).values())
    return ({n["p"]["m"] for n in ns if n.get("k") == "media" and (n.get("p") or {}).get("m")}
            | {str(n["p"]["d"]["media"]) for n in ns if n.get("k") == "show" and (n.get("p") or {}).get("m") == "spec" and isinstance(n["p"].get("d"), dict) and n["p"]["d"].get("media")})


def alive(g: dict | None) -> bool:
    return bool(g) and not g.get("off") and any(not n.get("off") for n in g["n"]) and not any(e["a"] == "in" and e["b"] == "out" for e in g["l"])


def steps(pr: dict, c: dict, t0: float, d: float, total: float, raw: bool = False) -> list[dict]:
    """Every graph that works on a clip, in order (the same list as app/src/gfx/steps.ts)."""
    out = []

    def add(g, a, n, gone=0):
        if alive(g):
            out.append({"g": g, "t0": round(a, 4), "dur": round(n, 4), **({"gone": gone} if gone else {})})
    from . import studio_set
    own = studio_set.look(pr)
    gr = next((x for x in pr.get("groups") or [] if x["id"] == c.get("grp")), {}) if c.get("grp") else {}
    if raw:
        add(own.get("raw"), t0, d)
    lt = c.get("lt", 0)  # a group has one set of keyframes for all its clips: a cut piece reads them where it was
    add(gr.get("pre"), t0 - lt, d + lt)
    add(c.get("gfx"), t0, d, lt)
    add(gr.get("post"), t0 - lt, d + lt)
    for a in pr.get("adjust") or []:
        if a.get("gfx") and a["start"] < t0 + d and a["start"] + a["dur"] > t0:
            add(a["gfx"], a["start"], a["dur"], a.get("lt", 0))
    add(pr.get("gtl"), 0, total)
    add(own.get("end"), 0, total)
    return out


def needs_audio(st: list[dict], share: dict) -> bool:
    return any(x["m"] == "audio" or "audio" in x.get("x", "") for s in st for n in _nodes(s["g"], share) for x in (n.get("mod") or {}).values())


def envelope(sources: list[tuple], total: float, pcm) -> list[float]:
    """How loud the film is, 60 times a second, 0..1. sources: (file, start, in, out, speed, volume)."""
    import numpy as np
    out = np.zeros(int(math.ceil(total * 60)) + 1)
    for path, start, a, b, speed, vol in sources:
        x = pcm(path, 7680, b)[int(a * 7680):]
        n = len(x) // 128
        if not n:
            continue
        pk = np.abs(x[: n * 128].reshape(n, 128)).max(axis=1) * vol
        at = int(round(start * 60))
        m = int(round(n / speed))
        idx = np.minimum(n - 1, (np.arange(m) * speed).astype(int))
        m = min(m, len(out) - at)
        if m > 0 and at >= 0:
            out[at:at + m] += pk[idx[:m]]
    return [round(float(v), 3) for v in np.minimum(1, out)]


class Page:
    """Collects what the export page needs while studio.composition writes it."""

    def __init__(self, pr: dict, w: int, h: int, total: float, asset, m: dict, env):
        self.pr, self.w, self.h, self.total, self.asset, self.m, self.env = pr, w, h, total, asset, m, env
        self.items: list[dict] = []
        self.luts: dict[str, str] = {}
        self.sound = None

    def item(self, el: str, st: list[dict], t0: float, d: float, w: int, h: int, fit: str, fx: float, fy: float, look: dict | None) -> str:
        """Adds a picture that the engine draws; returns the page's extra elements for it (its canvas and its extra videos)."""
        share = self.pr.get("gshare") or {}
        out, files = "", {}
        for s in st:
            for n in _nodes(s["g"], share):
                p = n.get("p") or {}
                if n["k"] == "lut" and p.get("id") and p["id"] not in self.luts:
                    self._lut(str(p["id"]))
                if n["k"] != "media" or p.get("m") not in self.m or n["id"] in files:
                    continue
                it, gid = self.m[p["m"]], f"gm_{el}_{n['id']}"
                files[n["id"]] = gid
                sp = max(0.1, min(4.0, p.get("spd", 1)))
                at = max(0.0, p.get("at", 0) + (t0 - s["t0"]) * sp)
                timing = f'data-start="{round(t0, 4)}" data-duration="{round(d, 4)}" data-track-index="0"'
                src = self.asset(p["m"])
                if it["kind"] == "image":
                    out += f'<img id="{gid}" class="clip media gs" src="{src}" {timing} alt="">'
                else:
                    at = min(at, max(0.0, it["duration"] - 0.05))
                    out += f'<video id="{gid}" class="clip media gs" src="{src}" {timing} data-media-start="{round(at, 3)}" data-playback-rate="{sp}" muted playsinline></video>'
        it = {"el": el, "cv": f"g_{el}", "a": round(t0, 4), "b": round(t0 + d, 4), "w": w, "h": h, "fit": "stretch" if fit == "fill" else fit, "fx": fx, "fy": fy, "steps": st, "media": files,
              **({"look": look} if look else {})}
        if needs_audio(st, share):
            if self.sound is None:
                self.sound = self.env()
            it["aud"] = True
        self.items.append(it)
        return out + f'<canvas id="g_{el}" class="media" width="{w}" height="{h}"></canvas>'

    def _lut(self, lid: str) -> None:
        from . import studio_ai
        f = studio_ai.LUTS / f"{lid}.cube"
        if _ID.fullmatch(lid) and lid in studio_ai._lut_index() and f.is_file():
            self.luts[lid] = f.read_text(encoding="utf-8", errors="ignore")

    def css(self) -> str:
        """The files themselves stay on the page (the renderer fills them), but only the canvas is seen."""
        if not self.items:
            return ""
        ids = [i["el"] for i in self.items] + [g for i in self.items for g in i["media"].values()]
        return ",".join(f"#{x},#__render_frame_{x}__" for x in ids) + "{opacity:0!important}"

    def script(self, folder: Path) -> str:
        if not self.items:
            return ""
        import shutil
        three = any(n["k"] == "scene" for i in self.items for s in i["steps"] for n in _nodes(s["g"], self.pr.get("gshare") or {}))
        names = [*(["gfx3d.js"] if three and (_HERE / "gfx3d.js").exists() else []), "gfx.js"]
        for f in names:
            shutil.copy2(_HERE / f, folder / "assets" / f)
        if three:
            from . import studio_shelf
            for n in [n for i in self.items for s in i["steps"] for n in _nodes(s["g"], self.pr.get("gshare") or {}) if n["k"] == "scene"]:
                for o in (n.get("p") or {}).get("ob") or []:
                    f = studio_shelf.path("model", str((o or {}).get("file") or "")) if isinstance(o, dict) else None
                    if f:
                        shutil.copy2(f, folder / "assets" / f"model_{o['file']}{f.suffix}")
        spec = {}
        for m in {str(((n.get("p") or {}).get("d") or {}).get("media") or "") for i in self.items for s in i["steps"] for n in _nodes(s["g"], self.pr.get("gshare") or {}) if n["k"] == "show" and (n.get("p") or {}).get("m") == "spec"}:
            if m in self.m:
                from . import studio_kit
                try:
                    spec[m] = studio_kit.spectrum(m)
                except Exception:  # a file without sound: the bars rest
                    pass
        from . import studio_kit
        fams = sorted(studio_kit.fonts_of(self.pr))
        data = {**({"spec": spec} if spec else {}), **({"fonts": fams} if fams else {}), "fps": self.pr.get("fps", 30), "share": self.pr.get("gshare") or {}, "luts": self.luts, "items": self.items, "aud": self.sound}
        js = json.dumps(data, ensure_ascii=True).replace("<", "\\u003c")
        return f"<script>window.__gfxData={js}</script>" + "".join(f'<script src="assets/{html.escape(f)}"></script>' for f in names)
