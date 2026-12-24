"""The fulato command: scenes in folders, tables, and projects, without the editor."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PAGE = """<!doctype html><html><head><script src="assets/lib/motion.js"></script><style>body{margin:0;background:#246}h1{position:absolute;left:60px;top:60px;font:40px sans-serif;color:#fff}</style></head>
<body><div data-composition-id="main" data-width="320" data-height="240" data-duration="1" style="position:relative;width:320px;height:240px"><h1 id="t">Hello</h1><h1 style="top:140px">{{city}}</h1></div>
<script>const tl = motion.timeline({ paused: true }); tl.from("#t", { x: 20, duration: 0.5 }); window.__timelines = { main: tl }</script></body></html>"""


class Command(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d = Path(tempfile.mkdtemp(prefix="fulato-cli-"))
        cls.env = {**os.environ, "FULATO_STUDIO_DATA": str(cls.d / "data"), "FULATO_STUDIO_OUT": str(cls.d / "out"), "PYTHONPATH": str(ROOT), "PYTHONUTF8": "1"}
        (cls.d / "scene").mkdir()
        (cls.d / "scene/index.html").write_text(PAGE, encoding="utf-8")

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.d, ignore_errors=True)

    def run_it(self, *a):
        return subprocess.run([sys.executable, "-m", "fulato_studio", *map(str, a)], cwd=self.d, env=self.env, capture_output=True, text=True, encoding="utf-8", timeout=120)

    def test_lint_and_its_answer(self):
        r = self.run_it("lint", "scene", "--json")
        self.assertEqual((r.returncode, json.loads(r.stdout)["error"]), (0, 0), r.stdout + r.stderr)
        shutil.copytree(self.d / "scene", self.d / "bad")
        (self.d / "bad/index.html").write_text(PAGE.replace('from("#t"', 'from("#x"'), encoding="utf-8")
        r = self.run_it("lint", "bad", "--quick")
        self.assertEqual(r.returncode, 1)
        self.assertIn("bad/index.html:3: error missing-id", r.stdout)

    def test_render_keeps_the_folder_and_older_films(self):
        before = sorted(p.name for p in (self.d / "scene").rglob("*"))
        for want in ("a.mp4", "a-v2.mp4"):
            r = self.run_it("render", "scene", "-o", "a.mp4", "-q", "draft", "--json")
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertEqual(Path(json.loads(r.stdout)["file"]).name, want)
        self.assertEqual(sorted(p.name for p in (self.d / "scene").rglob("*")), before)
        self.assertFalse([p for p in self.d.iterdir() if ".part" in p.name])

    def test_batch(self):
        (self.d / "t.csv").write_text("file,Hello,city\none,Good day,Dhaka\ntwo,Bye,Rome & Oslo\n", encoding="utf-8")
        r = self.run_it("batch", "scene", "--data", "t.csv", "--out-dir", "films", "-q", "draft", "--json")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(sorted(p.name for p in (self.d / "films").iterdir()), ["one.mp4", "two.mp4"])
        (self.d / "t2.json").write_text('[{"nothing": "x"}]', encoding="utf-8")
        r = self.run_it("batch", "scene", "--data", "t2.json", "--out-dir", "none")
        self.assertEqual(r.returncode, 1)
        self.assertIn("takes the column “nothing”", r.stderr)

    def test_what_is_not_there(self):
        r = self.run_it("render", "nowhere")
        self.assertEqual(r.returncode, 2)
        self.assertIn("fulato list", r.stderr)


class Rows(unittest.TestCase):
    def test_a_row_in_a_scene(self):
        from fulato_studio import cli
        with cli.workplace() as d:
            (d / "index.html").write_text(PAGE, encoding="utf-8")
            cli.scene_row(d, {"Hello": "A < B", "city": "Rome & Oslo", "#fff": "#ff0000"})
            t = (d / "index.html").read_text(encoding="utf-8")
        for x in ("A &lt; B", "Rome &amp; Oslo", "color:#ff0000"):
            self.assertIn(x, t)

    def test_tables(self):
        from fulato_studio import cli
        with cli.workplace() as d:
            for name, text in (("a.csv", "\ufeffname;city\nx;Rome\n;\n"), ("a.json", '{"rows": [{"name": "x", "values": {"city": "Rome"}}]}')):
                (d / name).write_text(text, encoding="utf-8")
                self.assertEqual(cli.rows(d / name), [{"name": "x", "city": "Rome"}])
            (d / "b.json").write_text("{", encoding="utf-8")
            self.assertRaises(cli.Stop, cli.rows, d / "b.json")

    def test_a_row_in_a_project(self):
        from unittest import mock

        from fulato_studio import cli, studio
        clip = lambda i, a, b: {"id": f"c{i}", "media": "m", "in": a, "out": b, "speed": 1}  # noqa: E731
        pr = {"clips": [clip(1, 0, 4), clip(2, 0, 4)], "texts": [{"id": "t", "text": "In {{City}}", "start": 5, "dur": 2}], "overlays": [], "audio": [], "adjust": [], "marks": []}
        files = {"m": {"kind": "video", "duration": 9, "path": "m", "name": "m"}, "n": {"kind": "video", "duration": 6, "path": "n", "name": "hook"}}
        with mock.patch.object(studio, "media", lambda: files):
            for want, long, at in ((None, 4, 5), ("2", 2, 3), ("all", 6, 7)):
                row = {"city": "Rome", "clip 1": "hook", **({"clip 1 length": want} if want else {})}
                new = cli.project_row(pr, row, Path("."))
                self.assertEqual((new["clips"][0]["media"], new["clips"][0]["out"], new["texts"][0]["start"], new["texts"][0]["text"]), ("n", long, at, "In Rome"))
            self.assertRaises(cli.Stop, cli.project_row, pr, {"clip 3": "hook"}, Path("."))
        self.assertEqual(pr["clips"][0]["media"], "m")


if __name__ == "__main__":
    unittest.main()
