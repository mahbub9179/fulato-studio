"""Camera moves: the point stays in its place, the curve is the named one, the way back lands where it began, cuts keep the curve, and the exported picture moves by parts of a pixel."""
import re
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import numpy as np

from fulato_studio import accounts, ai_edit, camera, studio
from tests.page import PageTest

ROOT = Path(__file__).resolve().parent.parent
TRUE = {"expo.out": lambda u: 1 - 2 ** (-10 * u), "power3.out": lambda u: 1 - (1 - u) ** 4, "back.out": lambda u: 1 + 2.70158 * (u - 1) ** 3 + 1.70158 * (u - 1) ** 2,
        "cubic": lambda u: 4 * u ** 3 if u < 0.5 else 1 - (2 - 2 * u) ** 3 / 2, "linear": lambda u: u}


def at(kf, t, tf=None):
    return {k: camera.value(kf.get(k), t, {"s": 1, "x": 0, "y": 0, **(tf or {})}[k]) for k in "sxy"}


class Moves(unittest.TestCase):
    def test_there_stay_and_back(self):
        kf = camera.move({}, 10, 2, {"duration": 0.5, "to_scale": 1.5, "x": 0.8, "y": 0.3, "hold": 1, "return_duration": 0.5, "ease": "expo.out"})
        for t in np.linspace(0, 10, 201):
            v = at(kf, t)
            for k, p in (("x", 0.8), ("y", 0.3)):  # the point stays where it is, all the time
                self.assertAlmostEqual(v[k] + (p - 0.5) * v["s"], p - 0.5, delta=2e-4)
        self.assertEqual([round(at(kf, t)["s"], 3) for t in (0, 2, 2.5, 3.5, 4, 9)], [1, 1, 1.5, 1.5, 1, 1])

    def test_the_named_curves_are_the_real_ones(self):
        for name, f in TRUE.items():
            kf = camera.move({}, 10, 1, {"duration": 1, "to_scale": 2, "return_duration": 0, "ease": name})
            kf = studio._kf(kf, 10)  # as the studio saves it
            self.assertLess(max(abs(at(kf, 1 + u)["s"] - 1 - f(u)) for u in np.linspace(0, 1, 41)), 0.004, name)
        page = dict(re.findall(r"\['([\w.]+)', '[^']+', (\[[^\]]*\])\]", (ROOT / "app/src/studio/ease.ts").read_text(encoding="utf-8")))
        self.assertEqual({k: [float(n) for n in v.strip("[]").split(",") if n.strip()] for k, v in page.items()}, camera.EASES)

    def test_a_clip_that_is_already_moved_and_a_second_move(self):
        tf = {"s": 1.2, "x": 0.05, "y": 0}
        kf = camera.move({"tf": tf}, 10, 1, {"to_scale": 1.8, "x": 0.4, "duration": 0.4, "hold": 1, "return_duration": 0.4})
        self.assertAlmostEqual(at(kf, 0, tf)["s"], 1.2)
        self.assertAlmostEqual(at(kf, 9, tf)["s"], 1.2)
        self.assertAlmostEqual(at(kf, 9, tf)["x"], 0.05)
        both = camera.move({"tf": tf, "kf": kf}, 10, 5, {"to_scale": 1.5, "return_duration": 0})
        self.assertAlmostEqual(at(both, 1.4, tf)["s"], 1.8)
        self.assertAlmostEqual(at(both, 9, tf)["s"], 1.5)
        inside = camera.move({"kf": camera.move({}, 10, 0, {"duration": 10, "to_scale": 1.2, "ease": "linear", "return_duration": 0})}, 10, 4, {"to_scale": 1.6, "duration": 0.3, "hold": 0.4, "return_duration": 0.3})
        for t in (1, 3.9, 5.1, 8):  # a punch in the middle of a slow drift: the drift goes on as if nothing happened
            self.assertAlmostEqual(at(inside, t)["s"], 1 + 0.02 * t, delta=0.002)

    def test_a_hard_punch_and_edges(self):
        kf = camera.move({}, 5, 2, {"duration": 0, "to_scale": 1.4, "hold": 1, "return_duration": 0})
        self.assertAlmostEqual(at(kf, 1.99)["s"], 1)
        self.assertAlmostEqual(at(kf, 2)["s"], 1.4)
        self.assertAlmostEqual(at(kf, 5)["s"], 1.4)
        for o in ({"to_scale": 1.4, "ease": "back.out"}, {"from_scale": 1.4, "to_scale": 1, "ease": "back.out", "return_duration": 0}):
            kf = camera.move({}, 5, 1, o)
            self.assertGreaterEqual(min(at(kf, t)["s"] for t in np.linspace(0, 5, 301)), 0.9985)  # a swing never shows the edge of the picture

    def test_what_does_not_fit_is_said(self):
        for o, say in (({"ease": "jump"}, "expo.out"), ({"to_scale": 9}, "to_scale"), ({"duration": 6}, "left"), ({"x": 0, "to_scale": 4}, "edge"), ({"x": "left"}, "number")):
            with self.assertRaises(accounts.Problem) as e:
                camera.move({}, 5, 1, o)
            self.assertIn(say, str(e.exception))

    def test_a_cut_keeps_the_curve(self):
        for ease in camera.EASES:
            kf = camera.move({}, 6, 1, {"duration": 2, "to_scale": 1.5, "x": 0.9, "ease": ease, "hold": 0.5, "return_duration": 1})
            a, b = ai_edit._kf_cut(kf, 1.7, True), ai_edit._kf_cut(kf, 1.7, False)
            for t in np.linspace(0, 6, 61):
                self.assertAlmostEqual(at(a, t)["s"] if t <= 1.7 else at(b, t - 1.7)["s"], at(kf, t)["s"], delta=0.0015, msg=ease)

    def test_as_a_step(self):
        with mock.patch.object(studio, "media", lambda *a, **k: {"v": {"name": "a.mp4", "kind": "video", "duration": 10.0, "has_audio": True, "w": 1920, "h": 1080}}):
            pr = {"id": "p", "w": 1920, "h": 1080, "fps": 30, "clips": [], "texts": [], "audio": [], "overlays": [], "adjust": [], "marks": []}
            ai_edit.step(pr, {"op": "add_clip", "media": "v", "out": 4})
            b = ai_edit.step(pr, {"op": "add_clip", "media": "v", "out": 5})[0]
            self.assertEqual(ai_edit.step(pr, {"op": "camera_move", "start": 5, "duration": 0.4, "to_scale": 1.3, "x": 0.6, "y": 0.4, "hold": 1, "return_duration": 0.3, "ease": "back.out"}), [b])
            self.assertAlmostEqual(at(pr["clips"][1]["kf"], 1.4)["s"], 1.3)
            with self.assertRaises(accounts.Problem):
                ai_edit.step(pr, {"op": "camera_move", "start": 5, "scale": 2})


class Picture(unittest.TestCase):
    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="fulato-studio-test-"))
        self.addCleanup(shutil.rmtree, self.dir, True)
        for k, v in (("MEDIA", self.dir / "media.json"), ("DERIVED", self.dir / "derived"), ("PROJECTS", self.dir / "projects"), ("HISTORY", self.dir / "history")):
            p = mock.patch.object(studio, k, v)
            p.start()
            self.addCleanup(p.stop)

    def test_the_picture_moves_by_parts_of_a_pixel(self):
        lines = ",".join(f"drawbox=x={x}:y=0:w=3:h=360:color=white:t=fill" for x in (100, 560))
        src = self.dir / "lines.mp4"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"color=0x202020:s=640x360:r=30:d=3,{lines}", "-crf", "8", "-pix_fmt", "yuv420p", str(src)], check=True, creationflags=studio.NO_WINDOW)
        pr = {**studio.create("owner", "Lines", "16:9", [studio.add_media(src, "owner")["id"]]), "w": 640, "h": 360}
        want = pr["clips"][0]["kf"] = camera.move(pr["clips"][0], 3, 0.5, {"duration": 2, "to_scale": 1.06, "x": 0.5, "return_duration": 0, "ease": "cubic"})
        d, out = self.dir / "cam", self.dir / "cam.mp4"
        studio.composition(pr, d)
        r = subprocess.run([str(x) for x in studio.engine_cmd("render", d, "-o", out, "--fps", 30, "--quality", "delivery")], capture_output=True, text=True, env=studio.engine_env(), creationflags=studio.NO_WINDOW)
        self.assertTrue(out.exists(), r.stderr[-400:])
        raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(out), "-pix_fmt", "gray", "-f", "rawvideo", "-"], capture_output=True, creationflags=studio.NO_WINDOW).stdout
        row = np.frombuffer(raw, np.uint8).reshape(-1, 360, 640)[:, 100:260].astype(float).mean(1)
        off = []
        for n, line in enumerate(row):
            s = at(want, n / 30)["s"]
            for x in (101.5, 561.5):
                p = (x - 320) * s + 320
                a = int(p) - 8
                v = np.clip(line[a:a + 17] - 45, 0, None)
                off.append((v * np.arange(17)).sum() / v.sum() + a + 0.5 - p)
        self.assertEqual(len(row), 90)
        self.assertLess(np.sqrt(np.mean(np.square(off))), 0.1, "the picture jumps from pixel to pixel")

class Panel(PageTest):
    def test_the_panel_in_the_editor(self):
        pid = self.film([{"media": self.clip(), "out": 4}])
        pg = self.page(pid)
        self.assertTrue(self.until(pg, "!!document.querySelector('[data-id=c0]')"))
        self.assertTrue(self.until(pg, "(()=>{const c=document.querySelector('[data-id=c0]'),r=c.getBoundingClientRect(),o={bubbles:true,clientX:r.x+20,clientY:r.y+10,button:0};c.dispatchEvent(new PointerEvent('pointerdown',o));c.dispatchEvent(new PointerEvent('pointerup',o));c.dispatchEvent(new MouseEvent('click',o));const b=[...document.querySelectorAll('button')].filter(x=>x.textContent.trim()==='Animation').at(-1);b&&b.click();return !!document.querySelector('.cm')})()"))
        pg.run("(()=>{const e=document.querySelector('.cm-aim'),b=e.getBoundingClientRect();e.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,clientX:b.x+b.width*.75,clientY:b.y+b.height*.25}));dispatchEvent(new PointerEvent('pointerup'))})()")
        pg.run("[...document.querySelectorAll('.cm button')].find(x=>x.textContent.includes('Add at the playhead')).click()")
        kf = {}
        for _ in range(60):
            kf = self.api(f"/api/video/studio/projects/{pid}")["project"]["clips"][0].get("kf") or {}
            if kf:
                break
            pg.run("new Promise(r=>setTimeout(r,200))")
        self.assertEqual(max(p[1] for p in kf["s"]), 1.25)
        self.assertAlmostEqual(min(p[1] for p in kf["x"]), -0.25 * 0.25, delta=0.003)


if __name__ == "__main__":
    unittest.main()
