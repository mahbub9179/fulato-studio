"""The LUTs that come with the studio, and the ones a person brings."""
import base64
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import numpy as np

from fulato_studio import luts_made, studio_ai, studio_gfx


class Luts(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name) / "luts"
        p = mock.patch.object(studio_ai, "LUTS", self.dir)
        p.start()
        self.addCleanup(p.stop)

    def test_every_recipe_is_a_good_picture(self):
        seen = []
        self.assertGreaterEqual(len(luts_made.IDS), 50)
        self.assertEqual(len({n for _, n, _ in luts_made.LUTS}), len(luts_made.LUTS))
        for lid, (cat, name, r) in luts_made.IDS.items():
            t = luts_made.table(lid, 17)
            self.assertTrue(np.isfinite(t).all() and t.min() >= 0 and t.max() <= 1, name)
            gray = np.array([t[i, i, i] @ luts_made.Y for i in range(17)])
            self.assertTrue((np.diff(gray) > -0.002).all(), f"{name}: something darker became lighter")
            self.assertGreater(gray[-1] - gray[0], 0.7, name)
            step = max(np.abs(np.diff(t, axis=a)).max() for a in range(3))
            self.assertLess(step, 0.4, f"{name}: a hard edge between two colors")
            if "mono" in r and "tone" not in r:
                self.assertLess(np.ptp(t, axis=-1).max(), 1e-6, name)
            seen.append(t)
        plain = np.stack(np.meshgrid(*[np.linspace(0, 1, 17)] * 3, indexing="ij")[::-1], -1)
        for i, a in enumerate(seen):
            self.assertGreater(np.abs(a - plain).mean(), 0.008, f"{luts_made.LUTS[i][1]} changes nothing")
            for j in range(i):
                self.assertGreater(np.abs(a - seen[j]).mean(), 0.004, f"{luts_made.LUTS[i][1]} is {luts_made.LUTS[j][1]}")

    def test_the_file_is_made_when_it_is_used(self):
        lid = next(iter(luts_made.IDS))
        self.assertFalse(self.dir.exists())
        self.assertIn(lid, [x["id"] for x in studio_ai.luts("anyone", False)])
        self.assertEqual(studio_ai.lut_opts({"id": lid, "amt": 0.5}), {"id": lid, "amt": 0.5})
        f = studio_ai.lut_file(lid)
        lines = f.read_text(encoding="utf-8").splitlines()
        self.assertEqual((lines[1], len(lines) - 2), (f"LUT_3D_SIZE {luts_made.SIZE}", luts_made.SIZE ** 3))
        self.assertTrue(studio_gfx._ID.fullmatch(lid))
        self.assertRaises(studio_ai.Problem, studio_ai.delete_lut, lid, "admin", True)
        self.assertIsNone(studio_ai.lut_file("0123456789"))

    def test_a_table_of_ones_own(self):
        n = 5
        rows = "\n".join(f"{(n - 1 - r) / (n - 1)} {g / (n - 1)} {b / (n - 1)}" for b in range(n) for g in range(n) for r in range(n))
        x = studio_ai.add_lut("Red upside down.cube", f"LUT_3D_SIZE {n}\n{rows}\n".encode(), "me")
        self.assertEqual(studio_ai.luts("me", False)[0]["name"], "Red upside down")
        self.assertNotIn(x["id"], [q["id"] for q in studio_ai.luts("other", False)])
        small = studio_ai.small_luts("me", False)
        self.assertEqual(len(small), len(luts_made.IDS) + 1)
        t = np.frombuffer(base64.b64decode(small[x["id"]]), np.uint8).reshape(9, 9, 9, 3)
        self.assertEqual((list(t[0, 0, 0]), list(t[0, 0, 8]), list(t[8, 8, 0])), ([255, 0, 0], [0, 0, 0], [255, 255, 255]))
        studio_ai.delete_lut(x["id"], "me", False)
        self.assertEqual(len(studio_ai.luts("me", False)), len(luts_made.IDS))


if __name__ == "__main__":
    unittest.main()
