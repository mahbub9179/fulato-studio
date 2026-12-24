"""Connecting AI apps (Claude Code, Codex, Cursor, Antigravity, ...) and other devices.

An AI app on this computer starts connect/bridge.mjs, which talks to /mcp with this computer's own key. An AI app somewhere else
needs a key made on the Connect page; only its fingerprint is stored, and it can be removed at any time."""
from __future__ import annotations

import hashlib
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path

from . import config, devices, safety
from .config import DATA, ROOT

HOME = Path(os.environ.get("FULATO_STUDIO_HOME") or Path.home() / ".fulato-studio")
FOLDER = DATA / "ai"
LOCAL_KEY = FOLDER / "local.key"
KEYS = FOLDER / "keys.json"
SEEN = FOLDER / "apps.json"
BRIDGE = ROOT / "connect" / "bridge.mjs"
NAME = "fulato-studio"
NO_WINDOW = 0x08000000 if os.name == "nt" else 0
_lock = threading.RLock()


def _read(f: Path, default):
    try:
        return json.loads(f.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def _write(f: Path, v) -> None:
    f.parent.mkdir(parents=True, exist_ok=True)
    tmp = f.with_name(f"{f.name}.{threading.get_ident()}.tmp")
    tmp.write_text(json.dumps(v, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    os.replace(tmp, f)


def remember(port: int) -> None:
    """Tells the bridge where this copy of Fulato Studio is, so it can start it, and makes this computer's key once."""
    FOLDER.mkdir(parents=True, exist_ok=True)
    if not LOCAL_KEY.exists():
        LOCAL_KEY.write_text("fsk_" + secrets.token_urlsafe(32), encoding="utf-8")
        if os.name != "nt":
            LOCAL_KEY.chmod(0o600)
    _write(HOME / "app.json", {"root": str(ROOT), "python": sys.executable, "port": port})


# ── keys and apps ─────────────────────────────────────────────────────────────
def _h(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


def check(key: str) -> dict | None:
    """Whose key this is, or None."""
    if not key.startswith("fsk_"):
        return None
    try:
        if secrets.compare_digest(LOCAL_KEY.read_text(encoding="utf-8").strip().encode(), key.encode()):
            return {"id": "local", "name": "This computer"}
    except OSError:
        pass
    with _lock:
        items = _read(KEYS, [])
        for k in items:
            if secrets.compare_digest(k["hash"], _h(key)):
                if time.time() - k.get("last", 0) > 60:
                    k["last"] = time.time()
                    _write(KEYS, items)
                return k
    return None


TITLES = {"claude-code": "Claude Code", "claude-ai": "Claude", "codex-mcp-client": "Codex", "codex": "Codex", "cursor-vscode": "Cursor", "cursor": "Cursor",
          "antigravity": "Antigravity", "gemini-cli-mcp-client": "Gemini CLI", "gemini-cli": "Gemini CLI", "windsurf-client": "Windsurf", "windsurf": "Windsurf",
          "visual-studio-code": "VS Code", "opencode": "OpenCode", "cline": "Cline"}


def title(name: str) -> str:
    n = re.sub(r"[^\w .\-/()]", "", str(name or ""))[:40].strip() or "AI app"
    return next((v for k, v in TITLES.items() if n.lower() == k), next((v for k, v in TITLES.items() if n.lower().startswith(k)), n))


def seen(name: str, where: str, edit: str = "") -> None:
    """Remembers which app was here and what it changed last (shown on the Connect page)."""
    with _lock:
        a = _read(SEEN, {})
        x = a.setdefault(name, {"first": time.time(), "edits": 0})
        if not edit and time.time() - x.get("last", 0) < 5:
            return
        x.update(last=time.time(), where=where)
        if edit:
            x["edits"], x["did"] = x.get("edits", 0) + 1, edit[:160]
        for old in sorted(a, key=lambda k: a[k].get("last", 0))[:-30]:
            a.pop(old)
        _write(SEEN, a)


def allowed(cfg: dict, name: str) -> bool:
    return bool(cfg.get("ai", True)) and name not in (cfg.get("ai_blocked") or [])


# ── one click for each app ────────────────────────────────────────────────────
def _exe(name: str) -> str:
    return shutil.which(name) or ""


def _entry() -> dict:
    return {"command": _exe("node") or "node", "args": [str(BRIDGE)]}


def _home(*p: str) -> Path:
    return Path.home().joinpath(*p)


def _appdata(*p: str) -> Path:
    base = os.environ.get("APPDATA") if os.name == "nt" else (_home("Library", "Application Support") if sys.platform == "darwin" else _home(".config"))
    return Path(base or _home(".config")).joinpath(*p)


# id: name, how ("cli" or "json"), the file or program, and the sign that the app is on this computer
def clients() -> dict[str, dict]:
    j = lambda name, f, sign: {"name": name, "how": "json", "file": f, "here": sign.exists()}
    return {
        "claude-code": {"name": "Claude Code", "how": "cli", "exe": "claude", "here": bool(_exe("claude")), "file": _home(".claude.json")},
        "codex": {"name": "Codex", "how": "cli", "exe": "codex", "here": bool(_exe("codex")), "file": _home(".codex", "config.toml")},
        "cursor": j("Cursor", _home(".cursor", "mcp.json"), _home(".cursor")),
        "antigravity": j("Antigravity", _home(".gemini", "config", "mcp_config.json"), _home(".gemini", "config")),
        "gemini": j("Gemini CLI", _home(".gemini", "settings.json"), _home(".gemini", "settings.json")),
        "claude-desktop": j("Claude desktop app", _appdata("Claude", "claude_desktop_config.json"), _appdata("Claude")),
        "windsurf": j("Windsurf", _home(".codeium", "windsurf", "mcp_config.json"), _home(".codeium", "windsurf")),
        "vscode": {"name": "VS Code (Copilot)", "how": "cli", "exe": "code", "here": bool(_exe("code")), "file": _appdata("Code", "User", "mcp.json")},
    }


def _connected(k: str, c: dict) -> bool:
    try:
        text = c["file"].read_text(encoding="utf-8-sig", errors="ignore")
    except OSError:
        return False
    if k == "codex":
        return bool(re.search(rf"^\[mcp_servers\.\"?{NAME}\"?\]", text, re.M))
    try:
        j = json.loads(text)
        return NAME in (j.get("servers" if k == "vscode" else "mcpServers") or {})
    except (ValueError, AttributeError):
        return False


def _cli(k: str, add: bool) -> list[str]:
    e = _entry()
    if k == "claude-code":
        return ["mcp", "add", "--scope", "user", NAME, "--", e["command"], *e["args"]] if add else ["mcp", "remove", "--scope", "user", NAME]
    if k == "codex":
        return ["mcp", "add", NAME, "--", e["command"], *e["args"]] if add else ["mcp", "remove", NAME]
    return ["--add-mcp", json.dumps({"name": NAME, **e})]


def _json_entry(f: Path, add: bool, key: str = "mcpServers") -> None:
    """Changes only our own entry. A file that cannot be read as JSON is left alone, and the old file is kept beside it."""
    text = f.read_text(encoding="utf-8-sig") if f.exists() else ""
    try:
        j = json.loads(text) if text.strip() else {}
        if not isinstance(j, dict) or not isinstance(j.get(key, {}), dict):
            raise ValueError
    except ValueError:
        raise ValueError(f"The settings file of this app ({f.name}) has comments or an error in it, so it was not changed. Copy the text below into it yourself.") from None
    if add:
        j.setdefault(key, {})[NAME] = _entry()
    elif NAME in j.get(key, {}):
        j[key].pop(NAME)
    else:
        return
    if text:
        f.with_name(f.name + ".before-fulato-studio").write_text(text, encoding="utf-8")
    _write(f, j)


def link(k: str, add: bool) -> None:
    c = clients().get(k)
    if not c:
        raise ValueError("Unknown app.")
    if add and not _exe("node"):
        raise ValueError("Node.js is needed to connect AI apps. Install it from nodejs.org, then try again.")
    if c["how"] == "json" or (k == "vscode" and not add):
        return _json_entry(c["file"], add, "servers" if k == "vscode" else "mcpServers")
    exe = _exe(c["exe"])
    if not exe:
        raise ValueError(f"{c['name']} is not on this computer.")
    if add and _connected(k, c):  # the folder may have moved: write it anew
        subprocess.run([exe, *_cli(k, False)], capture_output=True, timeout=60, creationflags=NO_WINDOW, stdin=subprocess.DEVNULL)
    r = subprocess.run([exe, *_cli(k, add)], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=60, creationflags=NO_WINDOW, stdin=subprocess.DEVNULL)
    if r.returncode:
        raise ValueError(f"{c['name']} said: " + ((r.stderr or r.stdout).strip()[-200:] or "it did not work"))


def _q(s: str) -> str:
    return f'"{s}"' if re.search(r"[\s&()]", s) else s


def snippet(k: str, c: dict) -> str:
    """What to paste for someone who would rather do it by hand."""
    if c["how"] == "cli":
        a = _cli(k, True)
        return f"{c['exe']} --add-mcp '{a[1]}'" if k == "vscode" else " ".join([c["exe"], *map(_q, a)])
    return json.dumps({"mcpServers": {NAME: _entry()}}, indent=2)


# ── the Connect page ──────────────────────────────────────────────────────────
def state(app) -> dict:
    from . import server, tls
    cfg, blocked = app.cfg, set(app.cfg.get("ai_blocked") or [])
    lan = bool(cfg.get("lan"))
    share = None
    if lan:
        try:
            fp = tls.format_fingerprint(server.server_cert().fingerprint)
        except Exception:
            fp = ""
        port = int(cfg["server"]["tls_port"])
        share = {"addresses": [f"https://{ip}:{port}" for ip in [*server.remote_ips(), *server.lan_ips()]], "code": server.pair_code(), "fingerprint": fp}
    return {
        "rules": str(cfg.get("rules") or ""), "approve": bool(cfg.get("approve")),
        "paused": safety.halted(), "node": bool(_exe("node")), "port": int(cfg["server"]["port"]), "lan": lan, "share": share,
        "clients": [{"id": k, "name": c["name"], "here": c["here"], "connected": _connected(k, c), "how": c["how"], "text": snippet(k, c),
                     "file": "" if c["how"] == "cli" else str(c["file"]).replace(str(Path.home()), "~")} for k, c in clients().items()],
        "apps": [{"name": n, "blocked": n in blocked, **{k: v.get(k) for k in ("last", "edits", "did", "where")}}
                 for n, v in sorted(_read(SEEN, {}).items(), key=lambda x: -x[1].get("last", 0))],
        "keys": [{k: x.get(k) for k in ("id", "name", "created", "last")} for x in _read(KEYS, [])],
        "devices": devices.listing(),
    }


def do(app, what: str, body: dict) -> dict | None:
    cfg = app.cfg
    if what == "link":
        link(str(body.get("id") or ""), bool(body.get("on")))
    elif what == "pause":
        safety.halt(bool(body.get("on")))
    elif what == "block":
        n = str(body.get("name") or "")[:60]
        cfg["ai_blocked"] = sorted({x for x in cfg.get("ai_blocked") or [] if x != n} | ({n} if body.get("on") else set()))
        config.save(cfg)
    elif what == "key":
        key = "fsk_" + secrets.token_urlsafe(32)
        with _lock:
            items = _read(KEYS, [])
            if len(items) >= 20:
                raise ValueError("There are 20 keys already. Remove one you no longer use.")
            items.append({"id": secrets.token_hex(5), "name": " ".join(str(body.get("name") or "").split())[:40] or "AI app", "hash": _h(key), "created": time.time(), "last": 0})
            _write(KEYS, items)
        return {"key": key}  # shown this once
    elif what == "unkey":
        with _lock:
            _write(KEYS, [k for k in _read(KEYS, []) if k["id"] != body.get("id")])
    elif what == "code":
        from . import server
        server.pair_code(new=True)
    elif what == "rules":
        from . import review
        review.set_rules(cfg, body)
    elif what == "forget":
        devices.revoke(str(body.get("id") or ""))
    else:
        raise ValueError("Unknown action.")
    return None
