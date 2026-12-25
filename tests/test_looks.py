"""Color looks: they are kept for the person, used by name, and a grade is found that brings a clip to the colors of a reference. No file outside of My Libraries is opened."""
import io
import json
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import numpy as np

from fulato_studio import accounts, ai_edit, ai_tools, libraries, looks, studio, studio_shelf
from tests.page import PageTest

BAD = (accounts.Problem, studio.Problem)
HERE = {"where": "This computer", "app": "test"}
WARM = {"adjust": {"exposure": 0.2, "contrast": -0.15, "temperature": 0.5, "saturation": -0.2}, "wheels": {"shadows": {"hue": 210, "amount": 0.3, "level": 0}}}


def shot(seed, w=192, h=108):
    """Something with the colors of a photo: sky, skin, plants, clothes, a wall, wood, each lit from bright to dark."""
    r = np.random.default_rng(seed)
    base = np.array([[.55, .68, .85], [.78, .58, .47], [.25, .38, .18], [.09, .09, .11], [.72, .70, .66], [.45, .32, .22]])
    k = np.kron(r.integers(0, 6, (h // 12, w // 12)), np.ones((12, 12), int))
    return np.clip(base[k] * np.linspace(.45, 1.25, w)[None, :, None], 0, 1).astype(np.float32)


def png(f: Path, x: np.ndarray) -> Path:
    from PIL import Image
    f.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray((x * 255).round().astype(np.uint8)).save(f)
    return f


class Matching(unittest.TestCase):
    def test_a_known_grade_is_found_again(self):
        x = shot(1).reshape(-1, 3)
        want = looks.draw(x, WARM)
        got = looks.solve(x, looks.stats(want))
        self.assertGreater(np.abs(want - x).mean() * 255, 8)
        self.assertLess(np.abs(want - looks.draw(x, got)).mean() * 255, 4)
        self.assertEqual(studio._look(got)["adjust"], {k: v for k, v in got["adjust"].items() if v})  # inside the limits of the sliders

    def test_another_shot_comes_much_closer(self):
        want = looks.stats(looks.draw(shot(1).reshape(-1, 3), WARM))
        x = shot(5).reshape(-1, 3)
        got = looks.solve(x, want)
        self.assertLess(looks.far(looks.stats(looks.draw(x, got)), want), looks.far(looks.stats(x), want) / 2)

    def test_a_shot_that_is_right_already_stays(self):
        x = shot(2).reshape(-1, 3)
        self.assertLess(np.abs(looks.draw(x, looks.solve(x, looks.stats(x))) - x).mean() * 255, 1)


    def test_black_and_white(self):
        x = shot(1).reshape(-1, 3)
        gray = np.repeat((x @ looks.LUMA)[:, None], 3, 1)
        self.assertLess(np.abs(looks.draw(x, looks.solve(x, looks.stats(gray))) - gray).mean() * 255, 2)


class Own(unittest.TestCase):
    """With files and a data folder of their own."""

    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="fulato-studio-test-"))
        self.addCleanup(shutil.rmtree, self.dir, True)
        data = self.dir / "data"
        data.mkdir()
        for o, k, v in ((libraries, "FILE", data / "libraries.json"), (libraries, "DB", data / "libraries.db"), (studio, "MEDIA", data / "media.json"), (studio, "DATA", data), (studio, "DERIVED", data / "derived"),
                        (studio, "PROJECTS", data / "projects"), (studio, "HISTORY", data / "history"), (studio_shelf, "ROOT", data / "shelf")):
            p = mock.patch.object(o, k, v)
            p.start()
            self.addCleanup(p.stop)
        self.ref = png(self.dir / "Brand" / "reference.png", looks.draw(shot(1), WARM))
        self.other = png(self.dir / "Private" / "letter.png", shot(1))
        libraries.add("owner", True, True, str(self.dir / "Brand"), "Brand")
        while libraries._busy:
            pass
        self.mid = studio.add_media(png(self.dir / "clip.png", shot(5)), "owner")["id"]
        self.pr = studio.create("owner", "Test", "16:9", [self.mid])
        self.cid = self.pr["clips"][0]["id"]
        self.app = mock.Mock()

    def call(self, tool, **a):
        with mock.patch.object(ai_tools.work, "begin", return_value=False), mock.patch.object(ai_tools.safety, "halted", return_value=False), mock.patch.object(ai_tools.connect, "allowed", return_value=True):
            return json.loads(ai_tools.call(self.app, HERE, tool, {**({} if tool == "options" else {"project": self.pr["id"]}), **a})[0]["text"])

    def look(self):
        return studio.get(self.pr["id"], "owner", True)["clips"][0]["look"]

    def test_the_picture_is_the_one_that_was_worked_out(self):
        from PIL import Image
        from fulato_studio.engine import stills
        pr = {**self.pr, "w": 192, "h": 108}
        pr["clips"][0].update(look={**WARM, "adjust": {**WARM["adjust"], "highlights": -0.3, "shadows": 0.3, "whites": 0.2, "blacks": 0.2, "tint": 0.2, "vibrance": 0.4}, "intensity": 0.8})
        d = self.dir / "film"
        studio.composition(pr, d)
        got = stills.visit(d, lambda tab, job: tab.shot(500, "png"))[0]
        x = np.asarray(Image.open(io.BytesIO(got)).convert("RGB")).astype(float) / 255
        want = looks.draw(shot(5), pr["clips"][0]["look"])
        self.assertEqual(x.shape, want.shape)
        self.assertLess(np.abs(x - want)[4:-4, 4:-4].mean() * 255, 1.5, "the preview and looks.py do not have the same formulas")

    def test_match_color_by_path_id_and_media(self):
        i = libraries.find("owner", "reference")["found"][0]["id"]
        for ref in (str(self.ref), i, studio.add_media(self.ref, "owner")["id"]):
            got = self.call("match_color", reference_path=ref)
            before, after = got["matched"][1]["difference"]
            self.assertLess(after, before / 2)
            self.assertTrue(self.look()["adjust"])
        half = self.call("match_color", reference_path=str(self.ref), target_ids=[self.cid], strength=0.5)["matched"][1]["difference"]
        self.assertEqual(self.look()["intensity"], 0.5)
        self.assertTrue(after < half[1] < before)
        for bad in ({"target_ids": ["nothing"]}, {"strength": "much"}, {"part": [3]}):
            with self.assertRaises(BAD):
                self.call("match_color", **{"reference_path": str(self.ref), **bad})

    def test_other_files_are_not_opened(self):
        with mock.patch.object(looks.subprocess, "run", side_effect=AssertionError("a file was opened")):
            with self.assertRaises(BAD):
                self.call("match_color", reference_path="")
            for bad in (self.other, self.dir / "Brand" / ".." / "Private" / "letter.png", self.dir / "Brand" / "no.png", self.dir / "Brand2" / "x.png", "reference.png", "\\\\server\\share\\x.png", "C:reference.png", "local-0123456789abcdef"):
                with self.assertRaises(BAD, msg=str(bad)) as e:
                    self.call("match_color", reference_path=str(bad))
                self.assertIn("My Libraries", str(e.exception))
        with self.assertRaises(BAD):
            ai_tools._match(self.app, {"where": "Another computer", "app": "test"}, {"project": self.pr["id"], "reference_path": str(self.ref)})

    def test_saved_looks_by_name(self):
        with self.assertRaises(BAD):
            self.call("save_look", id=self.cid, name="Empty")
        nodes = {"n": [{"id": "a", "k": "corr", "x": 0, "y": 0, "p": {}}], "l": [{"a": "in", "b": "a", "i": 0}, {"a": "a", "b": "out", "i": 0}]}
        pr = studio.get(self.pr["id"], "owner", True)
        pr["clips"][0].update(look={**WARM, "effects": {"blur": 0.5}}, gfx=nodes)
        studio.save(self.pr["id"], pr, "owner", True)
        self.assertEqual(self.call("save_look", id=self.cid, name="Tea Shop")["saved"], "Tea Shop")
        self.assertEqual(self.call("save_look", id=self.cid, name="tea shop")["saved"], "tea shop 2")
        self.assertEqual(self.call("save_look", id=self.cid, name="Golden")["saved"], "Golden 2")  # ours keeps its name
        self.assertEqual(set(self.call("options", kind="grades")["my_looks"]), {"Tea Shop", "tea shop 2", "Golden 2"})
        self.assertEqual(len(self.call("options", kind="grades")["grades"]), len(studio.PRESETS))
        with mock.patch.object(studio, "media", lambda *a, **k: {self.mid: {"name": "a.png", "kind": "image", "duration": 0, "w": 192, "h": 108}}):
            pr["clips"][0].update(look={"effects": {"pixelate": 0.2}}, gfx=None)
            ai_edit.step(pr, {"op": "set", "ids": [self.cid], "grade": "TEA SHOP", "grade_amount": 0.7, "adjust": {"contrast": 0.1}})
            c = pr["clips"][0]
            self.assertEqual((c["look"]["effects"], c["look"]["intensity"], c["look"]["adjust"]["contrast"], c["look"]["adjust"]["temperature"], len(c["gfx"]["n"])), ({"pixelate": 0.2}, 0.7, 0.1, 0.5, 1))
            ai_edit.step(pr, {"op": "set", "ids": [self.cid], "grade": "golden"})
            self.assertEqual(c["look"]["preset"], "golden")
            with self.assertRaises(BAD) as e:
                ai_edit.step(pr, {"op": "set", "ids": [self.cid], "grade": "Tea Shp"})
            self.assertIn("Tea Shop", str(e.exception))

    def test_a_file_of_a_look(self):
        good = {"fulato_look": 1, "name": "From a friend", "look": {"adjust": {"exposure": 99, "nothing": 1}, "url": "file:///x"}, "gfx": "no"}
        it = studio_shelf.add("look", "x" + looks.END, json.dumps(good).encode(), "owner")
        self.assertEqual(it["name"], "From a friend")
        self.assertEqual(looks.named("owner", "from a friend")["look"], {"adjust": {"exposure": 2}})
        del good["name"]
        self.assertEqual(studio_shelf.add("look", "Night v1.2" + looks.END, json.dumps(good).encode(), "owner")["name"], "Night v1.2")
        for bad in (b"no", b"[]", b'{"look": {}}', b'{"fulato_look": 1, "look": {}}'):
            with self.assertRaises(BAD):
                studio_shelf.add("look", "x.json", bad, "owner")
        self.assertEqual(studio_shelf.change("look", it["id"], "owner", {"name": "night V1.2"})["name"], "night V1.2 2")
        studio_shelf.remove("look", it["id"], "owner")
        self.assertIsNone(looks.named("owner", "From a friend"))
        self.assertEqual(looks.mine("somebody else"), [])


class Panel(PageTest):
    def test_save_use_match_and_delete_on_the_color_page(self):
        a, b = self.clip(look="testsrc2=s=640x360:r=30"), self.clip("b.mp4", "color=0x8090a0:s=640x360:r=30")
        warm = self.clip("warm.mp4", "gradients=s=640x360:r=30:c0=0x2a1c12:c1=0xf2d6b0:n=2:x0=0:y0=0:x1=640:y1=360:speed=0.00001")
        pid = self.film([{"media": a, "look": {"adjust": {"temperature": 0.6}}}, {"media": b}])
        clips = lambda: self.api(f"/api/video/studio/projects/{pid}")["project"]["clips"]  # noqa: E731
        pg = self.page(pid, "if(!sessionStorage.o){sessionStorage.o=1;localStorage.setItem('fulato.gradePresets',JSON.stringify([{name:'Old one',g:{adjust:{contrast:.3}}}]))}")
        self.tab(pg, "Color")
        press = lambda t: self.until(pg, f"(()=>{{const x=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==={json.dumps(t)}&&!x.disabled);x&&x.click();return !!x}})()")  # noqa: E731
        press("Looks")
        self.until(pg, "!!document.querySelector('[data-look=\"Old one\"]')")  # what the inspector kept in this browser before
        self.assertIsNone(pg.run("localStorage.getItem('fulato.gradePresets')"))
        pg.run("(()=>{const i=document.querySelector('[aria-label=\"Name of the look\"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'Evening');i.dispatchEvent(new Event('input',{bubbles:true}))})()")
        press("Save")
        self.until(pg, "!!document.querySelector('[data-look=\"Evening\"]')")
        self.until(pg, "(()=>{const c=document.querySelector('[data-look=\"Evening\"] canvas');return !!c&&c.width>200&&c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4<3&&v>90)})()")
        pg.run("document.querySelectorAll('.st-clip button')[1].click()")
        self.until(pg, "document.querySelectorAll('.st-clip')[1].className.includes('is-on') || [...document.querySelectorAll('.st-clip')].at(-1).className.includes('is-on')")
        pg.run("document.querySelector('[data-look=\"Evening\"]').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))")
        self.saved(clips, lambda c: any(x["id"] == "c1" and x["look"].get("adjust") == {"temperature": 0.6} for x in c) or c[0]["look"].get("adjust") == {"temperature": 0.6})
        pg.run(f"(()=>{{const s=document.querySelector('[aria-label=\"Reference picture or video\"]');s.value={json.dumps(warm)};s.dispatchEvent(new Event('change',{{bubbles:true}}))}})()")
        press("Every clip")
        self.saved(clips, lambda c: all("intensity" in x["look"] and x["look"]["adjust"] != {"temperature": 0.6} for x in c))
        gray = np.array([[0x80, 0x90, 0xa0]], np.float32) / 255
        got = looks.draw(gray, clips()[1]["look"])[0]
        self.assertGreater(got[0] - got[2], gray[0][0] - gray[0][2] + 0.05)  # a cold gray gets the warm light of the reference
        pg.run("document.querySelector('[data-look=\"Evening\"]').click()")
        self.until(pg, "(()=>{const x=document.querySelector('[aria-label=\"Delete this look\"]');x&&x.click();return !!x})()")
        self.until(pg, "!document.querySelector('[data-look=\"Evening\"]')")
        self.assertEqual([x["name"] for x in self.api("/api/video/studio/shelf/look")["items"]], ["Old one"])

    def saved(self, clips, good):
        import time
        end = time.time() + 20
        while not good(clips()):
            self.assertLess(time.time(), end, [x["look"] for x in clips()])
            time.sleep(0.2)


if __name__ == "__main__":
    unittest.main()
