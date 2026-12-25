"""Work that was not saved when the page, the browser or the computer stopped. While something is unsaved the page sends it here every
30 seconds, into autosave.json of the project. The project itself is not touched: whoever opens it next is asked."""
from __future__ import annotations

import json
import shutil
import time

from . import studio

HOME = studio.DATA / "autosave"
MOST = 40 << 20  # bytes
OURS = ("id", "owner", "export", "seen", "ai_at", "created", "updated", "trashed", "fam", "rq")  # what the page has no say in


def _file(pid: str):
    return HOME / pid / "autosave.json"


def keep(pid: str, uid: str, admin: bool, body: dict) -> dict:
    studio.get(pid, uid, admin)
    pr = {k: v for k, v in body.items() if k not in OURS}
    if not isinstance(pr.get("clips"), list):
        raise studio.Problem("This is not a project.")
    if len(json.dumps(pr)) > MOST:
        raise studio.Problem("The project is too large for an autosave.")
    at = time.time()
    studio._write(_file(pid), {"at": at, "by": uid, "project": pr})
    return {"at": at}


def found(pid: str, uid: str, admin: bool) -> dict:
    """{at, project} of the work that was not saved, or {}."""
    pr = studio.get(pid, uid, admin)
    x = studio._read(_file(pid)) or {}
    if not isinstance(x.get("project"), dict) or x.get("by") != uid:
        return {}
    return {"at": x.get("at", 0), "project": {**pr, **x["project"]}}


def done(pid: str, uid: str, admin: bool, body: dict) -> dict:
    """It was saved, or the person prefers the saved project. In that case the other work stays among the versions, so a wrong click loses nothing."""
    pr = studio.get(pid, uid, admin)
    x = studio._read(_file(pid)) or {}
    other = body.get("project") if isinstance(body.get("project"), dict) else x.get("project")
    if body.get("version") and isinstance(other, dict) and isinstance(other.get("clips"), list) and len(json.dumps(other)) <= MOST:
        with studio._lock:
            studio._snapshot({**pr, **{k: v for k, v in other.items() if k not in OURS}}, "Not saved, and not recovered", force=True)
    forget(pid)
    return {"ok": True}


def forget(pid: str) -> None:
    shutil.rmtree(HOME / pid, ignore_errors=True)
