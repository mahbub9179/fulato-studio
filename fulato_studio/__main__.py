"""Starts Fulato Studio: python -m fulato_studio [--open] [--port 8770]. With a command (list, preview, lint, render, batch) it does that instead: cli.py"""
from __future__ import annotations

import argparse
import os
import sys
import time
import urllib.request
import webbrowser


def running(port: int) -> bool:
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/ping", timeout=2) as r:
            return b"Fulato Studio" in r.read(400)
    except (OSError, ValueError):
        return False


def main() -> None:
    from . import cli
    if len(sys.argv) > 1 and (sys.argv[1] in cli.NAMES[1:] or sys.argv[1] in ("-h", "--help")):
        sys.exit(cli.main(sys.argv[1:]))
    if sys.argv[1:2] == ["start"]:
        sys.argv[1:2] = ["--open"]
    ap = argparse.ArgumentParser(prog="fulato_studio", description="Fulato Studio, the open-source AI video editor")
    ap.add_argument("--open", action="store_true", help="open the editor in the browser")
    ap.add_argument("--port", type=int, default=0)
    a = ap.parse_args()
    if a.port:
        os.environ["FULATO_STUDIO_PORT"] = str(a.port)
    serve("/" if a.open else "")


def serve(show: str = "") -> None:
    """Runs the studio until it is stopped. show: the address to open, or / for its first page."""
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    from . import config
    cfg = config.load()
    port = int(cfg["server"]["port"])
    url = f"http://localhost:{port}"
    if running(port):
        print(f"Fulato Studio is already running: {url}")
        if show:
            webbrowser.open(url if show == "/" else show)
        return
    config.setup_logging()
    from . import connect, secure, studio, video
    from .core import App
    from .server import Control, Hub
    config.DATA.mkdir(parents=True, exist_ok=True)
    secure.lock_down(config.DATA)  # only this user of the computer may read data/
    hub = Hub(cfg["name"])
    app = App(cfg, hub)
    studio.start(hub)
    video.start(app)
    control = Control(hub, app)
    control.start()
    connect.remember(port)
    print(f"Fulato Studio is ready: {url}   (Ctrl+C stops it)", flush=True)
    if show:
        webbrowser.open(url if show == "/" else show)
    try:
        while control.main and not control.main.should_exit:
            time.sleep(0.5)
            if not any(t.name == "server" and t.is_alive() for t in __import__("threading").enumerate()):
                sys.exit(f"Port {port} is used by another program. Start with: python -m fulato_studio --port 8790")
    except KeyboardInterrupt:
        pass
    finally:
        control.stop()
        studio.stop_previews()


if __name__ == "__main__":
    main()
