"""The mask of a cut-out: calm from frame to frame, and only the person who is meant. The large model is not needed here."""
import importlib.util
import unittest
from unittest import mock

HERE = all(importlib.util.find_spec(m) for m in ("torch", "cv2", "numpy"))


@unittest.skipUnless(HERE, "the AI packages are optional")
class Cutout(unittest.TestCase):
    def setUp(self):
        global np, torch, cutout
        import numpy as np
        import torch

        from fulato_studio import cutout

    def test_the_mean_of_a_neighborhood(self):
        import torch.nn.functional as F
        x = torch.rand(1, 1, 40, 60)
        for r in (1, 7, 25):
            torch.testing.assert_close(cutout._boxes(x, r), F.avg_pool2d(x, 2 * r + 1, stride=1, padding=r, count_include_pad=False), atol=1e-5, rtol=1e-4)

    def scene(self, n=12, w=640, h=360):
        """A textured square that walks to the right over a textured wall."""
        import cv2
        rng = np.random.default_rng(3)
        soft = lambda a: cv2.GaussianBlur(a, (0, 0), 2.5)  # noqa: E731
        wall, coat = soft(rng.integers(0, 256, (h, w, 3), np.uint8)), soft(rng.integers(90, 256, (160, 120, 3), np.uint8))
        for i in range(n):
            f, a = wall.copy(), np.zeros((h, w), np.uint8)
            x = 100 + 6 * i
            f[100:260, x:x + 120], a[100:260, x:x + 120] = coat, 255
            yield f, a

    def test_a_trembling_mask_gets_calm(self):
        import cv2
        s, rng, rough, calm = cutout.Steady(640, 360), np.random.default_rng(1), [], []
        for f, a in self.scene(24):
            soft, rim = cv2.GaussianBlur(a, (0, 0), 3).astype(int), cv2.dilate(a, np.ones((15, 15))) != cv2.erode(a, np.ones((15, 15)))
            r = np.clip(soft + rng.integers(-50, 50) * rim, 0, 255).astype(np.uint8)
            rough.append(r - soft.astype(float))
            calm.append(s(f, torch.from_numpy(r)).numpy() - soft.astype(float))
        jump = lambda x: np.abs(np.diff(np.stack(x[3:]), axis=0)).mean()  # noqa: E731
        self.assertLess(jump(calm), 0.8 * jump(rough))

    def test_a_cut_starts_anew(self):
        s = cutout.Steady(640, 360)
        s(np.zeros((360, 640, 3), np.uint8), torch.full((360, 640), 255, dtype=torch.uint8))
        self.assertEqual(int(s(np.full((360, 640, 3), 220, np.uint8), torch.zeros((360, 640), dtype=torch.uint8)).max()), 0)

    def test_the_same_person_all_the_time(self):
        s, frame = cutout.Steady(640, 360, True), np.zeros((360, 640, 3), np.uint8)
        a = torch.zeros((360, 640), dtype=torch.uint8)
        a[50:300, 40:300], a[150:250, 450:520] = 255, 255  # a large building, and somebody small
        out = s(frame, a, (470, 160, 495, 185))
        self.assertEqual((int(out[180, 100]), int(out[200, 480]) > 240), (0, True))
        out = s(frame, a)  # no face in this frame
        self.assertEqual((int(out[180, 100]), int(out[200, 480]) > 240), (0, True))

    def test_the_look_gets_wider_until_the_body_fits(self):
        truth = torch.zeros((1, 360, 640), dtype=torch.uint8)
        truth[:, 60:340, 250:330] = 255
        truth[:, 120:140, 120:460] = 255  # arms far out
        frame, seen = truth[..., None].repeat(1, 1, 1, 3), []

        def look(x):
            seen.append(x.shape[1:3])
            return x[..., 0]
        with mock.patch.object(cutout, "_alpha", look):
            out = cutout._person(frame, (275, 65, 305, 95))
        self.assertTrue(torch.equal(out, truth))
        self.assertTrue(1 < len(seen) <= 4)


if __name__ == "__main__":
    unittest.main()
