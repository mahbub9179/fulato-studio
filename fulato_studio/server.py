"""The local server of Fulato Studio: the editor's page, its API, live events and the door for AI apps (/mcp).

Who may come in:
- this computer: nothing to type. Only the studio's own page counts, never another website open in the browser.
- another device: only when the owner turned on "Phones and other devices", and only with a device token bought with the pair code.
- an AI app: only at /mcp, with a key (see mcp.py)."""
from __future__ import annotations

import asyncio
import ipaddress
import json
import logging
import secrets
import ssl
import threading
import time

import psutil
from fastapi import FastAPI, HTTPException, Request, WebSocket
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from . import VERSION, accounts, config, devices, safety, tls, tools, update, users
from . import workspace as wsp
from .config import DATA, ROOT

LOCAL = {"127.0.0.1", "::1", "localhost"}
UI_DIST = ROOT / "app" / "dist"
PHONE_APP = ["http://localhost", "https://localhost", "capacitor://localhost"]  # the Android app's own pages
PROXY_HEADERS = ("x-forwarded-for", "x-forwarded-host", "forwarded", "cf-connecting-ip", "cf-ray", "x-real-ip")
log = logging.getLogger("fulato_studio.server")


class Hub:
    """Live events from the engine's threads to every open editor."""

    def __init__(self, name: str = config.DEFAULTS["name"]):
        self.name = name
        self.clients: set[WebSocket] = set()
        self.loop: asyncio.AbstractEventLoop | None = None

    def emit(self, kind: str, /, to: str | None = None, **data) -> None:
        if self.loop and self.clients:
            asyncio.run_coroutine_threadsafe(self._send({"type": kind, "t": time.time(), **data}), self.loop)

    async def _send(self, ev: dict) -> None:
        msg = json.dumps(ev, ensure_ascii=False)
        for ws in list(self.clients):
            try:
                await ws.send_text(msg)
            except Exception:
                self.clients.discard(ws)


# ── addresses, pair code and certificate (studio_live.py asks for these too) ──
def lan_ips() -> list[str]:
    out = []
    for addrs in psutil.net_if_addrs().values():
        for a in addrs:
            if a.family.name == "AF_INET" and ipaddress.ip_address(a.address).is_private and not a.address.startswith(("127.", "169.254.")):
                out.append(a.address)
    return out


def remote_ips() -> list[str]:
    """This computer's address in the owner's own Tailscale network, when there is one."""
    net = ipaddress.ip_network("100.64.0.0/10")
    return [a.address for name, addrs in psutil.net_if_addrs().items() if "tailscale" in name.lower()
            for a in addrs if a.family.name == "AF_INET" and ipaddress.ip_address(a.address) in net]


def server_cert(force: bool = False):
    remote = remote_ips()
    return tls.ensure_cert(ips=remote + lan_ips(), force=force, required=remote or None)


def pair_code(new: bool = False) -> str:
    f = DATA / "pair_code.txt"
    if new or not f.exists():
        DATA.mkdir(parents=True, exist_ok=True)
        f.write_text(f"{secrets.randbelow(10 ** 6):06d}", encoding="utf-8")
    return f.read_text(encoding="utf-8").strip()


# ── who is calling ────────────────────────────────────────────────────────────
def from_here(host: str | None, headers) -> bool:
    """Made on this computer itself. A tunnel also arrives from 127.0.0.1, so a proxy header or a public name is not local."""
    if (host or "") not in LOCAL or any(h in headers for h in PROXY_HEADERS):
        return False
    return (headers.get("host") or "").rsplit(":", 1)[0].strip("[]").lower() in LOCAL


def own_page(headers) -> bool:
    """Not sent by some other website that happens to be open in the browser."""
    if headers.get("sec-fetch-site", "same-origin") not in ("same-origin", "none"):
        return False
    origin = headers.get("origin")
    return not origin or origin.split("://", 1)[-1].rstrip("/") == (headers.get("host") or "?")


class Tries:
    """Slows down guessing: at most `most` wrong answers from one address in `window` seconds."""

    def __init__(self, most: int = 10, window: float = 900):
        self.most, self.window, self.at = most, window, {}

    def full(self, ip: str) -> bool:
        now = time.time()
        self.at = {k: [t for t in v if now - t < self.window] for k, v in self.at.items() if v and now - v[-1] < self.window}
        return len(self.at.get(ip, [])) >= self.most

    def wrong(self, ip: str) -> None:
        self.at.setdefault(ip, []).append(time.time())


class HearOut:
    """Takes in the rest of a request before it is answered, and drops it. A door that shuts while somebody still sends takes the answer
    with it: the sender sees a broken connection instead of "That is too long." Not without end: a few megabytes and a few seconds."""
    MOST, SECONDS = 5_000_000, 10

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        head = dict(scope["headers"])
        size, all_in = head.get(b"content-length", b"0"), not head.get(b"transfer-encoding")
        all_in = all_in and (not size.isdigit() or int(size) == 0)
        too_much = size.isdigit() and int(size) > self.MOST

        async def take():
            nonlocal all_in
            m = await receive()
            if m["type"] != "http.request" or not m.get("more_body"):
                all_in = True
            return m

        async def answer(m):
            if m["type"] == "http.response.start" and not all_in and not too_much:
                got, end = 0, time.monotonic() + self.SECONDS
                while not all_in and got < self.MOST and time.monotonic() < end:
                    try:
                        got += len((await asyncio.wait_for(take(), 1)).get("body") or b"")
                    except asyncio.TimeoutError:
                        pass
            await send(m)
        await self.app(scope, take, answer)


def create_app(hub: Hub, studio_app, control=None) -> FastAPI:
    app = FastAPI(title="Fulato Studio", docs_url=None, redoc_url=None, openapi_url=None)
    app.add_middleware(CORSMiddleware, allow_origins=PHONE_APP, allow_methods=["GET", "POST", "DELETE"],
                       allow_headers=["Content-Type", "X-Session", "X-Token", "X-Filename"])
    wrong = Tries()
    # Only the person sitting at this computer: other devices, AI apps and access itself
    HERE_ONLY = ("/api/connect", "/api/update")

    def fail(e: Exception, code: int = 400):
        return JSONResponse({"error": wsp.safe_error(e)}, status_code=code)

    def wsfail(e: Exception):
        if isinstance(e, PermissionError):
            return fail(e, 403)
        if isinstance(e, (ValueError, studio.Problem)):  # sentences written for the person
            return fail(e)
        log.error("studio error", exc_info=e)  # the details stay on this computer
        return JSONResponse({"error": "Something went wrong. The details are in the log of Fulato Studio."}, status_code=500)

    def need_admin(request: Request):
        if request.state.user.get("role") != "admin":
            raise PermissionError("Only the person at the computer that runs Fulato Studio can do this.")

    @app.middleware("http")
    async def guard(request: Request, call_next):
        path, host = request.url.path, request.client.host if request.client else "?"
        if path.startswith("/api/") and request.method != "OPTIONS" and path != "/api/ping":
            local = from_here(host, request.headers) and own_page(request.headers)
            if not local:
                if from_here(host, request.headers):  # another website open on this computer: refused, and not counted, or it could lock the real apps out
                    return JSONResponse({"error": "This address is for Fulato Studio's own page."}, status_code=403)
                if wrong.full(host):
                    return JSONResponse({"error": "Too many wrong pair codes. Try again in 15 minutes."}, status_code=429)
                token = str(request.headers.get("x-token") or request.query_params.get("token") or "")
                if path == "/api/devices/pair" and request.method == "POST":
                    ok = secrets.compare_digest(token.encode(), pair_code().encode())
                else:
                    ok = await asyncio.to_thread(devices.check, token, host) is not None
                if not ok:
                    wrong.wrong(host)
                    return JSONResponse({"error": "pair code needed"}, status_code=401)
                if path.startswith(HERE_ONLY):
                    return JSONResponse({"error": "Open this on the computer that runs Fulato Studio."}, status_code=403)
            request.state.local = local
            request.state.user = accounts.OWNER if local else accounts.GUEST
            tools.set_who(request.state.user, remote=not local)
        if path != "/api/ping" and path != "/api/update":
            update.last_use[0] = time.time()
        size = request.headers.get("content-length") or ("0" if "transfer-encoding" not in request.headers else "x")
        if path.startswith("/review/") and (not size.isdigit() or int(size) > 100_000):
            return JSONResponse({"error": "That is too long."}, status_code=413)
        resp = await call_next(request)
        h = resp.headers
        h.setdefault("X-Content-Type-Options", "nosniff")
        h.setdefault("X-Frame-Options", "DENY")
        h.setdefault("Referrer-Policy", "no-referrer")
        h.setdefault("Permissions-Policy", "geolocation=(), payment=(), usb=()")
        h.setdefault("Content-Security-Policy", "frame-ancestors 'none'; object-src 'none'; base-uri 'self'")
        if h.get("content-type", "").startswith("text/html"):
            h.setdefault("Cache-Control", "no-cache")
        return resp
    app.add_middleware(HearOut)  # added last: around everything else

    @app.get("/api/update")
    async def update_state():
        return update.status(studio_app.cfg)

    @app.get("/api/update/users")
    async def update_users(request: Request):
        need_admin(request)
        try:
            return await asyncio.to_thread(users.count)
        except update.Bad as e:
            return JSONResponse({"error": str(e)}, status_code=503)

    @app.post("/api/update")
    async def update_do(body: dict, request: Request):
        need_admin(request)
        what = body.get("do")
        if what == "auto":
            studio_app.cfg["updates"] = bool(body.get("on"))
            config.save(studio_app.cfg)
        elif what == "look":
            return await asyncio.to_thread(update.seek, studio_app.cfg, True)
        elif what in ("install", "back"):
            if why := control.busy(True) or ("A command is working with the studio." if update.commands() else ""):
                return JSONResponse({"error": f"{why} Try again when it is done."}, status_code=409)
            s = update.status(studio_app.cfg)
            if not s["ready" if what == "install" else "back"]:
                return JSONResponse({"error": "There is nothing to install." if what == "install" else "There is no earlier version."}, status_code=409)
            threading.Timer(0.5, control.restart, (update.install if what == "install" else update.go_back,)).start()
        return update.status(studio_app.cfg)

    @app.post("/api/quit")
    async def quit_(body: dict, request: Request):
        """Ends the program. Asks first when something is still being made."""
        need_admin(request)
        if (why := control.busy(True)) and not body.get("anyway"):
            return JSONResponse({"error": why}, status_code=409)
        threading.Timer(0.3, control.quit).start()
        return {"ok": True}

    @app.get("/api/ping")
    def ping():
        return {"ok": True, "name": "Fulato Studio", "version": VERSION}

    @app.get("/api/status")
    def status(request: Request):
        return {"name": hub.name, "version": VERSION, "local": request.state.local, "paused": safety.halted(), "work": work.state()}

    @app.get("/api/auth/me")
    def me(request: Request):
        return {"user": request.state.user}

    @app.post("/api/devices/pair")
    def pair_device(body: dict, request: Request):
        return {"token": devices.pair(str(body.get("name") or ""), request.client.host if request.client else "")}

    # ── the Connect page ─────────────────────────────────────────────────────
    from . import connect, mcp, work

    @app.get("/api/connect")
    async def connect_state():
        return await asyncio.to_thread(connect.state, studio_app)

    @app.post("/api/connect/{what}")
    async def connect_do(what: str, body: dict):
        try:
            if what == "devices" and control:
                studio_app.cfg["lan"] = bool(body.get("on"))
                config.save(studio_app.cfg)
                await asyncio.to_thread(control.share, studio_app.cfg["lan"])
            else:
                extra = await asyncio.to_thread(connect.do, studio_app, what, body)
                if what in ("pause", "block"):
                    hub.emit("ai_access", paused=safety.halted())
                return {**await asyncio.to_thread(connect.state, studio_app), **(extra or {})}
            return await asyncio.to_thread(connect.state, studio_app)
        except Exception as e:
            return wsfail(e)

    @app.post("/api/pause")
    def pause(body: dict):
        """Stop (or let go on) every connected AI app. Works from a paired phone too: stopping must always be easy."""
        safety.halt(bool(body.get("on")))
        if body.get("on"):
            work.free()
            for pid in list(ai_tools.EXPORTS):  # an export an AI app started stops too
                studio.cancel(pid, ai_tools.UID, ai_tools.ADMIN)
        hub.emit("ai_access", paused=safety.halted())
        return {"paused": safety.halted()}

    mcp.attach(app, studio_app, wrong, from_here)

    # ── the finished video, on a page of its own ─────────────────────────────
    from . import ai_tools, free_media, studio, studio_media
    from fastapi.responses import FileResponse

    def finished(pid: str, request: Request):
        u = request.state.user
        pr = studio.get(pid, u["id"], u["role"] == "admin") if pid.isalnum() else None
        f = ai_tools.result(pid)
        if not pr or not f:
            raise ValueError("This project has no finished video yet.")
        return pr, f

    @app.get("/api/watch/{pid}")
    def watch(pid: str, request: Request):
        try:
            pr, f = finished(pid, request)
            return {"name": pr["name"], "file": f.name, "at": int(f.stat().st_mtime), "w": pr["w"], "h": pr["h"], "sound": f.suffix.lower() in studio.AUDIO_EXT, "credits": free_media.credits_of(pr)}
        except Exception as e:
            return wsfail(e)

    @app.get("/api/watch/{pid}/file")
    def watch_file(pid: str, request: Request):
        try:
            return FileResponse(finished(pid, request)[1])
        except Exception as e:
            return wsfail(e)

    # ── the person's notes for the AI, and their OK ──────────────────────────
    from . import review

    async def note_do(request: Request, pid: str, fn):
        def go():
            u = request.state.user
            r = fn(studio.get(pid, u["id"], u["role"] == "admin"))
            if request.method != "GET":
                hub.emit("studio_notes", project=pid)
            return r
        try:
            return await asyncio.to_thread(go)
        except Exception as e:
            return wsfail(e)

    @app.get("/api/review/{pid}")
    async def notes(pid: str, request: Request):
        return await note_do(request, pid, lambda pr: {**review.page(pr), "ask": bool(studio_app.cfg.get("approve"))})

    @app.post("/api/review/{pid}")
    async def note_new(pid: str, body: dict, request: Request):
        return await note_do(request, pid, lambda pr: review.add(pr, body))

    @app.post("/api/review/{pid}/approve")
    async def note_ok(pid: str, body: dict, request: Request):
        return await note_do(request, pid, lambda pr: review.approve(pr, bool(body.get("on"))))

    # ── a draft for somebody else: a file or a link (review_share.py) ────────
    from . import review_share

    @app.post("/api/review/{pid}/send")
    async def review_send(pid: str, body: dict, request: Request):
        """Makes the draft, as a file or behind a link. Answers with a job."""
        def go(pr):
            if studio.duration(pr) <= 0:
                raise studio.Problem("The timeline is empty.")

            def work(j):
                j["step"] = "Making the draft"
                tell = lambda p: j.update(pct=p)  # noqa: E731
                if body.get("as") == "link":
                    review_share.link(pr, float(body.get("days") or 7), tell)
                    return {"links": True}
                f = review_share.file(pr, tell=tell)
                if request.state.local:
                    studio.show_file(f)
                return {"file": str(f)}
            return {"job": studio_media._start(request.state.user["id"], "review", work)}
        return await note_do(request, pid, go)

    @app.get("/api/review/{pid}/links")
    async def review_links(pid: str, request: Request):
        port = studio_app.cfg["server"]["port"]
        hosts = [f"http://localhost:{port}", *([f"https://{ip}:{studio_app.cfg['server']['tls_port']}" for ip in lan_ips()] if studio_app.cfg.get("lan") else [])]
        return await note_do(request, pid, lambda pr: {"links": [{**{k: x[k] for k in ("id", "ends", "at")}, "old": x["cut"] != review._sig(pr), "urls": [f"{h}/review/{x['key']}" for h in hosts]} for x in review_share.links(pid)]})

    @app.post("/api/review/{pid}/links/{lid}/end")
    async def review_end(pid: str, lid: str, request: Request):
        return await note_do(request, pid, lambda pr: review_share.end(pid, lid) or {"ok": True})

    @app.post("/api/review/{pid}/answer")
    async def review_answer(pid: str, body: dict, request: Request):
        return await note_do(request, pid, lambda pr: {**review_share.read_answer(pr, body), **review.page(pr)})

    guests = Tries(most=20)

    async def guest(request: Request, key: str, fn):
        """Somebody with a link. The link is all they have: one draft, its notes, and nothing else of the studio."""
        ip = request.client.host if request.client else "?"
        if guests.full(ip):
            return JSONResponse({"error": "Too many tries. Wait a while."}, status_code=429)
        try:
            x = await asyncio.to_thread(review_share.by_key, key)
        except accounts.Problem as e:
            guests.wrong(ip)
            return HTMLResponse(f"<!doctype html><meta charset=utf-8><title>Review</title><body style='font:16px system-ui;background:#0d0e12;color:#e8eaf0;padding:40px'>{e}", status_code=404) if request.method == "GET" else fail(e, 404)
        try:
            return await asyncio.to_thread(fn, x)
        except Exception as e:
            return wsfail(e)

    @app.get("/review/{key}")
    async def review_page(key: str, request: Request):
        rule = "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; media-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
        return await guest(request, key, lambda x: HTMLResponse(review_share.page(x), headers={"Content-Security-Policy": rule, "Cache-Control": "no-store"}))

    @app.get("/review/{key}/film")
    async def review_film(key: str, request: Request):
        return await guest(request, key, lambda x: FileResponse(review_share.HOME / f"{x['id']}.mp4", media_type="video/mp4"))

    @app.post("/review/{key}/answer")
    async def review_say(key: str, body: dict, request: Request):
        def go(x):
            if len(json.dumps(body)) > 60_000:
                raise accounts.Problem("That is too long.")
            pr = studio.get(x["film"], ai_tools.UID, ai_tools.ADMIN)
            review_share.take(pr, body, x)
            hub.emit("studio_notes", project=x["film"])
            return review_share.seen(x)
        if not own_page(request.headers):
            return JSONResponse({"error": "Open the link itself."}, status_code=403)
        return await guest(request, key, go)

    @app.post("/api/review/{pid}/note/{nid}")
    async def note_change(pid: str, nid: str, body: dict, request: Request):
        return await note_do(request, pid, lambda pr: review.change(pr, nid, body))

    @app.post("/api/eye/{pid}")
    def eye(pid: str, body: dict):
        try:
            review.eye(pid, body)
            return {"ok": True}
        except Exception as e:
            return wsfail(e)

    # ── the Scenes page ──────────────────────────────────────────────────────
    from . import lint, scene_batch, scene_code, scene_layers, scene_link, scenes

    async def scene_do(fn, *args):
        try:
            return await asyncio.to_thread(fn, *args)
        except Exception as e:
            return wsfail(e)

    @app.get("/api/scenes")
    async def scene_list():
        return await scene_do(lambda: {"scenes": [{k: m.get(k) for k in ("id", "name", "w", "h", "seconds", "see_through", "media", "updated", "by")} for m in scenes.every()][:200]})

    @app.get("/api/scenes/library")
    async def scene_library():
        return await scene_do(scenes.library)

    @app.get("/api/scenes/see/{name}")
    def scene_see(name: str):
        """The small moving preview of a ready block."""
        if name not in scenes.ready.everything():
            raise HTTPException(404)
        return FileResponse(scenes.ready.HERE / "see" / f"{name}.webm", media_type="video/webm", headers={"Cache-Control": "private, max-age=86400"})

    @app.post("/api/scenes/{sid}/place")
    async def scene_place(sid: str, body: dict):
        """The person puts a motion graphic on the timeline: on a track of its own, at the playhead."""
        def go():
            m, pr = scenes.get(sid), studio.get(str(body.get("project") or ""), ai_tools.UID, ai_tools.ADMIN)
            same = abs(m["w"] / m["h"] - pr["w"] / pr["h"]) < 0.06  # another shape is shown whole, not cut off at the sides
            fit = {} if same else {"width": min(1.0, m["w"] / m["h"] * pr["h"] / pr["w"]), "x": 0.5, "y": 0.72 if body.get("low") else 0.5}
            return {"ids": ai_tools._place_scene(studio_app, {"app": "You", "where": "This computer"}, {"scene": sid, "project": pr["id"], "start": max(0.0, float(body.get("start") or 0)), "as": "overlay", **fit})["ids"]}
        return await scene_do(go)

    @app.get("/api/scenes/for")
    async def scene_for(media: str = ""):
        return await scene_do(lambda: {"media": scene_link.of([x for x in media.split(",") if x][:400])})

    @app.get("/api/scenes/{sid}/fields")
    async def scene_fields(sid: str):
        return await scene_do(scene_link.fields, sid)

    @app.post("/api/scenes/{sid}/fields")
    async def scene_put(sid: str, body: dict):
        return await scene_do(lambda: scene_link.change(sid, body.get("put") or {}, body.get("was") or {}))

    @app.get("/api/scenes/{sid}/films")
    async def scene_films(sid: str):
        """The films that a table is making from this scene, and what became of each row."""
        return await scene_do(lambda: {"job": scene_batch.state(sid)})

    @app.post("/api/scenes/{sid}/films")
    async def scene_films_start(sid: str, body: dict, request: Request):
        u = request.state.user
        return await scene_do(lambda: {"job": scene_batch.start(sid, body.get("rows"), u["id"], u.get("role") == "admin", body.get("whole"), body.get("quality") or "looks", studio_app.hub.emit)})

    @app.post("/api/scenes/{sid}/films/look")
    async def scene_films_look(sid: str, body: dict):
        return await scene_do(lambda: scene_batch.look(sid, body.get("put") or {}, float(body.get("at", -1))))

    @app.delete("/api/scenes/{sid}/films")
    async def scene_films_stop(sid: str):
        return await scene_do(lambda: {"job": scene_batch.stop(sid)})

    @app.post("/api/scenes/{sid}/watch")
    async def scene_watch(sid: str, body: dict | None = None):
        return await scene_do(lambda: scene_link.watch(sid, studio_app.hub.emit, bool((body or {}).get("show"))))

    @app.get("/api/scenes/{sid}/code")
    async def scene_search(sid: str, search: str = "", regex: int = 0, case: int = 0, word: int = 0):
        """Every text file of the scene, or the places where something stands in them."""
        def go():
            t = scene_code.texts(scenes._folder(sid))
            return {"found": scene_code.search(t, search, bool(regex), bool(case), bool(word))} if search else {"files": t}
        return await scene_do(go)

    @app.post("/api/scenes/{sid}/code")
    async def scene_replace(sid: str, body: dict):
        """Replaces a text in all files of the scene, or in those named in `only`."""
        return await scene_do(lambda: scene_code.replace(sid, str(body.get("search") or ""), str(body.get("new") or ""), "You", bool(body.get("regex")), bool(body.get("case")), bool(body.get("word")), body.get("only")))

    @app.get("/api/scenes/{sid}/versions")
    async def scene_versions(sid: str, compare: str = ""):
        return await scene_do(lambda: scene_code.compare(sid, compare) if compare else {"versions": scene_code.versions(sid)})

    @app.post("/api/scenes/{sid}/versions")
    async def scene_back(sid: str, body: dict):
        """The code of an earlier version, whole or one file of it."""
        return await scene_do(lambda: scene_code.back(sid, str(body.get("id") or ""), "You", str(body.get("file") or "")))

    @app.post("/api/scenes/{sid}/reveal")
    async def scene_reveal(sid: str, request: Request):
        """Shows the folder of the scene, to work on its files in another editor."""
        need_admin(request)
        return await scene_do(lambda: studio.show_file(scenes._folder(sid) / "index.html") or {"ok": True})

    @app.get("/api/scenes/{sid}/lint")
    async def scene_lint(sid: str, quick: int = 0):
        """Mistakes in a scene, with file and line. quick: from the code alone."""
        return await scene_do(lambda: {"found": lint.scene(sid, bool(quick))})

    @app.get("/api/scenes/{sid}/layers")
    async def scene_tree(sid: str):
        """What the scene is made of, as a tree."""
        return await scene_do(scene_layers.layers, sid)

    @app.post("/api/scenes/{sid}/layers")
    async def scene_switch(sid: str, body: dict):
        """A layer of the scene is hidden or shown again, or gets another place, size and turn."""
        if "move" in body:
            return await scene_do(lambda: scene_layers.move(sid, str(body.get("layer") or ""), body["move"] if isinstance(body["move"], dict) else None, body.get("box")))
        return await scene_do(lambda: scene_layers.switch(sid, str(body.get("layer") or ""), bool(body.get("off"))))

    @app.post("/api/scenes/{sid}/fresh")
    async def scene_fresh(sid: str, body: dict):
        """The person changed a scene: its new picture takes the place of the old one in this project."""
        def go():
            pr = studio.get(str(body.get("project") or ""), ai_tools.UID, ai_tools.ADMIN)
            return scene_link.fresh(studio_app, {"app": "You", "where": "This computer"}, sid, pr["id"])
        return await scene_do(go)

    @app.get("/api/scenes/blocks")
    async def scene_blocks(search: str = "", count: int = 40):
        return await scene_do(scenes.find, search, count)

    @app.post("/api/scenes")
    async def scene_new(body: dict):
        return await scene_do(lambda: scenes.write({k: body[k] for k in ("name", "blocks", "files", "see_through", "seconds", "values", "aspect") if k in body}, "You"))

    @app.get("/api/scenes/{sid}")
    async def scene_read(sid: str, path: str = ""):
        return await scene_do(lambda: scenes.read(sid, path) if path else scenes.for_page(sid))

    @app.post("/api/scenes/{sid}")
    async def scene_edit(sid: str, body: dict):
        return await scene_do(lambda: scenes.write({k: body[k] for k in ("name", "files", "values", "see_through", "remove", "edits") if k in body}, "You", sid, look=not body.get("quick")))

    @app.delete("/api/scenes/{sid}")
    async def scene_drop(sid: str):
        return await scene_do(scenes.remove, sid)

    @app.post("/api/scenes/{sid}/look")
    async def scene_look(sid: str, body: dict):
        return await scene_do(scenes.look, sid, body.get("times") or [])

    @app.post("/api/scenes/{sid}/render")
    async def scene_render(sid: str):
        return await scene_do(lambda: {k: v for k, v in scenes.render(sid).items() if k != "was"})

    # ── the editor ───────────────────────────────────────────────────────────
    from . import studio_routes
    studio_routes.attach(app, studio_app, fail, wsfail, need_admin)

    @app.websocket("/ws")
    async def ws(sock: WebSocket):
        host = sock.client.host if sock.client else "?"
        if not (from_here(host, sock.headers) and own_page(sock.headers)):
            token = str(sock.query_params.get("token") or "")
            here = from_here(host, sock.headers)
            if here or wrong.full(host) or await asyncio.to_thread(devices.check, token, host) is None:
                if not here:
                    wrong.wrong(host)
                await sock.close(code=4401)
                return
        await sock.accept()
        hub.loop = asyncio.get_running_loop()
        hub.clients.add(sock)
        await sock.send_text(json.dumps({"type": "hello", "name": hub.name, "paused": safety.halted(), "work": work.state()}))
        try:
            while True:
                await sock.receive_text()
        except Exception:
            hub.clients.discard(sock)

    if (UI_DIST / "index.html").exists():
        app.mount("/", StaticFiles(directory=UI_DIST, html=True), name="ui")
    else:
        @app.get("/", response_class=HTMLResponse)
        def no_ui():
            return "<h2>The editor's page is not built yet. Run: cd app &amp;&amp; npm ci &amp;&amp; npm run build</h2>"
    return app


class Control:
    """Runs the server: always for this computer, and with TLS for other devices while the owner allows them."""

    def __init__(self, hub: Hub, studio_app):
        self.hub, self.cfg = hub, studio_app.cfg
        self.app = create_app(hub, studio_app, self)
        self.main = self.other = None
        self._lock = threading.Lock()

    def _server(self, **kw):
        import uvicorn

        class Quiet(uvicorn.Server):
            def install_signal_handlers(self) -> None:
                pass
        return Quiet(uvicorn.Config(self.app, log_level="warning", **kw))

    def start(self) -> None:
        self.main = self._server(host="127.0.0.1", port=int(self.cfg["server"]["port"]))
        threading.Thread(target=self.main.run, daemon=True, name="server").start()
        self.share(bool(self.cfg.get("lan")))

    def share(self, on: bool) -> None:
        with self._lock:
            if on == bool(self.other):
                return
            if not on:
                self.other.should_exit = True
                self.other = None
                return
            c = server_cert()
            s = self._server(host="0.0.0.0", port=int(self.cfg["server"]["tls_port"]), lifespan="off", ssl_certfile=str(c.cert_path),
                             ssl_keyfile=str(c.key_path), ssl_version=ssl.PROTOCOL_TLS_SERVER)
            s.config.load()
            s.config.ssl.minimum_version = ssl.TLSVersion.TLSv1_2
            self.other = s
            threading.Thread(target=s.run, daemon=True, name="server-devices").start()

    def quit(self) -> None:
        if self.main:
            self.main.should_exit = True  # __main__.serve() waits for this and cleans up

    def busy(self, by_hand: bool = False) -> str:
        """What is going on here, so that nothing is replaced under it. Empty: nobody works with the studio."""
        from . import studio, studio_ai, studio_media, video
        if self.hub.clients and not by_hand:
            return "The editor is open in a browser."
        if any(j.get("status") == "running" for j in [*studio_media._jobs.values(), *studio_ai._state.values()]) or any(j.get("status") in ("queued", "running") for j in video._read()):
            return "A job is still running."
        return "A film is being exported." if studio.exporting() else ""

    def stop(self) -> None:
        for s in (self.main, self.other):
            if s:
                s.should_exit = True
