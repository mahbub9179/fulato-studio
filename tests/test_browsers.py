"""Films are drawn by whichever browser a computer has. Each one that is installed here has to draw, two pages at once, in the size that was asked for, and to make a whole film."""
import io
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from fulato_studio.engine import browser, render


def installed() -> dict[str, str]:
    """The browser that would be taken, and an ordinary Chrome and Edge beside it."""
    got = {}
    try:
        got["the one the studio takes"] = browser.find()
    except browser.BrowserError:
        pass
    for e in ("ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"):
        for name, x in (("Chrome", r"Google\Chrome\Application\chrome.exe"), ("Edge", r"Microsoft\Edge\Application\msedge.exe")):
            if (p := Path(os.environ.get(e) or "none") / x).is_file():
                got.setdefault(name, str(p))
    for name, app, cmd in (("Chrome", "Google Chrome", "google-chrome"), ("Edge", "Microsoft Edge", "microsoft-edge")):
        mac = Path(f"/Applications/{app}.app/Contents/MacOS/{app}")
        if os.name != "nt" and (p := str(mac) if mac.is_file() else shutil.which(cmd)):
            got.setdefault(name, p)
    return got


@unittest.skipUnless(installed(), "no browser here")
class EveryBrowser(unittest.TestCase):
    def test_two_pages_at_once(self):
        from PIL import Image
        for name, exe in installed().items():
            with self.subTest(name), mock.patch.dict(os.environ, {"FULATO_BROWSER": exe}):
                b = browser.Browser()
                try:
                    pages = [(browser.Page(b, w, h), c) for w, h, c in ((640, 1136, (200, 30, 30)), (1920, 1080, (30, 30, 200)))]
                    for pg, c in pages:
                        pg.open(f"data:text/html,<body style='margin:0;background:rgb{c}'>".replace(" ", "%20"))
                    for pg, _ in pages:
                        self.assertEqual(pg.run("document.visibilityState"), "visible", "a hidden page never finishes its pictures")
                    for pg, c in pages:
                        im = Image.open(io.BytesIO(pg.shot())).convert("RGB")
                        self.assertEqual(im.size, (pg.w, pg.h))
                        self.assertLess(max(abs(a - z) for a, z in zip(im.getpixel((pg.w - 5, pg.h - 5)), c)), 6)
                finally:
                    b.close()

    def test_a_film_with_footage(self):
        """Several pages draw at the same time: footage, a picture and words that move."""
        from PIL import Image
        with tempfile.TemporaryDirectory() as d:
            f = Path(d)
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=640x360:r=30:d=3", "-c:v", "libx264", "-preset", "ultrafast", str(f / "v.mp4")], check=True, creationflags=browser.NO_WINDOW)
            Image.new("RGB", (900, 900), "orange").save(f / "logo.png")
            (f / "index.html").write_text("""<html><body style="margin:0"><div data-composition-id="main" data-start="0" data-duration="3" data-width="1920" data-height="1080" data-fps="30">
<style>@keyframes m{to{transform:translateX(900px)}}h1{position:absolute;top:400px;font-size:200px;animation:m 3s linear both}</style><h1>Film</h1><img src="logo.png">
<video id="v0" src="v.mp4" data-start="0" data-duration="3" data-media-start="0" style="width:640px;height:360px" muted></video></div></body></html>""", encoding="utf-8")
            page = (f / "index.html").read_text(encoding="utf-8")
            for i, (name, exe, w, h) in enumerate((*b, *s) for b in installed().items() for s in ((1920, 1080), (384, 72))):
                (f / "index.html").write_text(page.replace("1920", str(w)).replace("1080", str(h)), encoding="utf-8")
                with self.subTest(name, size=(w, h)), mock.patch.dict(os.environ, {"FULATO_BROWSER": exe}), mock.patch.object(render, "FIRST", 8):
                    job = render.Job(f, f / f"{i}.mp4", fps=30)
                    job.run()
                    n = subprocess.run(["ffprobe", "-v", "error", "-count_frames", "-select_streams", "v", "-show_entries", "stream=nb_read_frames", "-of", "csv=p=0", str(f / f"{i}.mp4")], capture_output=True, text=True, creationflags=browser.NO_WINDOW).stdout
                    self.assertEqual(n.strip().strip(","), "90")
                    self.assertFalse(job.again, "a page gave no picture")


if __name__ == "__main__":
    unittest.main()
