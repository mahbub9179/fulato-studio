"""The steps an AI app uses to edit a project: what they change, what they move along, and what they refuse."""
import copy
import unittest
from unittest import mock

from fulato_studio import ai_edit, studio
from fulato_studio.accounts import Problem

MEDIA = {"v1": {"name": "talk.mp4", "kind": "video", "duration": 10.0, "has_audio": True, "w": 1920, "h": 1080},
         "v2": {"name": "road.mp4", "kind": "video", "duration": 6.0, "has_audio": False, "w": 1920, "h": 1080},
         "a1": {"name": "song.m4a", "kind": "audio", "duration": 60.0, "has_audio": True},
         "p1": {"name": "logo.png", "kind": "image", "duration": 0, "w": 400, "h": 400}}


class Steps(unittest.TestCase):
    def setUp(self):
        p = mock.patch.object(studio, "media", lambda *a, **k: MEDIA)
        p.start()
        self.addCleanup(p.stop)
        self.pr = {"id": "p", "name": "Test", "aspect": "16:9", "w": 1920, "h": 1080, "fps": 30, "bg": "#000000", "clips": [], "texts": [], "audio": [], "overlays": [], "adjust": [], "marks": []}

    def do(self, op, **o):
        return ai_edit.step(self.pr, {"op": op, **o})

    def starts(self, kind="texts"):
        return [round(x["start"], 3) for x in self.pr[kind]]

    def two(self):
        return self.do("add_clip", media="v1", out=4)[0], self.do("add_clip", media="v2", out=4)[0]

    def test_clips_come_one_after_the_other_and_make_room(self):
        a, b = self.two()
        self.do("add_text", text="Second", start=5)
        c = self.do("add_clip", media="p1", duration=2, at=4)[0]
        self.assertEqual([x["id"] for x in self.pr["clips"]], [a, c, b])
        self.assertEqual(self.starts(), [7])
        self.do("add_clip", media="v2", out=1, at=2)  # in the middle of the first clip: it is split
        self.assertEqual(len(self.pr["clips"]), 5)
        self.assertAlmostEqual(ai_edit._film(self.pr), 11)

    def test_a_transition_takes_the_captions_of_its_clip_along(self):
        _, b = self.two()
        for t in (1, 4, 6):
            self.do("add_text", text="x", start=t, duration=1)
        self.do("transition", ids=[b], kind="fade", duration=0.5)
        by = 4 - studio.clip_starts(self.pr["clips"])[1]
        self.assertGreater(by, 0)
        self.assertEqual(self.starts(), [1, 4 - by, 6 - by])
        self.do("transition", ids=[b], kind="fade", duration=0.5)  # the same again moves nothing
        self.assertEqual(self.starts(), [1, 4 - by, 6 - by])

    def test_music_stops_with_the_picture(self):
        self.two()
        self.do("add_audio", media="a1", start=0, volume=0.3)
        self.do("add_audio", media="a1", start=2, out=20)
        self.assertEqual([x["out"] for x in self.pr["audio"]], [8, 20])
        self.assertIn("black", ai_edit.view(self.pr)["warning"])
        self.pr["audio"].pop()
        self.assertNotIn("warning", ai_edit.view(self.pr))

    def test_music_without_clips_keeps_its_length(self):
        self.do("add_audio", media="a1", start=0)
        self.assertEqual(self.pr["audio"][0]["out"], 60)

    def test_a_cut_closes_up_everything(self):
        self.two()
        self.do("add_text", text="in", start=1.5, duration=0.4)
        self.do("add_text", text="after", start=5, duration=1)
        self.do("add_audio", media="a1", start=0, duck=10)
        self.do("add_marker", t=6)
        self.do("cut", ranges=[[1, 2], [3, 5]])
        self.assertAlmostEqual(ai_edit._film(self.pr), 5)
        self.assertEqual([x["text"] for x in self.pr["texts"]], ["after"])
        self.assertEqual(self.starts(), [2])
        self.assertAlmostEqual(self.pr["audio"][0]["out"], 5)
        self.assertAlmostEqual(self.pr["marks"][0]["t"], 3)

    def test_deleting_a_clip_closes_the_gap(self):
        a, b = self.two()
        self.do("add_text", text="on b", start=5, duration=1)
        self.do("delete", id=a)
        self.assertEqual([x["id"] for x in self.pr["clips"]], [b])
        self.assertEqual(self.starts(), [1])

    def test_speed_moves_what_comes_after(self):
        a, _ = self.two()
        self.do("add_text", text="on b", start=5, duration=1)
        self.do("set", id=a, speed=2)
        self.assertEqual(self.starts(), [3])

    def test_a_zoom_keeps_inside_its_clip(self):
        a, _ = self.two()
        self.do("zoom", at=3, duration=9, to=1.3)
        k = self.pr["clips"][0]["kf"]["s"]
        self.assertEqual((k[0][0], k[-1][0], k[-1][1]), (3, 4, 1))

    def test_an_extra_clip_can_fill_the_whole_picture(self):
        self.do("add_clip", media="v1", out=4)
        self.pr.update(w=1080, h=1920, aspect="9:16")
        self.do("add_overlay", media="v2", start=1, duration=2, fill=True)
        o = self.pr["overlays"][0]
        self.assertGreaterEqual(o["w"] * 1080 * 1080 / 1920, 1920)  # as tall as the frame
        self.assertNotIn("fill", o)

    def test_two_titles_at_once_get_their_own_tracks(self):
        self.do("add_text", text="a", start=0, duration=3)
        self.do("add_text", text="b", start=1, duration=3)
        self.do("add_text", text="c", start=3, duration=1)
        self.assertEqual([x.get("row") for x in self.pr["texts"]], [0, 1, 0])

    def test_wrong_names_and_values_are_refused_with_help(self):
        a, b = self.two()
        for o, say in (({"op": "transition", "ids": [b], "kind": "zooom"}, "zoom"), ({"op": "transition", "ids": [a], "kind": "zoom"}, "first clip"), ({"op": "nope"}, "no step"), ({}, "op"),
                       ({"op": "add_text", "text": "  ", "start": 0}, "empty"), ({"op": "add_text", "text": "x", "start": "soon"}, "number"), ({"op": "add_text", "text": "x", "start": float("nan")}, "usable"),
                       ({"op": "add_clip", "media": "a1"}, "add_audio"), ({"op": "add_audio", "media": "v2", "start": 0}, "no sound"), ({"op": "add_clip", "media": "v2", "in": 5, "out": 9}, "6.00"),
                       ({"op": "add_clip", "media": "gone.mp4"}, "import_media"), ({"op": "set", "id": "zz", "volume": 1}, "no item"), ({"op": "set", "id": a, "colour": 1}, "colour"),
                       ({"op": "set", "id": a, "in": 3, "out": 3}, "after"), ({"op": "cut", "start": 3, "end": 2}, "after"), ({"op": "zoom", "at": 99}, "no clip"), ({"op": "delete"}, "which"),
                       ({"op": "project", "background": "red"}, "#"), ({"op": "add_text", "text": "x", "start": 0, "color": "url(x)"}, "color")):
            with self.subTest(o=o), self.assertRaises(Problem) as e:
                ai_edit.step(copy.deepcopy(self.pr), o)
            self.assertIn(say, str(e.exception))


if __name__ == "__main__":
    unittest.main()
