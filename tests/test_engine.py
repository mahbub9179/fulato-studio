"""The studio's own render engine: right pictures, right sound, and nothing left behind."""
import io
import json
import os
import subprocess
import time
import unittest
from pathlib import Path
from unittest import mock

import numpy as np
import psutil
from PIL import Image

from fulato_studio import studio
from fulato_studio.engine import browser, loud, stills
from fulato_studio.engine.render import Job, Tab, rate, serve
from tests.page import Folder, left

PAGE = """<!doctype html><html><body style="margin:0;background:%s"><div id="r" data-composition-id="main" data-width="320" data-height="180" data-duration="%s" style="position:relative;width:320px;height:180px;overflow:hidden">
<div id="b" style="position:absolute;left:0;top:60px;width:40px;height:40px;background:#ff0000"></div></div>
<script>window.__timelines={main:{totalTime:function(t){document.getElementById('b').style.transform='translateX('+Math.round(t*100)+'px)';this.t=t},duration:()=>%s,pause(){},paused(){return true}}};%s</script></body></html>"""


def drawing(p) -> bool:
    """Is this program a browser?"""
    try:
        return any(x in p.name().lower() for x in ("chrom", "edge"))
    except (psutil.NoSuchProcess, ProcessLookupError):  # it was only there for a moment
        return False


def has_browser() -> bool:
    try:
        return bool(browser.find())
    except Exception:
        return False


def engine(*args, **kw):
    return subprocess.run(studio.engine_cmd("render", *args), capture_output=True, text=True, encoding="utf-8", errors="replace", env=studio.engine_env(), creationflags=studio.NO_WINDOW, timeout=400, **kw)  # a slow Mac draws seven pictures a second


def pictures(f: Path, w: int, h: int, pix: str = "rgb24") -> np.ndarray:
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(f), "-f", "rawvideo", "-pix_fmt", pix, "-"], capture_output=True, creationflags=studio.NO_WINDOW).stdout
    return np.frombuffer(raw, np.uint8).reshape(-1, h, w, len(raw) and {"rgb24": 3, "rgba": 4}[pix])


class Plain(unittest.TestCase):
    def test_frame_rates_of_television(self):
        self.assertEqual((rate(29.97).numerator, rate(29.97).denominator), (30000, 1001))
        self.assertEqual(rate(25), 25)

    def test_loudness_and_peak(self):
        with Folder() as d:
            a, b = Path(d) / "a.wav", Path(d) / "b.m4a"
            subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "anoisesrc=d=5:a=0.05:c=pink:r=48000:seed=3", "-ac", "2", "-c:a", "pcm_f32le", str(a)], check=True)
            for want in (-14.5, -23):
                got = loud.finish(a, b, ["-c:a", "aac", "-b:a", "320k"], want)
                i, tp = loud.measure(b)
                self.assertAlmostEqual(i, want, delta=0.3)
                self.assertLessEqual(tp, -0.9)
                self.assertEqual(got["i"], i)


@unittest.skipUnless(has_browser(), "no browser here")
class Engine(unittest.TestCase):
    def setUp(self):
        self.tmp = Folder()
        self.d = Path(self.tmp.name)
        self.addCleanup(self.tmp.cleanup)

    def page(self, bg="#0000ff", secs=1, js=""):
        f = self.d / "film"
        f.mkdir(exist_ok=True)
        (f / "index.html").write_text(PAGE % (bg, secs, secs, js), encoding="utf-8")
        return f

    def test_every_picture_is_the_right_moment(self):
        out = self.d / "a.mp4"
        r = engine(self.page(), "-o", out, "--fps", 20)
        self.assertEqual(r.returncode, 0, r.stdout[-400:])
        v = pictures(out, 320, 180)
        self.assertEqual(len(v), 20)
        for n in (0, 7, 19):
            red = np.nonzero(v[n, 80, :, 0] > 128)[0]
            self.assertLessEqual(abs(int(red[0]) - n * 5), 1, n)
        self.assertEqual([x.name for x in self.d.iterdir() if x.is_file()], ["a.mp4"])

    def test_a_page_that_stands_still_stays_in_every_part(self):
        page = (PAGE % ("#204060", 12, 12, "")).replace("Math.round(t*100)", "Math.round(Math.min(t,1)*100)")
        (self.d / "index.html").write_text(page, encoding="utf-8")
        out = self.d / "o.mp4"
        r = engine(self.d, "-o", out, "--fps", 30)
        self.assertEqual(r.returncode, 0, r.stdout[-400:])
        got = pictures(out, 320, 180)
        self.assertEqual(len(got), 360)
        for n in range(30, 360, 7):
            self.assertGreater(int(got[n][80, 120, 0]), 200, n)

    def test_a_page_with_its_own_clock_starts_with_the_film(self):
        """Timelines nobody registered, requestAnimationFrame, timers and clocks: zero is the film's first picture, in every part of an export."""
        f = self.d / "own"
        f.mkdir()
        (f / "motion.js").write_bytes(Path(studio.__file__).with_name("motion.js").read_bytes())
        boxes = "".join(f'<div id="{k}" style="position:absolute;left:0;top:{i * 30}px;width:10px;height:20px;background:#f00"></div>' for i, k in enumerate("abcdef"))
        (f / "index.html").write_text(f"""<!doctype html><html><body style="margin:0;background:#00f"><div data-composition-id="main" data-width="320" data-height="180" data-duration="8" style="position:absolute;inset:0">{boxes}</div>
<script src="motion.js"></script><script>
const put = (k, x) => {{ document.getElementById(k).style.left = x + 'px' }}
gsap.timeline().to('#a', {{ x: 240, duration: 8, ease: 'none' }})
let t1; const b = (ms) => {{ t1 ??= ms; put('b', (ms - t1) * .03); requestAnimationFrame(b) }}; requestAnimationFrame(b)
const t0 = performance.now(), d0 = Date.now(), c = () => {{ put('c', (performance.now() - t0 + Date.now() - d0) * .015); requestAnimationFrame(c) }}; c()
setTimeout(() => put('d', 100), 1000)
let n = 0; const e = () => {{ put('e', n++ * .5); requestAnimationFrame(e) }}; requestAnimationFrame(e)
gsap.to('#f', {{ x: 30, duration: 1, ease: 'none', onComplete: () => gsap.to('#f', {{ x: 240, duration: 7, ease: 'none' }}) }})
</script></body></html>""", encoding="utf-8")
        left = lambda im, i: int(np.nonzero(im[i * 30 + 10, :, 0] > 128)[0][0])  # noqa: E731
        should = lambda t: [30 * t, 30 * t, 30 * t, 100 if t > 0.99 else 0, 30 * t, 30 * t]  # noqa: E731
        out = self.d / "own.mp4"
        r = engine(f, "-o", out, "--fps", 30)
        self.assertEqual(r.returncode, 0, r.stdout[-400:])
        got = pictures(out, 320, 180)
        self.assertEqual(len(got), 240)
        for n in range(0, 240, 9):
            for i, x in enumerate(should(n / 30)):
                self.assertLessEqual(abs(left(got[n], i) - x), 2, ("abcdef"[i], n))
        self.addCleanup(stills.close)
        for t, im in stills.stills(f, [6.0, 2.0])[0]:  # one after the other in the same page, or each in its own
            for i in (0, 1, 2, 5):
                self.assertLessEqual(abs(left(np.asarray(im.convert("RGB")), i) - 30 * t), 2, ("abcdef"[i], t))

    def test_going_back_to_before_a_start_undoes_what_it_wrote(self):
        with browser.Browser() as b:
            page = browser.Page(b, 320, 180)
            page.open("about:blank")
            page.run((Path(studio.__file__).with_name("motion.js")).read_text(encoding="utf-8") + ";0")
            got = page.run("""(() => { const o = { v: 0 }; let said = null; const tl = motion.timeline({ paused: true })
              tl.to(o, { v: 10, duration: 1, ease: 'none', onUpdate() { said = o.v } }, .5); tl.to({}, { duration: 1 }, 2)
              return [2.5, 1, 0, 1, 0].map((t) => { tl.totalTime(t, false); return said }) })()""")
        self.assertEqual(got, [10, 5, 0, 5, 0])

    def test_see_through(self):
        out = self.d / "a.mov"
        r = engine(self.page("transparent"), "-o", out, "--format", "mov", "--profile", "4444", "--alpha", "--fps", 10)
        self.assertEqual(r.returncode, 0, r.stdout[-400:])
        v = pictures(out, 320, 180, "rgba")
        self.assertLess(int(v[0, 10, 300, 3]), 4)
        self.assertGreater(int(v[0, 80, 20, 3]), 250)

    def test_pictures_as_files(self):
        out = self.d / "pics"
        r = engine(self.page(js="window.__timelines.main.totalTime=function(){}"), "-o", out, "--format", "png", "--fps", 10)  # nothing moves: every file must be there all the same
        self.assertEqual(r.returncode, 0, r.stdout[-400:])
        self.assertEqual(len(list(out.glob("*.png"))), 10)

    def test_a_clip_that_is_over_gives_its_memory_back(self):
        """A long film has hundreds of clips. Only those that are seen may hold a picture, and one that is seen again shows the same as before."""
        f = self.d / "film"
        f.mkdir()
        subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=64x64:r=10:d=3", "-pix_fmt", "yuv420p", str(f / "v.mp4")], check=True)
        tag = '<video id="v%d" src="v.mp4" muted style="position:absolute;inset:0;width:64px;height:64px" data-start="%d" data-duration="1"></video>'
        (f / "index.html").write_text(PAGE % ("#000000", 3, 3, "") + "".join(tag % (i, i) for i in range(3)), encoding="utf-8")
        job = Job(f, self.d / "a.mp4", 10)
        job.server = serve(job)
        self.addCleanup(job.server.server_close)
        self.addCleanup(job.server.shutdown)
        with browser.Browser(job.gpu) as b:
            tab = Tab(job, b, False)
            try:
                seen = [(tab.shot(n), tab.page.run("__fulato.videos.map((x) => x.cv.width)")) for n in (5, 15, 25, 5)]
            finally:
                tab.close()
        self.assertEqual([[bool(w) for w in x[1]] for x in seen], [[True, False, False], [False, True, False], [False, False, True], [True, False, False]])
        self.assertEqual(seen[0][0], seen[3][0])

    def test_a_video_in_a_scene_moves_fades_and_runs_again(self):
        """One second of film, one gray per tenth of a second: it is moved, made half clear, hidden, looped, and stays at its last picture."""
        with Folder() as d:
            d = Path(d)
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "color=white:s=64x64:r=10:d=1", "-vf", "geq=lum='16+20*N':cb=128:cr=128,format=yuv420p", "-c:v", "libx264", "-qp", "0", str(d / "v.mp4")], check=True, creationflags=studio.NO_WINDOW)
            tag = '<video id="%s" src="v.mp4" muted style="position:absolute;left:%dpx;top:0;width:64px;height:64px" data-start="0" data-duration="3" %s></video>'
            js = "function(t){const a=document.getElementById('a').style;a.transform='translateX('+(t>=1.5?100:0)+'px)';a.opacity=t>=2?.5:1;a.visibility=t>=2.5?'hidden':'visible';this.t=t}"
            page = (PAGE % ("#000", 3, 3, "")).replace('<div id="b"', tag % ("a", 0, "loop") + tag % ("z", 250, "") + '<div id="b"').replace("background:#ff0000", "display:none")
            i = page.index("function(t)"); page = page[:i] + js + page[page.index(",duration:"):]
            (d / "index.html").write_text(page, encoding="utf-8")
            got, said = stills.stills(d, [0.2, 1.2, 1.7, 2.2, 2.7])
            self.assertFalse(said)
            at = [np.asarray((x if hasattr(x, "convert") else Image.open(io.BytesIO(x))).convert("L")).astype(int) for _, x in got]
            gray = lambda n: 20 * n * 255 / 219  # noqa: E731
            for k, x, want in ((0, 32, gray(2)), (1, 32, gray(2)), (2, 32, 0), (2, 132, gray(7)), (3, 132, gray(2) / 2), (4, 132, 0), (0, 282, gray(2)), (1, 282, gray(9)), (4, 282, gray(9))):
                with self.subTest(picture=k, x=x):
                    self.assertAlmostEqual(at[k][32, x], want, delta=5)

    def test_a_film_a_part_of_it_and_a_single_picture_show_the_same_frame(self):
        """Every frame of the footage carries its own number in black and white fields."""
        def number(p):
            return sum(int(p[36, int((b + 0.5) * 32)] > 128) << b for b in range(12))
        for name, fps, start, speed in (("24", 24, 1.234, 1), ("30000/1001", 30000 / 1001, 1.0, 1), ("60", 60, 0, 2)):
            a = np.zeros((round(fps * 6), 72, 384), np.uint8)
            for i in range(len(a)):
                for b in range(12):
                    a[i, :, b * 32:b * 32 + 32] = 255 * (i >> b & 1)
            f = self.d / f"n{fps:.0f}"
            f.mkdir()
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "gray", "-s", "384x72", "-r", name, "-i", "-", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-qp", "10", str(f / "v.mp4")],
                           input=a.tobytes(), check=True, creationflags=studio.NO_WINDOW)
            (f / "index.html").write_text(f"""<html><body style="margin:0"><div data-composition-id="main" data-start="0" data-duration="2" data-width="384" data-height="72" data-fps="30">
<video id="v0" src="v.mp4" data-start="0" data-duration="2" data-media-start="{start}" data-playback-rate="{speed}" style="width:384px;height:72px" muted></video></div></body></html>""", encoding="utf-8")
            Job(f, f / "all.mp4", fps=30).run()
            Job(f, f / "part.mp4", fps=30, a=0.5, b=1.5).run()
            whole, part = ([number(x) for x in pictures(f / n, 384, 72)[..., 0]] for n in ("all.mp4", "part.mp4"))
            self.assertEqual(whole, [int((start + (k / 30 + 0.0156) * speed) * fps + 1e-6) for k in range(60)], name)
            self.assertEqual(part, whole[15:45], name)
            at = [0, 1, 16, 31, 32, 50]
            self.assertEqual([number(np.asarray(im.convert("L"))) for _, im in stills.stills(f, [k / 30 for k in at], 0, 2)[0]], [whole[k] for k in at], name)

    def test_hdr_footage_is_colored_in_the_export(self):
        """Phone footage in HDR: the export takes only the frames it needs from the original, and shows the colors of the large copy, also turned and sped up."""
        src, flat = self.d / "hdr.mov", self.d / "turned.mov"
        r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=640x360:r=30:d=3", "-vf", "format=yuv420p10le", "-c:v", "libx265", "-crf", "8",
                            "-x265-params", "log-level=none:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc", "-color_primaries", "bt2020", "-color_trc", "arib-std-b67", "-colorspace", "bt2020nc", "-tag:v", "hvc1", str(flat)], capture_output=True)
        if r.returncode:
            self.skipTest("this FFmpeg cannot write HEVC")
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-display_rotation", "90", "-i", str(flat), "-c", "copy", str(src)], check=True, capture_output=True)
        it = studio.probe(src)
        self.assertEqual((it["w"], it["h"], bool(it.get("hdr"))), (360, 640, True))
        copy = self.d / "copy.mp4"
        self.assertTrue(studio._from_hdr(src, copy))
        self.assertFalse(studio.probe(copy).get("hdr"))
        v = {}
        for name, f in (("original", src), ("copy", copy)):
            film = self.page()
            (film / "assets").mkdir(exist_ok=True)
            (film / f"assets/{name}{f.suffix}").write_bytes(f.read_bytes())
            page = PAGE % ("#000000", 1, 1, "")
            page = page.replace('data-width="320" data-height="180"', 'data-width="180" data-height="320"').replace("width:320px;height:180px", "width:180px;height:320px")
            (film / "index.html").write_text(page.replace('<div id="b"', f'<video id="v" class="clip" src="assets/{name}{f.suffix}" data-start="0" data-duration="1" data-media-start="0.5" data-playback-rate="2" muted '
                                                          'style="position:absolute;inset:0;width:180px;height:320px;object-fit:cover"></video><div id="b"'), encoding="utf-8")
            out = self.d / f"{name}.out.mp4"
            r = engine(film, "-o", out, "--fps", 10)
            self.assertEqual(r.returncode, 0, r.stdout[-400:])
            v[name] = pictures(out, 180, 320).astype(int)
        self.assertEqual(len(v["original"]), len(v["copy"]))
        self.assertGreater(v["copy"].std(), 30)  # really a picture
        for a, b in zip(v["original"], v["copy"]):
            self.assertLess(np.abs(a - b).mean(), 7)  # a pattern of thin lines, which the encoder of a graphics card smooths (the next picture: 11); real footage: under 1
            self.assertLess(abs(a.mean() - b.mean()), 2)

    def test_stills_are_quick_the_second_time(self):
        f = self.page(secs=2)
        self.addCleanup(stills.close)
        stills.stills(f, [0.1])
        t = time.time()
        got, said = stills.stills(f, [0.5, 1.5])
        self.assertLess(time.time() - t, 3)
        self.assertEqual([t for t, _ in got], [0.5, 1.5])
        self.assertEqual(got[1][1].convert("RGB").getpixel((170, 80)), (255, 0, 0))

    def test_a_browser_that_gives_no_picture_is_replaced(self):
        """As it happens on Linux now and then: the browser runs and answers, but one page never gives a picture."""
        real, made = browser.Browser.call, []

        def call(b, method, *a, **k):
            if method == "Page.captureScreenshot":
                if b not in made:
                    made.append(b)
                if b is made[0]:
                    raise browser.NoAnswer("no picture")
            return real(b, method, *a, **k)
        f = self.page(secs=2)
        self.addCleanup(stills.close)
        stills.close()
        with mock.patch.object(browser.Browser, "call", call):
            Job(f, self.d / "a.mp4", tabs=3).run()
            got = pictures(self.d / "a.mp4", 320, 180)
            self.assertEqual(len(got), 60)
            for n in (0, 14, 31, 59):
                x = np.where(got[n][80, :, 0] > 128)[0]
                self.assertAlmostEqual(x.min(), round(n / 30 * 100), delta=2, msg=f"picture {n}")
            for look in (lambda tab, job: tab.shot(stills.FINE // 2), lambda tab, job: (tab.page.run(f"__fulatoSeek(.5,{stills.FINE // 2})"), tab.page.shot())[1]):
                made.clear()
                raw = stills.visit(f, look)[0]
                self.assertEqual(Image.open(io.BytesIO(raw)).convert("RGB").getpixel((70, 80)), (255, 0, 0))
                self.assertEqual(len(made), 2)
            made.clear()
            self.assertEqual([im.convert("RGB").getpixel((round(t * 100) + 20, 80)) for t, im in stills.stills(f, [0.2, 0.7, 1.2, 1.7])[0]], [(255, 0, 0)] * 4)
            with mock.patch.object(browser.Page, "shot", side_effect=browser.NoAnswer("no picture")):  # it never works: that is said, and nothing goes round in circles
                with self.assertRaises(browser.BrowserError):
                    stills.visit(f, lambda tab, job: tab.shot(stills.FINE // 2))
        stills.close()
        self.assertEqual([b for b in browser._all if b.proc.poll() is None], [])

    def test_nothing_is_left_after_a_stop(self):
        p = subprocess.Popen(studio.engine_cmd("render", self.page(secs=600), "-o", self.d / "a.mp4"), stdout=subprocess.PIPE, env=studio.engine_env(), creationflags=studio.NO_WINDOW)
        me, end, kids = psutil.Process(p.pid), time.time() + 40, []
        while time.time() < end and not any(drawing(k) for k in kids):
            time.sleep(0.2)
            kids = me.children(recursive=True)
        self.assertTrue(any(drawing(k) for k in kids))
        kids = {k.pid: k for k in [*kids, *me.children(recursive=True)]}.values()
        p.kill()  # as hard as it gets: the engine can't tidy up itself
        p.wait(10)
        p.stdout.close()
        self.assertEqual(left(kids), [])

    def test_a_page_that_fails_says_so_and_leaves_no_file(self):
        f = self.page()
        (f / "index.html").write_text("<html><body>nothing here</body></html>", encoding="utf-8")
        r = engine(f, "-o", self.d / "a.mp4")
        self.assertNotEqual(r.returncode, 0)
        self.assertTrue([x for x in r.stdout.splitlines() if not x.startswith("@")])
        self.assertEqual([x for x in self.d.iterdir() if x.is_file()], [])


if __name__ == "__main__":
    unittest.main()
