"""Showing a draft to somebody else: as one file that plays anywhere, or as a link to this computer. They write notes at a time and approve.
Nothing leaves this computer by itself: the file is sent by the person, and the link reaches as far as the studio does (this computer, or the own network when that is on)."""
from __future__ import annotations

import argparse
import base64
import json
import re
import secrets
import threading
import time
from pathlib import Path

from . import config, review, studio
from .accounts import Problem

HOME = config.DATA / "studio" / "review" / "links"
PAGE = Path(__file__).with_name("review_page.html")
MOST_MB = 700  # a page with more than this inside does not open in every browser
_lock = threading.RLock()


# ── the draft ──────────────────────────────────────────────────────────────────
def draft(pr: dict, out: Path, tell=lambda p: None, size: int = 720) -> None:
    from . import cli
    if studio.duration(pr) <= 0:
        raise Problem("The timeline is empty.")
    try:
        cli.film(pr, out, argparse.Namespace(quality="draft", size=min(size, pr["w"], pr["h"]), fps=None, start=None, end=None, codec="h264", gpu=None, aspect=None), tell)
    except cli.Stop as e:
        raise Problem(str(e)) from None


def _facts(pr: dict) -> dict:
    return {"film": pr["id"], "cut": review._sig(pr), "name": pr["name"], "seconds": round(studio.duration(pr), 3), "fps": pr.get("fps", 30), "made": time.strftime("%Y-%m-%d")}


def html(d: dict, video: Path | None = None) -> str:
    page = PAGE.read_text(encoding="utf-8")
    a, b = page.split("VIDEO", 1)
    a = a.replace(">DATA<", ">" + json.dumps(d, ensure_ascii=False).replace("<", "\\u003c") + "<")
    return a + (base64.b64encode(video.read_bytes()).decode() if video else "") + b


def file(pr: dict, out: Path | None = None, tell=lambda p: None, over: bool = False) -> Path:
    """One HTML file with the draft in it."""
    from . import cli
    out = cli.place(Path(out) if out else studio.OUT_DIR / f"{cli.bare(pr['name'])} review.html", over)
    with cli.workplace() as d:
        draft(pr, d / "draft.mp4", tell)
        if (d / "draft.mp4").stat().st_size > MOST_MB * 750_000:
            raise Problem("This film is too long for one file. Make a link instead, or send the film in parts.")
        part = out.with_name(f".{out.name}.part")
        part.write_text(html({**_facts(pr), "mode": "file"}, d / "draft.mp4"), encoding="utf-8", newline="\n")
        part.replace(out)
    return out


# ── a link ─────────────────────────────────────────────────────────────────────
def _all() -> list[dict]:
    out = []
    for f in HOME.glob("*.json"):
        try:
            out.append(json.loads(f.read_text(encoding="utf-8")))
        except (OSError, ValueError):
            continue
    return out


def _drop(x: dict) -> None:
    for f in HOME.glob(f"{x['id']}.*"):
        f.unlink(missing_ok=True)


def tidy() -> None:
    """Links that ended, with their drafts."""
    for x in _all():
        if time.time() > x["ends"]:
            _drop(x)


def link(pr: dict, days: float = 7, tell=lambda p: None) -> dict:
    tidy()
    HOME.mkdir(parents=True, exist_ok=True)
    x = {"id": secrets.token_hex(6), "key": secrets.token_urlsafe(24), "ends": time.time() + max(1 / 24, min(30.0, float(days or 7))) * 86400, "at": time.time(), **_facts(pr)}
    draft(pr, HOME / f"{x['id']}.mp4", tell)
    _write(x)
    return x


def _write(x: dict) -> None:
    f = HOME / f"{x['id']}.json"
    tmp = f.with_suffix(".tmp")
    tmp.write_text(json.dumps(x, ensure_ascii=False), encoding="utf-8")
    tmp.replace(f)


def links(pid: str) -> list[dict]:
    tidy()
    return [{k: x[k] for k in ("id", "key", "ends", "at", "cut")} for x in sorted(_all(), key=lambda x: -x["at"]) if x["film"] == pid]


def end(pid: str, lid: str) -> None:
    for x in _all():
        if x["film"] == pid and x["id"] == lid:
            _drop(x)


def by_key(key: str) -> dict:
    if re.fullmatch(r"[\w-]{20,60}", str(key or "")):
        for x in _all():
            if secrets.compare_digest(x["key"], key) and time.time() < x["ends"]:
                return x
    raise Problem("This link has ended. Ask for a new one.")


def seen(x: dict) -> dict:
    """What the page of a link shows: the notes that came through this link, with the answers to them."""
    l = [n for n in review._read(x["film"])["notes"] if n.get("link") == x["id"]]
    ok = review._read(x["film"])["ok"] or {}
    return {"notes": [{k: n[k] for k in ("t", "text", "by", "reply", "done") if k in n} | ({"at": n["place"]} if n.get("place") else {}) for n in l], "ok": ok.get("link") == x["id"]}


def page(x: dict) -> str:
    return html({**{k: x[k] for k in ("film", "cut", "name", "seconds", "fps", "made")}, "mode": "link", "ends": time.strftime("%Y-%m-%d", time.localtime(x["ends"])), **seen(x)})


# ── what comes back ────────────────────────────────────────────────────────────
def _name(v) -> str:
    return re.sub(r"[\x00-\x1f<>]", " ", str(v or "")).strip()[:60] or "A reviewer"


def take(pr: dict, body: dict, x: dict | None = None) -> dict:
    """Notes and an OK from somebody else, through a link or from an answer file."""
    notes = body.get("notes") or []
    if not isinstance(notes, list) or not all(isinstance(n, dict) for n in notes):
        raise Problem("This is not an answer to a review.")
    by, new, long = _name(body.get("by")), [], max(studio.duration(pr), 0.0)
    for n in notes[:review.MOST]:
        text = str(n.get("text") or "").strip()[:2000]
        try:
            t, spot = float(n.get("t") or 0), [round(min(1.0, max(0.0, float(v))), 3) for v in (n.get("at") or [])[:2]]
        except (TypeError, ValueError):
            continue
        if text and t == t:
            new.append({"id": secrets.token_hex(3), "t": round(max(0.0, min(t, long)), 2), "text": text, "at": time.time(), "by": by, **({"place": spot} if len(spot) == 2 else {}), **({"link": x["id"]} if x else {})})
    with review._lock:
        d = review._read(pr["id"])
        had = {(n.get("by"), n["t"], n["text"]) for n in d["notes"]}  # the same answer read twice
        new = [n for n in new if (n["by"], n["t"], n["text"]) not in had]
        if len(d["notes"]) + len(new) > review.MOST:
            raise Problem(f"There are too many notes on this film already ({review.MOST}).")
        d["notes"] += new
        if new:
            d["ok"] = None
        cut = str(x["cut"] if x else body.get("cut") or "")
        if body.get("ok") is True:
            d["ok"] = {"cut": cut, "at": time.time(), "by": by, **({"link": x["id"]} if x else {})}
        elif body.get("ok") is False and x and (d["ok"] or {}).get("link") == x["id"]:
            d["ok"] = None
        review._write(pr["id"], d)
    return {"added": len(new), "by": by, "ok": body.get("ok") is True, "older": cut != review._sig(pr)}


def read_answer(pr: dict, body: dict) -> dict:
    if body.get("fulato_review") != 1:
        raise Problem("This is not an answer file. The person who looked at the film gets it with “Save my answer”.")
    if body.get("film") != pr["id"]:
        raise Problem(f"This answer is about another film: “{str(body.get('name') or '')[:60]}”.")
    return take(pr, body)
