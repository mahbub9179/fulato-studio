"""Opens what a pack can come in: a .fulato-pack.zip, one single file (a look, a LUT, a text design, a shader), or a repository on GitHub.

A pack does not need a pack.json. Without one, everything in it that the studio knows is found by its name:
  *.fulato-look.json   a color grade
  *.fulato-text.json   a text design: {"fulato_text": 1, "name": "...", "style": {...}}
  *.cube               a LUT
  *.glsl               an effect for the graphics card
  a folder with a scene.tsx, or an index.html with data-composition-id: a motion scene
"""
from __future__ import annotations

import io
import json
import re
import tempfile
import zipfile
from pathlib import Path, PurePosixPath
from urllib.parse import quote, unquote, urlsplit

from . import scenes, studio, studio_kit

LOOK, TEXT = ".fulato-look.json", ".fulato-text.json"
ONE = {LOOK: "look", TEXT: "text", ".cube": "lut", ".glsl": "shader"}
END = ".fulato-pack.zip"
MOST = 200 << 20
# what a scene may bring: its code and its own pictures, films, sounds, letters and shapes
SCENE = scenes.TEXT | studio.IMAGE_EXT | studio.VIDEO_EXT | studio.AUDIO_EXT | {".avif", ".woff", ".woff2", ".ttf", ".otf", ".glb", ".gltf", ".hdr", ".bin"}
SKIP = re.compile(r"(?:^|/)(?:\.|__MACOSX/|node_modules/|renders/|frames/)")


def nice(name: str) -> str:
    """A file or folder name as words: "warm-film_01" becomes "Warm film 01"."""
    t = " ".join(re.sub(r"[-_.]+", " ", name).split())
    return (t[:1].upper() + t[1:])[:60]


def kind_of(name: str) -> str:
    return next((k for e, k in ONE.items() if name.lower().endswith(e)), "")


def bare(name: str) -> str:
    """The name without the ends that belong to a pack."""
    n = PurePosixPath(name.replace("\\", "/")).name
    for e in (*ONE, END, ".zip"):
        if n.lower().endswith(e):
            return n[: -len(e)]
    return n


def as_zip(data: bytes, name: str = "") -> bytes:
    """A single file becomes a pack with one thing in it."""
    kind = kind_of(name)
    if not kind or data[:2] == b"PK":
        return data
    if len(data) > 40 << 20:
        raise studio_kit.Problem("This file is too large for a pack.")
    n, buf = nice(bare(name)) or "Pack", io.BytesIO()
    f = "item" + next(e for e, k in ONE.items() if k == kind)
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr(f, data)
        z.writestr("pack.json", json.dumps({"name": n, "items": [{"type": kind, "name": n, "file": f}]}))
    return buf.getvalue()


def files_of(z: zipfile.ZipFile, base: str) -> list[str]:
    """The files under `base`, with their names from there. Hidden files and what programs leave behind are not there."""
    return [n for i in z.infolist() if not i.is_dir() and i.filename.startswith(base) and (n := i.filename[len(base):]) and not SKIP.search(n)]


def found(z: zipfile.ZipFile, name: str = "", sub: str = "") -> tuple[str, dict]:
    """(where the pack begins, its pack.json made from what is there)."""
    names = [i.filename for i in z.infolist() if not i.is_dir()]
    tops = {n.split("/")[0] for n in names if not n.startswith("__MACOSX")}
    base = f"{next(iter(tops))}/" if len(tops) == 1 and all("/" in n for n in names if not n.startswith("__MACOSX")) else ""
    if sub:
        base += sub.strip("/") + "/"
        if not any(n.startswith(base) for n in names):
            raise studio_kit.Problem(f"There is no folder {sub[:80]} there.")
    l, items, homes = files_of(z, base), [], []
    for n in sorted(l, key=lambda n: (n.count("/"), n)):
        p = PurePosixPath(n)
        if p.name in ("scene.tsx", "index.html"):
            home = "" if str(p.parent) == "." else f"{p.parent}/"
            if any(n.startswith(h) for h in homes):
                continue
            if p.name == "scene.tsx" or b"data-composition-id" in z.read(base + n)[:400_000]:
                homes.append(home)
                items.append({"type": "scene", "name": nice(p.parent.name) or nice(name) or "Scene", "folder": home.rstrip("/")})
    for n in sorted(l):
        if (k := kind_of(n)) and not any(h and n.startswith(h) for h in homes):
            items.append({"type": k, "name": nice(bare(n)), "file": n})
    title = nice(name) or nice(base.rstrip("/").split("/")[-1]) or "Pack"
    return base, {"name": title, "version": "1.0", "items": items[:200]}


def scene_zip(z: zipfile.ZipFile, base: str, folder: str) -> bytes:
    """The files of one scene, by themselves."""
    folder = folder.replace("\\", "/").strip("/")
    if folder.startswith("/") or ".." in folder.split("/"):
        raise studio_kit.Problem("The pack names a file outside itself.")
    home = base + (folder + "/" if folder and folder != "." else "")
    l = [n for n in files_of(z, home) if PurePosixPath(n).suffix.lower() in SCENE and scenes.FILE.fullmatch(n) and ".." not in n and n not in scenes.OURS and n != "pack.json"]
    if "scene.tsx" not in l and "index.html" not in l:
        raise studio_kit.Problem(f"There is no scene in {folder[:80] or 'this pack'}: it needs an index.html or a scene.tsx.")
    if len(l) > 300:
        raise studio_kit.Problem(f"The scene in {folder[:80] or 'this pack'} has more than 300 files.")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as out:
        for n in l:
            out.writestr(n, z.read(home + n))
    return buf.getvalue()


def address(url: str) -> tuple[str, str, str]:
    """(where to get it, its name, the folder in it) of an address a person pastes."""
    url = url.strip()
    if re.match(r"(?:www\.)?(?:github\.com|raw\.githubusercontent\.com|gist\.github\.com)/", url, re.I):
        url = "https://" + url
    u = urlsplit(url)
    if u.scheme != "https" or not u.hostname or u.username or u.password:
        raise studio_kit.Problem("Give the web address of a pack, for example github.com/name/pack.")
    path = [unquote(x) for x in u.path.split("/") if x]
    if ".." in path:
        raise studio_kit.Problem("This address cannot be used.")
    host = u.hostname.lower().removeprefix("www.")
    if host == "github.com":
        if len(path) < 2 or not all(re.fullmatch(r"[\w.-]{1,100}", x) for x in path[:2]):
            raise studio_kit.Problem("This is not the address of a repository on GitHub.")
        who, repo = path[0], path[1].removesuffix(".git")
        rest = path[2:]
        if not rest or rest[0] == "tree" and len(rest) > 1:
            ref = f"refs/heads/{rest[1]}" if rest else "HEAD"
            return f"https://codeload.github.com/{who}/{repo}/zip/{quote(ref)}", repo, "/".join(rest[2:])
        if rest[0] in ("blob", "raw") and len(rest) > 2:
            return f"https://raw.githubusercontent.com/{who}/{repo}/{quote('/'.join(rest[1:]))}", rest[-1], ""
        if rest[0] == "releases" and "download" in rest or rest[0] == "archive":
            return url, rest[-1], ""
        raise studio_kit.Problem("Give the address of the repository, of a folder in it, or of one file.")
    return url, path[-1] if path else host, ""


def get(url: str) -> tuple[bytes, str, str]:
    """Downloads a pack: (its bytes, its name, the folder in it)."""
    at, name, sub = address(url)
    with tempfile.TemporaryDirectory() as d:
        f = Path(d) / "pack"
        try:
            studio_kit._fetch(at, f, MOST)
        except studio_kit.Problem as e:
            if "(404)" in str(e):
                raise studio_kit.Problem("Nothing was found at this address. A private repository cannot be read.") from None
            raise
        data = f.read_bytes()
    if data[:2] != b"PK" and not kind_of(name):
        raise studio_kit.Problem("There is no pack at this address. Give a .zip, a repository on GitHub, or a single look, LUT or text design.")
    return data, name, sub
