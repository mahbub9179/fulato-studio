"""What happens when an export is ready, watch folders, and the mouse while the screen is recorded. A part of studio_kit.py."""
from __future__ import annotations

import os
import re
import secrets
import shutil
import subprocess
import threading
import time
from pathlib import Path

from . import studio, studio_kit, studio_prod


# ── what happens when an export is ready ─────────────────────────────────────
def after_clean(v) -> dict:
    v = v if isinstance(v, dict) else {}
    o = {"open": bool(v.get("open")), "copy": str(v.get("copy") or "").strip().strip('"')[:400], "hook": str(v.get("hook") or "").strip()[:500], "up": " ".join(str(v.get("up") or "").split())[:300], "power": v.get("power") if v.get("power") in ("sleep", "off") else ""}
    if o["hook"] and not re.fullmatch(r"https?://[^\s\"'<>]+", o["hook"]):
        raise studio_kit.Problem("The address must start with https:// or http://.")
    if o["copy"] and not (Path(o["copy"]).is_absolute() and Path(o["copy"]).is_dir()):
        raise studio_kit.Problem("The folder for the copy was not found.")
    if o["up"] and (o["up"].startswith("-") or ":" not in o["up"]):
        raise studio_kit.Problem("Write the place as name:folder, for example drive:Exports.")
    return o


def _mask(url: str) -> str:
    """An address without its secret part: a bot token or a webhook key is never sent back to a screen."""
    return re.sub(r"(?<=/)(?:bot\d+:)?[\w-]{20,}(?=/|$|\?)", lambda m: m[0][:6] + "••••", url)


def _after_public(uid: str) -> dict:
    a = dict(studio_kit.conf(uid).get("after") or {})
    return {**a, "hook": _mask(a["hook"])} if a.get("hook") else a


def _hook_of(uid: str, url: str) -> str:
    """The address as it was typed, or the kept one when only its masked form comes back."""
    old = str((studio_kit.conf(uid).get("after") or {}).get("hook") or "")
    return old if "•" in url and url.strip() == _mask(old) else url


def after_set(uid: str, admin: bool, v: dict) -> dict:
    studio_kit._owner(admin, "choose this")
    studio_kit._keep(uid, after=after_clean({**v, "hook": _hook_of(uid, str(v.get("hook") or ""))}))
    return {"after": _after_public(uid)}


def _said(url: str, data: dict) -> tuple[str, dict]:
    """The same news in the words each service understands."""
    from urllib.parse import parse_qs, urlsplit
    u, text = urlsplit(url), data["text"]
    if u.hostname == "api.telegram.org":
        chat = (parse_qs(u.query).get("chat_id") or [""])[0]
        if not chat:
            raise studio_kit.Problem("Add ?chat_id= and the number of your chat to the Telegram address.")
        return url.split("?")[0], {"chat_id": chat, "text": text}
    if u.hostname in ("discord.com", "discordapp.com"):
        return url, {"content": text[:1900]}
    if u.hostname == "hooks.slack.com":
        return url, {"text": text}
    return url, data


def _hook(url: str, data: dict) -> str:
    import requests
    try:
        url, data = _said(url, data)
        r = requests.post(url, json=data, headers={"User-Agent": studio_kit.AGENT}, timeout=15, allow_redirects=False)
        return "" if r.status_code < 400 else f"The webhook answered {r.status_code}."
    except requests.RequestException:
        return "The webhook did not answer."


def hook_test(uid: str, admin: bool, url: str) -> dict:
    studio_kit._owner(admin, "send webhooks from it")
    url = _hook_of(uid, url)
    after_clean({"hook": url})
    if not url:
        raise studio_kit.Problem("Write the address first.")
    bad = _hook(url, {"event": "test", "text": "Fulato Studio can reach this address."})
    if bad:
        raise studio_kit.Problem(bad)
    return {"ok": True}


_power: dict = {}


def after(uid: str, admin: bool, job: dict, last: bool, name: str) -> str:
    """Runs after every finished export. Returns what could not be done, or ''."""
    c, said = studio_kit.conf(uid).get("after") or {}, []
    if not admin or not c:
        return ""
    out, bad = Path(job.get("out") or "-"), str(job.get("err") or "")
    there = not bad and out.exists()
    if c.get("copy") and there:
        try:
            d = Path(c["copy"])
            if out.is_dir():
                shutil.copytree(out, d / out.name, dirs_exist_ok=True)
            elif out.parent.resolve() != d.resolve():
                shutil.copy2(out, studio_kit.studio_render_unique(d, out.stem, out.suffix))
        except OSError:
            said.append("The copy could not be made.")
    if c.get("up") and there:
        cmd = studio_kit._cmd((studio_kit.conf(uid).get("adapt") or {}).get("cloud") or CLOUD, {"file": str(out), "to": c["up"]})
        if not cmd:
            said.append("The upload program was not found.")
        else:
            try:
                r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="ignore", stdin=subprocess.DEVNULL, creationflags=studio_kit.NO_WINDOW, timeout=3 * 3600)
                if r.returncode:
                    said.append("The upload failed: " + ((r.stderr or "").strip().splitlines() or ["no reason was given"])[-1][:160])
            except (OSError, subprocess.TimeoutExpired):
                said.append("The upload failed.")
    if c.get("hook"):
        size = f"{job.get('size', 0) / 1e6:.1f} MB"
        no = _hook(c["hook"], {"event": "export.failed", "project": name, "error": bad, "text": f"The export of {name} failed: {bad}"} if bad else
                   {"event": "export.done", "project": name, "file": out.name, "bytes": job.get("size", 0), "seconds": round(job.get("secs", 0), 1), "text": f"{out.name} is ready ({size}), from the project {name}."})
        if no:
            said.append(no)
    if last and c.get("open") and there:
        studio.show_file(out)
    if last and c.get("power"):
        _power.update(what=c["power"], at=time.time() + 60)
        threading.Thread(target=_switch, args=(_power["at"],), daemon=True).start()
        studio_kit._keep(uid, after={**c, "power": ""})  # once only: tomorrow's export must not switch the PC off again
    return " ".join(said)


def _switch(at: float) -> None:
    while time.time() < at:
        time.sleep(0.5)
        if _power.get("at") != at:
            return
    what = _power.pop("what", "")
    _power.clear()
    if what == "off":
        subprocess.run(["shutdown", "/s", "/t", "20"], creationflags=studio_kit.NO_WINDOW)
    elif what == "sleep":
        subprocess.run(["rundll32.exe", "powrprof.dll,SetSuspendState", "0,1,0"], creationflags=studio_kit.NO_WINDOW)


# ── watch folders ────────────────────────────────────────────────────────────
_watching = False
_seen: dict[str, dict] = {}


def watch_set(uid: str, admin: bool, l) -> dict:
    studio_kit._owner(admin, "watch its folders")
    out = []
    for x in l[:10] if isinstance(l, list) else []:
        d = Path(str(x.get("dir") or "").strip().strip('"'))
        if not (d.is_absolute() and d.is_dir()):
            raise studio_kit.Problem(f"The folder {str(d)[:120]} was not found.")
        pid = str(x.get("project") or "")
        if pid:
            studio.get(pid, uid, admin)
        out.append({"id": x["id"] if studio_kit._ID.fullmatch(str(x.get("id") or "")) else secrets.token_hex(5), "dir": str(d), "on": bool(x.get("on", True)), "project": pid, "sub": bool(x.get("sub")), "since": studio_kit._num(x.get("since"), 0, 1e11, 0) or round(time.time(), 1), "place": bool(x.get("place")),
                    "proxy": bool(x.get("proxy")), "words": bool(x.get("words")), "sync": bool(x.get("sync")), "lut": x["lut"] if re.fullmatch(r"[0-9a-f]{6,40}", str(x.get("lut") or "")) else ""})
    studio_kit._keep(uid, watch=out)
    watch_run()
    return watch_state(uid)


def watch_state(uid: str) -> dict:
    return {"l": [{**w, "got": (_seen.get(w["id"]) or {}).get("got", [])[-20:], "bad": (_seen.get(w["id"]) or {}).get("bad", "")} for w in studio_kit.conf(uid).get("watch") or []]}


def watch_new(uid: str) -> dict:
    """What arrived since the editor last asked, so it can show it without a reload."""
    out = []
    for w in studio_kit.conf(uid).get("watch") or []:
        s = _seen.get(w["id"]) or {}
        out += [{**x, "project": w["project"], "dir": Path(w["dir"]).name, "place": w.get("place", False), "lut": w.get("lut", "")} for x in s.pop("new", [])]
    return {"l": out}


def _prepare(uid: str, w: dict, m: dict, s: dict) -> dict:
    """What a new file gets before anyone looks at it. Each step may fail alone."""
    snd = m["kind"] == "audio" or bool(m.get("has_audio"))
    try:
        if w.get("proxy") and m["kind"] == "video":
            studio.make_proxy(m["id"])
    except studio_kit.Problem:
        pass
    if w.get("words") and snd:
        from . import studio_ai
        studio_ai.listen(m["id"])
    if not (w.get("sync") and snd and m["kind"] in ("video", "audio")):
        return {}
    had, best = s.setdefault("snd", []), None
    try:
        y = studio_kit._pcm(studio.media_path(m["id"]), 8000, 0, 900)
        for o in had[-12:]:
            if o["kind"] != m["kind"]:  # a camera and a recorder
                off, sure = studio_kit._lag(*((o["y"], y) if o["kind"] == "video" else (y, o["y"])), 8000, 600)
                if sure > 12 and sure > (best or (0,))[0]:
                    best = (sure, off, o["id"])
        had.append({"id": m["id"], "kind": m["kind"], "y": y})
        del had[:-12]
    except Exception:
        return {}
    if not best:
        return {}
    cam, rec = (m["id"], best[2]) if m["kind"] == "video" else (best[2], m["id"])
    return {"pair": {"video": cam, "audio": rec, "off": round(float(best[1]), 4)}}


def _watch_once(uid: str, w: dict) -> None:
    s, now = _seen.setdefault(w["id"], {"done": set(), "got": [], "bad": ""}), time.time()
    d = Path(w["dir"])
    if not d.is_dir():
        s["bad"] = "The folder is not there."
        return
    s["bad"] = ""
    for p in d.rglob("*") if w.get("sub") else d.iterdir():
        try:
            if p.is_symlink() or not p.is_file() or str(p) in s["done"] or p.suffix.lower() not in studio.VIDEO_EXT | studio.AUDIO_EXT | studio.IMAGE_EXT:
                continue
            st = p.stat()
            at = max(st.st_mtime, st.st_ctime)
            if at < w["since"]:
                s["done"].add(str(p))
                continue
            if not st.st_size or now - at < 2 or s.get("size", {}).get(str(p)) != st.st_size:  # still being written
                s.setdefault("size", {})[str(p)] = st.st_size
                continue
            s["done"].add(str(p))
            m = studio_prod._pub(studio.add_media(p, uid))
            row = {"media": m, "name": p.name, "at": round(now), **_prepare(uid, w, m, s)}
            s["got"].append({"name": p.name, "at": row["at"]})
            s.setdefault("new", []).append(row)
        except studio_kit.Problem as e:
            s["got"].append({"name": p.name, "at": round(now), "bad": str(e)[:120]})
        except OSError:
            continue


def watch_run() -> None:
    """One quiet thread looks into the chosen folders every three seconds; it ends when nobody watches any."""
    global _watching
    with studio_kit._lock:
        if _watching:
            return
        _watching = True

    def go():
        global _watching
        try:
            while True:
                n = 0
                for f in studio_kit.ROOT.glob("*.json"):
                    for w in (studio._read(f) or {}).get("watch") or []:
                        if w.get("on"):
                            n += 1
                            _watch_once(f.stem, w)
                if not n:
                    return
                time.sleep(3)
        finally:
            _watching = False
    threading.Thread(target=go, daemon=True).start()


# ── the mouse while the screen is recorded ───────────────────────────────────
_mouse: dict[str, dict] = {}


def mouse(uid: str, on: bool, admin: bool, local: bool) -> dict:
    """Where the pointer was and when it clicked, 20 times a second, in shares of the main screen: only while a person records, and only for them."""
    if on:
        if not (admin and local and os.name == "nt"):
            return {"ok": False}
        import ctypes
        u, stop = ctypes.windll.user32, {"stop": False, "l": [], "t0": time.time()}
        if uid in _mouse:
            _mouse[uid]["stop"] = True
        _mouse[uid] = stop

        class P(ctypes.Structure):
            _fields_ = [("x", ctypes.c_long), ("y", ctypes.c_long)]

        def go():
            p, w, h = P(), max(1, u.GetSystemMetrics(0)), max(1, u.GetSystemMetrics(1))
            while not stop["stop"] and len(stop["l"]) < 20 * 7200:
                u.GetCursorPos(ctypes.byref(p))
                stop["l"].append([round(time.time() - stop["t0"], 3), round(p.x / w, 4), round(p.y / h, 4), 1 if u.GetAsyncKeyState(1) & 0x8000 else 0])
                time.sleep(0.05)
        threading.Thread(target=go, daemon=True).start()
        return {"ok": True}
    m = _mouse.pop(uid, None)
    if not m:
        return {"l": []}
    m["stop"] = True
    return {"l": m["l"]}


# ── programs a person has that do what Fulato Studio cannot ─────────────────────────
CLOUD = "rclone copy {file} {to}"  # used when no other line is written; its own setup keeps the passwords
ADAPT = {"lips": {"name": "Lip-sync engine", "what": "Moves the lips to a new voice", "in": "{video} {audio} {out}"},
         "gaze": {"name": "Eye contact engine", "what": "An outside program instead of the built-in one", "in": "{video} {strength} {out}"},
         "voice": {"name": "Voice keeping engine", "what": "Speaks a translation with the speaker's own voice", "in": "{audio} {text} {lang} {out}"},
         "cloud": {"name": "Upload program", "what": "Sends finished exports to Google Drive, S3, FTP and more, for example rclone", "in": "{file} {to}"},
         "ofx": {"name": "OpenFX host", "what": "Runs an OpenFX plugin on a clip, for example with a script for a free compositor", "in": "{video} {plugin} {out}"},
         "ndi": {"name": "NDI bridge", "what": "Turns an NDI source into a stream FFmpeg can read", "in": "{source} {url}"}}
