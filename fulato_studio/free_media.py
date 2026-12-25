"""Free pictures, videos, music and sounds from open libraries, for the AI apps: search, download, and who has to be named."""
from __future__ import annotations

import re
import threading
import time

from . import studio, studio_kit, studio_media

CREDITS = studio.DATA / "credits.json"  # who made what was downloaded
KINDS = {"music": "audio", "sound": "audio", "picture": "image", "video": "video", "cutout": "cutout"}
_lock = threading.Lock()


Problem = studio.Problem


def _where(uid: str, kind: str, wish: str) -> list[str]:
    ready = [x["id"] for x in studio_kit.stock_state(uid)["l"] if x["ready"] and kind in x["kinds"]]
    if wish and wish not in ready:
        raise Problem(f"“{wish}” can't be used for this here. Ready: {', '.join(ready)}. Pexels and Pixabay need the person's own free key, in the editor under Media > Free library.")
    return [wish] if wish else ready


def free_of(lic: str) -> bool:
    """Whether a license lets everybody use the file without naming its maker."""
    return bool(re.search(r"\bCC ?0\b|public domain|\bPDM\b|pexels|pixabay", lic, re.I))


def search(uid: str, a: dict) -> dict:
    kind = KINDS.get(str(a.get("kind")))
    if not kind:
        raise Problem(f"kind is one of: {', '.join(KINDS)}.")
    q, out, bad = str(a.get("search") or ""), [], []
    if a.get("kind") == "music" and "music" not in q.lower():
        q += " music"
    wish = str(a.get("library") or "")
    first = _where(uid, kind, wish)
    rest = [x for x in _where(uid, kind, "") if x not in first]
    for who in first + rest:
        if who in rest and out:  # the others only when the chosen library gave nothing
            break
        try:
            for x in studio_kit.stock(uid, who, kind, q, int(a.get("page") or 1))["l"]:
                if re.search(r"\bNC\b|\bND\b|noncommercial|no ?deriv", x["lic"], re.I):  # not free for every film
                    continue
                long = x["secs"]
                if (a.get("kind") == "music" and long and long < 20) or (a.get("kind") == "sound" and long > 30):
                    continue
                out.append({"id": x["id"], "name": x["name"], "library": studio_kit.STOCK[who]["name"], "license": x["lic"] or "see the page", "by": x["by"], "name_the_maker": not free_of(x["lic"]), "page": x["page"],
                            **({"seconds": long} if long else {}), **({"size": f"{x['w']}x{x['h']}"} if x["w"] else {})})
        except (Problem, ValueError, RuntimeError) as e:
            bad.append(f"{studio_kit.STOCK[who]['name']}: {e}")
    if not out and bad:
        raise Problem(" ".join(bad))
    out.sort(key=lambda x: x["name_the_maker"])
    return {"found": out[:max(1, min(40, int(a.get("count") or 15)))], **({"not_answered": bad} if bad else {}), "next": "get_free_media with the ids you want. Then listen to or look at each one (find_beats, view_media) before it goes into the film."}


def _instead(uid: str, i: str) -> list[dict]:
    """Similar files in the other libraries, for one that can't be had now. Nothing is downloaded: the choice stays with the AI app."""
    x = studio_kit._found.get(f"{uid}:{i}")
    if not x:
        return []
    words, l = " ".join(re.findall(r"[^\W\d_]{3,}", x["name"])[:3]), []
    for who in [w for w in _where(uid, x["kind"], "") if w != x["who"]] if words else []:
        try:
            l += [{"id": y["id"], "name": y["name"], "library": studio_kit.STOCK[who]["name"], "license": y["lic"]} for y in studio_kit.stock(uid, who, x["kind"], words, 1)["l"] if not re.search(r"\bNC\b|\bND\b", y["lic"], re.I)][:3]
        except (Problem, ValueError, RuntimeError):
            pass
    return l[:4]


def get(uid: str, ids: list) -> dict:
    got, bad = [], []
    for i in ids[:10]:
        try:
            for _ in range(600):  # one at a time: the studio has one download line
                try:
                    j = studio_kit.stock_add(uid, str(i))
                    break
                except (Problem, ValueError) as e:
                    if "still running" not in str(e):
                        raise
                    time.sleep(0.5)
            else:
                raise Problem("Another download is still running.")
            mine = j["id"]
            while (j := studio_media.job(uid)) and j.get("id") == mine and j["status"] == "running":
                time.sleep(0.3)
            if j.get("status") != "done" or not j.get("result"):
                raise Problem(j.get("error") or "It was stopped.")
            m, c = j["result"]["media"], j["result"]["credit"]
            with _lock:
                l = studio._read(CREDITS) or {}
                l[m["id"]] = {**c, "must": not free_of(c["lic"])}
                studio._write(CREDITS, l)
            got.append((m["id"], m, l[m["id"]]))
        except (Problem, ValueError, RuntimeError) as e:
            other = _instead(uid, str(i)) if len(bad) < 3 else []
            bad.append({"id": i, "why": str(e), **({"similar_elsewhere": other} if other else {})})
    return {"got": got, "bad": bad}


def line(c: dict) -> str:
    return f"“{c['name']}”" + (f" by {c['by']}" if c.get("by") else "") + f", {c.get('lic') or 'license on its page'}, {c.get('page') or c.get('who')}"


def credits_of(pr: dict) -> list[str]:
    """The makers a film has to name, for its description."""
    l = studio._read(CREDITS) or {}
    used = {x.get("media") for k in ("clips", "overlays", "audio") for x in pr.get(k) or []}
    return [line(l[m]) for m in sorted(x for x in used if x) if m in l and l[m].get("must")]
