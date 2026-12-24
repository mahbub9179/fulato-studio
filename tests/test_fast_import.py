"""The small editing copy, and the times of spoken words."""
import importlib.util
import subprocess
import tempfile
import unittest
from pathlib import Path

import numpy as np

from fulato_studio import studio, studio_fast

ROOT = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("autoedit", ROOT / "skills" / "video-edit" / "autoedit.py")
autoedit = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(autoedit)


class FastImport(unittest.TestCase):
    def test_small_copy_on_the_processor_and_turned(self):
        with tempfile.TemporaryDirectory() as d:
            src, out = Path(d) / "a.mp4", Path(d) / "b.mp4"
            subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=1920x1080:r=30:d=0.5", "-c:v", "libx264", "-preset", "ultrafast", str(src)], check=True)
            self.assertTrue(studio_fast.small_copy(src, out, 1920, 1080, 720, 28, 15, False, hw=False))
            p = studio.probe(out)
            self.assertEqual((p["w"], p["h"]), (1280, 720))
            self.assertAlmostEqual(p["duration"], 0.5, delta=0.05)

    def test_the_processor_is_always_a_way(self):
        self.assertIn(studio_fast.encoder(), studio_fast.H264)
        self.assertGreaterEqual(studio_fast.workers(), 1)
        self.assertTrue(studio_fast.works("libx264"))


class Words(unittest.TestCase):
    def test_first_words_start_with_the_voice(self):
        x = np.random.default_rng(1).standard_normal(autoedit.RATE * 6).astype(np.float32) * 0.001
        for a, b in ((1.0, 2.0), (4.0, 5.0)):
            t = np.arange(int((b - a) * autoedit.RATE)) / autoedit.RATE
            x[int(a * autoedit.RATE):int(b * autoedit.RATE)] += (0.3 * np.sin(2 * np.pi * 220 * t)).astype(np.float32)
        got = autoedit.on_time([{"w": "one", "s": 0.6, "e": 1.5}, {"w": "two", "s": 1.5, "e": 3.4}, {"w": "three", "s": 4.3, "e": 5.0}], x)
        self.assertAlmostEqual(got[0]["s"], 1.0, delta=0.05)
        self.assertAlmostEqual(got[1]["e"], 2.05, delta=0.1)
        self.assertAlmostEqual(got[2]["s"], 4.0, delta=0.05)

    def test_silence_needs_no_model(self):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "s.wav"
            subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "anullsrc=r=16000:cl=mono", "-t", "2", str(f)], check=True)
            self.assertEqual(autoedit.transcribe(f, "auto")[0], [])


if __name__ == "__main__":
    unittest.main()
