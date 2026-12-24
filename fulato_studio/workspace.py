"""Safe error texts, and the local models of Ollama (optional: only a few tools use one)."""
import json
import logging
import re
import urllib.request

OLLAMA = "http://127.0.0.1:11434"
_SECRET = re.compile(r"(?:sk|pk|rk|ghp|gho|github_pat|xox[abp]|AIza|hf|gsk|key|fsk|dev)[-_][A-Za-z0-9_\-]{8,}"
                     r"|(?=[A-Za-z0-9_\-]*\d)(?=[A-Za-z0-9_\-]*[A-Za-z])[A-Za-z0-9_\-]{32,}")
_PATH = re.compile(r"(?:[A-Za-z]:[\\/]|\\\\|/(?:home|Users|root|tmp|var|opt|mnt|usr|etc)/)[^\s'\"<>|]*")


def safe_error(e: Exception) -> str:
    """An error to show on screen: plain words, with keys and file paths hidden. The log keeps the paths, never the keys."""
    raw = str(e)[:4000]
    text = _PATH.sub("[path]", _SECRET.sub("[hidden]", raw))
    if text != raw:
        logging.getLogger("fulato_studio").warning("error shown with parts hidden: %s: %s", type(e).__name__, _SECRET.sub("[hidden]", raw)[:500])
    return " ".join(text.split())[:220] or "Something went wrong."


def models(main: str = "", online: bool = False) -> list[dict]:
    """The models Ollama has on this computer that can write text. Nothing online."""
    try:
        with urllib.request.urlopen(OLLAMA + "/api/tags", timeout=4) as r:
            got = json.loads(r.read()).get("models", [])
    except (OSError, ValueError):
        return []
    names = [m["name"] for m in got if "embed" not in m["name"] and not m["name"].endswith(("-cloud", ":cloud"))]
    names.sort(key=lambda n: n != main)
    return [{"value": n, "label": n, "online": False} for n in names]
