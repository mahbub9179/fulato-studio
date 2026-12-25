"""How many people use the studio: one look a day, and only numbers that GitHub shows to everybody."""
import json
import shutil
import sys
import tempfile
import time
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

from fulato_studio import update, users

DAY = 86400


def answer(looks: int, zips: int = 3, stars: int = 5):
    old = {"assets": [{"name": "release.json", "download_count": 100}, {"name": "a.zip", "download_count": 1}, {"name": "a.zip.sha256", "download_count": 9}]}
    new = {"assets": [{"name": "release.json", "download_count": looks - 100}, {"name": "b.zip", "download_count": zips - 1}]}
    return lambda path: {"stargazers_count": stars} if not path else [new, old, {"assets": []}]


class Users(unittest.TestCase):
    def setUp(self):
        self.d = Path(tempfile.mkdtemp(prefix="fulato-users-"))
        self.addCleanup(shutil.rmtree, self.d, True)
        self.now = [1_800_000_000.0]
        for m in (mock.patch.object(update, "HOME", self.d / "data" / "update"), mock.patch.object(users.time, "time", lambda: self.now[0]), mock.patch.object(users, "_tried", [0.0])):
            m.start()
            self.addCleanup(m.stop)

    def count(self, *a) -> dict:
        with mock.patch.object(users, "_get", answer(*a)):
            return users.count()

    def test_the_difference_between_days(self):
        r = self.count(110)
        self.assertEqual((r["looks"], r["downloads"], r["stars"], r["days"]), (110, 3, 5, []))
        self.now[0] += 60
        self.assertEqual(self.count(115)["days"], [])  # the same day: no second line
        self.now[0] += DAY
        self.assertEqual([x["studios"] for x in self.count(150)["days"]], [40])
        self.now[0] += 3 * DAY  # nobody wrote anything down for three days
        self.assertEqual([(x["days"], x["studios"]) for x in self.count(240)["days"]], [(1, 40), (3, 30)])
        kept = json.loads((self.d / "data" / "numbers.json").read_text())
        self.assertEqual({k for x in kept["days"] for k in x}, {"at", "looks", "zips"})

    def test_a_release_that_was_taken_away(self):
        self.count(500)
        self.now[0] += DAY
        self.assertEqual(self.count(200)["days"][0]["studios"], 0)

    def test_only_after_the_window_was_opened(self):
        with mock.patch.object(users, "_get", side_effect=AssertionError("nobody asked for it")):
            users.daily()
        self.count(110)
        self.now[0] += DAY
        with mock.patch.object(users, "_get", side_effect=urllib.error.URLError("off")) as g:
            users.daily()
            users.daily()  # not again at once
            self.assertEqual(g.call_count, 1)
        self.now[0] += 3601
        with mock.patch.object(users, "_get", answer(120)):
            users.daily()
        self.assertEqual(len(users._lines()), 2)

    def test_words_for_the_person(self):
        for e, said in ((urllib.error.HTTPError("", 403, "", None, None), "an hour"), (urllib.error.HTTPError("", 500, "", None, None), "500"), (urllib.error.URLError("off"), "internet")):
            with mock.patch.object(users, "_get", side_effect=e), self.assertRaises(update.Bad) as c:
                users.count()
            self.assertIn(said, str(c.exception))


class Badges(unittest.TestCase):
    def test_a_week_on_average(self):
        sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tools"))
        self.addCleanup(sys.path.pop, 0)
        import numbers_badges as n
        self.assertIsNone(n.a_day([]))
        self.assertEqual(n.a_day([{"days": 1, "studios": 900}, {"days": 3, "studios": 10}, {"days": 4, "studios": 20}]), 16)
        b = n.badges({"days": [{"days": 1, "studios": 1}], "downloads": 12_345})
        self.assertEqual((b["used"]["message"], b["downloads"]["message"]), ("1 studio", "12k"))
        self.assertEqual(n.badges({"days": [], "downloads": 3})["used"]["message"], "counting")


class OnceADay(unittest.TestCase):
    def test_started_often_and_looked_once(self):
        d = Path(tempfile.mkdtemp(prefix="fulato-users-"))
        self.addCleanup(shutil.rmtree, d, True)
        now = [1_800_000_000.0]
        clock = mock.Mock(time=lambda: now[0], strftime=time.strftime, gmtime=lambda: time.gmtime(now[0]))
        seen = []

        def page(name):
            seen.append(name)
            raise urllib.error.HTTPError("", 404, "", None, None)
        with mock.patch.object(update, "HOME", d), mock.patch.object(update, "time", clock), mock.patch.object(update, "_open", page), mock.patch.dict(update.state, looked=0.0):
            for _ in range(4):
                update.state["looked"] = 0.0  # the studio was started again
                if update.due():
                    update.seek({})
            self.assertEqual(len(seen), 1)
            now[0] += DAY
            self.assertTrue(update.due())
            with mock.patch.object(update, "_open", side_effect=urllib.error.URLError("off")):
                update.seek({})
            self.assertFalse(update.due())
            now[0] += 3601  # without internet it tries again an hour later
            self.assertTrue(update.due())


if __name__ == "__main__":
    unittest.main()
