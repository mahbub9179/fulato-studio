"""Work that was not saved when the page or the computer stopped."""
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from fulato_studio import rescue, studio


class Rescue(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        d = Path(tmp.name)
        for m, k, v in ((studio, "PROJECTS", d / "projects"), (studio, "HISTORY", d / "history"), (studio, "RENDERS", d / "renders"), (studio, "DATA", d), (rescue, "HOME", d / "autosave")):
            p = mock.patch.object(m, k, v)
            p.start()
            self.addCleanup(p.stop)
        self.id = studio.create("admin", "Trip", "16:9")["id"]

    def work(self, words="Not saved"):
        return {"name": "Trip", "clips": [], "texts": [{"id": "t1", "text": words, "start": 0, "dur": 3}], "audio": [], "overlays": [], "owner": "someone", "id": "x"}

    def test_kept_found_and_gone_when_saved(self):
        self.assertEqual(rescue.found(self.id, "admin", True), {})
        before = studio._pp(self.id).read_bytes()
        rescue.keep(self.id, "admin", True, self.work())
        self.assertEqual(studio._pp(self.id).read_bytes(), before, "the project itself is not touched")
        x = rescue.found(self.id, "admin", True)
        self.assertEqual((x["project"]["texts"][0]["text"], x["project"]["id"], x["project"]["owner"]), ("Not saved", self.id, "admin"))
        self.assertTrue((rescue.HOME / self.id / "autosave.json").is_file())
        studio.save(self.id, x["project"], "admin", True)
        rescue.done(self.id, "admin", True, {"done": True})
        self.assertEqual(rescue.found(self.id, "admin", True), {})
        self.assertEqual(studio.get(self.id, "admin", True)["texts"][0]["text"], "Not saved")

    def test_a_no_loses_nothing(self):
        rescue.keep(self.id, "admin", True, self.work())
        rescue.done(self.id, "admin", True, {"done": True, "version": True})
        v = studio.history(self.id, "admin", True)
        self.assertEqual([(x["label"], x["texts"]) for x in v], [("Not saved, and not recovered", 1)])
        back = studio.history_get(self.id, v[0]["id"], "admin", True)
        self.assertEqual((back["texts"][0]["text"], back["owner"]), ("Not saved", "admin"))

    def test_only_for_the_person_it_belongs_to(self):
        rescue.keep(self.id, "admin", True, self.work())
        for f in (lambda: rescue.found(self.id, "guest", False), lambda: rescue.keep(self.id, "guest", False, self.work()), lambda: rescue.done(self.id, "guest", False, {})):
            self.assertRaises(studio.Problem, f)
        self.assertEqual(rescue.found(self.id, "other", True), {})

    def test_junk_and_damage(self):
        self.assertRaises(studio.Problem, rescue.keep, self.id, "admin", True, {"clips": "x"})
        with mock.patch.object(rescue, "MOST", 50):
            self.assertRaises(studio.Problem, rescue.keep, self.id, "admin", True, self.work())
        rescue.keep(self.id, "admin", True, self.work())
        (rescue.HOME / self.id / "autosave.json").write_text('{"at": 1, "proj', encoding="utf-8")
        self.assertEqual(rescue.found(self.id, "admin", True), {})

    def test_gone_with_the_project(self):
        rescue.keep(self.id, "admin", True, self.work())
        studio.delete(self.id, "admin", True)
        self.assertFalse((rescue.HOME / self.id).exists())

    def test_a_save_that_stops_half_way_leaves_the_old_file(self):
        f = studio._pp(self.id)
        good = json.loads(f.read_text(encoding="utf-8"))
        with mock.patch.object(studio.os, "fsync", side_effect=OSError("no power")):
            self.assertRaises(OSError, studio._write, f, {"a": 1})
        self.assertEqual(json.loads(f.read_text(encoding="utf-8")), good)


if __name__ == "__main__":
    unittest.main()
