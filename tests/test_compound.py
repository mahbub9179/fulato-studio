"""Compound clips: clips with their titles, sounds and overlays become one clip, and come apart again just as they were."""
import json
import unittest
from unittest import mock

from fulato_studio import ai_edit, studio
from fulato_studio.accounts import Problem

MEDIA = {"v1": {"name": "talk.mp4", "kind": "video", "duration": 10.0, "has_audio": True, "w": 1920, "h": 1080},
         "v2": {"name": "road.mp4", "kind": "video", "duration": 6.0, "has_audio": False, "w": 1920, "h": 1080},
         "a1": {"name": "song.m4a", "kind": "audio", "duration": 60.0, "has_audio": True},
         "p1": {"name": "logo.png", "kind": "image", "duration": 0, "w": 400, "h": 400}}


class Compound(unittest.TestCase):
    def setUp(self):
        self.made = []

        def film(pr, clips, rest, uid, name=""):
            self.made.append((clips, rest))
            return {"id": "c0", "kind": "video", "duration": round(sum(map(ai_edit.length, clips)), 3)}
        for p in (mock.patch.object(studio, "media", lambda *a, **k: MEDIA), mock.patch("fulato_studio.studio_nest._film", film)):
            p.start()
            self.addCleanup(p.stop)
        self.pr = {"id": "p", "name": "Test", "w": 1920, "h": 1080, "fps": 30, "bg": "#000000", "clips": [], "texts": [], "audio": [], "overlays": [], "adjust": [], "marks": []}
        self.a, self.b, self.c = (self.do("add_clip", media=m, out=4)[0] for m in ("v1", "v2", "v1"))

    def do(self, op, **o):
        return ai_edit.step(self.pr, {"op": op, **o})

    def join(self, *ids):
        return studio.place(self.pr, ids, studio.film_of(self.pr, ids, "owner"))

    def test_everything_goes_in_and_comes_back(self):
        t, o, s = self.do("add_text", text="Hello", start=5, duration=2)[0], self.do("add_overlay", media="p1", start=4.5, duration=3)[0], self.do("add_audio", media="a1", start=4, out=4)[0]
        was = json.loads(json.dumps(self.pr))
        one = self.join(self.b, t, o, s)
        self.assertEqual([c["id"] for c in self.pr["clips"]], [self.a, one, self.c])
        self.assertEqual((self.pr["texts"], self.pr["overlays"], self.pr["audio"]), ([], [], []))
        x = self.pr["clips"][1]
        self.assertEqual((x["subx"]["texts"][0]["start"], x["subx"]["overlays"][0]["start"], x["subx"]["audio"][0]["start"]), (1, 0.5, 0))
        self.assertEqual(studio.duration(self.pr), studio.duration(was))
        self.assertLessEqual({"v2", "p1", "a1"}, studio._used(self.pr))  # its files are not swept away as unused
        self.assertEqual(ai_edit.view(self.pr)["clips"][1]["compound"], {"clips": 1, "texts": 1, "overlays": 1, "audio": 1})
        self.do("break_apart", id=one)
        self.assertEqual(self.pr, was)

    def test_what_sticks_out_stays(self):
        s = self.do("add_audio", media="a1", start=0, out=12)[0]
        one = self.join(self.b, s)
        self.assertEqual([(x["start"], x["in"], x["out"]) for x in self.pr["audio"]], [(0, 0, 4), (8, 8, 12)])
        self.assertEqual([(x["start"], x["in"], x["out"]) for x in self.pr["clips"][1]["subx"]["audio"]], [(0, 4, 8)])
        self.do("break_apart", id=one)
        self.assertEqual(sorted((x["start"], x["in"], x["out"]) for x in self.pr["audio"]), [(0, 0, 4), (4, 4, 8), (8, 8, 12)])

    def test_it_comes_apart_where_it_is_now(self):
        t = self.do("add_text", text="Hello", start=5, duration=2)[0]
        one = self.join(self.b, t)
        self.do("move", id=one, index=2)
        twin = {**json.loads(json.dumps(self.pr["clips"][2])), "id": "twin"}
        self.pr["clips"].append(twin)
        self.do("break_apart", id=one)
        self.do("break_apart", id="twin")
        self.assertEqual([x["start"] for x in self.pr["texts"]], [9, 13])
        ids = [x["id"] for k in ("clips", "texts") for x in self.pr[k]]
        self.assertEqual(len(ids), len(set(ids)))

    def test_what_can_not_be_joined(self):
        t = self.do("add_text", text="Hello", start=9, duration=2)[0]
        for ids in ([self.a, self.c], [t], [self.a, t], ["nothing"]):
            was = json.dumps(self.pr)
            with self.assertRaises((Problem, studio.Problem)):
                studio.film_of(self.pr, ids, "owner")
            self.assertEqual(json.dumps(self.pr), was)
        with self.assertRaises((Problem, studio.Problem)):
            self.do("break_apart", id=self.a)

    def test_a_change_meanwhile_is_noticed(self):
        made = studio.film_of(self.pr, [self.a, self.b], "owner")
        self.pr["clips"][0]["out"] = 3
        with self.assertRaises(studio.Problem):
            studio.place(self.pr, [self.a, self.b], made)

    def test_saving_keeps_the_inside(self):
        t = self.do("add_text", text="Hello", start=5, duration=2)[0]
        self.join(self.b, t)
        x = studio._clean_clips(self.pr["clips"], {**MEDIA, "c0": {"name": "x.mp4", "kind": "video", "duration": 4.0, "has_audio": True}})[1]
        self.assertEqual((len(x["sub"]), x["subx"]["texts"][0]["text"]), (1, "Hello"))
        self.assertNotIn("subx", studio._clean_clips([{**self.pr["clips"][1], "sub": []}], {"c0": {"name": "x.mp4", "kind": "video", "duration": 4.0}})[0])


if __name__ == "__main__":
    unittest.main()
