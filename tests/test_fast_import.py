"""The small editing copy, and the times of spoken words."""
import importlib.util
import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace as Box
from unittest import mock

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

    def test_long_speech_is_cut_where_it_is_quiet(self):
        r = autoedit.RATE
        x = np.random.default_rng(2).standard_normal(r * 40).astype(np.float32) * 0.2
        x[int(11.0 * r):int(11.3 * r)] *= 0.01
        with mock.patch("faster_whisper.vad.get_speech_timestamps", return_value=[{"start": 0, "end": 20 * r}, {"start": 21 * r, "end": 22 * r}, {"start": 30 * r, "end": 31 * r}]):
            got = autoedit.pieces(x)
        self.assertAlmostEqual(got[1], 11.15, delta=0.1)
        self.assertEqual((got[0], got[2:]), (0.0, [got[1], 20.0, 21.0, 22.0, 30.0, 31.0]))  # a pause ends a piece
        with mock.patch("faster_whisper.vad.get_speech_timestamps", return_value=[{"start": 0, "end": 2 * r}, {"start": int(2.1 * r), "end": 4 * r}]):
            self.assertEqual(autoedit.pieces(x), [0.0, 4.0])  # a short breath does not

    def test_a_model_that_ran_out_of_room_listens_in_pieces(self):
        """Whisper stops after 224 tokens, in Bengali in the middle of a letter."""
        seen = []

        class Model:
            max_length = 448

            def __init__(self, *a, **k):
                pass

            def transcribe(self, sound, **k):
                parts = k.get("clip_timestamps")
                seen.append((bool(parts), self.max_length))
                said = [("\u0986\u09ae\u09b0\u09be", 0.2, 0.9), ("\u09b2\u09be\u0997" + ("\u09ac\u09c7" if parts else "\ufffd"), 1.0, 1.6)]
                words = [Box(word=w, start=a, end=b, probability=0.9) for w, a, b in said]
                return [Box(text=" ".join(w for w, *_ in said), words=words, tokens=[0] * (30 if parts else 224), no_speech_prob=0.0, compression_ratio=1.0, avg_logprob=-0.1)], Box(language="hi")

        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "s.wav"
            subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "sine=f=220:r=16000:d=2", str(f)], check=True)
            with mock.patch("faster_whisper.WhisperModel", Model), mock.patch.object(autoedit, "model_here", lambda n: n), mock.patch.object(autoedit, "pieces", lambda s: [0.0, 2.0]):
                words = autoedit.transcribe(f, "hi")[1]
        self.assertEqual([w["w"] for w in words], ["\u0986\u09ae\u09b0\u09be", "\u09b2\u09be\u0997\u09ac\u09c7"])
        self.assertEqual(seen, [(False, 448), (True, 880)])

    def test_half_a_letter_never_reaches_a_caption(self):
        w = lambda t: Box(word=t, start=0, end=1, probability=1)  # noqa: E731
        self.assertEqual([x["w"] for x in autoedit._flat([("", [w("\u09b2\u09be\u0997\ufffd"), w("\ufffd"), w("ok")])])], ["\u09b2\u09be\u0997", "ok"])
        from fulato_studio import studio_ai
        with tempfile.TemporaryDirectory() as d, mock.patch.object(studio_ai, "WORDS", Path(d)), mock.patch.object(studio, "media_path", lambda m: Path(d) / "x.mp4"):
            f = Path(d) / "aa-bn.json"
            f.write_text(json.dumps({"words": [{"w": "\u09b2\ufffd", "s": 0, "e": 1}]}, ensure_ascii=False), encoding="utf-8")  # kept from an older version

            def again(*a, **k):
                f.write_text(json.dumps({"words": [{"w": "new", "s": 0, "e": 1}]}), encoding="utf-8")
                return Box(returncode=0, communicate=lambda timeout: ("", ""), poll=lambda: 0)
            with mock.patch.object(studio_ai.subprocess, "Popen", again), mock.patch("fulato_studio.sandbox.end_with_us"):
                self.assertEqual([x["w"] for x in studio_ai.words_of("aa", "bn")], ["new"])

    def test_silence_needs_no_model(self):
        with tempfile.TemporaryDirectory() as d:
            f = Path(d) / "s.wav"
            subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "anullsrc=r=16000:cl=mono", "-t", "2", str(f)], check=True)
            self.assertEqual(autoedit.transcribe(f, "auto")[0], [])


if __name__ == "__main__":
    unittest.main()
