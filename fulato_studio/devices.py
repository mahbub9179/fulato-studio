"""Paired devices. A phone or browser shows the 6-digit pair code once and gets its own long random device token
in exchange. Only a hash of each token is stored. Each device can be revoked on its own, every device can be revoked
at once, and a token that has not been used for IDLE_DAYS stops working (so lost or forgotten devices expire)."""
import hashlib
import json
import os
import secrets
import threading
import time

from .config import DATA

FILE = DATA / "devices.json"
IDLE_DAYS = 30        # unused this long: the device must pair again
MAX_DAYS = 180        # and never longer than this, even if it is used every day
_lock = threading.Lock()


def _h(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _read() -> list[dict]:
    try:
        return json.loads(FILE.read_text(encoding="utf-8"))
    except Exception:
        return []


def _write(items: list[dict]) -> None:
    DATA.mkdir(exist_ok=True)
    tmp = FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(items, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, FILE)


def pair(name: str, ip: str = "") -> str:
    """Create a device and return its token (shown to that device only, never stored)."""
    token = "dev_" + secrets.token_urlsafe(32)
    now = time.time()
    with _lock:
        items = [d for d in _read() if not _expired(d, now)]
        items.append({"id": secrets.token_hex(6), "name": (name or "Device").strip()[:60], "hash": _h(token),
                      "created": now, "last_seen": now, "ip": ip[:64]})
        _write(items[-200:])
    return token


def _expired(d: dict, now: float) -> bool:
    return now - d.get("last_seen", 0) > IDLE_DAYS * 86400 or now - d.get("created", 0) > MAX_DAYS * 86400


def check(token: str, ip: str = "") -> dict | None:
    """The device for a token, or None if unknown, revoked or expired."""
    if not token or not token.startswith("dev_"):
        return None
    h, now = _h(token), time.time()
    with _lock:
        items = _read()
        for d in items:
            if secrets.compare_digest(d["hash"], h):
                if _expired(d, now):
                    return None
                if now - d.get("last_seen", 0) > 300:  # write at most every 5 minutes
                    d["last_seen"], d["ip"] = now, ip[:64] or d.get("ip", "")
                    _write(items)
                return d
    return None


def listing() -> list[dict]:
    now = time.time()
    return [{k: v for k, v in d.items() if k != "hash"} | {"expires": min(d["last_seen"] + IDLE_DAYS * 86400,
                                                                           d["created"] + MAX_DAYS * 86400)}
            for d in _read() if not _expired(d, now)]


def revoke(did: str) -> None:
    with _lock:
        _write([d for d in _read() if d["id"] != did])


def revoke_all() -> None:
    with _lock:
        _write([])
