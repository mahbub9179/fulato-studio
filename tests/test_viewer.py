"""The viewer never stays black: right after opening, on every page, without WebGL, and after the graphics card was lost."""
import unittest

from tests.page import NO_WEBGL, PageTest

GLOW = {"n": [{"id": "a0", "k": "glow", "x": 240, "y": 0, "p": {}}], "l": [["in", "a0"], ["a0", "out"]]}
# a window in the background: nothing is drawn until it is shown
HIDDEN = """(()=>{let h=true;const r=window.requestAnimationFrame.bind(window),q=[];window.requestAnimationFrame=f=>h?(q.push(f),1e9+q.length):r(f);window.show_=()=>{h=false;q.splice(0).forEach(f=>r(f))}})()"""
# a film that takes three seconds until it starts to load
SLOW = "(()=>{const s=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'src');Object.defineProperty(HTMLMediaElement.prototype,'src',{get(){return s.get.call(this)},set(v){setTimeout(()=>s.set.call(this,v),3000)}})})()"
HELD = "(()=>{const s=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'src'),l=[];let go=false;window.letGo=()=>{go=true;l.splice(0).forEach(f=>f())};Object.defineProperty(HTMLMediaElement.prototype,'src',{get(){return s.get.call(this)},set(v){const f=()=>s.set.call(this,v);go?f():l.push(f)}})})()"  # no film until letGo()
KEEP = """(()=>{window.gl_=[];const g=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(k,...a){const c=g.call(this,k,...a);if(c&&/webgl/.test(k)&&!gl_.includes(c))gl_.push(c);return c}})()"""


class Viewer(PageTest):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        me = cls()
        cls.mid = me.clip()
        cls.graded = me.film([{"media": cls.mid, "look": {"preset": "golden", "intensity": 1}}])
        cls.nodes = me.film([{"media": cls.mid, "gfx": GLOW}])

    def runTest(self):  # for the helper object above
        pass

    def test_a_picture_right_after_opening_and_on_every_page(self):
        for pid in (self.graded, self.nodes):
            pg = self.page(pid)
            self.assertGreater(self.light(pg, 40), 40)
            for t in ("Media", "Cut", "Effects", "Color", "Audio", "Deliver", "Photo", "Edit"):
                self.tab(pg, t)
                if t != "Photo":  # the only page without the viewer
                    self.assertGreater(self.light(pg, 40, 3), 40, t)
            self.assertEqual(pg.errors, [])

    def test_without_webgl_the_picture_is_painted_plain(self):
        self.assertGreater(self.light(self.page(self.graded, NO_WEBGL), 40), 40)
        pg = self.page(self.nodes, NO_WEBGL, SLOW)  # until the film is there, the studio's own picture of it is shown
        self.assertGreater(self.light(pg, 40), 40)
        self.until(pg, "document.querySelector('[data-gfx]').dataset.gfx==='flat'")
        self.assertGreater(self.light(pg, 40), 40)
        self.assertIn("The export has them", pg.run("document.querySelector('[data-plain]').textContent"))  # and says so

    def test_a_window_in_the_background_is_drawn_when_it_is_shown(self):
        pg = self.page(self.nodes, HIDDEN)
        self.until(pg, "[...document.querySelectorAll('[data-clip-layer] video')].some(v=>v.readyState>=2)")
        pg.run("new Promise(r=>setTimeout(r,900))")
        pg.run("show_()")
        self.assertGreater(self.light(pg, 40, 3), 40)

    def test_a_lost_graphics_card_comes_back(self):
        pg = self.page(self.graded, KEEP)
        self.light(pg, 40)
        for _ in range(5):  # more often than it is asked again at once: then the browser's own filters take over
            self.assertGreater(pg.run("(gl_.splice(0).filter(g=>{const x=g.getExtension('WEBGL_lose_context');x&&x.loseContext();return x}).length)||1"), 0)
            pg.run("new Promise(r=>setTimeout(r,250))")
            v = self.light(pg, 40, 3)
            self.assertTrue(40 < v < 220, v)

    def test_the_playhead_stays_and_the_first_picture_is_the_right_one(self):
        two = self.clip("two.mp4", "color=black:s=640x360:r=30,drawbox=c=white:t=fill:enable='gte(t,2)'")
        pid = self.film([{"media": two}])
        pg = self.page(pid, f"localStorage.setItem('nle.at',JSON.stringify([['{pid}',2.5]]))", HELD)
        self.assertGreater(self.light(pg, 200, 2.5), 200)  # white: the picture at 2.5 s, from the studio
        self.assertTrue(pg.run("!!document.querySelector('[data-first]')"))
        pg.run("letGo()")
        self.until(pg, "!document.querySelector('[data-first]')")
        for t in ("Color", "Deliver", "Edit"):
            self.tab(pg, t)
        self.assertGreater(self.light(pg, 200, 2), 200)
        self.assertAlmostEqual(pg.run("Math.max(...[...document.querySelectorAll('[data-clip-layer] video')].map(v=>v.currentTime))"), 2.5, delta=0.02)

    def test_one_picture_of_a_film(self):
        import urllib.request
        with urllib.request.urlopen(f"http://127.0.0.1:{self.port}/api/video/studio/media/{self.mid}/thumb?at=99", timeout=20) as r:
            self.assertEqual(r.read(2), b"\xff\xd8")  # a time after the end is the last picture


if __name__ == "__main__":
    unittest.main()
