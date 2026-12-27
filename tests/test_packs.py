"""Packs: what they can hold, what they may not do, and where they come from."""
import io
import json
import tempfile
import time
import unittest
import zipfile
from pathlib import Path
from unittest import mock

from fulato_studio import cli, pack_open, scenes, studio, studio_ai, studio_gfx, studio_kit
from fulato_studio.engine.render import Job, serve

LOOK = json.dumps({"fulato_look": 1, "name": "Late sun", "look": {"adjust": {"contrast": 0.2}, "filter": ""}})
TEXT = json.dumps({"fulato_text": 1, "name": "Loud", "style": {"size": 120, "color": "#ff8800", "font": "bold", "text": "never taken", "x": 0.1}})
CUBE = "LUT_3D_SIZE 2\n" + "\n".join(f"{r} {g} {b}" for b in (0, 1) for g in (0, 1) for r in (0, 1))
PAGE = """<!doctype html><html><head><title>x</title></head><body><div data-composition-id="a" data-start="0" data-duration="1" data-width="320" data-height="180" data-fps="10"><h1 id="w">Hello</h1></div>
<script>window.__timelines=window.__timelines||{};</script></body></html>"""


def zipped(files: dict) -> bytes:
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        for k, v in files.items():
            z.writestr(k, v)
    return b.getvalue()


class Packs(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(t.cleanup)
        self.d = Path(t.name).resolve()
        for m, k, v in ((studio_kit, "PACKS", "packs"), (scenes, "SCENES", "scenes"), (scenes, "SHOTS", "shots"), (studio, "MEDIA", "media.json"), (studio, "DERIVED", "derived"), (studio, "OUT_DIR", "out"), (studio_ai, "LUTS", "luts")):
            p = mock.patch.object(m, k, self.d / v)
            p.start()
            self.addCleanup(p.stop)

    def kinds(self, r):
        return {x["name"]: x["type"] for x in r["l"][0]["items"]}

    def test_a_repository_without_a_pack_json(self):
        data = zipped({"film-looks-abc123/README.md": "hi", "film-looks-abc123/looks/late-sun.fulato-look.json": LOOK, "film-looks-abc123/luts/warm_film.cube": CUBE,
                       "film-looks-abc123/titles/loud.fulato-text.json": TEXT, "film-looks-abc123/fx/wave.glsl": "vec4 effect(vec2 uv){return vec4(uv,0.,1.);}",
                       "film-looks-abc123/scenes/hello-card/index.html": PAGE, "film-looks-abc123/scenes/hello-card/assets/note.txt": "x",
                       "film-looks-abc123/scenes/hello-card/inner.cube": CUBE, "film-looks-abc123/site/index.html": "<h1>only a website</h1>", "film-looks-abc123/.github/x.cube": CUBE})
        r = studio_kit.pack_add("me", data, "film-looks")
        self.assertEqual(r["l"][0]["name"], "Film looks")
        self.assertEqual(self.kinds(r), {"Hello card": "scene", "Late sun": "look", "Warm film": "lut", "Loud": "text", "Wave": "shader"})
        it = {x["type"]: x for x in r["l"][0]["items"]}
        self.assertEqual(it["look"]["look"]["adjust"], {"contrast": 0.2})
        self.assertEqual(it["text"]["style"], {"size": 120, "color": "#ff8800", "font": "bold"})
        self.assertIn("LUT_3D_SIZE 2", studio_kit.pack_use("me", r["l"][0]["id"], it["lut"]["id"])["cube"])
        only = studio_kit.pack_add("me", data, "film-looks", "looks")
        self.assertEqual(self.kinds(only), {"Late sun": "look"})
        self.assertRaises(studio_kit.Problem, studio_kit.pack_add, "me", data, "film-looks", "nowhere")
        self.assertRaises(studio_kit.Problem, studio_kit.pack_add, "me", zipped({"readme.md": "x"}), "empty")

    def test_the_newest_is_first(self):
        """Also when a fast computer adds them all in the same moment."""
        with mock.patch.object(studio_kit.time, "time", lambda: 1.8e9):
            for i in range(8):
                self.assertEqual(studio_kit.pack_add("me", LOOK.encode(), f"look {i}.fulato-look.json")["l"][0]["name"], studio_kit.packs("me")["l"][0]["name"])
                self.assertEqual(len(studio_kit.packs("me")["l"]), i + 1)
                self.assertIn(str(i), studio_kit.packs("me")["l"][0]["name"])

    def test_one_file_is_a_pack_too(self):
        for name, body, kind in (("late sun.fulato-look.json", LOOK, "look"), ("warm.cube", CUBE, "lut"), ("Loud.fulato-text.json", TEXT, "text")):
            self.assertEqual([x["type"] for x in studio_kit.pack_add("me", body.encode(), name)["l"][0]["items"]], [kind])
        self.assertEqual(len(studio_kit.packs("me")["l"]), 3)
        self.assertEqual(studio_kit.packs("other")["l"], [])
        for name, body in (("x.fulato-look.json", b"{}"), ("x.fulato-text.json", b"[]"), ("x.exe", b"MZ"), ("x.zip", b"PK nothing")):
            self.assertRaises(studio_kit.Problem, studio_kit.pack_add, "me", body, name)

    def test_a_scene_becomes_a_scene_of_ones_own(self):
        r = studio_kit.pack_add("me", zipped({"pack.json": json.dumps({"name": "Cards", "items": [{"type": "scene", "name": "Hello", "folder": "s", "see_through": True}]}),
                                              "s/index.html": PAGE, "s/scene.json": '{"id":"evil"}', "s/package.json": "{}", "s/run.exe": "MZ", "s/.hidden/a.js": "1", "s/a/../../b.js": "1", "s/assets/a.svg": "<svg/>"}), "cards.zip")
        p = r["l"][0]
        got = studio_kit.pack_use("me", p["id"], p["items"][0]["id"])
        m = scenes.get(got["scene"])
        self.assertEqual((m["name"], m["w"], m["seconds"], m["see_through"], m["by"], m["id"]), ("Hello", 320, 1.0, True, "Cards", got["scene"]))
        home = scenes._folder(got["scene"])
        self.assertEqual(sorted(f.relative_to(home).as_posix() for f in home.rglob("*") if f.is_file()), ["assets/a.svg", "index.html", "scene.json"])
        self.assertFalse((scenes.SCENES / "b.js").exists())
        # its rule is also said by the server, before any part of the page
        import urllib.request
        job = Job(home, home / "x", fps=10, fmt="png", scale=1)
        s = serve(job)
        self.addCleanup(s.server_close)
        self.addCleanup(s.shutdown)
        with urllib.request.urlopen(f"http://127.0.0.1:{s.server_address[1]}/{job.token}/index.html") as a:
            self.assertEqual(a.headers["Content-Security-Policy"], scenes.RULE)

    def test_what_a_pack_makes_can_be_read_again(self):
        lut = studio_ai.add_lut("Mine.cube", CUBE.encode(), "me")["id"]
        s = scenes.write({"name": "Card", "files": {"index.html": PAGE}}, "me", look=False)["scene"]
        g = studio_gfx.graph({"n": [{"id": "a", "k": "blur", "p": {}}], "l": [{"a": "in", "b": "a", "i": 0}, {"a": "a", "b": "out", "i": 0}]}, {})
        r = studio_kit.pack_make("me", {"name": "All of it", "by": "Me", "version": "2.0", "about": "", "items": [
            {"type": "look", "name": "Sun", "look": {"adjust": {"contrast": 0.3}}}, {"type": "lut", "name": "Mine", "id": lut}, {"type": "scene", "name": "Card", "id": s},
            {"type": "text", "name": "Big", "style": {"size": 200}}, *([{"type": "graph", "name": "Soft", "graph": g}] if g and g["n"] else [])]})
        f = Path(r["out"])
        self.assertTrue(f.name.endswith(".fulato-pack.zip"), f.name)
        got = self.kinds(studio_kit.pack_add("you", f.read_bytes(), f.name))
        self.assertEqual({k: got.get(k) for k in ("Sun", "Mine", "Card", "Big")}, {"Sun": "look", "Mine": "lut", "Card": "scene", "Big": "text"})

    def test_addresses(self):
        a = pack_open.address
        self.assertEqual(a("https://github.com/ann/film-looks"), ("https://codeload.github.com/ann/film-looks/zip/HEAD", "film-looks", ""))
        self.assertEqual(a("github.com/ann/film-looks.git"), ("https://codeload.github.com/ann/film-looks/zip/HEAD", "film-looks", ""))
        self.assertEqual(a("https://github.com/ann/x/tree/dev/looks/warm"), ("https://codeload.github.com/ann/x/zip/refs/heads/dev", "x", "looks/warm"))
        self.assertEqual(a("https://github.com/ann/x/blob/main/a%20b.cube"), ("https://raw.githubusercontent.com/ann/x/main/a%20b.cube", "a b.cube", ""))
        self.assertEqual(a("https://github.com/ann/x/releases/download/v1/p.fulato-pack.zip")[1], "p.fulato-pack.zip")
        for bad in ("http://github.com/a/b", "file:///c:/x.zip", "ftp://x/y.zip", "https://me:pw@x.org/a.zip", "https://github.com/ann", "https://github.com/ann/x/issues", "https://x.org/../a.zip", "C:/x.zip", ""):
            self.assertRaises(studio_kit.Problem, a, bad)
        for house in ("https://127.0.0.1/a.zip", "https://localhost/a.zip", "https://192.168.0.1/a.zip", "https://[::1]/a.zip", "https://169.254.169.254/a.zip"):
            self.assertRaises(studio_kit.Problem, studio_kit.pack_url, "me", house)

    def test_from_an_address(self):
        asked = []

        def fetch(url, out, most, *_):
            asked.append((url, most))
            out.write_bytes(zipped({"x-1/a.fulato-look.json": LOOK}))
            return "application/zip"
        with mock.patch.object(studio_kit, "_fetch", fetch):
            r = studio_kit.pack_url("me", "https://github.com/ann/sunny-looks")
            self.assertEqual((r["l"][0]["name"], r["l"][0]["url"]), ("Sunny looks", "https://github.com/ann/sunny-looks"))
            studio_kit.pack_set("me", r["l"][0]["id"], False, "")
            self.assertEqual(studio_kit.packs("me")["l"][0]["url"], "https://github.com/ann/sunny-looks")
            with mock.patch("sys.stdout", io.StringIO()) as out:
                self.assertEqual(cli.main(["pack", "install", "github.com/ann/sunny-looks"]), 0)
                self.assertEqual(cli.main(["pack", "list"]), 0)
                self.assertEqual(cli.main(["pack", "remove", "sunny looks"]), 0)
                self.assertEqual(cli.main(["pack", "list"]), 0)
            self.assertIn("Installed Sunny looks 1.0: 1 look.", out.getvalue())
            self.assertTrue(out.getvalue().endswith("No packs yet.\n"))
        self.assertEqual(asked[0], ("https://codeload.github.com/ann/sunny-looks/zip/HEAD", 200 << 20))

    def test_too_much(self):
        t = time.time()
        b = io.BytesIO()
        with zipfile.ZipFile(b, "w", zipfile.ZIP_DEFLATED) as z:  # small outside, very large inside
            with z.open("a.cube", "w", force_zip64=True) as f:
                for _ in range(410):
                    f.write(bytes(1 << 20))
        self.assertRaises(studio_kit.Problem, studio_kit.pack_add, "me", b.getvalue(), "a.zip")
        self.assertLess(time.time() - t, 30)


if __name__ == "__main__":
    unittest.main()
