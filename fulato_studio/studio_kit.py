
"""The Video Studio's creator tools that need this PC: sound spectrum, eyes and private things in a picture, breaths, sharp frames,
stock libraries, fonts, repairs (uneven frame times, drifting sound), loops, small GIF and WebP files, watch folders, file checks,
encoder tests, add-on packs and what happens after an export.

Everything runs here. Only a stock search, a Google font and a webhook reach the internet, and only when a person asks for them."""
from __future__ import annotations

import base64
import os
import re
import secrets
import shutil
import subprocess
import threading
import time
from pathlib import Path

from . import VERSION, studio, studio_media, studio_prod, studio_tools

NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
Problem, _num, _safe, _ff = studio.Problem, studio._num, studio_prod._safe, studio_prod._ff
ROOT = studio.DATA / "kit"
_ID = re.compile(r"[0-9a-f]{10,12}")
# open libraries turn away programs that do not say what they are and where to read about them
AGENT = f"FulatoStudio/{VERSION} (+https://github.com/mahbub9179/fulato-studio)"
_lock = threading.Lock()


def _own(mid: str, uid: str, admin: bool) -> dict:
    if not studio.may_use(mid, uid, admin) or mid not in studio.media():
        raise Problem("Media not found.")
    return studio.media()[mid]


def _owner(admin: bool, what: str) -> None:
    if not admin:
        raise Problem(f"Only the owner of this PC can {what}.")


def _add(p: Path, uid: str) -> dict:
    return studio_prod._pub(studio.add_media(p, uid))


def _made(name: str) -> Path:
    d = studio.DERIVED / "kit" / secrets.token_hex(4)
    d.mkdir(parents=True, exist_ok=True)
    return d / name


def _pcm(path: str, sr: int, a: float = 0, secs: float = 1800):
    import numpy as np
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", str(a), "-t", str(secs), "-i", path, "-vn", "-ac", "1", "-ar", str(sr), "-f", "f32le", "-"], capture_output=True, creationflags=NO_WINDOW).stdout
    return np.frombuffer(raw[: len(raw) // 4 * 4], dtype=np.float32)


# ── what each person has set here ────────────────────────────────────────────
def _conf_file(uid: str) -> Path:
    return ROOT / (re.sub(r"\W", "", uid) + ".json")


def conf(uid: str) -> dict:
    c = studio._read(_conf_file(uid)) or {}
    return c if isinstance(c, dict) else {}


def _keep(uid: str, **kw) -> dict:
    with _lock:
        c = {**conf(uid), **kw}
        ROOT.mkdir(parents=True, exist_ok=True)
        studio._write(_conf_file(uid), c)
    return c


def ofx() -> list[dict]:
    """The OpenFX plugins installed on this PC, in the folders every program looks in."""
    l = [Path(x) for x in os.environ.get("OFX_PLUGIN_PATH", "").split(os.pathsep) if x] + [Path(os.environ.get("CommonProgramFiles", r"C:\Program Files\Common Files")) / "OFX" / "Plugins"]
    out = {}
    for d in l:
        for p in list(d.glob("*.ofx.bundle")) + list(d.glob("*/*.ofx.bundle")) if d.is_dir() else []:
            out.setdefault(p.name[: -len(".ofx.bundle")], str(p))
    return [{"name": k, "path": v} for k, v in sorted(out.items())[:300]]


def adapters(uid: str, admin: bool) -> dict:
    c = conf(uid).get("adapt") or {}
    return {"l": [{"id": k, **{q: v[q] for q in ("name", "what", "in")}, "cmd": (c.get(k) or (CLOUD if k == "cloud" else "")) if admin else "", "ready": bool(admin and (c.get(k) or k == "cloud") and _cmd(c.get(k) or CLOUD, {}))} for k, v in ADAPT.items()]}


def _cmd(line: str, fill: dict) -> list[str]:
    """The program and its arguments, each value as one argument: nothing goes through a shell."""
    import shlex
    try:
        a = [x[1:-1] if len(x) > 1 and x[0] == x[-1] == '"' else x for x in shlex.split(line, posix=False)]
    except ValueError:
        return []
    exe = shutil.which(a[0]) if a else None
    return [exe, *(re.sub(r"\{(\w+)\}", lambda m: str(fill.get(m[1], m[0])), x) for x in a[1:])] if exe else []


def adapter_set(uid: str, admin: bool, local: bool, k: str, line: str) -> dict:
    _owner(admin and local, "connect programs to it, sitting at it")
    line = " ".join(line.split())[:600]
    if k not in ADAPT:
        raise Problem("Not found.")
    if line:
        if not _cmd(line, {}):
            raise Problem("The program in this line was not found on this PC.")
        miss = [x for x in re.findall(r"\{\w+\}", ADAPT[k]["in"]) if x in ("{out}", "{video}", "{url}", "{file}", "{to}") and x not in line]
        if miss:
            raise Problem(f"The line needs {' and '.join(miss)}, so Fulato Studio can put the files there.")
    c = dict(conf(uid).get("adapt") or {})
    c[k] = line
    _keep(uid, adapt=c)
    return adapters(uid, admin)


def adapter_run(uid: str, admin: bool, k: str, v: dict) -> dict:
    """Runs a connected program on a clip and adds what it made."""
    _owner(admin, "start programs on it")
    line = (conf(uid).get("adapt") or {}).get(k) or ""
    if not line:
        raise Problem(f"No {ADAPT[k]['name'].lower()} is connected yet. Add one in Creator, Connections.")
    vid = _own(str(v.get("video")), uid, admin) if v.get("video") else None
    aud = _own(str(v.get("audio")), uid, admin) if v.get("audio") else None

    def work(j):
        out = _made(f"{_safe(Path((vid or aud or {'name': 'made'})['name']).stem, 50)} {k}{'.wav' if k == 'voice' else '.mp4'}")
        src = (vid or {}).get("path", "")
        if vid and v.get("b"):
            j["step"], cut = "Preparing the clip", _made("in.mp4")
            _ff(j, ["-ss", str(_num(v.get("a"), 0, 36000, 0)), "-to", str(_num(v.get("b"), 0, 36000, 0)), "-i", src, "-c:v", "libx264", "-preset", "fast", "-crf", "14", "-pix_fmt", "yuv420p", "-c:a", "aac", str(cut)])
            src = str(cut)
        cmd = _cmd(line, {"video": src, "audio": (aud or {}).get("path", ""), "strength": _num(v.get("strength"), 0, 1, 0.7), "text": str(v.get("text") or "")[:4000], "plugin": next((x["path"] for x in ofx() if x["name"] == v.get("plugin")), "") if k == "ofx" else "", "lang": re.sub(r"\W", "", str(v.get("lang") or ""))[:8], "out": str(out)})
        if not cmd:
            raise Problem("The connected program is not there any more.")
        j["step"] = f"{ADAPT[k]['name']} is working"
        studio_prod._other(j, cmd)
        if not out.is_file() or not out.stat().st_size:
            raise Problem("The program finished but made no file.")
        return {"media": _add(out, uid)}
    return studio_media._start(uid, k, work)


# ── the one door ─────────────────────────────────────────────────────────────
def places(ids: list, uid: str, admin: bool, local: bool) -> dict:
    """Where files lie on this computer, for the timeline file of another editor. Only for the person who sits at it."""
    m = studio.media()
    if not (admin and local):
        return {"places": {}}
    return {"places": {i: Path(m[i].get("orig") or m[i]["path"]).as_uri() for i in ids[:5000] if i in m and studio.may_use(i, uid, admin)}}


def do(what: str, body: dict, uid: str, admin: bool, local: bool = True, asst=None) -> dict:
    from . import cloud_voices, libraries, storyboard, studio_live
    s = lambda k: str(body.get(k) or "")  # noqa: E731
    n = lambda k, a=0, b=36000, d=0: _num(body.get(k), a, b, d)  # noqa: E731
    ids = [str(x) for x in body.get("ids") or []] if isinstance(body.get("ids"), list) else []
    raw = lambda: base64.b64decode(s("data").split(",")[-1])  # noqa: E731
    table = {
        "spec": lambda: _own(s("media"), uid, admin) and spectrum(s("media")), "eyes": lambda: eyes(s("media"), n("a"), n("b"), uid, admin),
        "spoken": lambda: spoken(ids, s("lang") or "auto", s("engine") if s("engine") in ("fast", "exact") else "auto", uid, admin), "titles": lambda: titles(asst, body.get("texts") if isinstance(body.get("texts"), list) else []),
        "who": lambda: tell_apart(body.get("l") if isinstance(body.get("l"), list) else [], int(n("n", 2, 8, 2)), uid, admin), "dubline": lambda: {"wav": base64.b64encode(studio_tools.say_line(s("lang"), s("text"), bool(body.get("man")))).decode()},
        "focus": lambda: focus(s("media"), n("a"), n("b"), int(n("w", 16, 8192, 1080)), int(n("h", 16, 8192, 1920)), uid, admin), "beep": lambda: beep(n("hz", 200, 4000, 1000), uid),
        "mouth": lambda: mouth(s("media"), n("a"), n("b"), uid, admin), "beats": lambda: _own(s("media"), uid, admin) and hits(s("media")),
        "private": lambda: private(s("media"), n("a"), n("b"), body.get("want") or [], uid, admin), "breaths": lambda: breaths(s("media"), uid, admin), "cut": lambda: cut_person(raw()), "sharp": lambda: sharp(s("media"), int(n("n", 1, 24, 8)), uid, admin, body.get("parts")),
        **{k: (lambda k=k: thumb_part(k, body, raw() if body.get("data") else b"", uid, admin)) for k in ("frame", "words", "lift", "behind", "thumb")},
        "libs": lambda: libraries.state(uid), "libadd": lambda: libraries.add(uid, admin, local, s("dir"), s("name"), body.get("tags")), "libset": lambda: libraries.change(uid, admin, local, s("id"), body.get("name"), body.get("tags")),
        "libgone": lambda: libraries.remove(uid, admin, local, s("id")), "libfind": lambda: libraries.find(uid, s("q"), s("kind"), s("lib"), int(n("count", 1, 100, 60)), int(n("page", 1, 1000, 1))),
        "libtake": lambda: {"media": studio_prod._pub((lambda k: {"id": k, **studio.media()[k]})(libraries.take(uid, s("id"))))}, "libtag": lambda: libraries.tag(uid, admin, local, s("id"), body.get("tags")),
        "stock": lambda: stock(uid, s("who"), s("kind"), s("q"), int(n("page", 1, 50, 1))), "boardinfo": lambda: storyboard.info(uid), "boardplan": lambda: storyboard.plan(s("topic"), s("script"), n("secs", 0, 1800)), "boardbuild": lambda: storyboard.start(uid, admin, body), "boardstate": lambda: storyboard.state(uid), "boardstop": lambda: storyboard.stop(uid), "voicekeys": lambda: cloud_voices.state(uid), "voicekey": lambda: cloud_voices.keep(uid, s("who"), s("key"), body["ai"] if isinstance(body.get("ai"), bool) else None), "stockstate": lambda: stock_state(uid), "stockkey": lambda: stock_key(uid, s("who"), s("key")), "stockadd": lambda: stock_add(uid, s("id")),
        "fonts": lambda: fonts(uid), "fontadd": lambda: font_add(uid, s("name"), raw()), "fontgone": lambda: font_remove(uid, s("id")), "fontnet": lambda: font_google(uid, s("family")),
        "vfr": lambda: vfr(ids, uid, admin), "cfr": lambda: cfr(ids, n("fps", 0, 120), uid, admin), "drift": lambda: drift(s("a"), s("b"), uid, admin), "undrift": lambda: undrift(s("media"), n("ppm", -20000, 20000), uid, admin),
        "loop": lambda: loop(s("media"), n("a"), n("b"), n("over", 0.05, 10, 1), uid, admin), "small": lambda: small(body, uid, admin), "check": lambda: check(s("project"), bool(body.get("deep")), uid, admin),
        "places": lambda: places(ids, uid, admin, local), "show": lambda: show(s("path"), admin, local), "broken": lambda: broken(uid, admin), "mend": lambda: mend(s("id"), uid, admin), "fuzzy": lambda: fuzzy(s("folder"), uid, admin), "relink": lambda: relink(body.get("pairs") if isinstance(body.get("pairs"), dict) else {}, uid, admin),
        "bench": lambda: bench(uid), "benchlast": lambda: conf(uid).get("bench") or {}, "packs": lambda: packs(uid), "packadd": lambda: pack_add(uid, raw(), s("name")), "packurl": lambda: pack_url(uid, s("url")), "packgone": lambda: pack_remove(uid, s("id")), "packset": lambda: pack_set(uid, s("id"), body.get("on", True), s("ver")), "ofx": lambda: {"l": ofx() if admin else []}, "packuse": lambda: pack_use(uid, s("id"), s("item")), "packmake": lambda: pack_make(uid, body),
        "after": lambda: {"after": _after_public(uid), "power": {"what": _power["what"], "secs": max(0, round(_power["at"] - time.time()))} if _power.get("what") else None},
        "afterset": lambda: after_set(uid, admin, body), "hooktest": lambda: hook_test(uid, admin, s("url")), "powerstop": lambda: _power.clear() or {"ok": True},
        "watch": lambda: watch_state(uid), "watchset": lambda: watch_set(uid, admin, body.get("l")), "watchnew": lambda: watch_new(uid), "mouse": lambda: mouse(uid, bool(body.get("on")), admin, local),
        "adapters": lambda: adapters(uid, admin), "adapterset": lambda: adapter_set(uid, admin, local, s("id"), s("line")), "adapt": lambda: adapter_run(uid, admin, s("id") if s("id") in ADAPT else "lips", body),
        **{k: (lambda k=k: studio_live.do(k, body, uid, admin)) for k in studio_live.WHAT},
    }
    if what not in table:
        raise Problem("Unknown tool.")
    return table[what]()


# ── the other parts of this module ─────────────────────────────────────────────
# They ask for things through this file (studio_kit.name), so it has to be loaded first: import studio_kit, not one of them.
from .studio_kit_see import (  # noqa: E402, F401
    STOCK, _found, beep, breaths, cut_person, eyes, focus, follow, hits, mouth, private, read_text, secret_words, sharp, spectrum, spoken, tell_apart,
    thumb_part, titles, unsaid,
)
from .studio_kit_stock import (  # noqa: E402, F401
    Busy, FONTS, LONGEST, TRIES, _fetch, _get, _pause, _rest, _wait, font_add, font_css, font_file, font_files, font_google, font_remove, fonts, fonts_of,
    stock, stock_add, stock_key, stock_state,
)
from .studio_kit_fix import (  # noqa: E402, F401
    PACKS, _export_dir, _lag, _source, bench, broken, cfr, check, drift, frame_times, fuzzy, loop, mend, relink, show, small, studio_render_unique,
    undrift, vfr,
)
from .studio_kit_packs import (  # noqa: E402, F401
    pack_add, pack_make, pack_remove, pack_set, pack_url, pack_use, packs,
)
from .studio_kit_auto import (  # noqa: E402, F401
    ADAPT, CLOUD, _after_public, _power, after, after_clean, after_set, hook_test, mouse, watch_new, watch_run, watch_set, watch_state,
)
