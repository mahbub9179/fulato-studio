"""Films are drawn by whichever browser a computer has. Each one that is installed here has to draw, two pages at once, in the size that was asked for."""
import io
import os
import unittest
from pathlib import Path
from unittest import mock

from fulato_studio.engine import browser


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
                    for pg, c in pages:
                        im = Image.open(io.BytesIO(pg.shot())).convert("RGB")
                        self.assertEqual(im.size, (pg.w, pg.h))
                        self.assertLess(max(abs(a - z) for a, z in zip(im.getpixel((pg.w - 5, pg.h - 5)), c)), 6)
                finally:
                    b.close()


if __name__ == "__main__":
    unittest.main()
