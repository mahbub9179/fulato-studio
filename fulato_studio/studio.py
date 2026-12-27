
"""Video Studio editor: projects edited by hand on a timeline, exported with the studio's own render engine.

A project is JSON in data/studio/projects: one main video track (clips play one after another), text items and
audio items placed on the timeline. Export writes the film as a web page (<video>, <audio>, text that moves with motion.js)
and engine/ draws it picture by picture (a headless browser and FFmpeg on this PC, GPU encoding).
Source files are never changed: they are linked (or copied) into the render folder, and every export is a new file
in Videos\\Edited.
"""
from __future__ import annotations

import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path

from . import studio_gfx, studio_mix
from .config import DATA as HOME
from .config import ROOT

DATA = HOME / "studio"
DERIVED = DATA / "derived"  # reversed / stabilised copies and still frames
KEYED = DATA / "keyed"  # green-screen versions of overlay videos, made once
PROJECTS = DATA / "projects"
RENDERS = DATA / "render"
HISTORY = DATA / "history"  # earlier versions of each project, taken from the autosaves
HISTORY_GAP = 120  # seconds between two kept versions while editing
HISTORY_KEEP = 40
TRASH_DAYS = 30  # a project in the trash is deleted for good after this many days
TEMPLATES = Path(__file__).with_name("studio_templates.json")
TPL_DIR = DATA / "templates"  # the generated template backgrounds
PROXIES = DATA / "proxies"  # small copies of big videos (over 1920 px), for smooth editing; export always uses the original
THUMBS = DATA / "thumbs"
MEDIA = DATA / "media.json"
OUT_DIR = Path(os.environ.get("FULATO_STUDIO_OUT") or Path.home() / "Videos" / "Edited")
MOTION_JS = Path(__file__).with_name("motion.js")  # our own timelines
NO_WINDOW = 0x08000000 if os.name == "nt" else 0

VIDEO_EXT = {".mp4", ".mov", ".m4v", ".mkv", ".webm", ".avi"}
AUDIO_EXT = {".mp3", ".m4a", ".wav", ".aac", ".ogg", ".flac", ".opus"}
IMAGE_EXT = {".jpg", ".jpeg", ".png", ".webp", ".gif"}
SIZES = {"9:16": (1080, 1920), "16:9": (1920, 1080), "1:1": (1080, 1080), "4:5": (1080, 1350)}
# the fonts of Windows first, then the ones that come with the studio ("FS …"), so that a title is as heavy on a Mac or on Linux
FONTS = {"sans": "'Segoe UI', 'Nirmala UI', 'FS Inter', 'FS Sans Bengali', Arial, sans-serif", "bold": "'Arial Black', 'Segoe UI', 'Nirmala UI', 'FS Inter', 'FS Sans Bengali', sans-serif",
         "serif": "Georgia, 'Times New Roman', 'Nirmala UI', 'FS Serif', serif", "mono": "Consolas, 'Courier New', monospace",
         "bangla": "'Nirmala UI', 'Vrinda', 'Segoe UI', 'FS Sans Bengali', 'FS Inter', sans-serif"}


# text motion shared with the preview (app/src/edit/model.tsx reads the same file): in / out / loop
MOTION = json.loads((Path(__file__).with_name("motion.json")).read_text(encoding="utf-8"))
TRANSX = {k: v for k, v in json.loads((Path(__file__).with_name("transitions.json")).read_text(encoding="utf-8")).items() if not k.startswith("_")}
ANIMS = ("none", "words", "letters", *MOTION["in"])
OUTS = ("none", *MOTION["out"])
# how each word comes in when captions go word by word (WORD_MOVES in app/src/edit/motion.tsx): seconds, ease, from-state
WORD_MOVES = {"none": (0, "none", {}), "pop": (0.2, "back.out(2)", {"o": 0, "s": 0.6}), "bounce": (0.35, "bounce.out", {"o": 0, "y": -40}),
              "rise": (0.25, "power3.out", {"o": 0, "y": 30}), "fade": (0.2, "power1.out", {"o": 0}), "slam": (0.2, "power4.out", {"o": 0, "s": 2.2})}
LOOPS = ("none", *MOTION["loop"])
MAX_ITEMS = 10000  # clips, texts, sounds, overlays: each kind
# picture effects shared with the preview: CSS filters, SVG filters, layers on top and camera moves
_EFX_ALL = json.loads((Path(__file__).with_name("effects.json")).read_text(encoding="utf-8"))
EFX = {k: v for k, v in _EFX_ALL.items() if not k.startswith("_")}
EFX_SVG = _EFX_ALL["_svg"]
LOOKS = json.loads((Path(__file__).with_name("looks.json")).read_text(encoding="utf-8"))
PRESETS = tuple(k for k in LOOKS if not k.startswith("_"))  # the looks, by name
ADJUST = {"exposure": (-2, 2), "contrast": (-1, 1), "highlights": (-1, 1), "shadows": (-1, 1), "temperature": (-1, 1),
          "tint": (-1, 1), "vibrance": (-1, 1), "saturation": (-1, 1), "whites": (-1, 1), "blacks": (-1, 1)}
DETAILS = {"vignette": (0, 1), "grain": (0, 1), "vignetteMidpoint": (0, 1), "vignetteRoundness": (-1, 1), "vignetteFeather": (0, 1),
           "grainSize": (0, 1), "grainRoughness": (0, 1)}
EFFECTS = {"blur": (0, 1), "pixelate": (0, 1), "bloom": (0, 3)}
MOTIONS = ("none", "zoom-in", "zoom-out", "pan-left", "pan-right")
FILTERS = {k: v for k, v in json.loads((Path(__file__).with_name("filters.json")).read_text(encoding="utf-8")).items()
           if not k.startswith("_")}  # Fulato filter recipes, shared with the editor preview
BLENDS = ("normal", "multiply", "screen", "overlay", "plus-lighter", "lighten", "darken", "soft-light", "hard-light", "color-dodge", "color-burn", "difference", "exclusion", "luminosity")
KF_PROPS = {"s": (0.1, 4), "x": (-1, 1), "y": (-1, 1), "r": (-360, 360), "op": (0, 1), "fx": (0, 1), "fy": (0, 1)}  # fx, fy: which part of the picture is seen
TRANS = ("none", "fade", "black", "white", "slide-left", "slide-up", "zoom", "wipe", "slide-right", "slide-down", "wipe-right", "wipe-up", "wipe-down", "split-v", "split-h", "iris", "diagonal", "zoom-out", "spin", "blur", "drop", "pop", "whip-left", "whip-right", "box", "corner", "diamond", "flip", "turn", "zoom-blur", "glitch", "swirl", "stretch", "tilt", "bounce", *TRANSX)
TRANS_TWEENS = {  # extra transitions: motion from / to / ease on the incoming clip (same as transStyle in app/src/edit/stage.tsx)
    "slide-right": ('{xPercent:-100}', '{xPercent:0}', "power3.inOut"),
    "slide-down": ('{yPercent:-100}', '{yPercent:0}', "power3.inOut"),
    "wipe-right": ('{clipPath:"inset(0% 0% 0% 100%)"}', '{clipPath:"inset(0% 0% 0% 0%)"}', "power2.inOut"),
    "wipe-up": ('{clipPath:"inset(100% 0% 0% 0%)"}', '{clipPath:"inset(0% 0% 0% 0%)"}', "power2.inOut"),
    "wipe-down": ('{clipPath:"inset(0% 0% 100% 0%)"}', '{clipPath:"inset(0% 0% 0% 0%)"}', "power2.inOut"),
    "split-v": ('{clipPath:"inset(0% 50% 0% 50%)"}', '{clipPath:"inset(0% 0% 0% 0%)"}', "power2.inOut"),
    "split-h": ('{clipPath:"inset(50% 0% 50% 0%)"}', '{clipPath:"inset(0% 0% 0% 0%)"}', "power2.inOut"),
    "iris": ('{clipPath:"circle(0% at 50% 50%)"}', '{clipPath:"circle(75% at 50% 50%)"}', "power2.inOut"),
    "diagonal": ('{clipPath:"polygon(0% 0%, 0% 0%, 0% 0%)"}', '{clipPath:"polygon(0% 0%, 200% 0%, 0% 200%)"}', "power2.inOut"),
    "zoom-out": ('{opacity:0,scale:0.6}', '{opacity:1,scale:1}', "power3.out"),
    "spin": ('{opacity:0,rotation:-90,scale:0.5}', '{opacity:1,rotation:0,scale:1}', "power3.out"),
    "blur": ('{opacity:0,filter:"blur(24px)"}', '{opacity:1,filter:"blur(0px)"}', "power3.out"),
    "drop": ('{yPercent:-100}', '{yPercent:0}', "bounce.out"),
    "pop": ('{opacity:0,scale:0.3}', '{opacity:1,scale:1}', "back.out(1.7)"),
    "whip-left": ('{xPercent:100,filter:"blur(16px)"}', '{xPercent:0,filter:"blur(0px)"}', "power4.out"),
    "whip-right": ('{xPercent:-100,filter:"blur(16px)"}', '{xPercent:0,filter:"blur(0px)"}', "power4.out"),
    "box": ('{clipPath:"inset(50% 50% 50% 50%)"}', '{clipPath:"inset(0% 0% 0% 0%)"}', "power2.inOut"),
    "corner": ('{clipPath:"circle(0% at 0% 0%)"}', '{clipPath:"circle(150% at 0% 0%)"}', "power2.inOut"),
    "diamond": ('{clipPath:"polygon(50% 50%, 50% 50%, 50% 50%, 50% 50%)"}', '{clipPath:"polygon(50% -50%, 150% 50%, 50% 150%, -50% 50%)"}', "power2.inOut"),
    "flip": ('{rotationY:-90,opacity:0,transformPerspective:900}', '{rotationY:0,opacity:1,transformPerspective:900}', "power3.out"),
    "turn": ('{rotationY:-70,xPercent:60,opacity:0,transformPerspective:900}', '{rotationY:0,xPercent:0,opacity:1,transformPerspective:900}', "power3.out"),
    "zoom-blur": ('{scale:1.6,opacity:0,filter:"blur(22px)"}', '{scale:1,opacity:1,filter:"blur(0px)"}', "expo.out"),
    "glitch": ('{xPercent:-12,skewX:25,opacity:0}', '{xPercent:0,skewX:0,opacity:1}', "steps(6)"),
    "swirl": ('{rotation:-200,scale:0.1,opacity:0}', '{rotation:0,scale:1,opacity:1}', "power3.out"),
    "stretch": ('{scaleX:0.02}', '{scaleX:1}', "expo.out"),
    "tilt": ('{yPercent:100,rotation:12}', '{yPercent:0,rotation:0}', "power3.out"),
    "bounce": ('{yPercent:-100}', '{yPercent:0}', "elastic.out(1,0.5)"),
}
OVERLAP = ("fade", "slide-left", "slide-up", "zoom", "wipe", *TRANS_TWEENS, *TRANSX)  # these play both clips at once

_lock = threading.RLock()
_hub = None
_renders: dict[str, subprocess.Popen] = {}
_queues: dict[str, list] = {}
_stopped: set = set()  # exports the user cancelled (taskkill ends them with code 1, not -9)  # project id -> exports waiting to start after the running one (export_versions)


class Problem(Exception):
    pass


def exporting() -> bool:
    return any((_read(p) or {}).get("export", {}).get("status") == "running" for p in PROJECTS.glob("*.json"))


def start(hub) -> None:
    global _hub
    _hub = hub
    for p in PROJECTS.glob("*.json"):  # an export that was running when the app closed
        pr = _read(p)
        if pr and pr.get("export", {}).get("status") == "running":
            pr["export"].update(status="error", error="Stopped when the app closed. Export again.")
            _write(p, pr)
        if pr and pr.get("trashed") and time.time() - pr["trashed"] > TRASH_DAYS * 86400:  # the trash empties itself
            try:
                delete(pr["id"], pr.get("owner", ""), True)
            except Exception:
                pass


def _read(p: Path, default=None):
    for i in range(20):
        try:
            return json.loads(p.read_text(encoding="utf-8"))
        except PermissionError:  # being swapped by a save this instant
            time.sleep(0.05)
        except Exception:
            return default
    return default


def _write(p: Path, data) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(f".{threading.get_ident()}.tmp")
    with tmp.open("w", encoding="utf-8") as f:
        f.write(json.dumps(data, ensure_ascii=False, indent=1))
        f.flush()
        os.fsync(f.fileno())  # really on the disk before it takes the old one's place: a power cut leaves one of the two, never half a file
    for i in range(40):  # Windows refuses the swap while someone is reading the file; wait a moment
        try:
            os.replace(tmp, p)
            return
        except PermissionError:
            time.sleep(0.05 * (i + 1) ** 0.5)
    tmp.unlink(missing_ok=True)
    raise Problem("Could not save; the file is busy.")


def _emit(pr: dict, **kw) -> None:
    """Studio events go only to the account that owns the project (export runs on a background thread,
    where "the account that is talking" would be the owner of the PC, not the member who exported)."""
    if _hub:
        try:
            _hub.emit("studio", to=pr.get("owner") or "admin", **kw)
        except Exception:
            pass


# ── projects ─────────────────────────────────────────────────────────────────
def _pp(pid: str) -> Path:
    if not re.fullmatch(r"[0-9a-f]{10}", pid or ""):
        raise Problem("Project not found.")
    return PROJECTS / f"{pid}.json"


def projects(uid: str, admin: bool, trash: bool = False) -> list[dict]:
    """The account's projects; with trash=True only the ones in the trash."""
    from . import studio_prod
    out = []
    for p in PROJECTS.glob("*.json"):
        pr = _read(p)
        if pr and (admin or pr.get("owner") == uid) and bool(pr.get("trashed")) == trash:
            shut = studio_prod.locked(pr["id"], uid)
            first = "" if shut else next((c["media"] for c in pr.get("clips", [])), "")
            out.append({k: pr.get(k) for k in ("id", "name", "w", "h", "updated", "created", "export", "trashed", "fam", "fps")}
                       | {"folder": pr.get("folder", "")} | ({"locked": True} if shut else {})
                       | {"duration": duration(pr), "thumb": first, "clips": len(pr.get("clips", []))})
    return sorted(out, key=lambda x: -(x["updated"] or 0))


# ── storage: what each project takes on this PC, and clearing what can be made again ──
CLEAN_DIR = DATA / "clean"  # cleaned / voiced / ducked sound copies (studio_ai.CLEAN)


def _size(p: Path) -> int:
    try:
        if p.is_file():
            return p.stat().st_size
        return sum(f.stat().st_size for f in p.rglob("*") if f.is_file()) if p.is_dir() else 0
    except OSError:
        return 0


def _media_cache(mid: str, proxies: bool) -> list[Path]:
    """Files made from one media item that are made again when needed."""
    out = [*CLEAN_DIR.glob(f"{mid}.*"), THUMBS / f"{mid}.jpg"]
    if proxies and mid not in _proxy_busy:
        out.append(proxy_file(mid))
    return [p for p in out if p.is_file()]


def storage(pid: str, uid: str, admin: bool) -> dict:
    """Bytes for one project: its edit and history, cache (made again when needed), copies the editor made,
    the original files it uses (never removed here) and its latest export."""
    pr = get(pid, uid, admin)
    m = media()
    mids = [x for x in _used(pr) if x in m]
    made = sum(_size(Path(m[x]["path"])) for x in mids if Path(m[x]["path"]).is_relative_to(DERIVED))
    orig = sum(_size(Path(m[x]["path"])) for x in mids if not Path(m[x]["path"]).is_relative_to(DERIVED))
    cache = _size(RENDERS / pid) + _size(DATA / "chunks" / pid) + sum(_size(f) for x in mids for f in _media_cache(x, True))
    out = Path((pr.get("export") or {}).get("output") or "")
    return {"edit": _size(_pp(pid)) + _size(HISTORY / pid), "cache": cache, "made": made, "originals": orig,
            "export": _size(out) if str(out) not in ("", ".") else 0}


def storage_all(uid: str, admin: bool) -> dict:
    """Every project of this account (trash included), and the cache this account can clear."""
    per = {p["id"]: storage(p["id"], uid, admin) for p in projects(uid, admin) + projects(uid, admin, True)}
    files = {f for x in _own_media(uid, admin) for f in _media_cache(x, False)}  # a file two projects share counts once
    return {"projects": per, "cache": sum(_size(RENDERS / p) + _size(DATA / "chunks" / p) for p in per) + sum(_size(f) for f in files),
            "proxies": sum(_size(proxy_file(x)) for x in _own_media(uid, admin)), "packs": _size(DATA / "packs") if admin else 0}


def _own_media(uid: str, admin: bool) -> set:
    m = media()
    own = {k for k, v in m.items() if admin or v.get("owner") == uid}
    for p in projects(uid, admin) + projects(uid, admin, True):
        own |= _used(_read(_pp(p["id"])) or {})
    return {x for x in own if x in m}


def clear_cache(uid: str, admin: bool, pid: str = "", proxies: bool = False) -> dict:
    """Removes files the editor makes again when needed (render folders, sound copies, thumbnails; proxies if asked)
    for one project or all of this account's. Original files, edits, history, exports and packs are never touched."""
    with _lock:
        if pid:
            pr = get(pid, uid, admin)
            pids, mids = [pid], {x for x in _used(pr) if x in media()}
        else:
            pids = [p["id"] for p in projects(uid, admin) + projects(uid, admin, True)]
            mids = _own_media(uid, admin)
        if any(p in _renders for p in pids):
            raise Problem("Wait for the export to finish first.")
        files = [f for x in mids for f in _media_cache(x, proxies)]
        freed = sum(_size(RENDERS / p) + _size(DATA / "chunks" / p) for p in pids) + sum(_size(f) for f in files)
        stop_previews()
        for p in pids:
            shutil.rmtree(RENDERS / p, ignore_errors=True)
            shutil.rmtree(DATA / "chunks" / p, ignore_errors=True)
        for f in files:
            try:
                f.unlink()
            except OSError:
                freed -= _size(f)  # in use right now: left for next time
        if admin and not pid:  # keyed copies are named by their settings, not by owner: only a full clear by the admin
            for f in KEYED.glob("*"):
                if f.is_file():
                    n = _size(f)
                    try:
                        f.unlink()
                        freed += n
                    except OSError:
                        pass
    return {"freed": freed}


def set_meta(pid: str, uid: str, admin: bool, body: dict) -> dict:
    """Rename a project or move it to a folder ("" = no folder) without touching the edit."""
    with _lock:
        pr = get(pid, uid, admin)
        if "name" in body:
            name = " ".join(str(body.get("name") or "").split())[:40]
            if not name:
                raise Problem("Give the project a name.")
            pr["name"] = name
        if "folder" in body:
            pr["folder"] = " ".join(str(body.get("folder") or "").split())[:30]
        _write(_pp(pid), pr)
    return {k: pr.get(k) for k in ("id", "name", "folder")}


def trash(pid: str, uid: str, admin: bool, back: bool = False) -> None:
    """Move a project to the trash (kept TRASH_DAYS days) or bring it back."""
    with _lock:
        pr = _mine(pid, uid, admin)
        if not back and pid in _renders:
            raise Problem("Wait for the export to finish first.")
        if back:
            pr.pop("trashed", None)
        else:
            pr["trashed"] = time.time()
        _write(_pp(pid), pr)


def _mine(pid: str, uid: str, admin: bool) -> dict:
    pr = _read(_pp(pid))
    if not pr or not (admin or pr.get("owner") == uid):
        raise Problem("Project not found.")
    return pr


def get(pid: str, uid: str, admin: bool) -> dict:
    pr = _mine(pid, uid, admin)
    from . import studio_prod
    if studio_prod.locked(pid, uid):
        raise Problem("This project is locked with a password.")
    return pr


def _next_name(uid: str) -> str:
    """A short default name: Fulato 1, Fulato 2, ... (the next number this account has not used)."""
    used = set()
    for p in PROJECTS.glob("*.json"):
        pr = _read(p)
        if pr and pr.get("owner") == uid:
            m = re.fullmatch(r"Fulato (\d+)", str(pr.get("name", "")).strip())
            if m:
                used.add(int(m.group(1)))
    n = 1
    while n in used:
        n += 1
    return f"Fulato {n}"


def templates() -> list[dict]:
    """The project starters shown on the Studio home page."""
    d = _read(TEMPLATES) or {}
    return [{"id": k, **v} for k, v in d.items() if not k.startswith("_") and isinstance(v, dict)]


def _tpl_bg(tid: str, t: dict) -> Path:
    """A template's background: an original two-colour gradient with a soft vignette, made once."""
    w, h = SIZES.get(t.get("aspect"), SIZES["9:16"])
    c0, c1 = (list(t.get("bg") or []) + ["0x111827", "0x334155"])[:2]
    if not all(re.fullmatch(r"0x[0-9a-fA-F]{6}", c) for c in (c0, c1)):
        c0, c1 = "0x111827", "0x334155"
    out = TPL_DIR / f"{tid}-{w}x{h}.png"
    if not out.exists():
        TPL_DIR.mkdir(parents=True, exist_ok=True)
        _ff(["-f", "lavfi", "-i", f"gradients=s={w}x{h}:c0={c0}:c1={c1}:x0=0:y0=0:x1={w}:y1={h}:nb_colors=2,vignette=PI/5",
             "-frames:v", "1"], out, "the template background")
    return out


def create(uid: str, name: str = "", aspect: str = "9:16", mids: list[str] | None = None, from_job: dict | None = None,
           template: str = "") -> dict:
    tpl = next((t for t in templates() if t["id"] == template), None) if template else None
    if template and not tpl:
        raise Problem("That template is not there.")
    if tpl:
        aspect, name = tpl["aspect"], name or tpl["name"]
    w, h = SIZES.get(aspect, SIZES["9:16"])
    pr = {"id": secrets.token_hex(5), "owner": uid, "name": (name or "").strip()[:40] or _next_name(uid), "w": w, "h": h,
          "fps": 30, "bg": "#000000", "clips": [], "texts": [], "audio": [], "overlays": [], "created": time.time(),
          "updated": time.time(), "export": {}, "master": {"lufs": -14.5}}
    if from_job:
        _from_job(pr, from_job)
    for mid in mids or []:
        _append(pr, mid)  # the server passes only ids this account may use (may_use)
    _write(_pp(pr["id"]), pr)
    if tpl:  # background clip + texts, then saved through the same checks as any edit
        dur = float(tpl.get("dur") or 5)
        mid = add_media(_tpl_bg(tpl["id"], tpl), uid)["id"]
        pr["clips"] = [{"id": secrets.token_hex(4), "media": mid, "in": 0, "out": dur, "speed": 1, "volume": 1, "fit": "cover"}]
        pr["texts"] = []
        for t in tpl.get("texts") or []:
            st = float(t.get("start") or 0)
            pr["texts"].append({"x": 0.5, "y": 0.5, "size": 60, "color": "#ffffff", "bg": "", "font": "bold", "anim": "pop", "stroke": True, **t,
                                "id": secrets.token_hex(3), "start": st, "dur": float(t.get("dur") or dur - st)})
        return save(pr["id"], pr, uid, False)
    return pr


def _append(pr: dict, mid: str) -> None:
    it = media().get(mid)
    if not it:
        return
    if it["kind"] == "audio":
        pr["audio"].append({"id": secrets.token_hex(4), "media": mid, "start": 0, "in": 0, "out": it["duration"], "volume": 1})
    else:
        out = it["duration"] if it["kind"] == "video" else 3
        pr["clips"].append({"id": secrets.token_hex(4), "media": mid, "in": 0, "out": out, "speed": 1, "volume": 1, "fit": "cover"})


def _from_job(pr: dict, job: dict) -> None:
    """Open an automatic edit by hand: its cuts become clips of the original, its captions become text items."""
    meta = _read(Path(job["output"]).with_suffix(".json"), {}) or {}
    src = add_media(job["input"], pr["owner"])
    aspect = (job.get("opts") or {}).get("aspect")
    if aspect in SIZES:
        pr["w"], pr["h"] = SIZES[aspect]
    elif src.get("w") and src.get("h"):
        pr["w"], pr["h"] = SIZES["9:16"] if src["h"] > src["w"] else SIZES["16:9"]
    speed = float((meta.get("options") or {}).get("speed") or 1)
    ranges = meta.get("cuts") or [[0, src["duration"]]]
    for a, b in ranges:
        pr["clips"].append({"id": secrets.token_hex(4), "media": src["id"], "in": round(a, 3), "out": round(b, 3),
                            "speed": speed, "volume": 1, "fit": "cover"})
    # captions: 3-word groups on the new (cut) timeline
    starts, acc = [], 0.0
    for a, b in ranges:
        starts.append((a, b, acc))
        acc += (b - a) / speed
    words = []
    for w in meta.get("words") or []:
        for a, b, at in starts:
            if a <= w["s"] < b:
                words.append((at + (w["s"] - a) / speed, at + (min(w["e"], b) - a) / speed, w["w"]))
                break
    groups: list[list] = []
    for w in words:  # up to 3 words, and a new caption after a pause
        if not groups or len(groups[-1]) >= 3 or w[0] - groups[-1][-1][1] > 0.7:
            groups.append([])
        groups[-1].append(w)
    for g in groups:
        pr["texts"].append({"id": secrets.token_hex(4), "text": " ".join(x[2] for x in g).strip(), "start": round(g[0][0], 2),
                            "dur": round(max(0.4, min(g[-1][1] - g[0][0], 1.2 * len(g) + 0.6)), 2), "x": 0.5, "y": 0.78, "size": 64,
                            "color": "#ffffff", "bg": "", "font": "bold", "anim": "pop", "stroke": True, "cap": True})


def overlap(clips: list[dict], i: int) -> float:
    """How long clip i overlaps the one before it (cross transitions)."""
    if i == 0:
        return 0.0
    tr = clips[i].get("trans") or {}
    return float(tr.get("dur", 0)) if tr.get("kind") in OVERLAP else 0.0


def clip_starts(clips: list[dict]) -> list[float]:
    out, t = [], 0.0
    for i, c in enumerate(clips):
        t -= overlap(clips, i)
        out.append(t)
        t += (c["out"] - c["in"]) / c["speed"]
    return out


def duration(pr: dict) -> float:
    cl = pr.get("clips", [])
    st = clip_starts(cl)
    main = (st[-1] + (cl[-1]["out"] - cl[-1]["in"]) / cl[-1]["speed"]) if cl else 0
    ends = [main] + [t["start"] + t["dur"] for t in pr.get("texts", [])] +            [a["start"] + (a["out"] - a["in"]) for a in pr.get("audio", [])] +            [o["start"] + o["dur"] for o in pr.get("overlays", [])]
    return round(max(ends), 3)


def _look(v) -> dict:
    """Keep only the parts of a grade that exist, with legal values."""
    v = v if isinstance(v, dict) else {}
    out: dict = {}
    kind = LOOKS["_old"].get(str(v.get("preset") or ""), v.get("preset"))  # a project of an earlier version has the names of that time
    if kind in PRESETS:
        out["preset"] = kind
        out["intensity"] = _num(v.get("intensity"), 0, 1, 1)
    for group, keys in (("adjust", ADJUST), ("details", DETAILS), ("effects", EFFECTS)):
        g = {k: round(_num((v.get(group) or {}).get(k), lo, hi, 0), 3) for k, (lo, hi) in keys.items()
             if _num((v.get(group) or {}).get(k), lo, hi, 0)}
        if g:
            out[group] = g
    if isinstance(v.get("filter"), str) and v["filter"] in FILTERS:
        out["filter"] = v["filter"]
        out["famt"] = round(_num(v.get("famt"), 0, 1, 1), 3)
    if "intensity" not in out and v.get("intensity") is not None:
        out["intensity"] = _num(v.get("intensity"), 0, 1, 1)
    wheels = {}
    for z in ("shadows", "midtones", "highlights"):
        w = (v.get("wheels") or {}).get(z) if isinstance(v.get("wheels"), dict) else None
        if isinstance(w, dict):
            q = {"hue": round(_num(w.get("hue"), 0, 359.99, 0), 2), "amount": round(_num(w.get("amount"), 0, 1, 0), 3),
                 "level": round(_num(w.get("level"), -1, 1, 0), 3)}
            if q["amount"] or q["level"]:
                wheels[z] = q
    if wheels:
        out["wheels"] = wheels
    curves = {}
    for ch in ("master", "red", "green", "blue"):
        pts = (v.get("curves") or {}).get(ch) if isinstance(v.get("curves"), dict) else None
        if isinstance(pts, list) and 2 <= len(pts) <= 16:
            ok = sorted({round(_num(q[0], 0, 1, 0), 4): round(_num(q[1], 0, 1, 0), 4) for q in pts
                         if isinstance(q, (list, tuple)) and len(q) == 2}.items())
            if len(ok) >= 2 and ok[0][0] == 0 and ok[-1][0] == 1:
                curves[ch] = [list(q) for q in ok]
    if curves:
        out["curves"] = curves
    hue = {}
    for ch, lim in (("hueVsHue", 180), ("hueVsSaturation", 1), ("hueVsLuma", 1)):
        pts = (v.get("hueCurves") or {}).get(ch) if isinstance(v.get("hueCurves"), dict) else None
        if isinstance(pts, list) and 3 <= len(pts) <= 16:
            ok = sorted({round(_num(q[0], 0, 359.99, 0), 2): round(_num(q[1], -lim, lim, 0), 4) for q in pts
                         if isinstance(q, (list, tuple)) and len(q) == 2}.items())
            if len(ok) >= 3:
                hue[ch] = [list(q) for q in ok]
    if hue:
        out["hueCurves"] = hue
    return out


def _ramp_info(v) -> dict | None:
    """Curve speed on a clip: the preset and the source range it was made from (to undo it)."""
    if not isinstance(v, dict) or (v.get("name") not in RAMPS and v.get("name") not in SMOOTH):
        return None
    return {"name": v["name"], "in": round(_num(v.get("in"), 0, 36000, 0), 3), "out": round(_num(v.get("out"), 0, 36000, 0), 3)}


def _fades(it: dict) -> str:
    """How long a sound fades in and out, for the page; empty when it does not."""
    return "".join(f' data-fade-{k}="{it[f"fade{k.title()}"]}"' for k in ("in", "out") if it.get(f"fade{k.title()}"))


def _num(v, lo, hi, d):
    try:
        return max(lo, min(hi, float(v)))
    except Exception:
        return d


def _tf(v) -> dict:
    """Clip transform: scale, position (share of the frame), rotation, flips, opacity, blend, crop / mask, colour key."""
    v = v if isinstance(v, dict) else {}
    crop = v.get("crop") if isinstance(v.get("crop"), dict) else {}
    return {"s": _num(v.get("s"), 0.1, 4, 1), "x": _num(v.get("x"), -1, 1, 0), "y": _num(v.get("y"), -1, 1, 0),
            "r": _num(v.get("r"), -360, 360, 0), "fh": bool(v.get("fh")), "fv": bool(v.get("fv")), "op": _num(v.get("op"), 0, 1, 1),
            "blend": v.get("blend") if v.get("blend") in BLENDS else "normal",
            "crop": {k: _num(crop.get(k), 0, 0.45, 0) for k in "ltrb"}, "mask": "ellipse" if v.get("mask") == "ellipse" else "rect",
            "key": v.get("key") if re.fullmatch(r"#[0-9a-fA-F]{6}", str(v.get("key", ""))) else "",
            "keyStrength": _num(v.get("keyStrength"), 0.02, 0.6, 0.15), "auto": bool(v.get("auto"))}


def _kf(v, d: float) -> dict:
    """Keyframes per property: [[time in the clip (s), value], ...] sorted by time."""
    out = {}
    if isinstance(v, dict):
        for k, (lo, hi) in KF_PROPS.items():
            pts = v.get(k)
            if not isinstance(pts, list):
                continue
            ok = {}
            for q in pts[:200]:
                if isinstance(q, (list, tuple)) and len(q) in (2, 3, 6):
                    ez = []
                    if len(q) == 3 and q[2] == -1:
                        ez = [-1]  # hold until the next keyframe
                    elif len(q) == 6:  # cubic Bezier easing to the next keyframe
                        ez = [round(_num(q[2], 0, 1, 0), 3), round(_num(q[3], -1, 2, 0), 3), round(_num(q[4], 0, 1, 1), 3), round(_num(q[5], -1, 2, 1), 3)]
                    ok[round(_num(q[0], 0, d, 0), 3)] = [_num(q[1], lo, hi, lo), *ez]
            if ok:
                out[k] = [[t, *ok[t]] for t in sorted(ok)]
    return out


def _moves(x: dict, d: float) -> dict:
    """Keyframes of a text or an overlay: moved, sized, turned and faded on top of its own place."""
    kf = {k: v for k, v in _kf(x.get("kf"), d).items() if k not in ("fx", "fy")}
    return {"kf": kf} if kf else {}


def _bez(x1: float, y1: float, x2: float, y2: float, u: float) -> float:
    """Cubic Bezier easing, as in the editor (and CSS cubic-bezier)."""
    f = lambda a, b, s: 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3
    lo, hi = 0.0, 1.0
    for _ in range(30):
        m = (lo + hi) / 2
        lo, hi = (m, hi) if f(x1, x2, m) < u else (lo, m)
    return f(y1, y2, (lo + hi) / 2)


def _kf_ease(q: list, u: float) -> float:
    if len(q) == 3 and q[2] == -1:
        return 1.0 if u >= 1 else 0.0
    if len(q) >= 6:
        return _bez(q[2], q[3], q[4], q[5], u)
    return u


def _tag(x: dict) -> dict:
    """What a menu puts on an item on the timeline: its colour, a flag, and the group of items it is linked with."""
    out = {k: x[k] for k in ("col", "flag") if re.fullmatch(r"#[0-9a-fA-F]{6}", str(x.get(k) or ""))}
    if re.fullmatch(r"[0-9a-z]{4,12}", str(x.get("lk") or "")):
        out["lk"] = x["lk"]
    if x.get("off"):  # switched off: stays on the timeline, is neither shown nor heard
        out["off"] = True
        if x.get("gap"):  # an empty place of the track-locked timeline
            out["gap"] = True
    if _num(x.get("lt"), 0, 36000, 0):  # cut from a longer piece: seconds that ran before this part
        out["lt"] = round(_num(x.get("lt"), 0, 36000, 0), 4)
    if _num(x.get("li"), 0, 36000, 0):  # the same, but only for a cut: a start effect goes on there, after a trim it plays from its beginning
        out["li"] = round(_num(x.get("li"), 0, 36000, 0), 4)
    if _num(x.get("le"), 0, 36000, 0):  # seconds a cut took off its end: a start effect keeps its speed in a short first piece
        out["le"] = round(_num(x.get("le"), 0, 36000, 0), 4)
    return out


def _gone(v) -> dict:
    """How long a repeating animation had run when its item was cut, so it goes on where it was."""
    n = round(_num(v, -10, 36000, 0), 4)  # below 0: it starts that much later
    return {"lo": n} if n else {}


def _burn(v) -> list:
    """Data shown over the viewer (timecode, clip name, date, a text), and burned into the export when asked for."""
    from . import studio_deliver as D
    out = []
    for b in v[:6] if isinstance(v, list) else []:
        if isinstance(b, dict) and b.get("k") in D.BURNS and b.get("at") in D.PLACES:
            out.append({"k": b["k"], "at": b["at"], **({"t": str(b.get("t") or "")[:80]} if b["k"] == "text" else {})})
    return out


def _clean_clips(raw: list, m: dict) -> list:
    """Every value of every clip checked (the project's clips, and a compound clip's own clips when it is edited)."""
    clips = []
    for c in raw[:MAX_ITEMS]:
        it = m.get(str(c.get("media")))
        if not it or it["kind"] == "audio":
            continue
        top = it["duration"] if it["kind"] == "video" else 3600
        a = _num(c.get("in"), 0, top, 0)
        b = _num(c.get("out"), a + 0.05, top if it["kind"] == "video" else 3600, top)
        clips.append({"id": str(c.get("id") or secrets.token_hex(4))[:12], "media": c["media"], "in": round(a, 3),
                      "out": round(b, 3), "speed": _num(c.get("speed"), 0.25, 4, 1), "volume": _num(c.get("volume"), 0, 2, 1),
                      "fit": c.get("fit") if c.get("fit") in ("contain", "fill") else "cover", "look": _look(c.get("look")),
                      "motion": c.get("motion") if c.get("motion") in MOTIONS else "none", "bgblur": bool(c.get("bgblur")),
                      "trans": _trans(c.get("trans")), "fx": _num(c.get("fx"), 0, 1, 0.5), "fy": _num(c.get("fy"), 0, 1, 0.5),
                      "denoise": bool(c.get("denoise")) and it["kind"] == "video" and bool(it.get("has_audio")),
                      "tf": _tf(c.get("tf")), "kf": _kf(c.get("kf"), (b - a) / _num(c.get("speed"), 0.25, 4, 1)),
                      "orig": str(c.get("orig")) if str(c.get("orig", "")) in m else "",
                      "fadeIn": round(_num(c.get("fadeIn"), 0, 10, 0), 2), "fadeOut": round(_num(c.get("fadeOut"), 0, 10, 0), 2),
                      "ca": {k: v for k, v in (("in", (c.get("ca") or {}).get("in")), ("out", (c.get("ca") or {}).get("out")),
                                                   ("loop", (c.get("ca") or {}).get("loop")))
                             if v and v in {"in": MOTION["in"], "out": MOTION["out"], "loop": MOTION["loop"]}[k]} | (_gone(c["ca"].get("lo")) if c["ca"].get("loop") in MOTION["loop"] else {})
                      if isinstance(c.get("ca"), dict) else {},
                      "mk": _mk(c.get("mk")),
                      "sub": _sub(c.get("sub")), **_subx(c), **_mc(c.get("mc"), m),
                      "ramp": _ramp_info(c.get("ramp")), "off": bool(c.get("off")), "voice": _voice_opts(c.get("voice")),
                      "lut": _lut_opts(c.get("lut")), "efx": _efx_opts(c.get("efx")), **_seq(c.get("seq")), **studio_gfx.clip(c, m, _look), **studio_mix.of(c), **_tag(c),
                      **({"rc": True} if c.get("rc") else {})})
    for i in range(1, len(clips)):  # a cross transition can't be longer than either clip
        tr = clips[i]["trans"]
        room = min((clips[i - 1]["out"] - clips[i - 1]["in"]) / clips[i - 1]["speed"],
                   (clips[i]["out"] - clips[i]["in"]) / clips[i]["speed"]) - 0.05
        tr["dur"] = round(max(0.1, min(tr["dur"], room)), 3)
    if clips:
        clips[0]["trans"] = {"kind": "none", "dur": 0.5}
    return clips


def _clean_texts(body: dict, m: dict) -> list:
    texts = []
    for t in (body.get("texts") or [])[:MAX_ITEMS]:
        txt = str(t.get("text") or "").strip()[:300]
        if not txt:
            continue
        texts.append({"id": str(t.get("id") or secrets.token_hex(4))[:12], "text": txt,
                      "start": round(_num(t.get("start"), 0, 36000, 0), 3), "dur": round(_num(t.get("dur"), 0.2, 36000, 2), 3),
                      "x": _num(t.get("x"), 0, 1, 0.5), "y": _num(t.get("y"), 0, 1, 0.5), "size": _num(t.get("size"), 12, 400, 72),
                      "color": t.get("color") if re.fullmatch(r"#[0-9a-fA-F]{6}", str(t.get("color", ""))) else "#ffffff",
                      "bg": t.get("bg") if re.fullmatch(r"#[0-9a-fA-F]{6}", str(t.get("bg", ""))) else "",
                      "font": t.get("font") if t.get("font") in FONTS or re.fullmatch(r"[\w .&+'-]{1,60}", str(t.get("font") or "")) else "sans",
                      "anim": t.get("anim") if t.get("anim") in ANIMS else "fade", "stroke": bool(t.get("stroke")),
                      "cap": bool(t.get("cap")), **({"tr": True} if t.get("tr") else {}),
                      "out": t.get("out") if t.get("out") in OUTS else "", "loop": t.get("loop") if t.get("loop") in LOOPS else "", **_gone(t.get("lo")),
                      **{k: (t.get(k) if re.fullmatch(r"#[0-9a-fA-F]{6}", str(t.get(k, ""))) else "") for k in ("hl", "hbg", "said")},
                      "wm": t.get("wm") if t.get("wm") in WORD_MOVES else "pop",
                      "tfx": t.get("tfx") if t.get("tfx") in TEXTFX else "", **({"dz": t["dz"], **({"big": str(t["big"])[:80]} if t.get("big") else {}), **({"acc": t["acc"]} if re.fullmatch(r"#[0-9a-fA-F]{6}", str(t.get("acc", ""))) else {})} if t.get("dz") in DESIGNS else {}), **({"css": own} if (own := text_css(t.get("css"), _num(t.get("size"), 12, 400, 72))) else {}), **_row(t), **_path(t.get("path")),
                      **({"arc": round(_num(t.get("arc"), -1, 1, 0), 2)} if _num(t.get("arc"), -1, 1, 0) else {}),
                      **({"rd": round(_num(t.get("rd"), 0, 1, 0.3), 2)} if t.get("rd") is not None else {}),
                      **({"al": t["al"]} if t.get("al") in ("l", "r") else {}), **_moves(t, _num(t.get("dur"), 0.2, 36000, 2)), **_tag(t)})
    return texts


def _clean_audio(body: dict, m: dict) -> list:
    audio = []
    for a in (body.get("audio") or [])[:MAX_ITEMS]:
        it = m.get(str(a.get("media")))
        if not it or it["kind"] == "image":
            continue
        i = _num(a.get("in"), 0, it["duration"], 0)
        audio.append({"id": str(a.get("id") or secrets.token_hex(4))[:12], "media": a["media"],
                      "start": round(_num(a.get("start"), 0, 36000, 0), 3), "in": round(i, 3),
                      "out": round(_num(a.get("out"), i + 0.05, it["duration"], it["duration"]), 3),
                      "volume": _num(a.get("volume"), 0, 2, 1), "denoise": bool(a.get("denoise")), "voice": _voice_opts(a.get("voice")),
                      "fadeIn": round(_num(a.get("fadeIn"), 0, 10, 0), 2), "fadeOut": round(_num(a.get("fadeOut"), 0, 10, 0), 2), **_row(a),
                      **({"duck": round(_num(a.get("duck"), 3, 30, 12), 1)} if a.get("duck") else {}), **studio_mix.of(a), **_tag(a)})
    return audio


def _clean_overlays(body: dict, m: dict) -> list:
    overlays = []
    for o in (body.get("overlays") or [])[:MAX_ITEMS]:
        it = m.get(str(o.get("media")))
        if not it or it["kind"] == "audio":
            continue
        top = it["duration"] if it["kind"] == "video" else 36000
        overlays.append({"id": str(o.get("id") or secrets.token_hex(4))[:12], "media": o["media"],
                         "start": round(_num(o.get("start"), 0, 36000, 0), 3),
                         "dur": round(_num(o.get("dur"), 0.2, top if it["kind"] == "video" else 36000, min(top, 4)), 3),
                         "in": round(_num(o.get("in"), 0, max(0, top - 0.1), 0), 3),
                         "x": _num(o.get("x"), 0, 1, 0.5), "y": _num(o.get("y"), 0, 1, 0.5), "w": _num(o.get("w"), 0.05, 4, 0.4),
                         "opacity": _num(o.get("opacity"), 0, 1, 1), "round": bool(o.get("round")),
                         "anim": o.get("anim") if o.get("anim") in ANIMS else "pop", **({"out": o["out"]} if o.get("out") in ("none", "fade") else {}), "volume": _num(o.get("volume"), 0, 2, 0),
                         "key": o.get("key") if re.fullmatch(r"#[0-9a-fA-F]{6}", str(o.get("key", ""))) else "",
                         "keyStrength": _num(o.get("keyStrength"), 0.02, 0.6, 0.15), "look": _look(o.get("look")), **_row(o), **_path(o.get("path")), **studio_gfx.of(o, m), **studio_mix.of(o), **_moves(o, _num(o.get("dur"), 0.2, 36000, 4)), **_tag(o)})
    return overlays


def _clean_adjust(body: dict, m: dict) -> list:
    adjust = []
    for x in (body.get("adjust") or [])[:MAX_ITEMS]:
        if isinstance(x, dict):
            adjust.append({"id": str(x.get("id") or secrets.token_hex(4))[:12], "start": round(_num(x.get("start"), 0, 36000, 0), 3),
                           "dur": round(_num(x.get("dur"), 0.1, 36000, 3), 3), **{k: round(_num(x.get(k), lo, hi, d), 3) for k, (lo, hi, d) in ADJ_LAYER.items()}, **_row(x), **studio_gfx.of(x, m), **_tag(x)})
    return adjust


def _snapshot(pr: dict, label: str = "", force: bool = False, uid: str = "", pin: bool = False) -> None:
    """Keeps the project as it was: at most one version every HISTORY_GAP seconds, the newest HISTORY_KEEP."""
    if not any(pr.get(k) for k in ("clips", "texts", "audio", "overlays", "adjust")):
        return  # an empty project (a new one, or a template before it is filled in) is nothing to go back to
    folder = HISTORY / pr["id"]
    gap, most = HISTORY_GAP, HISTORY_KEEP
    if uid:  # Preferences > Project Save and Load
        from . import studio_set
        p = studio_set.full(uid)
        if not p["backup"] and not force:
            return
        gap, most = p["every"] * 60, int(p["keep"])
    folder.mkdir(parents=True, exist_ok=True)
    have = sorted(folder.glob("*.json"))
    now = int(time.time() * 1000)
    if have and not force and now - int(have[-1].stem) < gap * 1000:
        return
    keep = {k: v for k, v in pr.items() if k != "export"}
    _write(folder / f"{now}.json", {"at": now / 1000, "label": label, "project": keep} | ({"pin": True} if pin else {}))
    for old in have[: max(0, len(have) + 1 - most)]:
        if not (_read(old) or {}).get("pin"):  # a version the editor named stays until the project is deleted
            old.unlink(missing_ok=True)


def history(pid: str, uid: str, admin: bool) -> list[dict]:
    """Earlier versions of a project, newest first, with what was in each."""
    get(pid, uid, admin)
    out = []
    for f in sorted((HISTORY / pid).glob("*.json"), reverse=True):
        h = _read(f) or {}
        q = h.get("project") or {}
        out.append({"id": f.stem, "at": h.get("at", 0), "label": h.get("label", ""), "name": q.get("name", ""),
                    "clips": len(q.get("clips") or []), "texts": len(q.get("texts") or []), "audio": len(q.get("audio") or []),
                    "dur": round(duration(q), 2) if q.get("clips") is not None else 0})
    return out


def history_read(pid: str, hid: str, uid: str, admin: bool) -> dict:
    """One earlier version, only to look at (to compare two cuts); nothing changes."""
    get(pid, uid, admin)
    h = _read(HISTORY / pid / f"{hid}.json") if re.fullmatch(r"\d{10,16}", str(hid)) else None
    if not h or not isinstance(h.get("project"), dict):
        raise Problem("Version not found.")
    return {**{k: h["project"].get(k) or [] for k in ("clips", "texts", "audio", "overlays", "adjust", "marks")}, **{k: h["project"][k] for k in ("tracks", "mix", "master", "io", "groups", "gtl", "gshare") if h["project"].get(k)}}


def history_get(pid: str, hid: str, uid: str, admin: bool) -> dict:
    """One earlier version; the current one is kept first, so going back can be undone from the list."""
    cur = get(pid, uid, admin)
    if not re.fullmatch(r"\d{10,16}", str(hid)):
        raise Problem("Version not found.")
    h = _read(HISTORY / pid / f"{hid}.json")
    if not h or not isinstance(h.get("project"), dict):
        raise Problem("Version not found.")
    with _lock:
        _snapshot(cur, "Before going back", force=True)
    q = h["project"]
    return {**q, "id": cur["id"], "owner": cur["owner"], "export": cur.get("export", {})}


def save(pid: str, body: dict, uid: str, admin: bool) -> dict:
    """Store an edited project after checking every value."""
    with _lock:
        pr = get(pid, uid, admin)
        try:
            _snapshot(pr, uid=uid)
        except Exception:
            pass  # history is a help, never a reason to lose the save
        used = _used(pr)
        m = {k: v for k, v in media().items() if admin or v.get("owner") == uid or k in used}  # never another account's files
        pr["name"] = str(body.get("name") or pr["name"]).strip()[:40] or pr["name"]
        from . import studio_set
        if body.get("aspect") in SIZES:
            pr["w"], pr["h"] = SIZES[body["aspect"]]
        if isinstance(body.get("set", pr.get("set")), dict):  # Project Settings
            pr["set"] = studio_set.clean(body.get("set", pr.get("set")), "project")
            if not admin:
                pr["set"] = {k: v for k, v in pr["set"].items() if k not in ("cache", "sync", "syncdir")}
            res = pr["set"].get("res")
            if res and body.get("aspect") in SIZES and abs(pr["w"] / pr["h"] - int(res.split("x")[0]) / int(res.split("x")[1])) > 0.01:
                pr["set"].pop("res")  # the shape was changed in the viewer: the size follows it
            elif res:
                pr["w"], pr["h"] = studio_set.canvas(res)
            pr["fps"] = pr["set"].get("fps", 30)
        pr["bg"] = body.get("bg") if re.fullmatch(r"#[0-9a-fA-F]{6}", str(body.get("bg", ""))) else pr.get("bg", "#000000")
        clips = _clean_clips(list(body.get("clips") or []), m)
        texts, audio, overlays, adjust = _clean_texts(body, m), _clean_audio(body, m), _clean_overlays(body, m), _clean_adjust(body, m)
        marks = []  # timeline markers: a time, a name, a colour and a note (editing only; not in the video)
        for x in (body.get("marks", pr.get("marks")) or [])[:MAX_ITEMS]:
            if isinstance(x, dict):
                marks.append({"id": str(x.get("id") or secrets.token_hex(4))[:12], "t": round(_num(x.get("t"), 0, 36000, 0), 3),
                              "name": str(x.get("name") or "").strip()[:60],
                              "color": x.get("color") if re.fullmatch(r"#[0-9a-fA-F]{6}", str(x.get("color", ""))) else "#f5b301",
                              "note": str(x.get("note") or "").strip()[:300],
                              **({"dur": round(_num(x.get("dur"), 0.1, 36000, 1), 3)} if x.get("dur") else {})})
        pr["marks"] = sorted(marks, key=lambda x: x["t"])
        io = body.get("io", pr.get("io"))  # In and Out on the timeline: [in, out], each may be missing
        io = [None if x is None else round(_num(x, 0, 36000, 0), 3) for x in io] if isinstance(io, list) and len(io) == 2 else [None, None]
        pr["io"] = io if any(x is not None for x in io) and not (None not in io and io[1] <= io[0]) else None
        if re.fullmatch(r"[0-9a-f]{6,16}", str(body.get("fam") or "")):  # timelines that belong together share one family id
            pr["fam"] = body["fam"]
        pr["burn"] = _burn(body.get("burn", pr.get("burn")))
        d = body.get("dlv")  # the Deliver page: the settings used last, and the owner's own presets
        if isinstance(d, dict) and len(json.dumps(d)) < 200000:
            pr["dlv"] = {"cur": d.get("cur") if isinstance(d.get("cur"), dict) else {}, "own": [x for x in d.get("own") or [] if isinstance(x, dict)][:40] if isinstance(d.get("own"), list) else []}
        ms = body.get("master", pr.get("master"))  # the whole film's sound: loudness target in LUFS
        lufs = (ms or {}).get("lufs") if isinstance(ms, dict) else None
        pr["master"] = {"lufs": round(float(lufs), 1)} if isinstance(lufs, (int, float)) and not isinstance(lufs, bool) and -40 <= lufs <= -5 else {}
        pr.update(studio_gfx.project(body, pr, m))
        pr["mix"] = studio_mix.clean(body.get("mix", pr.get("mix")))
        from . import studio_prod
        pr["prod"] = studio_prod.clean(body.get("prod", pr.get("prod")))
        pr.update(clips=clips, texts=texts, audio=audio, overlays=overlays, adjust=adjust, tracks=_tracks(body.get("tracks", pr.get("tracks"))),
                  cover=None if body.get("cover", pr.get("cover")) is None else round(_num(body.get("cover", pr.get("cover")), 0, 36000, 0), 3),
                  updated=time.time())
        _write(_pp(pid), pr)
        studio_set.push(pr, admin)
        return pr


# text anchored by its left or right edge instead of its centre (lower thirds); the editor does the same
ANCHOR = {"l": ";transform:translate(0,-50%);text-align:left", "r": ";transform:translate(-100%,-50%);text-align:right"}  # streaming / podcasts / TV


def _trans(v) -> dict:
    v = v if isinstance(v, dict) else {}
    return {"kind": v.get("kind") if v.get("kind") in TRANS else "none", "dur": round(_num(v.get("dur"), 0.1, 2, 0.5), 3)}


def delete(pid: str, uid: str, admin: bool) -> None:
    _mine(pid, uid, admin)  # a project whose password was forgotten can still be thrown away, only not opened
    if pid in _renders:
        raise Problem("Wait for the export to finish first.")
    stop_previews()  # it may be showing this very project
    _pp(pid).unlink(missing_ok=True)
    shutil.rmtree(RENDERS / pid, ignore_errors=True)
    shutil.rmtree(DATA / "chunks" / pid, ignore_errors=True)
    shutil.rmtree(HISTORY / pid, ignore_errors=True)
    from . import rescue, studio_prod
    rescue.forget(pid)
    studio_prod.forget(pid)


def engine_cmd(*args) -> list[str]:
    """Our own render engine, as a program of its own: it can be stopped, or fail, without taking the studio with it."""
    return [sys.executable, "-m", "fulato_studio.engine", *map(str, args)]


def engine_env() -> dict:
    return {**os.environ, "PYTHONPATH": str(ROOT), "PYTHONIOENCODING": "utf-8"}


# ── the other parts of this module ─────────────────────────────────────────────
# They ask for things through this file (studio.name), so it has to be loaded first: import studio, not one of them.
from .studio_text import (  # noqa: E402, F401
    DESIGNS, DESIGN_CATS, DESIGN_FONTS, FONT_FACES, MASKS, TEXTFX, TEXT_CSS, _design_kit, _letters, _mk, _own_fonts, _tfx_css, _tfx_fill, _tfx_shadow,
    _tstyle, font_css, mask_css, mask_svg, text_css,
)
from .studio_files import (  # noqa: E402, F401
    HDR, PROXY, SDR_SIDE, _from_hdr, _image_size, _proxy_busy, _used, _whole, add_media, by_ai, color_gap, ensure_all, ensure_sdr, hdr_wait, lost,
    make_proxy, may_use, media, media_for, media_path, picture_at, probe, proxy_file, proxy_state, thumb,
)
from .studio_film import (  # noqa: E402, F401
    ADJ_LAYER, DUCK_IN, DUCK_OUT, MAX_ROWS, _efx_opts, _lut_opts, _row, _tracks, _voice_opts, adj_css, composition, speech_regions,
)
from .studio_derive import (  # noqa: E402, F401
    RAMPS, SMOOTH, _ff, _fps, _keyed, derive, ramp_speed,
)
from .studio_nest import (  # noqa: E402, F401
    _mc, _path, _pcm, _seq, _sub, _subx, apart, bounce, compound, film_of, group, place, multicam, nest, track,
)
from .studio_export import (  # noqa: E402, F401
    EXPORT_FMTS, EXPORT_FPS, EXPORT_RATES, EXPORT_RES, KNOWN_EXT, _update, bare_name, cancel, export, export_jobs, export_opts, export_versions,
    out_folder, preview, reveal, show_file, stop_previews,
)
