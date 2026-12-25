"""Single pictures of a page or a film, from a browser that stays open for a few minutes, so that the next look is quick."""
from __future__ import annotations

import io
import json
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from .browser import Browser, BrowserError, NoAnswer
from .render import Job, Tab, serve

IDLE = 300
FINE = 3000  # single pictures are asked for by number, in steps so fine that every frame of a film of 24, 25, 30, 50 or 60 has one
_lock = threading.Lock()
_warm: dict = {"browser": None, "used": 0.0, "gpu": True}


def _tidy() -> None:
    while True:
        time.sleep(20)
        with _lock:
            b = _warm["browser"]
            if not b:
                return
            if b.users or time.time() - _warm["used"] < IDLE:
                continue
            _warm["browser"] = None
        b.close()
        return


class warm:
    """`with warm() as browser`: the open browser, or a new one when there is none or it has ended."""

    def __enter__(self) -> Browser:
        with _lock:
            b = _warm["browser"]
            if not b or b.dead or b.stuck or b.proc.poll() is not None:
                if b and not b.users:  # else the last one that draws with it closes it
                    b.close()
                b = _warm["browser"] = Browser(_warm["gpu"])
                threading.Thread(target=_tidy, daemon=True, name="warm-browser").start()
            b.users += 1
        self.b = b
        return b

    def __exit__(self, kind, *_):
        with _lock:
            self.b.users -= 1
            _warm["used"] = time.time()
            now = _warm["browser"] is self.b
            if not self.b.users and (not now or self.b.stuck or kind and issubclass(kind, BrowserError)):  # it may be broken: the next one starts fresh
                if now:
                    _warm["browser"] = None
                self.b.close()


def close() -> None:
    with _lock:
        b, _warm["browser"] = _warm["browser"], None
    if b:
        b.close()


def stills(folder: Path, ts: list, width: int = 0, tabs: int = 6, jpeg: bool = False) -> tuple[list, list]:
    """([(seconds, picture)], what the page complained about). `width`: smaller pictures are quicker."""
    from PIL import Image
    ts = sorted(set(ts))
    job = Job(folder, Path(folder) / "still", fps=FINE, fmt="png")
    if width and width < job.w:
        job = Job(folder, Path(folder) / "still", fps=FINE, fmt="png", scale=width / job.w)
    job.server = serve(job)
    many = max(1, min(tabs, len(ts), (os.cpu_count() or 4) // 2))
    size = -(-len(ts) // many)

    def shoot(part: list) -> list:
        tab = Tab(job, b, False)
        try:
            return [(t, tab.shot(round(min(t, max(0.0, job.total - 0.002)) * FINE), "jpeg" if jpeg else "png", 92)) for t in part]
        finally:
            tab.close()
    try:
        with warm() as b, ThreadPoolExecutor(many) as pool:
            got, last = [], None
            for part in pool.map(shoot, [ts[i:i + size] for i in range(0, len(ts), size)]):
                for t, raw in part:
                    last = raw or last  # nothing changed since the picture before
                    im = Image.open(io.BytesIO(last))
                    im.load()
                    got.append((t, im))
        return got, list(dict.fromkeys(getattr(job, "errors_of", [])))
    finally:
        job.halt.set()
        for p in list(job.procs):
            job.end(p)
        job.server.shutdown()
        job.server.server_close()


def visit(folder: Path, f, width: int = 0, top: bool = False):
    """f(tab, job) with one open page of this scene; a second time when the page gives no picture. What it returns, and what the page complained about. `top`: a film without its clips."""
    job = Job(folder, Path(folder) / "still", fps=FINE, fmt="png")
    if width and width < job.w:
        job = Job(folder, Path(folder) / "still", fps=FINE, fmt="png", scale=width / job.w)
    job.server = serve(job)
    try:
        while True:
            try:
                with warm() as b:
                    tab = Tab(job, b, top)
                    try:
                        got = f(tab, job)
                    finally:
                        tab.close()
                break
            except NoAnswer:
                if job.again:
                    raise
                job.again = True  # once more from the start, in a new browser
        return got, list(dict.fromkeys(getattr(job, "errors_of", [])))
    finally:
        job.halt.set()
        for p in list(job.procs):
            job.end(p)
        job.server.shutdown()
        job.server.server_close()


def ask(folder: Path, js: str, t: float = 0) -> tuple:
    """What an expression says in the page at that moment, for checks. (value, complaints)"""
    def f(tab, job):
        tab.page.run(f"__fulatoSeek({float(t)!r},{round(t * FINE)})", 60)
        return tab.page.run(js, 60)
    got, said = visit(folder, f)
    return json.loads(json.dumps(got)), said
