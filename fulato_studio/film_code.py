"""The whole film as code: one readable file with every clip, text, overlay, sound and track. Only what is not the normal value is written, so a
short film is a short file, and saving it again gives the very same film."""
from __future__ import annotations

import json
import re

from . import studio, studio_mix
from .accounts import Problem

LISTS = {"clips": "clip", "texts": "text", "overlays": "overlay", "audio": "sound", "adjust": "adjustment", "marks": "marker"}
HEAD = ("name", "bg", *LISTS, "tracks", "mix", "master")
FIRST = ("id", "media", "file", "text", "t", "start", "dur", "in", "out", "row", "name")
MARK = {"name": "", "color": "#f5b301", "note": ""}


def _clean(kind: str, l: list, m: dict) -> list:
    if kind == "clips":
        return studio._clean_clips(l, m)
    if kind == "marks":
        return [{**MARK, **x} for x in l]
    return {"texts": studio._clean_texts, "overlays": studio._clean_overlays, "audio": studio._clean_audio, "adjust": studio._clean_adjust}[kind]({kind: l}, m)


def _plain(kind: str, x: dict, m: dict) -> dict:
    """This item with nothing chosen: what a key means when it is left out."""
    if kind == "marks":
        return MARK
    got = _clean(kind, [{k: x[k] for k in ("id", "media", "in", "text") if k in x}], m)
    return got[0] if got else {}


def _slim(kind: str, x: dict, m: dict, first: bool = False) -> dict:
    base = _plain(kind, x, m)
    out = {k: v for k, v in x.items() if k in ("id", "media", "text", "start", "dur", "out" if kind in ("clips", "audio") else "id") or k == "in" and v or k not in base or base[k] != v}
    if kind == "clips" and first:
        out.pop("trans", None)
    if "media" in x:
        out["file"] = (m.get(x["media"]) or {}).get("name", "missing file")
    return {**{k: out[k] for k in FIRST if k in out}, **{k: v for k, v in out.items() if k not in FIRST}}


def _short(v):
    """0.17500000000000002 is 0.175."""
    if isinstance(v, float):
        return int(r) if (r := round(v, 5)) == int(r) else r
    return {k: _short(x) for k, x in v.items()} if isinstance(v, dict) else [_short(x) for x in v] if isinstance(v, list) else v


def _say(v) -> str:
    return json.dumps(v, ensure_ascii=False)


def _put(v, pad: str = "") -> str:
    """JSON a person can read: what fits stands on one line."""
    one = _say(v)
    if len(one) + len(pad) <= 110 or not isinstance(v, (dict, list)) or not v:
        return one
    more = pad + "  "
    if isinstance(v, dict):
        return "{\n" + ",\n".join(f"{more}{_say(k)}: {_put(x, more)}" for k, x in v.items()) + f"\n{pad}}}"
    return "[\n" + ",\n".join(more + _put(x, more) for x in v) + f"\n{pad}]"


def write(pr: dict) -> str:
    m, out, pr = studio.media(), {}, _short({k: pr[k] for k in HEAD if k in pr})
    for k in HEAD:
        if k in LISTS:
            out[k] = [_slim(k, x, m, not i) for i, x in enumerate(pr.get(k) or [])]
        elif pr.get(k):
            out[k] = pr[k]
    rows = []
    for k, v in out.items():
        rows.append(f"  {_say(k)}: " + ("[\n" + ",\n".join("    " + _put(x, "    ") for x in v) + "\n  ]" if k in LISTS and v else _put(v, "  ")))
    return "{\n" + ",\n".join(rows) + "\n}\n"


def _read(text: str) -> dict:
    try:
        d = json.loads(text)
    except ValueError as e:
        raise Problem(f"Line {getattr(e, 'lineno', 1)}: {getattr(e, 'msg', 'this is not JSON')}. Each item needs a comma after it, except the last one.") from None
    if not isinstance(d, dict):
        raise Problem("The film is one object: { \"clips\": […], \"texts\": […] }.")
    if odd := [k for k in d if k not in HEAD]:
        raise Problem(f"“{odd[0]}” is not a part of the film. There are: {', '.join(HEAD)}.")
    for k in LISTS:
        if k in d and not (isinstance(d[k], list) and all(isinstance(x, dict) for x in d[k])):
            raise Problem(f"“{k}” is a list of objects: [{{…}}, {{…}}].")
    return d


def _media(x: dict, m: dict, where: str, by_name: dict) -> str:
    v = x.get("media") or x.get("file")
    if v in m:
        return v
    if v in by_name:
        return by_name[v]
    raise Problem(f"{where}: “{str(v or '')[:60]}” is not in Media. Give the id or the exact name of a file there.")


def _odd(where: str, want: dict, got: dict) -> list[str]:
    """What was asked for and did not come out, in words."""
    out = []
    for k, v in want.items():
        if k in ("file", "id", "media") or k in got and _same(v, got[k]):
            continue
        if k not in got:
            if v not in (None, "", 0, False, [], {}):
                out.append(f"{where}: “{k}” with {_say(v)[:60]} is not known there and was left out.")
        else:
            out.append(f"{where}: {k} {_say(v)[:60]} became {_say(got[k])[:60]}.")
    return out


def _same(a, b) -> bool:
    if isinstance(a, dict) and isinstance(b, dict):
        return all(k in b and _same(v, b[k]) or k not in b and v in (None, "", 0, False, [], {}) for k, v in a.items())
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(map(_same, a, b))
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return abs(a - b) < 0.006
    return a == b


def read(pr: dict, text: str, m: dict | None = None) -> tuple[list[str], list[str]]:
    """Makes the project what the code says (changed in place). A part that is left out stays as it is. Gives the ids that changed, and what did not come out as written."""
    d, files = _read(text), studio.media() if m is None else m
    ids: list[str] = []
    said: list[str] = []
    by_name = {v["name"]: k for k, v in files.items() if v.get("name")}
    seen: set[str] = set()
    new = {}
    for kind, one in LISTS.items():
        if kind not in d:
            continue
        l, had = [], {x["id"]: x for x in pr.get(kind) or [] if x.get("id")}
        for i, x in enumerate(d[kind], 1):
            where = f"{one.capitalize()} {i}"
            x = {k: v for k, v in x.items() if k != "file"} | ({"media": _media(x, files, where, by_name)} if kind in ("clips", "overlays", "audio") else {})
            if kind == "texts" and not str(x.get("text") or "").strip():
                raise Problem(f"{where} has no “text”.")
            iid = str(x.get("id") or "")
            if iid and iid in seen:
                raise Problem(f"{where}: the id “{iid}” is there twice. Leave the id out for a new item.")
            if iid and not re.fullmatch(r"[\w-]{1,12}", iid):
                raise Problem(f"{where}: “{iid[:20]}” can't be an id. Leave it out, the studio gives one.")
            x["id"] = iid or studio.secrets.token_hex(4)
            seen.add(x["id"])
            l.append(x)
        try:
            got = _clean(kind, l, files)
        except (TypeError, ValueError, KeyError, AttributeError, IndexError):
            raise Problem(f"A value in “{kind}” has the wrong form. Look at how the same key is written elsewhere in the film.") from None
        there = {x["id"]: x for x in got}
        for i, x in enumerate(l, 1):
            y = there.get(x["id"])
            if y is None:
                raise Problem(f"{one.capitalize()} {i} can't be used here: this kind of file does not fit into “{kind}”.")
            said += _odd(f"{one.capitalize()} {i}", x, y) if not (kind == "clips" and i == 1) else _odd("Clip 1", {k: v for k, v in x.items() if k != "trans"}, y)
            if _short(was := had.get(x["id"])) != _short(y):
                ids.append(x["id"])
            elif was:  # nothing changed here: every digit stays
                there[x["id"]] = was
        new[kind] = [there[y["id"]] for y in got]
    if "tracks" in d:
        new["tracks"] = studio._tracks(d["tracks"])
    if "mix" in d:
        new["mix"] = studio_mix.clean(d["mix"])
    if isinstance(d.get("master"), dict):
        new["master"] = d["master"]
    if "bg" in d:
        if not re.fullmatch(r"#[0-9a-fA-F]{6}", str(d["bg"])):
            raise Problem("bg is a color such as #0f1115.")
        new["bg"] = d["bg"]
    if str(d.get("name") or "").strip():
        new["name"] = str(d["name"]).strip()[:40]
    pr.update(new)
    return ids, said[:30]


def change(pr: dict, o: dict) -> tuple[list[str], list[str]]:
    """The same for an AI app: exact changes, a patch or the whole text."""
    from . import scene_code
    t = write(pr)
    if o.get("text"):
        t = str(o["text"])
    l = [*(o.get("edits") or []), *(scene_code.patch(str(o["patch"])) if o.get("patch") else [])]
    if not l and not o.get("text"):
        raise Problem("code needs edits: [{old, new}], patch or text. get_project with detail=code shows the film as code.")
    rows = [e for e in l if e.get("lines") or e.get("after") is not None]
    if rows:
        t = scene_code._lines(t, rows, "film.json")
    for e in l:
        if e not in rows:
            t = scene_code.swap(t, e, "film.json")
    return read(pr, t)
