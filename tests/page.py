"""A studio of its own with an empty data folder and a real browser, for the tests of the editor page."""
import io
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.request
from pathlib import Path

import psutil

ROOT = Path(__file__).resolve().parent.parent
QUIET = {"creationflags": 0x08000000} if os.name == "nt" else {}
NO_WEBGL = "(()=>{const g=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(k,...a){return /webgl/.test(k)?null:g.call(this,k,...a)}})()"


def lives(x: psutil.Process) -> bool:
    try:
        return x.is_running() and x.status() != psutil.STATUS_ZOMBIE
    except (psutil.NoSuchProcess, ProcessLookupError):
        return False
    except psutil.AccessDenied:  # Windows says this about a program that is just ending
        return psutil.pid_exists(x.pid)


def left(all_, seconds: float = 20) -> list:
    """The programs of these that still run after a while."""
    end = time.time() + seconds
    while (l := [x for x in all_ if lives(x)]) and time.time() < end:
        time.sleep(0.1)
    return l


class Folder(tempfile.TemporaryDirectory):
    """A folder for a test. Windows keeps a file closed for a moment after its program was ended: then once more, but not for ever, so that a file somebody forgot to close is still found."""

    def cleanup(self):
        end = time.time() + 20
        while True:
            try:
                return super().cleanup()
            except PermissionError:
                if time.time() > end:
                    raise
                time.sleep(0.2)

    def __exit__(self, *_):
        self.cleanup()


@unittest.skipUnless((ROOT / "app" / "dist" / "index.html").is_file(), "the page is not built")
class PageTest(unittest.TestCase):
    """`self.api(path, body)` talks to the studio, `self.film(...)` makes a project, `self.page(pid)` opens it."""

    @classmethod
    def setUpClass(cls):
        cls.dir = Path(tempfile.mkdtemp(prefix="fulato-studio-test-"))
        cls.addClassCleanup(shutil.rmtree, cls.dir, True)
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            cls.port = s.getsockname()[1]
        cls.env = {**os.environ, "FULATO_STUDIO_DATA": str(cls.dir / "data"), "FULATO_STUDIO_OUT": str(cls.dir / "out"), "FULATO_STUDIO_HOME": str(cls.dir / "home"), "PYTHONUTF8": "1", "FULATO_UPDATE_FROM": "http://127.0.0.1:1"}
        cls.p = subprocess.Popen([sys.executable, "-m", "fulato_studio", "--port", str(cls.port)], cwd=ROOT, env=cls.env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, **QUIET)
        cls.addClassCleanup(cls.stop)
        for _ in range(150):
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{cls.port}/api/ping", timeout=1).read()
                break
            except OSError:
                time.sleep(0.2)
        from fulato_studio.engine.browser import Browser
        cls.b = Browser()
        cls.addClassCleanup(cls.b.close)

    @classmethod
    def stop(cls):
        if os.name == "nt":  # a virtual environment starts the real program as a child
            subprocess.run(["taskkill", "/F", "/T", "/PID", str(cls.p.pid)], capture_output=True, **QUIET)
        else:
            cls.p.terminate()
        cls.p.wait(10)

    def api(self, path, body=None, method=None):
        r = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", None if body is None else json.dumps(body).encode(), {"Content-Type": "application/json"}, method=method)
        with urllib.request.urlopen(r, timeout=60) as x:
            return json.loads(x.read())

    def clip(self, name="clip.mp4", look="testsrc2=s=640x360:r=30", seconds=4, sound="sine=frequency=440"):
        """A small film with a sound, brought into the studio; its id."""
        f = self.dir / name
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", look, "-f", "lavfi", "-i", sound, "-t", str(seconds), "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-c:a", "aac", str(f)], check=True, **QUIET)
        return self.api("/api/video/studio/media", {"file": str(f)})["media"]["id"]

    def film(self, clips, **more):
        """A project with these clips on the main track."""
        p = self.api("/api/video/studio/projects", {"name": "Test", "aspect": "16:9"})["project"]
        p["clips"] = [{"id": f"c{i}", "media": c["media"], "in": 0, "out": 4, "speed": 1, "volume": 1, "fit": "cover", **c} for i, c in enumerate(clips)]
        return self.api(f"/api/video/studio/projects/{p['id']}", {**p, **more})["project"]["id"]

    def page(self, pid, *scripts):
        from fulato_studio.engine.browser import Page
        pg = Page(self.b, 1500, 860, scripts=("localStorage.setItem('fulato.pro','1')", *scripts))
        self.addCleanup(pg.close)
        pg.open(f"http://127.0.0.1:{self.port}/?project={pid}")
        self.until(pg, "!!document.querySelector('[data-stage]')")
        return pg

    def until(self, pg, js, seconds=12):
        end = time.time() + seconds * (4 if os.environ.get("CI") else 1)  # the computers of GitHub are slow
        while time.time() < end:
            if v := pg.run(js):
                return v
            time.sleep(0.1)
        self.fail(f"This never came true: {js}")

    def tab(self, pg, name):
        self.assertTrue(pg.run(f"(()=>{{const x=[...document.querySelectorAll('footer [role=tab]')].find(x=>x.textContent.trim()==={json.dumps(name)});x&&x.click();return !!x}})()"), name)

    def light(self, pg, atleast=None, seconds=8):
        """How bright the viewer is on the screen, 0 to 255; waits until it is `atleast` that bright."""
        from PIL import Image, ImageStat
        end = time.time() + seconds * (4 if os.environ.get("CI") else 1)  # the computers of GitHub are slow
        while True:
            box = pg.run("(()=>{const r=document.querySelector('[data-stage]').getBoundingClientRect();return [r.x,r.y,r.width,r.height]})()")
            v = ImageStat.Stat(Image.open(io.BytesIO(pg.shot(box=tuple(box)))).convert("L")).mean[0] if box[2] > 4 else 0
            if atleast is None or v >= atleast or time.time() > end:
                return v
            time.sleep(0.15)
