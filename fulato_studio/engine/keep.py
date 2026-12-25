"""The finished parts of a long film. They are used again only when nothing at all has changed: every file of the film and every setting
goes into the name of their folder."""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import time
from pathlib import Path

WEEK = 7 * 86400


def key(folder: Path, args: list = ()) -> str:
    """A name for exactly this film as it lies in its folder, before anything is made from it."""
    q = hashlib.sha1(json.dumps(list(args)).encode())
    # not what an export itself puts there: a stopped one leaves its notes behind
    for f in sorted(x for x in folder.rglob("*") if x.is_file() and x.suffix != ".log" and not x.name.startswith(("mix-run-", "run-look-")) and "out" not in x.relative_to(folder).parts[:1]):
        z = f.stat().st_size
        q.update(f"{f.relative_to(folder)} {z}".encode())
        with f.open("rb") as r:
            q.update(r.read() if z < 4 << 20 else r.read(1 << 16))
            if z >= 4 << 20:
                r.seek(-(1 << 16), 2)
                q.update(r.read())
    return q.hexdigest()[:20]


def room(d: Path) -> bool:
    """Whether the disk has space for a film twice."""
    while not d.exists() and d != d.parent:
        d = d.parent
    return shutil.disk_usage(d).free > 5 << 30


def home(base: Path, args: list) -> Path:
    d = base / ("film-" + hashlib.sha1(json.dumps(args).encode()).hexdigest()[:20])
    d.mkdir(parents=True, exist_ok=True)
    os.utime(d)
    for f in d.glob("new-*"):  # it was being written when the work stopped
        f.unlink(missing_ok=True)
    return d


def prune(base: Path) -> None:
    """Throws away what nobody went on with for a week."""
    for old in base.glob("*/*"):
        if old.is_dir() and time.time() - old.stat().st_mtime > WEEK:
            shutil.rmtree(old, ignore_errors=True)
