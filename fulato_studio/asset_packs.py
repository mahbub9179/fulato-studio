"""Free asset packs for the video editor, added only when the person asks.

Sticker packs are downloaded from a pinned commit (see asset_packs.json) and every file is checked
against its SHA-256 before it is kept. The sound pack is made on this PC with FFmpeg from our own
recipes, and the music packs are composed here by music_gen.py, so they need no download. Nothing here runs until someone presses Download or Make.
"""
from __future__ import annotations

import os
import hashlib
import json
import subprocess
import threading
import urllib.request
from pathlib import Path

from . import studio
from .studio import NO_WINDOW, Problem

PACKS = studio.DATA / "packs"
CATALOG = json.loads(Path(__file__).with_name("asset_packs.json").read_text(encoding="utf-8"))
_lock = threading.Lock()

# Original sound effects, synthesised here (no samples from anyone else). name -> (seconds, ffmpeg lavfi source)
SFX = {
    "Pop": (0.25, "aevalsrc='0.8*sin(2*PI*(380+1300*exp(-t*28))*t)*exp(-t*22)':d=0.25"),
    "Click": (0.08, "aevalsrc='0.9*(random(0)*2-1)*exp(-t*260)+0.4*sin(2*PI*2200*t)*exp(-t*120)':d=0.08"),
    "Ding": (1.6, "aevalsrc='0.55*sin(2*PI*1318.5*t)*exp(-t*3.5)+0.25*sin(2*PI*2637*t)*exp(-t*6)+0.1*sin(2*PI*3955*t)*exp(-t*9)':d=1.6"),
    "Success": (1.2, "aevalsrc='0.5*sin(2*PI*783.99*t)*exp(-t*6)*lt(t,0.14)+0.5*sin(2*PI*1046.5*(t-0.14))*exp(-(t-0.14)*3.5)*gte(t,0.14)':d=1.2"),
    "Error": (0.5, "aevalsrc='0.35*sgn(sin(2*PI*150*t))*exp(-t*4)+0.2*sin(2*PI*110*t)*exp(-t*4)':d=0.5"),
    "Whoosh": (0.9, "anoisesrc=d=0.9:c=pink:a=0.8,highpass=f=250,lowpass=f=3500,afade=t=in:d=0.4:curve=exp,afade=t=out:st=0.45:d=0.45"),
    "Swipe": (0.35, "anoisesrc=d=0.35:c=white:a=0.6,bandpass=f=3000:width_type=o:w=1.5,afade=t=in:d=0.12,afade=t=out:st=0.15:d=0.2"),
    "Rise": (1.4, "aevalsrc='0.45*sin(2*PI*(180*t+380*t*t))*min(1,t*3)*(1-0.4*t/1.4)':d=1.4"),
    "Drop": (0.9, "aevalsrc='0.55*sin(2*PI*(900*t-380*t*t))*exp(-t*2.5)':d=0.9"),
    "Boom": (1.8, "aevalsrc='0.9*sin(2*PI*(42+70*exp(-t*9))*t)*exp(-t*2.2)':d=1.8"),
    "Impact": (0.7, "aevalsrc='0.8*sin(2*PI*(70+120*exp(-t*20))*t)*exp(-t*6)+0.5*(random(0)*2-1)*exp(-t*35)':d=0.7"),
    "Tick tock": (2.0, "aevalsrc='0.7*(random(0)*2-1)*exp(-mod(t,0.5)*400)*(1-0.4*lt(mod(t,1),0.5))':d=2"),
    "Bubble": (0.3, "aevalsrc='0.6*sin(2*PI*(500+2500*t)*t)*exp(-t*14)':d=0.3"),
    "Boing": (0.8, "aevalsrc='0.6*sin(2*PI*(220+120*sin(2*PI*9*t)*exp(-t*3))*t)*exp(-t*4)':d=0.8"),
    "Laser": (0.45, "aevalsrc='0.5*sgn(sin(2*PI*(1800*t-1500*t*t)))*exp(-t*6)':d=0.45"),
    "Coin": (0.6, "aevalsrc='0.45*sgn(sin(2*PI*988*t))*lt(t,0.08)+0.45*sgn(sin(2*PI*1319*t))*gte(t,0.08)*exp(-(t-0.08)*7)':d=0.6"),
    "Level up": (1.0, "aevalsrc='0.4*sgn(sin(2*PI*(523*lt(t,0.12)+659*gte(t,0.12)*lt(t,0.24)+784*gte(t,0.24)*lt(t,0.36)+1047*gte(t,0.36))*t))*exp(-max(0,t-0.36)*4)':d=1"),
    "Notification": (0.7, "aevalsrc='0.5*sin(2*PI*880*t)*exp(-t*9)*lt(t,0.16)+0.5*sin(2*PI*1175*(t-0.16))*exp(-(t-0.16)*6)*gte(t,0.16)':d=0.7"),
    "Camera shutter": (0.25, "aevalsrc='0.8*(random(0)*2-1)*(exp(-t*90)+0.7*exp(-max(0,t-0.09)*110)*gte(t,0.09))':d=0.25"),
    "Typing": (2.0, "aevalsrc='0.6*(random(0)*2-1)*exp(-mod(t,0.13+0.04*sin(t*31))*300)':d=2"),
    "Heartbeat": (2.0, "aevalsrc='0.9*sin(2*PI*55*t)*(exp(-mod(t,1)*18)+0.7*exp(-max(0,mod(t,1)-0.22)*18)*gte(mod(t,1),0.22))':d=2"),
    "Glitch": (0.6, "aevalsrc='0.5*sgn(sin(2*PI*(200+1800*floor(random(0)*4)/4)*t))*lt(mod(t,0.07),0.045)':d=0.6"),
    "Swoosh up": (0.7, "anoisesrc=d=0.7:c=pink:a=0.8,bandpass=f=1500:width_type=o:w=2,afade=t=in:d=0.55:curve=exp,afade=t=out:st=0.55:d=0.15,volume=3"),
    "Swoosh down": (0.7, "anoisesrc=d=0.7:c=brown:a=0.9,lowpass=f=2200,afade=t=in:d=0.08,afade=t=out:st=0.1:d=0.6:curve=exp"),
    "Riser": (3.0, "aevalsrc='0.35*sin(2*PI*(120*t+60*t*t*t))*t/3+0.15*(random(0)*2-1)*t/3':d=3"),
    "Sub drop": (1.5, "aevalsrc='0.95*sin(2*PI*(90*t-25*t*t))*exp(-t*1.6)':d=1.5"),
    "Applause": (3.0, "anoisesrc=d=3:c=pink:a=0.7,bandpass=f=2500:width_type=o:w=3,tremolo=f=13:d=0.6,afade=t=in:d=0.4,afade=t=out:st=2:d=1,volume=3"),
    "Wind": (4.0, "anoisesrc=d=4:c=brown:a=0.8,lowpass=f=900,tremolo=f=0.4:d=0.6,afade=t=in:d=1,afade=t=out:st=3:d=1"),
    "Rain": (4.0, "anoisesrc=d=4:c=pink:a=0.5,highpass=f=800,lowpass=f=8000,afade=t=in:d=0.5,afade=t=out:st=3.5:d=0.5,volume=3"),
    "Clock bell": (2.5, "aevalsrc='0.4*sin(2*PI*523*t)*exp(-t*1.5)+0.25*sin(2*PI*1443*t)*exp(-t*2.5)+0.15*sin(2*PI*2826*t)*exp(-t*4)':d=2.5"),
    "Drum roll": (2.0, "aevalsrc='0.6*(random(0)*2-1)*exp(-mod(t,0.045)*90)*min(1,t*1.5)':d=2"),
    "Ta-da": (1.6, "aevalsrc='0.3*(sin(2*PI*523*t)+sin(2*PI*659*t)+sin(2*PI*784*t))*(lt(t,0.15)*exp(-t*12)+gte(t,0.25)*exp(-max(0,t-0.25)*2))':d=1.6"),
}
MUSIC_PREFIX = "music-"  # one pack per mood, made on this PC by music_gen.py
SFX_PACK = "made-sounds"
SFX_PREFIX = "sfx-"  # more sound categories, made on this PC by sfx_gen.py


def _slug(n: str) -> str:
    return n.lower().replace(" ", "-")


def _items(pid: str) -> list[dict]:
    if pid == SFX_PACK:
        return [{"name": n, "file": f"{_slug(n)}.m4a", "dur": v[0]} for n, v in SFX.items()]
    if pid.startswith(SFX_PREFIX):
        from .sfx_gen import CATS
        cat = CATS.get(pid[len(SFX_PREFIX):])
        if not cat:
            raise Problem("Pack not found.")
        return [{"name": n, "file": f"{_slug(n)}.m4a", "sfx": v, "dur": v[0]} for n, v in cat[1].items()]
    if pid.startswith(MUSIC_PREFIX):
        from .music_gen import MOODS
        mood = MOODS.get(pid[len(MUSIC_PREFIX):])
        if not mood:
            raise Problem("Pack not found.")
        return [{"name": n, "file": f"{_slug(n)}.m4a", "spec": spec} for n, spec in mood[1]]
    p = CATALOG.get(pid)
    if not isinstance(p, dict):
        raise Problem("Pack not found.")
    return [{"name": f["name"], "file": f["name"].lower().replace(" ", "-") + ".png", "src": f} for f in p["files"]]


def catalog() -> list[dict]:
    out = []
    packs = [(SFX_PACK, {"name": "Basics", "kind": "sounds", "licence": "Free to use", "credit": "Original sounds made by Fulato"})]
    from .sfx_gen import CATS
    packs += [(SFX_PREFIX + k, {"name": label, "kind": "sounds", "licence": "Free to use",
                                "credit": "Original sounds made by Fulato"}) for k, (label, _) in CATS.items()]
    from .music_gen import MOODS
    packs += [(MUSIC_PREFIX + k, {"name": label, "kind": "music", "licence": "Free to use",
                                  "credit": "Original music made by Fulato"}) for k, (label, _) in MOODS.items()]
    packs += [(k, v) for k, v in CATALOG.items() if not k.startswith("_")]
    for pid, p in packs:
        items = _items(pid)
        try:  # one look at the folder instead of one per file: the list has over 700 items
            there = set(os.listdir(PACKS / pid))
        except OSError:
            there = set()
        have = [it for it in items if it["file"] in there]
        out.append({"id": pid, "name": p["name"], "kind": p["kind"], "licence": p["licence"], "credit": p["credit"],
                    "count": len(items), "installed": len(have) == len(items),
                    "size": sum(it["src"]["bytes"] for it in items if "src" in it),
                    "items": [{k: it[k] for k in ("name", "file", "dur") if k in it} for it in have]})
    return out


def install(pid: str) -> dict:
    """Download (or make) every file of a pack. A file that does not match its checksum is not kept."""
    items = _items(pid)
    folder = PACKS / pid
    with _lock:
        folder.mkdir(parents=True, exist_ok=True)
        for it in items:
            dest = folder / it["file"]
            if dest.exists():
                continue
            tmp = dest.with_name(dest.name + ".part")
            if "spec" in it:  # music: compose with numpy, then encode like the sounds
                from . import music_gen
                wav = dest.with_name(dest.stem + ".wav")
                try:
                    music_gen.render(it["spec"], wav)
                    r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(wav), "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-ar", "48000",
                                        "-c:a", "aac", "-b:a", "192k", "-f", "mp4", str(tmp)],
                                       capture_output=True, text=True, creationflags=NO_WINDOW, timeout=120)
                finally:
                    wav.unlink(missing_ok=True)
                if r.returncode or not tmp.exists():
                    tmp.unlink(missing_ok=True)
                    raise Problem(f"Could not make “{it['name']}”: {r.stderr.strip()[-160:]}")
            elif pid == SFX_PACK or "sfx" in it:
                dur, src = it["sfx"] if "sfx" in it else SFX[it["name"]]
                r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", src, "-t", str(dur), "-ac", "2", "-ar", "48000",
                                    "-af", "alimiter=limit=0.9", "-c:a", "aac", "-b:a", "160k", "-f", "mp4", str(tmp)],
                                   capture_output=True, text=True, creationflags=NO_WINDOW, timeout=60)
                if r.returncode or not tmp.exists():
                    tmp.unlink(missing_ok=True)
                    raise Problem(f"Could not make “{it['name']}”: {r.stderr.strip()[-160:]}")
            else:
                f = it["src"]
                if not f["url"].startswith("https://raw.githubusercontent.com/microsoft/fluentui-emoji/"):
                    raise Problem("This pack points somewhere unexpected.")
                try:
                    with urllib.request.urlopen(urllib.request.Request(f["url"], headers={"User-Agent": "fulato-editor"}), timeout=30) as res:
                        data = res.read(5 * 1024 ** 2)
                except Exception as e:
                    raise Problem(f"Download failed ({it['name']}). Check the internet connection. {e}")
                if hashlib.sha256(data).hexdigest() != f["sha256"]:
                    raise Problem(f"“{it['name']}” did not match its checksum, so it was not kept.")
                tmp.write_bytes(data)
            tmp.replace(dest)
        if pid != SFX_PACK and not pid.startswith((MUSIC_PREFIX, SFX_PREFIX)):  # keep the licence next to the files it covers
            (folder / "LICENSE.txt").write_text(CATALOG.get("_licence_text", ""), encoding="utf-8")
    return next(p for p in catalog() if p["id"] == pid)


def remove(pid: str) -> dict:
    """Delete a pack's files, except ones already added to someone's media (projects keep working)."""
    _items(pid)
    used = {it["path"] for it in studio.media().values()}
    with _lock:
        for f in (PACKS / pid).glob("*"):
            if str(f) not in used:
                f.unlink(missing_ok=True)
    return next(p for p in catalog() if p["id"] == pid)


def item_path(pid: str, file: str) -> Path | None:
    """A downloaded pack file, only by its listed name (never a free path)."""
    try:
        name = next((it["file"] for it in _items(pid) if it["file"] == file), None)
    except Problem:
        return None
    if not name:
        return None
    root = os.path.realpath(PACKS)
    f = os.path.realpath(os.path.join(root, pid, name))
    if not f.startswith(root + os.sep):  # never outside the packs folder
        return None
    return Path(f) if os.path.isfile(f) else None


def use(pid: str, file: str, uid: str) -> dict:
    """Add one pack item to this person's media so it can go on the timeline."""
    if file not in {it["file"] for it in _items(pid)}:
        raise Problem("Item not found.")
    path = PACKS / pid / file
    if not path.exists():
        raise Problem("Download the pack first.")
    return studio.add_media(path, uid)
