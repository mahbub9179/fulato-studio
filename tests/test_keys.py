"""Keyframes of clips, texts and overlays: their rows on the timeline, and the same movement in the export. And see-through videos that are laid over a film without a browser."""
import json
import subprocess
import time
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

from tests.page import QUIET, PageTest


class Keys(PageTest):
    def picture(self, name, look, seconds=0):
        f = self.dir / name
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", look, *(["-t", str(seconds), "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-lossless", "1", "-auto-alt-ref", "0"] if seconds else ["-frames:v", "1"]), str(f)], check=True, **QUIET)
        return self.api("/api/video/studio/media", {"file": str(f)})["media"]["id"]

    def made(self, pid, **o):
        self.api(f"/api/video/studio/projects/{pid}/export", {"res": 360, **o})
        end = time.time() + 90
        while (e := self.api(f"/api/video/studio/projects/{pid}")["project"]["export"]).get("status") not in ("done", "error") and time.time() < end:
            time.sleep(0.2)
        self.assertEqual(e.get("status"), "done", e)
        return e["output"]

    def at(self, film, t):
        f = self.dir / "shot.png"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", str(t), "-i", film, "-frames:v", "1", str(f)], check=True, **QUIET)
        with Image.open(f) as im:
            return np.asarray(im.convert("RGB").resize((640, 360)), int)

    def test_a_text_and_an_overlay_move_the_same_way_in_the_export(self):
        red = self.picture("red.png", "color=0xff0000:s=100x100")
        pid = self.film([], w=640, h=360, texts=[{"id": "t1", "text": "WORD", "start": 0, "dur": 2, "x": 0.5, "y": 0.8, "size": 60, "color": "#ffffff", "font": "sans", "anim": "none", "out": "none", "kf": {"op": [[0, 1, -1], [1, 0]]}}],
                        overlays=[{"id": "o1", "media": red, "start": 0, "dur": 2, "in": 0, "x": 0.25, "y": 0.4, "w": 0.1, "opacity": 1, "anim": "none", "out": "none", "kf": {"x": [[0, 0], [1, 0.5]], "s": [[0, 1], [1, 2]], "fx": [[0, 1]], "bad": [[0, 1]]}}])
        p = self.api(f"/api/video/studio/projects/{pid}")["project"]
        self.assertEqual(p["overlays"][0]["kf"], {"x": [[0, 0], [1, 0.5]], "s": [[0, 1], [1, 2]]})
        film = self.made(pid)

        def box(a):
            y, x = np.nonzero((a[..., 0] > 150) & (a[..., 1] < 90))
            return round(x.mean()), round(x.max() - x.min() + 1)
        a, b, c = self.at(film, 0), self.at(film, 0.5), self.at(film, 1.5)
        for got, want in zip((box(a), box(b), box(c)), ((160, 64), (320, 96), (480, 128))):
            self.assertAlmostEqual(got[0], want[0], delta=8)
            self.assertAlmostEqual(got[1], want[1], delta=8)
        words = [int((x[250:330].min(axis=2) > 200).sum()) for x in (a, b, c)]
        self.assertGreater(words[0], 300)
        self.assertGreater(words[1], 300)  # held until the next keyframe
        self.assertEqual(words[2], 0)
        pg = self.page(pid)
        self.until(pg, "document.querySelector('[data-stage] img')?.getBoundingClientRect().width>0")
        r = pg.run("(()=>{const s=document.querySelector('[data-stage]').getBoundingClientRect(),i=document.querySelector('[data-stage] img').getBoundingClientRect();return [(i.x+i.width/2-s.x)/s.width*640,i.width/s.width*640]})()")
        self.assertAlmostEqual(r[0], 160, delta=2)
        self.assertAlmostEqual(r[1], 64, delta=2)

    def test_rows_on_the_timeline(self):
        c = self.clip("move.mp4")
        pid = self.film([{"media": c}], texts=[{"id": "t1", "text": "Hello", "start": 1, "dur": 2, "x": 0.5, "y": 0.5, "size": 60, "font": "sans", "anim": "none"}])
        pg = self.page(pid)
        saved = lambda f, want: self.wait(lambda: f(self.api(f"/api/video/studio/projects/{pid}")["project"]), want)  # noqa: E731
        drag = """(async(sel,dx)=>{const e=document.querySelector(sel),r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,o=(t,x)=>new PointerEvent(t,{bubbles:true,cancelable:true,clientX:x,clientY:y,button:0,pointerId:1,pointerType:'mouse'});
          e.dispatchEvent(o('pointerdown',x));for(let i=1;i<=5;i++){window.dispatchEvent(o('pointermove',x+dx*i/5));await new Promise(r=>setTimeout(r,30))}window.dispatchEvent(o('pointerup',x+dx))})"""
        pg.run(drag + "('[data-id=\"c0\"]',0)")
        self.until(pg, "!!document.querySelector('[data-id=\"c0\"] .kr-b')")
        pg.run("document.querySelector('[data-id=\"c0\"] .kr-b').click()")
        self.assertEqual(self.until(pg, "[...document.querySelectorAll('.kr-h span')].map(x=>x.textContent).join()"), "Position,Scale,Rotation,Opacity")
        pg.run("document.querySelector('[aria-label=\"Scale: keyframe at the playhead\"]').click()")
        saved(lambda p: p["clips"][0].get("kf"), {"s": [[0, 1]]})
        pg.run("(()=>{const e=document.querySelectorAll('.kr-s')[1],r=e.getBoundingClientRect();e.dispatchEvent(new MouseEvent('dblclick',{bubbles:true,clientX:r.x+r.width/2,clientY:r.y+5}))})()")
        k = self.wait(lambda: self.api(f"/api/video/studio/projects/{pid}")["project"]["clips"][0]["kf"]["s"], lambda v: len(v) == 2)
        self.assertAlmostEqual(k[1][0], 2, delta=0.1)
        self.assertEqual(pg.run("document.querySelectorAll('.kr-d').length"), 2)
        pg.run(drag + "('.kr-d:nth-of-type(2)',40)")
        k2 = self.wait(lambda: self.api(f"/api/video/studio/projects/{pid}")["project"]["clips"][0]["kf"]["s"], lambda v: v[1][0] > k[1][0] + 0.05)
        self.assertEqual(k2[0], [0, 1])
        pg.run("document.querySelector('.kr-d').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}))")
        self.until(pg, "!!document.querySelector('.kr-menu')")
        pg.run("[...document.querySelectorAll('.kr-menu button')].find(x=>x.textContent==='Hold').click()")
        saved(lambda p: p["clips"][0]["kf"]["s"][0], [0, 1, -1])
        pg.run("(()=>{const e=document.querySelectorAll('.kr-d')[1];e.focus();e.dispatchEvent(new KeyboardEvent('keydown',{key:'Delete',bubbles:true,cancelable:true}))})()")
        saved(lambda p: (len(p["clips"]), p["clips"][0]["kf"]), (1, {"s": [[0, 1, -1]]}))  # the keyframe went, not the clip
        pg.run(drag + "('[data-id=\"t1\"]',0)")  # another item is chosen: the rows are its own now
        self.until(pg, "!!document.querySelector('[data-id=\"t1\"] .kr-b[aria-expanded=true]')")
        self.assertEqual(pg.run("document.querySelectorAll('.kr-d').length"), 0)
        self.assertEqual(pg.errors, [])

    def wait(self, f, want, seconds=10):
        end, ok = time.time() + seconds, want if callable(want) else lambda v: v == want
        while time.time() < end:
            try:
                if ok(v := f()):
                    return v
            except (KeyError, IndexError):
                v = None
            time.sleep(0.15)
        self.fail(f"{v} is not {want if not callable(want) else 'what it should be'}")

    def test_a_see_through_video_looks_the_same_without_a_browser(self):
        """Once laid over by the engine itself, once drawn by the page: the same picture, wherever it stands and however faint it is."""
        from fulato_studio.engine.render import Job
        soft = self.picture("soft.webm", "testsrc2=s=320x180:r=30,format=yuva420p,geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':a='255*X/W'", 2)
        base = self.clip("base.mp4", look="smptebars=s=640x360:r=30", seconds=2)
        over = [{"id": f"o{i}", "media": soft, "start": 0, "dur": 2, "in": 0, "x": x, "y": y, "w": w, "opacity": o, "anim": "none", "out": "none"} for i, (x, y, w, o) in enumerate(((0.5, 0.5, 0.5, 1), (0.95, 0.9, 0.4, 0.5), (0.02, 0.1, 0.3, 1)))]
        pid = self.film([{"media": base, "out": 2}], w=640, h=360, overlays=over)
        self.made(pid)
        folder = self.dir / "data" / "studio" / "render" / pid
        film = json.loads((folder / "film.json").read_text(encoding="utf-8"))
        self.assertEqual((len(film["under"]), film["top"]), (3, []))
        page = (folder / "index.html").read_text(encoding="utf-8")

        def pictures(name, fmt):
            out = self.dir / name
            job = Job(folder, out, 30, 0, 1, fmt=fmt, quality="delivery")
            did = job.run()
            raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(out), "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True, **QUIET).stdout
            return did, np.frombuffer(raw, np.uint8).reshape(-1, 360, 640, 3).astype(int)
        for fmt, ext in (("mp4", "mp4"), ("mov", "mov")):
            did, a = pictures("engine." + ext, fmt)
            self.assertEqual((did["under"], did["drawn"]), (30, 0))
            try:
                (folder / "film.json").write_text(json.dumps({**film, "under": [], "top": [[0, 2, True]]}), encoding="utf-8")
                (folder / "index.html").write_text(page.replace(" data-under", ""), encoding="utf-8")
                did, b = pictures("page." + ext, fmt)
                self.assertEqual((did["under"], did["drawn"]), (0, 30))
            finally:
                (folder / "film.json").write_text(json.dumps(film), encoding="utf-8")
                (folder / "index.html").write_text(page, encoding="utf-8")
            self.assertEqual(len(a), len(b))
            self.assertLess(np.abs(a - b).mean(), 2.5, fmt)
            self.assertLess(np.abs(a.mean(axis=(0, 1, 2)) - b.mean(axis=(0, 1, 2))).max(), 1, fmt)


if __name__ == "__main__":
    unittest.main()
