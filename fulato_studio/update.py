"""New versions. The studio looks for a finished release when it starts, checks it, and installs it when nobody works with it.

A release is a zip and a small release.json beside it (tools/release.py makes both). Only files of the program are replaced:
nothing in data/, models/ or logs/ is touched. The files of the last version are kept, so it can come back.
This file uses only the standard library, because it runs while the rest of the program is being replaced."""
from __future__ import annotations

import contextlib
import hashlib
import json
import logging
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import zipfile
from pathlib import Path, PurePosixPath

from . import VERSION

ROOT = Path(__file__).resolve().parent.parent
HOME = ROOT / "data" / "update"
SITE = "https://github.com/mahbub9179/fulato-studio"
KEEP_OUT = {"data", "models", "logs", ".venv", ".git", "plan", "node_modules", "uv"}  # an update never writes here
MOST = 400 << 20
QUIET = 180  # seconds without a page, an AI app or a job
log = logging.getLogger("fulato_studio.update")
state: dict = {"step": "", "pct": 0, "error": "", "new": None, "looked": 0.0}
last_use = [time.time()]
_lock = threading.Lock()


class Bad(Exception):
    """Why a version was not installed, in words for the person."""


def source() -> str:
    return (os.environ.get("FULATO_UPDATE_FROM") or f"{SITE}/releases/latest/download").rstrip("/")


def number(v: str) -> tuple[int, int, int]:
    m = re.fullmatch(r"v?(\d{1,4})\.(\d{1,4})\.(\d{1,4})", str(v).strip())
    return tuple(int(x) for x in m.groups()) if m else (0, 0, 0)  # type: ignore[return-value]


def _open(name: str):
    return urllib.request.urlopen(urllib.request.Request(f"{source()}/{name}", headers={"User-Agent": "fulato-studio"}), timeout=20)


def _read(f: Path) -> dict:
    try:
        x = json.loads(f.read_text(encoding="utf-8"))
        return x if isinstance(x, dict) else {}
    except (OSError, ValueError):
        return {}


def _write(f: Path, x) -> None:
    f.parent.mkdir(parents=True, exist_ok=True)
    tmp = f.with_name(f.name + ".tmp")
    tmp.write_text(json.dumps(x, indent=1), encoding="utf-8")
    os.replace(tmp, f)


def today() -> str:
    return time.strftime("%Y-%m-%d", time.gmtime())


def due() -> bool:
    """Once a day, also when the studio is started often. After a failure it tries again an hour later."""
    return _read(HOME / "looked.json").get("day") != today() and time.time() - state["looked"] > 3600


# ── looking and loading ──
def look() -> dict | None:
    """The newest release when it is newer than this one. Nothing about this computer is sent."""
    state["looked"] = time.time()
    try:
        with _open("release.json") as r:
            x = json.loads(r.read(1 << 16))
    except urllib.error.HTTPError as e:
        if e.code == 404:  # there is no release yet
            state.update(new=None, error="")
            _write(HOME / "looked.json", {"day": today()})
            return None
        raise Bad(f"The update page answered {e.code}.") from None
    except (OSError, ValueError):
        raise Bad("The update page can't be reached. Check the internet connection.") from None
    name, sha = str(x.get("file", "")), str(x.get("sha256", "")).lower()
    if number(x.get("version", "")) == (0, 0, 0) or not re.fullmatch(r"[\w.-]{1,80}\.zip", name) or not re.fullmatch(r"[0-9a-f]{64}", sha):
        raise Bad("The update page has no release that can be read.")
    new = {"version": ".".join(map(str, number(x["version"]))), "file": name, "sha256": sha, "size": int(x.get("size") or 0), "commit": str(x.get("commit", ""))[:40], "notes": str(x.get("notes", ""))[:4000]}
    state.update(new=new if number(new["version"]) > number(VERSION) else None, error="")
    _write(HOME / "looked.json", {"day": today()})
    return state["new"]


def _clone() -> bool:
    return (ROOT / ".git").exists()


def _git(*a: str, ok: bool = False) -> str:
    try:
        r = subprocess.run(["git", *a], cwd=ROOT, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=300, stdin=subprocess.DEVNULL,
                           env={**os.environ, "GIT_TERMINAL_PROMPT": "0"}, creationflags=0x08000000 if os.name == "nt" else 0)
    except (OSError, subprocess.TimeoutExpired):
        raise Bad("Git did not answer, and this copy was made with it.") from None
    if r.returncode and not ok:
        raise Bad("Git could not bring the new version: " + (r.stderr.strip().splitlines() or ["no reason given"])[-1][:200])
    return r.stdout.strip() if not r.returncode else ""


def load(new: dict) -> None:
    """Brings the release to this computer and checks it. After this it is ready, and nothing has changed yet."""
    v = new["version"]
    if _read(HOME / "ready.json").get("sha256") == new["sha256"]:
        return
    if _clone():
        if _git("status", "--porcelain", "--untracked-files=no"):
            raise Bad("Files of the studio were changed by hand on this computer, so it is not updated by itself. Update it with git.")
        _git("fetch", "--quiet", "origin", f"refs/tags/v{v}:refs/tags/v{v}")
        at = _git("rev-parse", f"v{v}^{{commit}}")
        if not new["commit"] or at != new["commit"]:
            raise Bad("The new version is not the one that was announced, so it was not used.")
        if _git("merge-base", "HEAD", at) != _git("rev-parse", "HEAD"):
            raise Bad("This copy has changes of its own, so it is not updated by itself. Update it with git.")
        return _write(HOME / "ready.json", {**new, "how": "git"})
    pack, part, h, got = HOME / new["file"], HOME / (new["file"] + ".part"), hashlib.sha256(), 0
    HOME.mkdir(parents=True, exist_ok=True)
    state.update(step="Loading the new version", pct=0)
    try:
        with _open(new["file"]) as r, open(part, "wb") as f:
            while b := r.read(1 << 20):
                got += len(b)
                if got > MOST:
                    raise Bad("The new version is larger than expected, so it was not used.")
                f.write(b)
                h.update(b)
                state["pct"] = min(99, round(got * 100 / (new["size"] or MOST)))
        if h.hexdigest() != new["sha256"]:
            raise Bad("The new version did not arrive whole (checksum), so it was not used.")
        os.replace(part, pack)
        check(pack, v)
        _write(HOME / "ready.json", {**new, "how": "zip"})
    except OSError as e:
        raise Bad(f"The new version could not be loaded: {e}") from None
    finally:
        part.unlink(missing_ok=True)
        state.update(step="", pct=0)


def check(pack: Path, v: str) -> list[str]:
    """The files in the zip. Refused when one of them would land outside the program, or when it is another version."""
    try:
        with zipfile.ZipFile(pack) as z:
            names = [i.filename for i in z.infolist() if not i.is_dir()]
            if sum(i.file_size for i in z.infolist()) > MOST * 3:
                raise Bad("The new version is larger than expected, so it was not used.")
            for n in names:
                p = PurePosixPath(n)
                if p.is_absolute() or "\\" in n or ":" in n or ".." in p.parts or not p.parts or set(p.parts) & KEEP_OUT:
                    raise Bad("The new version has a file in a wrong place, so it was not used.")
            if f'VERSION = "{v}"' not in z.read("fulato_studio/__init__.py").decode("utf-8") or "install.py" not in names:
                raise Bad("The file is not the version it says, so it was not used.")
            return names
    except (zipfile.BadZipFile, KeyError, UnicodeDecodeError):
        raise Bad("The new version can't be opened, so it was not used.") from None


# ── installing ──
def _python() -> str:
    own = ROOT / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    return str(own if own.is_file() else sys.executable)


def _setup(v: str, say) -> None:
    """The new version's own setup (it does only what changed), then a look whether it starts."""
    say("Setting up")
    quiet = {"cwd": ROOT, "stdin": subprocess.DEVNULL, "creationflags": 0x08000000 if os.name == "nt" else 0, "env": {**os.environ, "PYTHONUTF8": "1"}}
    HOME.mkdir(parents=True, exist_ok=True)
    for d in list((ROOT / "fulato_studio").rglob("__pycache__")):  # Python takes a file of the same length and second for the old one
        shutil.rmtree(d, ignore_errors=True)
    try:
        with open(HOME / "setup.log", "w", encoding="utf-8") as f:
            if subprocess.run([_python(), "install.py"], stdout=f, stderr=f, timeout=3600, **quiet).returncode:
                raise Bad("The setup of the new version did not finish. The reason is in data/update/setup.log.")
        r = subprocess.run([_python(), "-c", "import fulato_studio.server, fulato_studio as f; print(f.VERSION)"], capture_output=True, text=True, timeout=300, **quiet)
    except (OSError, subprocess.TimeoutExpired):
        raise Bad("The setup of the new version did not finish.") from None
    if r.stdout.strip().splitlines()[-1:] != [v]:
        raise Bad("The new version did not start.")


def _put(back: Path) -> None:
    """The files of the last version go back to their places, and what came new goes away."""
    x = _read(back / "files.json")
    for n in x.get("new", []):
        (ROOT / n).unlink(missing_ok=True)
    for n in x.get("old", []):
        (ROOT / n).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(back / "files" / n, ROOT / n)


def _files(pack: Path, v: str) -> Path:
    names, back = check(pack, v), HOME / "back" / VERSION
    gone = [n for n in _read(HOME / "files.json").get("files", []) if n not in names and not set(PurePosixPath(n).parts) & KEEP_OUT and ".." not in n and (ROOT / n).is_file()]
    shutil.rmtree(back, ignore_errors=True)
    with zipfile.ZipFile(pack) as z:
        change = [n for n in names if not (ROOT / n).is_file() or (ROOT / n).read_bytes() != z.read(n)]
        old = [n for n in [*change, *gone] if (ROOT / n).is_file()]
        for n in old:
            to = back / "files" / n
            to.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(ROOT / n, to)
        _write(back / "files.json", {"old": old, "new": [n for n in change if n not in old], "version": VERSION, "files": _read(HOME / "files.json").get("files", [])})
        try:
            for n in change:
                to, info = ROOT / n, z.getinfo(n)
                to.parent.mkdir(parents=True, exist_ok=True)
                tmp = to.with_name(to.name + ".new")
                tmp.write_bytes(z.read(n))
                if os.name != "nt" and (info.external_attr >> 16) & 0o111:
                    tmp.chmod(0o755)
                os.replace(tmp, to)
            for n in gone:
                (ROOT / n).unlink(missing_ok=True)
        except OSError as e:
            _put(back)
            raise Bad(f"A file could not be replaced ({e}), so everything stays as it was.") from None
    _write(HOME / "files.json", {"files": names})
    return back


def install(say=lambda s: None) -> str:
    """Puts the loaded version in place. When it does not work, the version before comes back by itself. Returns the version."""
    r = _read(HOME / "ready.json")
    v = r.get("version", "")
    if number(v) <= number(VERSION):
        (HOME / "ready.json").unlink(missing_ok=True)
        return ""
    with _alone():
        say(f"Installing {v}")
        if r.get("how") == "git":
            was = _git("rev-parse", "HEAD")
            _git("merge", "--ff-only", "--quiet", r["commit"])
            undo = lambda: _git("checkout", "--quiet", "--detach", was)  # noqa: E731
            _write(HOME / "last.json", {"version": VERSION, "how": "git", "commit": was, "from": v})
        else:
            pack = HOME / r["file"]
            if not pack.is_file() or hashlib.sha256(pack.read_bytes()).hexdigest() != r["sha256"]:
                (HOME / "ready.json").unlink(missing_ok=True)
                raise Bad("The loaded file was changed, so it was not used.")
            back = _files(pack, v)
            undo = lambda: _put(back)  # noqa: E731
            _write(HOME / "last.json", {"version": VERSION, "how": "zip", "from": v})
        (HOME / "ready.json").unlink(missing_ok=True)
        try:
            _setup(v, say)
        except Bad as e:
            say("Going back to the version before")
            undo()
            _write(HOME / "skip.json", {"version": v, "why": str(e)})
            (HOME / "last.json").unlink(missing_ok=True)
            with contextlib.suppress(Bad):
                _setup(VERSION, say)
            raise
        for old in (HOME / "back").glob("*"):  # one version back is kept
            if old.name != VERSION:
                shutil.rmtree(old, ignore_errors=True)
        for z in HOME.glob("*.zip"):
            z.unlink(missing_ok=True)
        _write(HOME / "done.json", {"version": v, "from": VERSION, "at": int(time.time()), "notes": r.get("notes", "")})
    return v


def go_back(say=lambda s: None) -> str:
    x = _read(HOME / "last.json")
    if not x or x.get("from") != VERSION:
        raise Bad("There is no earlier version to go back to.")
    with _alone():
        say(f"Going back to {x['version']}")
        if x["how"] == "git":
            if _git("status", "--porcelain", "--untracked-files=no"):
                raise Bad("Files of the studio were changed by hand on this computer. Go back with git.")
            _git("checkout", "--quiet", "--detach", x["commit"])
        else:
            back = HOME / "back" / x["version"]
            if not (back / "files.json").is_file():
                raise Bad("The files of the earlier version are gone.")
            _put(back)
            _write(HOME / "files.json", {"files": _read(back / "files.json").get("files", [])})
        _write(HOME / "skip.json", {"version": VERSION, "why": "You went back to the version before."})
        (HOME / "last.json").unlink(missing_ok=True)
        (HOME / "ready.json").unlink(missing_ok=True)
        _setup(x["version"], say)
    return x["version"]


# ── one at a time ──
def _alive(pid: int) -> bool:
    try:
        import psutil
        return psutil.pid_exists(pid)
    except ImportError:
        return False


@contextlib.contextmanager
def _alone():
    f = HOME / "installing.json"
    if (x := _read(f)) and x.get("pid") != os.getpid() and _alive(int(x.get("pid") or 0)) and time.time() - x.get("at", 0) < 3600:
        raise Bad("An update is being installed right now.")
    _write(f, {"pid": os.getpid(), "at": time.time()})
    try:
        yield
    finally:
        f.unlink(missing_ok=True)


def wait_for_other(most: float = 900) -> None:
    """Another start of the studio is replacing files: wait until it is done."""
    end = time.time() + most
    while (x := _read(HOME / "installing.json")) and x.get("pid") != os.getpid() and _alive(int(x.get("pid") or 0)) and time.time() < end:
        time.sleep(0.5)


@contextlib.contextmanager
def using():
    """A command (fulato render ...) works with the files: no update meanwhile."""
    f = HOME / "using" / str(os.getpid())
    with contextlib.suppress(OSError):
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text("", encoding="utf-8")
    try:
        yield
    finally:
        with contextlib.suppress(OSError):
            f.unlink(missing_ok=True)


def commands() -> bool:
    on = False
    for f in (HOME / "using").glob("*"):
        if f.name.isdigit() and _alive(int(f.name)):
            on = True
        else:
            f.unlink(missing_ok=True)
    return on


# ── by itself ──
def status(cfg: dict) -> dict:
    r, last, skip = _read(HOME / "ready.json"), _read(HOME / "last.json"), _read(HOME / "skip.json")
    return {"version": VERSION, "auto": bool(cfg.get("updates", True)), "ready": r.get("version", "") if number(r.get("version", "")) > number(VERSION) else "", "new": (state["new"] or {}).get("version", ""),
            "notes": (state["new"] or r or {}).get("notes", ""), "step": state["step"], "pct": state["pct"], "error": state["error"], "back": last.get("version", "") if last.get("from") == VERSION else "",
            "skipped": skip if skip and number(skip.get("version", "")) > number(VERSION) else None, "done": _read(HOME / "done.json") or None}


def seek(cfg: dict, by_hand: bool = False) -> dict:
    """Looks, and loads what is new. A version that did not work, or that somebody went back from, comes only by hand."""
    with _lock:
        try:
            new = look()
            if new and (by_hand or new["version"] != _read(HOME / "skip.json").get("version")):
                load(new)
        except Bad as e:
            state["error"] = str(e)
            log.warning("update: %s", e)
    return status(cfg)


def watch(cfg: dict, busy, restart) -> None:
    """Runs beside the server: looks once a day, and installs when nobody works here."""
    from . import users

    def go():
        time.sleep(20)
        while True:
            if cfg.get("updates", True):
                if due():
                    seek(cfg)
                users.daily()
                if status(cfg)["ready"] and time.time() - last_use[0] > QUIET and not commands() and not busy():
                    log.info("update: nobody works here, installing")
                    return restart()
            time.sleep(30)
    threading.Thread(target=go, daemon=True, name="updates").start()


def at_start(auto: bool) -> int | None:
    """Before anything else is loaded: a version that is ready goes in now, and the studio starts again as the new one."""
    wait_for_other()
    if not auto or not (v := _read(HOME / "ready.json").get("version")) or number(v) <= number(VERSION) or commands():
        return None
    try:
        if install(lambda s: print(f"  {s} ...", flush=True)):
            return again()
    except Bad as e:
        print(f"  {e} You go on with {VERSION}.", flush=True)
    return None


def again(args: list[str] | None = None) -> int:
    """The studio as the version that is in the folder now. This process only waits for it."""
    return subprocess.call([sys.executable, "-m", "fulato_studio", *(sys.argv[1:] if args is None else args)], cwd=ROOT)
