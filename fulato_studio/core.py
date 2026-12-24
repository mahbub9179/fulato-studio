"""The running app, for the shared code: live events, settings and the optional local model."""
import threading

from . import workspace


class Brain:
    """Ollama on this computer, asked only by the tools that need a model (translating captions, describing a picture)."""

    def __init__(self, cfg: dict):
        self.cfg = cfg

    @property
    def client(self):
        try:
            import ollama
        except ImportError:
            return None
        return ollama.Client(host=workspace.OLLAMA)

    @property
    def model(self) -> str:
        own = self.cfg.get("model") or ""
        return own or next((m["value"] for m in workspace.models()), "")


class App:
    def __init__(self, cfg: dict, hub):
        self.cfg, self.hub = cfg, hub
        self.brain = Brain(cfg)
        self._lock = threading.Lock()

    def say_pc(self, _text: str) -> None:
        """The assistant speaks here; the studio stays quiet."""
