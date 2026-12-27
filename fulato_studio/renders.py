"""Every export that was made: what it is called, where it lies, when it was made and how. A film that failed is kept too, with the reason.

The list is only a list: taking something from it leaves the file, unless the person asks for the file to be deleted."""
from __future__ import annotations

import json
import os
import secrets
import subprocess
import threading
import time
from pathlib import Path

from . import studio
from .studio import Problem

KEEP = 1000
_guard = threading.RLock()


def _file() -> Path:
    return studio.DATA / "renders.json"


def _load() -> list[dict]:
    with _guard:
        f = _file()
        if not f.is_file():
            l = _earlier()
            _store(l)
            return l
        try:
            v = json.loads(f.read_text(encoding="utf-8"))
            return v if isinstance(v, list) else []
        except (OSError, ValueError):
            return []


def _store(l: list[dict]) -> None:
    f = _file()
    f.parent.mkdir(parents=True, exist_ok=True)
    t = f.with_name(f"renders.{secrets.token_hex(3)}.tmp")
    t.write_text(json.dumps(l[-KEEP:], ensure_ascii=False), encoding="utf-8")
    os.replace(t, f)


def _facts(out: Path) -> dict:
    """What the finished file says about itself."""
    if out.is_dir():
        fs = [x for x in out.rglob("*") if x.is_file()]
        return {"size": sum(x.stat().st_size for x in fs), "kind": "pictures", "count": len(fs)}
    d = {"size": out.stat().st_size, "kind": "file"}
    try:
        r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height,avg_frame_rate:format=duration", "-of", "json", str(out)],
                           capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=30, creationflags=studio.NO_WINDOW)
        j = json.loads(r.stdout or "{}")
        d["secs"] = round(float((j.get("format") or {}).get("duration") or 0), 2)
        v = next((s for s in j.get("streams") or [] if s.get("codec_type") == "video"), None)
        a = next((s for s in j.get("streams") or [] if s.get("codec_type") == "audio"), None)
        d["kind"] = "video" if v else "sound"
        if v:
            n, _, k = str(v.get("avg_frame_rate") or "0/1").partition("/")
            d.update(w=v.get("width"), h=v.get("height"), fps=round(float(n) / float(k or 1), 2) if float(k or 1) else 0)
        d["codec"] = (v or a or {}).get("codec_name") or ""
    except (OSError, ValueError, subprocess.SubprocessError):
        pass
    return d


def _entry(pr: dict, x: dict) -> dict | None:
    """What is kept of one export of a project. x: the project's own note of it."""
    out = str(x.get("output") or "")
    done = x.get("status") == "done"
    if done and not Path(out).exists():
        return None
    end = done and x.get("finished") or time.time()
    job = next((j for j in reversed(pr.get("rq") or []) if (j.get("st") == "done" and j.get("out") == out if done else j.get("st") == "failed" and abs((j.get("t1") or 0) - end) < 10)), None)
    again = ({"job": job["raw"]} if job.get("raw") else None) if job else {"how": x["how"]} if isinstance(x.get("how"), dict) else None
    name = Path(out).name if done or not job else ""
    return {"id": secrets.token_hex(5), "project": pr["id"], "title": pr.get("name") or "", "owner": pr.get("owner") or "admin", "status": "done" if done else "failed", "out": out,
            "name": name or (job or {}).get("s", {}).get("name") or pr.get("name") or "", "files": [str(f) for f in (job or {}).get("files") or []][:40], "at": round(end, 1),
            "took": round(max(0, end - (x.get("started") or end)), 1), **({"again": again} if again else {}),
            **(_facts(Path(out)) if done else {"why": str(x.get("error") or "The export failed.")[:300]})}


def _earlier() -> list[dict]:
    """The exports from before this list was kept, as far as the projects still know them."""
    out: list[dict] = []
    for p in sorted(studio.PROJECTS.glob("*.json")) if studio.PROJECTS.is_dir() else []:
        pr = studio._read(p)
        if not isinstance(pr, dict) or not pr.get("id"):
            continue
        notes = [{"status": "done", "output": j.get("out"), "started": j.get("t0"), "finished": j.get("t1")} for j in pr.get("rq") or [] if j.get("st") == "done" and j.get("out")]
        last = pr.get("export") or {}
        if last.get("status") == "done" and last.get("output"):
            notes.append(last)
        for x in notes:
            if x["output"] not in {e["out"] for e in out} and (e := _entry(pr, x)):
                out.append(e)
    return sorted(out, key=lambda e: e["at"])


def note(pid: str) -> None:
    """An export of this project has just ended. It never makes the export itself fail."""
    try:
        pr = studio._read(studio._pp(pid)) or {}
        with _guard:
            l = _load()  # when the list is begun now, this export may be in it already
            e = _entry(pr, pr.get("export") or {})
            if not e:
                return
            _store([q for q in l if q["status"] != "done" or q["out"] != e["out"] or e["status"] != "done"] + [e])
        if studio._hub:
            studio._hub.emit("studio_renders", to=pr.get("owner") or "admin", project=pid)
    except Exception:
        pass


def _mine(uid: str, admin: bool) -> list[dict]:
    return [e for e in _load() if admin or e.get("owner") == uid]


def _one(rid: str, uid: str, admin: bool) -> dict:
    e = next((e for e in _mine(uid, admin) if e["id"] == rid), None)
    if not e:
        raise Problem("This export is no longer in the list.")
    return e


def every(uid: str, admin: bool, project: str = "") -> dict:
    """Newest first. there: whether the file is still where it was made."""
    l = [e for e in reversed(_mine(uid, admin)) if not project or e["project"] == project]
    known = {p["id"] for p in studio.projects(uid, admin)}
    return {"renders": [{**{k: v for k, v in e.items() if k not in ("again", "owner")}, "there": e["status"] == "done" and Path(e["out"]).exists(), "again": bool(e.get("again")) and e["project"] in known} for e in l],
            "bin": os.name == "nt"}


def path(rid: str, uid: str, admin: bool) -> Path:
    e = _one(rid, uid, admin)
    if e["status"] != "done" or not Path(e["out"]).exists():
        raise Problem("The file is no longer there. It was moved, renamed or deleted.")
    return Path(e["out"])


def thumb(rid: str, uid: str, admin: bool) -> Path:
    f = path(rid, uid, admin)
    if f.is_dir():
        f = next((x for x in sorted(f.iterdir()) if x.suffix.lower() in (".png", ".jpg", ".jpeg", ".tif", ".tiff")), f)
    e, out = _one(rid, uid, admin), studio.DATA / "render-pictures" / f"{rid}.jpg"
    if not out.is_file():
        out.parent.mkdir(parents=True, exist_ok=True)
        t = out.with_name(f"{rid}.{secrets.token_hex(3)}.jpg")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{min(4.0, (e.get('secs') or 0) / 3):.2f}", "-i", str(f), "-frames:v", "1", "-vf", "scale=360:360:force_original_aspect_ratio=decrease", "-q:v", "4", str(t)],
                       capture_output=True, timeout=60, creationflags=studio.NO_WINDOW)
        if not t.is_file():
            raise Problem("There is no picture of this one.")
        os.replace(t, out)
    return out


def reveal(rid: str, uid: str, admin: bool) -> None:
    studio.show_file(path(rid, uid, admin))


def take(rid: str, uid: str, admin: bool) -> dict:
    """The finished film as a file in Media, to use it in another film."""
    f = path(rid, uid, admin)
    if f.is_dir():
        raise Problem("This export is a folder of pictures. Add the pictures from Media.")
    return studio.add_media(f, uid)


def remove(ids: list, uid: str, admin: bool, files: bool = False) -> int:
    """Takes exports off the list. files: their films are deleted too; on Windows they go to the Recycle Bin."""
    from .video import _recycle
    with _guard:
        gone = set()
        try:
            for e in [e for e in _mine(uid, admin) if e["id"] in ids]:
                for f in [Path(e["out"]), *(Path(x) for x in e.get("files") or [])] if files and e["status"] == "done" else []:
                    if f.is_file():
                        _recycle(f)
                (studio.DATA / "render-pictures" / f"{e['id']}.jpg").unlink(missing_ok=True)
                gone.add(e["id"])
        except OSError as x:
            raise Problem(str(x)) from None
        finally:
            _store([q for q in _load() if q["id"] not in gone])
    return len(gone)


def again(rid: str, uid: str, admin: bool) -> None:
    """The same export once more, of the film as it is now."""
    e = _one(rid, uid, admin)
    a = e.get("again") or {}
    if job := a.get("job"):
        from . import studio_render
        new = studio_render.add(e["project"], uid, admin, [job])
        studio_render.start(e["project"], uid, admin, [q["id"] for q in new])
    elif how := a.get("how"):
        studio.export(e["project"], uid, admin, how.get("quality") or "looks", how.get("part"), how.get("opts"), how.get("aspect"), None, bool(how.get("deliver")), how.get("dir") if admin else None)
    else:
        raise Problem("It is not known how this one was made. Export the project again.")
