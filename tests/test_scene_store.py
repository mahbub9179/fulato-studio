"""A scene that looks the same is never drawn twice: known by its content, also after a change and back, under another name and in another scene."""
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from fulato_studio import scene_link, scenes, studio
from fulato_studio.engine import render

PAGE = '<!doctype html><html><head></head><body><div id="r" data-composition-id="main" data-width="640" data-height="360" data-duration="2" data-fps="30"><h1>One</h1></div></body></html>'


class Store(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(self.tmp.cleanup)
        d, self.drawn = Path(self.tmp.name), []

        def draw(folder, out, m, quality):
            self.drawn.append(quality)
            out.write_bytes(f"film {len(self.drawn)}".encode())

        def add(f, uid=""):
            mid = f"m{len(self.media)}"
            self.media[mid] = {"path": str(f), "duration": 2.0, "kind": "video"}
            return {"id": mid, **self.media[mid]}
        self.media = {}
        for o, k, v in ((scenes, "SCENES", d / "scenes"), (scenes, "SHOTS", d / "shots"), (scenes, "_draw", draw), (studio, "add_media", add), (studio, "media", lambda *a, **k: self.media),
                        (studio, "media_path", lambda i, *a, **k: Path(self.media[i]["path"]))):
            p = mock.patch.object(o, k, v)
            p.start()
            self.addCleanup(p.stop)

    def make(self, page=PAGE, name="T", **k):
        return scenes.write({"name": name, "files": {"index.html": page}, **k}, "T", look=False)["scene"]

    def change(self, sid, a, b):
        f = scenes.SCENES / sid / "index.html"
        f.write_text(f.read_text(encoding="utf-8").replace(a, b), encoding="utf-8")

    def text(self, m):
        return Path(self.media[m["media"]]["path"]).read_text()

    def test_changed_and_changed_back(self):
        sid = self.make()
        a = scenes.render(sid)
        self.assertEqual(scenes.render(sid)["media"], a["media"])
        self.change(sid, "One", "Two")
        b = scenes.render(sid)
        self.assertEqual((len(self.drawn), self.text(b)), (2, "film 2"))
        self.change(sid, "Two", "One")
        c = scenes.render(sid)
        self.assertEqual((len(self.drawn), self.text(c)), (2, "film 1"))
        self.assertIn(b["media"], c["was"])  # projects that show the version before get the new one
        self.assertFalse(scene_link.of([c["media"]])[c["media"]]["stale"])

    def test_a_film_that_never_came_into_the_project_does_not_cut_the_scene_off(self):
        """The page was closed while a new film was made: the clip still shows the one before, and must go on following the scene."""
        sid = self.make()
        a = scenes.render(sid)["media"]
        for x in ("Two", "Three"):
            self.change(sid, "<h1>", f"<h1>{x} ")
            m = scenes.render(sid)
        i = scene_link.of([a])[a]
        self.assertEqual((i["newest"], i["stale"]), (True, True))
        self.assertFalse(scene_link.of([a, m["media"]])[a]["newest"])
        pr, app = {"overlays": [{"id": "o1", "media": a, "in": 0, "dur": 2.0}]}, mock.Mock()
        with mock.patch.object(studio, "get", lambda *_: pr), mock.patch("fulato_studio.ai_tools._change", lambda app, who, pid, name, f: (pr, f(pr))):
            self.assertEqual(scene_link.fresh(app, {}, sid, "p")["ids"], ["o1"])
        self.assertEqual(pr["overlays"][0]["media"], m["media"])

    def test_what_the_picture_depends_on(self):
        sid = self.make()
        scenes.render(sid)
        other = self.make(name="Another scene")
        m = scenes.render(other)  # the same code in another scene: its own file in Media, drawn once
        self.assertEqual(len(self.drawn), 1)
        self.assertNotEqual(m["media"], scenes.get(sid)["media"])
        scenes.render(sid, "delivery")
        self.assertEqual(self.drawn, ["looks", "delivery"])
        for n, (a, b) in enumerate((('data-fps="30"', 'data-fps="60"'), ('data-width="640"', 'data-width="960"'), ('data-duration="2"', 'data-duration="3"')), 3):
            self.change(sid, a, b)
            scenes.render(sid)
            self.assertEqual(len(self.drawn), n, b)

    def test_a_long_file_is_known_by_what_is_in_it(self):
        sid = self.make()
        f = scenes.SCENES / sid / "assets" / "film.mp4"
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_bytes(b"a" * 5_000_000)
        m = scenes.render(sid)
        self.assertFalse(scene_link.of([m["media"]])[m["media"]]["stale"])
        f.unlink()
        f.write_bytes(b"a" * 2_500_000 + b"b" + b"a" * 2_499_999)  # the same size
        self.assertTrue(scene_link.of([m["media"]])[m["media"]]["stale"])
        scenes.render(sid)
        self.assertEqual(len(self.drawn), 2)

    def test_a_film_made_before_this_version_is_still_the_newest(self):
        sid = self.make()
        f = scenes.SCENES / sid / "assets" / "film.mp4"
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_bytes(b"a" * 5_000_000)
        m = scenes.render(sid)
        scenes._save({**m, "state": scenes._state(scenes.SCENES / sid, m, True) + "-looks"})
        self.assertFalse(scene_link.of([m["media"]])[m["media"]]["stale"])
        self.assertEqual(scenes.render(sid)["media"], m["media"])
        self.assertEqual(len(self.drawn), 1)

    def test_a_deleted_or_empty_file_is_drawn_again(self):
        sid = self.make()
        Path(self.media[scenes.render(sid)["media"]]["path"]).unlink()
        self.assertEqual(self.text(scenes.render(sid)), "film 2")
        (scenes.SHOTS / "kept.json").write_text("not a list")
        self.change(sid, "One", "Two")
        scenes.render(sid)
        self.assertEqual(len(self.drawn), 3)

    def test_versions_with_the_same_values(self):
        page = PAGE.replace('data-fps="30"', 'data-fps="30" data-composition-variables=\'[{"id":"word","type":"string","default":"One"}]\'')
        sid = self.make(page)
        a = scenes.version(sid, "a", {"word": "Hello"})
        b = scenes.version(sid, "b", {"word": "Hello"})
        scenes.version(sid, "c", {"word": "Bye"})
        self.assertEqual(len(self.drawn), 2)
        self.assertNotEqual(a["path"], b["path"])


class Workers(unittest.TestCase):
    def test_how_many(self):
        for cores, gpu, n in ((16, True, 8), (32, True, 8), (8, True, 4), (4, True, 2), (2, True, 1), (16, False, 5), (4, False, 1)):
            with mock.patch.object(render.os, "cpu_count", lambda c=cores: c):
                self.assertEqual(render.many(gpu), n)


if __name__ == "__main__":
    unittest.main()
