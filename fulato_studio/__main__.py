"""Starts Fulato Studio: python -m fulato_studio [--open | --app] [--port 8770]. With a command (list, preview, lint, render, batch, review, pack, update) it does that instead: cli.py"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
import urllib.request

from . import window


def running(port: int) -> bool:
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/ping", timeout=2) as r:
            return b"Fulato Studio" in r.read(400)
    except (OSError, ValueError):
        return False


def wait_for(port: int, old: str, most: float = 1200) -> str:
    """The version that answers after the studio went away and came back."""
    end, gone = time.time() + most, False
    while time.time() < end:
        time.sleep(0.5)
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/ping", timeout=2) as r:
                v = str(json.loads(r.read(400)).get("version", ""))
            if gone or v != old:
                return v
        except (OSError, ValueError):
            gone = True
    return ""


def main() -> None:
    from . import update
    if sys.argv[1:2] != ["start"] and len(sys.argv) > 1 and not sys.argv[1].startswith("--"):
        update.wait_for_other()  # a command must not start with half of the files
    from . import cli
    if sys.argv[1:2] == ["update"]:  # it replaces the files, so it does not count as somebody who works with them
        sys.exit(cli.main(sys.argv[1:]))
    if len(sys.argv) > 1 and (sys.argv[1] in cli.NAMES[1:] or sys.argv[1] in ("-h", "--help")):
        with update.using():
            sys.exit(cli.main(sys.argv[1:]))
    if sys.argv[1:2] == ["start"]:
        sys.argv[1:2] = ["--open"]
    ap = argparse.ArgumentParser(prog="fulato_studio", description="Fulato Studio, the open-source AI video editor")
    ap.add_argument("--open", action="store_true", help="open the editor in the browser")
    ap.add_argument("--app", action="store_true", help="open the editor in a window of its own, without tabs (Chrome or Edge)")
    ap.add_argument("--port", type=int, default=0)
    a = ap.parse_args()
    if a.port:
        os.environ["FULATO_STUDIO_PORT"] = str(a.port)
    serve("/" if a.open or a.app else "", a.app)


def serve(show: str = "", own: bool = False) -> None:
    """Runs the studio until it is stopped. show: the address to open, or / for its first page. own: in a window without tabs."""
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    from . import config, update
    cfg = config.load()
    port = int(cfg["server"]["port"])
    url = f"http://localhost:{port}"
    if running(port):
        print(f"Fulato Studio is already running: {url}")
        if show:
            window.show(url if show == "/" else show, own)
        return
    if (code := update.at_start(bool(cfg.get("updates", True)))) is not None:
        sys.exit(code)
    config.setup_logging()
    from . import connect, sandbox, secure, studio, video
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
    wish: list = []  # what an update wants done when the server has stopped
    control.restart = lambda what=update.install: (wish.append(what), setattr(control.main, "should_exit", True))
    update.watch(cfg, control.busy, control.restart)
    sandbox.end_cleanly(lambda: (control.stop(), studio.stop_previews()))
    connect.remember(port)
    print(f"Fulato Studio is ready: {url}   (Ctrl+C stops it)", flush=True)
    if show:
        window.show(url if show == "/" else show, own)
    try:
        while control.main and not control.main.should_exit:
            time.sleep(0.5)
            if not control.main.should_exit and not any(t.name == "server" and t.is_alive() for t in __import__("threading").enumerate()):
                sys.exit(f"Port {port} is used by another program. Start with: python -m fulato_studio --port 8790")
    except KeyboardInterrupt:
        pass
    finally:
        control.stop()
        studio.stop_previews()
    if wish:
        try:
            wish[0](lambda s: print(f"  {s} ...", flush=True))
        except update.Bad as e:
            update.state["error"] = str(e)
            print(f"  {e}", flush=True)
        sys.exit(update.again([x for x in sys.argv[1:] if x not in ("--open", "--app")]))


if __name__ == "__main__":
    main()
