"""The last step of the sound: to the loudness that was asked for, with no peak over -1.0 dBTP, also after it was packed (AAC and Opus make peaks a little higher)."""
from __future__ import annotations

import re
import subprocess
from pathlib import Path

NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
CEILING = -1.0


def measure(f: Path) -> tuple[float, float]:
    """(LUFS, true peak in dB) of a file."""
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(f), "-map", "0:a:0", "-af", "ebur128=peak=true:framelog=quiet", "-f", "null", "-"], capture_output=True, text=True,
                       encoding="utf-8", errors="ignore", creationflags=NO_WINDOW, timeout=3600)
    i, p = re.findall(r"I:\s+(-?[\d.]+|-?inf) LUFS", r.stderr), re.findall(r"Peak:\s+(-?[\d.]+|-?inf) dBFS", r.stderr)
    if r.returncode or not i or not p:
        raise RuntimeError("The loudness could not be measured. " + r.stderr.strip()[-200:])
    return float(i[-1]), float(p[-1])


def finish(wav: Path, out: Path, codec: list[str], target: float | None = None) -> dict:
    """`wav` is the mix as decimal numbers, so that nothing was cut off yet. Without a target it stays as loud as it was mixed."""
    i, tp = measure(wav)
    silent = i <= -69 or tp == float("-inf")
    gain, top = 0.0 if target is None or silent else target - i, CEILING
    for step in range(5):
        chain = [f"volume={gain:.3f}dB"]
        if tp + gain > top - 0.05:  # held back at four times the rate, where peaks between the samples can be seen
            chain += ["aresample=192000", f"alimiter=level_in=1:level_out=1:limit={10 ** ((top - 0.1) / 20):.6f}:attack=5:release=60:level=0:latency=1", "aresample=48000"]
        r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(wav), "-af", ",".join(chain), "-ar", "48000", *codec, str(out)], capture_output=True, text=True, encoding="utf-8", errors="ignore",
                           creationflags=NO_WINDOW, timeout=3600)
        if r.returncode:
            raise RuntimeError("The sound could not be written. " + r.stderr.strip()[-200:])
        now, peak = measure(out)
        if silent:
            break
        off, over = 0.0 if target is None else target - now, peak - CEILING
        if abs(off) <= 0.2 and over <= 0.04:
            break
        gain += off if abs(off) > 0.2 else 0  # what was held back made it quieter
        top -= max(0.0, over) + (0.05 if over > 0.04 else 0)
    return {"i": now, "tp": peak, "was": i}
