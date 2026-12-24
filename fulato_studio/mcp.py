"""The door for AI apps: the Model Context Protocol at /mcp (Streamable HTTP, answers as JSON).

An AI app on this computer comes through connect/bridge.mjs with this computer's own key. Any other needs a key from the Connect page."""
from __future__ import annotations

import asyncio
import json
import logging
import secrets
import time
from urllib.parse import unquote

from fastapi import Request, Response
from fastapi.responses import JSONResponse

from . import VERSION, connect, work
from .workspace import safe_error

PROTOCOLS = ("2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05")
MAX_BODY = 4 * 1024 ** 2
log = logging.getLogger("fulato_studio.mcp")
INSTRUCTIONS = ("Fulato Studio is a video editor on this computer. Use it whenever the person wants to make, cut, caption or export a video. Call guide first. "
                "The person watches the timeline change live: call show_to_user at the start and at the end, and check your edits with view_project.")


def attach(app, studio_app, wrong, from_here) -> None:
    from . import ai_tools
    ai_tools.ORIGIN[0] = f"http://localhost:{int(studio_app.cfg['server']['port'])}"
    sessions: dict[str, dict] = {}

    def say(mid, result=None, error=None, status: int = 200, headers: dict | None = None):
        return JSONResponse({"jsonrpc": "2.0", "id": mid, **({"error": error} if error else {"result": result})}, status_code=status, headers=headers)

    @app.get("/mcp")
    @app.delete("/mcp")
    def no_stream():
        return Response(status_code=405, headers={"Allow": "POST"})

    @app.post("/mcp")
    async def mcp(request: Request):
        host = request.client.host if request.client else "?"
        here = from_here(host, request.headers)
        if not here and wrong.full(host):
            return JSONResponse({"error": "Too many wrong keys. Try again in 15 minutes."}, status_code=429)
        if request.headers.get("origin"):  # a web page: no AI app sends this, and a page must never reach the tools
            return JSONResponse({"error": "Web pages can't use this address."}, status_code=403)
        head = request.headers.get("authorization") or ""
        key = await asyncio.to_thread(connect.check, head[7:].strip() if head.lower().startswith("bearer ") else "")
        if key and key["id"] == "local" and not here:
            key = None  # this computer's own key works on this computer only
        if not key:
            if not here:  # keys are 256 bits long: guessing on this computer is hopeless anyway, and counting would let one bad program lock out the rest
                wrong.wrong(host)
            return JSONResponse({"error": "A key from the Connect AI page of Fulato Studio is needed."}, status_code=401, headers={"WWW-Authenticate": "Bearer"})
        raw = b""
        async for part in request.stream():
            raw += part
            if len(raw) > MAX_BODY:
                return JSONResponse({"error": "Too large."}, status_code=413)
        try:
            m = json.loads(raw)
        except ValueError:
            return say(None, error={"code": -32700, "message": "Not JSON"}, status=400)
        if not isinstance(m, dict) or m.get("jsonrpc") != "2.0":
            return say(None, error={"code": -32600, "message": "One JSON-RPC 2.0 message at a time"}, status=400)
        method, mid, p = m.get("method"), m.get("id"), m.get("params") if isinstance(m.get("params"), dict) else {}
        if method == "notifications/closed" and key["id"] == "local":  # the AI app was closed: the bridge says goodbye
            work.free(connect.title(unquote(request.headers.get("x-ai-app") or "")))
        if "id" not in m or not isinstance(method, str):
            return Response(status_code=202)  # a notification, or an answer nobody waits for
        sid = request.headers.get("mcp-session-id") or ""
        local = key["id"] == "local"
        name = unquote(request.headers.get("x-ai-app") or "") if local else ""
        who = {"app": connect.title(name or (sessions.get(sid) or {}).get("name") or "") if local else key["name"], "where": "This computer" if local else "With a key"}
        if method == "initialize":
            info = p.get("clientInfo") if isinstance(p.get("clientInfo"), dict) else {}
            if local:
                who["app"] = connect.title(str(info.get("name") or name))
            for k in sorted(sessions, key=lambda k: sessions[k]["at"])[:-200]:
                sessions.pop(k)
            sid = secrets.token_urlsafe(18)
            sessions[sid] = {"name": str(info.get("name") or name), "at": time.time()}
            await asyncio.to_thread(connect.seen, who["app"], who["where"])
            studio_app.hub.emit("ai_hello", by=who["app"])
            v = p.get("protocolVersion")
            return say(mid, {"protocolVersion": v if v in PROTOCOLS else PROTOCOLS[0], "capabilities": {"tools": {}},
                             "serverInfo": {"name": "fulato-studio", "title": "Fulato Studio", "version": VERSION}, "instructions": INSTRUCTIONS}, headers={"Mcp-Session-Id": sid})
        if method == "ping":
            return say(mid, {})
        if method == "tools/list":
            return say(mid, {"tools": ai_tools.TOOLS})
        if method == "tools/call":
            await asyncio.to_thread(connect.seen, who["app"], who["where"])
            try:
                out = await asyncio.to_thread(ai_tools.call, studio_app, who, p.get("name"), p.get("arguments") or {})
                return say(mid, {"content": out})
            except ai_tools.KNOWN as e:
                text = safe_error(e)
                log.info("tool %s refused: %s", p.get("name"), text[:300])
            except Exception as e:
                log.exception("tool %s", p.get("name"))
                text = f"Something went wrong: {safe_error(e)}"
            return say(mid, {"content": [{"type": "text", "text": text}], "isError": True})
        return say(mid, error={"code": -32601, "message": f"Unknown method {method[:40]}"})
