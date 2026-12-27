"""The studio from a command line, for scripts and for AI apps:

    fulato                                     start the studio and open it
    fulato list                                projects and scenes, with their ids
    fulato preview PROJECT|SCENE|FOLDER        open it; a scene is shown again whenever one of its files changes
    fulato lint    PROJECT|SCENE|FOLDER        mistakes, as file:line or as time
    fulato render  PROJECT|SCENE|FOLDER -o film.mp4 -q delivery
    fulato batch   PROJECT|SCENE|FOLDER --data rows.csv --out-dir films
    fulato review  PROJECT -o draft.html       one file with the draft, for notes and an OK from somebody else
    fulato pack install FILE|ADDRESS           looks, LUTs, text designs, effects and scenes from other people (pack list, pack remove NAME)
    fulato update                              look for a new version and install it (--check only looks, --back goes back)

The commands only read projects: nothing here changes one, so it can run beside the open studio."""
from __future__ import annotations

import argparse
import csv
import html
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
import webbrowser
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from pathlib import Path

from . import sandbox

NAMES = ("start", "list", "preview", "lint", "render", "batch", "review", "update", "pack")
SOUNDS = {".wav": "wav", ".mp3": "mp3", ".flac": "flac", ".m4a": "audio"}
FILMS = {".mp4": "mp4", ".mov": "mov", ".webm": "webm"}


class Stop(Exception):
    """Something the person can put right."""


def say(*a) -> None:
    print(*a, file=sys.stderr, flush=True)


# ── what is meant ──────────────────────────────────────────────────────────────
def find(what: str) -> tuple[str, object]:
    """("folder", path), ("project", project) or ("scene", its id), from a path, an id or a name."""
    from . import ai_tools, scenes, studio
    p = Path(what).expanduser()
    if p.name in ("index.html", "scene.tsx") and p.is_file():
        p = p.parent
    if p.is_dir() and ((p / "index.html").is_file() or (p / scenes.REACT).is_file()):
        return "folder", p.resolve()
    ps, ss = studio.projects(ai_tools.UID, ai_tools.ADMIN), scenes.every()
    low = what.strip().lower()
    hits = [("project", x) for x in ps if x["id"] == low] or [("scene", x) for x in ss if x["id"] == low] or \
        [*[("project", x) for x in ps if x["name"].strip().lower() == low], *[("scene", x) for x in ss if x["name"].strip().lower() == low]]
    if not hits:
        raise Stop(f"There is no project, scene or folder “{what}”. See them all with: fulato list")
    if len(hits) > 1:
        raise Stop(f"“{what}” is the name of several. Say which one by its id:\n" + "\n".join(f"  {x['id']}  {k}" for k, x in hits))
    kind, x = hits[0]
    return (kind, studio.get(x["id"], ai_tools.UID, ai_tools.ADMIN)) if kind == "project" else (kind, x["id"])


@contextmanager
def workplace():
    d = Path(tempfile.mkdtemp(prefix="fulato-"))
    try:
        yield d
    finally:
        shutil.rmtree(d, ignore_errors=True)


@contextmanager
def quiet():
    """The face finder tells its whole life on the error channel, from outside Python. Not here."""
    sys.stderr.flush()
    keep, none = os.dup(2), os.open(os.devnull, os.O_WRONLY)
    try:
        os.dup2(none, 2)
        yield
    finally:
        os.dup2(keep, 2)
        os.close(none)
        os.close(keep)


def scene_copy(kind: str, x, work: Path) -> dict:
    """The scene in `work`, ready to be drawn: {name, w, h, seconds, fps, see_through}."""
    from . import scenes
    src = scenes._folder(x) if kind == "scene" else x
    m = scenes.from_folder(src, work)
    return {**m, "name": m["name"] or Path(src).name}


# ── drawing ────────────────────────────────────────────────────────────────────
def bare(name: str) -> str:
    return re.sub(r'[\\/:*?"<>|\x00-\x1f]+', " ", str(name)).strip(" .")[:100] or "film"


def place(out: Path, over: bool) -> Path:
    out.parent.mkdir(parents=True, exist_ok=True)
    n, new = 1, out
    while new.exists() and not over:
        n += 1
        new = out.with_name(f"{out.stem}-v{n}{out.suffix}")
    return new


_taken: set = set()
_lock = threading.Lock()


@contextmanager
def claim(out: Path, over: bool):
    """A place that no other film of this run takes meanwhile."""
    with _lock:
        n, new = 1, place(out, over)
        while new in _taken:
            n += 1
            new = place(out.with_name(f"{out.stem}-v{n}{out.suffix}"), over)
        _taken.add(new)
    yield new


def draw(folder: Path, out: Path, a, w: int, h: int, fps: float, loud=None, clear: bool = False, tell=lambda p: None) -> None:
    """One film from a page that is ready, beside its place first: a file that is there is always a whole one."""
    from . import studio
    end = out.suffix.lower()
    part = out.with_name(f".{out.stem}.part{out.suffix}")
    if end in SOUNDS:
        return sound(folder, out, part, a, loud)
    if end not in FILMS:
        raise Stop(f"The file has to end with {', '.join([*FILMS, *SOUNDS])}.")
    more = ["--format", FILMS[end], "--quality", a.quality, "--fps", a.fps or fps, "--scale", round(a.size / min(w, h), 6) if a.size else 1]
    if a.codec == "hevc":
        more += ["--codec", "hevc"]
    if clear and end != ".mp4":
        more.append("--alpha")
    if loud is not None:
        more += ["--loud", loud]
    if a.start is not None:
        more += ["--start", a.start]
    if a.end is not None:
        more += ["--end", a.end]
    if a.gpu is False:
        more.append("--no-gpu")
    words = []
    p = subprocess.Popen(studio.engine_cmd("render", folder, "-o", part, *more), stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace", env=studio.engine_env(), creationflags=studio.NO_WINDOW)
    try:
        for line in p.stdout:
            if line.startswith("@progress"):
                tell(json.loads(line[10:]).get("pct") or 0)
            elif line.strip():
                words.append(line.strip())
        if p.wait() or not part.is_file():
            raise Stop("It could not be rendered: " + (" ".join(words)[-600:] or "no answer from the renderer"))
        os.replace(part, out)
    finally:
        if p.poll() is None:
            sandbox.kill(p)
            p.wait()
        part.unlink(missing_ok=True)


def sound(folder: Path, out: Path, part: Path, a, loud) -> None:
    from . import studio_deliver, studio_mix
    from .engine import loud as level
    plan = json.loads((folder / "plan.json").read_text(encoding="utf-8")) if (folder / "plan.json").is_file() else {"items": []}
    if not plan["items"]:
        raise Stop("It has no sound.")
    raw, even = folder / "mix.wav", folder / "even.wav"
    end = a.end if a.end is not None else plan.get("total") or max(x.get("start", 0) + x.get("dur", 0) for x in plan["items"])
    studio_mix.render(folder, plan, a.start or 0, end, raw, ["-c:a", "pcm_f32le"])
    level.finish(raw, even, ["-c:a", "pcm_f32le"], loud)
    if bad := studio_deliver._ff(["-i", str(even), *studio_deliver.SOUND[SOUNDS[out.suffix.lower()]], str(part)]):
        part.unlink(missing_ok=True)
        raise Stop(bad)
    os.replace(part, out)


def film(pr: dict, out: Path, a, tell) -> None:
    from . import studio
    if a.aspect:
        pr = {**pr, "w": studio.SIZES[a.aspect][0], "h": studio.SIZES[a.aspect][1]}
    studio.ensure_all(pr)
    with workplace() as d:
        studio.composition(pr, d, float(getattr(a, "size", 0) or 0))
        if out.suffix.lower() in SOUNDS and a.end is None:
            a = argparse.Namespace(**{**vars(a), "end": max(studio.duration(pr), 0.5)})
        draw(d, out, a, pr["w"], pr["h"], pr.get("fps", 30), (pr.get("master") or {}).get("lufs"), tell=tell)


def allowed(pr: dict, a) -> None:
    """When the person wants to approve every film first, that holds here too."""
    from . import config, review
    if a.quality != "draft" and config.load().get("approve") and not review.approved(pr):
        raise Stop("This studio is set to approve every video before its final export. Press Approve in the editor (Notes), or render a draft with -q draft.")


def meter(name: str):
    last = [-1.0, 0.0]

    def tell(p: float) -> None:
        if sys.stderr.isatty() and time.time() - last[1] > 0.2:
            last[:] = p, time.time()
            print(f"\r{name}: {p:3.0f} %", end="", file=sys.stderr, flush=True)
    return tell


def told(out: Path, t: float, more: dict | None = None, as_json: bool = False) -> None:
    if sys.stderr.isatty():
        print("\r" + " " * 60 + "\r", end="", file=sys.stderr)
    size = out.stat().st_size / 1e6
    print(json.dumps({**(more or {}), "file": str(out), "megabytes": round(size, 2), "seconds": round(t, 1)}, ensure_ascii=False) if as_json else f"{out}  ({size:.1f} MB in {t:.1f} s)", flush=True)


# ── the commands ───────────────────────────────────────────────────────────────
def listing(a) -> int:
    from . import ai_tools, scenes, studio
    ps = [{"id": p["id"], "kind": "project", "name": p["name"]} for p in studio.projects(ai_tools.UID, ai_tools.ADMIN)]
    ss = [{"id": s["id"], "kind": "scene", "name": s["name"], "seconds": s["seconds"]} for s in scenes.every()]
    print(json.dumps([*ps, *ss], ensure_ascii=False, indent=1) if a.json else "\n".join(f"{x['id']:<12}{x['kind']:<9}{x['name']}" for x in [*ps, *ss]) or "Nothing is here yet.")
    return 0


def lint(a) -> int:
    from . import lint as rules
    kind, x = find(a.what)
    with quiet():
        l = findings(kind, x, a)
    n = {k: sum(q["level"] == k for q in l) for k in ("error", "warning", "note")}
    root = f"{a.what.rstrip('/')}/".replace("\\", "/") if kind == "folder" and Path(a.what).is_dir() else ""
    print(json.dumps({"found": l, **n}, ensure_ascii=False, indent=1) if a.json else (rules.said(l, root) + "\n" if l else "") + f"{n['error']} errors, {n['warning']} warnings, {n['note']} notes")
    return 1 if n["error"] or a.strict and n["warning"] else 0


def findings(kind: str, x, a) -> list[dict]:
    from . import ai_tools, lint as rules
    if kind == "project":
        return rules.film(x, lambda p, ts: ai_tools._shots(p, ts, 540), files=not a.quick)
    if kind == "scene":
        return rules.scene(x, a.quick)
    with workplace() as d:
        try:
            m = scene_copy(kind, x, d / "scene")
            return rules.folder(d / "scene", m["seconds"], m["see_through"], a.quick)
        except ai_tools.Problem as e:  # it can't even be built
            m = re.search(r"([\w./-]+\.(?:tsx?|jsx?|html)):? (?:line )?(\d+)", str(e))
            return [{"level": "error", "rule": "code", "what": str(e), "file": m[1] if m else "index.html", **({"line": int(m[2])} if m else {})}]


def render(a) -> int:
    kind, x = find(a.what)
    t = time.time()
    if kind == "project":
        allowed(x, a)
        out = place(Path(a.out or bare(x["name"]) + ".mp4").expanduser().resolve(), a.force)
        film(x, out, a, meter(x["name"]))
    else:
        if a.aspect:
            raise Stop("A scene has one shape. --aspect is for projects.")
        with workplace() as d:
            m = scene_copy(kind, x, d / "scene")
            out = place(Path(a.out or bare(m["name"]) + (".webm" if m["see_through"] else ".mp4")).expanduser().resolve(), a.force)
            draw(d / "scene", out, a, m["w"], m["h"], m["fps"], clear=m["see_through"], tell=meter(m["name"]))
    told(out, time.time() - t, as_json=a.json)
    return 0


# ── many films from a table ────────────────────────────────────────────────────
def rows(f: Path) -> list[dict]:
    """[{column: value}] from a CSV or JSON file. In JSON a row may also be {name, values: {…}}, and there may be a list called rows, versions or variants."""
    f = f.expanduser()
    if not f.is_file():
        raise Stop(f"There is no file {f}.")
    t = f.read_text(encoding="utf-8-sig")
    if f.suffix.lower() in (".csv", ".tsv", ".txt"):
        head = t.split("\n", 1)[0]
        l = [{str(k).strip(): v for k, v in r.items() if k is not None and v not in (None, "")} for r in csv.DictReader(t.splitlines(True), delimiter=max("\t;,", key=head.count))]
    else:
        try:
            l = json.loads(t)
        except ValueError as e:
            raise Stop(f"{f.name} is not right JSON: {e}") from None
        if isinstance(l, dict):
            l = next((l[k] for k in ("rows", "versions", "variants") if isinstance(l.get(k), list)), None)
        if not isinstance(l, list) or not all(isinstance(r, dict) for r in l):
            raise Stop('The JSON has to be a list of rows: [{"name": "one", "title": "Hello"}, …]')
        l = [{**{k: v for k, v in r.items() if k != "values"}, **r["values"]} if isinstance(r.get("values"), dict) else r for r in l]
    l = [r for r in l if r]
    if not l:
        raise Stop(f"{f.name} has no rows.")
    return l


def filled(v, row: dict, used: set):
    """The same with {{column}} replaced by its value, in every text."""
    if isinstance(v, str) and "{{" in v:
        def put(m):
            k = next((c for c in row if c.strip().lower() == m[1].strip().lower()), None)
            if k is None:
                return m[0]
            used.add(k)
            return str(row[k])
        return re.sub(r"\{\{([^{}]+)\}\}", put, v)
    if isinstance(v, list):
        return [filled(x, row, used) for x in v]
    if isinstance(v, dict):
        return {k: filled(x, row, used) for k, x in v.items()}
    return v


def media_of(v: str, base: Path) -> str:
    from . import ai_edit, studio
    for p in (Path(v).expanduser(), base / v):
        if p.is_file():
            p = p.resolve()
            there = next((k for k, it in studio.media().items() if Path(it.get("path") or "") == p and not it.get("trashed")), None)
            return there or studio.add_media(p, "owner")["id"]
    try:
        return ai_edit.media_id(v)
    except ai_edit.Problem:
        raise Stop(f"There is no file “{v}”, and nothing in Media has this name.") from None


def project_row(pr: dict, row: dict, base: Path) -> dict:
    """The project with the values of one row: {{column}} in titles, a title by its words now, and “clip 2” for another file in the place of a clip."""
    from . import ai_edit, studio
    new, used = json.loads(json.dumps(pr)), set()
    new["texts"] = filled(new.get("texts") or [], row, used)
    swaps = []
    for k, v in row.items():
        if k in used:
            continue
        if m := re.fullmatch(r"clip\s*(\d+)(\s+length)?", k.strip(), re.I):
            if not 1 <= int(m[1]) <= len(new["clips"]):
                raise Stop(f"There is no clip {m[1]}: the project has {len(new['clips'])}.")
            if not m[2]:
                swaps.append((int(m[1]), v, next((row[c] for c in row if re.fullmatch(rf"clip\s*{m[1]}\s+length", c.strip(), re.I)), None)))
            continue
        hit = [t for t in new["texts"] if str(t.get("text", "")).strip() == k.strip() or t["id"] == k.strip()]
        if not hit:
            words = [str(t.get("text", ""))[:40] for t in pr.get("texts") or [] if not t.get("cap")][:12]
            raise Stop(f"Nothing in this project takes the column “{k}”. Write {{{{{k}}}}} in a title, or name the column after the words of a title ({', '.join(f'“{w}”' for w in words) or 'there are none'}) or after a clip (“clip 1”, “clip 1 length”).")
        for t in hit:
            t["text"] = str(v)
            t.pop("words", None)
    for n, v, want in sorted(swaps, reverse=True):  # from the end, so that the numbers stay right
        mid = media_of(str(v), base)
        it, c = studio.media()[mid], new["clips"][n - 1]
        s, old = studio.clip_starts(new["clips"])[n - 1], ai_edit.length(c)
        whole = float(it.get("duration") or 0) if it["kind"] == "video" else 1e9
        length = min(whole, old if want in (None, "") else whole if str(want).strip().lower() == "all" else float(want))
        if length == 1e9 or length < 0.1:
            raise Stop(f"“clip {n} length” is a number of seconds, or all for the whole of a video.")
        if length < old - 0.02:
            ai_edit.cut(new, s + length, s + old)
        elif length > old + 0.02:
            ai_edit._open(new, s + old, length - old)
        c = new["clips"][n - 1]
        for k in ("curve", "kf", "rev", "speedCurve"):
            c.pop(k, None)
        c.update({"media": mid, "in": 0.0, "out": round(length, 3), "speed": 1})
    return new


def scene_row(work: Path, row: dict) -> None:
    """One row put into a copy of a scene: {{column}} in its files, a value by its name, or words by what they say now."""
    from . import scene_link, scenes
    used: set = set()
    for f in scene_link._files(work):
        t = f.read_text(encoding="utf-8")
        safe = {k: html.escape(str(v), quote=True) if f.suffix == ".html" else str(v) for k, v in row.items()}
        if (new := filled(t, safe, used)) != t:
            f.write_text(new, encoding="utf-8", newline="\n")
    now, put = {x["id"]: x for x in scene_link.listed(work)}, {}
    for k, v in row.items():
        if k in used:
            continue
        low = k.strip().lower()
        hit = [i for i in now if low in (i.lower(), i.split("|")[-1].lower() if i.startswith("v|") else "", ".".join(i.split("|")[1:]).lower() if i.startswith("v|") else "")] or \
            [i for i, x in now.items() if i.startswith("t|") and str(x["value"]).strip().lower() == low] or [i for i, x in now.items() if i.startswith("c|") and low in (i[2:].lower(), str(x["value"]).lower())]
        if not hit:
            can = [i.split("|")[-1] if i.startswith("v|") else str(x["value"])[:40] for i, x in now.items() if i[0] in "vt"][:20]
            raise Stop(f"Nothing in this scene takes the column “{k}”. Write {{{{{k}}}}} in its code, or name the column after one of these: {', '.join(f'“{c}”' for c in can) or 'nothing yet'}.")
        if len({i.split("|")[1] for i in hit}) > 1 and hit[0].startswith("v|"):
            raise Stop(f"Several blocks take “{k}”. Name the column like this: {', '.join('.'.join(i.split('|')[1:]) for i in hit)}.")
        for i in hit:
            put[i] = float(v) if now[i].get("type") == "number" and re.fullmatch(r"-?\d+(\.\d+)?", str(v).strip()) else v
    files, values = scene_link.planned(work, now, put)
    for rel, t in files.items():
        (work / rel).write_text(t, encoding="utf-8", newline="\n")
    own = values.pop("", None)
    for vals in (values, own):
        if vals:
            scenes._set_values(work / "index.html", vals)


def batch(a) -> int:
    from . import ai_tools, scene_link, scenes, studio
    kind, x = find(a.what)
    data, home = rows(Path(a.data)), Path(a.out_dir).expanduser().resolve()
    if kind == "project":
        allowed(x, a)
    elif a.aspect:
        raise Stop("A scene has one shape. --aspect is for projects.")
    base, t0 = Path(a.data).expanduser().resolve().parent, time.time()
    todo = []
    for n, r in enumerate(data, 1):  # every row is looked at before the first film is drawn
        name = next((str(r[k]) for k in ("file", "name", "id") if r.get(k)), f"{n:03d}")
        todo.append((n, bare(Path(name).stem if Path(name).suffix.lower() in {**FILMS, **SOUNDS} else name), r))

    def values(r: dict, text: str, takes=()) -> dict:
        """The row without its own name, unless the film shows it: as {{name}}, or as a value that is called so."""
        return {k: v for k, v in r.items() if k not in ("file", "name", "id") or f"{{{{{k}}}}}" in text or k in takes}
    with workplace() as d:
        src = None
        if kind != "project":
            src = d / "source"
            shutil.copytree(scenes._folder(x) if kind == "scene" else x, src, ignore=shutil.ignore_patterns("node_modules", ".*", "renders", "frames"), copy_function=scenes._copy)
            if not (src / "index.html").is_file():
                (src / "index.html").write_text(scenes._react_page(src, {}), encoding="utf-8", newline="\n")
        many = max(1, min(a.jobs, len(todo)))

        def one(n: int, name: str, r: dict) -> None:
            t, tell = time.time(), meter(f"{n} of {len(data)}") if many == 1 else lambda p: None
            if kind == "project":
                new = project_row(x, values(r, json.dumps(x.get("texts") or [], ensure_ascii=False).lower()), base)
                with claim(home / f"{name}{a.format}", a.force) as out:
                    film(new, out, a, tell)
            else:
                work = d / f"row{n}"
                shutil.copytree(src, work, copy_function=scenes._copy)
                scene_row(work, values(r, "".join(f.read_text(encoding="utf-8") for f in scene_link._files(work)).lower(), {x["id"].split("|")[-1].lower() for x in scene_link.listed(work) if x["id"].startswith("v|")}))
                m = scenes.prepare(work)
                with claim(home / f"{name}{'.webm' if m['see_through'] and a.format == '.mp4' else a.format}", a.force) as out:
                    draw(work, out, a, m["w"], m["h"], m["fps"], clear=m["see_through"], tell=tell)
                shutil.rmtree(work, ignore_errors=True)
            told(out, time.time() - t, {"row": n}, a.json)

        def safe(x) -> bool:
            try:
                if not stop:
                    one(*x)
                return not stop
            except (Stop, ai_tools.Problem, studio.Problem, RuntimeError, OSError, ValueError) as e:
                say(f"Row {x[0]} ({x[1]}): {e}")
                if x[0] == 1 and isinstance(e, Stop) and "takes the column" in str(e):
                    stop.append(1)  # it would be the same in every row
                return False
        stop: list = []
        good = [safe(todo[0])]
        with ThreadPoolExecutor(many) as pool:
            good += pool.map(safe, todo[1:])
        bad = good.count(False)
    say(f"{len(data) - bad} of {len(data)} films in {time.time() - t0:.0f} s, in {home}")
    return 1 if bad else 0


def send(a) -> int:
    from . import review_share
    kind, x = find(a.what)
    if kind != "project":
        raise Stop("review is for projects. Put the scene in a project first.")
    t = time.time()
    told(review_share.file(x, Path(a.out).expanduser().resolve() if a.out else Path.cwd() / f"{bare(x['name'])} review.html", meter(x["name"]), a.force), time.time() - t, as_json=a.json)
    return 0


# ── new versions ──────────────────────────────────────────────────────────
def renew(a) -> int:
    """The same updater as Help > Updates. A studio that is running does it itself, and starts again as the new version."""
    from . import VERSION, __main__ as start, config, update
    cfg = config.load()
    port = int(cfg["server"]["port"])
    on = start.running(port)

    def ask(do: str = "") -> dict:
        if not on:
            return update.seek(cfg, True) if do else update.status(cfg)
        r = urllib.request.Request(f"http://127.0.0.1:{port}/api/update", json.dumps({"do": do}).encode() if do else None, {"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(r, timeout=1800) as x:
                return json.loads(x.read())
        except urllib.error.HTTPError as e:
            raise Stop(json.loads(e.read() or b"{}").get("error") or "The studio did not answer.") from None
        except (OSError, ValueError):
            raise Stop("The studio did not answer.") from None

    if a.back:
        s = ask()
        if not s["back"]:
            raise Stop("There is no earlier version to go back to.")
    else:
        say("Looking for a new version ...")
        s = ask("look")
        if s["error"]:
            raise Stop(s["error"])
    want = s["back"] if a.back else s["ready"] or s["new"]
    if not want:
        print(f"You have the newest version: {s['version']}")
        return 0
    if not a.back and s["notes"]:
        say(s["notes"].strip() + "\n")
    if a.check:
        print(f"A new version is there: {want} (you have {s['version']}). Install it with: fulato update")
        return 0
    if on:
        ask("back" if a.back else "install")
        say(f"The studio stops, installs {want} and starts again ...")
        now = start.wait_for(port, s["version"])
    else:
        if update.commands():
            raise Stop("Another command is working with the studio. Try again when it is done.")
        try:
            now = (update.go_back if a.back else update.install)(lambda t: say(f"{t} ..."))
        except update.Bad as e:
            raise Stop(f"{e} You go on with {VERSION}.") from None
    if now != want:
        raise Stop(f"The version stayed {now or 'the same'}. The reason is in Help > Updates.")
    print(f"Fulato Studio is now {now}")
    return 0


# ── looking ────────────────────────────────────────────────────────────────────
def preview(a) -> int:
    kind, x = find(a.what)
    if kind != "project":
        from . import scenes
        return live(x if kind == "folder" else scenes._folder(x), a)
    from . import __main__ as start, config
    if a.port:
        os.environ["FULATO_STUDIO_PORT"] = str(a.port)
    port = int(config.load()["server"]["port"])
    url = f"http://localhost:{port}/?project={x['id']}"
    if start.running(port):
        print(url)
        if not a.no_open:
            webbrowser.open(url)
        return 0
    start.serve("" if a.no_open else url)
    return 0


def live(folder: Path, a) -> int:
    """A folder in the browser: play, step through it, and see every change in its files."""
    from . import scene_link, scenes
    from .engine import player
    with workplace() as d:
        work, sig = d / "scene", scene_link._sig(folder)
        scenes.from_folder(folder, work)
        url = player.open_film(work, live=True, port=a.port or 0)
        print(f"{url}\nEvery change in {folder} is shown at once. Ctrl+C ends it.", flush=True)
        if not a.no_open:
            webbrowser.open(url)
        try:
            while True:
                time.sleep(0.1)
                try:
                    now = scene_link._sig(folder)
                    if now != sig:
                        time.sleep(0.05)
                        if scene_link._sig(folder) != now:  # still being written
                            continue
                except OSError:  # the studio is putting a new state in its place
                    continue
                if now == sig:
                    if player._now["job"]:
                        player._now["job"].used = time.time()
                    continue
                sig, new, t = now, d / f"new{time.time_ns()}", time.time()
                try:
                    scenes.from_folder(folder, new)
                    for f in new.rglob("*"):  # file by file: the page may be reading one
                        to = work / f.relative_to(new)
                        if f.is_file() and (not to.is_file() or to.stat().st_size != f.stat().st_size or to.read_bytes() != f.read_bytes()):
                            to.parent.mkdir(parents=True, exist_ok=True)
                            os.replace(f, to)
                    player.fresh()
                    say(f"{time.strftime('%H:%M:%S')} shown again ({time.time() - t:.2f} s)")
                except (scenes.Problem, OSError) as e:
                    say(f"{time.strftime('%H:%M:%S')} {e}")
                finally:
                    shutil.rmtree(new, ignore_errors=True)
        except KeyboardInterrupt:
            player.close()
    return 0


def pack(a) -> int:
    from . import ai_tools, studio_kit
    called = {"lut": "LUT", "text": "text design", "graph": "effect", "shader": "effect"}

    def words(p) -> str:
        l = [called.get(x["type"], x["type"]) for x in p["items"]]
        return ", ".join(f"{l.count(k)} {k}{'s' if l.count(k) > 1 else ''}" for k in dict.fromkeys(l))
    uid = ai_tools.UID
    l = studio_kit.packs(uid)["l"]
    if a.part == "list":
        print(json.dumps([{**{k: p.get(k, "") for k in ("id", "name", "ver", "by", "about", "url")}, "items": [{"type": x["type"], "name": x["name"]} for x in p["items"]]} for p in l], ensure_ascii=False, indent=1) if a.json
              else "\n".join(f"{p['id']:<12}{p['name']} {p['ver']}: {words(p)}" for p in l) or "No packs yet.")
        return 0
    if a.part == "remove":
        p = next((p for p in l if a.what.lower() in (p["id"], p["name"].lower())), None)
        if not p:
            raise Stop(f"There is no pack named {a.what}. See: fulato pack list")
        studio_kit.pack_remove(uid, p["id"])
        print(f"Removed {p['name']}.")
        return 0
    f = Path(a.what).expanduser()
    if f.is_file():
        if f.stat().st_size > 200 << 20:
            raise Stop("The pack is larger than 200 MB.")
        p = studio_kit.pack_add(uid, f.read_bytes(), f.name)["l"][0]
    elif "://" in a.what or a.what.lower().startswith(("github.com/", "www.github.com/")):
        p = studio_kit.pack_url(uid, a.what)["l"][0]
    else:
        raise Stop(f"There is no file {a.what}, and it is not an address.")
    print(f"Installed {p['name']} {p['ver']}: {words(p)}. It is in the studio under Creator > Add-on Packs.")
    return 0


def main(argv: list[str]) -> int:
    p = argparse.ArgumentParser(prog="fulato", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="do", metavar="command")
    sub.add_parser("start", help="start the studio and open it")
    q = sub.add_parser("list", help="projects and scenes, with their ids")
    q.add_argument("--json", action="store_true")
    what = {"help": "a project or scene (id or name), or a folder with index.html or scene.tsx"}
    q = sub.add_parser("preview", help="open a project, a scene or a folder")
    q.add_argument("what", **what)
    q.add_argument("--port", type=int, default=0)
    q.add_argument("--no-open", action="store_true", help="only print the address")
    q = sub.add_parser("lint", help="find mistakes")
    q.add_argument("what", **what)
    q.add_argument("--quick", action="store_true", help="only from the code, without drawing")
    q.add_argument("--strict", action="store_true", help="warnings also count as a failure")
    q.add_argument("--json", action="store_true")
    for name, text in (("render", "make the film"), ("batch", "make one film for every row of a table")):
        q = sub.add_parser(name, help=text)
        q.add_argument("what", **what)
        if name == "render":
            q.add_argument("-o", "--out", help=f"the file to write: {', '.join([*FILMS, *SOUNDS])}")
        else:
            q.add_argument("--data", required=True, help="a CSV or JSON file: one row, one film")
            q.add_argument("--out-dir", required=True)
            q.add_argument("--jobs", type=int, default=3, help="films at the same time (3)")
            q.add_argument("--format", default=".mp4", type=lambda s: "." + s.lower().lstrip("."), choices=[*FILMS, *SOUNDS], metavar="mp4|mov|webm|wav|mp3|flac|m4a")
        q.add_argument("-q", "--quality", default="looks", choices=["draft", "looks", "delivery"])
        q.add_argument("--size", type=int, help="the shorter side in pixels, such as 720, 1080 or 2160")
        q.add_argument("--aspect", choices=["9:16", "16:9", "1:1", "4:5"], help="another shape, for this film only")
        q.add_argument("--fps", type=float)
        q.add_argument("--start", type=float)
        q.add_argument("--end", type=float)
        q.add_argument("--codec", default="h264", choices=["h264", "hevc"])
        q.add_argument("--gpu", dest="gpu", action="store_true", default=None, help="use the graphics card (this is what it does when there is one)")
        q.add_argument("--no-gpu", dest="gpu", action="store_false")
        q.add_argument("--force", action="store_true", help="replace a file that is there; otherwise the new one gets -v2")
        q.add_argument("--json", action="store_true", help="answer as JSON, one line for each film")
    q = sub.add_parser("review", help="one file with the draft, for somebody else's notes and OK")
    q.add_argument("what", help="a project (id or name)")
    q.add_argument("-o", "--out", help="the .html file to write")
    q.add_argument("--force", action="store_true", help="replace a file that is there")
    q.add_argument("--json", action="store_true")
    q = sub.add_parser("update", help="look for a new version and install it")
    g = q.add_mutually_exclusive_group()
    g.add_argument("--check", action="store_true", help="only look, install nothing")
    g.add_argument("--back", action="store_true", help="go back to the version before")
    q = sub.add_parser("pack", help="looks, LUTs, text designs, effects and scenes from other people")
    k = q.add_subparsers(dest="part", metavar="install | list | remove", required=True)
    k.add_parser("install", help="from a file, or from an address").add_argument("what", help="a .zip, a look, a LUT or a text design, or https://github.com/name/repository")
    k.add_parser("list", help="what is installed").add_argument("--json", action="store_true")
    k.add_parser("remove", help="take one away; what is already in a film stays").add_argument("what", help="its name or id")
    a = p.parse_args(argv)
    for s in (sys.stdout, sys.stderr):
        if hasattr(s, "reconfigure"):
            s.reconfigure(encoding="utf-8", errors="replace")
    from .accounts import Problem
    from .studio import Problem as Other
    try:
        return {"list": listing, "preview": preview, "lint": lint, "render": render, "batch": batch, "review": send, "update": renew, "pack": pack}[a.do](a)
    except (Stop, Problem, Other) as e:
        say(e)
        return 2
    except KeyboardInterrupt:
        say("Stopped.")
        return 130
