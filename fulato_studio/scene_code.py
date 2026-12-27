"""Work on the code of a scene: exact changes that say where they did not fit, search in all files, and the versions from before each change."""
from __future__ import annotations

import difflib
import gzip
import json
import re
import shutil
import time
from pathlib import Path

from . import scenes, studio
from .accounts import Problem

OLD = studio.DATA / "scene-versions"
KEEP = 80  # versions of one scene
REST = 45  # seconds: changes of the same hand within them are one version
_last: dict[str, tuple[str, float]] = {}


# ── changes ─────────────────────────────────────────────────────────────────
def _at(t: str, i: int) -> int:
    return t.count("\n", 0, i) + 1


def _near(t: str, old: str) -> str:
    """The lines that look most like what was searched, so the next try fits."""
    want, l = [x.strip() for x in old.strip("\n").split("\n")], t.split("\n")
    first = max(want, key=len, default="")
    if not first or len(l) > 20_000:
        return ""
    best = max(range(len(l)), key=lambda i: difflib.SequenceMatcher(None, first, l[i].strip(), autojunk=False).quick_ratio(), default=0)
    if difflib.SequenceMatcher(None, first, l[best].strip(), autojunk=False).ratio() < 0.5:
        return ""
    a = max(0, best - want.index(first))
    return " The most similar place:\n" + "\n".join(f"{i + 1}: {l[i][:200]}" for i in range(a, min(len(l), a + min(len(want), 12))))


def _loose(t: str, old: str, new: str) -> tuple[int, int, str] | None:
    """The one place where only the spaces at the start and end of the lines are different. The new lines get the indent of the place."""
    want = [x.strip() for x in old.strip("\n").split("\n")]
    l = t.split("\n")
    if not any(want):
        return None
    hits = [i for i in range(len(l) - len(want) + 1) if l[i].strip() == want[0] and [x.strip() for x in l[i:i + len(want)]] == want]
    if len(hits) != 1:
        return None
    i, lead = hits[0], lambda s: s[:len(s) - len(s.lstrip())]
    k = next(n for n, x in enumerate(want) if x)
    had, has = lead(old.strip("\n").split("\n")[k]), lead(l[i + k])
    out = [has + x[len(had):] if x.strip() and x.startswith(had) else has + x.lstrip() if x.strip() else "" for x in new.strip("\n").split("\n")] if new.strip() else []
    a = len("\n".join(l[:i])) + (1 if i else 0)
    b = a + len("\n".join(l[i:i + len(want)]))
    return a, b, "\n".join(out)


def swap(t: str, e: dict, name: str) -> str:
    """One text for another. `old` has to be there once, or `all` says that every place is meant."""
    old, new = str(e.get("old") or "").replace("\r\n", "\n"), str(e.get("new") if e.get("new") is not None else "").replace("\r\n", "\n")
    if not old:
        raise Problem(f"In {name}: say what to replace (old), or which lines (lines: [first, last]).")
    n = t.count(old)
    if n == 1 or n and e.get("all"):
        return t.replace(old, new)
    if n:
        places, i = [], -1
        while len(places) < 12 and (i := t.find(old, i + 1)) >= 0:
            places.append(_at(t, i))
        raise Problem(f"In {name} the text to replace is there {n} times, at the lines {', '.join(map(str, places))}: “{old[:80]}”. Give more of the text around it, or all: true for every place.")
    if got := _loose(t, old, new):
        return t[:got[0]] + got[2] + t[got[1]:]
    raise Problem(f"In {name} the text to replace is there 0 times: “{old[:80]}”.{_near(t, old)}")


def _lines(t: str, l: list[dict], name: str) -> str:
    """Whole lines, by the numbers they had before any of these changes."""
    rows, spans = t.split("\n"), []
    for e in l:
        if e.get("after") is not None:
            a, b = int(e["after"]) + 1, int(e["after"])
        else:
            a, b = ([int(x) for x in e["lines"]] * 2)[:2]
        if not (1 <= a <= len(rows) + 1 and a - 1 <= b <= len(rows)):
            raise Problem(f"{name} has {len(rows)} lines, so {a} to {b} can't be changed.")
        new = str(e.get("new") if e.get("new") is not None else "").replace("\r\n", "\n")
        spans.append((a, b, (new[:-1] if new.endswith("\n") else new).split("\n") if new else []))
    spans.sort(key=lambda s: (s[0], s[1]), reverse=True)
    for (a, b, _), (_c, d, _x) in zip(spans, spans[1:]):
        if d >= a:
            raise Problem(f"In {name} two changes meet at line {a}. Put them into one.")
    for a, b, new in spans:
        rows[a - 1:b] = new
    return "\n".join(rows)


def patch(text: str) -> list[dict]:
    """A unified diff as single changes. The line numbers in it do not have to be right; the text around does."""
    out, name, old, new = [], "", [], []

    def end() -> None:
        if old != new:
            if not old:
                raise Problem(f"In the patch for {name}, a part has no lines of the old text, so its place can't be found. Leave some unchanged lines around it.")
            out.append({"path": name, "old": "\n".join(old), "new": "\n".join(new)})
        old.clear()
        new.clear()
    rows = text.replace("\r\n", "\n").split("\n")
    for i, r in enumerate(rows):
        if r.startswith("--- ") and i + 1 < len(rows) and rows[i + 1].startswith("+++ "):
            end()
        elif r.startswith("+++ ") and i and rows[i - 1].startswith("--- "):
            name = re.sub(r"^[ab]/", "", r[4:].split("\t")[0].strip())
        elif r.startswith("@@"):
            end()
        elif r.startswith(("diff ", "index ", "\\")):
            continue
        elif name and r[:1] in ("+", "-", " ") or name and not r and i < len(rows) - 1:
            if r[:1] != "+":
                old.append(r[1:])
            if r[:1] != "-":
                new.append(r[1:])
    end()
    if not out:
        raise Problem("The patch has no changes. It is a unified diff: --- a/scene.tsx, +++ b/scene.tsx, @@, then lines that begin with a space, - or +.")
    return out


def apply(work: Path, edits: list) -> None:
    """All changes to the files of a scene. Those with line numbers come first, because they mean the file as it was read."""
    by: dict[str, list[dict]] = {}
    for e in edits[:400]:
        if not isinstance(e, dict):
            raise Problem("Each edit is an object: {path, old, new} or {path, lines: [first, last], new}.")
        by.setdefault(str(e.get("path") or "index.html"), []).append(e)
    for name, l in by.items():
        f = scenes._place(work, name)
        if not f.is_file() or f.suffix.lower() not in scenes.TEXT:
            raise Problem(f"There is no text file “{name[:80]}” in this scene. A new file goes into files.")
        t = f.read_text(encoding="utf-8")
        rows = [e for e in l if e.get("lines") or e.get("after") is not None]
        try:
            t = _lines(t, rows, name) if rows else t
        except (TypeError, ValueError):
            raise Problem(f"In {name}: lines is [first, last], after is one line number.") from None
        for e in l:
            if e not in rows:
                t = swap(t, e, name)
        f.write_text(t, encoding="utf-8", newline="\n")


# ── reading ─────────────────────────────────────────────────────────────────
def texts(folder: Path) -> dict[str, str]:
    """The files a person or an AI wrote, not what was built from them."""
    out, built = {}, (folder / scenes.REACT).is_file()
    for f in sorted(folder.rglob("*")):
        rel = f.relative_to(folder).as_posix()
        if f.suffix.lower() in scenes.TEXT and f.is_file() and rel not in scenes.OURS and not scenes.HIDDEN.match(rel) and not (built and rel == "scene.js") and not rel.endswith((".levels.js", "lock.json")) and f.stat().st_size < 2_000_000:
            out[rel] = f.read_text(encoding="utf-8", errors="replace")
    if "index.html" in out:  # the rule about what the page may load is written by the studio
        out["index.html"] = re.sub(r"<meta[^>]+Content-Security-Policy[^>]*>\s*", "", out["index.html"], flags=re.I)
    return out


def finder(what: str, regex: bool = False, case: bool = False, word: bool = False) -> re.Pattern:
    if not what:
        raise Problem("Say what to search.")
    try:
        r = what if regex else re.escape(what)
        return re.compile(rf"(?<!\w)(?:{r})(?!\w)" if word else r, (0 if case else re.I) | re.M)
    except re.error as e:
        raise Problem(f"This search pattern is not right: {e}") from None


def search(files: dict[str, str], what: str, regex: bool = False, case: bool = False, word: bool = False, most: int = 300) -> list[dict]:
    r, out = finder(what, regex, case, word), []
    for name, t in files.items():
        for i, l in enumerate(t.split("\n"), 1):
            for m in r.finditer(l[:5000]):
                if m.end() > m.start():
                    a = max(0, m.start() - 60)
                    out.append({"file": name, "line": i, "col": m.start(), "len": m.end() - m.start(), "text": l[a:a + 200], "in": m.start() - a})
                    if len(out) >= most:
                        return out
    return out


def replace(sid: str, what: str, new: str, who: str, regex: bool = False, case: bool = False, word: bool = False, only: list | None = None) -> dict:
    """Every place in every file, in one step that can be taken back."""
    r, put, n = finder(what, regex, case, word), {}, 0
    for name, t in texts(scenes._folder(sid)).items():
        if only and name not in only:
            continue
        try:
            got, k = r.subn(re.sub(r"\$(\d)", r"\\\1", new) if regex else lambda _: new, t)
        except (re.error, IndexError) as e:
            raise Problem(f"The new text is not right: {e}") from None
        if k and got != t:
            put[name], n = got, n + k
    if put:
        scenes.write({"files": put}, who, sid, look=False)
    return {"count": n, "files": sorted(put)}


def numbered(t: str, lines: list | None = None) -> str:
    rows = t.split("\n")
    try:
        a, b = ([int(x) for x in lines] * 2)[:2] if lines else (1, len(rows))
    except (TypeError, ValueError):
        raise Problem("lines is [first, last].") from None
    return "\n".join(f"{i}: {rows[i - 1]}" for i in range(max(1, a), min(len(rows), b) + 1))


# ── versions ────────────────────────────────────────────────────────────────
def keep(sid: str, folder: Path, work: Path, who: str) -> None:
    """Called before a change takes its place. A row of quick changes by the same hand is one version."""
    now = time.time()
    by, at = _last.get(sid, ("", 0.0))
    was = texts(folder)
    if was == texts(work):
        return
    _last[sid] = (who, now)
    if by == who and now - at < REST:
        return
    d = OLD / sid
    d.mkdir(parents=True, exist_ok=True)
    f = d / f"{int(now * 1000):013d}.gz"
    tmp = f.with_suffix(".part")
    tmp.write_bytes(gzip.compress(json.dumps({"at": round(now, 1), "who": who, "files": was}, ensure_ascii=False).encode(), 6))
    tmp.replace(f)
    for x in sorted(d.glob("*.gz"))[:-KEEP]:
        x.unlink(missing_ok=True)


def forget(sid: str) -> None:
    _last.pop(sid, None)
    shutil.rmtree(OLD / sid, ignore_errors=True)


def _version(sid: str, vid: str) -> dict:
    scenes._folder(sid)
    f = OLD / sid / f"{vid}.gz"
    if not re.fullmatch(r"\d{13}", str(vid)) or not f.is_file():
        raise Problem("This version is not there any more.")
    return json.loads(gzip.decompress(f.read_bytes()))


def diff(a: dict[str, str], b: dict[str, str], around: int = 3) -> str:
    out = []
    for n in sorted({*a, *b}):
        x, y = a.get(n), b.get(n)
        if x != y:
            out += [f"--- {'a/' + n if x is not None else '/dev/null'}", f"+++ {'b/' + n if y is not None else '/dev/null'}"]
            out += list(difflib.unified_diff((x or "").split("\n"), (y or "").split("\n"), lineterm="", n=around))[2:]
    return "\n".join(out)


def count(d: str) -> tuple[int, int]:
    rows = [r for r in d.split("\n") if not r.startswith(("+++ ", "--- "))]
    return sum(r.startswith("+") for r in rows), sum(r.startswith("-") for r in rows)


def versions(sid: str) -> list[dict]:
    """Newest first. Each one is the scene from before a change, with who changed it and by how much."""
    after, out = texts(scenes._folder(sid)), []
    for f in sorted((OLD / sid).glob("*.gz"), reverse=True):
        try:
            v = _version(sid, f.stem)
        except (OSError, ValueError, Problem):
            continue
        more, less = count(diff(v["files"], after, 0))
        out.append({"id": f.stem, "at": v["at"], "who": v["who"], "files": sorted(n for n in {*v["files"], *after} if v["files"].get(n) != after.get(n)), "more": more, "less": less})
        after = v["files"]
    return out


def compare(sid: str, vid: str) -> dict:
    """What is different now from that version."""
    return {"diff": diff(_version(sid, vid)["files"], texts(scenes._folder(sid)))}


def back(sid: str, vid: str, who: str, only: str = "") -> dict:
    """The code as it was. The code of now becomes a version too, so this can be taken back."""
    was, now = _version(sid, vid)["files"], texts(scenes._folder(sid))
    if only:
        if only not in was:
            raise Problem(f"{only} was not there in that version.")
        was = {**now, only: was[only]}
    _last.pop(sid, None)
    return scenes.write({"files": {n: t for n, t in was.items() if now.get(n) != t}, "remove": [n for n in now if n not in was], "whole": True}, who, sid, look=False)
