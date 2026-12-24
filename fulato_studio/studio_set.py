"""The Video Studio's settings: Project Settings (kept in the project) and Preferences (kept for each account).

Both windows are drawn from `studioset.json`, and this module checks values against the same file, so a setting is described once.
Folders on this PC are only used for the administrator's own account."""
from __future__ import annotations

import json
import math
import os
import platform
import re
import shutil
import string
import subprocess
import threading
import time
from pathlib import Path

from . import studio

SCHEMA = json.loads((Path(__file__).with_name("studioset.json")).read_text(encoding="utf-8"))
PREFS = studio.DATA / "prefs"
_SHOW = ("sync", "vst")  # shown in the window, nothing to keep
_HEX = re.compile(r"#[0-9a-fA-F]{6}")
_synced: dict = {}
_lock = threading.RLock()


def items(*parts: str) -> list[dict]:
    return [i for p in parts for s in SCHEMA[p] for g in s["groups"] for i in g["items"]]


def _paths(l) -> list[str]:
    return [str(x).strip()[:400] for x in l if str(x).strip()][:30] if isinstance(l, list) else []


def clean(v, *parts: str) -> dict:
    """Only known settings with allowed values; a value like the default is left out, so defaults can improve later."""
    v = v if isinstance(v, dict) else {}
    out: dict = {}
    for i in items(*parts):
        k, t, x = i["k"], i["t"], v.get(i["k"])
        if x is None or t in _SHOW:
            continue
        if t == "res":
            m = re.fullmatch(r"(\d{2,4})x(\d{2,4})", str(x))
            if m and all(64 <= int(q) <= 8192 for q in m.groups()) and 0.2 <= int(m[1]) / int(m[2]) <= 5:
                out[k] = f"{int(m[1]) // 2 * 2}x{int(m[2]) // 2 * 2}"
            continue
        if t in ("sel", "radio"):
            x = next((o[0] for o in i["o"] if o[0] == x and not isinstance(x, bool)), i["d"])
        elif t in ("num", "range", "ram"):
            x = round(studio._num(x, i["min"], i["max"], i["d"]), 3)
            x = int(x) if x == int(x) else x
        elif t == "bool":
            x = bool(x)
        elif t == "col":
            x = x if isinstance(x, str) and _HEX.fullmatch(x) else i["d"]
        elif t == "dirs":
            x = _paths(x)
        elif t == "gpus":
            x = [str(q)[:80] for q in x][:8] if isinstance(x, list) else []
        elif t in ("midi", "acc"):
            x = x if isinstance(x, dict) and len(json.dumps(x)) < 20000 else {}
        else:  # dir, mic, spk, mon, lang, tkind: a short text
            x = str(x).strip()[:400]
        if x != i["d"]:
            out[k] = x
    return out


def of(pr: dict) -> dict:
    """A project's settings with every default filled in."""
    s = {i["k"]: i["d"] for i in items("project") if "d" in i} | (pr.get("set") or {})
    s.setdefault("res", f"{pr.get('w', 1920)}x{pr.get('h', 1080)}")
    return s


def canvas(res: str) -> tuple[int, int]:
    """The size a project is drawn in: the short side is 1080, the shape is that of the output."""
    w, h = (int(x) for x in res.split("x"))
    k = 1080 / min(w, h)
    return round(w * k / 2) * 2, round(h * k / 2) * 2


# ── Preferences ──
def prefs(uid: str) -> dict:
    raw = studio._read(PREFS / f"{re.sub(r'[^A-Za-z0-9_-]', '', uid) or 'owner'}.json") or {}
    return raw


def full(uid: str) -> dict:
    return {i["k"]: i["d"] for i in items("system", "user") if "d" in i} | prefs(uid)


def save_prefs(uid: str, admin: bool, v: dict) -> dict:
    new = clean(v, "system", "user")
    if not admin:  # folders and hardware belong to the owner of this PC
        for k in ("roots", "cachedir", "vst", "ram", "gpu", "gpus"):
            new.pop(k, None)
    for k in ("cachedir",):
        if new.get(k):
            folder(new[k])
    extra = {k: str(v[k])[:20000] for k in ("keys", "keyset", "layouts") if isinstance(v.get(k), str)}
    if isinstance(v.get("kit"), str) and len(v["kit"]) <= 200_000:  # what the creator windows remember: brand kits, macros, templates
        extra["kit"] = v["kit"]
    with _lock:
        PREFS.mkdir(parents=True, exist_ok=True)
        studio._write(PREFS / f"{re.sub(r'[^A-Za-z0-9_-]', '', uid) or 'owner'}.json", new | extra)
    return new | extra


def folder(d: str) -> Path:
    p = Path(str(d).strip().strip('"'))
    if not p.is_absolute() or not p.is_dir():
        raise studio.Problem(f"The folder {d} was not found.")
    return p.resolve()


def work(pr: dict, uid: str, admin: bool) -> Path:
    """Where an export keeps its temporary files: the project's cache folder, the one in Preferences, or Fulato Studio's own."""
    if admin:
        for d in ((pr.get("set") or {}).get("cache"), prefs(uid).get("cachedir")):
            try:
                if d:
                    return folder(d) / "Fulato Cache" / pr["id"]
            except studio.Problem:
                pass  # a drive that is not connected must not stop an export
    return studio.RENDERS / pr["id"]


def workers(uid: str) -> list[str]:
    """How many pictures are drawn at once for a memory limit in GB: about 1 GB each, 2 GB stay free for the rest."""
    ram = full(uid)["ram"]
    if not ram:
        return []
    n = max(1, min(16, int(ram - 2), max(1, (os.cpu_count() or 4) - 2)))
    return ["--workers", str(n), *(["--low-memory-mode"] if ram <= 4 else [])]


KINDS = {"auto": ("nvenc", "amf", "qsv", "vt", "cpu"), "cuda": ("nvenc", "cpu"), "opencl": ("amf", "qsv", "cpu"), "metal": ("vt", "cpu")}


def allowed(uid: str, got: dict) -> dict:
    """The encoders Preferences allows: by GPU mode, and only of graphics cards that are ticked."""
    p = full(uid)
    ok = set(KINDS[p["gpu"]])
    names = " ".join(p["gpus"]).lower()
    if p["gpus"]:
        if not re.search(r"nvidia|geforce|rtx|gtx|quadro", names):
            ok.discard("nvenc")
        if not re.search(r"amd|radeon", names):
            ok.discard("amf")
        if "intel" not in names:
            ok.discard("qsv")
    return {c: [e for e in l if e in ok] for c, l in got.items()}


# ── what changes the picture ──
def _node(k: str, p: dict) -> dict:
    return {"n": [{"id": "set", "k": k, "x": 0, "y": 0, "p": p}], "l": [{"a": "in", "b": "set", "i": 0}, {"a": "set", "b": "out", "i": 0}]}


def look(pr: dict) -> dict:
    """The graphs the settings add: `raw` on RAW photos, `end` on the finished picture. The same as app/src/gfx/steps.ts."""
    s, out = pr.get("set") or {}, {}
    if s.get("rawon") == "project":
        p: dict = {}
        ex = s.get("rawexp", 0) + (math.log2(s["rawiso"] / 800) if s.get("rawiso") else 0)
        if ex:
            p["exp"] = round(max(-4.0, min(4.0, ex)), 3)
        if s.get("rawwb"):
            p["temp"] = round(max(-1.0, min(1.0, (s["rawwb"] - 5600) / 5000)), 3)
        if s.get("rawtint"):
            p["tint"] = round(s["rawtint"] / 100, 3)
        if s.get("rawhl"):
            p["hl"] = -0.6
        if p:
            out["raw"] = _node("corr", p)
    if s.get("cm") == "aces":
        out["end"] = _node("cst", {"tm": "film", "ex": -0.7})
    return out


# ── this PC ──
_hw: dict = {}


def system(uid: str, admin: bool) -> dict:
    """What the Preferences window shows about this PC. Names and sizes only."""
    from . import hardware, studio_render
    if not _hw:
        g = [{"name": x["name"], "vram": x["vram_gb"], "cuda": x["cuda"]} for x in hardware.gpus()]
        if platform.system() == "Windows":  # a second card (built into the processor) is not in nvidia-smi
            for n in hardware._run(["powershell", "-NoProfile", "-Command", "(Get-CimInstance Win32_VideoController).Name"]).splitlines():
                if n.strip() and not any(n.strip() in x["name"] or x["name"] in n for x in g) and not re.search(r"virtual|remote|basic|parsec|meta ", n, re.I):
                    g.append({"name": n.strip(), "vram": 0, "cuda": False})
        _hw["gpus"] = g
    import psutil
    m = psutil.virtual_memory()
    enc = studio_render.encoders()
    return {"ram": round(m.total / 1024 ** 3, 1), "free": round(m.available / 1024 ** 3, 1), "cores": os.cpu_count() or 1, "gpus": _hw["gpus"], "os": platform.system(),
            "encoders": allowed(uid, enc), "all": enc, "admin": admin, "out": str(studio.OUT_DIR) if admin else "Edited"}


def folders(path: str = "", files: bool = False) -> dict:
    """Folders inside a folder, for the folder picker. Without a path: the drives and the usual places."""
    if not path:
        home = Path.home()
        places = [{"name": n, "path": str(p)} for n, p in (("Desktop", home / "Desktop"), ("Videos", home / "Videos"), ("Edited", studio.OUT_DIR), ("Documents", home / "Documents"), ("Downloads", home / "Downloads"), ("Pictures", home / "Pictures"),
                                                          *((x.name, x) for x in home.glob("OneDrive*")), ("Google Drive", home / "Google Drive"), ("Dropbox", home / "Dropbox")) if p.is_dir()]
        drives = [{"name": f"{c}:", "path": f"{c}:\\"} for c in string.ascii_uppercase if os.path.exists(f"{c}:\\")] if os.name == "nt" else [{"name": "/", "path": "/"}]
        return {"path": "", "up": None, "dirs": places + drives}
    p = folder(path)
    out, media = [], []
    from . import studio_media
    kinds = {**{e: "video" for e in studio.VIDEO_EXT}, **{e: "audio" for e in studio.AUDIO_EXT}, **{e: "image" for e in studio.IMAGE_EXT | studio_media.PHOTO_EXT}}
    try:
        for x in sorted(p.iterdir(), key=lambda q: q.name.lower()):
            if files and len(media) < 1000 and x.suffix.lower() in kinds and x.is_file():
                media.append({"name": x.name, "path": str(x), "size": x.stat().st_size, "kind": kinds[x.suffix.lower()]})
            elif x.is_dir() and not x.name.startswith((".", "$")) and x.name not in ("System Volume Information", "Recovery"):
                out.append({"name": x.name, "path": str(x)})
    except OSError:
        raise studio.Problem("This folder can't be opened.") from None
    free = shutil.disk_usage(p).free
    return {"path": str(p), "up": "" if p.parent == p else str(p.parent), "dirs": out[:500], "free": free, **({"files": media} if files else {})}


def new_folder(path: str, name: str) -> dict:
    n = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', "", str(name or "")).strip(" .")[:80]
    if not n:
        raise studio.Problem("Write a name for the folder.")
    p = folder(path) / n
    try:
        p.mkdir(exist_ok=True)
    except OSError:
        raise studio.Problem("The folder could not be made here.") from None
    return folders(str(p))


def plugins(dirs: list) -> list[dict]:
    """VST3 plugins in the usual folders and the added ones. They are listed only: a web page cannot run them."""
    usual = [Path(os.environ.get("CommonProgramFiles", r"C:\Program Files\Common Files")) / "VST3", Path(os.environ.get("LOCALAPPDATA", "")) / "Programs" / "Common" / "VST3"] if os.name == "nt" \
        else [Path("/Library/Audio/Plug-Ins/VST3"), Path("/Library/Audio/Plug-Ins/Components"), Path.home() / ".vst3", Path("/usr/lib/vst3")]
    out: dict = {}
    for d in usual + [Path(x) for x in _paths(dirs)]:
        if d.is_absolute() and d.is_dir():
            for x in list(d.rglob("*.vst3"))[:500] + list(d.rglob("*.component"))[:500]:
                if not any(q.suffix.lower() in (".vst3", ".component") for q in x.parents):
                    out.setdefault(x.stem, {"name": x.stem, "kind": "AU" if x.suffix == ".component" else "VST3", "path": str(x)})
    return sorted(out.values(), key=lambda q: q["name"].lower())


# ── a copy of the project in a synced folder ──
def _copy_of(pr: dict) -> Path | None:
    s = pr.get("set") or {}
    if not s.get("sync") or not s.get("syncdir"):
        return None
    safe = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', "", pr["name"]).strip(" .")[:40] or "project"
    have = next(iter(Path(s["syncdir"]).glob(f"* ({pr['id']}).fulato.json")), None) if Path(s["syncdir"]).is_dir() else None
    return have or Path(s["syncdir"]) / f"{safe} ({pr['id']}).fulato.json"


def push(pr: dict, admin: bool) -> None:
    f = _copy_of(pr)
    if not f or not admin:
        return

    def go():
        try:
            folder(str(f.parent))
            t = f.with_suffix(".part")
            t.write_text(json.dumps({"fulato": 1, "project": {k: v for k, v in pr.items() if k not in ("owner", "export", "rq")}}, ensure_ascii=False), encoding="utf-8")
            t.replace(f)
            _synced[pr["id"]] = {"at": time.time(), "err": ""}
        except (OSError, studio.Problem) as e:
            _synced[pr["id"]] = {"at": 0, "err": str(e)[:200]}
    threading.Thread(target=go, daemon=True).start()


def sync(pid: str, uid: str, admin: bool, pull: bool = False) -> dict:
    """How the copy stands: in step, newer in the folder (changed on another PC), or an error. `pull` takes the newer one."""
    pr = studio.get(pid, uid, admin)
    f = _copy_of(pr)
    if not f or not admin:
        return {"state": "off"}
    try:
        there = (json.loads(f.read_text(encoding="utf-8")) or {}).get("project") if f.is_file() else None
    except (OSError, ValueError):
        there = None
    if pull and there:
        return {"state": "ok", "project": studio.save(pid, there, uid, admin)}
    e = (_synced.get(pid) or {}).get("err")
    if e or not f.parent.is_dir():
        return {"state": "error", "err": e or "The folder is not there."}
    if not there:
        return {"state": "wait"}
    newer = float(there.get("updated") or 0) > float(pr.get("updated") or 0) + 1
    return {"state": "newer" if newer else "ok", "at": float(there.get("updated") or 0), "file": f.name}


# ── diagnostics ──
def report(uid: str, admin: bool) -> str:
    """A text about this PC and the studio for finding faults. No names of accounts, no keys, no file contents."""
    s = system(uid, admin)
    v = lambda *a: (subprocess.run(a, capture_output=True, text=True, errors="ignore", creationflags=studio.NO_WINDOW, timeout=20).stdout.splitlines() or ["not found"])[0] if shutil.which(a[0]) or Path(a[0]).exists() else "not found"  # noqa: E731
    home = str(Path.home())
    lines = ["Fulato Studio diagnostics", time.strftime("%Y-%m-%d %H:%M:%S"), "", f"System: {platform.platform()}", f"Processor: {s['cores']} threads", f"Memory: {s['ram']} GB, {s['free']} GB free",
             *(f"Graphics: {g['name']}{' ' + str(g['vram']) + ' GB' if g['vram'] else ''}" for g in s["gpus"]), f"Encoders: {json.dumps(s['all'])}", f"FFmpeg: {v('ffmpeg', '-version')}",
             f"Renderer: {'installed' if studio.HF_BIN.exists() else 'missing'}", f"Disk free: {shutil.disk_usage(studio.DATA).free // 1024 ** 3} GB", "", f"Projects: {len(studio.projects(uid, False))}", f"Files: {len(studio.media_for(uid, False))}", "", "Last renders:"]
    for f in sorted(studio.RENDERS.glob("*/render.log"), key=lambda x: -x.stat().st_mtime)[:3] if admin else []:
        t = f.read_text(encoding="utf-8", errors="ignore").splitlines()
        lines += [f"-- {time.strftime('%Y-%m-%d %H:%M', time.localtime(f.stat().st_mtime))}", *(x[:300] for x in t if not x.startswith("@hf-progress"))][-40:]
    return "\n".join(lines).replace(home, "~").replace(home.replace("\\", "/"), "~") + "\n"


def desktop_log(uid: str, admin: bool) -> dict:
    t = report(uid, admin)
    if not admin:
        return {"text": t}
    d = next((x for x in (Path.home() / "Desktop", Path.home() / "OneDrive" / "Desktop") if x.is_dir()), Path.home())
    f = d / f"Fulato Studio log {time.strftime('%Y-%m-%d %H%M%S')}.txt"
    f.write_text(t, encoding="utf-8")
    return {"file": str(f), "text": t}
