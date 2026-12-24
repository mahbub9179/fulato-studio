"""How hard the video card and the processor of this computer work right now, for the export card."""
from __future__ import annotations

import shutil
import subprocess
import threading
import time

import psutil

EVERY = 2.0
_lock = threading.Lock()
_last: dict = {}
_at = 0.0
_busy = False


def _card() -> dict:
    """The busiest NVIDIA card. Other makers give no such numbers without extra tools, so nothing is claimed for them."""
    if not shutil.which("nvidia-smi"):
        return {}
    try:
        r = subprocess.run(["nvidia-smi", "--query-gpu=name,utilization.gpu,utilization.encoder", "--format=csv,noheader,nounits"],
                           capture_output=True, text=True, timeout=5, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)).stdout
    except (OSError, subprocess.SubprocessError):
        return {}
    best: dict = {}
    for line in r.splitlines():
        p = [x.strip() for x in line.split(",")]
        if len(p) == 3 and p[1].isdigit():
            x = {"card": p[0].replace("NVIDIA ", ""), "gpu": int(p[1]), **({"enc": int(p[2])} if p[2].isdigit() else {})}
            if not best or x["gpu"] + x.get("enc", 0) > best["gpu"] + best.get("enc", 0):
                best = x
    return best


def _measure() -> None:
    global _last, _at, _busy
    try:
        x = {"cpu": round(psutil.cpu_percent(0.4)), **_card()}
        with _lock:
            _last, _at = x, time.time()
    finally:
        _busy = False


def now() -> dict:
    """The last measurement; a new one is taken in the background, so that an export never waits for it."""
    global _busy
    with _lock:
        if not _busy and time.time() - _at > EVERY:
            _busy = True
            threading.Thread(target=_measure, daemon=True).start()
        return dict(_last) if time.time() - _at < 15 else {}
