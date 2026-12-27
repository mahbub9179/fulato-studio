"""The film as a web page: every clip, text, effect and move of a project, ready for the render engine. A part of studio.py."""
from __future__ import annotations

import html
import json
import math
import os
import re
import shutil
import subprocess
from pathlib import Path

from . import studio, studio_gfx, studio_mix


# ── the film as a web page ──────────────────────────────────────────────────────
def _link(src: Path, dst: Path) -> None:
    if dst.exists():
        return
    try:
        os.link(src, dst)  # same drive: no copy, no extra space
    except OSError:
        shutil.copy2(src, dst)


def _voice_opts(v) -> dict:
    from . import studio_ai
    return studio_ai.voice_opts(v)


def _efx_opts(v) -> list:
    out = []
    for e in (v if isinstance(v, list) else [])[:6]:
        if isinstance(e, dict) and e.get("id") in studio.EFX and e["id"] not in {x["id"] for x in out}:
            out.append({"id": e["id"], "amt": round(studio._num(e.get("amt"), 0.05, 1, 0.7), 3)})
    return out


def _px(t: str, sc: float = 1) -> str:
    """{N} in an effect's CSS -> pixels at this size."""
    return re.sub(r"\{(-?[\d.]+)\}", lambda m: f"{round(float(m.group(1)) * sc, 2)}px", t)


def _efx_filter(e: dict, a: float) -> str:
    units = {"blur": "px", "hue-rotate": "deg"}
    f = [f"{fn}({round(base + per * a, 3)}{units.get(fn, '')})" for fn, base, per in e.get("f", [])]
    if e.get("fs"):  # body effects: drop-shadows in px, bigger with the amount
        f.append(_px(e["fs"], 0.4 + 0.6 * a))
    if e.get("svg"):
        f.append(f"url(#{e['svg']})")
    return " ".join(f)


def _loop(sel: str, a: dict, b: dict, lp: dict, start: float, dur: float, yoyo: bool, gone: float = 0) -> str:
    """A move that repeats until its clip ends, cut off exactly there (loopK in app/src/edit/motion.tsx draws the same). gone: how long it had run before a cut."""
    if dur <= 0:
        return ""
    y = ",yoyo:true" if yoyo else ""
    n = math.ceil((dur + gone) / lp["d"])
    return (f'tl.fromTo(motion.fromTo("{sel}",{json.dumps(a)},{{...{json.dumps(b)},duration:{lp["d"]},ease:"{lp["ease"]}",repeat:{n}{y},paused:true,immediateRender:false}}),'
            f'{{totalTime:{round(gone, 4)}}},{{totalTime:{round(dur + gone, 4)},duration:{round(dur, 4)},ease:"none",immediateRender:false}},{start});')


def _efx_html(i: int, c: dict, t0: float, d: float, tl: list) -> tuple[str, str]:
    """Wrappers (opening, closing) around a clip's picture for its effects, plus their moves."""
    op, cl = "", ""
    for n, x in enumerate(c.get("efx") or []):
        e, a = studio.EFX[x["id"]], x["amt"]
        f = _efx_filter(e, a)
        hide = "visibility:hidden;" if n == 0 else ""  # the effect only shows while its clip plays
        op += f'<div class="fk" id="k{i}_{n}"' + (f' style="{hide}filter:{f}"' if f else (f' style="{hide}"' if hide else "")) + ">"
        if n == 0:
            tl.append(f'tl.set("#k{i}_0",{{visibility:"visible"}},{t0});')
            tl.append(f'tl.set("#k{i}_0",{{visibility:"hidden"}},{round(t0 + d, 4)});')
        cl = "</div>" + cl
        lp = e.get("loop")
        one = ("s", "sx", "sy")
        if lp and lp.get("at") in ("in", "out"):  # once at the start or the end of the clip
            to = {k: (v - (1 if k in one else 0)) * a + (1 if k in one else 0) for k, v in lp["to"].items()}
            a0, a1 = (_gs(to), _rest(to)) if lp["at"] == "in" else (_rest(to), _gs(to))
            tl.append(_once(f"#k{i}_{n}", a0, a1, lp, t0, d, c.get("li", 0), c.get("le", 0)))
        elif lp:
            to = {k: (v - (1 if k in one else 0)) * a + (1 if k in one else 0) for k, v in lp["to"].items()}
            tl.append(_loop(f"#k{i}_{n}", _rest(to), _gs(to), lp, t0, d, lp.get("yoyo", True), c.get("lt", 0)))
    lay = ""
    for n, x in enumerate(c.get("efx") or []):
        e, a = studio.EFX[x["id"]], x["amt"]
        for j, o in enumerate(e.get("ov", [])):
            sid = f"q{i}_{n}_{j}"
            st = f"background:{_px(o['bg'])};opacity:{round(o.get('o', 1) * a, 3)};"
            if o.get("size"):
                st += f"background-size:{_px(o['size'])};"
            if o.get("blend"):
                st += f"mix-blend-mode:{o['blend']};"
            if o.get("bf"):
                st += f"backdrop-filter:{_px(o['bf'])};-webkit-backdrop-filter:{_px(o['bf'])};"
            if o.get("mask"):
                st += f"mask-image:{_px(o['mask'])};-webkit-mask-image:{_px(o['mask'])};"
            lay += f'<div class="fq" id="{sid}" style="{st}"></div>'
            lp = o.get("loop")
            once = bool(lp) and lp.get("at") in ("in", "out")
            if lp:
                a0, a1 = {}, {}
                if "o" in lp:
                    a0["opacity"], a1["opacity"] = (round(v * o.get("o", 1) * a, 3) for v in lp["o"])
                if "bgp" in lp:
                    a0["backgroundPosition"], a1["backgroundPosition"] = (_px(v) for v in lp["bgp"])
                if not a0:
                    continue
                if once:
                    tl.append(_once(f"#{sid}", a0, a1, lp, t0, d, c.get("li", 0), c.get("le", 0)))
                else:
                    tl.append(_loop(f"#{sid}", a0, a1, lp, t0, d, lp.get("yoyo", True), c.get("lt", 0)))
    return op, lay + cl


def _lut_opts(v) -> dict:
    from . import studio_ai
    return studio_ai.lut_opts(v)


def _sound(it: dict) -> Path | None:
    """The processed copy a clip or audio track plays (noise removal, voice effect, LUT), or None for the file itself."""
    src = studio.media().get(it["media"]) or {}
    has = src.get("kind") == "audio" or bool(src.get("has_audio"))
    den, vo, lut = bool(it.get("denoise")) and has, (it.get("voice") or {}) if has else {}, it.get("lut") or {}
    if src.get("kind") == "audio":
        lut = {}
    if not den and not vo and not lut:
        return None
    from . import studio_ai
    return studio_ai.voice(it["media"], den, vo, lut)


# ── auto ducking: music marked "duck" gets quieter wherever another sound (speech) plays ──
_levels: dict = {}


def _level(path: Path) -> "object":
    """Loudness of a sound file in dBFS, 20 values a second (8 kHz mono), kept per file."""
    import numpy as np
    key = (str(path), path.stat().st_mtime)
    if key not in _levels:
        r = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-vn", "-ac", "1", "-ar", "8000", "-f", "f32le", "-"],
                           capture_output=True, creationflags=studio.NO_WINDOW, timeout=1800)
        a = np.frombuffer(r.stdout, np.float32)
        n = len(a) // 400
        rms = np.sqrt((a[:n * 400].reshape(n, 400).astype(np.float64) ** 2).mean(1)) if n else np.zeros(0)
        _levels[key] = 20 * np.log10(rms + 1e-7)
        if len(_levels) > 64:
            _levels.pop(next(iter(_levels)))
    return _levels[key]


def speech_regions(pr: dict) -> list[list[float]]:
    """Where on the timeline something other than ducked music makes sound: [[start, end], ...]."""
    import numpy as np
    trk = _tracks(pr.get("tracks"))
    m = studio.media()
    src = []  # (sound file, media in, media out, timeline start, speed, volume)
    clips = [c for c in pr.get("clips") or [] if c.get("media") in m]
    if not trk["V"]["mute"]:
        for c, t0 in zip(clips, studio.clip_starts(clips)):
            if c.get("volume", 1) > 0 and not c.get("off") and m[c["media"]].get("has_audio"):
                src.append((_sound(c) or Path(m[c["media"]]["path"]), c["in"], c["out"], t0, c.get("speed", 1), c["volume"]))
    for a in pr.get("audio") or []:
        if a.get("media") in m and not a.get("duck") and not a.get("off") and a.get("volume", 1) > 0 and not _off(trk, "A", a, "mute"):
            src.append((_sound(a) or Path(m[a["media"]]["path"]), a["in"], a["out"], a["start"], 1, a["volume"]))
    on = []
    for path, i, o, t0, sp, vol in src:
        try:
            lv = _level(Path(path))
        except Exception:
            continue
        if not len(lv):
            continue
        seg = lv[int(i * 20): int(o * 20) + 1] + 20 * math.log10(max(vol, 1e-3))
        if not len(seg):
            continue
        gate = max(-42.0, float(seg.max()) - 32)
        act = np.flatnonzero(seg > gate)
        if not len(act):
            continue
        # runs of loud windows -> timeline seconds
        cuts = np.flatnonzero(np.diff(act) > 1)
        for a0, a1 in zip(np.r_[act[0], act[cuts + 1]], np.r_[act[cuts], act[-1]]):
            on.append([t0 + (a0 / 20) / sp, t0 + ((a1 + 1) / 20) / sp + 0.25])  # +0.25 s: hold over short pauses
    on.sort()
    out: list[list[float]] = []
    for a, b in on:
        if out and a - out[-1][1] < 0.8:
            out[-1][1] = max(out[-1][1], b)
        else:
            out.append([a, b])
    return [[round(float(a), 2), round(float(b), 2)] for a, b in out if b - a >= 0.2][:2000]


DUCK_IN, DUCK_OUT = 0.25, 0.6  # seconds to go down before speech and to come back up after it


def _ducked(a: dict, regions: list) -> Path | None:
    """A copy of a music track with its volume lowered under `regions` (timeline seconds), made once and kept."""
    import hashlib
    import numpy as np
    base = _sound(a) or Path(studio.media()[a["media"]]["path"])
    lo = 10 ** (-a["duck"] / 20)
    # the regions in the music file's own time
    mine = [[a["in"] + r0 - a["start"], a["in"] + r1 - a["start"]] for r0, r1 in regions
            if r1 > a["start"] and r0 < a["start"] + a["out"] - a["in"]]
    if not mine:
        return None
    tag = hashlib.sha1(json.dumps([str(base), base.stat().st_mtime, a["duck"], mine]).encode()).hexdigest()[:12]
    out = studio.DATA / "clean" / f"{a['media']}.duck-{tag}.m4a"
    if out.exists():
        return out
    out.parent.mkdir(parents=True, exist_ok=True)
    end = max(r[1] for r in mine) + DUCK_OUT + 1
    grid = np.arange(0, end, 0.01)
    d = np.zeros_like(grid)
    for r0, r1 in mine:
        d = np.maximum(d, np.clip(np.minimum((grid - (r0 - DUCK_IN)) / DUCK_IN, ((r1 + DUCK_OUT) - grid) / DUCK_OUT), 0, 1))
    gain = 1 - (1 - lo) * d
    sr = 48000
    dec = subprocess.Popen(["ffmpeg", "-v", "error", "-i", str(base), "-vn", "-ac", "2", "-ar", str(sr), "-f", "f32le", "-"],
                           stdout=subprocess.PIPE, creationflags=studio.NO_WINDOW)
    tmp = out.with_name(out.stem + ".part.m4a")
    enc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(sr), "-ac", "2", "-i", "-", "-c:a", "aac", "-b:a", "192k", str(tmp)],
                           stdin=subprocess.PIPE, creationflags=studio.NO_WINDOW)
    pos = 0
    try:
        while True:
            buf = dec.stdout.read(sr * 2 * 4)  # one second
            if not buf:
                break
            x = np.frombuffer(buf[: len(buf) // 8 * 8], np.float32).reshape(-1, 2)
            t = (pos + np.arange(len(x))) / sr
            enc.stdin.write((x * np.interp(t, grid, gain, right=1.0)[:, None]).astype(np.float32).tobytes())
            pos += len(x)
    finally:
        enc.stdin.close()
        enc.wait(600)
        dec.wait(60)
    if enc.returncode or not tmp.exists():
        tmp.unlink(missing_ok=True)
        raise studio.Problem("Could not lower the music under speech.")
    tmp.replace(out)
    return out


# text bent along an arc: each letter moved and turned. The editor has the same maths (arcLayout in app/src/edit/motion.tsx).
_ARC_JS = """document.querySelectorAll('[data-arc]').forEach(function (el) {
  var b = +el.dataset.arc, cs = getComputedStyle(el), c = document.createElement('canvas').getContext('2d');
  c.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
  var sp = Array.prototype.slice.call(el.querySelectorAll('.ch')), w = sp.map(function (s) { return c.measureText(s.textContent).width; });
  var L = w.reduce(function (a, v) { return a + v; }, 0), T = Math.abs(b) * Math.PI * 1.5, R = L / T, g = b > 0 ? 1 : -1, x = 0;
  if (!(L > 0) || !T) return;
  sp.forEach(function (s, i) {
    var at = x + w[i] / 2 - L / 2, th = at / R; x += w[i];
    s.style.transform = 'translate(' + (R * Math.sin(th) - at).toFixed(2) + 'px,' + (g * R * (1 - Math.cos(th))).toFixed(2) + 'px) rotate(' + (g * th * 180 / Math.PI).toFixed(2) + 'deg)';
  });
});"""


def _gs(st: dict) -> dict:
    """A motion.json state as motion properties."""
    m = {"o": "opacity", "x": "x", "y": "y", "s": "scale", "sx": "scaleX", "sy": "scaleY", "r": "rotation", "rx": "rotationX", "ry": "rotationY", "sk": "skewX"}
    g = {m[k]: v for k, v in st.items() if k in m}
    fl = ([f"blur({st['b']}px)"] if "b" in st else []) + ([f"brightness({st['br']})"] if "br" in st else [])
    if fl:
        g["filter"] = " ".join(fl)
    if "clip" in st:
        t, r, b, l = st["clip"]
        g["clipPath"] = f"inset({t}% {r}% {b}% {l}%)"
    if "rx" in st or "ry" in st:
        g["transformPerspective"] = 600
    return g


def _rest(st: dict) -> dict:
    """The resting values of the properties a state moves."""
    base = {"o": 1, "x": 0, "y": 0, "s": 1, "sx": 1, "sy": 1, "r": 0, "rx": 0, "ry": 0, "sk": 0, "b": 0, "br": 1, "clip": [0, 0, 0, 0]}
    return _gs({k: base[k] for k in st})


def _anim_in(sel: str, k: str, at: float, words: int = 0) -> list[str]:
    a = studio.MOTION["in"].get(k)
    if not a:
        return []
    return [f'tl.fromTo({sel},{json.dumps(_gs(a["from"]))},{{...{json.dumps(_rest(a["from"]))},duration:{a["d"]},ease:"{a["ease"]}"}},{at});']


def _anim_out(sel: str, k: str, end: float) -> list[str]:
    a = studio.MOTION["out"].get(k)
    if not a:
        return []
    return [f'tl.fromTo({sel},{json.dumps(_rest(a["to"]))},{{...{json.dumps(_gs(a["to"]))},duration:{a["d"]},ease:"{a["ease"]}",immediateRender:false}},{round(max(0, end - a["d"] - 0.02), 3)});']


def _once(sel: str, a: dict, b: dict, lp: dict, t0: float, d: float, gone: float, rest: float = 0) -> str:
    """An effect's move at the start or the end of a clip (efxK in app/src/edit/motion.tsx). After a cut (gone) a start move only plays what was left of it."""
    dd = round(min(lp["d"], d + (gone + rest if lp["at"] == "in" else 0)), 4)
    if lp["at"] == "out" or not gone:
        return f'tl.fromTo("{sel}",{json.dumps(a)},{{...{json.dumps(b)},duration:{dd},ease:"{lp["ease"]}"}},{t0 if lp["at"] == "in" else round(t0 + d - dd, 4)});'
    left = round(dd - gone, 4)
    if left <= 0:
        return f'tl.set("{sel}",{json.dumps(b)},{t0});'
    return (f'tl.fromTo(motion.fromTo("{sel}",{json.dumps(a)},{{...{json.dumps(b)},duration:{dd},ease:"{lp["ease"]}",paused:true,immediateRender:false}}),'
            f'{{time:{round(gone, 4)}}},{{time:{dd},duration:{left},ease:"none",immediateRender:false}},{t0});')


def _anim_loop(sel: str, k: str, start: float, dur: float, gone: float = 0) -> list[str]:
    a, late = studio.MOTION["loop"].get(k), max(0, -gone)
    start, dur, gone = round(start + late, 4), dur - late, max(0, gone)
    return [_loop(sel.strip('"'), _rest(a["to"]), _gs(a["to"]), a, start, dur, bool(a.get("yoyo")), gone)] if a and dur > 0 else []


# adjustment layer settings: key -> (min, max, neutral). Drawn with a CSS backdrop-filter, the same in the preview and the export.
ADJ_LAYER = {"b": (0, 2, 1), "c": (0, 2, 1), "s": (0, 3, 1), "h": (-180, 180, 0), "w": (0, 1, 0), "g": (0, 1, 0), "bl": (0, 40, 0)}


def adj_css(x: dict) -> str:
    f = [f"brightness({x['b']})", f"contrast({x['c']})", f"saturate({x['s']})", f"hue-rotate({x['h']}deg)", f"sepia({x['w']})", f"grayscale({x['g']})"]
    if x["bl"] > 0:
        f.append(f"blur({x['bl']}px)")
    return " ".join(f)


def _row(x: dict) -> dict:
    """The track an item is on, within its kind (0 = the first: T1, O1, A1). Not written when 0."""
    r = int(studio._num(x.get("row"), 0, MAX_ROWS - 1, 0))
    return {"row": r} if r else {}


MAX_ROWS = 1000  # tracks per kind (text, overlay, audio)


def _tracks(v) -> dict:
    """Track switches saved with the project: lock (editing only), mute and hide (preview and export).
    T/O/V/A are the first track of each kind (as before); `rows` holds every track's name, colour, collapse and,
    for the second track on, its own lock / mute / hide (keys like "T2", "O3", "A2")."""
    v = v if isinstance(v, dict) else {}
    out = {k: {f: bool((v.get(k) or {}).get(f)) for f in ("lock", "mute", "hide")} for k in ("T", "O", "V", "A")}
    for k in ("T", "O", "V"):  # only this one is shown; for sound this is in the mixer
        if (v.get(k) or {}).get("solo"):
            out[k]["solo"] = True
    rows = {}
    for k, x in (list(v["rows"].items())[:4 * MAX_ROWS] if isinstance(v.get("rows"), dict) else []):
        if isinstance(x, dict) and re.fullmatch(r"[TOA]([1-9]\d{0,2}|1000)", str(k)):
            rows[k] = {"name": str(x.get("name") or "").strip()[:24],
                       "color": x.get("color") if re.fullmatch(r"#[0-9a-fA-F]{6}", str(x.get("color", ""))) else "",
                       **{f: bool(x.get(f)) for f in ("lock", "mute", "hide", "collapse")}, **({"solo": True} if x.get("solo") and k[0] != "A" else {})}
    if rows:
        out["rows"] = rows
    return out


def _working(pr: dict) -> dict:
    """The switches as they work: while a picture track has solo, the others are hidden. A solo on a track without items does nothing."""
    trk = _tracks(pr.get("tracks"))
    there = {("T", int(x.get("row") or 0)) for x in pr.get("texts") or []} | {("O", int(x.get("row") or 0)) for k in ("overlays", "adjust") for x in pr.get(k) or []} | ({("V", 0)} if pr.get("clips") else set())
    own = lambda k, r: trk[k] if r == 0 else trk.setdefault("rows", {}).setdefault(f"{k}{r + 1}", {})  # noqa: E731
    if any(own(k, r).get("solo") for k, r in there):
        for k, r in there:
            if not own(k, r).get("solo"):
                own(k, r)["hide"] = True
    return trk


def _off(trk: dict, kind: str, it: dict, flag: str) -> bool:
    """Is this item's track muted / hidden? The first track uses the lane switch, the others their own."""
    r = int(it.get("row") or 0)
    return trk[kind][flag] if r == 0 else bool((trk.get("rows", {}).get(f"{kind}{r + 1}") or {}).get(flag))


def _follow(sel: str, it: dict, w: int, h: int) -> list:
    """A tracked text or overlay moves along its path (straight between the points, which come about 15 times a second)."""
    pts = [q for q in it.get("path") or [] if q[0] <= it["dur"] + 0.001]
    if len(pts) < 2:
        return []
    out = [f'tl.set("{sel}",{{left:{round(pts[0][1] * w)},top:{round(pts[0][2] * h)}}},{round(it["start"], 3)});']
    for a, b in zip(pts, pts[1:]):
        d = round(b[0] - a[0], 3)
        if d > 0:
            out.append(f'tl.to("{sel}",{{left:{round(b[1] * w)},top:{round(b[2] * h)},duration:{d},ease:"none"}},{round(it["start"] + a[0], 3)});')
    return out


def _kf_at(pts, t: float, d0: float) -> float:
    if not pts:
        return d0
    if t <= pts[0][0]:
        return pts[0][1]
    for a, b in zip(pts, pts[1:]):
        if t <= b[0]:
            return a[1] + (b[1] - a[1]) * studio._kf_ease(a, (t - a[0]) / (b[0] - a[0]) if b[0] > a[0] else 1)
    return pts[-1][1]


def _kf_times(kf: dict, d: float, fps: float) -> list[float]:
    """The moments between which it moves in a straight line. An eased or held move has one for every frame, so that the export matches the preview."""
    times = {q[0] for pts in kf.values() for q in pts if 0 < q[0] <= d}
    for pts in kf.values():
        for a, b in zip(pts, pts[1:]):
            if len(a) > 2 and b[0] > a[0]:
                n = max(1, min(1800, math.ceil((b[0] - a[0]) * max(30, min(60, fps)))))
                times |= {round(a[0] + (b[0] - a[0]) * j / n, 4) for j in range(1, n)}
                if a[2] == -1:
                    times.add(round(max(a[0], b[0] - 0.001), 4))
    return sorted(t for t in times if 0 < t <= d)


def _moves(sel: str, x: dict, w: int, h: int, fps: float) -> tuple[str, list]:
    """The keyframes of a text or an overlay: how the box around it stands at first, and how it moves (keyStyle in app/src/edit/motion.tsx)."""
    kf = x.get("kf") or {}

    def at(t):
        return {"x": round(_kf_at(kf.get("x"), t, 0) * w, 2), "y": round(_kf_at(kf.get("y"), t, 0) * h, 2), "rotation": round(_kf_at(kf.get("r"), t, 0), 3), "scale": round(_kf_at(kf.get("s"), t, 1), 4), "opacity": round(_kf_at(kf.get("op"), t, 1), 4)}
    v, out, prev = at(0), [], 0.0
    for t in _kf_times(kf, x["dur"], fps):
        out.append(f'tl.fromTo("{sel}",{json.dumps(at(prev))},{{...{json.dumps(at(t))},duration:{round(t - prev, 4)},ease:"none"}},{round(x["start"] + prev, 4)});')
        prev = t
    return f'transform:translate({v["x"]}px,{v["y"]}px) rotate({v["rotation"]}deg) scale({v["scale"]});opacity:{v["opacity"]}', out


def _under(pr: dict, m: dict) -> set[int]:
    """The overlays an export can lay over the clips without a browser: videos that only stand there, with nothing under them that the browser has to draw."""
    out, others = set(), []
    for i, o in enumerate(pr.get("overlays") or []):
        it = m.get(o["media"])
        if not it:
            continue
        a, b = o["start"], o["start"] + o["dur"]
        plain = (it["kind"] == "video" and not it.get("hdr") and o["anim"] == "none" and (o.get("out") or "none") != "fade" and not (o.get("round") or o.get("path") or o.get("key") or o.get("kf"))
                 and not studio_gfx.alive(o.get("gfx")) and not studio._look(o.get("look")))
        if plain and not any(x < b and a < y for x, y in others):
            out.add(i)
        else:
            others.append((a, b))
    return out


def composition(pr: dict, folder: Path, side: float = 0) -> Path:
    """Write the project as a web page in `folder`; returns index.html. `side`: lines on the short side of the export, when it is larger than the project."""
    trk = _working(pr)
    pr = json.loads(json.dumps(pr))  # hidden / muted tracks change this copy only
    if trk["V"]["mute"]:
        for c in pr["clips"]:
            c["volume"] = 0
    for o in pr.get("overlays") or []:
        if _off(trk, "O", o, "mute"):
            o["volume"] = 0
    pr["overlays"] = [o for o in pr.get("overlays") or [] if not _off(trk, "O", o, "hide")]
    pr["adjust"] = [x for x in pr.get("adjust") or [] if not _off(trk, "O", x, "hide")]
    pr["texts"] = [x for x in pr.get("texts") or [] if not _off(trk, "T", x, "hide")]
    pr["audio"] = [a for a in pr.get("audio") or [] if not _off(trk, "A", a, "mute")]
    for k in ("overlays", "adjust", "texts", "audio"):
        pr[k] = [x for x in pr[k] if not x.get("off")]
    from . import scenes
    scenes.whole(pr)  # a scene that has no film yet gets it now
    (folder / "assets").mkdir(parents=True, exist_ok=True)
    shutil.copy2(studio.MOTION_JS, folder / "assets" / "motion.js")
    m = studio.media()
    if pr.get("useProxy"):  # Use Proxy Media: quicker, less sharp
        m = {k: {**it, "path": str(studio.proxy_file(k)), "hdr": 0} if it.get("kind") == "video" and studio.proxy_file(k).is_file() else it for k, it in m.items()}
    used = {c["media"] for c in pr["clips"] if not c.get("off")} | {x["media"] for x in pr["overlays"] + pr["audio"]}
    if wait := [k for k in used & studio._whole(pr) if (m.get(k) or {}).get("hdr") and not m[k].get("orig") and Path(m[k]["path"]).is_file()]:
        for k in wait:
            studio.ensure_sdr(k)
        m = {**m, **{k: it for k, it in studio.media().items() if k in wait}}
    if side > studio.SDR_SIDE:  # sharper than the copies in normal colors: HDR footage comes from the original
        m = {k: {**it, "path": it["orig"]} if k in used - studio._whole(pr) and it.get("orig") and not pr.get("useProxy") and Path(it["orig"]).is_file() else it for k, it in m.items()}
    if away := studio.lost({k: m[k] for k in used if k in m}):
        names = sorted(m[k]["name"] for k in away)
        raise studio.Problem(f"{names[0]}{f' and {len(names) - 1} more' if len(names) > 1 else ''} {'are' if len(names) > 1 else 'is'} missing. The Media page can find it again.")
    w, h = pr["w"], pr["h"]
    total = max(studio.duration(pr), 0.5)

    def asset(mid: str, path: Path | None = None) -> str:
        src = path or Path(m[mid]["path"])
        name = f"{mid}{src.suffix.lower()}" if not path else src.name
        _link(src, folder / "assets" / name)
        return f"assets/{name}"

    # overlays above every clip and adjustment layer, texts above every overlay, however many there are
    oz = max(100, len(pr["clips"]) + len(pr.get("adjust") or []) + 20)
    tz = max(200, oz + len(pr.get("overlays") or []) + 10)
    els, tl = [], []
    plan = []  # every sound of the film, for the mixer
    clips = [c for c in pr["clips"] if c["media"] in m]
    st = studio.clip_starts(clips)
    film = {"w": w, "h": h, "total": total, "bg": pr["bg"], "clips": [], "page": [], "top": [], "under": []}  # what the engine can do without a browser

    def loudness() -> list:  # for settings that move with the sound
        src = [(m[c["media"]]["path"], st[k], c["in"], c["out"], c["speed"], c["volume"]) for k, c in enumerate(clips)
               if m[c["media"]].get("has_audio") and c["volume"] and not c.get("off")]
        src += [(m[a["media"]]["path"], a["start"], a["in"], a["out"], 1, a["volume"]) for a in pr["audio"] if a["media"] in m]
        return studio_gfx.envelope(src, total, studio._pcm)
    from . import studio_kit
    gfx = studio_gfx.Page(pr, w, h, total, asset, m, loudness)
    for i, c in enumerate(clips):
        it, t0, had = m[c["media"]], round(st[i], 4), len(tl)
        d = round((c["out"] - c["in"]) / c["speed"], 4)
        fit = c.get("fit", "cover")
        pos = f'object-position:{round(c.get("fx", 0.5) * 100, 1)}% {round(c.get("fy", 0.5) * 100, 1)}%'
        timing = f'data-start="{t0}" data-duration="{d}" data-track-index="0"'
        inner = []
        soft = "position:absolute;inset:0;filter:blur(60px) brightness(.8);transform:scale(1.15)"  # the blurred background, as in the preview
        steps = [] if c.get("off") else studio_gfx.steps(pr, c, t0, d, total, bool(it.get("raw")))  # node graphs: the engine draws this clip
        eng = bool(steps) or (not c.get("off") and bool(studio._look(c.get("look"))))  # a look too: the same drawing as the preview
        if it["kind"] == "image":
            if c.get("bgblur") and fit == "contain":
                inner.append(f'<div style="{soft}"><img id="v{i}b" class="clip media" src="{asset(c["media"])}" {timing} alt="" style="object-fit:cover"></div>')
            key = (c.get("tf") or {}).get("key")
            isrc = asset(c["media"], studio._keyed(Path(it["path"]), c["media"], key, c["tf"].get("keyStrength", 0.15), "image")) if key else asset(c["media"], _sound(c))
            inner.append(f'<img id="v{i}" class="clip media" src="{isrc}" {timing} alt="" style="object-fit:{fit};{pos}">')
        else:
            key = (c.get("tf") or {}).get("key")
            src = (asset(c["media"], studio._keyed(Path(it["path"]), c["media"], key, c["tf"].get("keyStrength", 0.15), "video")) if key
                   else asset(c["media"], _sound(c)))
            media_t = f'data-media-start="{c["in"]}" data-playback-rate="{c["speed"]}"'
            if c.get("bgblur") and fit == "contain":
                inner.append(f'<div style="{soft}"><video id="v{i}b" class="clip media" src="{src}" {timing} {media_t} muted playsinline style="object-fit:cover"></video></div>')
            sound = 'data-has-audio="true"' if it["has_audio"] and c["volume"] > 0 else "muted"
            if sound != "muted" and not c.get("off"):
                plan.append(studio_mix.item(_sound(c) or it["path"], c, "V", t0, c["in"], d, c["speed"]))
            inner.append(f'<video id="v{i}" class="clip media" src="{src}" {timing} {media_t} data-volume="{c["volume"]}"{studio._fades(c)} {sound} '
                         f'playsinline style="object-fit:{fit};{pos}"></video>')
        if eng:
            inner.append(gfx.item(f"v{i}", steps, t0, d, w, h, fit, c.get("fx", 0.5), c.get("fy", 0.5), studio._look(c.get("look"))))
            if fit == "cover" and (pan := {k: v for k, v in (c.get("kf") or {}).items() if k in ("fx", "fy") and v}):
                gfx.items[-1]["pan"] = pan
        if c.get("off"):  # deactivated clip: keeps its place in time, shows and plays nothing
            inner = [x.replace('data-has-audio="true"', "muted").replace('style="', 'style="visibility:hidden;', 1) for x in inner]
        tf = studio._tf(c.get("tf"))
        cr = tf["crop"]
        clip_path = (f'clip-path:ellipse({round(50 - (cr["l"] + cr["r"]) * 50, 2)}% {round(50 - (cr["t"] + cr["b"]) * 50, 2)}% at '
                     f'{round(50 + (cr["l"] - cr["r"]) * 50, 2)}% {round(50 + (cr["t"] - cr["b"]) * 50, 2)}%);' if tf["mask"] == "ellipse"
                     else f'clip-path:inset({cr["t"] * 100}% {cr["r"] * 100}% {cr["b"] * 100}% {cr["l"] * 100}%);' if any(cr.values()) else "")
        kf = {k: v for k, v in (c.get("kf") or {}).items() if k not in ("fx", "fy")}

        def at(k, t, d0):
            return _kf_at((c.get("kf") or {}).get(k), t, d0)

        def tfv(t):
            sc = at("s", t, tf["s"])
            return {"xPercent": round(at("x", t, tf["x"]) * 100, 3), "yPercent": round(at("y", t, tf["y"]) * 100, 3),
                    "rotation": round(at("r", t, tf["r"]), 3), "scaleX": round(sc * (-1 if tf["fh"] else 1), 4),
                    "scaleY": round(sc * (-1 if tf["fv"] else 1), 4), "opacity": round(at("op", t, tf["op"]), 4)}
        v0 = tfv(0)
        tf_css = (f'transform:translate({v0["xPercent"]}%,{v0["yPercent"]}%) rotate({v0["rotation"]}deg) scale({v0["scaleX"]},{v0["scaleY"]});'
                  f'opacity:{v0["opacity"]};{clip_path}{studio.mask_css(c.get("mk") or {}, h / w)}')
        pan = {k: v for k, v in (c.get("kf") or {}).items() if k in ("fx", "fy") and v and fit == "cover"}  # the frame follows somebody
        for pts, k in [(max(pan.values(), key=len), 0)] if pan else []:
            spot = lambda t: f'{round(at("fx", t, c.get("fx", 0.5)) * 100, 3)}% {round(at("fy", t, c.get("fy", 0.5)) * 100, 3)}%'  # noqa: B023, E731
            ts = sorted({0.0, *(q[0] for v in pan.values() for q in v if 0 < q[0] <= d), *(round(b[0] - 0.001, 4) for v in pan.values() for a, b in zip(v, v[1:]) if len(a) == 3 and 0 < b[0] - 0.001 <= d)})
            tl.append(f'tl.set("#v{i}",{{objectPosition:"{spot(0)}"}},{t0});')
            for a, b in zip(ts, ts[1:]):
                tl.append(f'tl.fromTo("#v{i}",{{objectPosition:"{spot(a)}"}},{{objectPosition:"{spot(b)}",duration:{round(b - a, 4)},ease:"none"}},{round(t0 + a, 4)});')
        times = _kf_times(kf, d, pr.get("fps") or 30)
        prev = 0.0
        for t in times:  # move between keyframes in straight lines
            tl.append(f'tl.fromTo("#x{i}",{json.dumps(tfv(prev))},{{...{json.dumps(tfv(t))},duration:{round(t - prev, 4)},ease:"none"}},{round(t0 + prev, 4)});')
            prev = t
        blend = f';mix-blend-mode:{tf["blend"]}' if tf["blend"] != "normal" else ""
        fo, fc = _efx_html(i, c, t0, d, tl)
        ca = c.get("ca") or {}
        simple = (not (tl[had:] or fo or fc or blend or key or times or clip_path or studio.mask_css(c.get("mk") or {}, h / w) or c.get("bgblur") or ca.get("in") or ca.get("out") or ca.get("loop"))
                  and c.get("motion", "none") == "none" and v0 == {"xPercent": 0, "yPercent": 0, "rotation": 0, "scaleX": 1, "scaleY": 1, "opacity": 1})
        film["clips"].append({"i": i, "kind": it["kind"], "src": asset(c["media"], _sound(c)) if it["kind"] != "image" and not key else asset(c["media"]), "a": t0, "b": round(t0 + d, 4), "in": c.get("in", 0), "rate": c.get("speed", 1),
                              "fit": fit, "fx": c.get("fx", 0.5), "fy": c.get("fy", 0.5), "off": bool(c.get("off")), "simple": simple, "drawn": eng})
        els.append(f'<div class="wr" id="w{i}" style="z-index:{i + 1}{blend}"><div class="an" id="an{i}"><div class="mo" id="m{i}">{fo}<div class="tf" id="x{i}" style="{tf_css}">'
                   f'{"".join(inner)}</div>{fc}</div></div></div>')
        # clip animation: in at the start, out at the end, loop in between (same values as the preview)
        if ca.get("in"):
            tl.extend(_anim_in(f'"#an{i}"', ca["in"], t0))
        if ca.get("out") and d + c.get("li", 0) > 0.8:
            tl.extend(_anim_out(f'"#an{i}"', ca["out"], t0 + d))
        if ca.get("loop"):
            s0 = studio.MOTION["in"][ca["in"]]["d"] if ca.get("in") else 0
            tl.extend(_anim_loop(f'"#an{i}"', ca["loop"], round(t0 + s0, 3), d - s0, ca.get("lo", 0)))
        # slow camera move over the whole clip
        mo = c.get("motion", "none")
        if mo == "zoom-in":
            tl.append(f'tl.fromTo("#m{i}",{{scale:1}},{{scale:1.18,duration:{d},ease:"none"}},{t0});')
        elif mo == "zoom-out":
            tl.append(f'tl.fromTo("#m{i}",{{scale:1.18}},{{scale:1,duration:{d},ease:"none"}},{t0});')
        elif mo in ("pan-left", "pan-right"):
            a, b = ("4%", "-4%") if mo == "pan-left" else ("-4%", "4%")
            tl.append(f'tl.fromTo("#m{i}",{{scale:1.15,xPercent:{a[:-1]}}},{{scale:1.15,xPercent:{b[:-1]},duration:{d},ease:"none"}},{t0});')
        # transition from the clip before
        tr = c.get("trans") or {}
        k, td = tr.get("kind", "none"), float(tr.get("dur", 0.5))
        if i and k != "none":
            if k == "fade":
                film["clips"][-1]["fade"] = td
            else:
                film["page"].append([round(t0 - (td / 2 if k in ("black", "white") else 0), 4), round(t0 + td, 4)])
            if k == "fade":
                tl.append(f'tl.fromTo("#w{i}",{{opacity:0}},{{opacity:1,duration:{td},ease:"none"}},{t0});')
            elif k == "slide-left":
                tl.append(f'tl.fromTo("#w{i}",{{xPercent:100}},{{xPercent:0,duration:{td},ease:"power3.inOut"}},{t0});')
            elif k == "slide-up":
                tl.append(f'tl.fromTo("#w{i}",{{yPercent:100}},{{yPercent:0,duration:{td},ease:"power3.inOut"}},{t0});')
            elif k == "zoom":
                tl.append(f'tl.fromTo("#w{i}",{{opacity:0,scale:1.35}},{{opacity:1,scale:1,duration:{td},ease:"power2.out"}},{t0});')
            elif k == "wipe":
                tl.append(f'tl.fromTo("#w{i}",{{clipPath:"inset(0% 100% 0% 0%)"}},{{clipPath:"inset(0% 0% 0% 0%)",duration:{td},ease:"power2.inOut"}},{t0});')
            elif k in studio.TRANSX:  # fulato_studio/transitions.json
                x = studio.TRANSX[k]
                a = {**x["from"], **({"transformOrigin": x["origin"]} if x.get("origin") else {})}
                b = {**x["to"], **({"transformOrigin": x["origin"]} if x.get("origin") else {}), "duration": td, "ease": x["ease"]}
                tl.append(f'tl.fromTo("#w{i}",{json.dumps(a)},{json.dumps(b)},{t0});')
            elif k in studio.TRANS_TWEENS:
                a, b, ease = studio.TRANS_TWEENS[k]
                tl.append(f'tl.fromTo("#w{i}",{a},{{{b[1:-1]},duration:{td},ease:"{ease}"}},{t0});')
            elif k in ("black", "white"):
                half = round(td / 2, 3)
                if k == "black":
                    tl.append(f'tl.fromTo("#w{i - 1}",{{opacity:1}},{{opacity:0,duration:{half},ease:"power1.in"}},{round(t0 - half, 3)});')
                    tl.append(f'tl.fromTo("#w{i}",{{opacity:0}},{{opacity:1,duration:{half},ease:"power1.out"}},{t0});')
                else:
                    els.append(f'<div id="f{i}" class="clip flash" data-start="{round(max(0, t0 - half), 3)}" data-duration="{td}" '
                               f'data-track-index="5" style="z-index:{len(clips) + 5}"><div id="f{i}i" class="flashi"></div></div>')
                    tl.append(f'tl.fromTo("#f{i}i",{{opacity:0}},{{opacity:1,duration:{half},ease:"power2.in"}},{round(max(0, t0 - half), 3)});')
                    tl.append(f'tl.to("#f{i}i",{{opacity:0,duration:{half},ease:"power2.out"}},{t0});')
                    tl.append(f'tl.to("#f{i}i",{{opacity:0,duration:{half},ease:"power2.out"}},{t0});')
    speech = speech_regions(pr) if any(a.get("duck") for a in pr["audio"]) else []
    for i, a in enumerate(pr["audio"]):
        if a["media"] in m:
            snd = (_ducked(a, speech) if a.get("duck") and speech else None) or _sound(a)
            plan.append(studio_mix.item(snd or m[a["media"]]["path"], a, f'A{int(a.get("row") or 0)}', a["start"], a["in"], a["out"] - a["in"]))
            els.append(f'<audio id="a{i}" class="clip" src="{asset(a["media"], snd)}" data-start="{a["start"]}" '
                       f'data-duration="{round(a["out"] - a["in"], 4)}" data-media-start="{a["in"]}" '
                       f'data-volume="{a["volume"]}"{studio._fades(a)} data-track-index="{20 + i}"></audio>')
    for i, x in enumerate(pr.get("adjust", [])):
        css = adj_css(x)
        els.append(f'<div id="j{i}" class="clip" data-start="{x["start"]}" data-duration="{x["dur"]}" data-track-index="{30 + i}" '
                   f'style="position:absolute;inset:0;z-index:{len(clips) + 10 + i};backdrop-filter:{css};-webkit-backdrop-filter:{css}"></div>')
    under = _under(pr, m)
    for i, o in enumerate(pr.get("overlays", [])):
        it = m.get(o["media"])
        if not it:
            continue
        src = asset(o["media"]) if not o.get("key") else asset(o["media"], studio._keyed(Path(it["path"]), o["media"], o["key"], o["keyStrength"], it["kind"]))
        timing = f'data-start="{o["start"]}" data-duration="{o["dur"]}" data-track-index="{40 + i}"'
        rnd = "border-radius:24px;" if o.get("round") else ""
        og = [{"g": o["gfx"], "t0": o["start"], "dur": o["dur"], "gone": o.get("lt", 0)}] if studio_gfx.alive(o.get("gfx")) else []
        oeng = bool(og) or bool(studio._look(o.get("look")))
        if it["kind"] == "image":
            el = f'<img id="o{i}" class="clip" src="{src}" {timing} alt="" style="{rnd}">'
        else:
            sound = 'data-has-audio="true"' if it["has_audio"] and o.get("volume", 0) > 0 and not o.get("key") else "muted"
            if sound != "muted":
                plan.append(studio_mix.item(it["path"], o, "O", o["start"], o["in"], o["dur"]))
            el = (f'<video id="o{i}" class="clip" src="{src}" {timing} data-media-start="{o["in"]}" data-volume="{o.get("volume", 0)}" '
                  f'{sound} playsinline style="{rnd}"></video>')
        if oeng:
            ow = round(o["w"] * w)
            oh = max(2, round(ow * (it.get("h") or 1) / (it.get("w") or 1)))
            el = f'<div style="position:relative;overflow:hidden;{rnd}">{el}{gfx.item(f"o{i}", og, o["start"], o["dur"], ow, oh, "stretch", 0.5, 0.5, studio._look(o.get("look")))}</div>'
        box = ("", "")
        if o.get("kf"):
            css, lines = _moves(f"#o{i}k", o, w, h, pr.get("fps") or 30)
            box, tl = (f'<div id="o{i}k" style="{css}">', "</div>"), tl + lines
        if i in under:
            film["under"].append({"i": i, "src": src, "a": o["start"], "b": round(o["start"] + o["dur"], 4), "in": o["in"], "x": round(o["x"] * w), "y": round(o["y"] * h), "w": round(o["w"] * w), "o": o["opacity"]})
        els.append(f'<div id="ov{i}" class="ov"{" data-under" if i in under else ""} style="left:{round(o["x"] * w)}px;top:{round(o["y"] * h)}px;width:{round(o["w"] * w)}px;'
                   f'z-index:{oz + i};opacity:{o["opacity"]}">{box[0]}<div id="o{i}i" class="ovi">{el}</div>{box[1]}</div>')
        tl += _follow(f"#ov{i}", o, w, h)
        tl += _anim_in(f'"#o{i}i"', o["anim"] if o["anim"] != "words" else "pop", o["start"])
        if (o.get("out") or ("fade" if o["anim"] != "none" else "none")) == "fade" and o["dur"] + o.get("li", 0) > 0.8:
            tl += _anim_out(f'"#o{i}i"', "fade", o["start"] + o["dur"])
    designed = any(x.get("dz") in studio.DESIGNS for x in pr["texts"])
    dfonts, dscript = studio._design_kit(folder) if designed else (studio._own_fonts(folder) if pr["texts"] and os.name != "nt" else "", "")
    for i, x in enumerate(pr["texts"]):
        box = ("", "")
        if x.get("kf"):
            css, lines = _moves(f"#t{i}k", x, w, h, pr.get("fps") or 30)
            box, tl = (f'<div id="t{i}k" style="{css}">', "</div>"), tl + lines
        if x.get("dz") in studio.DESIGNS:  # a whole design: the engine makes the words, shapes and movement
            els.append(f'<div id="t{i}" class="clip txt" data-start="{x["start"]}" data-duration="{x["dur"]}" data-track-index="{10 + i}" style="max-width:none;left:{round(x["x"] * w)}px;top:{round(x["y"] * h)}px;'
                       f'z-index:{tz + i}{studio.ANCHOR.get(x.get("al"), "")}">{box[0]}<div id="t{i}d"></div>{box[1]}</div>')
            tl += _follow(f"#t{i}", x, w, h)
            spec = {"text": x["text"], "design": studio.DESIGNS[x["dz"]], "dur": x["dur"], "size": x["size"], "max": round(w * 0.9), "color": x["color"], "accent": x.get("acc") or "", "key": x.get("big") or "",
                    "font": "" if x["font"] in studio.FONTS else x["font"], "align": x.get("al") or ""}
            tl.append(f'FulatoText.add(tl,"t{i}d",{json.dumps(spec, ensure_ascii=False).replace("</", "<" + chr(92) + "/")},{x["start"]});')
            continue
        css = studio._tstyle(x)
        sty = (f"font-family:{studio.font_css(x['font'])};font-size:{x['size']}px;color:{x['color']};"
               + (f"background:{x['bg']};padding:0.15em 0.45em;border-radius:{0.25 if x.get('rd') is None else round(x['rd'] * 0.75, 3)}em;" if x["bg"] and not css else "")
               + ("text-shadow:0 0 6px #000,0 3px 12px #000c;-webkit-text-stroke:2px #000;paint-order:stroke fill;" if x.get("stroke") and not css else "")
               + ("" if (fill := studio._tfx_fill(css) and (x["anim"] in ("letters", "words") or bool(x.get("arc"))))
                  else studio._tfx_css(css, x["color"], ("filter",))))
        k = x["anim"]
        pre = f'<style>#t{i} .lt,#t{i} .wd{{{studio._tfx_css(css, x["color"], ("padding", "filter"))}}}</style>' if fill else ""
        if k == "letters" or x.get("arc"):  # one span per letter: letter by letter, and/or bent along an arc (layout: _ARC_JS)
            parts, wi, li_ = [], 0, 0
            lines = [" ".join(x["text"].split("\n"))] if x.get("arc") else x["text"].split("\n")
            for n_, line in enumerate(lines):
                if n_:
                    parts.append("<br>")
                for ch in studio._letters(line):
                    if ch == " ":
                        wi += 1
                        parts.append('<span class="ch"><span class="lt">&nbsp;</span></span>')
                    else:
                        parts.append(f'<span class="ch"><span class="lt w{wi}" id="t{i}c{li_}">{html.escape(ch)}</span></span>')
                        li_ += 1
                wi += 1
            body = "".join(parts)
        elif k == "words":  # each word appears in turn
            parts = []
            rd = x.get("rd")
            pad = f' style="padding:0 {round(0.12 + (rd or 0) * 0.16, 3)}em;border-radius:{0.18 if rd is None else round(rd * 0.6, 3)}em"' if x.get("hbg") else ""
            for li, line in enumerate(x["text"].split("\n")):
                if li:
                    parts.append("<br>")
                for word in line.split(" "):
                    if word:
                        parts.append(f'<span class="wd" id="t{i}w{sum(p.startswith("<span") for p in parts)}"{pad}>{html.escape(word)}</span> ')
            body = "".join(parts).replace("</span> <br>", "</span><br>").rstrip()  # a space at the end would push the line off its centre
        else:
            body = "<br>".join(html.escape(line) for line in x["text"].split("\n"))
        arca = f' data-arc="{x["arc"]}"' if x.get("arc") else ""
        els.append(pre + f'<div id="t{i}" class="clip txt" data-start="{x["start"]}" data-duration="{x["dur"]}" data-track-index="{10 + i}" '
                   f'style="left:{round(x["x"] * w)}px;top:{round(x["y"] * h)}px;z-index:{tz + i}{studio.ANCHOR.get(x.get("al"), "")};{studio._tfx_shadow(css, x["color"], x["size"])}">'
                   f'{box[0]}<div id="t{i}i" class="ti" style="{sty}"><div id="t{i}l"{arca}>{body}</div></div>{box[1]}</div>')
        s0, e = x["start"], x["start"] + x["dur"]
        tl += _follow(f"#t{i}", x, w, h)
        spans = k == "letters" or bool(x.get("arc"))
        if k == "letters":
            n = sum(1 for ch in studio._letters(x["text"]) if ch not in " \n")
            gap = min(0.1, max(0.02, (x["dur"] - 0.5) * 0.5 / max(n, 1)))
            wd, we, wf = studio.WORD_MOVES.get(x.get("wm") or "pop", studio.WORD_MOVES["pop"])
            for j in range(n):
                if wd:
                    tl.append(f'tl.fromTo("#t{i}c{j}",{json.dumps(_gs(wf))},{{...{json.dumps(_rest(wf))},duration:{wd},ease:"{we}"}},{round(s0 + j * gap, 3)});')
        elif k == "words" and spans:  # word by word on an arc: the letters of each word move together
            n = sum(1 for line in x["text"].split("\n") for wd in line.split(" ") if wd)
            gap = min(0.35, max(0.08, (x["dur"] - 0.3) / max(n, 1)))
            wd, we, wf = studio.WORD_MOVES.get(x.get("wm") or "pop", studio.WORD_MOVES["pop"])
            words_at = [w_ for w_, word in enumerate(" ".join(x["text"].split("\n")).split(" ")) if word]
            for j, w_ in enumerate(words_at):
                at = round(s0 + j * gap, 3)
                if wd:
                    tl.append(f'tl.fromTo("#t{i} .w{w_}",{json.dumps(_gs(wf))},{{...{json.dumps(_rest(wf))},duration:{wd},ease:"{we}"}},{at});')
                if x.get("hl"):
                    tl.append(f'tl.set("#t{i} .w{w_}",{json.dumps({"color": x["hl"]})},{at});')
                    tl.append(f'tl.set("#t{i} .w{w_}",{json.dumps({"color": x.get("said") or x["color"]})},{round(at + gap, 3)});')
                elif x.get("said"):
                    tl.append(f'tl.set("#t{i} .w{w_}",{json.dumps({"color": x["said"]})},{round(at + gap, 3)});')
        elif k == "words":
            n = sum(1 for line in x["text"].split("\n") for wd in line.split(" ") if wd)
            gap = min(0.35, max(0.08, (x["dur"] - 0.3) / max(n, 1)))
            wd, we, wf = studio.WORD_MOVES.get(x.get("wm") or "pop", studio.WORD_MOVES["pop"])
            for j in range(n):
                at = round(s0 + j * gap, 3)
                if wd:
                    tl.append(f'tl.fromTo("#t{i}w{j}",{json.dumps(_gs(wf))},{{...{json.dumps(_rest(wf))},duration:{wd},ease:"{we}"}},{at});')
                if x.get("hl") or x.get("hbg"):
                    on = {"color": x.get("hl") or x["color"], **({"backgroundColor": x["hbg"]} if x.get("hbg") else {})}
                    off = {"color": x.get("said") or x["color"], **({"backgroundColor": "rgba(0,0,0,0)"} if x.get("hbg") else {})}
                    tl.append(f'tl.set("#t{i}w{j}",{json.dumps(on)},{at});')
                    tl.append(f'tl.set("#t{i}w{j}",{json.dumps(off)},{round(at + gap, 3)});')
                elif x.get("said"):
                    tl.append(f'tl.set("#t{i}w{j}",{json.dumps({"color": x["said"]})},{round(at + gap, 3)});')
        else:
            tl += _anim_in(f'"#t{i}i"', k, s0)
        out = x.get("out") or ("fade" if k != "none" else "none")
        if out != "none" and x["dur"] + x.get("li", 0) > 0.8:
            tl += _anim_out(f'"#t{i}i"', out, e)
        if x.get("loop") and x["loop"] != "none":
            a_in = studio.MOTION["in"].get(k, {"d": 0})["d"] if k not in ("words", "letters") else 0
            tl += _anim_loop(f'"#t{i}l"', x["loop"], round(s0 + a_in, 3), x["dur"] - a_in, x.get("lo", 0))

    film["page"] += [[x["start"], x["start"] + x["dur"]] for x in pr["adjust"]]
    film["top"] = [[x["start"], x["start"] + x["dur"], False] for x in pr["texts"]] + [[o["start"], o["start"] + o["dur"], m[o["media"]]["kind"] != "image" or studio_gfx.alive(o.get("gfx")) or bool(studio._look(o.get("look")))] for i, o in enumerate(pr["overlays"]) if o["media"] in m and i not in under]
    if trk["V"]["hide"]:
        for c in film["clips"]:
            c["off"] = True
    page = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width={w}, height={h}">
<title>{html.escape(pr["name"])}</title>
<script src="assets/motion.js"></script>{dscript}
<style>
{studio.FONT_FACES}{dfonts}{studio_kit.font_css(pr, folder)}
* {{ margin: 0; padding: 0; box-sizing: border-box; }}
html, body {{ width: {w}px; height: {h}px; overflow: hidden; background: {pr["bg"]}; }}
#root {{ position: relative; width: 100%; height: 100%; overflow: hidden; background: {pr["bg"]}; }}
.wr, .an, .mo, .tf, .fk, .fq {{ position: absolute; inset: 0; }}
.fq {{ pointer-events: none; }}{" .wr { visibility: hidden; }" if trk["V"]["hide"] else ""}
.mo {{ transform-origin: 50% 40%; }}
.media {{ position: absolute; inset: 0; width: 100%; height: 100%; }}
.ov {{ position: absolute; transform: translate(-50%, -50%); }}
.ov img, .ov video {{ display: block; width: 100%; height: auto; }}
.flash {{ position: absolute; inset: 0; }}
.flashi {{ position: absolute; inset: 0; background: #fff; opacity: 0; }}
.txt {{ position: absolute; transform: translate(-50%, -50%); width: max-content; max-width: {round(w * 0.9)}px; text-align: center; }}
.ti {{ display: inline-block; font-weight: 800; line-height: 1.15; white-space: pre-wrap; }}
.wd {{ display: inline-block; border-radius: 0.18em; }}
.ch, .lt {{ display: inline-block; white-space: pre; }}
{gfx.css()}
</style>
<script>document.fonts.forEach((f) => f.load().catch(() => 0))</script>
</head>
<body>
{('<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>' + studio.EFX_SVG + '</defs></svg>') if any(c.get("efx") for c in pr["clips"]) else ""}
<div id="root" data-composition-id="main" data-start="0" data-duration="{total}" data-width="{w}" data-height="{h}" data-fps="{pr.get("fps", 30)}" data-layout-allow-overflow data-layout-allow-overlap>
{chr(10).join(els)}
</div>
<script>
{_ARC_JS if any(x.get("arc") for x in pr["texts"]) else ""}
const tl = motion.timeline({{ paused: true }});
tl.to({{}}, {{ duration: {round(total, 4)} }}, 0); // the clock runs to the end of the film even when nothing on it moves
{chr(10).join(tl)}
window.__timelines["main"] = tl;
tl.seek(0);
</script>
{gfx.script(folder)}
</body>
</html>
"""
    (folder / "index.html").write_text(page, encoding="utf-8")
    (folder / "film.json").write_text(json.dumps(film), encoding="utf-8")
    (folder / "plan.json").write_text(json.dumps({"mix": pr.get("mix") or {}, "items": plan}), encoding="utf-8")
    if studio_mix.used(pr) and plan:
        (folder / "mix.json").write_text(json.dumps({"mix": pr.get("mix") or {}, "items": plan}), encoding="utf-8")
    else:
        (folder / "mix.json").unlink(missing_ok=True)
    return folder / "index.html"
