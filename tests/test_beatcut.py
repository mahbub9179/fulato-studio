"""Cutting to the beat: a click track with a known tempo, clips whose cuts are off, and every cut (and the middle of a transition) has to land on a click."""
import json
import shutil
import subprocess
import unittest
from pathlib import Path
from unittest import mock

from fulato_studio import accounts, ai_edit, beatcut, camera, studio, studio_ai
from tests.page import QUIET, Folder, PageTest

FILES = {"song": {"kind": "audio", "name": "song.wav", "duration": 30, "path": "x"}, "vid": {"kind": "video", "name": "a.mp4", "duration": 20, "w": 1920, "h": 1080, "has_audio": True, "path": "x"},
         "short": {"kind": "video", "name": "b.mp4", "duration": 1.05, "w": 1920, "h": 1080, "path": "x"}, "pic": {"kind": "image", "name": "c.png", "duration": 0, "w": 100, "h": 100, "path": "x"}}
BEATS = [round(0.5 * i, 3) for i in range(60)]  # 120 beats a minute


def clip(i, media="vid", a=2.0, b=4.0, **more):
    return {"id": i, "media": media, "in": a, "out": b, "speed": 1, "volume": 1, "fit": "cover", **more}


def film(*clips, **more):
    return {"clips": list(clips), "texts": [], "overlays": [], "adjust": [], "marks": [], "audio": [{"id": "m", "media": "song", "start": 0, "in": 0, "out": 30, "volume": 1}], **more}


class OnTheBeat(unittest.TestCase):
    def setUp(self):
        for p in (mock.patch.object(studio, "media", lambda: FILES), mock.patch.object(studio_ai, "beats_of", lambda m: {"bpm": 120.0, "beats": BEATS})):
            p.start()
            self.addCleanup(p.stop)

    def near(self, t, every=1):
        return min(abs(t - b) for b in BEATS[::every])

    def test_every_cut_lands_on_a_beat(self):
        pr = film(clip("a", b=3.87), clip("b", "pic", 0, 2.31), clip("c", a=1, b=4.4, speed=2), clip("d"), audio=[{"id": "m", "media": "song", "start": 0.2, "in": 1.1, "out": 30, "volume": 1}])
        r = beatcut.cut(pr, BEATS, "song")
        self.assertEqual((r["on_the_beat"], r["cuts"], r["moved"]), (3, 3, 3))
        for s in studio.clip_starts(pr["clips"])[1:]:
            self.assertLess(self.near(s - 0.2 + 1.1), 0.002)
        self.assertEqual(pr["clips"][-1], clip("d"))  # the last clip keeps its length
        again = beatcut.cut(pr, BEATS, "song")
        self.assertEqual((again["on_the_beat"], again["moved"]), (3, 0))  # nothing left to do

    def test_every_fourth_beat_and_a_file_that_is_too_short(self):
        pr = film(clip("a", b=4.9), clip("s", "short", 0, 1.0), clip("b", b=5.2), clip("c"))
        r = beatcut.cut(pr, BEATS, "song", 4)
        st = studio.clip_starts(pr["clips"])
        self.assertLess(self.near(st[1], 4), 0.002)
        self.assertLessEqual(pr["clips"][1]["out"], 1.05)  # never longer than its file
        self.assertLess(self.near(st[3], 4), 0.002)  # and the next cut is on the beat again
        self.assertEqual(r["on_the_beat"], 2)

    def test_the_middle_of_a_transition(self):
        pr = film(clip("a", b=3.9), clip("b", b=4.3, trans={"kind": "fade", "dur": 0.6}), clip("c", trans={"kind": "wipe", "dur": 0.4}))
        beatcut.cut(pr, BEATS, "song")
        st = studio.clip_starts(pr["clips"])
        for s, d in ((st[1], 0.6), (st[2], 0.4)):
            self.assertLess(self.near(s + d / 2), 0.002)

    def test_what_lies_over_a_clip_goes_with_it(self):
        pr = film(clip("a", b=3.8), clip("b", b=4.3), clip("c"), texts=[{"id": "t", "text": "x", "start": 2.0, "dur": 1}, {"id": "k1", "text": "a", "cap": True, "start": 1.0, "dur": 0.8}, {"id": "k2", "text": "b", "cap": True, "start": 1.8, "dur": 0.5}],
                  marks=[{"id": "q", "t": 4.3}])
        pr["audio"].append({"id": "w", "media": "vid", "start": 1.8, "in": 0, "out": 1, "volume": 1})
        beatcut.cut(pr, BEATS, "song")
        st = studio.clip_starts(pr["clips"])
        self.assertAlmostEqual(pr["texts"][0]["start"], st[1] + 0.2, 3)
        self.assertAlmostEqual(pr["marks"][0]["t"], st[2] + 0.2, 3)
        self.assertAlmostEqual(pr["audio"][1]["start"], st[1], 3)
        self.assertEqual(pr["audio"][0]["start"], 0)  # the music does not move
        k1, k2 = pr["texts"][1:]
        self.assertLessEqual(k1["start"] + k1["dur"], k2["start"] + 1e-6)

    def test_a_push_in_settles_and_leaves_moves_alone(self):
        own = {"s": [[0, 1], [1, 1.4]]}
        pr = film(clip("a", b=3.9), clip("b", b=4.1, tf={"s": 1.2}), clip("c", b=4.2, kf=own), clip("d"))
        r = beatcut.cut(pr, BEATS, "song", punch=0.05)
        self.assertEqual(r["pushed"], ["b", "d"])
        s = pr["clips"][1]["kf"]["s"]
        self.assertAlmostEqual(camera.value(s, 0, 1), 1.26, 3)
        self.assertAlmostEqual(camera.value(s, 0.5, 1), 1.2, 3)
        self.assertEqual(pr["clips"][2]["kf"], own)

    def test_cuts_before_and_after_the_music_stay(self):
        pr = film(*(clip(str(i), b=3.7) for i in range(8)), audio=[{"id": "m", "media": "song", "start": 5, "in": 0, "out": 3, "volume": 1}])
        beatcut.cut(pr, BEATS, "song")
        self.assertEqual([round(c["out"], 3) for c in pr["clips"][:2]], [3.7, 3.7])
        self.assertEqual(round(pr["clips"][6]["out"], 3), 3.7)

    def test_as_a_step_and_what_it_says_when_it_cannot(self):
        pr = film(clip("a", b=3.8), clip("b"))
        self.assertEqual(ai_edit.step(pr, {"op": "cut_to_beats", "punch": 0.05}), ["a", "b"])
        self.assertAlmostEqual(studio.clip_starts(pr["clips"])[1], 2.0, 3)
        for bad, o in ((film(clip("a")), {}), (film(clip("a"), clip("b"), audio=[]), {}), (film(clip("a"), clip("b")), {"every": 3}), (film(clip("a"), clip("b")), {"punch": 2})):
            before = json.dumps(bad)
            with self.assertRaises(accounts.Problem):
                ai_edit.step(bad, {"op": "cut_to_beats", **o})
            self.assertEqual(json.dumps(bad), before)


@unittest.skipUnless(shutil.which("ffmpeg"), "needs ffmpeg")
class RealMusic(unittest.TestCase):
    def test_clicks_are_heard_where_they_are(self):
        with Folder() as d, mock.patch.object(studio_ai, "BEATS", Path(d) / "beats"), mock.patch.object(studio, "media_path", lambda m: Path(d) / "c.wav"):
            subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "aevalsrc='if(lt(mod(t,0.5),0.03),sin(2*PI*900*t)*exp(-90*mod(t,0.5)),0)':d=16:s=22050", str(Path(d) / "c.wav")], check=True, **QUIET)
            r = studio_ai.beats_of("x")
        self.assertAlmostEqual(r["bpm"], 120, delta=4)
        self.assertGreater(len(r["beats"]), 20)
        self.assertLess(max(min(t % 0.5, 0.5 - t % 0.5) for t in r["beats"]), 0.05)


class Button(PageTest):
    def test_one_click_in_the_toolbar(self):
        v = self.clip(seconds=6)
        s = self.clip("song.mp4", "color=black:s=64x64:r=10", 12, "aevalsrc='if(lt(mod(t,0.5),0.03),sin(2*PI*900*t)*exp(-90*mod(t,0.5)),0)':s=44100")
        pid = self.film([{"media": v, "out": 1.8}, {"media": v, "out": 2.3}, {"media": v, "out": 1.7}, {"media": v, "out": 2}], audio=[{"id": "m", "media": s, "start": 0, "in": 0, "out": 12, "volume": 1}])
        pg = self.page(pid)
        self.until(pg, "!!document.querySelector('[data-beat]')")
        pg.run("document.querySelector('[data-beat]').click()")
        self.until(pg, "/cut(s)? (is|are) on the beat/.test(document.body.innerText)", 180)  # the first time, the beat finder gets itself ready
        self.until(pg, f"fetch('/api/video/studio/projects/{pid}').then(r=>r.json()).then(r=>r.project.clips[0].out!==1.8)", 10)
        pr = self.api(f"/api/video/studio/projects/{pid}")["project"]
        for t in studio.clip_starts(pr["clips"])[1:]:
            self.assertLess(min(t % 0.5, 0.5 - t % 0.5), 0.06)


if __name__ == "__main__":
    unittest.main()
