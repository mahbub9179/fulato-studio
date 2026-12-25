"""Opens the editor: in the person's own browser, or in a window of its own without tabs and address bar (Chrome, Edge or Chromium with --app)."""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
import webbrowser
from pathlib import Path


def programs() -> list[str]:
    """The browsers of this computer that can show a page as a program."""
    if os.name == "nt":
        top = [os.environ.get(k) for k in ("ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA")]
        l = [Path(e) / x for x in (r"Google\Chrome\Application\chrome.exe", r"Microsoft\Edge\Application\msedge.exe") for e in top if e]
    elif sys.platform == "darwin":
        l = [d / f"{n}.app/Contents/MacOS/{n}" for n in ("Google Chrome", "Microsoft Edge", "Chromium") for d in (Path("/Applications"), Path.home() / "Applications")]
    else:
        l = [Path(x) for n in ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge") if (x := shutil.which(n))]
    return [str(p) for p in l if p.is_file()]


def show(url: str, own: bool = False) -> bool:
    """True when it opened. own: in a window of its own; without such a browser it opens the usual way."""
    for exe in programs() if own else []:
        try:
            # its messages stay out of our window, and it stays open when the studio stops
            more = {"creationflags": subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP} if os.name == "nt" else {"start_new_session": True}
            subprocess.Popen([exe, f"--app={url}"], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, **more)
            return True
        except OSError:
            continue
    if own:
        print("  No Chrome or Edge was found for a window of its own. The editor opens in your browser.", flush=True)
    return webbrowser.open(url)
