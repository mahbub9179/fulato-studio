"""Thumbnails: the clearest moment is found, words never cover a face, light helps only a face that needs it, and the tool gives finished pictures."""
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import numpy as np
from PIL import Image

from fulato_studio import ai_tools, studio, thumbs
from tests.page import Folder


def pic(sharp=60.0, light=1.0, face=(0.4, 0.3, 0.2, 0.3), eyes=0.9, mood=0.0):
    return {"sharp": sharp, "light": light, "face": face, "eyes": eyes, "mood": mood}


class WhatIsGood(unittest.TestCase):
    def test_open_eyes_a_clear_face_and_an_expression_win(self):
        best = thumbs.score(pic(mood=0.9), 60)
        for worse in (pic(), pic(eyes=0.2), pic(eyes=None), pic(sharp=8), pic(light=0.3), pic(face=None), pic(face=(0.4, 0.3, 0.03, 0.05)), pic(face=(0.9, 0.3, 0.2, 0.3))):
            self.assertLess(thumbs.score(worse, 60), best)
        self.assertLess(thumbs.score(pic(eyes=0.2), 60), 0.5 * best, "closed eyes are nearly out")

    def test_the_still_moment_of_a_moving_picture_is_found(self):
        with Folder() as d:
            f = Path(d) / "a.mp4"  # it is smeared except from 2 to 3 seconds
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=640x360:r=30:d=6", "-vf", "gblur=sigma=9:enable='not(between(t,2,3))'", "-c:v", "libx264", "-preset", "ultrafast", str(f)], check=True)
            it = {**studio.probe(f), "kind": "video", "path": str(f), "name": "a"}
            with mock.patch.object(studio, "media", lambda: {"m": it}), mock.patch.object(studio, "PROXIES", Path(d)):
                got = thumbs.moments([("m", 0, 6)], 3)
                self.assertTrue(1.95 <= got[0]["t"] <= 3.05, got)
                self.assertEqual([x["score"] for x in got], sorted((x["score"] for x in got), reverse=True))
                part = thumbs.moments([("m", 3.2, 5)], 2)
                self.assertTrue(all(3.2 <= x["t"] <= 5 for x in part), "only what is in the film")
        with self.assertRaises(thumbs.Problem):
            thumbs.moments([])


class TheWords(unittest.TestCase):
    def test_lines_are_about_the_same_length(self):
        self.assertIn("I lost\nthe bet", thumbs.breaks("I lost the bet"))
        self.assertEqual(thumbs.breaks("One\nTwo three"), ["One\nTwo three"])
        self.assertEqual(thumbs.breaks("Hello"), ["Hello"])
        self.assertLessEqual(max(len(x.split("\n")) for x in thumbs.breaks("a b c d e f g h i j k l m n o p q")), 4)

    def test_no_word_ever_covers_the_face(self):
        flat = lambda looks: [Image.new("RGBA", (max(len(l) for l in x["text"].split("\n")) * 70, 130 * (x["text"].count("\n") + 1)), "#ffffff") for x in looks]  # noqa: E731
        with mock.patch.object(thumbs, "words", flat):
            for W, H in thumbs.SIZES.values():
                for size in ((1920, 1080), (1080, 1920)):
                    for face in ((0.1, 0.2, 0.15, 0.25), (0.42, 0.3, 0.12, 0.2), (0.75, 0.1, 0.2, 0.3), (0.4, 0.6, 0.1, 0.1)):
                        for text in ("Wow", "I lost the bet", "The truth about street food in the old town"):
                            with self.subTest(W=W, H=H, size=size, face=face, text=text):
                                at = thumbs.layout(size, W, H, face, text, "power")
                                w, b = at["word"], at["box"]
                                box = ((w["x"] - w["w"] / 2) * W, (w["y"] - w["h"] / 2) * H, (w["x"] + w["w"] / 2) * W, (w["y"] + w["h"] / 2) * H)
                                self.assertEqual(thumbs._over(box, b), 0)
                                self.assertTrue(-1 <= box[0] and box[2] <= W + 1 and -1 <= box[1] and box[3] <= H + 1, "inside the picture")
                                k = max(W / size[0], H / size[1]) * at["z"]
                                self.assertTrue(at["px"] <= 0.01 and at["py"] <= 0.01 and at["px"] + size[0] * k >= W - 0.01 and at["py"] + size[1] * k >= H - 0.01, "no empty border")

    def test_designed_words_have_no_background(self):
        im, = thumbs.words([{"text": "Wow", "dz": "power", "size": 120}])
        a = np.asarray(im.getchannel("A"))
        self.assertGreater(im.width, 150)
        self.assertGreater(int(a.max()), 250)
        self.assertLess(float((a > 0).mean()), 0.95)


class TheFace(unittest.TestCase):
    def face(self, tone):
        a = np.full((400, 600, 3), 20, np.uint8)
        a[:60] = 250
        a[120:280, 220:380] = tone
        return Image.fromarray(a), (220 / 600, 120 / 400, 160 / 600, 160 / 400)

    def middle(self, im):
        return float(np.asarray(im)[180:240, 270:330].mean())

    def test_a_dark_face_gets_light_and_a_well_lit_one_stays(self):
        dark, box = self.face((60, 42, 34))
        up = self.middle(thumbs.lift(dark, box)) / self.middle(dark)
        self.assertTrue(1.25 < up < 2.3, up)
        good, box = self.face((190, 150, 130))
        self.assertAlmostEqual(self.middle(thumbs.lift(good, box)), self.middle(good), delta=10)

    def test_colors_keep_their_order_and_nothing_burns_out(self):
        im, box = self.face((70, 48, 38))
        r, g, b = np.asarray(thumbs.lift(im, box))[200, 300]
        self.assertTrue(r > g > b)
        self.assertLess(int(r), 200)

    def test_the_background_without_the_person(self):
        a = np.full((200, 300, 3), (30, 120, 60), np.uint8)
        a[50:200, 120:180] = (250, 20, 20)
        m = np.zeros((200, 300), np.uint8)
        m[50:200, 120:180] = 255
        out = np.asarray(thumbs.behind(Image.fromarray(a), Image.fromarray(np.dstack([a, m]), "RGBA")))
        self.assertLess(int(out[120, 150, 0]), 90, "the red person is gone")
        self.assertTrue((out[10, 10] == a[10, 10]).all(), "the rest stays")


class TheTool(unittest.TestCase):
    def test_a_finished_picture_of_the_right_size(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as d:
            f = Path(d) / "a.mp4"
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=640x360:r=30:d=3", "-c:v", "libx264", "-preset", "ultrafast", str(f)], check=True)
            it, pr = {**studio.probe(f), "kind": "video", "path": str(f), "name": "a"}, {"id": "abcdef0123", "name": "My film", "w": 640, "h": 360, "fps": 30, "clips": [{"id": "c1", "media": "m", "in": 1, "out": 3, "speed": 1}]}
            added = []

            def add(p, uid):
                added.append(Path(p))
                return {"id": "new", "name": Path(p).name}
            with mock.patch.object(studio, "media", lambda: {"m": it}), mock.patch.object(studio, "PROXIES", Path(d)), mock.patch.object(studio, "RENDERS", Path(d)), mock.patch.object(studio, "DERIVED", Path(d)), \
                    mock.patch.object(ai_tools, "_project", lambda a: pr), mock.patch.object(studio, "add_media", add):
                out = ai_tools._thumbnail({"title": "Look at this", "shape": "9:16", "at": 1.0})
                self.assertEqual(Image.open(added[0]).size, (1080, 1920))
                self.assertEqual(added[0].suffix, ".png")
                self.assertIn('"time":2.0', out[0]["text"])
                self.assertEqual(out[1]["type"], "image")
                ai_tools._thumbnail({"count": 2, "format": "jpg"})
                self.assertEqual([Image.open(x).size for x in added[1:]], [(1280, 720)] * 2)
                for bad in ({"accent": "red"}, {"shape": "3:1"}, {"design": "nothing like it"}):
                    with self.assertRaises(ai_tools.Problem):
                        ai_tools._thumbnail(bad)


if __name__ == "__main__":
    unittest.main()
