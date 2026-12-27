"""Many films from a table, and the list of everything that was exported."""
import subprocess
import time
import unittest
from pathlib import Path


from tests.page import QUIET, PageTest
from tests.test_scene_layers import PAGE
PLAIN = PAGE.replace("tl.fromTo('#title', { opacity: 0 }, { opacity: 1, duration: 0.3 }, 0.2)", "").replace('data-duration="2"', 'data-duration="0.5"')


def color(f, at=0.2, spot="iw/2:ih/2"):
    """The color of one place in a film."""
    r = subprocess.run(["ffmpeg", "-v", "error", "-ss", str(at), "-i", str(f), "-frames:v", "1", "-vf", f"crop=4:4:{spot},format=rgb24", "-f", "rawvideo", "-"], capture_output=True, **QUIET)
    return tuple(r.stdout[:3])


class Tables(PageTest):
    def scene(self, **more):
        return self.api("/api/scenes", {"name": "Offer", "files": {"index.html": PLAIN}, "see_through": False, **more})["scene"]

    def ended(self, sid, seconds=60):
        end = time.time() + seconds
        while (j := self.api(f"/api/scenes/{sid}/films")["job"])["status"] == "running" and time.time() < end:
            time.sleep(0.2)
        return j

    def test_a_film_for_each_row_and_one_bad_row(self):
        sid = self.scene()
        f = {x["value"]: x["id"] for x in self.api(f"/api/scenes/{sid}/fields")["fields"]}
        was = self.api(f"/api/scenes/{sid}")["index.html"]
        look = self.api(f"/api/scenes/{sid}/films/look", {"put": {f["Big title"]: "Seen first"}})
        self.assertTrue(look["src"].startswith("data:image/jpeg"))
        rows = [{"name": "Blue", "put": {f["Big title"]: "One", f["#ff0000"]: "#0000ff"}}, {"name": "Bad", "put": {f["#ff0000"]: "very red"}}, {"name": "Green", "put": {f["#ff0000"]: "#00ff00", "seconds": "0,8"}}]
        self.api(f"/api/scenes/{sid}/films", {"rows": rows, "quality": "draft"})
        j = self.ended(sid)
        self.assertEqual([r["st"] for r in j["rows"]], ["done", "failed", "done"], j)
        self.assertIn("color", j["rows"][1]["why"])
        m = self.api("/api/video/studio/media")["media"]
        self.assertIn("Offer Blue", m[j["rows"][0]["media"]]["name"])
        self.assertAlmostEqual(m[j["rows"][2]["media"]]["duration"], 0.8, delta=0.1)
        self.assertEqual(self.api(f"/api/scenes/{sid}")["index.html"], was)
        with self.assertRaises(Exception):
            self.api(f"/api/scenes/{sid}/films", {"rows": []})

    def test_the_whole_film_for_each_row_and_the_list_of_exports(self):
        sid, pid = self.scene(), self.film([{"media": self.clip(seconds=1)}])
        self.api(f"/api/scenes/{sid}/place", {"project": pid, "start": 0})
        red = next(x["id"] for x in self.api(f"/api/scenes/{sid}/fields")["fields"] if x["value"] == "#ff0000")
        self.api(f"/api/scenes/{sid}/films", {"rows": [{"name": "Film blue", "put": {red: "#0000ff"}}, {"name": "Film green", "put": {red: "#00ff00"}}], "quality": "draft", "whole": {"project": pid, "job": {"q": "draft"}}})
        j = self.ended(sid)
        self.assertEqual((j["status"], j.get("queued"), j.get("why")), ("done", 2, None))
        end = time.time() + 90
        while len(l := self.api(f"/api/video/studio/renders?project={pid}")["renders"]) < 2 and time.time() < end:
            time.sleep(0.3)
        self.assertEqual([x["name"] for x in l], ["Film green.mp4", "Film blue.mp4"])
        self.assertTrue(all(x["there"] and x["again"] and x["kind"] == "video" and x["size"] > 0 and x["took"] > 0 for x in l), l)
        p = self.api(f"/api/video/studio/projects/{pid}")["project"]
        spot = f"iw*{(40 + 150) / 640}:ih*{(160 + 100) / 360}"
        a, b = (color(x["out"], 0.2, spot) for x in l)
        self.assertTrue(a[1] > 180 > 90 > a[2] and b[2] > 180 > 90 > b[1], (a, b, p["w"], p["h"]))
        # a studio that was updated knows its earlier exports
        listed = next(self.dir.rglob("renders.json"))
        listed.unlink()
        l = self.api(f"/api/video/studio/renders?project={pid}")["renders"]
        self.assertEqual([x["name"] for x in l], ["Film green.mp4", "Film blue.mp4"])
        # once more, into Media, off the list, and with its file
        one, two = l
        got = self.api("/api/video/studio/renders/media", {"id": one["id"]})["media"]
        self.assertEqual(got["name"], "Film green.mp4")
        self.api("/api/video/studio/renders/again", {"id": two["id"]})
        while len(l := self.api("/api/video/studio/renders")["renders"]) < 3 and time.time() < end:
            time.sleep(0.3)
        self.assertEqual(len(l), 3)
        self.assertNotEqual(l[0]["out"], two["out"])
        self.api("/api/video/studio/renders/remove", {"ids": [two["id"]]})
        self.assertTrue(Path(two["out"]).is_file())
        Path(one["out"]).unlink()
        l = {x["id"]: x for x in self.api("/api/video/studio/renders")["renders"]}
        self.assertNotIn(two["id"], l)
        self.assertFalse(l[one["id"]]["there"])


if __name__ == "__main__":
    unittest.main()
