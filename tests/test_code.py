"""Code as a way to edit: exact changes, search, versions of a scene, and the whole film as one file."""
import json
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from fulato_studio import film_code, scene_code, scenes, studio
from fulato_studio.accounts import Problem

PAGE = """<!doctype html>
<html lang="en"><head>
<style>
  h1 { color: #ff0000 }
  h2 { color: #ff0000 }
</style></head>
<body><div id="root" data-composition-id="main" data-start="0" data-duration="4" data-width="1920" data-height="1080">
  <div class="card">
    <h1 id="a">One</h1>
  </div>
</div></body></html>"""


class SceneCode(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="fulato-code-"))
        self.addCleanup(shutil.rmtree, self.dir, True)
        for p in (mock.patch.object(scenes, "SCENES", self.dir / "s"), mock.patch.object(scene_code, "OLD", self.dir / "v"), mock.patch.object(scenes, "check", lambda sid: {"next": "ok"}), mock.patch.dict(scene_code._last, clear=True)):
            p.start()
            self.addCleanup(p.stop)
        self.sid = scenes.write({"name": "One", "files": {"index.html": PAGE, "style.css": "a{}\n"}}, "test")["scene"]

    def edit(self, who="AI", **a):
        return scenes.write(a, who, self.sid)

    def page(self, name="index.html"):
        return scene_code.texts(self.dir / "s" / self.sid)[name]

    def test_edits_say_where_they_do_not_fit(self):
        with self.assertRaisesRegex(Problem, r"2 times, at the lines \d+, \d+"):
            self.edit(edits=[{"old": "color: #ff0000", "new": "color: #00ff00"}])
        with self.assertRaisesRegex(Problem, r"similar place:\n(.*\n)*.*<h1 id=\"a\">One</h1>"):
            self.edit(edits=[{"old": '<h1 id="a">Ome</h1>', "new": "x"}])
        self.assertIn("#ff0000", self.page())
        self.assertIn("+  h1 { color: #00ff00 }", self.edit(edits=[{"old": "color: #ff0000", "new": "color: #00ff00", "all": True}])["changed"])
        self.assertNotIn("#ff0000", self.page())

    def test_other_spaces_at_the_start_of_lines_still_fit(self):
        self.edit(edits=[{"old": '<div class="card">\n  <h1 id="a">One</h1>\n</div>', "new": '<div class="card">\n  <h1 id="a">Two</h1>\n  <p>More</p>\n</div>'}])
        self.assertIn('  <div class="card">\n    <h1 id="a">Two</h1>\n    <p>More</p>\n  </div>', self.page())

    def test_lines_mean_the_file_as_it_was_read(self):
        t = "\n".join(f"/* {i} */" for i in range(1, 7))
        self.edit(files={"style.css": t})
        self.edit(edits=[{"path": "style.css", "lines": [2, 3], "new": "two\nand\nthree"}, {"path": "style.css", "lines": [5], "new": ""}, {"path": "style.css", "after": 6, "new": "end"}])
        self.assertEqual(self.page("style.css"), "/* 1 */\ntwo\nand\nthree\n/* 4 */\n/* 6 */\nend")
        for bad in ([{"lines": [2, 99], "new": "x"}], [{"lines": [2, 4], "new": "x"}, {"lines": [3], "new": "y"}], [{"lines": ["a"], "new": "x"}]):
            with self.assertRaises(Problem):
                self.edit(edits=[{"path": "style.css", **e} for e in bad])

    def test_patch(self):
        self.edit(patch='--- a/index.html\n+++ b/index.html\n@@ -90,3 +90,4 @@\n   <div class="card">\n-    <h1 id="a">One</h1>\n+    <h1 id="a">Two</h1>\n+    <p>New</p>\n   </div>\n--- a/style.css\n+++ b/style.css\n@@ -1 +1 @@\n-a{}\n+b{}\n')
        self.assertIn('    <h1 id="a">Two</h1>\n    <p>New</p>\n  </div>', self.page())
        self.assertEqual(self.page("style.css"), "b{}\n")

    def test_search_and_replace_in_all_files(self):
        self.edit(files={"style.css": "h3 { color: #FF0000 }\n"})
        l = scene_code.search(scene_code.texts(self.dir / "s" / self.sid), "#ff0000")
        self.assertEqual(sorted({x["file"] for x in l}), ["index.html", "style.css"])
        self.assertEqual(scene_code.replace(self.sid, r"h(\d) \{", "h$1, .big {", "You", regex=True), {"count": 3, "files": ["index.html", "style.css"]})
        self.assertIn("h3, .big {", self.page("style.css"))
        with self.assertRaises(Problem):
            scene_code.search({}, "(", regex=True)

    def test_versions(self):
        self.edit(files={"style.css": "one\n"})
        self.edit(files={"style.css": "two\n", "more.css": "x\n"})  # the same hand a moment later: one version
        self.edit(who="You", files={"style.css": "three\n"})
        l = scene_code.versions(self.sid)
        self.assertEqual([(v["who"], v["files"]) for v in l], [("You", ["style.css"]), ("AI", ["more.css", "style.css"])])
        self.assertIn("-a{}\n+three", scene_code.compare(self.sid, l[1]["id"])["diff"])
        scene_code.back(self.sid, l[1]["id"], "You")
        self.assertEqual(self.page("style.css"), "a{}\n")
        self.assertNotIn("more.css", scene_code.texts(self.dir / "s" / self.sid))
        scene_code.back(self.sid, scene_code.versions(self.sid)[0]["id"], "You")  # taken back again
        self.assertEqual(self.page("style.css"), "three\n")
        scenes.remove(self.sid)
        self.assertFalse((self.dir / "v" / self.sid).exists())


class FilmCode(unittest.TestCase):
    def setUp(self):
        self.m = {"aaaa": {"name": "Beach.mp4", "kind": "video", "duration": 20.0, "has_audio": True}, "bbbb": {"name": "Song.mp3", "kind": "audio", "duration": 60.0}}
        p = mock.patch.object(studio, "media", lambda: self.m)
        p.start()
        self.addCleanup(p.stop)
        self.pr = {"id": "p1", "name": "Film", "bg": "#000000", "clips": studio._clean_clips([{"id": "c1", "media": "aaaa", "in": 2, "out": 6, "speed": 2}, {"id": "c2", "media": "aaaa", "in": 0, "out": 5, "trans": {"kind": "fade", "dur": 0.6}}], self.m),
                   "texts": studio._clean_texts({"texts": [{"id": "t1", "text": "Hello", "start": 1, "dur": 2, "color": "#ff0000"}]}, self.m), "overlays": [], "marks": [{"id": "m1", "t": 1.0, "name": "", "color": "#f5b301", "note": ""}],
                   "audio": studio._clean_audio({"audio": [{"id": "s1", "media": "bbbb", "start": 0, "volume": 0.3}]}, self.m), "adjust": studio._clean_adjust({"adjust": [{"id": "a1", "start": 0, "dur": 2}]}, self.m), "tracks": studio._tracks({"T": {"hide": True}})}

    def test_there_and_back_is_the_same_film(self):
        t = film_code.write(self.pr)
        self.assertLess(len(t), 1600, t)
        q = json.loads(json.dumps(self.pr))
        self.assertEqual(film_code.read(q, t), ([], []))
        self.assertEqual(q, self.pr)

    def test_long_numbers_are_short_in_the_code_and_stay_whole_in_the_film(self):
        self.pr["texts"][0]["y"] = 0.17500000000000002
        t = film_code.write(self.pr)
        self.assertIn('"y": 0.175', t)
        self.assertNotIn("0000000", t)
        self.assertEqual(film_code.read(self.pr, t), ([], []))
        self.assertEqual(self.pr["texts"][0]["y"], 0.17500000000000002)

    def test_change(self):
        ids, said = film_code.change(self.pr, {"edits": [{"old": '"text": "Hello"', "new": '"text": "Bye", "size": 999'}, {"old": '"texts": [', "new": '"texts": [\n    { "text": "New", "start": 4, "dur": 1 },'}]})
        self.assertEqual([x["text"] for x in self.pr["texts"]], ["New", "Bye"])
        self.assertEqual(len(ids), 2)
        self.assertEqual(said, ["Text 2: size 999 became 400."])
        d = json.loads(film_code.write(self.pr))
        d["clips"].append({"file": "Beach.mp4", "in": 1, "out": 3, "wings": 2})
        ids, said = film_code.read(self.pr, json.dumps({"clips": d["clips"]}))
        self.assertEqual(len(self.pr["clips"]), 3)
        self.assertEqual(len(self.pr["texts"]), 2)  # not named: it stays
        self.assertIn("wings", said[0])

    def test_mistakes_have_a_place(self):
        for text, why in (('{\n"clips": [\n{}\n{}\n]}', "Line 4"), ('{"clip": []}', "not a part"), ('{"clips": [{"file": "Gone.mp4"}]}', "Clip 1.*not in Media"), ('{"clips": [{"media": "bbbb"}]}', "does not fit"),
                          ('{"texts": [{"id": "x", "text": "a"}, {"id": "x", "text": "b"}]}', "twice"), ('{"texts": [{"start": 1}]}', "no “text”"), ('{"clips": 3}', "a list"), ('{"clips": [{"media": "aaaa", "ca": {"in": ["x"]}}]}', "wrong form")):
            was = json.dumps(self.pr)
            with self.assertRaisesRegex(Problem, why, msg=text):
                film_code.read(self.pr, text)
            self.assertEqual(json.dumps(self.pr), was)


if __name__ == "__main__":
    unittest.main()
