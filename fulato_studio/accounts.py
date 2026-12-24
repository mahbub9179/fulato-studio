"""Fulato Studio has no accounts: the person at this computer is its one user.

The Video Studio's code is shared with the FULATO assistant, which does have accounts, so the same few functions exist here."""
import hashlib
import os
import secrets

OWNER = {"id": "owner", "first": "You", "last": "", "email": "", "role": "admin"}
# A paired phone or computer works on the same projects, but may not look through this computer's folders or start programs.
GUEST = {**OWNER, "role": "user"}


class Problem(ValueError):
    """An error whose words are meant for the person."""


def users() -> list[dict]:
    return [OWNER]


def _find(items: list[dict], uid: str = "", **_) -> dict | None:
    return next((u for u in items if u["id"] == uid), None)


def feature(_name: str) -> bool:
    return True


def _hash(password: str) -> tuple[str, str]:
    salt = os.urandom(16)
    return salt.hex(), hashlib.scrypt(password.encode(), salt=salt, n=2 ** 14, r=8, p=1).hex()


def _check(password: str, salt: str, digest: str) -> bool:
    got = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=2 ** 14, r=8, p=1).hex()
    return secrets.compare_digest(got, digest)


def _write(path, data) -> None:
    """Swap a small JSON file in whole."""
    import json
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, path)
