"""Designed text, and the promise that no text is ever written over another one."""
import json
import shutil
import tempfile
import unittest
from pathlib import Path

from fulato_studio import ai_edit, studio


def film(*texts):
    base = {"dur": 3, "x": 0.5, "y": 0.5, "size": 90, "color": "#ffffff", "bg": "", "font": "bold", "anim": "none", "stroke": False}
    return {"id": "abcdef0123", "name": "T", "w": 1080, "h": 1920, "fps": 30, "bg": "#000000", "clips": [], "audio": [], "overlays": [], "adjust": [], "tracks": {},
            "texts": [{**base, "id": f"t{i}", "text": f"Text {i}", "start": 0, **x} for i, x in enumerate(texts)]}


class Apart(unittest.TestCase):
    def over(self, p):
        t = p["texts"]
        return [(a["id"], b["id"]) for i, a in enumerate(t) for b in t[i + 1:] if ai_edit.on_top(a, b, p["w"], p["h"])]

    def test_a_copy_is_taken_away(self):
        p = film({"text": "Hello"}, {"text": "Hello"})
        said = ai_edit.untangle(p, {"t1"})
        self.assertEqual([x["id"] for x in p["texts"]], ["t1"])
        self.assertIn("twice", said[0])

    def test_the_first_title_ends_when_the_next_begins(self):
        p = film({"dur": 1.35}, {"start": 1.3})
        ai_edit.untangle(p, {"t0", "t1"})
        self.assertAlmostEqual(p["texts"][0]["dur"], 1.3)
        self.assertEqual(self.over(p), [])

    def test_captions_follow_each_other(self):
        p = film({"cap": True, "dur": 5}, {"cap": True, "start": 2})
        ai_edit.untangle(p, {"t1"})
        self.assertEqual((p["texts"][0]["dur"], p["texts"][1]["y"]), (2, 0.5))

    def test_a_newer_title_moves_to_a_free_place(self):
        p = film({}, {"text": "Another one"})
        ai_edit.untangle(p, {"t1"})
        self.assertEqual(p["texts"][0]["y"], 0.5)
        self.assertNotEqual(p["texts"][1]["y"], 0.5)
        self.assertEqual(self.over(p), [])

    def test_texts_apart_in_time_or_place_stay(self):
        p = film({}, {"y": 0.8}, {"start": 3})
        self.assertEqual(ai_edit.untangle(p, {"t0", "t1", "t2"}), [])

    def test_old_texts_of_the_person_are_left_alone(self):
        p = film({}, {"text": "Another one"})
        self.assertEqual(ai_edit.untangle(p, set()), [])


class Designs(unittest.TestCase):
    def test_every_design_has_what_the_engine_needs(self):
        self.assertGreater(len(studio.DESIGNS), 20)
        cats = dict(studio.DESIGN_CATS)
        for k, d in studio.DESIGNS.items():
            with self.subTest(k):
                self.assertIn(d["cat"], cats)
                self.assertIn(d["lay"], ("flow", "fit", "stack"))
                self.assertTrue(d["look"]["fill"] and d["a"] and d["b"] and d["move"])

    def test_an_ai_app_sets_a_design(self):
        p = film()
        ai_edit.step(p, {"op": "add_text", "text": "This changes everything", "design": "power", "big_word": "everything", "accent": "#ff0000", "start": 0, "duration": 2})
        x = p["texts"][0]
        self.assertEqual((x["dz"], x["big"], x["acc"], x["stroke"]), ("power", "everything", "#ff0000", False))
        with self.assertRaises(ai_edit.Problem):
            ai_edit.step(p, {"op": "add_text", "text": "x", "design": "no such design"})

    def test_the_export_page_carries_the_engine_its_fonts_and_safe_text(self):
        p = film({"dz": "brush", "text": "</script><b>\u0986\u09b8\u09b2 \u099f\u09be\u0987\u0997\u09be\u09b0</b>"})
        with tempfile.TemporaryDirectory() as d:
            page = studio.composition(p, Path(d)).read_text(encoding="utf-8")
            self.assertIn('FulatoText.add(tl,"t0d"', page)
            self.assertNotIn("</script><b>", page)
            for _, f, _r in studio.DESIGN_FONTS:
                self.assertTrue((Path(d) / "assets" / f"{f}.woff2").is_file(), f)
            self.assertTrue((Path(d) / "assets" / "textdesign.js").is_file())


class StudioFonts(unittest.TestCase):
    """The fonts that come with the studio, and the person's own, by the name people know."""
    def test_the_list_is_the_same_everywhere_and_its_files_are_there(self):
        from fulato_studio import ai_tools
        from fulato_studio.studio_text import NAMED_FONTS
        here = Path(studio.__file__).parent
        css, ts, kit = (f.read_text(encoding="utf-8") for f in (here.parent / "app/src/textkit/fonts.css", here.parent / "app/src/fonts.ts", here / "engine/kit.js"))
        told = ai_tools._options({"kind": "fonts"})
        for fam, (_, files) in NAMED_FONTS.items():
            self.assertIn(f"font-family: '{fam}'", css)
            self.assertIn(f"'{fam}'", ts.split("STUDIO_FONTS")[1].split("]")[0])
            self.assertIn(f"['{fam}', ", kit)
            self.assertIn(fam, told["fonts"])
            for f, _r in files:
                self.assertTrue((here / "fonts" / f"{f}.woff2").is_file(), f)

    def test_a_text_brings_its_font_into_the_export(self):
        p = film({"font": "Noto Serif Bengali"})
        with tempfile.TemporaryDirectory() as d:
            page = studio.composition(p, Path(d)).read_text(encoding="utf-8")
            self.assertIn("@font-face{font-family:\"Noto Serif Bengali\";font-weight:100 900;src:url('assets/notoserif-bengali.woff2')", page)
            self.assertTrue((Path(d) / "assets/notoserif-bengali.woff2").is_file())

    def test_a_scene_can_name_them_and_the_persons_own(self):
        from unittest import mock
        from fulato_studio import studio_kit_stock
        from fulato_studio.engine import stills
        with tempfile.TemporaryDirectory() as d, tempfile.TemporaryDirectory() as mine:
            shutil.copy2(Path(studio.__file__).parent / "fonts/galada-latin.woff2", Path(mine) / "k1.woff2")
            (Path(mine) / "index.json").write_text(json.dumps({"k1": {"family": "My Own Letters", "weight": 400, "ext": ".woff2", "owner": "x"}}), encoding="utf-8")
            (Path(d) / "index.html").write_text("""<!doctype html><html><body><div data-composition-id="main" data-width="320" data-height="180" data-duration="1">
                <p style="font-family:'My Own Letters'">Letters</p><p style="font-family:'Noto Serif Bengali'">\u0986\u09ae\u09b0\u09be</p><p style="font-family:'Baloo Da 2'">Words</p></div></body></html>""", encoding="utf-8")
            with mock.patch.object(studio_kit_stock, "FONTS", Path(mine)):
                got, said = stills.ask(Path(d), "[...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/[\"']/g, ''))")
        self.assertEqual(said, [])
        self.assertEqual(set(got), {"My Own Letters", "Noto Serif Bengali", "Baloo Da 2"})


if __name__ == "__main__":
    unittest.main()
