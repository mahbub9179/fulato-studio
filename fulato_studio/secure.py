"""Secrets at rest: API keys, OAuth secrets and bot tokens are sealed with Windows DPAPI (tied to this Windows
user), so copying data/*.json to another PC or account does not reveal them. Old plain values keep working and
are sealed the next time they are saved.

On Mac and Linux they are encrypted with a random key that lives in the Keychain or Secret Service (through the optional
`keyring` package). Without it, or when the keychain is locked, a value is kept as it is: a key is never lost."""
import base64
import ctypes
import os
import logging
import sys
import threading
from ctypes import wintypes

PREFIX = "dpapi:"
RING = "keyring:"  # Mac and Linux
SEALED = (PREFIX, RING)
_ring_key: bytes | None = None
_ring_lock = threading.Lock()


class _Blob(ctypes.Structure):
    _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_char))]


def _call(fn, data: bytes) -> bytes:
    buf = ctypes.create_string_buffer(data, len(data))
    inp = _Blob(len(data), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char)))
    out = _Blob()
    if not fn(ctypes.byref(inp), None, None, None, None, 0x1, ctypes.byref(out)):  # 0x1 = no UI
        raise OSError("DPAPI call failed")
    try:
        return ctypes.string_at(out.pbData, out.cbData)
    finally:
        ctypes.windll.kernel32.LocalFree(out.pbData)


def _ring(make: bool) -> bytes | None:
    """The encryption key in the Keychain or Secret Service. make: create it when there is none yet. None: not usable."""
    global _ring_key
    with _ring_lock:
        if _ring_key:
            return _ring_key
        try:
            import keyring
            got = keyring.get_password("Fulato Studio", "data-key")  # an error here (locked) must not lead to a second key
            if not got and make:
                from cryptography.fernet import Fernet
                keyring.set_password("Fulato Studio", "data-key", Fernet.generate_key().decode())
                got = keyring.get_password("Fulato Studio", "data-key")  # use only what really was stored
            _ring_key = got.encode() if got else None
        except Exception as e:  # not installed, no keychain service, or locked
            logging.getLogger("secure").warning("keychain not usable: %s", type(e).__name__)
        return _ring_key


def seal(value: str) -> str:
    """Encrypt a secret for storage. Empty or already sealed values are returned as they are."""
    if not value or value.startswith(SEALED):
        return value
    if sys.platform != "win32":
        key = _ring(make=True)
        if not key:
            return value
        from cryptography.fernet import Fernet
        return RING + Fernet(key).encrypt(value.encode("utf-8")).decode()
    c = ctypes.windll.crypt32
    sealed = _call(lambda i, d, e, r, p, f, o: c.CryptProtectData(i, d, e, r, p, f, o), value.encode("utf-8"))
    return PREFIX + base64.b64encode(sealed).decode()


def unseal(value: str) -> str:
    """Decrypt a stored secret. Plain (old) values are returned unchanged."""
    if not isinstance(value, str) or not value.startswith(SEALED):
        return value
    if value.startswith(RING):
        key = _ring(make=False)
        if not key:
            raise OSError("The keychain is locked or missing. Unlock it and try again; the saved key is still there.")
        from cryptography.fernet import Fernet
        return Fernet(key).decrypt(value[len(RING):].encode()).decode("utf-8")
    if sys.platform != "win32":
        raise OSError("This was sealed on a Windows PC and can only be opened there.")
    c = ctypes.windll.crypt32
    raw = base64.b64decode(value[len(PREFIX):])
    return _call(lambda i, d, e, r, p, f, o: c.CryptUnprotectData(i, None, e, r, p, f, o), raw).decode("utf-8")


def migrate() -> None:
    """Seal secrets that were saved in plain text before sealing existed (runs once at start; idempotent)."""
    import json
    import logging
    from .config import DATA
    log = logging.getLogger("secure")
    try:
        f = DATA / "providers.json"
        if f.exists():
            raw = json.loads(f.read_text(encoding="utf-8"))
            if any(p.get("api_key") and not str(p["api_key"]).startswith(SEALED) for p in raw.get("providers", [])) or \
                    any(v and not str(v).startswith(SEALED) for a in raw.get("apis", []) for v in (a.get("headers") or {}).values()):
                from . import providers
                providers._save(providers._load())
                log.info("sealed API keys in providers.json")
        f = DATA / "telegram.json"
        if f.exists():
            raw = json.loads(f.read_text(encoding="utf-8"))
            if raw.get("token") and not str(raw["token"]).startswith(SEALED):
                from . import planner
                planner._tg_write(planner.tg_conf())
                log.info("sealed the Telegram token")
        f = DATA / "site.json"
        if f.exists():
            raw = json.loads(f.read_text(encoding="utf-8"))
            changed = False
            for c in (raw.get("oauth") or {}).values():
                if c.get("client_secret") and not str(c["client_secret"]).startswith(SEALED):
                    c["client_secret"] = seal(c["client_secret"])
                    changed = True
            if changed:
                from .accounts import _write
                _write(f, raw)
                log.info("sealed OAuth secrets in site.json")
    except Exception:
        log.exception("sealing old secrets failed")


def lock_down(path) -> None:
    """Best effort: only the current user (on Windows also SYSTEM/Administrators) may read this folder or file.
    Used on data/, so files written later (atomic replace) inherit the same rule."""
    if not os.path.exists(path):
        return
    if sys.platform != "win32":
        try:
            os.chmod(path, 0o700 if os.path.isdir(path) else 0o600)
        except OSError:  # a disk without rights of its own, such as exFAT
            pass
        return
    import subprocess
    user = os.environ.get("USERNAME", "")
    if user:
        subprocess.run(["icacls", str(path), "/inheritance:r", "/grant:r", f"{user}:(OI)(CI)F", "*S-1-5-18:(OI)(CI)F",
                        "*S-1-5-32-544:(OI)(CI)F"], capture_output=True, creationflags=0x08000000)
