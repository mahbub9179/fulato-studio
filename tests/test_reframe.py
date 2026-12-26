"""Another shape for a film: the frame follows somebody calmly, rests when they rest, starts afresh at a cut, and the export shows the same as the preview."""
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import numpy as np

from fulato_studio import reframe, studio, studio_ai
from fulato_studio.engine import stills
from tests.page import Folder

DT = 0.125


class Red:
    """Finds the red square instead of a face, so that the test needs no picture of a person."""

    def __call__(self, a):
        m = (a[..., 0] > 170) & (a[..., 1] < 90) & (a[..., 2] < 90)
        if m.sum() < 30:
            return []
        y, x = np.nonzero(m)
        h, w = m.shape
        return [(x.min() / w, y.min() / h, (x.max() - x.min() + 1) / w, (y.max() - y.min() + 1) / h)]

    def close(self):
        pass


class TheCamera(unittest.TestCase):
    def test_a_person_who_sits_still_gets_a_frame_that_rests(self):
        x = 0.62 + 0.008 * np.random.default_rng(1).standard_normal(200)
        self.assertEqual(float(np.ptp(reframe.steady(x, DT, 0.3164))), 0)
        self.assertAlmostEqual(float(reframe.steady(x, DT, 0.3164)[0]), 0.62, delta=0.005)

    def test_one_wrong_find_does_not_move_it(self):
        x = np.full(100, 0.4)
        x[50] = 0.9
        self.assertLess(float(np.ptp(reframe.steady(x, DT, 0.3164))), 1e-6)

    def test_a_walk_is_followed_without_shaking(self):
        t = np.arange(120) * DT
        x = np.interp(t, [0, 4, 9, 15], [0.25, 0.25, 0.75, 0.75]) + 0.006 * np.random.default_rng(2).standard_normal(len(t))
        cam = reframe.steady(x, DT, 0.3164)
        self.assertLess(float(np.abs(cam - x).max()), 0.3164 / 2 - 0.04, "the person never leaves the frame")
        self.assertAlmostEqual(float(cam[-1]), 0.75, delta=0.03)
        speed = np.diff(cam) / DT
        self.assertGreater(float(speed.min()), -0.01, "it never goes back")
        self.assertLess(float(np.abs(np.diff(speed) / DT).max()), 0.6, "it starts and stops softly")

    def test_the_same_person_is_kept_when_there_are_two(self):
        a, b = (0.2, 0.3, 0.10, 0.2), (0.7, 0.3, 0.11, 0.2)
        seen = [[a, b] if i % 2 else [b, a] for i in range(30)]
        self.assertEqual(len(set(reframe.follow(seen))), 1)
        self.assertEqual(reframe.follow([[], [], []]), [None] * 3)
        self.assertEqual(reframe.follow([[a], [], [a]]), [a, None, a])

    def test_few_points_draw_the_same_line(self):
        t = np.arange(400) * DT
        v = 0.5 + 0.4 * np.sin(t / 5)
        k = reframe.thin(t, v, 60)
        self.assertLessEqual(len(k), 60)
        self.assertLess(float(np.abs(np.interp(t, t[k], v[k]) - v).max()), 0.01)

    def test_framing_goes_along_to_another_shape(self):
        it = {"w": 1920, "h": 1080, "kind": "video"}
        c = {"fx": 0.8}
        got = reframe._same_place(c, it, (1080, 1920), (1080, 1080))
        seen = lambda fx, p: fx * (1 - p) + p / 2  # noqa: E731  the middle of the frame in the picture
        self.assertAlmostEqual(seen(got["fx"], 0.5625), seen(0.8, 0.31640625), places=3)
        self.assertIsNone(reframe._same_place({}, it, (1080, 1920), (1080, 1080)), "nothing was chosen")
        self.assertIsNone(reframe._same_place(c, it, (1080, 1920), (1920, 1080)), "all of it is seen")


@unittest.skipUnless(shutil.which("ffmpeg"), "needs FFmpeg")
class InTheFilm(unittest.TestCase):
    """A red square walks from left to right, then a cut: now it stands on the left."""

    @classmethod
    def setUpClass(cls):
        cls.tmp = Path(tempfile.mkdtemp())
        cls.f = cls.tmp / "walk.mp4"
        p = subprocess.Popen(["ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", "640x360", "-r", "30", "-i", "-", "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", str(cls.f)], stdin=subprocess.PIPE)
        for i in range(240):
            t, a = i / 30, np.empty((360, 640, 3), np.uint8)
            a[:] = (40, 70, 120) if t < 6 else (90, 150, 60)
            x = round(640 * cls.where(t))
            a[140:200, x - 25:x + 25] = (230, 30, 30)
            p.stdin.write(a.tobytes())
        p.stdin.close()
        p.wait()

    @staticmethod
    def where(t):
        return float(np.interp(t, [0, 1.5, 4.5, 6], [0.2, 0.2, 0.8, 0.8])) if t < 6 else 0.15

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def setUp(self):
        self.it = {"id": "aaaaaaaaaaaa", "kind": "video", "name": "walk.mp4", "path": str(self.f), "w": 640, "h": 360, "duration": 8, "has_audio": False, "fps": 30}
        for p in (mock.patch.object(reframe, "Faces", Red), mock.patch.object(studio, "media", lambda: {"aaaaaaaaaaaa": self.it}), mock.patch.object(studio, "DERIVED", self.tmp / "derived")):
            p.start()
            self.addCleanup(p.stop)

    def in_frame(self, got, t, part=0.31640625):
        """Where the square is inside the frame, side to side."""
        k = (got.get("kf") or {}).get("fx")
        fx = got["fx"]
        if k:
            i = max((j for j, q in enumerate(k) if q[0] <= t + 1e-6), default=0)
            a, b = k[i], k[min(i + 1, len(k) - 1)]
            fx = a[1] if len(a) == 3 or a is b else a[1] + (b[1] - a[1]) * (t - a[0]) / (b[0] - a[0])
        return (self.where(t) - fx * (1 - part)) / part

    def test_it_stays_in_the_frame_and_the_cut_is_exact(self):
        got = reframe.frame(self.f, "video", 0, 8, (640, 360), (1080, 1920))
        for t in np.arange(0, 7.95, 0.1):
            if abs(t - 6) > 0.05:
                self.assertTrue(0.12 < self.in_frame(got, t) < 0.88, f"{t:.1f} s: {self.in_frame(got, t):.2f}")
        k = got["kf"]["fx"]
        cut = next(q for a, q in zip(k, k[1:]) if len(a) == 3 and a[2] == -1)
        self.assertAlmostEqual(cut[0], 6, delta=0.034)
        self.assertLess(cut[1], 0.05)

    def test_speed_and_a_fixed_frame(self):
        fast = reframe.frame(self.f, "video", 0, 8, (640, 360), (1080, 1920), speed=2)
        self.assertAlmostEqual(next(q[0] for a, q in zip(fast["kf"]["fx"], fast["kf"]["fx"][1:]) if len(a) == 3), 3, delta=0.02)
        self.assertNotIn("kf", reframe.frame(self.f, "video", 0, 8, (640, 360), (1080, 1920), still=True))
        self.assertEqual(reframe.frame(self.f, "video", 0, 8, (640, 360), (1920, 1080)), {"fx": 0.5, "fy": 0.5})

    def test_the_answer_is_kept_and_goes_along_to_another_shape(self):
        c = {"id": "c1", "media": "aaaaaaaaaaaa", "in": 0, "out": 8, "speed": 1, "volume": 1, "fit": "cover", "kf": {"s": [[0, 1], [1, 1.1]]}}
        got = studio_ai._reframe("p", {"w": 1080, "h": 1920, "clips": [c]}, {})
        self.assertEqual(got["moving"], 1)
        self.assertEqual(got["focus"]["c1"]["kf"]["s"], c["kf"]["s"], "other moves stay")
        with mock.patch.object(reframe, "frame", side_effect=AssertionError("looked again")):
            studio_ai._reframe("p", {"w": 1080, "h": 1920, "clips": [c]}, {})
            wide = reframe.film({"w": 1080, "h": 1920, "clips": [{**c, **got["focus"]["c1"]}]}, (1080, 1080), studio.media())
            self.assertIsNone(reframe.film({"w": 640, "h": 360, "clips": [c]}, (1080, 1350), studio.media(), look_only=True))
        for t in np.arange(0, 7.9, 0.25):
            if abs(t - 6) > 0.05:
                self.assertTrue(0.1 < self.in_frame(wide[0], t, 0.5625) < 0.9, t)

    def test_the_export_draws_what_was_worked_out(self):
        """With and without the picture engine (a color look): the red square is where the numbers say."""
        c = {"id": "c1", "media": "aaaaaaaaaaaa", "in": 0, "out": 8, "speed": 1, "volume": 1, "fit": "cover"}
        c.update(studio_ai._reframe("p", {"w": 360, "h": 640, "clips": [c]}, {})["focus"]["c1"])
        ts = [0.5, 2.5, 3.5, 5.5, 5.95, 6.05, 7.5]
        for look in (None, {"adjust": {"contrast": 0.1}}):
            pr = {"id": "p", "name": "x", "bg": "#000000", "w": 360, "h": 640, "fps": 30, "clips": [{**c, **({"look": look} if look else {})}], "texts": [], "overlays": [], "audio": [], "adjust": []}
            with Folder() as d:
                studio.composition(pr, Path(d))
                for t, im in stills.stills(Path(d), ts, 180)[0]:
                    a = np.asarray(im.convert("RGB")).astype(int)
                    m = (a[..., 0] > 150) & (a[..., 1] < 110) & (a[..., 2] < 110)
                    self.assertGreater(m.sum(), 50, f"{t}: the square is not in the picture")
                    self.assertAlmostEqual(float(np.nonzero(m)[1].mean()) / a.shape[1], self.in_frame(c, t), delta=0.03, msg=f"{t} s, look {look}")


if __name__ == "__main__":
    unittest.main()
