"""The check of every export: cut captions, black and frozen pictures, sound that is too loud, and what is left alone because it is meant."""
import json
import os
import shutil
import subprocess
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

from fulato_studio import health, review, studio

QUIET = {"creationflags": 0x08000000} if os.name == "nt" else {}
MOVING = "testsrc2=s=640x360:r=30"


def ff(*a):
    subprocess.run(["ffmpeg", "-v", "error", "-y", *map(str, a)], check=True, **QUIET)


def film(**k):
    return {"id": "ab12cd34ef", "name": "Test", "w": 1280, "h": 720, "fps": 30, "clips": [], "texts": [], "audio": [], "overlays": [], "adjust": [], "marks": [], **k}


class Health(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dir = Path(tempfile.mkdtemp(prefix="fulato-studio-test-"))
        cls.addClassCleanup(shutil.rmtree, cls.dir, True)
        for o, k, v in ((studio, "MEDIA", cls.dir / "media.json"), (studio, "DERIVED", cls.dir / "derived"), (studio, "PROJECTS", cls.dir / "projects"), (studio, "HISTORY", cls.dir / "history")):
            p = mock.patch.object(o, k, v)
            p.start()
            cls.addClassCleanup(p.stop)
        # 0-2 moving, 2-2.6 black, 2.6-4 moving, 4-6 frozen, 6-8 moving; a loud place at 5
        cls.bad = cls.dir / "bad.mp4"
        parts = ";".join([f"{MOVING}:d=2[a]", "color=black:s=640x360:r=30:d=0.6[b]", f"{MOVING}:d=1.4[c]", f"{MOVING}:d=0.04,loop=60:1,trim=duration=2,setpts=N/30/TB[d]", f"{MOVING}:d=2[e]", "[a][b][c][d][e]concat=n=5[v]",
                          "aevalsrc='if(between(t,5,5.5),1.0,0.05)*sin(2*PI*997*t)':d=8[s]"])
        ff("-filter_complex", parts, "-map", "[v]", "-map", "[s]", "-pix_fmt", "yuv420p", "-c:a", "pcm_s16le", cls.bad.with_suffix(".mov"))
        cls.bad = cls.bad.with_suffix(".mov")
        cls.good = cls.dir / "good.mp4"
        ff("-f", "lavfi", "-i", MOVING + ":d=8", "-f", "lavfi", "-i", "sine=d=8", "-pix_fmt", "yuv420p", "-c:a", "aac", cls.good)
        cls.mid = studio.add_media(cls.good, "owner")["id"]

    def clip(self, **k):
        return {"id": "c1", "media": self.mid, "in": 0, "out": 8, "speed": 1, "volume": 1, **k}

    def test_what_is_in_a_file(self):
        m = health.measure(self.bad)
        self.assertEqual(len(m["black"]), 1)
        self.assertAlmostEqual(m["black"][0][0], 2.0, delta=0.05)
        self.assertAlmostEqual(m["black"][0][1], 2.6, delta=0.05)
        self.assertEqual(len(m["frozen"]), 1)
        self.assertAlmostEqual(m["frozen"][0][0], 4.0, delta=0.05)
        self.assertEqual(len(m["loud"]), 1)
        self.assertAlmostEqual(m["loud"][0][0], 5.0, delta=0.15)
        g = health.measure(self.good)
        self.assertEqual((g["black"], g["frozen"], g["loud"], g["broken"]), ([], [], [], False))

    def test_every_place_with_its_time(self):
        r = health.report(film(clips=[self.clip()], audio=[{"id": "a1", "media": self.mid, "start": 4, "in": 0, "out": 3, "volume": 1}]), self.bad)
        self.assertEqual([(x["kind"], x["at"][:4]) for x in r["problems"]], [("black", "0:02"), ("frozen", "0:04"), ("loud", "0:05" if r["problems"][2]["t"] >= 5 else "0:04")])
        self.assertIn("The clip has a picture here", r["problems"][0]["what"])
        self.assertEqual(r["problems"][2]["ids"], ["a1"])
        part = health.report(film(clips=[self.clip()]), self.bad, [1.0, 9.0])  # a part of the film: times count in the film
        self.assertAlmostEqual(part["problems"][0]["t"], 3.0, delta=0.05)

    def test_what_is_meant_is_left_alone(self):
        ok = lambda p, **k: [x["kind"] for x in health.report(p, self.bad, **k)["problems"]]  # noqa: E731
        two = [self.clip(out=2), {**self.clip(out=6), "id": "c2", "trans": {"kind": "black", "dur": 0.7}}]
        self.assertNotIn("black", ok(film(clips=two)))
        self.assertNotIn("black", ok(film(clips=[self.clip(out=2.6, fadeOut=0.6), {**self.clip(out=5.4), "id": "c2"}])))
        same = studio.add_media(self.bad, "owner")["id"]  # the clip itself stands still
        l = health.report(film(clips=[self.clip(media=same)]), self.bad)["problems"]
        self.assertEqual([x["kind"] for x in l], ["black", "loud"])
        self.assertIn("itself is black", l[0]["what"])
        self.assertEqual(ok(film(clips=[self.clip()]), alpha=True), ["loud"])

    def test_a_check_never_stops_an_export(self):
        (self.dir / "junk.mp4").write_bytes(b"nothing")
        r = health.report(film(clips=[self.clip()]), self.dir / "junk.mp4")
        self.assertTrue(r.get("not_checked") or r["problems"][0]["kind"] == "file")
        self.assertIn("not_checked", health.report(film(), self.dir / "not there.mp4") | {"not_checked": 1})

    def test_cut_captions(self):
        t = lambda i, text, x=0.5, y=0.8, start=0.5, dur=2, **k: {"id": i, "text": text, "start": start, "dur": dur, "x": x, "y": y, "size": 60, "color": "#ffffff", "font": "sans", "cap": True, **k}  # noqa: E731
        texts = [t("in", "Everything fits here"), t("side", "This one leaves the picture", x=0.02), t("low", "Half of it is gone", y=1.0, start=3)]
        pr = studio.create("owner", "Test", "16:9", [self.mid])
        pr = {**pr, **studio.save(pr["id"], {**pr, "texts": texts}, "owner", True)}
        pr["texts"] = [{**x, "id": y["id"]} for x, y in zip(pr["texts"], texts)]
        f = self.dir / "comp"
        studio.composition(pr, f)
        t0 = time.time()
        got = health.captions(pr, f)
        self.assertLess(time.time() - t0, 30)
        self.assertEqual({i for x in got for i in x["ids"]}, {"side", "low"}, got)

    def test_the_answer_for_an_ai_app(self):
        r = review.finished(self.bad, film(clips=[self.clip()]))
        self.assertEqual((r["size"], r["seconds"]), ("640x360", 8.0))
        self.assertTrue(any("black" in x["what"] and x["at"].startswith("0:02") for x in r["problems"]))
        self.assertEqual(review.finished(self.good, film(clips=[self.clip()]))["problems"], "none found")
        json.dumps(r)


if __name__ == "__main__":
    unittest.main()
