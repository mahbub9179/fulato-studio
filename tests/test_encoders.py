"""Encoders of graphics cards, the way back to the processor, and long films that go on where they were stopped."""
import io
import json
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

import psutil
from PIL import Image

from fulato_studio import studio, studio_fast, studio_render
from fulato_studio.engine import keep, render
from fulato_studio.engine.render import EncoderStopped, Job
from tests.page import Folder
from tests.test_engine import PAGE, engine, has_browser


def ff(*a) -> str:
    return subprocess.run(["ffmpeg", "-hide_banner", *a], capture_output=True, text=True, errors="ignore", creationflags=studio.NO_WINDOW).stdout


def frames(f: Path) -> list:
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v", "-show_entries", "packet=pts_time", "-of", "csv=p=0", str(f)], capture_output=True, text=True, creationflags=studio.NO_WINDOW).stdout
    return sorted(float(x.strip(",")) for x in r.split() if x.strip(","))


class Choice(unittest.TestCase):
    def setUp(self):
        p = mock.patch.dict(studio_fast._found, clear=True)
        p.start()
        self.addCleanup(p.stop)

    def test_every_option_exists(self):
        """AMD, Intel and Apple cards are not in every computer: that FFmpeg knows each option can be seen without them."""
        built = ff("-encoders")
        for name in studio_fast.H264:
            for codec in ("h264", "hevc"):
                n = studio_fast.real(name, codec)
                if not re.search(rf"\b{n}\b", built):
                    continue
                knows = ff("-h", f"encoder={n}") + " -b:v -q:v -qp -g "
                kind = studio_fast.KIND[name]
                for a in [studio_fast.H264[name][2](20, False), studio_fast.H264[name][2](20, True), *([studio_render._vcodec(studio_render.spec({"fmt": "mp4", "codec": "h265" if codec == "hevc" else "h264", "enc": kind}), kind)[0][2:]] if kind != "vaapi" else [])]:
                    for o in [x for x in a if re.match(r"-[a-z]", x)]:
                        if o in ("-global_quality", "-tag:v", "-profile:v", "-maxrate", "-bufsize"):  # every encoder has these
                            continue
                        self.assertRegex(knows, rf"(^|\s){re.escape(o)}\s", f"{n} {o}")

    def test_order_and_choice(self):
        def only(*good):
            return mock.patch.object(studio_fast, "works", lambda n, *a: n in good or n == "libx264")
        with mock.patch.object(studio_fast.sys, "platform", "win32"):
            for good, want in ((("h264_amf",), "h264_amf"), (("h264_qsv",), "h264_qsv"), (("h264_nvenc", "h264_qsv"), "h264_nvenc"), ((), "libx264"), (("h264_videotoolbox",), "libx264")):
                studio_fast._found.clear()
                with only(*good):
                    self.assertEqual(studio_fast.encoder(), want)
            studio_fast._found.clear()
            with only("h264_nvenc", "h264_qsv"):
                self.assertEqual(studio_fast.encoder(only=("qsv", "cpu")), "h264_qsv")
                self.assertEqual(studio_fast.encoder(only=("cpu",)), "libx264")
        with mock.patch.object(studio_fast.sys, "platform", "darwin"), only("h264_videotoolbox"):
            studio_fast._found.clear()
            self.assertEqual(studio_fast.encoder("hevc"), "h264_videotoolbox")
            self.assertEqual(studio_fast.real("h264_videotoolbox", "hevc"), "hevc_videotoolbox")

    def test_a_size_the_card_refuses(self):
        for w, h in ((64, 36), (640, 360)):
            n = studio_fast.encoder("h264", w, h)
            self.assertTrue(studio_fast.works(n, "h264", w, h), (n, w, h))

    def test_each_one_that_is_here(self):
        for name in studio_fast.H264:
            if name != "h264_vaapi" and studio_fast.works(name):
                with Folder() as d:
                    pre, tail, q = studio_fast.H264[name]
                    self.assertTrue(studio_fast.run([*pre, "-f", "lavfi", "-i", "testsrc=s=640x360:r=30:d=1", "-vf", "format=yuv420p" + tail, "-c:v", name, *q(20, False), Path(d) / "a.mp4"]), name)
                    self.assertEqual(len(frames(Path(d) / "a.mp4")), 30)


@unittest.skipUnless(has_browser(), "no browser here")
class Long(unittest.TestCase):
    SECS = 90

    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.film = self.tmp / "film"
        self.film.mkdir()
        (self.film / "index.html").write_text(PAGE % ("#224466", self.SECS, self.SECS, ""), encoding="utf-8")

    def args(self, *more):
        return [self.film, "-o", self.tmp / "a.mp4", "--fps", "10", "--quality", "draft", "--keep", self.tmp / "keep" / "p", *more]

    def test_goes_on_where_it_was(self):
        p = subprocess.Popen(studio.engine_cmd("render", *self.args()), stdout=subprocess.DEVNULL, env=studio.engine_env(), creationflags=studio.NO_WINDOW)
        end = time.time() + 100
        while time.time() < end and p.poll() is None and not list(self.tmp.glob("keep/p/*/00000.mp4")):
            time.sleep(0.02)
        self.assertIsNone(p.poll(), "it should still be at work")
        for c in [*psutil.Process(p.pid).children(recursive=True), psutil.Process(p.pid)]:  # the power goes out
            try:
                c.kill()
            except psutil.NoSuchProcess:
                pass
        p.wait()
        r = engine(*self.args())
        self.assertEqual(r.returncode, 0, r.stdout[-600:])
        did = json.loads(r.stdout.split("@done ")[1].splitlines()[0])
        self.assertGreaterEqual(did["kept"], 300)
        t = frames(self.tmp / "a.mp4")
        self.assertEqual(len(t), self.SECS * 10)
        self.assertLess(max(abs(x - i / 10) for i, x in enumerate(t)), 0.002, "no gap and no picture twice where the parts meet")
        self.assertEqual(list(self.tmp.glob("keep/p/*")), [], "the parts are gone when the film is finished")

    def test_another_film_starts_afresh(self):
        a = keep.key(self.film)
        (self.film / "index.html").write_text(PAGE % ("#224467", self.SECS, self.SECS, ""), encoding="utf-8")
        self.assertNotEqual(a, keep.key(self.film))

    def test_what_an_export_writes_changes_nothing(self):
        """A stopped export leaves its color tables, sounds and notes in the folder of the film. It is still the same film."""
        a = keep.key(self.film)
        for n in ("run-look-3.cube", "mix-run-2.wav", "encoder.log"):
            (self.film / n).write_text("x", encoding="utf-8")
        self.assertEqual(a, keep.key(self.film))
        (self.film / "look.cube").write_text("x", encoding="utf-8")  # a table that belongs to the film
        self.assertNotEqual(a, keep.key(self.film))

    def test_a_card_that_gives_up(self):
        """The encoder of the card dies in the middle. The program makes the film with the processor, whole."""
        code = ("import sys\nfrom fulato_studio import studio_fast as f\nreal = f.encoder\nf.H264['h264_nvenc'] = ([], '', lambda q, fast: ['-frames:v', '40', '-crf', '30'])\n"
                "f.encoder = lambda *a, **k: 'h264_nvenc'\nfrom fulato_studio.engine import render\nstart = render.Job.start\n"
                "render.Job.start = lambda self, args, **k: start(self, ['libx264' if x == 'h264_nvenc' else x for x in args], **k)\n"
                "from fulato_studio.engine.__main__ import main\nsys.exit(main())")
        r = subprocess.run([studio.sys.executable, "-c", code, "render", *map(str, self.args("--end", "20"))], capture_output=True, text=True, env=studio.engine_env(), creationflags=studio.NO_WINDOW, cwd=studio.ROOT, timeout=400)
        self.assertEqual(r.returncode, 0, r.stdout[-800:] + r.stderr[-800:])
        self.assertIn("so the processor makes this film", r.stdout)
        self.assertEqual(json.loads(r.stdout.split("@done ")[1].splitlines()[0])["encoder"], "libx264")
        self.assertEqual(len(frames(self.tmp / "a.mp4")), 200)


class NothingWaitsForEver(unittest.TestCase):
    def setUp(self):
        self.d = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.d, True)
        (self.d / "index.html").write_text(PAGE % ("#224466", 4, 4, ""), encoding="utf-8")

    def job(self, name="a.mp4"):
        return Job(self.d, self.d / name, 10, 0, 4, gpu=False)

    def test_an_ffmpeg_behind_a_small_program(self):
        """The ffmpeg.exe of Chocolatey and Scoop only starts the real one. Both have to end, or whoever reads from it waits for ever."""
        j = self.job()
        small = "import subprocess, sys; subprocess.run(['ffmpeg', '-v', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-i', 'pipe:0', '-f', 'rawvideo', 'pipe:1'], stdin=sys.stdin, stdout=sys.stdout)"
        p = j.start([sys.executable, "-c", small], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        me, end = psutil.Process(p.pid), time.time() + 30
        while not (real := [x for x in me.children(recursive=True) if "ffmpeg" in x.name().lower()]) and time.time() < end:
            time.sleep(0.05)
        self.assertTrue(real)
        self.addCleanup(lambda: [x.kill() for x in real if x.is_running()])
        read = threading.Thread(target=lambda: p.stdout.read(10), daemon=True)
        read.start()
        ending = threading.Thread(target=j.end, args=(p,), daemon=True)
        ending.start()
        ending.join(15)
        read.join(5)
        self.assertFalse(ending.is_alive() or read.is_alive(), "it stands still")
        psutil.wait_procs(real, 5)
        self.assertFalse([x for x in real if x.is_running()])

    def test_a_picture_that_has_to_wait_is_not_lost(self):
        """The film waits for another page. The pictures of this one stay in line until they are wanted, however long that takes."""
        j, got = self.job(), []
        b = io.BytesIO()
        Image.new("RGB", (j.w, j.h), "red").save(b, "JPEG")

        class Page:
            shot = staticmethod(lambda *a, **k: b.getvalue())

        def put(n, f, shared):
            if n == 3:
                time.sleep(3)
            got.append(n)
        real = render.threading.Thread.join
        with mock.patch.object(render.threading.Thread, "join", lambda self, timeout=None: real(self, None if timeout is None else timeout / 100)):  # two minutes are about a second here
            j.page(Page(), 0, 12, put)
        self.assertEqual(got, list(range(12)))

    @unittest.skipUnless(has_browser(), "no browser here")
    def test_an_encoder_that_stands_still(self):
        """It takes no pictures and does not end either. The export ends by itself, with a reason."""
        j, start = self.job(), Job.start
        big = "import time; time.sleep(600)"
        with mock.patch.object(Job, "start", lambda self, a, **k: start(self, [sys.executable, "-c", big] if "libx264" in a else a, **k)), mock.patch.object(render, "ENC_STILL", 4):
            t = time.time()
            with self.assertRaises(EncoderStopped) as e:
                j.run()
        self.assertIn("took no picture", str(e.exception))
        self.assertLess(time.time() - t, 90)
        self.assertFalse([p for p in j.procs if p.poll() is None])

    @unittest.skipUnless(has_browser(), "no browser here")
    def test_a_page_that_never_gives_a_picture(self):
        j = self.job()
        with mock.patch.object(render.Tab, "shot", lambda self, *a, **k: self.job.halt.wait(600) and None), mock.patch.object(render, "ALL_STILL", 6):
            t = time.time()
            with self.assertRaises(RuntimeError) as e:
                j.run()
        self.assertIn("so the export was stopped", str(e.exception))
        self.assertLess(time.time() - t, 90)


if __name__ == "__main__":
    unittest.main()
