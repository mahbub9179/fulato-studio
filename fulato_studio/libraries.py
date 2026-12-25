"""My Libraries: folders of this computer that a person registers once (memes, sounds, music, B-roll, brand files). Their files are
listed here with their length, size and words, so that the person and the AI apps find them and put them into any project.

Files stay where they are. Only somebody at the computer adds or removes a library, and nothing outside of these folders is read."""
from __future__ import annotations

import concurrent.futures
import hashlib
import json
import os
import re
import secrets
import sqlite3
import stat
import subprocess
import threading
import time
import unicodedata
from pathlib import Path

from . import studio, studio_media

Problem = studio.Problem
MOUNT = getattr(stat, "IO_REPARSE_TAG_MOUNT_POINT", 0xA0000003)  # a folder of Windows that is only a way to another one
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
FILE, DB = studio.DATA / "libraries.json", studio.DATA / "libraries.db"
MOST = 50000  # files of one library
FRESH = 30  # seconds a list of files counts as new
SKIP = {"node_modules", "__pycache__", "system volume information", "$recycle.bin", "recovery"}
KINDS = {**{e: "video" for e in studio.VIDEO_EXT}, **{e: "audio" for e in studio.AUDIO_EXT}, **{e: "image" for e in studio.IMAGE_EXT | studio_media.PHOTO_EXT}}
ASKED = {"video": "video", "picture": "image", "music": "audio", "sound": "audio"}
_lock, _start = threading.RLock(), threading.Lock()
_busy: dict[str, threading.Thread] = {}
_seen: dict[str, float] = {}


# ── the libraries themselves ──────────────────────────────────────────────────
def _all() -> dict:
    return studio._read(FILE) or {}


def mine(uid: str) -> list[dict]:
    return _all().get(uid) or []


def _keep(uid: str, l: list[dict]) -> None:
    studio._write(FILE, {**_all(), uid: l})


def _here(admin: bool, local: bool) -> None:
    if not (admin and local):
        raise Problem("Only the person at this computer can choose its folders.")


def _words(v) -> list[str]:
    l = v if isinstance(v, list) else str(v or "").split(",")
    return list(dict.fromkeys(" ".join(str(x).split())[:40] for x in l if str(x).strip()))[:20]


def add(uid: str, admin: bool, local: bool, folder: str, name: str = "", tags=None) -> dict:
    _here(admin, local)
    d = Path(str(folder or "").strip().strip('"'))
    if not (d.is_absolute() and d.is_dir()):
        raise Problem("The folder was not found.")
    given, d = os.path.normpath(d), d.resolve()
    closed = [studio.DATA, *(os.environ[k] for k in ("SystemRoot", "ProgramFiles", "ProgramFiles(x86)", "ProgramData") if os.environ.get(k)), *(["/etc", "/usr", "/proc", "/sys", "/System", "/Library"] if os.name != "nt" else [])]
    if d in (h := Path.home().resolve(), *h.parents) or any(d == Path(c).resolve() or Path(c).resolve() in d.parents for c in closed):
        raise Problem("Choose a folder with media in it, not your whole home folder, the system's drive or a folder of the system.")
    with _lock:
        l = mine(uid)
        if any(Path(x["dir"]) == d for x in l):
            raise Problem("This folder is a library already.")
        if len(l) >= 50:
            raise Problem("There are already 50 libraries. Remove one first.")
        one = {"id": secrets.token_hex(5), "dir": str(d), "name": " ".join(str(name or "").split())[:60] or d.name, "tags": _words(tags), "at": round(time.time())}
        if given != str(d):
            one["given"] = given  # the folder as the person wrote it, when that is a link or a short name
        _keep(uid, [*l, one])
    scan(one)
    return state(uid)


def change(uid: str, admin: bool, local: bool, lid: str, name=None, tags=None) -> dict:
    _here(admin, local)
    with _lock:
        l = mine(uid)
        one = next((x for x in l if x["id"] == lid), None)
        if not one:
            raise Problem("Library not found.")
        if name is not None:
            one["name"] = " ".join(str(name).split())[:60] or one["name"]
        if tags is not None:
            one["tags"] = _words(tags)
        _keep(uid, l)
    return state(uid)


def remove(uid: str, admin: bool, local: bool, lid: str) -> dict:
    """The library is taken off the list. Its folder and files are not touched."""
    _here(admin, local)
    with _lock:
        _keep(uid, [x for x in mine(uid) if x["id"] != lid])
        with _db() as c:
            c.execute("DELETE FROM f WHERE lib = ?", (lid,))
    return state(uid)


def state(uid: str) -> dict:
    out = []
    with _db() as c:
        for x in mine(uid):
            n = {k: v for k, v in c.execute("SELECT kind, COUNT(*) FROM f WHERE lib = ? GROUP BY kind", (x["id"],))}
            left = c.execute("SELECT COUNT(*) FROM f WHERE lib = ? AND secs IS NULL", (x["id"],)).fetchone()[0]
            out.append({**x, "files": sum(n.values()), "kinds": n, "reading": left if x["id"] in _busy else 0, "gone": not Path(x["dir"]).is_dir()})
    return {"l": out}


# ── the list of files ─────────────────────────────────────────────────────────
class _db:
    """One connection for a short piece of work."""

    def __enter__(self) -> sqlite3.Connection:
        DB.parent.mkdir(parents=True, exist_ok=True)
        self.c = sqlite3.connect(DB, timeout=20)
        self.c.execute("PRAGMA journal_mode=WAL")
        self.c.execute("CREATE TABLE IF NOT EXISTS f (id TEXT PRIMARY KEY, lib TEXT, rel TEXT, name TEXT, kind TEXT, size INTEGER, mtime REAL, secs REAL, w INTEGER, h INTEGER, sound INTEGER, said TEXT DEFAULT '', tags TEXT DEFAULT '[]')")
        self.c.execute("CREATE INDEX IF NOT EXISTS by_lib ON f (lib)")
        return self.c

    def __exit__(self, kind, *_):
        if kind is None:
            self.c.commit()
        self.c.close()


def _id(lib: str, rel: str) -> str:
    return "local-" + hashlib.sha256(f"{lib}/{rel}".encode()).hexdigest()[:16]


def _walk(root: Path):
    """The media files of a folder and the folders in it. Links are left out: they may lead anywhere."""
    todo, n = [str(root)], 0
    while todo:
        try:
            with os.scandir(todo.pop()) as it:
                for e in it:
                    if e.name.startswith((".", "$")) or e.name.lower() in SKIP or e.is_symlink() or getattr(e.stat(follow_symlinks=False), "st_reparse_tag", 0) == MOUNT:
                        continue
                    if e.is_dir(follow_symlinks=False):
                        todo.append(e.path)
                    elif (k := KINDS.get(os.path.splitext(e.name)[1].lower())) and n < MOST:
                        n += 1
                        yield e, k
        except OSError:
            continue


def _list(one: dict) -> None:
    """Brings the names up to date: quick, also for thousands of files."""
    root = Path(one["dir"])
    if not root.is_dir():
        return  # a drive that is not connected: what was known stays
    with _lock, _db() as c:
        if not any(x["id"] == one["id"] for l in _all().values() for x in l):
            return  # taken off the list in the meantime
        had = {r[0]: (r[1], r[2]) for r in c.execute("SELECT id, size, mtime FROM f WHERE lib = ?", (one["id"],))}
        for e, kind in _walk(root):
            rel = os.path.relpath(e.path, root).replace("\\", "/")
            i, st = _id(one["id"], rel), e.stat(follow_symlinks=False)
            was = had.pop(i, None)
            if was is None:
                c.execute("INSERT INTO f (id, lib, rel, name, kind, size, mtime) VALUES (?, ?, ?, ?, ?, ?, ?)", (i, one["id"], rel, e.name, kind, st.st_size, st.st_mtime))
            elif was != (st.st_size, st.st_mtime):
                c.execute("UPDATE f SET size = ?, mtime = ?, secs = NULL, said = '' WHERE id = ?", (st.st_size, st.st_mtime, i))
        c.executemany("DELETE FROM f WHERE id = ?", [(i,) for i in had])
    _seen[one["id"]] = time.time()


def _look(p: Path, kind: str) -> tuple:
    """Length, size, sound, and the words that are written in the file (title, artist, genre, comment)."""
    try:
        r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration:format_tags:stream=codec_type,width,height:stream_disposition=attached_pic", "-of", "json", str(p)], capture_output=True, timeout=20, creationflags=NO_WINDOW)
        d = json.loads(r.stdout or b"{}")
    except (subprocess.TimeoutExpired, ValueError, OSError):
        return 0.0, 0, 0, 0, ""
    f, s = d.get("format") or {}, d.get("streams") or []
    v = next((x for x in s if x.get("codec_type") == "video" and not (x.get("disposition") or {}).get("attached_pic")), {})
    t = {k.lower(): str(x) for k, x in (f.get("tags") or {}).items()}
    said = " ".join(t[k] for k in ("title", "artist", "album", "genre", "comment", "description", "keywords") if t.get(k))[:400]
    try:
        secs = float(f.get("duration") or 0) if kind != "image" else 0.0
    except ValueError:
        secs = 0.0
    return round(secs, 2), int(v.get("width") or 0), int(v.get("height") or 0), int(any(x.get("codec_type") == "audio" for x in s)), said


def _details(one: dict) -> None:
    """Looks into the files that are new or changed, four at a time, in the background."""
    root = Path(one["dir"])
    while True:
        with _db() as c:
            l = c.execute("SELECT id, rel, kind FROM f WHERE lib = ? AND secs IS NULL LIMIT 64", (one["id"],)).fetchall()
        if not l or not root.is_dir():
            return
        with concurrent.futures.ThreadPoolExecutor(4) as ex:
            got = list(ex.map(lambda r: (*_look(root / r[1], r[2]), r[0]), l))
        with _lock, _db() as c:
            c.executemany("UPDATE f SET secs = ?, w = ?, h = ?, sound = ?, said = ? WHERE id = ?", got)


def scan(one: dict, wait: float = 3) -> None:
    """The names now (as long as `wait` allows), the details after that."""
    with _start:
        t = _busy.get(one["id"])
        if t is None:
            listed = threading.Event()

            def go():
                try:
                    _list(one)
                    listed.set()
                    _details(one)
                finally:
                    listed.set()
                    _busy.pop(one["id"], None)
            t = _busy[one["id"]] = threading.Thread(target=go, daemon=True, name="library")
            t.listed = listed
            t.start()
    t.listed.wait(wait)


# ── finding ───────────────────────────────────────────────────────────────────
def _plain(s: str) -> str:
    """Small letters without accents, so that "café" and "cafe" are the same word. Signs of other scripts stay."""
    s = unicodedata.normalize("NFKD", s.casefold())
    return unicodedata.normalize("NFC", "".join(c for c in s if not 0x300 <= ord(c) <= 0x36F))


def _split(s: str) -> list[str]:
    return [w for w in re.split(r"[\s_\-.,;:!?/\\()\[\]{}'\"&+#]+", _plain(re.sub(r"(?<=[a-z])(?=[A-Z])", " ", s))) if w]


def _score(want: list[str], fields: list[tuple[float, list[str]]]) -> float:
    """How well a file fits; 0 when a word is missing everywhere. Whole words count more than beginnings, the name more than the folder."""
    total = 0.0
    for w in want:
        best = 0.0
        for weight, have in fields:
            for h in have:
                k = 1.0 if h == w else 0.7 if h.startswith(w) or (len(h) > 3 and w.startswith(h)) else 0.4 if len(w) > 2 and w in h else 0
                best = max(best, k * weight)
        if not best:
            return 0.0
        total += best
    return total / max(1, len(want))


def find(uid: str, q: str = "", kind: str = "", library: str = "", count: int = 20, page: int = 1) -> dict:
    libs = mine(uid)
    if library:
        libs = [x for x in libs if library in (x["id"], x["name"])] or [x for x in libs if _plain(library) in _plain(x["name"])]
        if not libs:
            raise Problem(f"There is no library called “{library[:60]}”. There are: {', '.join(x['name'] for x in mine(uid)) or 'none yet'}.")
    if not libs:
        return {"found": [], "libraries": [], "say": "No library is set up yet. The person adds folders in the editor: Media page, My Libraries, Add a folder."}
    for x in libs:
        if time.time() - _seen.get(x["id"], 0) > FRESH:
            scan(x)
    want, by, out = _split(q), {x["id"]: x for x in libs}, []
    k = ASKED.get(kind, kind)
    with _db() as c:
        rows = c.execute(f"SELECT id, lib, rel, name, kind, size, mtime, secs, w, h, sound, said, tags FROM f WHERE lib IN ({','.join('?' * len(by))})" + (" AND kind = ?" if k else ""), (*by, *([k] if k else []))).fetchall()
    for i, lib, rel, name, kd, size, mtime, secs, w, h, sound, said, tags in rows:
        x, own = by[lib], json.loads(tags or "[]")
        where = rel.split("/")[:-1]
        around = _split(" ".join([*where, x["name"], *x["tags"]]))
        if kind in ("music", "sound") and secs:  # both are sounds: the folder says which, else the length does
            told = "music" if {"music", "songs", "song", "bgm"} & set(around) else "sound" if {"sfx", "sound", "sounds", "effects", "fx"} & set(around) else "music" if secs >= 30 else "sound"
            if told != kind:
                continue
        fit = _score(want, [(1.0, _split(Path(name).stem)), (1.0, _split(" ".join(own))), (0.7, _split(said or "")), (0.6, around)]) if want else 1.0
        if fit:
            out.append((fit, mtime, {"id": i, "name": name, "kind": kd, "library": x["name"], **({"folder": "/".join(where)} if where else {}), **({"seconds": secs} if secs else {}), **({"size": f"{w}x{h}"} if w else {}),
                                     **({"sound": bool(sound)} if kd == "video" and secs else {}), **({"tags": own} if own else {}), **({"about": said} if said else {})}))
    out.sort(key=lambda r: (-round(r[0], 2), -r[1]))
    n, page = max(1, min(100, count)), max(1, page)
    return {"found": [r[2] for r in out[(page - 1) * n:page * n]], "all": len(out), "libraries": [x["name"] for x in libs]}


def _file(uid: str, i: str) -> Path | None:
    """The file behind an id of a search. It has to lie in a library of this person, also after following every link."""
    with _db() as c:
        r = c.execute("SELECT lib, rel FROM f WHERE id = ?", (str(i),)).fetchone()
    one = next((x for x in mine(uid) if r and x["id"] == r[0]), None)
    if not one:
        return None
    root = Path(one["dir"]).resolve()
    p = (root / r[1]).resolve()
    return p if root in p.parents and p.is_file() else None


def inside(uid: str, path: str) -> Path | None:
    """The file of a whole path when it lies in a library of this person, also after following every link. A path that points elsewhere is not even looked at."""
    p = os.path.normpath(str(path or "").strip().strip('"'))
    if not os.path.isabs(p) or Path(p).suffix.lower() not in KINDS:
        return None
    for one in mine(uid):
        top = next((t for t in map(os.path.normpath, (one["dir"], one.get("given") or one["dir"])) if os.path.normcase(p).startswith(os.path.join(os.path.normcase(t), ""))), "")
        if not top:
            continue
        rel, root = Path(os.path.relpath(p, top)), Path(one["dir"]).resolve()
        if any(x.startswith((".", "$")) for x in rel.parts):
            continue
        f = (root / rel).resolve()
        if root in f.parents and f.is_file():
            return f
    return None


def take(uid: str, i: str) -> str:
    """The media id of a file of a library. The file is used where it is: nothing is copied."""
    p = _file(uid, i)
    if not p:
        raise Problem("This file is not in a library any more. Search again.")
    return studio.add_media(p, uid)["id"]


def tag(uid: str, admin: bool, local: bool, i: str, tags) -> dict:
    _here(admin, local)
    if not _file(uid, i):
        raise Problem("This file is not in a library any more. Search again.")
    with _lock, _db() as c:
        c.execute("UPDATE f SET tags = ? WHERE id = ?", (json.dumps(_words(tags), ensure_ascii=False), str(i)))
    return {"tags": _words(tags)}


def picture(uid: str, i: str) -> bytes:
    """A small picture of a file, for the list in the editor."""
    p = _file(uid, i)
    if not p or KINDS.get(p.suffix.lower()) == "audio":
        return b""
    at = ["-ss", "1"] if KINDS.get(p.suffix.lower()) == "video" else []
    for a in ([at, []] if at else [[]]):  # a film shorter than a second has its first picture only
        r = subprocess.run(["ffmpeg", "-v", "error", *a, "-i", str(p), "-frames:v", "1", "-vf", "scale=240:-2", "-f", "image2pipe", "-c:v", "mjpeg", "-"], capture_output=True, timeout=20, creationflags=NO_WINDOW)
        if r.stdout:
            return r.stdout
    return b""
