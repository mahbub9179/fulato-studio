"""A draft for somebody else: what comes back, and what a link opens."""
import json
import re
import shutil
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

from fulato_studio import review, review_share, studio
from fulato_studio.accounts import Problem

PR = {"id": "aabbccddee", "name": 'A <b> "film"', "clips": [], "texts": [{"id": "t1", "text": "Hi", "start": 0, "dur": 9}], "audio": [], "overlays": [], "adjust": [], "w": 1080, "h": 1920, "fps": 30, "bg": "#000"}


class Share(unittest.TestCase):
    def setUp(self):
        self.d = Path(tempfile.mkdtemp(prefix="fulato-review-"))
        self.addCleanup(shutil.rmtree, self.d, True)
        for x in (mock.patch.object(review, "_file", lambda pid: self.d / f"{pid}.json"), mock.patch.object(review_share, "HOME", self.d / "links"),
                  mock.patch.object(review_share, "draft", lambda pr, out, *a, **k: out.write_bytes(b"film"))):
            x.start()
            self.addCleanup(x.stop)

    def test_a_link(self):
        x = review_share.link(PR, 1)
        self.assertGreater(len(x["key"]), 30)
        self.assertEqual(review_share.by_key(x["key"])["id"], x["id"])
        for bad in ("", "x" * 32, x["key"][:-1], "../" + x["key"]):
            self.assertRaises(Problem, review_share.by_key, bad)
        r = review_share.take(PR, {"by": "Lina", "notes": [{"t": 2, "text": "Bigger", "at": [0.5, 9]}, {"t": "no", "text": "x"}, {"t": 1, "text": " "}]}, x)
        self.assertEqual(r["added"], 1)
        n = review._read(PR["id"])["notes"][0]
        self.assertEqual((n["by"], n["place"], n["t"]), ("Lina", [0.5, 1.0], 2))
        self.assertEqual([q["text"] for q in review_share.seen(x)["notes"]], ["Bigger"])
        review.add(PR, {"text": "mine alone", "t": 1})
        self.assertNotIn("mine alone", review_share.page(x))
        self.assertFalse(review.approved(PR))
        review_share.take(PR, {"by": "Lina", "ok": True}, x)
        self.assertTrue(review.approved(PR))
        self.assertFalse(review.approved({**PR, "bg": "#fff"}))
        review_share.take(PR, {"ok": False}, x)
        self.assertFalse(review.approved(PR))
        review_share.end(PR["id"], x["id"])
        self.assertRaises(Problem, review_share.by_key, x["key"])
        self.assertEqual(list((self.d / "links").iterdir()), [])

    def test_a_link_ends_by_itself(self):
        x = review_share.link(PR, 1)
        with mock.patch.object(time, "time", lambda: x["ends"] + 1):
            self.assertRaises(Problem, review_share.by_key, x["key"])
            self.assertEqual(review_share.links(PR["id"]), [])

    def test_an_answer_file(self):
        body = {"fulato_review": 1, "film": PR["id"], "cut": review._sig(PR), "by": "Om\n<i>", "ok": True, "notes": [{"t": 3, "text": "Good"}]}
        r = review_share.read_answer(PR, body)
        self.assertEqual((r["added"], r["ok"], r["older"]), (1, True, False))
        self.assertTrue(review.approved(PR))
        self.assertEqual(review_share.read_answer(PR, body)["added"], 0)  # read twice
        for bad in ({}, {**body, "film": "ffffffffff"}, {**body, "notes": "x"}):
            self.assertRaises(Problem, review_share.read_answer, PR, bad)
        self.assertTrue(review_share.read_answer({**PR, "bg": "#fff"}, body)["older"])

    def test_the_file(self):
        f = review_share.file(PR, self.d / "a.html")
        t = f.read_text(encoding="utf-8")
        self.assertIn("ZmlsbQ==", t)
        d = json.loads(re.search(r'id="d">(.*?)</script>', t, re.S)[1])
        self.assertEqual((d["name"], d["mode"], d["seconds"]), (PR["name"], "file", 9))
        self.assertNotIn('A <b> "film"', t)
        self.assertNotRegex(t.replace("http-equiv", ""), r"https?://")  # it asks nobody for anything
        self.assertEqual(review_share.file(PR, self.d / "a.html").name, "a-v2.html")

    def test_what_an_ai_app_is_told(self):
        review_share.take(PR, {"by": "Lina", "notes": [{"t": 2, "text": "Bigger", "at": [0.5, 0.2]}]})
        r = review.read(PR, "App")
        self.assertEqual((r["open"][0]["from"], r["open"][0]["points_at"]), ("Lina, who was sent the draft", {"x": 0.5, "y": 0.2}))


if __name__ == "__main__":
    unittest.main()
