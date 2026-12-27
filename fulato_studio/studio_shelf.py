"""Small files that belong to a person rather than to one project: 3D models, stills (a picture with its grade) and color looks."""
import json
import re
import secrets
import threading
import time
from pathlib import Path

from . import studio
from .studio import Problem

ROOT = studio.DATA / "shelf"
KINDS = {"model": ({"glb", "fbx", "obj", "stl", "ply", "usdz", "usda", "usdc", "usd"}, 80), "still": ({"json"}, 3), "look": ({"json"}, 1)}
_ID = re.compile(r"[0-9a-f]{12}")
_lock = threading.Lock()


def _index(kind: str) -> dict:
    try:
        d = json.loads((ROOT / kind / "index.json").read_text(encoding="utf-8"))
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def _save(kind: str, idx: dict) -> None:
    f = ROOT / kind / "index.json"
    tmp = f.with_suffix(".tmp")
    tmp.write_text(json.dumps(idx, indent=1), encoding="utf-8")
    tmp.replace(f)


def _check(kind: str) -> str:
    """The shelf's own name for it: file paths are never built from what a request says."""
    for k in KINDS:
        if k == kind:
            return k
    raise Problem("Unknown shelf.")


def _mine(idx: dict, i: str, uid: str | None) -> str | None:
    """The key as our own list has it, when that thing is there and belongs to this person."""
    return next((k for k, v in idx.items() if k == i and _ID.fullmatch(k) and (uid is None or v.get("owner") == uid)), None)


def _show(k: str, v: dict) -> dict:
    return {"id": k, **{x: v[x] for x in ("name", "ext", "at", "album") if x in v}}


def items(kind: str, uid: str) -> list[dict]:
    kind = _check(kind)
    return sorted((_show(k, v) for k, v in reversed(_index(kind).items()) if v.get("owner") == uid), key=lambda x: -x["at"])  # the newest first, also of two from the same moment


def add(kind: str, name: str, data: bytes, uid: str) -> dict:
    kind = _check(kind)
    exts, mb = KINDS[kind]
    ext = Path(name).suffix.lower().lstrip(".")
    if ext not in exts:
        raise Problem("This kind of file cannot be used here. Choose " + ", ".join(sorted(exts)).upper() + ".")
    if not data or len(data) > mb * 1024 ** 2:
        raise Problem(f"The file is empty or larger than {mb} MB.")
    if kind == "still":
        try:
            if not isinstance(json.loads(data), dict):
                raise ValueError
        except ValueError:
            raise Problem("This still could not be read.")
    if kind == "look":
        from . import looks
        one = looks.read(data)
        name = looks.free(one["name"] or re.sub(r"\.fulato-look$", "", Path(name).stem), [x["name"] for x in items(kind, uid)])
        data, name = json.dumps({**one, "name": name}, ensure_ascii=False).encode(), name + ".json"
    with _lock:
        idx = _index(kind)
        if sum(1 for v in idx.values() if v.get("owner") == uid) >= 500:
            raise Problem("There are already 500 saved here. Delete some first.")
        (ROOT / kind).mkdir(parents=True, exist_ok=True)
        i = secrets.token_hex(6)
        (ROOT / kind / f"{i}.{ext}").write_bytes(data)
        idx[i] = {"owner": uid, "name": name[:-len(ext) - 1].strip()[:60] or kind.title(), "ext": ext, "at": round(time.time(), 2)}
        _save(kind, idx)
    return _show(i, idx[i])


def change(kind: str, i: str, uid: str, body: dict) -> dict:
    kind = _check(kind)
    with _lock:
        idx = _index(kind)
        if idx.get(i, {}).get("owner") != uid:
            raise Problem("Not found.")
        if str(body.get("name") or "").strip():
            idx[i]["name"] = str(body["name"]).strip()[:60]
            if kind == "look":
                from . import looks
                idx[i]["name"] = looks.free(idx[i]["name"], [v["name"] for k, v in idx.items() if k != i and v.get("owner") == uid])
        if "album" in body:
            idx[i]["album"] = str(body.get("album") or "").strip()[:40]
        _save(kind, idx)
    return _show(i, idx[i])


def remove(kind: str, i: str, uid: str) -> None:
    kind = _check(kind)
    with _lock:
        idx = _index(kind)
        i = _mine(idx, i, uid)
        if not i:
            raise Problem("Not found.")
        v = idx.pop(i)
        _save(kind, idx)
        (ROOT / kind / f"{i}.{v['ext']}").unlink(missing_ok=True)


def path(kind: str, i: str, uid: str | None = None) -> Path | None:
    """The file, when it is there (and, with uid, belongs to that person)."""
    if kind not in KINDS:
        return None
    kind = _check(kind)
    idx = _index(kind)
    i = _mine(idx, i, uid)
    if not i:
        return None
    f = ROOT / kind / f"{i}.{idx[i]['ext']}"
    return f if f.is_file() else None
