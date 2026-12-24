"""Settings and folders of Fulato Studio. Everything it keeps is inside its own folder (data/)."""
import json
import logging
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = Path(os.environ.get("FULATO_STUDIO_DATA") or ROOT / "data").resolve()  # another folder: for tests, so that they never touch real projects
LOGS = ROOT / "logs"
CONFIG_FILE = DATA / "settings.json"
PORT = 8770

DEFAULTS = {
    "name": "Fulato Studio",
    "server": {"port": PORT, "tls_port": PORT + 1},
    "lan": False,        # let a phone or another computer on the same network connect (needs the pair code)
    "ai": True,          # AI apps such as Claude Code may edit
    "ai_blocked": [],    # AI apps the owner switched off
    "rules": "",         # the owner's own standing rules for every video, given to each AI app
    "approve": False,    # an AI app may export only after the owner has approved the cut
    "updates": True,     # new versions are installed by themselves when nobody works with the studio
    "model": "",         # local Ollama model for the few tools that need one ("" = the first that fits)
    "tts": {"bn": {"model": "data/models/tts/chatterbox-bangla"}, "en": {"model": "data/models/tts/kokoro", "voice": "bm_george"}},
    "online": {"voices": False, "bn_voice": "bn-BD-PradeepNeural", "en_voice": "en-GB-RyanNeural"},
}


def save(cfg: dict) -> None:
    DATA.mkdir(parents=True, exist_ok=True)
    tmp = CONFIG_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps({k: v for k, v in cfg.items() if v != DEFAULTS.get(k)}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    tmp.replace(CONFIG_FILE)


def load() -> dict:
    try:
        own = json.loads(CONFIG_FILE.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        own = {}
    cfg = {k: ({**v, **(own.get(k) or {})} if isinstance(v, dict) else own.get(k, v)) for k, v in DEFAULTS.items()}
    port = os.environ.get("FULATO_STUDIO_PORT", "")
    if port.isdigit():
        cfg["server"] = {"port": int(port), "tls_port": int(port) + 1}
    return cfg


def path(p: str) -> Path:
    q = Path(p)
    return q if q.is_absolute() else ROOT / q


def setup_logging() -> logging.Logger:
    LOGS.mkdir(parents=True, exist_ok=True)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s",
                        handlers=[logging.FileHandler(LOGS / "studio.log", encoding="utf-8")])
    return logging.getLogger("fulato_studio")
