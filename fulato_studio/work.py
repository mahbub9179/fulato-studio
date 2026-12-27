"""Which AI app is working right now. While one is, the studio's page is locked: the person watches the work and can stop it.

Only the film the app works on is locked: the person can go on with another one. As long as it is not known which film it is, every page is.

The lock starts with the first thing an AI app changes and ends when the app says it is done (show_to_user), waits for the
person (read_notes), closes, is stopped, or has been silent for a while."""
from __future__ import annotations

import threading
import time

from . import safety

QUIET = 240.0  # an AI may think this long between two steps before the page opens by itself
_lock = threading.RLock()
_now: dict[str, dict] = {}
_last: list = [None]
_hub: list = [None]
_watch: list = [None]


def state() -> dict:
    """What the page has to know: who works, on what, since when."""
    with _lock:
        t = time.time()
        for k in [k for k, x in _now.items() if not x["calls"] and t - x["at"] > QUIET]:
            _now.pop(k)
        if safety.halted():
            _now.clear()
        if not _now:
            return {"on": False}
        name, x = max(_now.items(), key=lambda q: (q[1]["calls"] > 0, q[1]["at"]))
        return {"on": True, "by": name, "text": x["text"], "project": x["project"], "since": round(x["since"], 1), "steps": x["steps"], "active": x["calls"] > 0, "at": round(x["at"], 1),
                "films": sorted({v["project"] for v in _now.values()})}  # "" = not known yet


def tell() -> None:
    s = state()
    if _hub[0] and s != _last[0]:
        _last[0] = s
        _hub[0].emit("studio_work", **s)


def _look() -> None:
    while True:
        time.sleep(4)
        with _lock:
            if not _now:
                _watch[0] = None
                break
        tell()
    tell()


def begin(hub, name: str, text: str, project: str = "", starts: bool = True) -> bool:
    """One step begins. A step that only looks (starts=False) counts while the app is at work, but does not lock the page."""
    with _lock:
        _hub[0] = hub
        x = _now.get(name)
        if not x:
            if not starts:
                return False
            x = _now[name] = {"since": time.time(), "calls": 0, "steps": 0, "text": "", "project": "", "at": 0}
        x["calls"] += 1
        x["at"] = time.time()
        x["steps"] += 1
        x["text"] = text or x["text"]
        if starts and project:  # looking at another film is not working on it
            x["project"] = project
        if not _watch[0]:
            _watch[0] = threading.Thread(target=_look, daemon=True)
            _watch[0].start()
    tell()
    return True


def on_film(name: str, project: str) -> None:
    """The app works on this film from now on: it has just made it."""
    with _lock:
        if name in _now:
            _now[name]["project"] = project
    tell()


def end(name: str) -> None:
    with _lock:
        x = _now.get(name)
        if x:
            x["calls"], x["at"] = max(0, x["calls"] - 1), time.time()
    tell()


def free(name: str = "") -> None:
    """The app is done, waits for the person, or is gone. Without a name: every app."""
    with _lock:
        _now.pop(name, None) if name else _now.clear()
    tell()
