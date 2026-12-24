"""Video edits as background jobs: the assistant (or the app) starts an edit, the app shows progress and a
before/after preview, and a change request re-renders the last edit in seconds (the transcript is reused).

The engine is skills/video-edit/autoedit.py. Originals are never changed: every version is a new file in
Videos\\Edited.
"""
from __future__ import annotations

import json
import logging
import os
import queue
import re
import secrets
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path

from .config import DATA

log = logging.getLogger("video")
ROOT = Path(__file__).resolve().parents[1]
ENGINE = ROOT / "skills" / "video-edit" / "autoedit.py"
JOBS = DATA / "video_jobs.json"
OUT_DIR = Path.home() / "Videos" / "Edited"
UPLOADS = OUT_DIR / ".uploads"
VIDEO_EXT = {".mp4", ".mov", ".mkv", ".avi", ".webm", ".m4v", ".wmv"}
STYLES = ["clean", "vlog", "2d", "cinematic", "reel", "podcast"]
STYLE_WORDS = {  # what people say -> style
    "vlog": ["vlog", "blog", "\u09ac\u09cd\u09b2\u0997", "\u09ad\u09cd\u09b2\u0997", "\u09ad\u09b2\u0997"], "2d": ["2d", "2 d", "cartoon", "anime", "comic", "\u0995\u09be\u09b0\u09cd\u099f\u09c1\u09a8", "\u099f\u09c1\u09a1\u09bf", "\u09e8\u09a1\u09bf"],
    "cinematic": ["cinematic", "cinema", "movie", "film", "\u09b8\u09bf\u09a8\u09c7\u09ae\u09be", "\u09b8\u09bf\u09a8\u09c7\u09ae\u09be\u099f\u09bf\u0995"],
    "reel": ["reel", "short", "tiktok", "vertical", "\u09b0\u09bf\u09b2", "\u09b6\u09b0\u09cd\u099f"], "podcast": ["podcast", "interview", "\u09aa\u09a1\u0995\u09be\u09b8\u09cd\u099f"],
    "clean": ["clean", "simple", "normal", "\u09b8\u09be\u09a7\u09be\u09b0\u09a3", "\u0995\u09cd\u09b2\u09bf\u09a8"],
}
_lock = threading.RLock()
_ctx: dict = {"asst": None, "q": None, "proc": None}


def _read() -> list[dict]:
    try:
        return json.loads(JOBS.read_text(encoding="utf-8"))
    except Exception:
        return []


def _save(jobs: list[dict]) -> None:
    JOBS.parent.mkdir(parents=True, exist_ok=True)
    tmp = JOBS.with_suffix(".tmp")
    tmp.write_text(json.dumps(jobs[-60:], ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, JOBS)


def jobs() -> list[dict]:
    with _lock:
        return _read()


def mine(j: dict) -> bool:
    """A customer only ever sees and changes its own video jobs; admins see all of them."""
    from .tools import who
    w = who()
    return bool(w["admin"]) or j.get("uid") == w["uid"]


def get(jid: str) -> dict | None:
    jl = [j for j in jobs() if mine(j)]
    if jid in ("", "last", "latest"):
        done = [j for j in jl if j["status"] == "done"] or jl
        return done[-1] if done else None
    return next((j for j in jl if j["id"] == jid), None)


def _update(jid: str, **kw) -> dict | None:
    with _lock:
        jl = _read()
        for j in jl:
            if j["id"] == jid:
                j.update(kw)
                _save(jl)
                a = _ctx.get("asst")
                if a:
                    a.hub.emit("video", to=_to(j), job=public(j))
                return j
    return None


def _uid() -> str:
    """The account that started the job (the PC owner's account for voice and the PC itself)."""
    from .tools import who
    uid = who()["uid"]
    if not uid:
        from . import accounts
        uid = next((u["id"] for u in accounts.users() if u.get("role") == "admin"), "")
    return uid


def _to(j: dict) -> str:
    """Video events go only to the account that owns the job (older jobs without an owner: admins)."""
    return j.get("uid") or "admin"


def public(j: dict) -> dict:
    return {k: j.get(k) for k in ("id", "input", "output", "style", "opts", "status", "step", "error", "created",
                                  "finished", "duration_in", "duration_out", "parent", "request", "version")} | \
        {"name": Path(j.get("input", "")).name}


def find_video(path: str) -> Path:
    """A full path, or part of a file name looked up in Desktop, Videos, Downloads and Documents."""
    p = Path(os.path.expandvars(os.path.expanduser(path.strip().strip('"'))))
    if p.is_file():
        return p.resolve()
    want = re.sub(r"\.\w{2,4}$", "", p.name).lower()
    if not want:
        raise ValueError("Which video? Tell me its name or full path.")
    home = Path.home()
    roots = [home / "Desktop", home / "Videos", home / "Downloads", home / "Documents", UPLOADS]
    hits = []
    skip = {"node_modules", ".venv", "venv", ".git", "build", "dist", "release", "tools", "models", "__pycache__",
            "AppData", ".gradle", "android"}
    for r in roots:
        if not r.is_dir():
            continue
        base_depth = len(r.parts)
        for d, dirs, files in os.walk(r, onerror=lambda e: None):
            dirs[:] = [x for x in dirs if x not in skip and not x.startswith(".")] \
                if len(Path(d).parts) - base_depth < 3 else []  # 3 folders deep is enough
            for n in files:
                f = Path(d) / n
                if f.suffix.lower() in VIDEO_EXT and want in f.stem.lower() and OUT_DIR not in f.parents:
                    hits.append(f)
            if len(hits) > 200:
                break
    if not hits:
        raise ValueError(f"I couldn't find a video named '{path}' on Desktop, Videos, Downloads or Documents.")
    hits.sort(key=lambda f: (f.stem.lower() != want, len(f.parts), -f.stat().st_mtime))
    return hits[0].resolve()


def style_from(text: str) -> str:
    t = (text or "").lower()
    if t in STYLES:
        return t
    for s, words in STYLE_WORDS.items():
        if any(w in t for w in words):
            return s
    return ""


def opts_from_request(text: str) -> dict:
    """Plain-language change ('no music', 'bigger captions', 'make it vertical') -> options."""
    t = (text or "").lower()
    o: dict = {}

    def has(*w):
        return any(x in t for x in w)
    # "no music, add captions": a "no" only counts for the part of the sentence it is in
    parts = [x for x in re.split(r"[,.;:!?\u0964\n]+|\band\b|\bthen\b|\bplus\b|\s(?:\u0993|\u098f\u09ac\u0982|\u0986\u09b0|\u09a4\u09be\u09b0\u09aa\u09b0)\s", t) if x.strip()]
    NO = ("no ", "remove", "without", "off", "don't", "dont", "\u09ac\u09be\u09a6", "\u09b8\u09b0\u09be\u0993", "\u099b\u09be\u09a1\u09bc\u09be", "\u09b2\u09be\u0997\u09ac\u09c7 \u09a8\u09be", "\u09a6\u09b0\u0995\u09be\u09b0 \u09a8\u09c7\u0987", "\u09ac\u09a8\u09cd\u09a7", "\u099a\u09be\u0987 \u09a8\u09be")

    def no(*w):
        hit = [x for x in parts if any(k in x for k in w)]
        return bool(hit) and any(n in hit[-1] for n in NO)
    MUSIC = ("music", "song", "\u09ae\u09bf\u0989\u099c\u09bf\u0995", "\u0997\u09be\u09a8", "\u09ac\u09be\u099c\u09a8\u09be")
    CAPS = ("caption", "subtitle", "text", "\u0995\u09cd\u09af\u09be\u09aa\u09b6\u09a8", "\u09b8\u09be\u09ac\u099f\u09be\u0987\u099f\u09c7\u09b2", "\u09b2\u09c7\u0996\u09be")
    if has(*MUSIC):
        if no(*MUSIC):
            o["music"] = False
        else:
            o["music"] = True
            if has("louder", "more", "\u09ac\u09be\u09a1\u09bc\u09be", "\u099c\u09cb\u09b0\u09c7", "\u09ac\u09c7\u09b6\u09bf"):
                o["music_volume"] = 0.24
            elif has("lower", "less", "quiet", "soft", "\u0995\u09ae\u09be", "\u0986\u09b8\u09cd\u09a4\u09c7", "\u0995\u09ae"):
                o["music_volume"] = 0.07
    if has(*CAPS):
        if no(*CAPS):
            o["captions"] = False
        else:
            o["captions"] = True
            if has("bigger", "big", "large", "\u09ac\u09a1\u09bc"):
                o["caption_size"] = 1.35
            elif has("smaller", "small", "\u099b\u09cb\u099f"):
                o["caption_size"] = 0.8
            if has("middle", "center", "\u09ae\u09be\u099d\u09c7", "\u09ae\u09be\u099d\u0996\u09be\u09a8\u09c7"):
                o["caption_pos"] = "middle"
            elif has("bottom", "\u09a8\u09bf\u099a\u09c7"):
                o["caption_pos"] = "bottom"
            if has("pop", "bold", "animated", "\u09b8\u09cd\u099f\u09be\u0987\u09b2\u09bf\u09b6"):
                o["caption_style"] = "pop"
    if has("zoom", "\u099c\u09c1\u09ae"):
        o["zoom"] = not no("zoom", "\u099c\u09c1\u09ae")
    if has("vertical", "9:16", "\u09ef:\u09e7\u09ec", "portrait", "reel", "\u09ad\u09be\u09b0\u09cd\u099f\u09bf\u0995\u09cd\u09af\u09be\u09b2", "\u09b2\u09ae\u09cd\u09ac\u09be"):
        o["aspect"] = "9:16"
    elif has("horizontal", "16:9", "landscape", "youtube", "\u0986\u09a1\u09bc\u09be\u0986\u09a1\u09bc\u09bf"):
        o["aspect"] = "16:9"
    elif has("square", "1:1", "\u09ac\u09b0\u09cd\u0997"):
        o["aspect"] = "1:1"
    for g, words in {"bw": ["black and white", "black & white", "b&w", "\u09b8\u09be\u09a6\u09be \u0995\u09be\u09b2\u09cb", "\u09b8\u09be\u09a6\u09be\u0995\u09be\u09b2\u09cb"],
                     "warm": ["warm", "\u0989\u09b7\u09cd\u09a3", "\u0997\u09b0\u09ae \u09b0\u0982"], "cool": ["cool", "blue tone", "\u09a0\u09be\u09a8\u09cd\u09a1\u09be"],
                     "vivid": ["vivid", "colorful", "colourful", "bright", "\u09b0\u0999\u09bf\u09a8", "\u0989\u099c\u09cd\u099c\u09cd\u09ac\u09b2"],
                     "cinematic": ["teal", "film look"]}.items():
        if has(*words):
            o["grade"] = g
    if has("no color", "no colour", "original color", "\u0986\u09b8\u09b2 \u09b0\u0982"):
        o["grade"] = "none"
    if has("faster", "speed up", "\u09a6\u09cd\u09b0\u09c1\u09a4", "\u09ab\u09be\u09b8\u09cd\u099f", "\u09a4\u09be\u09a1\u09bc\u09be\u09a4\u09be\u09a1\u09bc\u09bf"):
        o["speed"] = 1.15
    elif has("slower", "slow", "\u09a7\u09c0\u09b0\u09c7", "\u09b8\u09cd\u09b2\u09cb"):
        o["speed"] = 1.0
    if has("tighter", "more cut", "cut more", "\u09ac\u09c7\u09b6\u09bf \u0995\u09be\u099f", "\u09ab\u09be\u0981\u0995\u09be \u09ac\u09be\u09a6"):
        o["gap"] = 0.3
    elif has("less cut", "natural", "keep pauses", "\u0995\u09ae \u0995\u09be\u099f", "\u09b8\u09cd\u09ac\u09be\u09ad\u09be\u09ac\u09bf\u0995"):
        o["gap"] = 0.9
    if has("no cut", "don't cut", "\u0995\u09be\u099f\u09ac\u09c7 \u09a8\u09be", "\u0995\u09be\u099f \u0995\u09b0\u09cb \u09a8\u09be"):
        o["cut"] = False
    if has("black bar", "letterbox", "\u0995\u09be\u09b2\u09cb \u09ac\u09be\u09b0"):
        o["letterbox"] = not no("black bar", "letterbox", "\u0995\u09be\u09b2\u09cb \u09ac\u09be\u09b0")
    if has("cartoon", "2d", "\u0995\u09be\u09b0\u09cd\u099f\u09c1\u09a8"):
        o["cartoon"] = not no("cartoon", "2d", "\u0995\u09be\u09b0\u09cd\u099f\u09c1\u09a8")
    if has("4k", "full quality", "original quality", "\u09ab\u09c1\u09b2 \u0995\u09cb\u09af\u09bc\u09be\u09b2\u09bf\u099f\u09bf", "\u09ea\u0995\u09c7"):
        o["quality"] = "4k"
    elif has("1080", "hd"):
        o["quality"] = "1080p"
    m = re.search(r"(?:title|\u099f\u09be\u0987\u099f\u09c7\u09b2|\u09b6\u09bf\u09b0\u09cb\u09a8\u09be\u09ae)(?:\s*[:\-])?\s*[\"“']?([^\"”'\n]{2,60})", text or "", re.I)
    if m:
        o["title"] = m.group(1).strip()
    return o


def _engine_cmd(j: dict) -> list[str]:
    py = ROOT / ".venv" / "Scripts" / "python.exe"
    cmd = [str(py if py.exists() else sys.executable), str(ENGINE), j["input"], "--style", j["style"],
           "--opts", json.dumps(j["opts"], ensure_ascii=False), "--out", j["output"]]
    return cmd + (["--reuse"] if j.get("parent") else [])


def _worker() -> None:
    q = _ctx["q"]
    while True:
        jid = q.get()
        j = get(jid)
        if not j or j["status"] == "cancelled":
            continue
        _update(jid, status="running", step="Starting…")
        try:
            parent = get(j["parent"]) if j.get("parent") else None
            if parent:  # copy the saved transcript next to the new output so the engine skips listening
                src = Path(parent["output"]).with_suffix(".json")
                if src.exists():
                    shutil.copyfile(src, Path(j["output"]).with_suffix(".json"))
            env = {**os.environ, "PYTHONUTF8": "1", "PYTHONIOENCODING": "utf-8"}
            p = subprocess.Popen(_engine_cmd(j), stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                                 encoding="utf-8", errors="replace", env=env, cwd=str(ROOT),
                                 creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            _ctx["proc"] = p
            tail: list[str] = []
            for line in p.stdout:
                line = line.strip()
                if not line:
                    continue
                tail = (tail + [line])[-25:]
                if line.startswith("[") or line.startswith("NVENC"):
                    _update(jid, step=line)
            p.wait()
            _ctx["proc"] = None
            meta_f = Path(j["output"]).with_suffix(".json")
            if p.returncode == 0 and Path(j["output"]).exists():
                meta = json.loads(meta_f.read_text(encoding="utf-8")) if meta_f.exists() else {}
                _update(jid, status="done", step="Done", finished=time.time(), duration_in=meta.get("duration_in"),
                        duration_out=meta.get("duration_out"), opts=meta.get("options", j["opts"]))
                _announce(get(jid))
            elif get(jid)["status"] == "cancelled":
                pass
            else:
                err = next((x for x in reversed(tail) if "failed" in x.lower() or "error" in x.lower()
                            or "no sound" in x.lower()), tail[-1] if tail else "The edit stopped.")
                _update(jid, status="error", step="Failed", error=err[:400], finished=time.time())
                log.warning("video job %s failed: %s", jid, "\n".join(tail))
        except Exception as e:
            log.exception("video job")
            _update(jid, status="error", step="Failed", error=str(e)[:400], finished=time.time())


def _announce(j: dict | None) -> None:
    a = _ctx.get("asst")
    if not a or not j:
        return
    try:
        a.hub.emit("video_done", to=_to(j), job=public(j))
        msg = (f"Your video edit is ready: {Path(j['output']).name}, {j.get('duration_out') or 0:.0f} seconds. "
               "The preview is open in the app.")
        a.hub.emit("reply", to=_to(j), text=msg, source="video")
        a.say_pc("\u09ad\u09bf\u09a1\u09bf\u0993 \u098f\u09a1\u09bf\u099f \u09b6\u09c7\u09b7। \u09aa\u09cd\u09b0\u09bf\u09ad\u09bf\u0989 \u0985\u09cd\u09af\u09be\u09aa\u09c7 \u0996\u09cb\u09b2\u09be \u0986\u099b\u09c7।")
    except Exception:
        log.debug("announce", exc_info=True)


def start(asst=None) -> None:
    if asst is not None:
        _ctx["asst"] = asst
    if _ctx["q"] is None:
        _ctx["q"] = queue.Queue()
        with _lock:  # jobs that were running when the app closed
            jl = _read()
            for j in jl:
                if j["status"] in ("running", "queued"):
                    j.update(status="error", error="The app was closed during the edit. Ask me again.")
            _save(jl)
        threading.Thread(target=_worker, daemon=True, name="video").start()


def _out_path(src: Path, style: str) -> Path:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    base = OUT_DIR / f"{src.stem}-{style}.mp4"
    n = 2
    taken = {j["output"] for j in jobs()}
    while base.exists() or str(base) in taken:
        base = OUT_DIR / f"{src.stem}-{style}-v{n}.mp4"
        n += 1
    return base


def submit(path: str, style: str = "vlog", opts: dict | None = None, parent: str = "", request: str = "") -> dict:
    start()
    src = find_video(path)
    if OUT_DIR in src.parents and not parent:
        pass  # editing an edit is fine
    style = style if style in STYLES else "vlog"
    pj = get(parent) if parent else None
    j = {"id": secrets.token_hex(4), "input": str(src), "style": style, "opts": opts or {},
         "output": str(_out_path(src, style)), "status": "queued", "step": "Waiting…", "created": time.time(),
         "parent": pj["id"] if pj else "", "request": request, "uid": _uid(),
         "version": (pj.get("version", 1) + 1) if pj else 1}
    with _lock:
        jl = _read()
        jl.append(j)
        _save(jl)
    a = _ctx.get("asst")
    if a:
        a.hub.emit("video", to=_to(j), job=public(j))
    _ctx["q"].put(j["id"])
    return j


def change(jid: str = "last", request: str = "", style: str = "", opts: dict | None = None) -> dict:
    base = get(jid)
    if not base:
        raise ValueError("There is no earlier video edit to change. Ask me to edit a video first.")
    new_style = style_from(style) or style_from(request if any(w in (request or "").lower() for w in
                                                              ("style", "type", "\u099f\u09be\u0987\u09aa", "\u09b8\u09cd\u099f\u09be\u0987\u09b2", "\u09ae\u09a4\u09cb", "like")) else "")
    o = dict(base.get("opts") or {})
    if new_style and new_style != base["style"]:
        o = {}  # a new style starts from that style's own defaults
    o.update(opts_from_request(request))
    o.update(opts or {})
    if not new_style and o == (base.get("opts") or {}) and not opts:
        raise ValueError("I didn't catch what to change. For example: 'no music', 'bigger captions', "
                         "'make it vertical', 'black and white', 'title: My trip'.")
    return submit(base["input"], new_style or base["style"], o, parent=base["id"], request=request)


def _recycle(path: Path) -> None:
    """Send a file to the Recycle Bin (it can be restored), not a hard delete."""
    if not path.exists():
        return
    if os.name != "nt":
        path.unlink()
        return
    import ctypes
    from ctypes import wintypes

    class OP(ctypes.Structure):
        _fields_ = [("hwnd", wintypes.HWND), ("wFunc", wintypes.UINT), ("pFrom", wintypes.LPCWSTR), ("pTo", wintypes.LPCWSTR),
                    ("fFlags", ctypes.c_ushort), ("fAnyOperationsAborted", wintypes.BOOL), ("hNameMappings", ctypes.c_void_p),
                    ("lpszProgressTitle", wintypes.LPCWSTR)]
    op = OP(None, 3, str(path.resolve()) + "\0", None, 0x0040 | 0x0010 | 0x0004 | 0x0400, False, None, None)  # delete, undo, no UI
    if ctypes.windll.shell32.SHFileOperationW(ctypes.byref(op)):
        raise OSError(f"Could not move {path.name} to the Recycle Bin.")


def delete(jid: str) -> bool:
    """Remove an edit from the list and move its edited video to the Recycle Bin. The original is never touched."""
    with _lock:
        jl = _read()
        j = next((x for x in jl if x["id"] == jid), None)
        if not j:
            return False
        if j["status"] in ("queued", "running"):
            raise ValueError("Stop this edit first.")
        rest = [x for x in jl if x["id"] != jid]
        out = Path(j.get("output") or "")
        _save(rest)
    if (j.get("output") and out.resolve() != Path(j["input"]).resolve()
            and not any(x.get("output") == j["output"] for x in rest)):
        def bin_it():  # the player may still have the file open for a moment
            for f in (out, out.with_suffix(".json")):
                for _ in range(40):
                    try:
                        _recycle(f)
                        break
                    except OSError:
                        time.sleep(1.5)
        threading.Thread(target=bin_it, daemon=True, name="video-delete").start()
    return True


def cancel(jid: str) -> bool:
    j = get(jid)
    if not j or j["status"] not in ("queued", "running"):
        return False
    _update(j["id"], status="cancelled", step="Cancelled", finished=time.time())
    p = _ctx.get("proc")
    if j["status"] == "running" and p and p.poll() is None:
        subprocess.run(["taskkill", "/PID", str(p.pid), "/T", "/F"], capture_output=True,
                       creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    return True


# ── tools for the assistant ────────────────────────────────────────────────

def edit_video(path: str, style: str = "vlog", request: str = "") -> str:
    """Edit a video automatically (cut silences and mistakes, captions, music, colour) and show a preview in the app.
    Use for any request to edit, cut or make a vlog/2D/cartoon/cinematic/reel/podcast video. The original is never
    changed. It runs in the background; tell the user it started and the preview will open when it is ready.

    Args:
        path: The video's full path, or just its name (searched on Desktop, Videos, Downloads, Documents).
        style: vlog, 2d (cartoon look), cinematic, reel (9:16 vertical), podcast or clean.
        request: Any extra wishes in the user's own words, e.g. "no music, big captions, title: Summer trip".
    """
    s = style_from(style) or style_from(request) or "vlog"
    try:
        j = submit(path, s, opts_from_request(request), request=request)
    except ValueError as e:
        return str(e)
    return (f"Started a {s} edit of {Path(j['input']).name}. It runs on the GPU and usually takes 1-3 minutes; "
            f"the preview opens in the app when it's done (job {j['id']}).")


def change_video_edit(request: str, style: str = "", job: str = "last") -> str:
    """Change the last video edit (or a given job) and re-render it quickly, e.g. "remove the music", "bigger captions",
    "make it vertical", "black and white", "faster", "less cutting", "title: My trip", or a new style.

    Args:
        request: The change in the user's own words.
        style: Optional new style: vlog, 2d, cinematic, reel, podcast or clean.
        job: Job id, or "last".
    """
    try:
        j = change(job, request, style)
    except ValueError as e:
        return str(e)
    return f"Making version {j['version']} ({j['style']}) with your change. The preview will update in a minute."


def video_jobs_status() -> str:
    """Show the state of recent video edits (running, done, failed) and where the files are."""
    jl = jobs()[-5:]
    if not jl:
        return "No video edits yet."
    return "\n".join(f"{j['id']}: {Path(j['input']).name} → {j['style']} v{j.get('version', 1)}: {j['status']}"
                     f"{' (' + j['step'] + ')' if j['status'] == 'running' else ''}"
                     f"{' → ' + j['output'] if j['status'] == 'done' else ''}"
                     f"{' — ' + (j.get('error') or '') if j['status'] == 'error' else ''}" for j in jl)
