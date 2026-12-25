"""Add-on packs. A part of studio_kit.py."""
from __future__ import annotations

import io
import json
import re
import secrets
import shutil
import time
import zipfile
from pathlib import Path

from . import studio, studio_kit


def _pack_read(data: bytes) -> tuple[dict, dict]:
    """A pack is a .zip with pack.json and the files it names. Nothing in it is ever run: shaders draw on the graphics card, the rest is data."""
    if len(data) > 200 << 20:
        raise studio_kit.Problem("The pack is larger than 200 MB.")
    try:
        z = zipfile.ZipFile(io.BytesIO(data))
        names = [i for i in z.infolist() if not i.is_dir()]
        if len(names) > 500 or sum(i.file_size for i in names) > 400 << 20:
            raise studio_kit.Problem("The pack holds too much.")
        root = next((i.filename for i in names if i.filename.split("/")[-1] == "pack.json"), None)
        if not root:
            raise studio_kit.Problem("There is no pack.json in this file.")
        base = root[: -len("pack.json")]
        m = json.loads(z.read(root))
    except (zipfile.BadZipFile, ValueError, KeyError):
        raise studio_kit.Problem("This is not a pack that can be read.")
    if not isinstance(m, dict) or not str(m.get("name") or "").strip():
        raise studio_kit.Problem("The pack has no name.")
    out = {"name": studio_kit._safe(m["name"], 60), "by": studio_kit._safe(m.get("by") or m.get("author"), 60), "ver": studio_kit._safe(str(m.get("version") or "1.0"), 20), "about": re.sub(r"\s+", " ", str(m.get("about") or m.get("description") or ""))[:300], "items": []}
    files: dict[str, bytes] = {}

    def text(n) -> str:
        n = str(n or "").replace("\\", "/")
        if not n or n.startswith("/") or ".." in n.split("/"):
            raise studio_kit.Problem("The pack names a file outside itself.")
        try:
            return z.read(base + n).decode("utf-8")
        except (KeyError, UnicodeDecodeError):
            raise studio_kit.Problem(f"The pack has no readable file named {n[:80]}.")
    for x in (m.get("items") if isinstance(m.get("items"), list) else [])[:200]:
        if not isinstance(x, dict) or x.get("type") not in ("shader", "transition", "graph", "lut", "text", "sound"):
            continue
        o = {"id": secrets.token_hex(4), "type": x["type"], "name": studio_kit._safe(x.get("name"), 60) or x["type"].title()}
        if x["type"] in ("shader", "transition"):
            o["src"] = text(x.get("file"))[:20000]
            if x["type"] == "transition":  # drawn over a cut: slider A rises to the cut and falls again, slider B runs from 0 to 1
                o["dur"], o["base"] = studio_kit._num(x.get("dur"), 0.1, 5, 0.6), x["base"] if re.fullmatch(r"[a-z][a-z-]{1,23}", str(x.get("base") or "")) else "none"
            o["p"] = {k: studio_kit._num((x.get("p") or {}).get(k), 0, 1, 0.5) for k in "abcd" if isinstance(x.get("p"), dict) and k in x["p"]}
        elif x["type"] == "graph":
            from . import studio_gfx
            g = studio_gfx.graph(x.get("graph") if isinstance(x.get("graph"), dict) else json.loads(text(x.get("file"))), {})
            if not g:
                raise studio_kit.Problem(f"The effect {o['name']} cannot be used here.")
            o["graph"] = g
        elif x["type"] == "text":
            o["style"] = {k: v for k, v in (x.get("style") or {}).items() if k in ("size", "color", "bg", "font", "anim", "out", "loop", "stroke", "tfx", "arc", "al", "hl", "hbg", "cap", "wm", "rd") and isinstance(v, (str, int, float, bool)) and len(str(v)) < 200} if isinstance(x.get("style"), dict) else {}
        else:
            n = str(x.get("file") or "")
            ext = Path(n).suffix.lower()
            if ext not in ((".cube",) if x["type"] == "lut" else studio.AUDIO_EXT):
                raise studio_kit.Problem(f"{Path(n).name[:60] or 'A file'} is not a kind of file a pack may hold.")
            if n.startswith("/") or ".." in n.replace("\\", "/").split("/"):
                raise studio_kit.Problem("The pack names a file outside itself.")
            try:
                files[o["id"] + ext] = z.read(base + n.replace("\\", "/"))
            except KeyError:
                raise studio_kit.Problem(f"The pack has no file named {n[:80]}.")
            o["ext"] = ext
        out["items"].append(o)
    if not out["items"]:
        raise studio_kit.Problem("The pack is empty.")
    return out, files


def packs(uid: str) -> dict:
    l = []
    for f in sorted(studio_kit.PACKS.glob("*/pack.json")) if studio_kit.PACKS.is_dir() else []:
        p = studio._read(f) or {}
        if p.get("owner") == uid:
            l.append({"on": True, "vers": [], **{k: v for k, v in p.items() if k != "owner"}, "id": f.parent.name})
    return {"l": sorted(l, key=lambda p: -p.get("at", 0))}


def pack_add(uid: str, data: bytes) -> dict:
    p, files = _pack_read(data)
    old = next((x for x in packs(uid)["l"] if x["name"] == p["name"]), None)
    d = studio_kit.PACKS / (old["id"] if old else secrets.token_hex(5))
    (d / "v").mkdir(parents=True, exist_ok=True)
    f = secrets.token_hex(4)
    (d / "v" / f"{f}.zip").write_bytes(data)
    vers = [{"f": f, "ver": p["ver"], "at": round(time.time(), 1)}]
    for v in (old or {}).get("vers", []):  # the last five versions stay, one file for each number
        if v["ver"] != p["ver"] and len(vers) < 5:
            vers.append(v)
        else:
            (d / "v" / f"{v['f']}.zip").unlink(missing_ok=True)
    _pack_put(d, p, files, {"owner": uid, "at": vers[0]["at"], "on": True, "vers": vers, "use": f})
    return packs(uid)


def _pack_put(d: Path, p: dict, files: dict[str, bytes], more: dict) -> None:
    for q in d.iterdir():  # what the version before left; the kept versions are in their own folder
        if q.is_file() and q.name != "pack.json":
            q.unlink(missing_ok=True)
    for n, b in files.items():
        (d / n).write_bytes(b)
    studio._write(d / "pack.json", {**p, **more})


def pack_set(uid: str, i: str, on, ver: str) -> dict:
    """Switches a pack on or off, or goes to another version that was kept."""
    d, p = _pack(uid, i)
    more = {k: p[k] for k in ("owner", "at", "vers", "use") if k in p}
    if ver and ver != p.get("use"):
        if ver not in [v["f"] for v in p.get("vers", [])] or not (d / "v" / f"{ver}.zip").is_file():
            raise studio_kit.Problem("Not found.")
        q, files = _pack_read((d / "v" / f"{ver}.zip").read_bytes())
        _pack_put(d, q, files, {**more, "use": ver, "on": p.get("on", True)})
    else:
        studio._write(d / "pack.json", {**p, "on": bool(on)})
    return packs(uid)


def _pack(uid: str, i: str) -> tuple[Path, dict]:
    d = studio_kit.PACKS / i if studio_kit._ID.fullmatch(i or "") else None
    p = studio._read(d / "pack.json") if d and d.is_dir() else None
    if not p or p.get("owner") != uid:
        raise studio_kit.Problem("Not found.")
    return d, p


def pack_remove(uid: str, i: str) -> dict:
    shutil.rmtree(_pack(uid, i)[0], ignore_errors=True)
    return packs(uid)


def pack_use(uid: str, i: str, item: str) -> dict:
    """A sound or a LUT of a pack, put where the editor finds it."""
    d, p = _pack(uid, i)
    x = next((q for q in p["items"] if q["id"] == item), None)
    if not x or not x.get("ext"):
        raise studio_kit.Problem("Not found.")
    f = d / (item + x["ext"])
    if x["type"] == "sound":
        out = studio.DERIVED / "packs" / f"{studio_kit._safe(x['name'], 60)} {item}{x['ext']}"
        out.parent.mkdir(parents=True, exist_ok=True)
        if not out.exists():
            shutil.copy2(f, out)
        return {"media": studio_kit._add(out, uid)}
    return {"cube": f.read_text(encoding="utf-8", errors="ignore"), "name": x["name"]}


def pack_make(uid: str, v: dict) -> dict:
    """A pack from this person's own shaders, effects and text styles, to give to others."""
    m = {k: str(v.get(k) or "")[:300] for k in ("name", "by", "version", "about")}
    buf, items = io.BytesIO(), []
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        for n, x in enumerate((v.get("items") or [])[:200]):
            t = x.get("type") if isinstance(x, dict) else ""
            if t in ("shader", "transition"):
                z.writestr(f"shaders/{n}.glsl", str(x.get("src") or "")[:20000])
                items.append({"type": t, "name": str(x.get("name") or "")[:60], "file": f"shaders/{n}.glsl", "p": x.get("p") or {}, **({"dur": x.get("dur") or 0.6, "base": x.get("base") or "none"} if t == "transition" else {})})
            elif t in ("graph", "text"):
                items.append({"type": t, "name": str(x.get("name") or "")[:60], ("graph" if t == "graph" else "style"): x.get("graph" if t == "graph" else "style")})
        z.writestr("pack.json", json.dumps({**m, "items": items}, indent=1))
    p, _ = _pack_read(buf.getvalue())
    out = studio_kit.studio_render_unique(studio_kit._export_dir(uid, True), f"{p['name']} pack", ".zip")
    out.write_bytes(buf.getvalue())
    return {"out": str(out), "n": len(p["items"])}
