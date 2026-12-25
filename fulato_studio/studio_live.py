"""Live things of the Video Studio: a stream recorded as it arrives (RTMP, SRT, an address, or NDI through a bridge), the picture of the
editor on a phone in the same house, and a recording room for guests.

The phone view and the room have a small web server of their own. It runs only while the owner shares, knows nothing of accounts or
projects, and answers only addresses that hold its random code. Closing the share closes it."""
from __future__ import annotations

import base64
import json
import re
import secrets
import ssl
import subprocess
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from socketserver import TCPServer
from urllib.parse import parse_qs, urlsplit

from . import studio, studio_media, studio_prod

NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
Problem, _num = studio.Problem, studio._num
WHAT = ("livestart", "livestop", "livestate", "share", "shareframe", "sharestop", "sharefilm", "room", "roomstate", "roomsend", "roomrec", "roomclose", "roomadd")
FOLDER = studio.DERIVED / "live"


# ── a stream recorded as it arrives ──────────────────────────────────────────
_live: dict[str, dict] = {}


def _addresses() -> list[str]:
    from . import server
    return [*server.lan_ips(), *server.remote_ips()] or ["127.0.0.1"]


def live_start(uid: str, kind: str, v: dict) -> dict:
    if (_live.get(uid) or {}).get("on"):
        raise Problem("A stream is being recorded already.")
    port, key = int(_num(v.get("port"), 1024, 65000, 1935 if kind == "rtmp" else 9710)), re.sub(r"\W", "", str(v.get("key") or "")) or secrets.token_hex(4)
    lat, bridge, show = int(_num(v.get("lat"), 20, 8000, 200)), None, []
    if kind == "rtmp":
        src = ["-listen", "1", "-i", f"rtmp://0.0.0.0:{port}/live/{key}"]
        show = [f"rtmp://{a}:{port}/live/{key}" for a in _addresses()]
    elif kind == "srt":
        pw = secrets.token_urlsafe(12)[:14]
        src = ["-i", f"srt://0.0.0.0:{port}?mode=listener&latency={lat * 1000}&passphrase={pw}&pbkeylen=16"]
        show = [f"srt://{a}:{port}?mode=caller&latency={lat * 1000}&passphrase={pw}&pbkeylen=16" for a in _addresses()]
    elif kind == "url":
        u = str(v.get("url") or "").strip()
        if not re.fullmatch(r"(rtmps?|srt|rtsp|https?|udp|rtp)://[^\s\"'<>]+", u):
            raise Problem("Type a stream address that starts with rtmp, srt, rtsp, udp or https.")
        src = [*(["-rtsp_transport", "tcp"] if u.startswith("rtsp") else []), "-i", u]
    elif kind == "ndi":
        from . import studio_kit
        line = (studio_kit.conf(uid).get("adapt") or {}).get("ndi")
        if not line:
            raise Problem("No NDI bridge is connected yet. Add one in Creator, Connections.")
        u = f"srt://127.0.0.1:{port}?mode=listener&latency=60000"
        src = ["-i", u]
        bridge = studio_kit._cmd(line, {"source": str(v.get("url") or "")[:200], "url": f"srt://127.0.0.1:{port}?mode=caller&latency=60000"})
        if not bridge:
            raise Problem("The NDI bridge is not there any more.")
    else:
        raise Problem("Choose what arrives.")
    FOLDER.mkdir(parents=True, exist_ok=True)
    base = FOLDER / f"Live {time.strftime('%Y-%m-%d %H-%M-%S')} {secrets.token_hex(2)}"
    rec, pic = Path(f"{base}.mkv"), Path(f"{base}.jpg")
    p = subprocess.Popen(["ffmpeg", "-hide_banner", "-v", "error", "-stats", "-y", "-analyzeduration", "1500000", *src, "-map", "0:v?", "-map", "0:a?", "-c", "copy", str(rec), "-map", "0:v:0?", "-vf", "fps=4,scale=640:-2", "-q:v", "6", "-update", "1", str(pic)],
                         stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, creationflags=NO_WINDOW)
    b = None
    if bridge:
        time.sleep(0.5)
        b = subprocess.Popen(bridge, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=NO_WINDOW)
    from . import sandbox
    for q in (p, b):  # nothing records on when Fulato Studio is closed or ended by force; the .mkv written so far can be played
        if q:
            sandbox.end_with_us(q)
    s = _live[uid] = {"on": True, "kind": kind, "p": p, "b": b, "rec": rec, "pic": pic, "t0": time.time(), "say": "", "show": show, "secs": 0.0}

    def read():
        buf = b""
        while c := p.stderr.read(64):
            buf = (buf + c)[-2000:]
            if t := re.findall(rb"time=(\d+):(\d+):([\d.]+)", buf):
                s["secs"] = int(t[-1][0]) * 3600 + int(t[-1][1]) * 60 + float(t[-1][2])
            elif buf.strip() and b"frame=" not in buf:
                s["say"] = buf.decode("utf-8", "ignore").strip().splitlines()[-1][-200:]
        p.wait()
        s["on"] = False
        if b:
            b.terminate()
    threading.Thread(target=read, daemon=True).start()
    return live_state(uid)


def live_state(uid: str) -> dict:
    s = _live.get(uid)
    if not s:
        return {"on": False}
    img = ""
    try:
        img = base64.b64encode(s["pic"].read_bytes()).decode() if s["on"] and s["pic"].is_file() else ""
    except OSError:
        pass
    size = s["rec"].stat().st_size if s["rec"].is_file() else 0
    return {"on": s["on"], "kind": s["kind"], "here": size > 0 and s["secs"] > 0, "secs": round(s["secs"], 1), "size": size, "pic": img, "say": "" if s["secs"] else s["say"], "show": s["show"], "wait": round(time.time() - s["t0"]), "ready": not s["on"] and size > 0}


def _gone(f: Path) -> None:
    """Takes a file away; Windows may hold it a moment longer than the program that wrote it."""
    for _ in range(10):
        try:
            return f.unlink(missing_ok=True)
        except OSError:
            time.sleep(0.2)


def live_stop(uid: str) -> dict:
    """Ends the recording and adds it to the project's files."""
    s = _live.get(uid)
    if not s:
        return {"media": None}
    if s["on"]:
        try:
            s["p"].stdin.write(b"q")
            s["p"].stdin.flush()
            s["p"].wait(8)
        except (OSError, subprocess.TimeoutExpired):
            s["p"].kill()
            s["p"].wait(5)
    _live.pop(uid, None)
    _gone(s["pic"])
    rec: Path = s["rec"]
    if not rec.is_file() or rec.stat().st_size < 2000:
        _gone(rec)
        return {"media": None}
    out = rec.with_suffix(".mp4")
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(rec), "-map", "0:v?", "-map", "0:a?", "-c:v", "copy", "-c:a", "aac", "-b:a", "256k", "-af", "aresample=async=1000", "-movflags", "+faststart", str(out)], capture_output=True, creationflags=NO_WINDOW)
    if r.returncode or not studio.probe(out)["duration"]:
        _gone(out)
        out = rec
    m = studio_prod._pub(studio.add_media(out, uid))
    if out != rec:
        _gone(rec)
    return {"media": m}


# ── the small server of its own ──────────────────────────────────────────────
class _Share:
    def __init__(self):
        self.http = self.https = None
        self.views: dict[str, dict] = {}  # code -> the phone view of one account
        self.rooms: dict[str, dict] = {}
        self.lock = threading.Condition()


S = _Share()
_CODE = re.compile(r"[A-Za-z0-9_-]{16,40}")
_ME = re.compile(r"[a-z0-9]{4,12}")
MOST = 6 << 30  # one guest's recording


class _Page(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    timeout = 40

    def log_message(self, *a):
        pass

    def _out(self, code: int, body: bytes = b"", kind: str = "text/plain; charset=utf-8", more: dict | None = None):
        self.send_response(code)
        for k, v in {"Content-Type": kind, "Content-Length": str(len(body)), "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY", **(more or {})}.items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _json(self, d, code=200):
        self._out(code, json.dumps(d).encode(), "application/json")

    def _where(self):
        u = urlsplit(self.path)
        p = u.path.strip("/").split("/")
        return p, {k: v[0] for k, v in parse_qs(u.query).items()}

    def do_GET(self):
        p, q = self._where()
        try:
            if len(p) >= 2 and _CODE.fullmatch(p[1]):
                if p[0] == "v" and (v := S.views.get(p[1])):
                    return self._view(v, p[2] if len(p) > 2 else "", q)
                if p[0] == "g" and (r := S.rooms.get(p[1])):
                    if len(p) == 2:
                        return self._out(200, GUEST.replace("__STUN__", json.dumps(r["stun"])).encode(), "text/html; charset=utf-8", {"Permissions-Policy": "camera=(self), microphone=(self)"})
                    if p[2] == "sig" and _ME.fullmatch(q.get("me", "")):
                        return self._json(room_wait(r, q["me"], q.get("name", ""), int(_num(q.get("after"), 0, 1e9, 0)), q.get("now")))
            self._out(404, b"Not here.")
        except (ConnectionError, TimeoutError, ssl.SSLError):
            pass

    do_HEAD = do_GET

    def do_POST(self):
        p, q = self._where()
        n = int(self.headers.get("Content-Length") or 0)
        try:
            r = S.rooms.get(p[1]) if len(p) == 3 and p[0] == "g" and _CODE.fullmatch(p[1]) else None
            if not r or n > 24 << 20 or not _ME.fullmatch(q.get("me", "")) or q["me"] not in r["who"]:
                self.close_connection = True
                return self._out(404, b"Not here.")
            data = self.rfile.read(n)
            if p[2] == "sig":
                if n > 200_000:
                    return self._out(413)
                room_say(r, q["me"], str(q.get("to") or "")[:12], json.loads(data))
                return self._json({"ok": True})
            if p[2] == "up":
                return self._json(room_up(r, q, data))
            self._out(404, b"Not here.")
        except (ValueError, KeyError):
            self._out(400, b"No.")
        except (ConnectionError, TimeoutError, ssl.SSLError):
            pass

    def _view(self, v: dict, what: str, q: dict):
        v["seen"] = time.time()
        if not what:
            return self._out(200, VIEW.encode(), "text/html; charset=utf-8")
        if what == "f":
            n, end = int(_num(q.get("n"), 0, 1e12, 0)), time.time() + 15
            with S.lock:
                while v["n"] <= n and time.time() < end and v["on"]:
                    S.lock.wait(1)
            if v["n"] <= n:
                return self._out(204)
            return self._out(200, v["jpg"], "image/jpeg", {"X-N": str(v["n"]), "X-Film": "1" if v.get("film") else "0"})
        f: Path | None = v.get("film")
        if what == "film" and f and f.is_file():
            size = f.stat().st_size
            m = re.fullmatch(r"bytes=(\d*)-(\d*)", self.headers.get("Range") or "")
            a = int(m[1]) if m and m[1] else max(0, size - int(m[2])) if m and m[2] else 0
            b = min(size - 1, int(m[2]) if m and m[1] and m[2] else size - 1)
            if a > b:
                return self._out(416)
            self.send_response(206 if m else 200)
            for k, x in {"Content-Type": {".webm": "video/webm", ".mov": "video/quicktime"}.get(f.suffix.lower(), "video/mp4"), "Content-Length": str(b - a + 1), "Accept-Ranges": "bytes", "Cache-Control": "no-store", **({"Content-Range": f"bytes {a}-{b}/{size}"} if m else {})}.items():
                self.send_header(k, x)
            self.end_headers()
            if self.command == "HEAD":
                return None
            with f.open("rb") as s:
                s.seek(a)
                left = b - a + 1
                while left > 0 and (c := s.read(min(left, 1 << 18))):
                    self.wfile.write(c)
                    left -= len(c)
            return None
        return self._out(404, b"Not here.")


class _Server(ThreadingHTTPServer):
    daemon_threads = True
    server_bind = TCPServer.server_bind  # without looking up a name, see engine/render.py


def _open(safe: bool) -> int:
    """The port of the small server; started when the first share begins."""
    have = S.https if safe else S.http
    if have:
        return have.server_address[1]
    for port in (*(range(8795, 8805) if safe else range(8785, 8795)), 0):
        try:
            h = _Server(("0.0.0.0", port), _Page)
            break
        except OSError:
            continue
    if safe:
        from . import server
        c = server.server_cert()
        x = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        x.minimum_version = ssl.TLSVersion.TLSv1_2
        x.load_cert_chain(str(c.cert_path), str(c.key_path))
        h.socket = x.wrap_socket(h.socket, server_side=True, do_handshake_on_connect=False)
        S.https = h
    else:
        S.http = h
    threading.Thread(target=h.serve_forever, daemon=True).start()
    return h.server_address[1]


def _shut() -> None:
    """Closes a server nobody uses any more."""
    if not S.views and S.http:
        h, S.http = S.http, None
        threading.Thread(target=lambda: (h.shutdown(), h.server_close()), daemon=True).start()
    if not S.rooms and S.https:
        g, S.https = S.https, None
        threading.Thread(target=lambda: (g.shutdown(), g.server_close()), daemon=True).start()


# ── the editor's picture on a phone ──────────────────────────────────────────
def share(uid: str) -> dict:
    code = next((k for k, v in S.views.items() if v["uid"] == uid), None) or secrets.token_urlsafe(18)
    port = _open(False)
    v = S.views.setdefault(code, {"uid": uid, "n": 0, "jpg": b"", "on": True, "seen": 0, "film": None})
    return {"links": [f"http://{a}:{port}/v/{code}" for a in _addresses()], "seen": time.time() - v["seen"] < 20, "film": v["film"].name if v["film"] else ""}


def _view(uid: str) -> dict:
    v = next((v for v in S.views.values() if v["uid"] == uid), None)
    if not v:
        raise Problem("The phone view is closed.")
    return v


def share_frame(uid: str, data: str) -> dict:
    v = _view(uid)
    b = base64.b64decode(data.split(",")[-1])
    if not b.startswith(b"\xff\xd8") or len(b) > 3 << 20:
        raise Problem("Not a picture.")
    with S.lock:
        v["jpg"], v["n"] = b, v["n"] + 1
        S.lock.notify_all()
    return {"seen": time.time() - v["seen"] < 20}


def share_film(uid: str, admin: bool, pid: str, jid: str) -> dict:
    from . import studio_kit
    v, f = _view(uid), studio_kit._source({"project": pid, "job": jid}, uid, admin) if jid else None
    if f and f.suffix.lower() not in (".mp4", ".mov", ".webm"):
        raise Problem("A phone can play MP4, MOV and WebM exports.")
    with S.lock:
        v["film"] = f
        v["n"] += 1
        S.lock.notify_all()
    return {"film": f.name if f else ""}


def share_stop(uid: str) -> dict:
    for k in [k for k, v in S.views.items() if v["uid"] == uid]:
        S.views.pop(k)["on"] = False
    with S.lock:
        S.lock.notify_all()
    _shut()
    return {"ok": True}


# ── the recording room ───────────────────────────────────────────────────────
def room(uid: str, stun: str, base: str) -> dict:
    """Opens a room, or gives the open one. Everyone's camera and microphone is recorded on their own device in full quality and sent here."""
    if stun and not re.fullmatch(r"stuns?:[\w.:-]+", stun):
        raise Problem("A STUN address looks like stun:example.com:3478.")
    if base and not re.fullmatch(r"https://[\w.-]+(:\d+)?/?", base):
        raise Problem("A public address starts with https:// and has no path.")
    code = next((k for k, r in S.rooms.items() if r["uid"] == uid), None) or secrets.token_urlsafe(18)
    port = _open(True)
    r = S.rooms.setdefault(code, {"uid": uid, "who": {}, "say": [], "n": 0, "files": {}, "rec": None, "stun": "", "takes": 0})
    r["stun"] = stun or r["stun"]
    r["who"].setdefault("host", {"name": "Host", "at": time.time()})
    return {"links": [*([base.rstrip("/") + f"/g/{code}"] if base else []), *(f"https://{a}:{port}/g/{code}" for a in _addresses())], "stun": r["stun"], "me": "host"}


def _room(uid: str) -> dict:
    r = next((r for r in S.rooms.values() if r["uid"] == uid), None)
    if not r:
        raise Problem("The room is closed.")
    return r


def room_say(r: dict, me: str, to: str, data) -> None:
    with S.lock:
        r["n"] += 1
        r["say"].append({"n": r["n"], "from": me, "to": to, "d": data})
        del r["say"][:-600]
        S.lock.notify_all()


def _people(r: dict) -> list:
    now = time.time()
    return [{"id": k, "name": w["name"], "here": k == "host" or now - w["at"] < 25, "up": round(sum(f["size"] for f in r["files"].values() if f["me"] == k) / 1e6, 1)} for k, w in r["who"].items()]


def room_wait(r: dict, me: str, name: str, after: int, now=None) -> dict:
    """What was said to one person since `after`; waits a little when there is nothing."""
    new = me not in r["who"]
    if new and (len(r["who"]) >= 8 or me == "host"):
        return {"full": True}
    w = r["who"].setdefault(me, {"name": "", "at": 0})
    w["at"] = time.time()
    if name:
        w["name"] = re.sub(r"[\x00-\x1f<>]+", " ", name).strip()[:40]
    if new:
        after = r["n"]
        room_say(r, me, "", {"t": "hello"})
    end = time.time() + (0 if now else 12)
    while True:
        with S.lock:
            l = [x for x in r["say"] if x["n"] > after and x["from"] != me and x["to"] in ("", me)]
            if l or time.time() >= end:
                break
            S.lock.wait(1)
    w["at"] = time.time()
    return {"l": l, "n": max([after, *(x["n"] for x in l)]), "who": _people(r), "rec": r["rec"], "time": time.time()}


def room_up(r: dict, q: dict, data: bytes) -> dict:
    """One piece of a guest's own recording. Pieces come in order; one that is sent twice is written once."""
    me, take, k = q["me"], int(_num(q.get("take"), 1, 999, 1)), int(_num(q.get("k"), 0, 1e6, 0))
    f = r["files"].get((me, take))
    if not f:
        FOLDER.mkdir(parents=True, exist_ok=True)
        ext = ".mp4" if q.get("ext") == "mp4" else ".webm"
        f = r["files"][(me, take)] = {"me": me, "take": take, "path": FOLDER / f"{secrets.token_hex(4)}-Camera guest {take}{ext}", "k": -1, "size": 0, "at": _num(q.get("at"), 0, 1e11, 0), "done": False, "lock": threading.Lock()}
    with f["lock"]:
        if k == f["k"] + 1 and data:
            if f["size"] + len(data) > MOST:
                return {"full": True, "k": f["k"]}
            with f["path"].open("ab") as o:
                o.write(data)
            f["k"], f["size"] = k, f["size"] + len(data)
        if q.get("end") and f["k"] + 1 >= int(_num(q.get("all"), 0, 1e6, 0)):
            f["done"] = True
    return {"k": f["k"], "done": f["done"]}


def room_state(uid: str, after: int) -> dict:
    r = _room(uid)
    o = room_wait(r, "host", "", after, now=True)
    return {**o, "files": [{"me": f["me"], "take": f["take"], "name": r["who"].get(f["me"], {}).get("name") or "Guest", "size": f["size"], "done": f["done"], "added": bool(f.get("media"))} for f in r["files"].values()]}


def room_rec(uid: str, on: bool) -> dict:
    r = _room(uid)
    if on and not r["rec"]:
        r["takes"] += 1
        r["rec"] = {"take": r["takes"], "at": round(time.time() + 1.5, 3)}  # everyone starts at the same moment
        room_say(r, "host", "", {"t": "rec", **r["rec"]})
    elif not on and r["rec"]:
        room_say(r, "host", "", {"t": "stop", "take": r["rec"]["take"]})
        r["rec"] = None
    return {"rec": r["rec"], "time": time.time()}


def room_add(uid: str) -> dict:
    """The finished recordings of the guests as files of the project, with the moment each one began."""
    r = _room(uid)
    l = [f for f in r["files"].values() if f["done"] and not f.get("media")]

    def work(j):
        out = []
        for n, f in enumerate(l):
            j.update(step=f"Preparing {r['who'].get(f['me'], {}).get('name') or 'the guest'}", pct=round(100 * n / max(1, len(l)), 1))
            m = studio_prod._pub(studio.add_media(f["path"], uid))
            name = f"{studio_prod._safe(r['who'].get(f['me'], {}).get('name') or 'Guest', 40)} take {f['take']}{Path(m['name']).suffix}"
            with studio._lock:
                a = studio.media()
                a[m["id"]]["name"] = name
                studio._write(studio.MEDIA, a)
            f["media"] = m["id"]
            out.append({"media": {**m, "name": name}, "at": f["at"], "take": f["take"]})
        return {"l": out}
    if not l:
        raise Problem("No finished recording has arrived yet.")
    return studio_media._start(uid, "guests", work)


def room_close(uid: str) -> dict:
    for k in [k for k, r in S.rooms.items() if r["uid"] == uid]:
        room_say(S.rooms[k], "host", "", {"t": "bye"})
        time.sleep(0.3)
        S.rooms.pop(k)
    _shut()
    return {"ok": True}


def do(what: str, b: dict, uid: str, admin: bool) -> dict:
    if not admin:
        raise Problem("Only the owner of this PC can receive streams on it or share from it.")
    s = lambda k: str(b.get(k) or "").strip()  # noqa: E731
    return {"livestart": lambda: live_start(uid, s("kind"), b), "livestop": lambda: live_stop(uid), "livestate": lambda: live_state(uid), "share": lambda: share(uid), "shareframe": lambda: share_frame(uid, s("data")),
            "sharestop": lambda: share_stop(uid), "sharefilm": lambda: share_film(uid, admin, s("project"), s("job")), "room": lambda: room(uid, s("stun"), s("base")), "roomstate": lambda: room_state(uid, int(_num(b.get("after"), 0, 1e9, 0))),
            "roomsend": lambda: room_say(_room(uid), "host", s("to")[:12], b.get("d")) or {"ok": True}, "roomrec": lambda: room_rec(uid, bool(b.get("on"))), "roomclose": lambda: room_close(uid), "roomadd": lambda: room_add(uid)}[what]()


_CSS = """:root{color-scheme:dark}*{box-sizing:border-box;margin:0}body{background:#101114;color:#e9eaed;font:15px/1.5 Inter,"Segoe UI",Roboto,sans-serif;min-height:100dvh}
button,input,select{font:inherit;color:inherit;background:#1d1f24;border:1px solid #33363e;border-radius:8px;padding:11px 14px;min-height:44px}button{cursor:pointer}button.m{background:#f2a541;color:#17120a;border-color:#f2a541;font-weight:600}:focus-visible{outline:2px solid #f2a541;outline-offset:2px}"""
VIEW = f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Phone view</title><style>{_CSS}
body{{display:grid;grid-template-rows:1fr auto;background:#000}}#s{{display:grid;place-items:center;min-height:0;height:calc(100dvh - 62px)}}img,video{{max-width:100%;max-height:100%;object-fit:contain}}[hidden]{{display:none!important}}#b{{display:flex;gap:8px;align-items:center;justify-content:space-between;padding:8px 12px;background:#101114}}p{{color:#a5a8b0;font-size:13px}}</style></head>
<body><main id="s"><img id="i" alt="The editor's picture" hidden><video id="v" controls playsinline hidden></video><p id="w">Waiting for the editor. Move the playhead or press Play.</p></main><div id="b"><p id="t">Live from the editor, picture only</p><button id="f" hidden>Play the export</button></div>
<script>const $=(x)=>document.getElementById(x),B=location.pathname.replace(/\\/$/,'');let n=0,film=false,u='';
$('f').onclick=()=>{{film=!film;$('v').hidden=!film;$('i').hidden=film;$('w').hidden=true;$('f').textContent=film?'Back to live':'Play the export';$('t').textContent=film?'The finished export, with sound':'Live from the editor, picture only';if(film){{$('v').src=B+'/film';$('v').play().catch(()=>{{}})}}else $('v').pause()}};
(async()=>{{for(;;){{try{{const r=await fetch(B+'/f?n='+n);if(r.status===404){{$('t').textContent='The editor closed this view.';break}}if(r.status===200){{n=+r.headers.get('X-N');$('f').hidden=r.headers.get('X-Film')!=='1'&&!film;const b=await r.blob();if(b.size>10){{const o=URL.createObjectURL(b);$('i').src=o;if(u)URL.revokeObjectURL(u);u=o;if(!film){{$('i').hidden=false;$('w').hidden=true}}}}}}}}catch(e){{await new Promise(r=>setTimeout(r,1500))}}}}}})()</script></body></html>"""
GUEST = """<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>Recording room</title><style>""" + _CSS + """
main{max-width:1100px;margin:auto;padding:16px;display:grid;gap:14px}h1{font-size:20px}label{display:grid;gap:5px;font-size:13px;color:#a5a8b0}#g{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:10px}figure{position:relative;background:#1a1c20;border-radius:10px;overflow:hidden;aspect-ratio:16/9}video{width:100%;height:100%;object-fit:cover}figcaption{position:absolute;left:8px;bottom:8px;background:rgba(0,0,0,.65);border-radius:6px;padding:2px 9px;font-size:13px}#st{font-size:14px;color:#c9ccd3;min-height:1.5em}#r{color:#ff7a70;font-weight:600}form{display:grid;gap:12px;max-width:420px}[hidden]{display:none!important}progress{width:100%;accent-color:#f2a541}</style></head><body><main>
<h1>Recording room</h1><form id="j"><p>Your camera and microphone are recorded on this device in full quality, only while the host records, and then sent to the host.</p><label>Your name<input id="n" maxlength="40" required autocomplete="name"></label><label>Camera<select id="c"><option value="">Default</option></select></label><label>Microphone<select id="m"><option value="">Default</option></select></label><button class="m">Allow camera and join</button></form>
<div id="g"></div><p id="st" role="status"></p><p id="r" hidden>Recording</p><progress id="p" max="1" value="0" hidden></progress></main><script>
const $=x=>document.getElementById(x),B=location.pathname.replace(/\\/$/,''),me=Math.random().toString(36).slice(2,10),ice=__STUN__,peers={};let my,after=0,skew=0,rec,take=0,q=[],sent=0,made=0,done=true,at=0;
const say=(to,d)=>fetch(B+'/sig?me='+me+'&to='+to,{method:'POST',body:JSON.stringify(d)}).catch(()=>{});
function tile(id,name,s){let f=$('f_'+id);if(!f){f=document.createElement('figure');f.id='f_'+id;f.innerHTML='<video autoplay playsinline></video><figcaption></figcaption>';$('g').append(f)}f.lastChild.textContent=name;const v=f.firstChild;if(id===me)v.muted=true;if(s&&v.srcObject!==s)v.srcObject=s}
function peer(id,first){let p=peers[id];if(p&&!first)return p;if(p)p.close();p=peers[id]=new RTCPeerConnection({iceServers:ice?[{urls:ice}]:[]});p.names='Guest';my.getTracks().forEach(t=>p.addTrack(t,my));p.ontrack=e=>tile(id,p.names,e.streams[0]);p.onicecandidate=e=>e.candidate&&say(id,{t:'ice',c:e.candidate});p.wait=[];return p}
async function hear(x){const d=x.d,id=x.from;if(d.t==='hello'){const p=peer(id,true);await p.setLocalDescription(await p.createOffer());say(id,{t:'sdp',s:p.localDescription})}
else if(d.t==='sdp'){const p=peer(id,d.s.type==='offer');await p.setRemoteDescription(d.s);for(const c of p.wait.splice(0))await p.addIceCandidate(c);if(d.s.type==='offer'){await p.setLocalDescription(await p.createAnswer());say(id,{t:'sdp',s:p.localDescription})}}
else if(d.t==='ice'){const p=peer(id);if(p.remoteDescription)await p.addIceCandidate(d.c).catch(()=>{});else p.wait.push(d.c)}else if(d.t==='rec')start(d);else if(d.t==='stop')stop();else if(d.t==='bye'){$('st').textContent='The host closed the room. Thank you.';stop()}}
function start(d){if(rec||!my)return;take=d.take;q=[];sent=0;made=0;done=false;const w=Math.max(0,(d.at-skew)*1000-Date.now()),k=['video/mp4;codecs=avc1.640028,mp4a.40.2','video/webm;codecs=vp9,opus','video/webm'].find(x=>MediaRecorder.isTypeSupported(x))||'';
rec=new MediaRecorder(my,{...(k?{mimeType:k}:{}),videoBitsPerSecond:8e6,audioBitsPerSecond:256000});rec.x=/mp4/.test(rec.mimeType)?'mp4':'webm';rec.ondataavailable=e=>{if(e.data.size){q.push(e.data);made++}};rec.onstop=()=>{done=true;rec=null;$('r').hidden=true};setTimeout(()=>{at=Date.now()/1000+skew;rec.start(2000);$('r').hidden=false;send(rec.x,take)},w)}
function stop(){if(rec&&rec.state!=='inactive')rec.stop()}
async function send(ext,tk){$('p').hidden=false;for(;;){if(q.length>sent||done){const end=done&&sent>=q.length;try{const r=await fetch(`${B}/up?me=${me}&take=${tk}&k=${end?q.length:sent}&ext=${ext}&at=${at}${end?'&end=1&all='+q.length:''}`,{method:'POST',body:end?'':q[sent]});const a=await r.json();if(end&&a.done){$('st').textContent='Your recording has arrived. You can close this page when the host is done.';$('p').hidden=true;return}if(!end&&a.k>=sent)sent++}catch(e){$('st').textContent='Connection lost. Keep this page open, it goes on by itself.';await new Promise(r=>setTimeout(r,2000))}$('p').value=made?sent/made:0;if(done&&sent<q.length)$('st').textContent='Sending your recording. Keep this page open.'}else await new Promise(r=>setTimeout(r,300))}}
async function list(){const d=await navigator.mediaDevices.enumerateDevices();for(const [s,k] of [[$('c'),'videoinput'],[$('m'),'audioinput']]){const v=s.value;s.innerHTML='<option value="">Default</option>';d.filter(x=>x.kind===k&&x.deviceId).forEach(x=>{const o=document.createElement('option');o.value=x.deviceId;o.textContent=x.label||k;s.append(o)});s.value=v}}
list().catch(()=>{});
$('j').onsubmit=async e=>{e.preventDefault();const id=v=>v?{deviceId:{exact:v}}:{};try{my=await navigator.mediaDevices.getUserMedia({video:{...id($('c').value),width:{ideal:1920},height:{ideal:1080}},audio:{...id($('m').value),echoCancellation:true,noiseSuppression:false,autoGainControl:false}})}catch(x){$('st').textContent='The camera or microphone could not be opened: '+x.message;return}
const name=$('n').value.trim()||'Guest';$('j').hidden=true;tile(me,name+' (you)',my);$('st').textContent='You are in. The host starts the recording.';addEventListener('beforeunload',x=>{if(!done||sent<q.length)x.preventDefault()});
for(;;){try{const r=await(await fetch(B+'/sig?me='+me+'&after='+after+'&name='+encodeURIComponent(name))).json();if(r.full){$('st').textContent='The room is full.';return}skew=r.time-Date.now()/1000;after=r.n;r.who.forEach(w=>{if(peers[w.id]){peers[w.id].names=w.name;if($('f_'+w.id))tile(w.id,w.name)}if(!w.here&&$('f_'+w.id)&&w.id!==me)$('f_'+w.id).remove()});for(const x of r.l)await hear(x).catch(()=>{});if(r.rec&&!rec&&done&&r.rec.take!==take)start({...r.rec,at:Math.max(r.rec.at,r.time)})}catch(x){await new Promise(r=>setTimeout(r,1500))}}}
</script></body></html>"""
