"""A scene as a normal clip: its words, colors, length and pictures as fields, its code live in the viewer while it changes, and a new file of it
in the timeline as soon as the change rests. A field changes only its own few letters in the code; everything written by hand stays."""
from __future__ import annotations

import html
import re
import threading
import time
from pathlib import Path

from . import scenes, studio
from .accounts import Problem

CODE = {".html", ".tsx", ".jsx", ".ts", ".css", ".js"}
HEX = re.compile(r"#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![0-9a-zA-Z_-])")
KINDS = {"image": {".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".avif"}, "video": {".mp4", ".webm", ".mov", ".m4v"}, "audio": {".mp3", ".wav", ".m4a", ".ogg", ".flac"}}
_live: dict[str, dict] = {}
_guard = threading.Lock()


def of(mids: list[str]) -> dict:
    """Which of these files come from a scene, and whether the scene has changed since. The latest one of them stands for the scene, also when a newer
    film of it never came into this project (the page was closed at that moment)."""
    want, out, files = set(mids), {}, studio.media()
    for m in scenes.every():
        for mid in want & {m.get("media"), *m.get("was", [])}:
            now = mid == lead(m, want)
            out[mid] = {"scene": m["id"], "name": m["name"], "w": m["w"], "h": m["h"], "seconds": m["seconds"], "see": bool(m.get("see_through")), "newest": now, "blank": bool((files.get(mid) or {}).get("blank")),
                        "stale": mid != m.get("media") or not scenes.same(scenes._folder(m["id"]), m)}
    return out


def lead(m: dict, mids: set[str]) -> str | None:
    """The latest file of this scene among these."""
    return next((x for x in (m.get("media"), *reversed(m.get("was", []))) if x and x in mids), None)


# ── fields ──────────────────────────────────────────────────────────────────
def _files(folder: Path) -> list[Path]:
    """The code a person or an AI wrote: not the libraries, not what was built, not the ready blocks (they have values of their own)."""
    own = [folder / "index.html", *sorted(f for f in folder.glob("*") if f.suffix in {".tsx", ".jsx", ".ts", ".css"}), *sorted((folder / "compositions").glob("*.html"))]
    return [f for f in own if f.is_file() and not (f.parent.name == "compositions" and scenes._variables(f))]


def _said(f: Path, t: str) -> list[tuple[int, int, str]]:
    if f.suffix == ".html":
        return scenes._words(t)
    if f.suffix not in (".tsx", ".jsx"):
        return []
    out = []
    for m in re.finditer(r"(?<![=\s-])>([^<>{}]+)</", t):  # between two tags
        a = m[1]
        if re.search(r"[^\W\d_]", a):
            lead = len(a) - len(a.lstrip())
            out.append((m.start(1) + lead, m.start(1) + lead + len(a.strip()), " ".join(html.unescape(a).split())))
    lines = [(m.start(), m.end()) for m in re.finditer(r"^\s*(?:import|export\s+\*).*$", t, re.M)]
    for m in re.finditer(r"([\"'])((?:(?!\1)[^\\\n])+)\1", t):  # words kept in a list or a constant
        s = m[2]
        if re.search(r"[^\W\d_]", s) and (" " in s.strip() or s[:1].isupper()) and not re.search(r"[;{}()=#/<>]|\dpx|\b(?:solid|center|sans-serif|serif|bold|absolute)\b", s) and not any(a <= m.start() < b for a, b in lines) \
                and not re.search(r"(?:fontFamily|className|ease|key|id)\s*[:=]\s*\{?$", t[max(0, m.start() - 24):m.start()]):
            out.append((m.start(2), m.end(2), s))
    return sorted(out)[:40]


def _colors(t: str) -> dict[str, list[tuple[int, int]]]:
    ids, out = set(re.findall(r"\bid=[\"'{]+([\w-]+)", t)), {}
    for m in HEX.finditer(t):
        if m[0][1:] not in ids and not re.search(r"(?:url\([\"']?|href=[\"'])$", t[max(0, m.start() - 8):m.start()]):
            out.setdefault(m[0].lower(), []).append(m.span())
    return out


def _files_used(folder: Path, t: str) -> dict[str, list[tuple[int, int]]]:
    out = {}
    for m in re.finditer(r"(?:\bsrc=|\bhref=|poster=|url\(|asset\()\s*\{?\s*[\"']?((?:\./)?assets/[^\"')\s?#]+)|asset\(\s*[\"']([^\"')\s]+)", t):
        k = 1 if m[1] else 2
        rel = (m[1] or f"assets/{m[2]}").removeprefix("./")
        if not rel.startswith("assets/lib/") and any(Path(rel).suffix.lower() in s for s in KINDS.values()) and (folder / rel).is_file():
            out.setdefault(rel, []).append(m.span(k))
    return out


@scenes.steady
def fields(sid: str) -> dict:
    """Everything of a scene that can be changed without reading code."""
    folder, m = scenes._folder(sid), scenes.get(sid)
    return {"scene": sid, "name": m["name"], "seconds": m["seconds"], "size": f"{m['w']}x{m['h']}", "see_through": bool(m.get("see_through")), "react": (folder / scenes.REACT).is_file(), "fields": listed(folder)}


def listed(folder: Path) -> list[dict]:
    page, out = scenes.takes(folder), []
    for v in page["own"]:
        out.append({**v, "id": f"v||{v['id']}", "group": "Values"})
    for b, vs in page["blocks"].items():
        out += [{**v, "id": f"v|{b}|{v['id']}", "group": scenes_name(b)} for v in vs if not str(v["id"]).startswith("text:")]
    hues: dict[str, int] = {}
    for f in _files(folder):
        t, rel = f.read_text(encoding="utf-8"), f.relative_to(folder).as_posix()
        out += [{"id": f"t|{rel}|{i}", "type": "string", "label": f"Text {i + 1}", "value": w, "group": "Words"} for i, (_, _, w) in enumerate(_said(f, t))]
        for c, at in _colors(t).items():
            hues[c] = hues.get(c, 0) + len(at)
        out += [{"id": f"m|{r}", "type": "media", "label": Path(r).name, "value": r, "kind": next(k for k, s in KINDS.items() if Path(r).suffix.lower() in s), "group": "Pictures and sound"}
                for r in _files_used(folder, t) if not any(x["id"] == f"m|{r}" for x in out)]
    out += [{"id": f"c|{c}", "type": "color", "label": f"Color {i + 1}", "value": c if len(c) == 7 else "#" + "".join(x * 2 for x in c[1:]), "uses": n, "group": "Colors"} for i, (c, n) in enumerate(sorted(hues.items(), key=lambda x: -x[1])[:14])]
    return out


def scenes_name(b: str) -> str:
    return re.sub(r"[-_]+", " ", b).strip().capitalize()


def _put(f: Path, t: str, spots: list[tuple[int, int, str]]) -> str:
    for a, b, s in sorted(spots, reverse=True):
        t = t[:a] + s + t[b:]
    return t


def _longer(t: str, old: float, new: float) -> str:
    """Another length: the scene itself, and what stood until its end, now stand until the new end."""
    def tag(m):
        a = re.search(r"data-start=[\"']?([\d.]+)", m[0])
        d = re.search(r"(data-duration=[\"']?)([\d.]+)", m[0])
        if not d:
            return m[0]
        s = float(a[1]) if a else 0.0
        return m[0].replace(d[0], f"{d[1]}{max(0.1, new - s):g}", 1) if s + float(d[2]) >= old - 0.02 else m[0]
    return re.sub(r"<[a-z][^>]*\bdata-duration=[^>]*>", tag, t, flags=re.I | re.S)


def change(sid: str, put: dict, was: dict | None = None, who: str = "You") -> dict:
    """New values for fields. `was` is what the person saw: when the code says something else by now, nothing is changed."""
    folder, m = scenes._folder(sid), scenes.get(sid)
    if not isinstance(put, dict) or not put:
        raise Problem("There is nothing to change.")
    now = {x["id"]: x for x in fields(sid)["fields"]}
    for k, v in (was or {}).items():
        if k in put and k != "seconds" and (k not in now or str(now[k]["value"]) != str(v)):
            raise Problem("The code of this scene was changed meanwhile. The fields show it as it is now; change it again.")
    files, values = planned(folder, now, put)
    if "seconds" in put:
        s = round(float(put["seconds"]), 3)
        if not 0.3 <= s <= 3600:
            raise Problem("A scene is between 0.3 seconds and one hour long.")
        files["index.html"] = _longer(files.get("index.html") or (folder / "index.html").read_text(encoding="utf-8"), m["seconds"], s)
    if files:
        scenes.write({"files": files}, who, sid, look=False)
    own = values.pop("", None)
    if values:
        scenes.write({"values": values}, who, sid, look=False)
    if own:
        scenes.write({"values": own}, who, sid, look=False)
    return fields(sid)


def planned(folder: Path, now: dict, put: dict) -> tuple[dict, dict]:
    """What new values for fields change in a scene's files: ({file: its new text}, {block: {name: value}})."""
    files, values, spots = {}, {}, {}
    for k, v in put.items():
        if k == "seconds":
            continue
        if k not in now:
            raise Problem("This part of the scene is not there any more. The fields show it as it is now.")
        kind, _, rest = k.partition("|")
        if kind == "v":
            b, _, name = rest.partition("|")
            values.setdefault(b, {})[name] = v
            continue
        for f in _files(folder):
            rel, t = f.relative_to(folder).as_posix(), f.read_text(encoding="utf-8")
            if kind == "t" and rest.rpartition("|")[0] == rel:
                a, b, _ = _said(f, t)[int(rest.rpartition("|")[2])]
                inside = f.suffix != ".html" and t[a - 1] in "\"'"
                s = str(v)[:2000]
                s = s.replace("\\", "\\\\").replace(t[a - 1], "\\" + t[a - 1]).replace("\n", "\\n") if inside else re.sub(r"([{}])", r"{'\1'}", html.escape(s, quote=False)).replace("\n", "<br />") if f.suffix != ".html" else html.escape(s, quote=False).replace("\n", "<br>")
                spots.setdefault(rel, []).append((a, b, s))
            elif kind == "c":
                if not HEX.fullmatch(str(v)):
                    raise Problem("A color looks like #1a2b3c.")
                spots.setdefault(rel, []).extend((a, b, str(v)) for a, b in _colors(t).get(rest, []))
            elif kind == "m" and (at := _files_used(folder, t).get(rest)):
                new = scenes._use_media(folder, [v])
                new = next(iter(new.values()))
                if Path(new).suffix.lower() not in KINDS[now[k]["kind"]]:
                    raise Problem(f"This place takes {'a picture' if now[k]['kind'] == 'image' else 'a video' if now[k]['kind'] == 'video' else 'a sound'}.")
                spots.setdefault(rel, []).extend((a, b, new if t[a:b].removeprefix("./").startswith("assets/") else new.removeprefix("assets/")) for a, b in at)
    for rel, l in spots.items():
        files[rel] = _put(folder / rel, (folder / rel).read_text(encoding="utf-8"), l)
    return files, values


# ── live ────────────────────────────────────────────────────────────────────
def _sig(folder: Path) -> tuple:
    out = []
    for f in folder.rglob("*"):
        rel = f.relative_to(folder).as_posix()
        if f.is_file() and not rel.startswith((".", "frames", "assets/lib/")) and rel != "scene.json":
            s = f.stat()
            out.append((rel, s.st_mtime_ns, s.st_size))
    return tuple(sorted(out))


def watch(sid: str, emit, show: bool = False) -> dict:
    """From now on every change in the code of this scene is told to the open editors, whoever makes it: a field, an AI app, or a code editor."""
    folder = scenes._folder(sid)
    with _guard:
        x, new = _live.get(sid), False
        if x:
            x["used"] = time.time()
        else:
            _live[sid], new = (x := {"rev": 0, "sig": _sig(folder), "used": time.time(), "job": None, "emit": emit}), True
    if new:
        threading.Thread(target=_look, args=(sid, x), daemon=True).start()
    if show:  # it has no film yet: the editor draws it from its code
        emit("studio_scene", scene=sid, rev=x["rev"], shown=True, **_open(sid, x))
    return {"rev": x["rev"]}


def _look(sid: str, x: dict) -> None:
    while time.time() - x["used"] < 180:  # an open editor says every minute that it is still there
        time.sleep(0.08)
        try:
            folder = scenes._folder(sid)
            sig = _sig(folder)
            if sig == x["sig"] or not (folder / "index.html").is_file():
                continue
            time.sleep(0.03)
            if _sig(folder) != sig:  # still being written
                continue
        except (OSError, Problem):
            if not (scenes.SCENES / sid).exists() and not list(scenes.SCENES.glob(f".{sid}-*")):
                break
            continue
        x["sig"] = sig
        x["rev"] += 1
        try:
            tsx, js = folder / scenes.REACT, folder / "scene.js"
            if tsx.is_file() and (not js.is_file() or max(f.stat().st_mtime for f in folder.rglob("*") if f.suffix in (".tsx", ".ts", ".jsx")) > js.stat().st_mtime):
                with scenes._lock(sid):
                    scenes._react(folder)
                x["sig"] = _sig(folder)
            _settle(sid)
            x["emit"]("studio_scene", scene=sid, rev=x["rev"], **_open(sid, x))
        except (Problem, RuntimeError, OSError, ValueError) as e:
            x["emit"]("studio_scene", scene=sid, rev=x["rev"], bad=str(e)[:400])
    with _guard:
        _live.pop(sid, None)
    if x["job"]:
        _shut(x["job"])


def _settle(sid: str) -> None:
    """Size and length may have been changed in the code."""
    with scenes._lock(sid):
        m = scenes.get(sid)
        new = {**m, **scenes._root(scenes._folder(sid))}
        if new != m:
            scenes._save(new)


def _open(sid: str, x: dict) -> dict:
    """The page of the scene as it is now, at a new address on this computer."""
    from .engine.render import Job, serve
    folder, m = scenes._folder(sid), scenes.get(sid)
    job = Job(folder, folder / "still", fps=m.get("fps") or 30, fmt="png", scale=1)
    job.play, job.used = "", time.time()
    job.steady = lambda look: scenes.steady(lambda _: look())(sid)  # new code can take the place of the old while the page loads
    job.server = serve(job)
    old, x["job"] = x["job"], job
    if old:
        threading.Timer(3, _shut, [old]).start()  # the picture before stays until the new one is there
    return {"url": f"http://127.0.0.1:{job.server.server_address[1]}/{job.token}/index.html?live", "w": m["w"], "h": m["h"], "seconds": m["seconds"], "see": bool(m.get("see_through"))}


def _shut(job) -> None:
    job.halt.set()
    for p in list(job.procs):
        job.end(p)
    job.server.shutdown()
    job.server.server_close()


def fresh(app, who: dict, sid: str, pid: str) -> dict:
    """The scene as a new file, in the places of this project that showed the one before."""
    from . import ai_tools
    m = scenes.render(sid)
    pr = studio.get(pid, ai_tools.UID, ai_tools.ADMIN)
    was = lead(m, {x.get("media") for k in ("clips", "overlays", "audio") for x in pr.get(k) or []})
    old = ({was} | scenes.blanks(m)) - {m["media"], None}
    here = [x["media"] for k in ("clips", "overlays", "audio") for x in pr.get(k) or [] if x.get("media") in old]
    if not here:
        return {"media": m["media"], "ids": []}
    app.hub.emit("studio_scene", scene=sid, media=m["media"], was=here[0])
    pr, ids = ai_tools._change(app, who, pid, f"Scene: {m['name']}", lambda q: scenes.swap(q, m, old))
    return {"media": m["media"], "ids": ids}


def later(app, who: dict, sid: str, pid: str) -> None:
    """The film of a scene that is on the timeline already, made while the person goes on."""
    def work() -> None:
        for _ in range(8640):  # a day: a long export comes first
            try:
                fresh(app, who, sid, pid)
                return
            except (Problem, RuntimeError, OSError) as e:
                if pid not in studio._renders:  # else: the film is being exported, and brings its own picture
                    app.hub.emit("studio_scene", scene=sid, bad=str(e)[:400])
                    return
                time.sleep(10)
    threading.Thread(target=work, daemon=True, name="scene-film").start()
