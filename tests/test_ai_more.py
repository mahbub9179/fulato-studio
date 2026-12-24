"""The deeper tools for AI apps: own text styles, effect chains, every setting, places on the frame, React scenes."""
import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from fulato_studio import ai_edit, ai_more, scenes, studio, studio_gfx


class TextStyle(unittest.TestCase):
    def test_a_style_is_kept(self):
        v = studio.text_css({"color": "#fff", "background": "linear-gradient(90deg, #f00, #00f)", "-webkit-background-clip": "text", "text-shadow": "0 8px 16px #000a"}, 80)
        self.assertEqual(v["background-clip"], "text")
        self.assertEqual(v["text-shadow"], "0 0.1em 0.2em #000a")

    def test_nothing_can_leave_it(self):
        for bad in ({"background": "url(https://a.b/c)"}, {"background": "url('file:///c:/x')"}, {"color": "red;}</style><script>x"}, {"position": "fixed"}, {"background": "image-set(x)"}, {"background": "ur\\6c(x)"},
                    {"color": "var(--x)"}, {"filter": "url(#a)"}, {"color": "red/*"}, {"color": "@import"}, {"color": "rgb((1)"}, {"content": "a"}):
            self.assertEqual(studio.text_css(bad), {}, bad)
        self.assertEqual(studio.text_css("color:red"), {})

    def test_an_ai_app_hears_what_is_wrong(self):
        with self.assertRaises(ai_edit.Problem):
            ai_edit._own_style({"background": "url(x)"})
        self.assertIsNone(ai_edit._own_style("none"))


class Effects(unittest.TestCase):
    def pr(self):
        return {"clips": [{"id": "c1", "media": "m", "in": 0, "out": 4}], "texts": [{"id": "t1", "text": "a", "start": 0, "dur": 1}], "overlays": [], "audio": [], "adjust": []}

    def test_every_effect_has_words(self):
        self.assertEqual(set(ai_more.HELP), set(studio_gfx.KINDS))
        self.assertIn("glow", ai_more.nodes("glow")["effects"])
        self.assertEqual(ai_more.nodes("zzzz")["found"], "nothing")

    def test_a_chain(self):
        p = self.pr()
        ai_more.chain(p, {"nodes": [{"name": "Glow", "values": {"g": 2}, "keyframes": {"g": [[0, 0], [1, 2]]}}, "plasma"]}, ["c1"])
        g = studio_gfx.graph(p["clips"][0]["gfx"], {})
        self.assertEqual([n["k"] for n in g["n"]], ["glow", "plasma", "merge"])
        self.assertEqual(g["l"][-1]["b"], "out")
        ai_more.chain(p, {"nodes": []}, ["c1"])
        self.assertNotIn("gfx", p["clips"][0])

    def test_wrong_chains_say_why(self):
        for nodes, ids in ((["glwo"], ["c1"]), ([{"name": "glow", "values": {"zz": 1}}], ["c1"]), ([{"name": "glow", "values": {"g": "x"}}], ["c1"]), (["glow"], ["t1"]), ("glow", ["c1"])):
            with self.assertRaises(ai_edit.Problem):
                ai_more.chain(self.pr(), {"nodes": nodes}, ids)

    def test_unused_settings_are_named(self):
        p = self.pr()
        p["clips"][0]["sfx"] = {"g": -3}
        self.assertEqual(ai_more.unused(p, [{"op": "set", "id": "c1", "more": {"sfx": {"g": -3, "nope": 2}}}]), ["c1.sfx.nope"])
        for bad in ({"media": "x"}, {"id": "x"}, {}):
            with self.assertRaises(ai_edit.Problem):
                ai_more.more(p["clips"][0], bad)
        for bad in ("owner", "clips", "ai_at"):
            with self.assertRaises(ai_edit.Problem):
                ai_more.more(p, {bad: 1}, True)
        self.assertIn("channel strip", ai_more.deep())


class Places(unittest.TestCase):
    def test_there_and_back(self):
        for c in ({"fit": "cover"}, {"fit": "contain"}, {"fit": "fill"}, {"fit": "cover", "fx": 0.2, "tf": {"s": 1.4, "x": 0.1, "y": -0.2, "fh": True}}, {"kf": {"s": [[0, 1], [2, 2]]}}):
            frame, media = ai_more._geo(c, {"w": 1280, "h": 960}, 1080, 1920)
            for t in (0, 1.3, 5):
                x, y = media(*frame(0.3, 0.7, t), t)
                self.assertAlmostEqual(x, 0.3, 6)
                self.assertAlmostEqual(y, 0.7, 6)

    def test_boxes(self):
        self.assertTrue(ai_more._mask([[0.1, 0.1, 0.5, 0.5]]).startswith(b"\x89PNG"))
        for bad in (None, [], [[0, 0, 0, 0]], [[0, 0, 2, 1]], ["a"]):
            with self.assertRaises(ai_edit.Problem):
                ai_more._mask(bad)


class React(unittest.TestCase):
    def build(self, code, **files):
        with tempfile.TemporaryDirectory() as d:
            d = Path(d)
            (d / "scene.tsx").write_text(code, encoding="utf-8")
            for k, v in files.items():
                (d / k.replace("__", ".")).write_text(v, encoding="utf-8")
            scenes._react(d)
            return (d / "scene.js").read_text(encoding="utf-8")

    def test_it_builds(self):
        js = self.build('import { useCurrentFrame, spring } from "fulato"; import { word } from "./part"; export default () => <h1>{word}{useCurrentFrame()}</h1>', part__ts='export const word: string = "found it"')
        self.assertIn("found it", js)

    def test_only_its_own_files(self):
        secret = Path(tempfile.gettempdir()) / "fulato-secret.json"
        secret.write_text('{"a": "do not read"}', encoding="utf-8")
        try:
            for bad in ("../fulato-secret.json", secret.as_posix(), "fs", "child_process", "node:os", "lodash", "file:///c:/windows/win.ini", "./nothing"):
                with self.assertRaises(ai_edit.Problem, msg=bad):
                    self.build(f'import x from "{bad}"; export default () => <p>{{String(x)}}</p>')
        finally:
            secret.unlink()

    def test_mistakes_are_named(self):
        with self.assertRaisesRegex(ai_edit.Problem, "scene.tsx line 1"):
            self.build("export default () => <h1>")
        with self.assertRaisesRegex(ai_edit.Problem, "Math.random"):
            self.build("export default () => <h1>{Math.random()}</h1>")

    def test_numbers(self):
        """The library's own functions, run in Node."""
        lib = Path(scenes.__file__).with_name("scene_lib.tsx")
        with tempfile.TemporaryDirectory() as d:
            t = Path(d) / "scene.tsx"
            t.write_text('import * as F from "fulato"; const C = () => null; export default C; (globalThis as any).OUT = [F.interpolate(5,[0,10],[0,100]), F.interpolate(20,[0,10],[0,100],{extrapolateRight:"clamp"}), F.interpolate(20,[0,10],[0,100]), F.spring({frame:0,fps:30}), F.spring({frame:300,fps:30}), F.spring({frame:30,fps:30,durationInFrames:30}), F.random("a")===F.random("a"), F.random(1)!==F.random(2), F.interpolateColors(5,[0,10],["#000","#fff"]), Math.abs(F.noise("s",1.5,2.5))<=1, F.Easing.bezier(0.42,0,0.58,1)(0.5)]', encoding="utf-8")
            scenes._react(Path(d))
            r = subprocess.run([shutil.which("node") or "node", "-e", "globalThis.window=globalThis;globalThis.document={querySelector(){console.log(JSON.stringify(globalThis.OUT));process.exit(0)}};require(process.argv[1])", str(Path(d) / "scene.js")], capture_output=True, text=True, timeout=30)
        self.assertTrue(lib.is_file())
        o = json.loads(r.stdout or "null") or self.fail(r.stderr[-400:])
        self.assertEqual(o[:4], [50, 100, 200, 0])
        self.assertAlmostEqual(o[4], 1, 3)
        self.assertAlmostEqual(o[5], 1, 1)
        self.assertEqual(o[6:10], [True, True, "rgba(128, 128, 128, 1)", True])
        self.assertAlmostEqual(o[10], 0.5, 3)


class PartOfAFile(unittest.TestCase):
    def test_a_part_that_is_not_used_is_said(self):
        from fulato_studio import ai_more
        self.assertIn("start and end", ai_more._unused("reverse", {"start": 0, "end": 2})["not_used"])
        self.assertEqual(ai_more._unused("reverse", {}), {})
        self.assertEqual(ai_more._unused("loop", {"start": 0, "end": 2}), {})
        self.assertEqual(ai_more._unused("freeze_frame", {"start": 1}), {})


if __name__ == "__main__":
    unittest.main()
