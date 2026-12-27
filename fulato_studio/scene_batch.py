"""Many films from one scene: a table gives the words, colors and pictures, and every row becomes a film of its own.

The films are made one after another in the background and land in Media. When the table belongs to a project, the whole
film is made once for each row as well: the row's scene takes the place of the scene in it, and {{column}} in the titles
of the film becomes what the row says."""
from __future__ import annotations

import base64
import io
import re
import secrets
import shutil
import threading
import time
from contextlib import contextmanager
from pathlib import Path

from . import scene_link, scenes, studio
from .scenes import Problem

MOST = 200
_jobs: dict[str, dict] = {}
_guard = threading.Lock()


def _typed(now: dict, put: dict) -> dict:
    """What a table says is always text: numbers, yes and no, and the names of files become what the field takes."""
    from . import ai_edit
    out = {}
    for k, v in put.items():
        x = now.get(k) or {}
        what = x.get("label") or k
        if k == "seconds" or x.get("type") == "number":
            try:
                v = float(str(v).strip().replace(",", "."))
                v = int(v) if v.is_integer() else v
            except ValueError:
                raise Problem(f"“{v}” is not a number ({'Length' if k == 'seconds' else what}).") from None
        elif x.get("type") == "boolean":
            v = v if isinstance(v, bool) else str(v).strip().lower() in ("1", "yes", "true", "on")
        elif x.get("type") == "color":
            v = str(v).strip()
        elif x.get("type") == "media":
            try:
                v = ai_edit.media_id(str(v).strip())
            except ai_edit.Problem:
                raise Problem(f"“{v}” is not in Media.") from None
        out[k] = v
    return out


@contextmanager
def _copy(sid: str, put: dict):
    """A copy of the scene with these values in it: (its folder, what is known about it). It is gone afterwards."""
    folder, m = scenes._folder(sid), scenes.get(sid)
    work = scenes.SCENES / f".{sid}-{secrets.token_hex(3)}"
    try:
        with scenes._lock(sid):
            shutil.copytree(folder, work, ignore=shutil.ignore_patterns(".*", "frames"))
        now = {x["id"]: x for x in scene_link.listed(work)}
        put = _typed(now, put)
        files, values = scene_link.planned(work, now, put)
        page = work / "index.html"
        if "seconds" in put:
            if not 0.3 <= put["seconds"] <= 3600:
                raise Problem("A scene is between 0.3 seconds and one hour long.")
            files["index.html"] = scene_link._longer(files.get("index.html") or page.read_text(encoding="utf-8"), m["seconds"], put["seconds"])
        for rel, t in files.items():
            (work / rel).write_text(t, encoding="utf-8", newline="\n")
        own = values.pop("", None)
        for v in (own, values):
            if v:
                scenes._set_values(page, v)
        if any(Path(f).suffix in (".tsx", ".ts", ".jsx") for f in files):
            scenes._react(work)
        scenes._tidy(work)
        yield work, {**m, **scenes._root(work)}
    finally:
        shutil.rmtree(work, ignore_errors=True)


def one(sid: str, name: str, put: dict, quality: str = "looks") -> dict:
    """One more film from a scene, with other values for its fields (their ids are those of scene_link.fields). The scene itself stays as it is."""
    with _copy(sid, put) as (work, m):
        return studio.add_media(scenes._film(work, m, f"{m['name']} {name}".strip(), quality)[0], "owner")


def look(sid: str, put: dict, at: float = -1) -> dict:
    """One picture of the scene with the values of a row, before anything is made."""
    from .engine import stills
    with _copy(sid, put) as (work, m):
        t = round(max(0.0, min(at if at >= 0 else m["seconds"] / 2, m["seconds"] - 0.04)), 2)
        try:
            im = stills.stills(work, [t])[0][0][1].convert("RGBA")
        except (RuntimeError, OSError) as e:
            raise Problem("The picture could not be made: " + str(e)[-300:]) from None
    im = (scenes.on_checks(im) if m["see_through"] else im).convert("RGB")
    im.thumbnail((720, 720))
    b = io.BytesIO()
    im.save(b, "JPEG", quality=82)
    return {"at": t, "src": "data:image/jpeg;base64," + base64.b64encode(b.getvalue()).decode()}


def _public(j: dict) -> dict:
    return {k: v for k, v in j.items() if k[0] != "_"}


def state(sid: str) -> dict | None:
    j = _jobs.get(sid)
    return _public(j) if j else None


def start(sid: str, rows, uid: str, admin: bool, whole: dict | None = None, quality: str = "looks", emit=None) -> dict:
    """rows: [{name, put: {field id: value}, fill: {column: value}}]. whole: {project, job}: the film of the project for each row too."""
    m = scenes.get(sid)
    rows = [r for r in rows if isinstance(r, dict)] if isinstance(rows, list) else []
    if not rows:
        raise Problem("The table has no rows.")
    if len(rows) > MOST:
        raise Problem(f"One table makes up to {MOST} films at a time.")
    ids = []
    if whole:
        pr = studio.get(str(whole.get("project") or ""), uid, admin)
        ids = [c["id"] for k in ("clips", "overlays") for c in pr.get(k) or [] if (scene_link.of([c["media"]]).get(c["media"]) or {}).get("scene") == sid]
        if not ids:
            raise Problem("This scene is not in the film. Put it on the timeline first, or make only the scene.")
    with _guard:
        if (_jobs.get(sid) or {}).get("status") == "running":
            raise Problem("This scene is making films already. Wait for them, or stop them first.")
        j = _jobs[sid] = {"id": secrets.token_hex(4), "scene": sid, "name": m["name"], "status": "running", "started": time.time(), "whole": (whole or {}).get("project") or "",
                          "rows": [{"name": re.sub(r"\s+", " ", str(r.get("name") or i + 1)).strip()[:80], "st": "waiting"} for i, r in enumerate(rows)]}
    threading.Thread(target=_work, args=(j, rows, ids, whole, uid, admin, quality if quality in ("draft", "looks", "delivery") else "looks", emit), daemon=True).start()
    return _public(j)


def stop(sid: str) -> dict | None:
    """The film that is being made is finished; the ones after it are not started."""
    if j := _jobs.get(sid):
        j["_halt"] = True
        j["stopping"] = j["status"] == "running"
    return state(sid)


def _work(j: dict, rows: list, ids: list, whole: dict | None, uid: str, admin: bool, quality: str, emit) -> None:
    def tell() -> None:
        if emit:
            emit("studio_films", scene=j["scene"], job=_public(j))
    jobs = []
    try:
        for r, x in zip(rows, j["rows"]):
            if j.get("_halt"):
                x["st"] = "stopped"
                continue
            x.update(st="running")
            tell()
            t = time.time()
            try:
                it = one(j["scene"], x["name"], r.get("put") or {}, quality)
                x.update(st="done", media=it["id"], file=it["name"], secs=round(time.time() - t, 1))
                if whole:
                    jobs.append({**(whole.get("job") if isinstance(whole.get("job"), dict) else {}), "name": x["name"], "swap": {i: it["id"] for i in ids}, "same": True,
                                 "fill": r.get("fill") if isinstance(r.get("fill"), dict) else {}})
            except Exception as e:  # one bad row never stops the others
                x.update(st="failed", why=str(e)[:300] or "This film could not be made.")
            tell()
        if jobs and not j.get("_halt"):
            from . import studio_render
            new = studio_render.add(whole["project"], uid, admin, jobs)
            studio_render.start(whole["project"], uid, admin, [q["id"] for q in new])
            j["queued"] = len(new)
    except Exception as e:
        j["why"] = str(e)[:300]
    finally:
        j.update(status="stopped" if j.get("_halt") and any(x["st"] == "stopped" for x in j["rows"]) else "done", finished=time.time(), stopping=False)
        tell()
