"""A scene and its clip: fields in the code, live pictures, and nothing written by hand is lost."""
import json
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

from fulato_studio import scene_link, scenes, studio
from fulato_studio.accounts import Problem

PAGE = """<!doctype html>
<html><head><style>
  /* my own note: keep it */
  .a { color: #ff0000; background:#FFF }
</style></head>
<body><div id="r" data-composition-id="main" data-width="640" data-height="360" data-duration="5" data-fps="30">
  <h1 class="a">Hello &amp; welcome</h1>
  <p>Second line</p>
</div>
<script>const keep = "#ff0000 is not lost"; window.__timelines = {};</script></body></html>
"""
TSX = """import { AbsoluteFill } from "fulato";
const LINES = ["One day", "No setup"];
// a note by hand: don't touch
export default function Scene() {
  return <AbsoluteFill style={{ background: "#101418" }}><h1 style={{ color: "#ffcc00" }}>Launch day</h1>{LINES.map((x) => <p key={x}>{x}</p>)}</AbsoluteFill>;
}
"""


class SceneLink(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(self.tmp.cleanup)
        for name in ("SCENES", "SHOTS"):
            p = mock.patch.object(scenes, name, Path(self.tmp.name) / name.lower())
            p.start()
            self.addCleanup(p.stop)

    def make(self, files, **k) -> str:
        return scenes.write({"name": "T", "files": files, **k}, "T", look=False)["scene"]

    def text(self, sid, name="index.html") -> str:
        return (scenes.SCENES / sid / name).read_text(encoding="utf-8")

    def field(self, sid, value):
        return next(x for x in scene_link.fields(sid)["fields"] if x["value"] == value)

    def test_only_the_letters_of_a_field_change(self):
        sid = self.make({"index.html": PAGE})
        was = self.text(sid)
        f = self.field(sid, "Hello & welcome")
        scene_link.change(sid, {f["id"]: "Good <morning>"}, {f["id"]: f["value"]})
        self.assertEqual(self.text(sid), was.replace("Hello &amp; welcome", "Good &lt;morning&gt;"))
        self.assertTrue(self.field(sid, "Good <morning>"))

    def test_color(self):
        sid = self.make({"index.html": PAGE})
        f = self.field(sid, "#ffffff")
        scene_link.change(sid, {f["id"]: "#123456"}, {f["id"]: "#ffffff"})
        self.assertIn("background:#123456", self.text(sid))
        self.assertIn("my own note: keep it", self.text(sid))
        with self.assertRaises(Problem):
            scene_link.change(sid, {self.field(sid, "#123456")["id"]: "red; } body { display:none"})

    def test_length(self):
        sid = self.make({"index.html": PAGE})
        got = scene_link.change(sid, {"seconds": 8})
        self.assertEqual((got["seconds"], scenes.get(sid)["seconds"]), (8, 8))
        with self.assertRaises(Problem):
            scene_link.change(sid, {"seconds": 0})

    def test_a_change_made_meanwhile_is_not_lost(self):
        sid = self.make({"index.html": PAGE})
        f = self.field(sid, "Second line")
        file = scenes.SCENES / sid / "index.html"
        file.write_text(file.read_text(encoding="utf-8").replace("Second line", "By hand"), encoding="utf-8")
        with self.assertRaises(Problem):
            scene_link.change(sid, {f["id"]: "From the panel"}, {f["id"]: "Second line"})
        self.assertIn("By hand", self.text(sid))

    @unittest.skipUnless(scenes.TOOLS.is_dir(), "the React tools are not installed")
    def test_react(self):
        sid = self.make({"scene.tsx": TSX}, seconds=3)
        for a, b in (("One day", 'Two "days"'), ("Launch day", "Big {day}")):
            f = self.field(sid, a)
            scene_link.change(sid, {f["id"]: b}, {f["id"]: a})
        t = self.text(sid, "scene.tsx")
        self.assertIn(r'["Two \"days\"", "No setup"]', t)
        self.assertIn("// a note by hand: don't touch", t)
        self.assertEqual(scene_link.change(sid, {"seconds": 4})["seconds"], 4)

    def test_a_waiting_change_does_not_forget_the_film(self):
        """A film is finished while a change waits: what the scene knows about its films stays."""
        import threading
        sid = self.make({"index.html": PAGE})
        with scenes._lock(sid):
            t = threading.Thread(target=lambda: scenes.write({"name": "New"}, "T", sid, look=False))
            t.start()
            time.sleep(0.2)
            scenes._save({**scenes.get(sid), "media": "abc", "was": ["old"]})
        t.join(20)
        m = scenes.get(sid)
        self.assertEqual((m["name"], m["media"], m["was"]), ("New", "abc", ["old"]))

    def test_a_scene_can_change_while_its_film_is_made(self):
        import threading
        sid, go, seen = self.make({"index.html": PAGE}), threading.Event(), []

        def draw(folder, out, m, quality):
            go.wait(20)
            seen.append((Path(folder) / "index.html").read_text(encoding="utf-8"))
            out.write_bytes(b"x")
        with mock.patch.object(scenes, "_draw", draw), mock.patch.object(studio, "add_media", lambda f, w: {"id": "m1"}):
            t = threading.Thread(target=scenes.render, args=(sid,))
            t.start()
            time.sleep(0.3)
            t0, f = time.time(), self.field(sid, "Second line")
            scene_link.change(sid, {f["id"]: "Quick"})
            self.assertLess(time.time() - t0, 2)
            go.set()
            t.join(20)
            self.assertIn("Second line", seen[0])
            self.assertIn("Quick", self.text(sid))
            self.assertEqual(scenes.get(sid)["media"], "m1")
            self.assertTrue(scene_link.of(["m1"])["m1"]["stale"])

    def test_a_change_by_hand_is_told(self):
        sid, told = self.make({"index.html": PAGE}), []
        scene_link.watch(sid, lambda kind, **k: told.append((time.time(), kind, k)))
        time.sleep(0.3)
        file = scenes.SCENES / sid / "index.html"
        t0 = time.time()
        file.write_text(PAGE.replace("Second line", "By hand"), encoding="utf-8")
        while not told and time.time() - t0 < 5:
            time.sleep(0.01)
        at, kind, k = told[0]
        self.assertLess(at - t0, 1)
        self.assertEqual((kind, k["scene"], k["rev"]), ("studio_scene", sid, 1))
        import urllib.request
        self.assertIn("By hand", urllib.request.urlopen(k["url"], timeout=5).read().decode())
        scene_link._live[sid]["used"] = 0
        time.sleep(0.3)
        self.assertNotIn(sid, scene_link._live)


if __name__ == "__main__":
    unittest.main()
