"""Storyboards: a board from words, and the timeline that is built from it. The voice is a tone here, so no voice model is needed."""
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from fulato_studio import ai_edit, ai_tools, studio, studio_prod, studio_tools
from fulato_studio import storyboard as sb

SCRIPT = """The lighthouse is quiet before sunrise. Only the waves are awake.

# The climb
By noon the stairs feel endless. There are two hundred of them. Nobody counts twice."""


class App:
    class hub:
        said = []

        @classmethod
        def emit(cls, kind, **k):
            cls.said.append((kind, k))
    cfg = {}


class Words(unittest.TestCase):
    def test_script(self):
        b = sb.plan(script=SCRIPT)
        self.assertGreaterEqual(len(b["scenes"]), 2)
        self.assertEqual(" ".join(" ".join(s["say"] for s in b["scenes"]).split()), " ".join(x for x in SCRIPT.replace("# The climb", "").split()), "every word is spoken, once")
        self.assertIn("The climb", [s["head"] for s in b["scenes"]])
        for s in b["scenes"]:
            self.assertTrue(s["head"] and s["find"])
            self.assertGreaterEqual(s["secs"], sb.speaking(s["say"]))

    def test_topic(self):
        b = sb.plan("how to repair a bicycle tire", secs=60)
        self.assertAlmostEqual(sum(s["secs"] for s in b["scenes"]), 60, delta=3)
        self.assertTrue(all(s["note"] and not s["say"] for s in b["scenes"]), "facts are asked for, not made up")
        self.assertIn("bicycle", b["scenes"][0]["find"])

    def test_other_languages(self):
        for t in ("Der Zug f\u00e4hrt um acht. Wir warten am Gleis.", "\u6771\u4eac\u306f\u96e8\u3067\u3059\u3002\u99c5\u3067\u5f85\u3061\u307e\u3059\u3002", "\u0627\u0644\u0642\u0637\u0627\u0631 \u064a\u0635\u0644 \u0645\u0633\u0627\u0621. \u0646\u0646\u062a\u0638\u0631 \u0647\u0646\u0627."):
            b = sb.plan(script=t)
            self.assertTrue(b["scenes"][0]["say"] and b["scenes"][0]["head"], t)

    def test_nothing(self):
        for bad in ({}, {"topic": "  "}, {"script": "\n\n"}):
            with self.assertRaises(studio.Problem):
                sb.plan(**bad)

    def test_clean(self):
        b = sb.clean({"mood": "nope", "voice": "", "scenes": [{"secs": 9999, "move": "spin", "head": "x" * 500, "junk": 1}, "no", {"id": "<b>"}] + [{}] * 200, "junk": 2})
        self.assertEqual((b["mood"], b["voice"], len(b["scenes"])), ("lofi", "auto", sb.MOST))
        self.assertEqual((b["scenes"][0]["secs"], b["scenes"][0]["move"], len(b["scenes"][0]["head"])), (120, "auto", 90))
        self.assertNotIn("junk", b["scenes"][0])
        self.assertEqual(sb.clean(None)["scenes"], [])
        self.assertEqual(studio_prod.clean({"board": b})["board"]["scenes"][0]["secs"], 120, "a project keeps its board")

    def test_captions(self):
        l = sb.lines("One two three four five six seven. Eight nine.", 2, 8)
        self.assertAlmostEqual(l[0][1], 2)
        self.assertAlmostEqual(l[-1][1] + l[-1][2], 8)
        self.assertEqual(" ".join(x[0] for x in l), "One two three four five six seven. Eight nine.")
        self.assertEqual(sb.spoken_at("Feel endless", "The stairs FEEL, endless.") is not None, True)


class Timeline(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        d = Path(cls.tmp.name)
        cls.saved = {k: getattr(studio, k) for k in ("PROJECTS", "MEDIA", "DERIVED", "HISTORY")}
        for k in cls.saved:
            setattr(studio, k, d / getattr(studio, k).name)
        studio.PROJECTS.mkdir(exist_ok=True)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc=s=640x360:r=30", "-t", "4", "-pix_fmt", "yuv420p", str(d / "Lighthouse at dawn.mp4")], check=True)
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "sine=f=300", "-t", "3", str(d / "voice.wav")], check=True)
        cls.film = studio.add_media(d / "Lighthouse at dawn.mp4", ai_tools.UID)["id"]
        cls.voice = studio.add_media(d / "voice.wav", ai_tools.UID)

    @classmethod
    def tearDownClass(cls):
        for k, v in cls.saved.items():
            setattr(studio, k, v)
        cls.tmp.cleanup()

    def setUp(self):
        for p in (mock.patch.object(studio_tools, "speak", lambda *a: self.voice), mock.patch("fulato_studio.voices.need", lambda *a: ""), mock.patch("fulato_studio.free_media.search", side_effect=AssertionError("the internet was asked"))):
            p.start()
            self.addCleanup(p.stop)

    def test_build(self):
        told = []
        r = sb.build(sb.plan(script=SCRIPT), 1080, 1920, 30, ai_tools.UID, True, lambda p, s: told.append(p))
        self.assertEqual(told, sorted(told))
        self.assertEqual(r["clips"][0]["media"], self.film, "the person's own file is found by its name")
        self.assertTrue(all(c["volume"] == 0 for c in r["clips"]))
        self.assertAlmostEqual(r["secs"], sum(ai_edit.length(c) for c in r["clips"]), delta=0.05)
        end = max(x["start"] + x["dur"] for x in r["texts"])
        self.assertLessEqual(end, r["secs"] + 0.01)
        rows = {}
        for x in sorted(r["texts"], key=lambda x: x["start"]):  # nothing lies on something else
            self.assertGreaterEqual(x["start"], rows.get(x["row"], 0) - 0.011)
            rows[x["row"]] = x["start"] + x["dur"]
        self.assertEqual(sum(bool(a.get("duck")) for a in r["audio"]), 1, "the music makes room for the voice")
        self.assertTrue(r["notes"], "a scene without a picture is told")

    def test_long_scene_short_clip(self):
        r = sb.build({"voice": "none", "music": False, "scenes": [{"secs": 11, "media": self.film, "move": "none"}]}, 1920, 1080, 25, ai_tools.UID, True)
        self.assertAlmostEqual(r["secs"], 11, delta=0.05)
        self.assertGreater(len(r["clips"]), 1)
        self.assertEqual((r["audio"], r["texts"]), ([], []))
        for c in r["clips"]:
            self.assertGreaterEqual(c["in"], 0)
            self.assertLessEqual(c["out"], 4.05)

    def test_stop_and_refuse(self):
        def halt(*a):
            raise sb.Stopped
        with self.assertRaises(sb.Stopped):
            sb.build(sb.plan(script=SCRIPT), 1080, 1920, 30, ai_tools.UID, True, halt)
        for bad in ({"scenes": []}, {"voice": "clone", "scenes": [{"say": "x"}]}, {"voice": "nobody", "scenes": [{"say": "x"}]}):
            with self.assertRaises(studio.Problem):
                sb.build(bad, 1080, 1920, 30, ai_tools.UID, True)

    def test_tool(self):
        who = {"app": "You", "where": "This computer"}
        got = ai_tools._plan(App, who, {"scenes": [{"secs": 3, "head": "Up we go", "find": "lighthouse", "say": "Up we go, step by step."}], "mood": "calm", "music": False, "build": True, "aspect": "16:9", "name": "Tower"})
        pr = next(p for p in map(studio._read, studio.PROJECTS.glob("*.json")) if p["name"] == "Tower")
        self.assertEqual((pr["prod"]["board"]["mood"], len(pr["clips"])), ("calm", 1))
        self.assertIn(pr["id"], got["link"])
        with self.assertRaisesRegex(ai_tools.Problem, "already has a timeline"):
            ai_tools._plan(App, who, {"project": pr["id"], "build": True})
        self.assertIn("board", ai_tools._plan(App, who, {"project": pr["id"], "topic": "How to climb"}))
        self.assertGreater(len(studio.get(pr["id"], ai_tools.UID, True)["prod"]["board"]["scenes"]), 3)


if __name__ == "__main__":
    unittest.main()
