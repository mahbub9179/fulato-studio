"""Finds mistakes before a person sees them: in the code of a scene, with file and line, and in a whole film, with time and clip.

    fulato lint <project, scene or folder>

The rules: missing-file, missing-font, missing-id, double-id, sparse-keyframes, internet, code, safe-area, over-face, text, black, frozen, motion, timeline."""
from __future__ import annotations

import html
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

from . import scenes, studio

VIDEO = {".mp4", ".mov", ".webm", ".mkv", ".m4v"}
ORDER = {"error": 0, "warning": 1, "note": 2}
FAR = 4.0  # seconds between two key pictures of a video, from which jumping in it becomes slow


def _hit(level: str, rule: str, what: str, fix: str = "", **where) -> dict:
    return {"level": level, "rule": rule, "what": what, **({"fix": fix} if fix else {}), **{k: v for k, v in where.items() if v not in (None, "")}}


def _files(folder: Path) -> list[Path]:
    own = [f for f in sorted(folder.rglob("*")) if f.is_file() and f.suffix in (".html", ".css", ".js", ".mjs", ".ts", ".tsx", ".jsx", ".svg")]
    out = []
    for f in own:
        rel = f.relative_to(folder).as_posix()
        if not rel.startswith((".", "frames", "assets/lib/", "node_modules/")) and rel != "scene.js" and f.stat().st_size < 2_000_000:
            out.append(f)
    return sorted(out, key=lambda f: (f.name != "index.html", f.as_posix()))


def _bare(t: str) -> str:
    """The same text with its comments blanked: every line and column stays where it is."""
    return re.sub(r"<!--.*?-->|(?<![\w\"'/:*])/\*.*?\*/|(?<=\n)[ \t]*//[^\n]*", lambda m: re.sub(r"[^\n]", " ", m[0]), t, flags=re.S)


def _line(t: str, at: int) -> int:
    return t.count("\n", 0, at) + 1


# ── the code alone: takes milliseconds ─────────────────────────────────────────
def code(folder: Path) -> list[dict]:
    folder, out = Path(folder), []
    texts = {f: _bare(f.read_text(encoding="utf-8", errors="replace")) for f in _files(folder)}
    ids, free = set(), False
    for f, t in texts.items():
        rel, mine = f.relative_to(folder).as_posix(), {}
        for m in re.finditer(r"(?<![\w-])id=(?:\"([^\"$]+)\"|'([^'$]+)'|\{\s*[\"']([^\"']+)[\"']\s*\})", t):
            k = m[1] or m[2] or m[3]
            ids.add(k)
            if f.suffix == ".html" and k in mine and "<script" not in t[t.rfind("\n", 0, m.start()) + 1:m.start()]:
                out.append(_hit("warning", "double-id", f"The id “{k}” is used twice, first on line {mine[k]}.", "Give one of them another id. Motion finds only the first.", file=rel, line=_line(t, m.start())))
            mine.setdefault(k, _line(t, m.start()))
        ids.update(m[1] for m in re.finditer(r"\.id\s*=\s*[\"']([^\"']+)[\"']|setAttribute\(\s*[\"']id[\"']\s*,\s*[\"']([^\"']+)", t) if m[1])
        free |= bool(re.search(r"(?<![\w-])id=\{(?!\s*[\"'])|\.id\s*=\s*(?![\"'=])|(?<![\w-])id=[\"'][^\"']*\$\{|\bid:\s*[`\w]", t))
    for f, t in texts.items():
        rel = f.relative_to(folder).as_posix()
        for m in re.finditer(r"<(?!a\b)[\w-]+[^>]*?\s(?:src|poster|data-composition-src)=[\"']([^\"']+)[\"']|<(?:link|image|use)\b[^>]*?\shref=[\"']([^\"']+)[\"']|url\(\s*[\"']?([^\"')]+)|\basset\(\s*[\"']([^\"']+)", t):
            k = next(i for i in (1, 2, 3, 4) if m[i])
            s = html.unescape(m[k]).split("?")[0].split("#")[0].strip()
            if not s or re.match(r"(?:data:|blob:|https?:|//|about:|\$|\{|var\()", s) or "${" in s or "{{" in s:
                continue
            near = [folder / "assets" / s] if k == 4 else [folder / s.lstrip("/"), f.parent / s]
            if s == "scene.js" and (folder / scenes.REACT).is_file() or "_fonts/" in s or s.startswith("__"):
                continue
            if not any(p.is_file() for p in near):
                out.append(_hit("error", "missing-file", f"There is no file “{s}”.", "Bring the file into the scene with media, or correct the name.", file=rel, line=_line(t, m.start(k))))
        if not free:
            for m in re.finditer(r"getElementById\(\s*[\"']([\w-]+)[\"']|(?<![=(\w])[\"'`]#([A-Za-z][\w-]*)|(?<=\()[\"'`]#([A-Za-z][\w-]*)", t):
                k = m[1] or m[2] or m[3]
                if k in ids or not m[1] and re.fullmatch(r"(?:[0-9a-fA-F]{3,4}){1,2}", k) or t[max(0, m.start() - 5):m.start()].endswith(("href=", "url(")) or re.match(r"[\"'`]\s*\+", t[m.end():m.end() + 4]):  # "#line" + number
                    continue
                out.append(_hit("error", "missing-id", f"Nothing in this scene has the id “{k}”.", "Correct the name, or give the element this id.", file=rel, line=_line(t, m.start())))
    for f in sorted((folder / "assets").rglob("*")) if (folder / "assets").is_dir() else []:
        if f.suffix.lower() in VIDEO and (g := gap(f)) > FAR:
            out.append(_hit("note", "sparse-keyframes", f"This video has a key picture only every {g:.1f} seconds, so jumping in it is slow.", "Make a copy with a key picture every second. The export is right either way.", file=f.relative_to(folder).as_posix()))
    return _once(out)


def _once(l: list[dict]) -> list[dict]:
    seen, out = set(), []
    for x in l:
        k = (x["rule"], x["what"], x.get("file"), x.get("line"), x.get("at"))
        if k not in seen:
            seen.add(k)
            out.append(x)
    return sorted(out, key=lambda x: (ORDER[x["level"]], x.get("at") or 0, x.get("file") or "", x.get("line") or 0))


def gap(f: Path, look: float = 40) -> float:
    """The longest time between two key pictures in the first part of a video."""
    if not shutil.which("ffprobe"):
        return 0.0
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-read_intervals", f"%+{look:g}", "-show_entries", "packet=pts_time,flags", "-of", "csv=p=0", str(f)],
                       capture_output=True, text=True, creationflags=studio.NO_WINDOW, timeout=60)
    ts = [(float(p[0]), "K" in p[1]) for x in r.stdout.splitlines() if len(p := x.split(",")) > 1 and re.fullmatch(r"-?[\d.]+", p[0])]
    if len(ts) < 2:
        return 0.0
    keys = sorted(t for t, k in ts if k)
    return max((b - a for a, b in zip(keys, [*keys[1:], max(t for t, _ in ts)])), default=0.0)


# ── the scene as it is drawn ───────────────────────────────────────────────────
RULES = (("The page has an error", "code"), ("A block is empty", "missing-file"), ("A picture is missing", "missing-file"), ("Nothing moves", "motion"), ("The motion of", "motion"), ("Some files come from", "internet"),
         ("These fonts", "missing-font"), ("Text leaves", "safe-area"), ("Text stands outside", "safe-area"), ("Nothing is ever", "black"), ("The picture is empty", "black"), ("The picture never", "frozen"))


def _find(folder: Path, x: dict) -> dict:
    """The line that a finding of the drawn page comes from: by its words, else by its id or class."""
    t_of = {f: _bare(f.read_text(encoding="utf-8", errors="replace")) for f in _files(folder)}
    tries = []
    if m := re.search(r"“([^”]+)”", x["what"]):
        w = m[1].strip()
        for s in dict.fromkeys((w, html.escape(w, quote=False), w[:18], w.split(" ")[0])):
            if len(s) > 2:
                tries.append(re.escape(s))
    if x["rule"] == "missing-font":
        tries = [re.escape(s.strip()) for s in x["what"].split(":", 1)[1].split(",")]
    elif x["rule"] in ("missing-file", "internet"):
        tries = [re.escape(Path(x["what"].split(": ", 1)[1].split(",")[0]).name)]
    if m := re.fullmatch(r"([\w./-]+):(\d+)", x.get("where", "")):
        x.pop("where")
        return {**x, "file": m[1], "line": int(m[2])}
    if w := x.pop("where", ""):
        last = w.split(" > ")[-1]
        if m := re.search(r"#([\w-]+)", last):
            tries.append(rf"id=[\"']{re.escape(m[1])}[\"']")
        for c in re.findall(r"\.([\w-]+)", last):
            tries.append(rf"class(?:Name)?=[\"'][^\"']*\b{re.escape(c)}\b")
        if not re.search(r"[#. ]", w):
            tries.append(rf"data-composition-id=[\"']{re.escape(w)}[\"']")
    if m := re.search(r"scene\.\w+ line (\d+)", x["what"]):
        return {**x, "file": scenes.REACT, "line": int(m[1])}
    for r in tries:
        for f, t in t_of.items():
            if m := re.search(r, t):
                return {**x, "file": f.relative_to(folder).as_posix(), "line": _line(t, m.start())}
    return {**x, "file": "index.html"}


def drawn(folder: Path, seconds: float, see_through: bool = False) -> list[dict]:
    from . import review, scene_check
    keep: dict = {}
    try:
        errors, warnings = scene_check.inspect(folder, seconds, see_through, keep)
    except (RuntimeError, OSError) as e:
        return [_hit("error", "code", "The scene could not be opened: " + str(e)[-300:], file="index.html")]
    out = []
    for level, l in (("error", errors), ("warning", warnings)):
        for x in l:
            rule = next((r for s, r in RULES if x["what"].startswith(s)), "text")
            out.append(_find(folder, _hit(level, rule, x["what"], x.get("fix", ""), where=x.get("where"), at=x.get("at"))))
    if any(x["what"].startswith("The page has an error") for x in out):  # that nothing moves is only what follows from it
        out = [x for x in out if not x["what"].startswith("Nothing moves")]
    told, faced = {x["what"].split("“")[1].split("”")[0] for x in out if x["rule"] == "safe-area" and "“" in x["what"]}, set()
    for t, W, H, texts, bare in keep.get("still", []):
        faces = review._faces(bare) if bare is not None and texts else []
        k = W / bare.width if bare is not None else 1
        for x in texts:
            word = x["t"][:40]
            if x["size"] > H * 0.2 or x["w"] > W * 1.02 or x["x"] + x["w"] <= 0 or x["y"] + x["h"] <= 0 or x["x"] >= W or x["y"] >= H:  # meant to be cut, or waiting outside
                continue
            side = edge(x["x"], x["y"], x["x"] + x["w"], x["y"] + x["h"], W, H)
            if side and word not in told:
                told.add(word)
                out.append(_find(folder, _hit("warning", "safe-area", f"“{word}” {side}.", "Move it in. Text is safe between 5 and 95 percent of the picture, on phones between 12 and 80 percent of its height.", where=x["e"], at=t)))
            for a, b, w, h in ([v * k for v in f] for f in faces):
                dx, dy = min(a + w * 0.92, x["x"] + x["w"]) - max(a + w * 0.08, x["x"]), min(b + h, x["y"] + x["h"]) - max(b + h * 0.1, x["y"])
                if word not in faced and dx > 0 and dy > 0 and dx * dy > 0.07 * w * h:
                    faced.add(word)
                    out.append(_find(folder, _hit("warning", "over-face", f"“{word}” lies over a face.", "Move it off the face, or make it smaller.", where=x["e"], at=t)))
    return out


def edge(x0: float, y0: float, x1: float, y1: float, W: float, H: float) -> str:
    """How a text stands too far out, or nothing."""
    if H > W * 1.5 and (y1 > H * 0.87 or y0 < H * 0.06):
        return "is where the buttons of phone apps lie"
    if min(x0 / W, y0 / H, 1 - x1 / W, 1 - y1 / H) < 0.025:
        return "stands very close to the edge"
    return ""


def folder(path: Path, seconds: float = 0, see_through: bool = False, quick: bool = False) -> list[dict]:
    path = Path(path)
    if not (path / "index.html").is_file():
        return [_hit("error", "missing-file", "There is no index.html here.", "A scene is a folder with an index.html, or a scene.tsx that the studio builds.", file="index.html")]
    out = code(path)
    if not quick:
        try:
            seconds = seconds or scenes._root(path)["seconds"]
        except Exception as e:  # the first element is not right: everything else depends on it
            return _once([*out, _hit("error", "code", str(e)[:300], file="index.html")])
        gone = {(x["rule"], re.sub(r".*/", "", x["what"].strip("”.").split("“")[-1])) for x in out if x["rule"] == "missing-file"}
        out += [x for x in drawn(path, seconds, see_through) if not (x["rule"] == "missing-file" and (x["rule"], re.sub(r".*/", "", x["what"].split(": ")[-1])) in gone)]
    return _once(out)


def scene(sid: str, quick: bool = False) -> list[dict]:
    m = scenes.get(sid)
    return folder(scenes._folder(sid), m["seconds"], m["see_through"], quick)


# ── a whole film ───────────────────────────────────────────────────────────────
def fonts_gone(names: list[str]) -> list[str]:
    """Which of these fonts this computer does not have."""
    from . import scene_check
    from .engine import stills
    names = [n for n in dict.fromkeys(names) if n]
    if not names:
        return []
    d = Path(tempfile.mkdtemp(prefix="fulato-fonts-"))
    try:
        rows = "".join(f"<p style=\"font-family:'{html.escape(n, quote=True)}'\">a</p>" for n in names)
        (d / "index.html").write_text(f'<!doctype html><html><body><div data-composition-id="main" data-width="320" data-height="180" data-duration="1">{rows}</div></body></html>', encoding="utf-8")
        return stills.ask(d, scene_check.FACTS)[0]["gone"]
    finally:
        shutil.rmtree(d, ignore_errors=True)


SAID = (("The picture is black", "black", "error"), ("Something covers a face", "over-face", "warning"), ("Text runs out", "safe-area", "error"), ("On phones", "safe-area", "warning"), ("Text stands", "safe-area", "warning"), ("The pictures end", "black", "error"),
        ("The color work", "color", "note"), ("This clip is enlarged", "soft", "note"))


def film(pr: dict, shots, tell=lambda pct, step: None, files: bool = True) -> list[dict]:
    """Everything about a project. `shots(project, times)` gives its real frames. Without `files` the videos are not read through for black and frozen pictures."""
    from . import review, studio_prod
    media, out = studio.media(), []
    st = studio.clip_starts(pr["clips"])
    parts = [("clips", c, s, c["in"], c["out"] - c["in"], c.get("speed") or 1) for s, c in zip(st, pr["clips"])]
    parts += [("overlays", o, o["start"], o.get("in", 0), o["dur"], 1) for o in pr.get("overlays") or []] + [("audio", a, a["start"], a["in"], a["out"] - a["in"], 1) for a in pr.get("audio") or []]
    there, looked = [], set()
    for kind, x, at, a, d, sp in parts:
        if x.get("off"):
            continue
        it = media.get(x.get("media"))
        if not it:
            out.append(_hit("error", "missing-id", f"This place of the timeline points to the file “{x.get('media')}”, which is not in Media any more.", "Put another file there, or delete it.", at=round(at, 2), id=x["id"]))
        elif not Path(it["path"]).is_file():
            out.append(_hit("error", "missing-file", f"“{it.get('name')}” is not where it was: {it['path']}", "Find it again on the Media page.", at=round(at, 2), id=x["id"]))
        else:
            there.append((kind, x, at, a, d, sp, it))
    names = {t.get("font") for t in pr.get("texts") or [] if t.get("font") and t["font"] not in studio.FONTS}
    for n in fonts_gone(sorted(names)):
        t = next(t for t in pr["texts"] if t.get("font") == n)
        out.append(_hit("warning", "missing-font", f"The font “{n}” is not on this computer, so another one is drawn.", "Choose another font, or install this one.", at=round(t["start"], 2), id=t["id"]))
    tell(8, "Reading the clips")
    todo, all_s = [q for q in there if q[6]["kind"] == "video" and q[0] != "audio"], sum(q[4] for q in there if q[6]["kind"] == "video") or 1
    drew, done = {k: m["id"] for m in scenes.every() for k in (*m.get("was", []), m.get("media")) if k}, 0.0
    for kind, x, at, a, d, sp, it in todo:
        tell(8 + 42 * done / all_s, str(it.get("name", ""))[:60])
        done += d
        if x["media"] in drew:
            continue
        if x["media"] not in looked:
            looked.add(x["media"])
            if not it.get("proxy") and (g := gap(Path(it["path"]))) > FAR:
                out.append(_hit("note", "sparse-keyframes", f"“{it.get('name')}” has a key picture only every {g:.1f} seconds, so jumping in it is slow.", "Let the studio make a small copy of it (Playback menu, Proxy). The export is right either way.", at=round(at, 2), id=x["id"]))
        for f in [] if not files or kind == "overlays" and Path(it["path"]).suffix.lower() == ".webm" else studio_prod.scan_file(it["path"], a, d, True, False):
            if f["k"] in ("black", "freeze"):
                out.append(_hit("warning", "black" if f["k"] == "black" else "frozen", f"“{it.get('name')}”: the picture {'is black' if f['k'] == 'black' else 'stands still'} for {f['d'] / sp:.2f} s.", "Cut this part out, unless it is meant to be so.", at=round(at + f["t"] / sp, 2), id=x["id"]))
    for mid in dict.fromkeys(q[1]["media"] for q in todo if q[1]["media"] in drew):
        sid = drew[mid]
        x, at = next((q[1], q[2]) for q in todo if q[1]["media"] == mid)
        tell(55, scenes.get(sid)["name"])
        for f in scene(sid):
            out.append({**f, "scene": sid, "name": scenes.get(sid)["name"], "id": x["id"], "at": round(at + max(0.0, f.get("at", 0) - x.get("in", 0)), 2)})
    if studio.duration(pr) > 0 and not any(x["rule"] in ("missing-id", "missing-file") and "scene" not in x for x in out):
        tell(70, "Looking at the film")
        got, _ = review.film(pr, shots)
        for x in got["problems"]:
            rule, level = next(((r, l) for s, r, l in SAID if x["what"].startswith(s)), ("timeline", "warning"))
            out.append(_hit(level, rule, x["what"], x["fix"], at=x["t"], id=(x.get("ids") or [None])[0]))
    return sorted(_once(out), key=lambda x: (x.get("at") or 0, ORDER[x["level"]]))


def said(l: list[dict], root: str = "") -> str:
    """The findings as text, one a line, the way code editors understand it: file:line: level rule: what."""
    out = []
    for x in l:
        place = f"{root}{x['name'] + '/' if x.get('scene') else ''}{x['file']}:{x.get('line', 1)}" if x.get("file") else studio_clock(x.get("at") or 0)
        out.append(f"{place}: {x['level']} {x['rule']}: {x['what']}{('' if x['what'][-1] in '.!?' else '.') + ' ' + x['fix'] if x.get('fix') else ''}")
    return "\n".join(out)


def studio_clock(t: float) -> str:
    return f"{int(t // 60)}:{t % 60:05.2f}"
