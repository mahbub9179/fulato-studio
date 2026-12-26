"""What the studio draws with is its own: motion library, blocks, the check of a scene, website capture and measuring."""
import http.server
import json
import os
import shutil
import subprocess
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

from fulato_studio import blocks, measure, scene_check, scenes, studio
from fulato_studio.engine import browser, capture, stills
from tests.test_engine import has_browser

ROOT = Path(__file__).resolve().parents[1]
SITE = """<!doctype html><html><head><title>Green Tea House</title><meta name="description" content="Tea from the hills">
<style>body{margin:0;background:#103820;color:#fff;font-family:Georgia}h1{font-size:60px}button{background:#ffb000}</style></head>
<body><h1>Fresh every morning</h1><img src="cup.svg" width="200" height="200"><button>Order now</button><p>We grow it ourselves.</p></body></html>"""


def clip(out: Path, graph: str) -> Path:
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-filter_complex", graph, "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-preset", "ultrafast", str(out)], check=True, creationflags=studio.NO_WINDOW)
    return out


class Leftovers(unittest.TestCase):
    def test_two_exports_that_tidy_up_at_once(self):
        """Another studio may remove an old browser folder in the very moment this one looks at it. An export once stopped because of that."""
        with tempfile.TemporaryDirectory() as t, mock.patch.object(browser.tempfile, "gettempdir", return_value=t), mock.patch.object(Path, "glob", return_value=[Path(t) / "fulato-browser-gone"]):
            browser._sweep()

    def test_only_old_folders_go(self):
        with tempfile.TemporaryDirectory() as t, mock.patch.object(browser.tempfile, "gettempdir", return_value=t):
            old, new = Path(t) / "fulato-browser-old", Path(t) / "fulato-browser-new"
            for d in (old, new):
                d.mkdir()
                (d / "stderr.log").write_text("x")
            for x in (old / "stderr.log", old):
                os.utime(x, (1e9, 1e9))
            browser._sweep()
            self.assertEqual([x.name for x in Path(t).iterdir()], ["fulato-browser-new"])


class Names(unittest.TestCase):
    def test_no_trace_of_the_earlier_renderer(self):
        """The studio once drew with another project. Nothing of it may come back: not as a package, a call, a guide or a name."""
        if not (ROOT / ".git").exists() or not shutil.which("git"):
            self.skipTest("needs the repository")
        for name in ("hyper" + "frames", "hey" + "gen"):
            r = subprocess.run(["git", "grep", "-Iil", "--untracked", name], cwd=ROOT, capture_output=True, text=True, creationflags=studio.NO_WINDOW)
            self.assertEqual(r.stdout.split(), [], name)

    def test_the_number_of_blocks_in_the_texts_is_the_real_one(self):
        n = len(blocks.everything())
        self.assertIn(f"| **Motion graphics** | {n} |", (ROOT / "README.md").read_text(encoding="utf-8"))
        self.assertIn(f"{n} ready graphics", (ROOT / "docs/catalog.md").read_text(encoding="utf-8"))

    def test_old_looks_still_have_a_new_one(self):
        for old, new in studio.LOOKS["_old"].items():
            self.assertIn(new, studio.LOOKS, old)


class Measure(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.f = clip(Path(cls.tmp.name) / "a.mp4", "color=red:s=320x180:r=30:d=2[a1];testsrc=s=320x180:r=30:d=2[b1];color=blue:s=320x180:r=30:d=2[c1];[a1][b1][c1]concat=n=3[v];"
                                                 "sine=f=220:d=6,volume='if(lt(mod(t,0.5),0.08),1,0.02)':eval=frame[a]")

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def test_cuts(self):
        t = json.dumps(measure.file("cuts", self.f, 0, 6))
        got = measure.file("cuts", self.f, 0, 6)
        times = [x["at"] if isinstance(x, dict) else x for x in next(v for v in got.values() if isinstance(v, list))]
        self.assertEqual(len(times), 2, t)
        for a, b in zip(times, (2, 4)):
            self.assertAlmostEqual(a, b, delta=0.07)

    def test_everything_gives_an_answer(self):
        for what in ("changes", "look", "sound"):
            self.assertTrue(measure.file(what, self.f, 0, 6), what)


@unittest.skipUnless(has_browser(), "needs the browser of the studio")
class Drawn(unittest.TestCase):
    def setUp(self):
        self.d = Path(tempfile.mkdtemp(prefix="fulato-own-"))
        self.addCleanup(shutil.rmtree, self.d, True)

    @classmethod
    def tearDownClass(cls):
        stills.close()

    def scene(self, body: str, js: str = "") -> Path:
        (self.d / "index.html").write_text(f"""<!doctype html><html><head><script src="assets/lib/motion.js"></script><style>html,body{{margin:0;background:#123}}</style></head><body>
<div id="root" data-composition-id="main" data-start="0" data-duration="2" data-width="640" data-height="360">{body}</div>
<script>window.__timelines=window.__timelines||{{}};const tl=motion.timeline({{paused:true}});{js or "tl.fromTo('h1',{x:-50},{x:0,duration:.5},0);"}window.__timelines.main=tl</script></body></html>""", encoding="utf-8")
        scenes._tidy(self.d)
        return self.d

    def test_a_timeline_is_right_at_every_time(self):
        with browser.Browser() as b:
            p = browser.Page(b, 320, 180)
            p.open("about:blank")
            p.run((ROOT / "fulato_studio/motion.js").read_text(encoding="utf-8") + ";0")
            got = p.run("""(()=>{const a={x:0,y:0},b={x:0},tl=motion.timeline({paused:true});
tl.to(a,{x:100,duration:1,ease:'none'},0).to(a,{y:10,duration:1,ease:'power2.out'},'<').to(b,{x:8,duration:.5,repeat:1,yoyo:true,ease:'none'},'+=1');
const o=[tl.duration()];for(const t of [.5,3,.25,2.25,0]){tl.totalTime(t);o.push([a.x,+a.y.toFixed(3),+b.x.toFixed(3)])}return JSON.stringify(o)})()""")
        self.assertEqual(json.loads(got), [3, [50, 8.75, 0], [100, 10, 0], [25, 5.781, 0], [100, 10, 4], [0, 0, 0]])

    def test_a_good_scene_has_no_faults(self):
        errors, warnings = scene_check.inspect(self.scene('<h1 style="position:absolute;left:60px;top:120px;color:#fff;font:700 60px Inter">Hello</h1>'), 2)
        self.assertEqual((errors, warnings), ([], []))

    def test_faults_are_named(self):
        errors, warnings = scene_check.inspect(self.scene('<h1 style="position:absolute;left:560px;top:120px;white-space:nowrap;color:#134;font:700 60px Inter">Far too long</h1><img src="assets/none.png">', "nothing.here();"), 2)
        text = json.dumps(errors + warnings)
        self.assertIn("nothing", text)
        self.assertIn("none.png", text)
        self.assertTrue(errors)

    def test_blocks_draw(self):
        for name in ("big-title", "chart-bars", "wipe-bars"):
            b = blocks.everything()[name]
            d = self.d / name
            (d / "compositions").mkdir(parents=True)
            (d / f"compositions/{name}.html").write_text(blocks.page(name), encoding="utf-8")
            (d / "index.html").write_text(scenes._shell(640, 360, b["seconds"], 30, scenes._mount(name, f"compositions/{name}.html", 640, 360, 0, b["seconds"], None)), encoding="utf-8")
            scenes._tidy(d)
            got, said = stills.stills(d, [b["seconds"] * .3], 640)
            self.assertFalse(said, name)
            self.assertGreater(len(got[0][1].convert("RGB").getcolors(100000)), 2, name)

    def test_a_website_is_read(self):
        web = self.d / "web"
        web.mkdir()
        (web / "index.html").write_text(SITE, encoding="utf-8")
        (web / "cup.svg").write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="#ffb000"/></svg>', encoding="utf-8")

        class Quiet(http.server.SimpleHTTPRequestHandler):
            def __init__(self, *a):
                super().__init__(*a, directory=str(web))

            def log_message(self, *a):
                pass
        s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Quiet)
        self.addCleanup(s.server_close)
        self.addCleanup(s.shutdown)
        threading.Thread(target=s.serve_forever, daemon=True).start()
        got = capture.site(f"http://127.0.0.1:{s.server_port}/", self.d / "got", 20)
        self.assertEqual(got["title"], "Green Tea House")
        self.assertIn("Fresh every morning", json.dumps(got["headings"]))
        self.assertIn("Order now", json.dumps(got["buttons"]))
        self.assertIn("#103820", json.dumps(got["colors"]).lower())
        self.assertTrue((self.d / "got/sheet.jpg").is_file())
        self.assertTrue(any("cup" in p.name for p in (self.d / "got").rglob("*.svg")), [p.name for p in (self.d / "got").rglob("*")])


if __name__ == "__main__":
    unittest.main()
