"""How many people use the studio, without following anybody.

Every studio looks for a new version once a day, and GitHub counts how often that small file was loaded. The count is public and
has no names, addresses or computers in it. This file reads it and keeps one line a day in data/numbers.json, so the difference
between two days tells about how many studios were used."""
from __future__ import annotations

import datetime
import json
import threading
import time
import urllib.error
import urllib.request

from . import update

REPO = "https://api.github.com/repos/mahbub9179/fulato-studio"
KEEP = 400  # days
_lock = threading.Lock()
_tried = [0.0]


def _file():
    return update.HOME.parent / "numbers.json"


def _get(path: str):
    r = urllib.request.Request(REPO + path, headers={"User-Agent": "fulato-studio", "Accept": "application/vnd.github+json"})
    with urllib.request.urlopen(r, timeout=20) as x:
        return json.loads(x.read(4 << 20))


def _day(t: float) -> str:
    return datetime.datetime.fromtimestamp(t, datetime.UTC).strftime("%Y-%m-%d")


def _lines() -> list[dict]:
    return [x for x in update._read(_file()).get("days", []) if isinstance(x, dict) and all(isinstance(x.get(k), int) for k in ("at", "looks", "zips"))]


def _say(days: list[dict], now: dict) -> dict:
    """The lines as numbers a day. Days on which nothing was written down share the difference."""
    rows = []
    for a, b in zip(days, days[1:]):
        n = max(1, round((b["at"] - a["at"]) / 86400))
        rows.append({"from": _day(a["at"]), "days": n, "studios": round(max(0, b["looks"] - a["looks"]) / n)})
    return {"looks": now["looks"], "downloads": now["zips"], "stars": now["stars"], "days": rows[-30:]}


def count() -> dict:
    """The numbers of this moment. Only a person who opens the window, or opened it once, asks for them."""
    with _lock:
        _tried[0] = time.time()
        try:
            files = [a for r in _get("/releases?per_page=100") for a in r["assets"]]
            stars = int(_get("")["stargazers_count"])
            looks = sum(int(a["download_count"]) for a in files if a["name"] == "release.json")
            zips = sum(int(a["download_count"]) for a in files if a["name"].endswith(".zip"))
        except urllib.error.HTTPError as e:
            raise update.Bad("GitHub answers only a few questions an hour. Try again later." if e.code in (403, 429) else f"GitHub answered {e.code}.") from None
        except (OSError, ValueError, KeyError, TypeError):
            raise update.Bad("GitHub can't be reached. Check the internet connection.") from None
        now, days = {"at": int(time.time()), "looks": looks, "zips": zips}, _lines()
        if not days or _day(days[-1]["at"]) != _day(now["at"]):
            days = [*days, now][-KEEP:]
            update._write(_file(), {"days": days})
        return _say(days, {**now, "stars": stars})


def daily() -> None:
    """One line a day while the studio runs, for a person who opened the window before."""
    days = _lines()
    if days and _day(days[-1]["at"]) != _day(time.time()) and time.time() - _tried[0] > 3600:
        try:
            count()
        except update.Bad as e:
            update.log.info("numbers: %s", e)
