"""A headless browser, steered through the Chrome DevTools Protocol. Nothing is installed for it but a WebSocket package.

One Browser is one process; each Page is one tab. Every browser is started with a profile of its own in a temporary folder and
ends with `close()`, with the program, or when the program is ended by force (sandbox.end_with_us)."""
from __future__ import annotations

import atexit
import base64
import itertools
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
import weakref
from pathlib import Path

NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
ROOT = Path(__file__).resolve().parents[2]
EXE = {"win32": ("chrome-headless-shell.exe", "chrome.exe"), "darwin": ("chrome-headless-shell", "Google Chrome for Testing")}.get(sys.platform, ("chrome-headless-shell", "chrome"))
_all: "weakref.WeakSet[Browser]" = weakref.WeakSet()


class BrowserError(RuntimeError):
    pass


class NoAnswer(BrowserError):
    """The browser runs, but one page of it stands still. On Linux about one browser in 300 never gives its first picture; asking that page again does not help, a new browser does."""


def _version(p: Path) -> tuple:
    for part in reversed(p.parts):
        n = part.split("-")[-1].split(".")
        if len(n) == 4 and all(x.isdigit() for x in n):
            return tuple(map(int, n))
    return ()


def find() -> str:
    """The browser to draw with: the one in the settings, the studio's own copy, or a Chrome, Edge or Chromium of this computer."""
    own = os.environ.get("FULATO_BROWSER", "")
    if own and Path(own).is_file():
        return own
    for base in (ROOT / "tools" / "browser", Path.home() / ".cache" / "fulato-studio" / "browser", Path.home() / ".cache" / "puppeteer"):
        for name in EXE:
            got = [p for p in base.rglob(name) if p.is_file()] if base.is_dir() else []
            if got:
                return str(max(got, key=_version))
    if os.name == "nt":
        env = [os.environ.get(k) for k in ("ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA")]
        places = [Path(e) / x for x in (r"Google\Chrome\Application\chrome.exe", r"Microsoft\Edge\Application\msedge.exe") for e in env if e]
    elif sys.platform == "darwin":
        places = [Path(f"/Applications/{n}.app/Contents/MacOS/{n}") for n in ("Google Chrome", "Microsoft Edge", "Chromium")]
    else:  # Edge for Linux does not start this way
        places = [Path(x) for n in ("google-chrome", "google-chrome-stable", "chromium", "chromium-browser") if (x := shutil.which(n))]
    hit = next((str(p) for p in places if p.is_file()), "")
    if not hit:
        raise BrowserError("No browser to draw with was found. Run the setup again, or install Google Chrome.")
    return hit


def _sweep() -> None:
    """Profiles of browsers that were ended by force more than an hour ago."""
    for d in Path(tempfile.gettempdir()).glob("fulato-browser-*"):
        try:
            log = d / "stderr.log"
            if time.time() - max([x.stat().st_mtime for x in (d, log) if x.exists()], default=time.time()) > 3600:  # another program may have just removed it
                log.unlink(missing_ok=True)  # refused by Windows while that browser still runs
                shutil.rmtree(d, ignore_errors=True)
        except OSError:
            pass


_card: list = [None]  # Linux: whether the browser can draw with the graphics card; None = not looked yet


class Browser:
    def __init__(self, gpu: bool = True):
        gpu = gpu and _card[0] is not False
        if not _all and os.name == "nt":
            _sweep()
        self.dir = Path(tempfile.mkdtemp(prefix="fulato-browser-"))
        exe = find()
        args = [exe, "--remote-debugging-port=0", f"--user-data-dir={self.dir}", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-background-networking", "--disable-sync",
                "--disable-component-update", "--disable-default-apps", "--mute-audio", "--hide-scrollbars", "--force-color-profile=srgb", "--font-render-hinting=none", "--disable-lcd-text", "--disable-background-timer-throttling",
                "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "--disable-features=Translate,MediaRouter,OptimizationHints,PaintHolding,CalculateNativeWinOcclusion",
                "--autoplay-policy=no-user-gesture-required", "--ignore-gpu-blocklist", "--disable-ipc-flooding-protection"]
        # never --run-all-compositor-stages-before-draw: with it all pages of a Chrome or Edge stand still now and then
        if "headless-shell" not in exe:
            args.append("--headless=new")
        args += (["--use-angle=d3d11"] if os.name == "nt" else ["--use-angle=metal"] if sys.platform == "darwin" else ["--use-angle=gl-egl"]) if gpu else ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
        if sys.platform.startswith("linux") and hasattr(os, "geteuid") and os.geteuid() == 0:
            args.append("--no-sandbox")  # Chrome refuses to start for root with it
        self._err = open(self.dir / "stderr.log", "w", encoding="utf-8", errors="ignore")
        self.proc = subprocess.Popen([*args, "about:blank"], stdout=subprocess.DEVNULL, stderr=self._err, stdin=subprocess.DEVNULL, creationflags=NO_WINDOW, **({} if os.name == "nt" else {"start_new_session": True}))
        try:
            from .. import sandbox
            sandbox.end_with_us(self.proc)
        except Exception:
            pass
        self._ids, self._wait, self._events, self._send = itertools.count(1), {}, {}, threading.Lock()
        self.dead = self.stuck = False  # stuck: one of its pages gave no picture, so no new work goes to it
        self.users = 0  # of the browser that stays open (stills.py)
        _all.add(self)
        try:
            self.ws = self._connect()
        except BaseException:
            self.close()
            raise
        threading.Thread(target=self._read, daemon=True, name="browser").start()
        if gpu and _card[0] is None and sys.platform.startswith("linux"):
            # some drivers give the browser no WebGL at all, and pictures with a look would stay empty: then the processor draws
            pg = Page(self, 64, 64)
            try:
                _card[0] = bool(pg.run("!!document.createElement('canvas').getContext('webgl2')"))
            finally:
                pg.close()
            if not _card[0]:
                self.close()
                self.__init__(False)

    def _connect(self):
        from websockets.sync.client import connect
        port, end = self.dir / "DevToolsActivePort", time.time() + 30
        while time.time() < end:
            if self.proc.poll() is not None:
                break
            try:
                l = port.read_text(encoding="utf-8").split("\n")
                if len(l) > 1 and l[1].strip():
                    return connect(f"ws://127.0.0.1:{int(l[0])}{l[1].strip()}", max_size=None, compression=None, open_timeout=20)
            except (OSError, ValueError):
                pass
            time.sleep(0.03)
        self._err.flush()
        said = (self.dir / "stderr.log").read_text(encoding="utf-8", errors="ignore").strip()
        if "No usable sandbox" in said or "shared libraries" in said:
            raise BrowserError("The browser that draws the films can't start on this Linux yet. Run ./install.sh in the studio's folder: it says which command is missing.")
        raise BrowserError("The browser did not start. " + said[-300:])

    def _read(self) -> None:
        try:
            for raw in self.ws:
                m = json.loads(raw)
                if "id" in m:
                    if w := self._wait.pop(m["id"], None):
                        w[1] = m
                        w[0].set()
                elif f := self._events.get((m.get("sessionId", ""), m.get("method"))):
                    f(m.get("params") or {})
        except Exception:
            pass
        self.dead = True
        for w in list(self._wait.values()):
            w[0].set()

    def call(self, method: str, params: dict | None = None, session: str = "", timeout: float = 60) -> dict:
        if self.dead:
            raise BrowserError("The browser has ended.")
        i, w = next(self._ids), [threading.Event(), None]
        self._wait[i] = w
        with self._send:
            self.ws.send(json.dumps({"id": i, "method": method, "params": params or {}, **({"sessionId": session} if session else {})}))
        if not w[0].wait(timeout):
            self._wait.pop(i, None)
            raise NoAnswer(f"The browser did not answer in time ({method}).")
        if w[1] is None:
            raise BrowserError("The browser ended while it was drawing.")
        if "error" in w[1]:
            raise BrowserError(f"{method}: {w[1]['error'].get('message', '')[:300]}")
        return w[1]["result"]

    def on(self, session: str, method: str, f) -> None:
        self._events[(session, method)] = f

    def close(self) -> None:
        self.dead = True
        try:
            self.ws.close()
        except Exception:
            pass
        kill(self.proc)
        try:
            self._err.close()
        except OSError:
            pass
        for _ in range(20):
            shutil.rmtree(self.dir, ignore_errors=True)
            if not self.dir.exists():
                break
            time.sleep(0.05)

    __enter__ = lambda self: self  # noqa: E731

    def __exit__(self, *_):
        self.close()


def kill(p: subprocess.Popen) -> None:
    """Ends a program that we started, with everything it started itself."""
    if p.poll() is not None:
        return
    try:
        if os.name == "nt":
            subprocess.run(["taskkill", "/PID", str(p.pid), "/T", "/F"], capture_output=True, creationflags=NO_WINDOW, timeout=20)
        else:
            os.killpg(p.pid, 9)
    except (OSError, subprocess.TimeoutExpired):
        pass
    try:
        p.kill()
        p.wait(10)
    except (OSError, subprocess.TimeoutExpired):
        pass


@atexit.register
def close_all() -> None:
    for b in list(_all):
        if not b.dead or b.proc.poll() is None:
            b.close()


class Page:
    """One tab with a fixed size. `clear` leaves out the page's own background, for pictures that go over a film."""

    def __init__(self, browser: Browser, w: int, h: int, scale: float = 1, clear: bool = False, scripts: tuple = (), first: float = 60):
        self.b, self.w, self.h, self.errors = browser, w, h, []
        self.wait = first  # seconds for the first picture
        # A window of its own: a tab behind another one is hidden for Chrome and Edge, and a hidden page never finishes its pictures.
        # Never a small one: such windows stand still. The page gets its own size below.
        self.target = browser.call("Target.createTarget", {"url": "about:blank", "width": max(w, 1280), "height": max(h, 720), "newWindow": True})["targetId"]
        self.s = browser.call("Target.attachToTarget", {"targetId": self.target, "flatten": True})["sessionId"]
        browser.on(self.s, "Runtime.exceptionThrown", lambda p: self.errors.append(_said(p.get("exceptionDetails") or {})))
        browser.on(self.s, "Runtime.consoleAPICalled", lambda p: self.errors.append(" ".join(str(a.get("value", a.get("description", ""))) for a in p.get("args", []))[:500]) if p.get("type") == "error" else None)
        self.call("Page.enable")
        self.call("Runtime.enable")
        self.call("Emulation.setDeviceMetricsOverride", {"width": w, "height": h, "deviceScaleFactor": scale, "mobile": False})
        if clear:
            self.call("Emulation.setDefaultBackgroundColorOverride", {"color": {"r": 0, "g": 0, "b": 0, "a": 0}})
        for s in scripts:
            self.call("Page.addScriptToEvaluateOnNewDocument", {"source": s})

    def call(self, method: str, params: dict | None = None, timeout: float = 60) -> dict:
        return self.b.call(method, params, self.s, timeout)

    def open(self, url: str, timeout: float = 60) -> None:
        done = threading.Event()
        self.b.on(self.s, "Page.loadEventFired", lambda _: done.set())
        r = self.call("Page.navigate", {"url": url}, timeout)
        if r.get("errorText"):
            raise BrowserError(f"The page could not be opened: {r['errorText']}")
        if not done.wait(timeout):
            raise BrowserError("The page did not finish loading in time.")

    def run(self, js: str, timeout: float = 60):
        """The value of an expression in the page; a promise is waited for."""
        r = self.call("Runtime.evaluate", {"expression": js, "awaitPromise": True, "returnByValue": True}, timeout)
        if r.get("exceptionDetails"):
            raise BrowserError(_said(r["exceptionDetails"]))
        return r["result"].get("value")

    def shot(self, kind: str = "png", quality: int = 100, box: tuple | None = None) -> bytes:
        p: dict = {"format": kind, "optimizeForSpeed": True, "captureBeyondViewport": False, "fromSurface": True}
        if kind != "png":
            p["quality"] = quality
        if box:
            x, y, w, h = box
            p["clip"] = {"x": x, "y": y, "width": w, "height": h, "scale": 1}
        try:
            raw = self.call("Page.captureScreenshot", p, self.wait)["data"]
        except NoAnswer:
            self.b.stuck = True
            raise
        self.wait = 60
        return base64.b64decode(raw)

    def close(self) -> None:
        try:
            self.b.call("Target.closeTarget", {"targetId": self.target}, timeout=5)
        except BrowserError:
            pass


def _said(d: dict) -> str:
    x = d.get("exception") or {}
    return str(x.get("description") or x.get("value") or d.get("text") or "error")[:600]


def file_url(p: Path) -> str:
    return "file:///" + urllib.parse.quote(str(Path(p).resolve()).replace("\\", "/").lstrip("/"))
