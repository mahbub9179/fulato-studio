"""The health check of every export: captions that are cut off, black and frozen pictures, and sound that is too loud.

Captions are measured in the page that is drawn, while the film renders. The rest is measured in the rendered file, before it is
called finished. What is meant that way (a fade, a black clip, a still picture, a source that stands still itself) is not reported."""
from __future__ import annotations

import re
import subprocess
import time
from pathlib import Path

from . import studio

BLACK, FROZEN, LOUD = 0.3, 1.0, -0.5  # seconds, seconds, dBTP
SOUND, STILL = {".m4a", ".mp3", ".wav", ".flac", ".ogg", ".opus", ".aac", ".aif", ".aiff"}, {".png", ".jpg", ".jpeg", ".tif", ".tiff", ".exr", ".dpx", ".webp"}
MOST = 40  # rows of one report

TEXTS = "[...document.querySelectorAll('.txt[data-start]')].filter(e=>e.textContent.trim()).map(e=>[e.id,+e.dataset.start,+e.dataset.duration,e.textContent.trim().replace(/\\s+/g,' ').slice(0,80)])"
# how much of a text lies outside of the picture, or is cut by a box around it
OUT = """(id=>{const R=(document.querySelector('[data-composition-id]')||document.body).getBoundingClientRect(),el=document.getElementById(id);if(!el)return 0;
let all=0,seen=0;const w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT),r=document.createRange();
for(let n;n=w.nextNode();){if(!n.data.trim())continue;let b=[R.left,R.top,R.right,R.bottom],e=n.parentElement;if(+getComputedStyle(e).fontSize.replace('px','')<1)continue;
for(let p=e;p&&p!==el.parentElement;p=p.parentElement){const s=getComputedStyle(p);if(s.overflowX!=='visible'&&s.display!=='inline'){const q=p.getBoundingClientRect();b=[Math.max(b[0],q.left),Math.max(b[1],q.top),Math.min(b[2],q.right),Math.min(b[3],q.bottom)]}}
r.selectNodeContents(n);for(const q of r.getClientRects()){const h=q.height*.22,x0=q.left,x1=q.right,y0=q.top+h,y1=q.bottom-h,a=(x1-x0)*(y1-y0);if(!(a>0))continue;all+=a;seen+=Math.max(0,Math.min(x1,b[2])-Math.max(x0,b[0]))*Math.max(0,Math.min(y1,b[3])-Math.max(y0,b[1]))}}
return all?1-seen/all:0})"""


def clock(t: float) -> str:
    """12.345 is 0:12.35"""
    t = max(0.0, t)
    return f"{int(t // 60)}:{t % 60:05.2f}"


def _row(t: float, d: float, kind: str, what: str, fix: str, *ids) -> dict:
    return {"t": round(t, 2), "d": round(d, 2), "kind": kind, "at": clock(t), "what": what, "fix": fix, "ids": [i for i in ids if i]}


# ── before: the captions, as they are drawn ───────────────────────────────────
def captions(pr: dict, folder: Path, rng: list | None = None) -> list[dict]:
    """Texts that are cut off at the edge of the picture or of their box."""
    from .engine import stills
    a, b = (rng or [0, 1e9])[:2]

    def look(tab, job):
        tab.page.run("(__fulato.videos=[],window.__gfxDraw=window.__fulatoFrame=null,1)")  # only where the letters stand counts, no picture is needed
        l = [x for x in tab.page.run(TEXTS, 60) if x[2] > 0 and x[1] < b and x[1] + x[2] > a]
        l.sort(key=lambda x: -len(x[3]))  # the longest are the ones that do not fit
        out, end = [], time.time() + 60
        for i, s, d, t in l[:600]:
            if time.time() > end:
                break
            gone = 1.0
            for u in (0.55, 0.8):  # a text that only flies in or out is right at one of these moments
                at = s + d * u
                tab.page.run(f"__fulatoSeek({at!r},{round(at * stills.FINE)})", 60)
                gone = min(gone, tab.page.run(f"{OUT}({i!r})", 60))
                if gone < 0.03:
                    break
            if gone >= 0.03:
                out.append((i, s, d, t, gone))
        return out
    out = []
    by = {(round(x["start"], 1), " ".join(str(x["text"]).split())[:12]): x for x in pr["texts"]}
    for i, s, d, t, gone in stills.visit(folder, look, top=True)[0]:
        x = by.get((round(s, 1), t[:12])) or next((x for x in pr["texts"] if abs(x["start"] - s) < 0.06), {})
        if x.get("path") or "marquee" in str(x.get("loop") or "") or "ticker" in str(x.get("design") or ""):
            continue  # it is meant to run through the picture
        out.append(_row(s, d, "caption", f"“{t[:50]}” is cut off: {round(gone * 100)} percent of it cannot be seen.", "Make it smaller, break the line, or move it in.", x.get("id")))
    return out


def beside(pr: dict, folder: Path, rng: list | None = None):
    """Looks at the captions while the film renders. The answer is a function that gives what was found."""
    if not any(not x.get("off") for x in pr["texts"]):
        return lambda: []
    from concurrent.futures import ThreadPoolExecutor
    pool = ThreadPoolExecutor(1)
    got = pool.submit(captions, pr, folder, rng)
    pool.shutdown(wait=False)

    def wait() -> list[dict]:
        try:
            return got.result(90)
        except Exception:  # a check never stops an export
            return []
    return wait


def wanted(pr: dict) -> bool:
    return ((pr.get("prod") or {}).get("check") or {}).get("before") is not False


# ── after: the rendered file ──────────────────────────────────────────────────
def measure(f: Path) -> dict:
    """What FFmpeg finds in one run through a file: black and frozen stretches, and every tenth of a second that is too loud."""
    p = studio.probe(f)
    see, hear = p["w"] > 0 and p["duration"] > 0, p["has_audio"]
    out = {**p, "black": [], "frozen": [], "loud": [], "lufs": None, "peak": None, "broken": False}
    if not (see or hear):
        return {**out, "broken": True}
    cmd = ["ffmpeg", "-hide_banner", "-nostats", "-i", str(f), *(["-map", "0:v:0", "-vf", f"scale=320:-2,blackdetect=d={BLACK}:pix_th=0.06,freezedetect=n=-60dB:d={FROZEN}"] if see else []),
           *(["-map", "0:a:0", "-af", "ebur128=peak=true:framelog=info"] if hear else []), "-f", "null", "-"]
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", creationflags=studio.NO_WINDOW, timeout=1800)
    log = r.stderr
    out["broken"] = bool(r.returncode) or "Error while decoding" in log
    out["black"] = [(float(a), float(b)) for a, b in re.findall(r"black_start:([\d.]+) black_end:([\d.]+)", log)]
    begin, stop = [float(x) for x in re.findall(r"freeze_start: ([\d.]+)", log)], [float(x) for x in re.findall(r"freeze_end: ([\d.]+)", log)]
    out["frozen"] = [(a, stop[i] if i < len(stop) else p["duration"]) for i, a in enumerate(begin)]
    for t, ch in re.findall(r"t:\s*([\d.]+).*?FTPK:((?:\s+-?(?:[\d.]+|inf))+)\s+dBFS", log):
        top = max((float(x) for x in ch.split()), default=-99.0)
        if top > LOUD:
            at = float(t)
            if out["loud"] and at - out["loud"][-1][1] < 0.6:
                out["loud"][-1] = (out["loud"][-1][0], at, max(top, out["loud"][-1][2]))
            else:
                out["loud"].append((max(0.0, at - 0.1), at, top))
    lufs, peak = re.findall(r"I:\s+(-?[\d.]+) LUFS\s+Threshold", log), re.findall(r"Peak:\s+(-?[\d.]+) dBFS", log)
    out |= {"lufs": float(lufs[-1]) if lufs else None, "peak": float(peak[-1]) if peak else None}
    return out


def _source(c: dict, start: float, a: float, b: float, what: str) -> bool:
    """Whether the clip's own file is black, or stands still, in the same place."""
    v = c.get("speed") or 1
    at, d = c["in"] + max(0.0, a - start) * v, max(0.2, (b - a) * v)
    f = f"blackdetect=d={min(BLACK, d * 0.8):.2f}:pix_th=0.06" if what == "black" else f"freezedetect=n=-55dB:d={min(FROZEN, d) * 0.7:.2f}"
    try:
        r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-ss", f"{at:.3f}", "-t", f"{min(d, 60):.3f}", "-i", str(studio.media_path(c["media"])), "-an", "-vf", f"scale=320:-2,{f}", "-f", "null", "-"],
                           capture_output=True, text=True, encoding="utf-8", errors="replace", creationflags=studio.NO_WINDOW, timeout=120)
    except (subprocess.TimeoutExpired, studio.Problem):
        return False
    return ("black_start" if what == "black" else "freeze_start") in r.stderr


def _meant(pr: dict) -> list[tuple]:
    """Stretches that are dark on purpose: fades, changes through black, black clips, and titles on the bare background."""
    m, out, st = studio.media(), [], studio.clip_starts(pr["clips"])
    end = 0.0
    for s, c in zip(st, pr["clips"]):
        end = s + (c["out"] - c["in"]) / (c.get("speed") or 1)
        if str((m.get(c["media"]) or {}).get("name", "")).endswith("Black leader.png"):
            out.append((s, end))
        out += [(s, s + c["fadeIn"])] if c.get("fadeIn") else []
        out += [(end - c["fadeOut"], end)] if c.get("fadeOut") else []
        t = c.get("trans") or {}
        if t.get("kind") and re.search("black|dark|dip", str(t["kind"])):
            d = float(t.get("dur") or 0.5)
            out.append((s - d, s + d))
    out += [(x["start"], x["start"] + x["dur"]) for x in pr["texts"] if not x.get("off") and (x["start"] >= end - 0.05 or not pr["clips"])]
    return out


def _left(a: float, b: float, l: list[tuple]) -> float:
    """How many seconds of a..b lie outside of these stretches."""
    left = b - a
    for x, y in sorted(l):
        x, y = max(a, x), min(b, y)
        if y > x:
            left -= y - x
            a = max(a, y)
    return left


def rendered(pr: dict, m: dict, rng: list | None = None, alpha: bool = False) -> list[dict]:
    """The places of a rendered film that somebody should look at. `m` is what measure() found, `rng` the part that was exported."""
    from . import scenes
    lib, off, out = studio.media(), (rng or [0])[0], []
    st, drawn = studio.clip_starts(pr["clips"]), {x.get("media") for x in scenes.every()}
    ends = [s + (c["out"] - c["in"]) / (c.get("speed") or 1) for s, c in zip(st, pr["clips"])]

    def under(t: float):
        return next(((s, e, c) for s, e, c in zip(st, ends, pr["clips"]) if s - 0.02 <= t < e), None)

    dark = _meant(pr)
    for a, b in [] if alpha else m["black"]:
        a, b = a + off, b + off
        if _left(a, b, dark) <= BLACK:
            continue
        hit = under((a + b) / 2)
        s, e, c = hit or (0, 0, None)
        if c and c["media"] in drawn and b - a < 1.5 and (a < s + 0.1 or b > e - 0.1):
            continue  # a scene that comes out of the dark
        own = bool(c) and not c.get("off") and (lib.get(c["media"]) or {}).get("kind") == "video" and _source(c, s, a, b, "black")
        if own and b >= studio.duration(pr) - 0.1:
            continue  # the film ends with a shot that goes dark by itself
        why = "There is no clip here." if not c else "The clip is switched off." if c.get("off") else "The clip itself is black here." if own else "The clip has a picture here, so something lies over it or makes it dark."
        out.append(_row(a, b - a, "black", f"The picture is black for {b - a:.2f} s. {why}", "Cut it out, or put a clip here." if own or not c or c.get("off") else "Look at its fade, its color and what lies over it.", c and c["id"]))
    for a, b in [] if alpha else m["frozen"]:
        a, b = a + off, b + off
        if _left(a, b, [(x + off, y + off) for x, y in m["black"]]) < FROZEN * 0.8:
            continue
        s, e, c = under((a + b) / 2) or (0, 0, None)
        still = any(o["start"] <= a + 0.1 and o["start"] + o["dur"] >= b - 0.1 and (o.get("w") or 0) >= 0.9 and (lib.get(o["media"]) or {}).get("kind") == "image" for o in pr["overlays"] if not o.get("off"))
        if not c or c.get("off") or still or c["media"] in drawn or (lib.get(c["media"]) or {}).get("kind") != "video" or _source(c, s, max(a, s), min(b, e), "still"):
            continue
        out.append(_row(a, b - a, "frozen", f"The picture stands still for {b - a:.1f} s, while its clip moves.", "Export this part again. If it stays, look at the speed and the effects of the clip.", c["id"]))
    for a, b, top in m["loud"]:
        a, b = a + off, b + off
        ids = [x["id"] for x in pr["audio"] if not x.get("off") and x["start"] < b and x["start"] + x["out"] - x["in"] > a]
        out.append(_row(a, b - a, "loud", f"The sound is too loud: its peak is {top:+.1f} dB, and may crackle.", "Lower what is loud here, or give the film a loudness (-14 LUFS).", *ids[:4]))
    return out


def report(pr: dict, f: Path, rng: list | None = None, alpha: bool = False, texts: list | None = None) -> dict:
    """The whole check of one rendered file: {"problems": [...], "took": seconds}. It never fails: a file that cannot be measured says so."""
    try:
        return _report(pr, f, rng, alpha, texts)
    except Exception as e:
        return {"problems": texts or [], "not_checked": str(e)[:200] or type(e).__name__}


def _report(pr: dict, f: Path, rng: list | None, alpha: bool, texts: list | None) -> dict:
    began = time.time()
    if f.is_dir() or f.suffix.lower() in STILL:
        return {"problems": sorted(texts or [], key=lambda x: x["t"])[:MOST], "only": "captions", "took": 0}
    m = measure(f)
    rows = [*(texts or []), *rendered(pr, m, rng, alpha)]
    if m["broken"]:
        rows.append(_row(0, 0, "file", "The file could not be read to its end.", "Export it again."))
    rows.sort(key=lambda x: x["t"])
    return {"problems": rows[:MOST], **({"more": len(rows) - MOST} if len(rows) > MOST else {}), "lufs": m["lufs"], "peak": m["peak"], "took": round(time.time() - began, 1)}
