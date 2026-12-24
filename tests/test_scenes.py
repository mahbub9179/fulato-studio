"""Scenes made from code: what may be written where, blocks and their values, and putting a new version into a film."""
import json
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from fulato_studio import scenes, studio
from fulato_studio.accounts import Problem

PAGE = """<!doctype html>
<html lang="en"><head><script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script></head>
<body><div id="root" data-composition-id="main" data-start="0" data-duration="4" data-width="1920" data-height="1080">
<div id="a" data-composition-id="a" data-composition-src="compositions/a.html" data-start="0" data-duration="4"></div>
</div></body></html>"""
BLOCK = """<template><div data-composition-id="a" data-composition-variables='[{"id":"title","type":"string","default":"Old"}]'></div></template>"""


class Scenes(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="fulato-scenes-"))
        self.addCleanup(shutil.rmtree, self.dir, True)
        for p in (mock.patch.object(scenes, "SCENES", self.dir), mock.patch.object(scenes, "check", lambda sid: {"next": "ok"})):
            p.start()
            self.addCleanup(p.stop)

    def make(self, **a):
        return scenes.write({"name": "One", "files": {"index.html": PAGE, "compositions/a.html": BLOCK}, **a}, "test")["scene"]

    def test_page_is_made_safe(self):
        sid = self.make()
        t = (self.dir / sid / "index.html").read_text(encoding="utf-8")
        self.assertIn("Content-Security-Policy", t)
        self.assertNotIn("cdn.jsdelivr.net/npm/gsap", t.replace(scenes.RULE, ""))
        self.assertTrue((self.dir / sid / "assets/lib/gsap.min.js").is_file())
        scenes.write({"files": {"index.html": t}}, "test", sid)  # saved again: still one rule
        self.assertEqual((self.dir / sid / "index.html").read_text(encoding="utf-8").count("Content-Security-Policy"), 1)

    def test_no_file_outside_the_scene(self):
        for bad in ("../x.html", "a/../../x.html", "C:/x.html", "/x.html", "scene.json", "hyperframes.json", "a\\..\\..\\x.html", ".env", "run.exe", "a.html:x"):
            with self.assertRaises(Problem, msg=bad):
                self.make(files={"index.html": PAGE, bad: "x"})
        self.assertEqual(scenes.every(), [])  # nothing half made stays
        self.assertEqual([p.name for p in self.dir.iterdir()], [])

    def test_a_wrong_edit_changes_nothing(self):
        sid = self.make()
        before = (self.dir / sid / "index.html").read_bytes()
        with self.assertRaises(Problem):
            scenes.write({"edits": [{"old": 'data-duration="4" data-width', "new": 'data-duration="9" data-width'}, {"old": "not there", "new": "x"}]}, "test", sid)
        self.assertEqual((self.dir / sid / "index.html").read_bytes(), before)
        scenes.write({"edits": [{"old": 'data-duration="4" data-width', "new": 'data-duration="9" data-width'}]}, "test", sid)
        self.assertEqual(scenes.get(sid)["seconds"], 9)

    def test_values(self):
        sid = self.make()
        scenes.write({"values": {"title": "It's <new> & \"mine\""}}, "test", sid)
        self.assertEqual(scenes.for_page(sid)["blocks"]["a"][0]["value"], "It's <new> & \"mine\"")
        scenes.write({"values": {"a": {"title": "Again"}}}, "test", sid)
        self.assertEqual(scenes.for_page(sid)["blocks"]["a"][0]["value"], "Again")
        with self.assertRaises(Problem):
            scenes.write({"values": {"b": {"title": "x"}}}, "test", sid)

    def test_size_is_needed(self):
        with self.assertRaises(Problem):
            self.make(files={"index.html": "<!doctype html><html><head></head><body><h1>x</h1></body></html>"})

    def test_ids(self):
        for bad in ("", "..", "../..", "zzzzzzzz", "12345678"):
            with self.assertRaises(Problem):
                scenes.read(bad)

    def test_new_version_takes_the_old_place(self):
        media = {"old": {"duration": 4}, "new": {"duration": 6}, "other": {"duration": 9}}
        pr = {"clips": [{"id": "1", "media": "old", "in": 0, "out": 4}, {"id": "2", "media": "old", "in": 1, "out": 3}, {"id": "3", "media": "other", "in": 0, "out": 9}],
              "overlays": [{"id": "4", "media": "old", "in": 0, "dur": 4}]}
        with mock.patch.object(studio, "media", lambda: media):
            ids = scenes.swap(pr, {"media": "new", "was": ["old"]})
        self.assertEqual(ids, ["1", "2", "4"])
        self.assertEqual([(c["media"], c["out"]) for c in pr["clips"]], [("new", 6), ("new", 3), ("other", 9)])  # a whole one grows, a cut one keeps its cut
        self.assertEqual(pr["overlays"][0]["dur"], 6)

    def test_addresses(self):
        for bad in ("file:///C:/Windows/win.ini", "javascript:alert(1)", 'https://a.com/" & calc', "ftp://a.com/x"):
            with mock.patch.object(scenes, "_hf") as hf, self.assertRaises(Problem):
                scenes.capture(bad)
            hf.assert_not_called()

    def test_guides_are_there(self):
        for t in scenes.TOPICS:
            self.assertGreater(len(scenes.guide(t)), 500, t)
        self.assertGreater(len(scenes.styles()), 10)
        with self.assertRaises(Problem):
            scenes.guide("../../x")


class Renderer(unittest.TestCase):
    def test_started_without_a_command_line(self):
        """A “&” in the name of a project or scene must stay a letter: the renderer is never started through cmd.exe."""
        self.assertFalse([x for x in studio.HF_CMD if x.lower().endswith((".cmd", ".bat"))], json.dumps(studio.HF_CMD))


if __name__ == "__main__":
    unittest.main()
