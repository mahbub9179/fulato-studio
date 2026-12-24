"""The speaking voices (Kokoro, Apache-2.0). They are 354 MB, so they load when a voice is made for the first time, not with the setup.
Only the standard library is used here, because install.py reads this file too."""
from __future__ import annotations

import hashlib
import os
import threading
import urllib.request
from pathlib import Path

DIR = "data/models/tts/kokoro"
FROM = os.environ.get("FULATO_VOICES_FROM") or "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0"
FILES = [("kokoro-v1.0.onnx", 325532387, "7d5df8ecf7d4b1878015a32686053fd0eebe2bc377234608764cc0ef3636a6c5"),
         ("voices-v1.0.bin", 28214398, "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d")]
SIZE = sum(f[1] for f in FILES)
state = {"downloading": False, "done": 0, "error": ""}
_lock = threading.Lock()
_free = threading.Event()
_free.set()


def ready(d: Path) -> bool:
    return all((d / n).is_file() and (d / n).stat().st_size == size for n, size, _ in FILES)


def _load(d: Path) -> None:
    try:
        d.mkdir(parents=True, exist_ok=True)
        for name, size, sha in FILES:
            at, part, h = d / name, d / (name + ".part"), hashlib.sha256()
            if at.is_file() and at.stat().st_size == size:
                state["done"] += size
                continue
            with urllib.request.urlopen(urllib.request.Request(f"{FROM}/{name}", headers={"User-Agent": "fulato-studio"}), timeout=60) as r, open(part, "wb") as f:
                while b := r.read(1 << 20):
                    f.write(b)
                    h.update(b)
                    state["done"] += len(b)
            if h.hexdigest() != sha:
                part.unlink(missing_ok=True)
                raise ValueError("a file was not the expected one (checksum), so it was not used")
            os.replace(part, at)
    except (OSError, ValueError) as e:
        state["error"] = f"The voices could not be loaded: {e}. Check the internet connection and try again."
    finally:
        state["downloading"] = False
        _free.set()


def need(d: Path, wait: float | None = None) -> str:
    """Makes sure that the voices are there. Returns nothing when they are, or what to tell the person."""
    if ready(d):
        return ""
    with _lock:
        if not state["downloading"]:
            state.update(downloading=True, done=0, error="")
            _free.clear()
            threading.Thread(target=_load, args=(d,), daemon=True, name="load-voices").start()
    if not _free.wait(wait):
        return f"The voices load once, {SIZE / 1e6:.0f} MB. {state['done'] / 1e6:.0f} MB are here. Try again in a minute."
    return "" if ready(d) else state["error"]
