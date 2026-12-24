"""Who is asking, for the code shared with the FULATO assistant."""
import contextvars

_who = contextvars.ContextVar("who", default={"uid": "owner", "admin": True, "remote": False, "name": "You"})


def set_who(user: dict, remote: bool = False):
    return _who.set({"uid": user["id"], "admin": user.get("role") == "admin", "remote": remote, "name": user.get("first", "")})


def who() -> dict:
    return _who.get()
