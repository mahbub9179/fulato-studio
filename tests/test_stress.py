"""A film with much in it: clips with transitions, looks and effects, pictures on top, captions and three sound tracks. It is stopped in the
middle and goes on, and nothing may keep running afterwards. Four minutes with a small picture, so that every check of a change stays short.
FULATO_STRESS=long makes it 20 minutes with 120 clips and 400 captions: memory has to stay level from the first minute to the last. Run that
one before a release. FULATO_STRESS=1080 does the same in full HD at 30 pictures a second."""
import json
import os
import shutil
import subprocess
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

import psutil

from fulato_studio import studio
from tests.page import left
from tests.test_encoders import frames
from tests.test_engine import has_browser

FULL = os.environ.get("FULATO_STRESS") == "1080"
LONG = FULL or os.environ.get("FULATO_STRESS") == "long"
MINUTES, SIDE, FPS = 20 if LONG else 4, 1080 if FULL else 270, 30 if FULL else 10
GB = 1 << 30
QUIET = {"creationflags": studio.NO_WINDOW}


def ff(*a):
    subprocess.run(["ffmpeg", "-v", "error", "-y", *map(str, a)], check=True, **QUIET)


def sound_of(f: Path) -> float:
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=duration", "-of", "csv=p=0", str(f)], capture_output=True, text=True, **QUIET)
    return float(r.stdout.strip().strip(",") or 0)


class Watcher(threading.Thread):
    """The memory of the export and of everything it started, once a second: what each program has for itself, so that what they share is not counted again for every one of them."""

    def __init__(self, pid: int):
        super().__init__(daemon=True)
        self.p, self.seen, self.use, self.most, self.kinds = psutil.Process(pid), {}, [], 0, {}

    def kind(self, x) -> str:
        if x.pid not in self.kinds:
            c = x.cmdline()
            self.kinds[x.pid] = next((a[7:] for a in c if a.startswith("--type=")), Path(c[0]).stem if c else "?")
        return self.kinds[x.pid]

    def run(self):
        while True:
            try:
                all_ = [self.p, *self.p.children(recursive=True)]
            except psutil.NoSuchProcess:
                return
            n, by = 0, {}
            for x in all_:
                self.seen[x.pid] = x
                try:
                    m = x.memory_full_info().uss
                    n += m
                    by[self.kind(x)] = by.get(self.kind(x), 0) + m
                except (psutil.NoSuchProcess, psutil.AccessDenied):  # it is just ending
                    pass
            self.use.append((time.time(), n, by))
            self.most = max(self.most, len(all_))
            time.sleep(1)

    def left(self) -> list:  # Windows needs a moment to take a browser with much graphics memory apart
        return [x.as_dict(["pid", "name", "num_threads", "cmdline"], ad_value="?") for x in left([x for x in list(self.seen.values()) if x.pid != self.p.pid], 60)]


@unittest.skipUnless(has_browser(), "no browser here")
class Long(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.dir = Path(tempfile.mkdtemp(prefix="fulato-studio-test-"))
        cls.addClassCleanup(shutil.rmtree, cls.dir, True)
        for k, v in (("MEDIA", "media.json"), ("DERIVED", "derived"), ("PROJECTS", "projects"), ("HISTORY", "history"), ("RENDERS", "renders"), ("DATA", "data")):
            p = mock.patch.object(studio, k, cls.dir / v)
            p.start()
            cls.addClassCleanup(p.stop)
        ids = []
        for i, look in enumerate(("testsrc2=s=1280x720:r=30:d=30", "gradients=s=1280x720:r=30:d=30:c0=#0b3b5a:c1=#f0b46a:speed=0.02", "mandelbrot=s=1280x720:r=30,trim=duration=30")):
            f = cls.dir / f"v{i}.mp4"
            ff("-f", "lavfi", "-i", look, "-f", "lavfi", "-i", f"sine=f={220 * (i + 1)}:d=30", "-shortest", "-pix_fmt", "yuv420p", "-c:v", "libx264", "-preset", "veryfast", "-g", "30", "-c:a", "aac", f)
            ids.append(studio.add_media(f, "admin")["id"])
        logo, music, voice = cls.dir / "logo.png", cls.dir / "music.wav", cls.dir / "voice.wav"
        ff("-f", "lavfi", "-i", "color=c=orange:s=300x300", "-frames:v", "1", logo)
        ff("-f", "lavfi", "-i", "anoisesrc=d=120:c=pink:a=0.1", "-ac", "2", music)
        ff("-f", "lavfi", "-i", "sine=f=330:d=6", voice)
        logo, music, voice = (studio.add_media(f, "admin")["id"] for f in (logo, music, voice))
        secs, kinds = MINUTES * 60, ("fade", "none", "wipe", "none")
        body = {"name": "Long", "aspect": "16:9", "adjust": [{"id": "ad", "start": 60, "dur": MINUTES * 15, "contrast": 1.1}], "marks": [],
                "clips": [{"id": f"c{i}", "media": ids[i % 3], "in": i % 7, "out": i % 7 + 10.5, "speed": 1, "volume": 0.5, "trans": {"kind": kinds[i % 4], "dur": 0.5}, "look": {"adjust": {"contrast": (i % 5) / 10}},
                           "motion": ("none", "zoomin")[i % 2], "bgblur": i % 9 == 0} for i in range(MINUTES * 6)],
                "texts": [{"id": f"t{i}", "text": f"Caption number {i} of the long film", "start": i * 3.0, "dur": 2.8, "x": 0.5, "y": 0.85, "size": 40} for i in range(secs // 3)],
                "overlays": [{"id": f"o{i}", "media": logo if i % 2 else ids[i % 3], "start": i * 40.0, "dur": 12, "in": 0, "x": 0.8, "y": 0.2, "w": 0.25, "volume": 0} for i in range(MINUTES * 3 // 2)],
                "audio": [*({"id": f"m{i}", "media": music, "start": i * 120.0, "in": 0, "out": 120, "volume": 0.3} for i in range(MINUTES // 2)), *({"id": f"v{i}", "media": voice, "start": i * 20.0 + 2, "in": 0, "out": 6, "volume": 1} for i in range(MINUTES * 3))]}
        pid = studio.create("admin", "Long", "16:9")["id"]
        cls.pr = studio.save(pid, body, "admin", True)
        cls.secs = studio.duration(cls.pr)
        cls.film = cls.dir / "film"
        t = time.time()
        studio.composition(cls.pr, cls.film, SIDE)
        cls.made = time.time() - t

    def start(self, out: Path, *more) -> tuple:
        log = out.with_suffix(".log").open("w", encoding="utf-8")
        self.addCleanup(log.close)
        p = subprocess.Popen(studio.engine_cmd("render", self.film, "-o", out, "--fps", FPS, "--scale", SIDE / min(self.pr["w"], self.pr["h"]), "--quality", "draft", "--keep", self.dir / "keep" / "p", *more), stdout=log, stderr=subprocess.STDOUT, env=studio.engine_env(), **QUIET)
        w = Watcher(p.pid)
        w.start()
        return p, w

    def test_1_everything_is_in_it(self):
        self.assertEqual([len(self.pr[k]) for k in ("clips", "texts", "overlays", "audio", "adjust")], [MINUTES * 6, MINUTES * 20, MINUTES * 3 // 2, MINUTES * 7 // 2, 1])
        self.assertGreater(self.secs, MINUTES * 60 * 0.97)
        self.assertLess(self.made, 60)

    def test_2_stopped_in_the_middle_and_nothing_is_left(self):
        p, w = self.start(self.dir / "a.mp4")
        end = time.time() + 300
        while time.time() < end and p.poll() is None and len([f for f in self.dir.glob("keep/p/*/*.mp4") if not f.name.startswith("new-")]) < 3:
            time.sleep(0.2)
        self.assertIsNone(p.poll(), (self.dir / "a.log").read_text(encoding="utf-8")[-800:])
        p.kill()  # as when the power goes, or the program is closed by force
        p.wait()
        self.assertEqual(w.left(), [], "programs that still run")

    def test_3_the_whole_film(self):
        out = self.dir / "a.mp4"
        t = time.time()
        p, w = self.start(out)
        code = p.wait(3600)
        took = time.time() - t
        said = (self.dir / "a.log").read_text(encoding="utf-8", errors="replace")
        self.assertEqual(code, 0, said[-1200:])
        did = json.loads(said.split("@done ")[1].splitlines()[0])
        self.assertGreaterEqual(did["kept"], 3 * 30 * FPS, "the parts of the stopped export are used")
        self.assertEqual(w.left(), [], "programs that still run")
        at = frames(out)
        self.assertAlmostEqual(len(at) / FPS, self.secs, delta=0.2)
        self.assertLess(max(abs(x - i / FPS) for i, x in enumerate(at)), 0.002, "no gap and no picture twice")
        self.assertAlmostEqual(sound_of(out), self.secs, delta=0.3)
        n = len(w.use)
        early, late = max(x for _, x, _ in w.use[n // 6:n // 2]), max(x for _, x, _ in w.use[n // 2:n * 5 // 6])
        most = max(x for _, x, _ in w.use)
        memory = f"memory {early / GB:.2f} GB in the first half, {late / GB:.2f} GB in the second, {most / GB:.2f} GB at most" if most else "memory: this system does not tell"  # macOS says it only to an administrator
        print(f"\n{self.secs / 60:.1f} minutes, {SIDE}p{FPS}, {len(at)} pictures in {took:.0f} s with {did['encoder']}: {(len(at) - did['kept']) / took:.0f} a second; "
              f"{memory}; {w.most} programs at most", flush=True)
        for i in range(10 if most else 0):  # which program has the memory, ten times on the way
            _, x, by = max(w.use[n * i // 10:n * (i + 1) // 10] or w.use[-1:], key=lambda u: u[1])
            print(f"  {i * 10:2}%  {x / GB:.2f} GB  " + ", ".join(f"{k} {v / GB:.2f}" for k, v in sorted(by.items(), key=lambda b: -b[1])[:6]), flush=True)
        if LONG:  # a short film is over before its memory says anything
            self.assertLess(late, early * 1.35 + 0.3 * GB, "memory grows with the length of the film")
        self.assertLess(most, (10 if FULL else 6) * GB)


if __name__ == "__main__":
    unittest.main()
