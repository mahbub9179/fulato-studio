"""The linter: every rule finds its mistake at the right line, and a sound scene gets nothing."""
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from fulato_studio import lint

GOOD = """<!doctype html>
<html><head><script src="assets/lib/motion.js"></script><style>
  body { margin: 0; background: #123; }
  .a { position: absolute; font: 60px sans-serif; color: #fff; }
</style></head>
<body><div data-composition-id="main" data-width="1280" data-height="720" data-duration="3" style="position:relative;width:1280px;height:720px;overflow:hidden">
  <p class="a" id="one" style="left:200px;top:300px">A calm title</p>
  <p class="a" id="l0" style="left:200px;top:420px">And a line</p>
</div>
<script>
  /* "#not-there" is only a comment */
  const tl = gsap.timeline({ paused: true });
  tl.from("#one", { opacity: 0, duration: 0.4 });
  for (let i = 0; i < 1; i++) tl.from("#l" + i, { x: 40, duration: 0.4 }, 0);
  window.__timelines = { main: tl };
</script></body></html>
"""


class Lint(unittest.TestCase):
    def setUp(self):
        self.d = Path(tempfile.mkdtemp(prefix="fulato-lint-"))
        self.addCleanup(shutil.rmtree, self.d, True)
        (self.d / "assets/lib").mkdir(parents=True)
        shutil.copy(Path(lint.__file__).parent / "motion.js", self.d / "assets/lib/motion.js")

    def put(self, text, name="index.html"):
        (self.d / name).parent.mkdir(parents=True, exist_ok=True)
        (self.d / name).write_text(text, encoding="utf-8")

    def rules(self, l):
        return {(x["rule"], x.get("file"), x.get("line")) for x in l}

    def test_code_alone(self):
        self.put(GOOD)
        self.assertEqual(lint.code(self.d), [])
        self.put(GOOD.replace('tl.from("#one"', 'tl.from("#two"').replace("  .a {", "  .b { background: url(assets/gone.png) }\n  .a {").replace('id="l0"', 'id="one"'))
        got = self.rules(lint.code(self.d))
        self.assertIn(("missing-file", "index.html", 4), got)
        self.assertIn(("double-id", "index.html", 9), got)
        self.assertIn(("missing-id", "index.html", 14), got)

    def test_files_that_are_there(self):
        self.put(GOOD.replace("  .a {", "  .b { background: url(assets/a%20b.png) }\n  .c { background: url('data:image/png;base64,AA') }\n  .a {").replace("a%20b", "ab"))
        self.put("x", "assets/ab.png")
        self.assertEqual(lint.code(self.d), [])

    def test_an_id_made_by_code_is_no_mistake(self):
        self.put(GOOD.replace('const tl =', 'const e = document.createElement("i"); e.id = name; const tl =').replace('"#one"', '"#made"'))
        self.assertEqual(lint.code(self.d), [])

    def test_sparse_key_pictures(self):
        self.put(GOOD)
        for name, g in (("slow", 300), ("quick", 30)):
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=d=12:s=160x90:r=30", "-g", str(g), "-keyint_min", str(g), "-sc_threshold", "0", "-c:v", "libx264", "-preset", "ultrafast", str(self.d / f"assets/{name}.mp4")], check=True)
        got = lint.code(self.d)
        self.assertEqual([(x["rule"], x["file"], x["level"]) for x in got], [("sparse-keyframes", "assets/slow.mp4", "note")])

    def test_drawn(self):
        self.put(GOOD)
        self.assertEqual(lint.folder(self.d), [])
        self.put(GOOD.replace("60px sans-serif", '60px "No Such Font At All", sans-serif').replace("left:200px;top:420px", "left:6px;top:420px"))
        got = self.rules(lint.folder(self.d))
        self.assertIn(("missing-font", "index.html", 4), got)
        self.assertIn(("safe-area", "index.html", 8), got)

    def test_an_error_names_its_line(self):
        self.put(GOOD.replace("  const tl =", "  nothing.here();\n  const tl ="))
        got = lint.folder(self.d)
        self.assertIn(("code", "index.html", 12), self.rules(got))
        self.assertFalse([x for x in got if x["what"].startswith("Nothing moves")])

    def test_black(self):
        self.put(GOOD.replace("color: #fff", "color: #fff; visibility: hidden").replace("#123", "#000"))
        self.assertIn("black", {x["rule"] for x in lint.folder(self.d)})

    def test_edges_and_words(self):
        self.assertEqual(lint.edge(200, 200, 800, 300, 1920, 1080), "")
        self.assertIn("edge", lint.edge(10, 200, 800, 300, 1920, 1080))
        self.assertIn("phone", lint.edge(100, 1700, 800, 1800, 1080, 1920))
        self.assertEqual(lint.said([{"level": "error", "rule": "code", "file": "a.html", "line": 3, "what": "Bad."}, {"level": "note", "rule": "soft", "at": 61.5, "what": "Soft."}]), "a.html:3: error code: Bad.\n1:01.50: note soft: Soft.")


if __name__ == "__main__":
    unittest.main()
