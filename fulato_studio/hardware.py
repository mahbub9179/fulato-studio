"""What this PC can run: GPU, VRAM, CPU, RAM and disk, and the local AI model that fits.

Only light tools are used (psutil, nvidia-smi), so the installer can call it before PyTorch is installed.
The pick leaves room on the GPU for the voice models (speech-to-text and the Bengali voice) and never picks an
opt-in model (very large, slower) by itself.
"""
from __future__ import annotations

import json
import platform
import shutil
import subprocess
from pathlib import Path

import psutil

ROOT = Path(__file__).resolve().parents[1]
CATALOG = ROOT / "config" / "models.json"
GB = 1024 ** 3


def _run(args: list[str]) -> str:
    try:
        return subprocess.run(args, capture_output=True, text=True, timeout=8,
                              creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)).stdout.strip()
    except Exception:
        return ""


def gpus() -> list[dict]:
    """NVIDIA GPUs (CUDA). Other GPUs are listed by name only: the voice models here need CUDA."""
    out = []
    if shutil.which("nvidia-smi"):
        for line in _run(["nvidia-smi", "--query-gpu=name,memory.total,memory.free,driver_version",
                          "--format=csv,noheader,nounits"]).splitlines():
            parts = [p.strip() for p in line.split(",")]
            if len(parts) >= 4:
                out.append({"name": parts[0], "vram_gb": round(float(parts[1]) / 1024, 1),
                            "free_gb": round(float(parts[2]) / 1024, 1), "driver": parts[3], "cuda": True})
    if not out and platform.system() == "Windows":
        names = _run(["powershell", "-NoProfile", "-Command",
                      "(Get-CimInstance Win32_VideoController).Name"]).splitlines()
        out = [{"name": n.strip(), "vram_gb": 0, "free_gb": 0, "driver": "", "cuda": False} for n in names if n.strip()]
    return out


def encoders() -> dict:
    """The quickest video encoder that really works on this computer, for H.264 and for H.265: NVIDIA, Apple, AMD, Intel, or the processor."""
    from . import studio_fast
    return {c: studio_fast.NAMES[studio_fast.KIND[studio_fast.encoder(k)]] for c, k in (("h264", "h264"), ("h265", "hevc"))}


def cpu_name() -> str:
    if platform.system() == "Windows":
        n = _run(["powershell", "-NoProfile", "-Command", "(Get-CimInstance Win32_Processor).Name"])
        if n:
            return n.splitlines()[0].strip()
    return platform.processor() or platform.machine()


def info() -> dict:
    vm = psutil.virtual_memory()
    disk = shutil.disk_usage(ROOT)
    g = gpus()
    rel = platform.release()
    if platform.system() == "Windows" and rel == "10" and int((platform.version().split(".") + ["0"] * 3)[2]) >= 22000:
        rel = "11"  # Windows 11 still reports release "10"; the build number tells them apart
    return {"os": f"{platform.system()} {rel}", "cpu": cpu_name(),
            "cores": psutil.cpu_count(logical=False) or 0, "threads": psutil.cpu_count() or 0,
            "ram_gb": round(vm.total / GB, 1), "ram_free_gb": round(vm.available / GB, 1),
            "disk_free_gb": round(disk.free / GB, 1), "gpus": g, "encoders": encoders() if shutil.which("ffmpeg") else {},
            "acceleration": "CUDA" if any(x["cuda"] for x in g) else "CPU"}


def catalog() -> dict:
    try:
        return json.loads(CATALOG.read_text(encoding="utf-8"))
    except Exception:
        return {"llm": [], "reserve_vram_gb": 4.5, "overhead": 1.2}


def recommend(hw: dict | None = None) -> dict:
    """The largest catalog model that fits, with the reason. GPU first; without a CUDA GPU, a small model on the CPU."""
    hw = hw or info()
    cat = catalog()
    models = [m for m in cat.get("llm", []) if not m.get("opt_in")]
    if not models:
        return {"model": "", "runs_on": "", "reason": "No model catalog found."}
    over = float(cat.get("overhead", 1.2))
    vram = max((x["vram_gb"] for x in hw["gpus"] if x.get("cuda")), default=0)
    if vram:
        budget = vram - float(cat.get("reserve_vram_gb", 4.5))
        fit = [m for m in models if m["size_gb"] * over <= budget and m["min_ram_gb"] <= hw["ram_gb"] + 0.5]
        if fit:
            m = fit[-1]
            return {"model": m["id"], "runs_on": "GPU", "label": m["label"],
                    "reason": f"{vram:.0f} GB GPU: {budget:.1f} GB left after the voice models; {m['id']} needs "
                              f"about {m['size_gb'] * over:.1f} GB."}
    budget = hw["ram_gb"] * 0.5  # on the CPU keep half the RAM for Windows and the other models
    fit = [m for m in models if m["size_gb"] * over <= budget and m["min_ram_gb"] <= hw["ram_gb"] + 0.5
           and m["size_gb"] <= 3.5]  # bigger models are too slow to talk with on a CPU
    m = fit[-1] if fit else models[0]
    why = "No NVIDIA GPU found" if not vram else f"The {vram:.0f} GB GPU is too small next to the voice models"
    return {"model": m["id"], "runs_on": "CPU", "label": m["label"],
            "reason": f"{why}: using the CPU and {hw['ram_gb']:.0f} GB RAM, so a small model keeps replies quick."}


if __name__ == "__main__":
    h = info()
    print(json.dumps({"hardware": h, "recommended": recommend(h)}, indent=1))
