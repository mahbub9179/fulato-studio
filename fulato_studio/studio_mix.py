"""The Video Studio's mixer: checks its settings when a project is saved, and mixes the sound of an export.

The mixing itself is one engine written for the editor (app/src/sound); fulato_studio/mix.cjs is that engine for Node,
which the video renderer needs anyway. Without mixer settings an export keeps the renderer's own sound."""
from __future__ import annotations

import json
import secrets
import re
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
FX = json.loads((HERE / "sound.json").read_text(encoding="utf-8"))
_KEY = re.compile(r"V|O|A\d{1,2}|B[1-8]")
_HEX = re.compile(r"#[0-9a-fA-F]{6}")
_ID = re.compile(r"[A-Za-z0-9_-]{1,16}")


def _n(v, lo, hi, d=0.0, r=4):
    try:
        v = float(v)
        return round(max(lo, min(hi, v)), r) if v == v else d
    except (TypeError, ValueError):
        return d


def _pts(v, lo, hi) -> list:
    out = []
    for q in (v if isinstance(v, list) else [])[:4000]:
        if isinstance(q, list) and len(q) >= 2:
            x = [_n(q[0], 0, 36000), _n(q[1], lo, hi)]
            if len(q) == 3 and q[2] == -1:
                x.append(-1)
            elif len(q) >= 6:
                x += [_n(q[2], 0, 1), _n(q[3], -2, 3), _n(q[4], 0, 1), _n(q[5], -2, 3)]
            out.append(x)
    return sorted(out, key=lambda q: q[0])


def strip(v) -> dict:
    """One channel strip with only known settings, inside their limits."""
    if not isinstance(v, dict):
        return {}
    o: dict = {}
    for k, lo, hi in (("g", -60, 24), ("pan", -1, 1)):
        if _n(v.get(k), lo, hi):
            o[k] = _n(v.get(k), lo, hi)
    for k in ("mute", "solo", "ph", "eqOff"):
        if v.get(k):
            o[k] = True
    if v.get("lg") in range(1, 9):  # link group: faders, mute and solo move together
        o["lg"] = int(v["lg"])
    if str(v.get("name") or "").strip():
        o["name"] = str(v["name"]).strip()[:24]
    if isinstance(v.get("col"), str) and _HEX.fullmatch(v["col"]):
        o["col"] = v["col"]
    if isinstance(v.get("eq"), list) and v["eq"]:
        o["eq"] = [{"t": b["t"], "f": _n(b.get("f"), 20, 20000, 1000, 1), "g": _n(b.get("g"), -24, 24, 0, 2), "q": _n(b.get("q"), 0.1, 18, 1, 3),
                    **({"off": True} if b.get("off") else {})}
                   for b in v["eq"][:8] if isinstance(b, dict) and b.get("t") in ("hp", "ls", "pk", "hs", "lp", "no")]
    for k, spec in (("gate", {"th": (-90, 0, -45), "ra": (1, 40, 4), "at": (0.1, 200, 2), "ho": (0, 2000, 60), "re": (5, 4000, 150)}),
                    ("comp", {"th": (-60, 0, -20), "ra": (1, 40, 3), "at": (0.1, 300, 10), "re": (5, 4000, 120), "kn": (0, 40, 6), "mk": (0, 30, 0)}),
                    ("lim", {"ce": (-30, 0, -1), "re": (5, 1000, 60)})):
        if isinstance(v.get(k), dict):
            o[k] = {q: _n(v[k].get(q), *s) for q, s in spec.items()}
            if v[k].get("off"):
                o[k]["off"] = True
    fx = []
    for f in (v.get("fx") if isinstance(v.get("fx"), list) else [])[:12]:
        if isinstance(f, dict) and f.get("k") in FX and _ID.fullmatch(str(f.get("id", ""))):
            p = f.get("p") if isinstance(f.get("p"), dict) else {}
            fx.append({"id": str(f["id"]), "k": f["k"], "p": {q: _n(p.get(q), lo, hi, d) for q, (lo, hi, d) in FX[f["k"]].items()},
                       **({"mix": _n(f.get("mix"), 0, 1, 1)} if f.get("mix") is not None else {}), **({"off": True} if f.get("off") else {})})
    if fx:
        o["fx"] = fx
    if isinstance(v.get("out"), str) and re.fullmatch(r"B[1-8]", v["out"]):
        o["out"] = v["out"]
    snd = {k: _n(g, -60, 12) for k, g in (v.get("snd") or {}).items() if re.fullmatch(r"B[1-8]", str(k))} if isinstance(v.get("snd"), dict) else {}
    if snd:
        o["snd"] = snd
    au = v.get("au") if isinstance(v.get("au"), dict) else {}
    au = {k: p for k, lo, hi in (("g", -60, 24), ("pan", -1, 1), ("mute", 0, 1)) if (p := _pts(au.get(k), lo, hi))}
    if au:
        o["au"] = au
    return o


def of(it: dict) -> dict:
    """The sound settings of one clip or sound, to be saved with it."""
    s = strip(it.get("sfx"))
    return {"sfx": s} if s else {}


def clean(v) -> dict:
    v = v if isinstance(v, dict) else {}
    out: dict = {}
    s = {str(k): x for k, q in list((v.get("s") or {}).items())[:60] if _KEY.fullmatch(str(k)) and (x := strip(q))} if isinstance(v.get("s"), dict) else {}
    buses = [{"id": b["id"], "name": str(b.get("name") or b["id"]).strip()[:24]} for b in (v.get("b") if isinstance(v.get("b"), list) else [])[:8]
             if isinstance(b, dict) and re.fullmatch(r"B[1-8]", str(b.get("id")))]
    if s:
        out["s"] = s
    if buses:
        out["b"] = list({b["id"]: b for b in buses}.values())
    if m := strip(v.get("m")):
        out["m"] = m
    return out


def acts(s: dict | None) -> bool:
    """Does this strip change the sound? (types.ts has the same)"""
    s = s or {}
    au = s.get("au") or {}
    return bool(s.get("g") or s.get("pan") or s.get("mute") or s.get("ph") or s.get("solo") or s.get("out") or s.get("snd")
                or (not s.get("eqOff") and any(not b.get("off") and (b.get("g") or b["t"] in ("hp", "lp", "no")) for b in s.get("eq") or []))
                or any(s.get(k) and not s[k].get("off") for k in ("gate", "comp", "lim"))
                or any(not f.get("off") for f in s.get("fx") or []) or any(au.values()))


def used(pr: dict) -> bool:
    mix = pr.get("mix") or {}
    return acts(mix.get("m")) or any(acts(x) for x in (mix.get("s") or {}).values()) or any(acts(x.get("sfx")) for k in ("clips", "audio", "overlays") for x in pr.get(k) or [])


def item(path, it: dict, key: str, at: float, src: float, length: float, speed: float = 1) -> dict:
    return {"path": str(path), "in": src, "at": at, "len": length, "speed": speed, "vol": it.get("volume", 1), "fi": it.get("fadeIn") or 0,
            "fo": it.get("fadeOut") or 0, "key": key, **({"sfx": it["sfx"]} if acts(it.get("sfx")) else {})}


def _mono(path: str) -> bool:
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=channels", "-of", "csv=p=0", path],
                       capture_output=True, text=True, errors="ignore", creationflags=NO_WINDOW, timeout=60)
    return r.stdout.strip().strip(",") == "1"


def render(folder: Path, plan: dict, a: float, b: float, out: Path, codec: list[str], video: Path | None = None, timeout: int = 7200) -> dict:
    """Mix [a, b) of the film into `out` (under the picture of `video` when given); returns the loudness that was measured."""
    mono: dict = {}
    for it in plan["items"]:
        if it["path"] not in mono:
            mono[it["path"]] = _mono(it["path"])
        it["mono"] = mono[it["path"]]
    f = folder / f"mix-run-{secrets.token_hex(3)}.json"  # two renders of one folder must not share it
    f.write_text(json.dumps({**plan, "a": a, "b": b, "out": str(out), "codec": codec, **({"video": str(video)} if video else {})}), encoding="utf-8")
    try:
        r = subprocess.run(["node", str(HERE / "mix.cjs"), str(f)], capture_output=True, text=True, encoding="utf-8", errors="ignore", creationflags=NO_WINDOW, timeout=timeout)
    finally:
        f.unlink(missing_ok=True)
    if r.returncode or not out.exists():
        raise RuntimeError("Mixing the sound failed. " + r.stderr.strip()[-300:])
    try:
        return {k: round(float(v), 1) for k, v in json.loads(r.stdout).items()}
    except (ValueError, AttributeError):
        return {}


def finish(folder: Path, out: Path, a: float, b: float) -> dict:
    """After the picture is rendered: replace its sound with the mixer's. Does nothing without mixer settings."""
    f = folder / "mix.json"
    if not f.exists():
        return {}
    plan = json.loads(f.read_text(encoding="utf-8"))
    tmp = out.with_name(out.stem + ".mix" + out.suffix)
    codec = ["-c:a", "libopus", "-b:a", "192k"] if out.suffix == ".webm" else ["-c:a", "aac", "-b:a", "320k", "-movflags", "+faststart"]
    try:
        loud = render(folder, plan, a, b, tmp, codec, out)
        tmp.replace(out)
        return loud
    finally:
        tmp.unlink(missing_ok=True)
