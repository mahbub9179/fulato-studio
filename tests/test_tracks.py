"""Whole tracks: another order, and solo, the same in the viewer, in the export and for an AI app."""
import json
import subprocess
import time
import unittest

from fulato_studio import ai_edit
from tests.page import QUIET, PageTest

BUTTON = "document.querySelector('[data-head=\"%s\"] %s')"


class Tracks(PageTest):
    def color(self, name, c):
        f = self.dir / f"{name}.png"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"color={c}:s=200x200", "-frames:v", "1", str(f)], check=True, **QUIET)
        return self.api("/api/video/studio/media", {"file": str(f)})["media"]["id"]

    def two(self):
        over = lambda i, m, r: {"id": i, "media": m, "start": 0, "dur": 2, "in": 0, "x": 0.5, "y": 0.5, "w": 0.3, "opacity": 1, "anim": "none", "out": "none", "row": r}
        a, b = self.clip("a.mp4", seconds=2), self.clip("b.mp4", seconds=2, sound="sine=frequency=880")
        return self.film([], w=640, h=360, overlays=[over("red", self.color("red", "0xff0000"), 0), over("blue", self.color("blue", "0x0000ff"), 1)],
                         texts=[{"id": "t", "text": "WORD", "start": 0, "dur": 2, "x": 0.5, "y": 0.9, "size": 60, "color": "#ffffff", "font": "sans", "anim": "none", "out": "none"}],
                         audio=[{"id": "s1", "media": a, "start": 0, "in": 0, "out": 2, "volume": 1}, {"id": "s2", "media": b, "start": 0, "in": 0, "out": 2, "volume": 1, "row": 1}],
                         tracks={"O": {"lock": True}, "rows": {"O1": {"name": "Under"}, "O2": {"name": "Over", "color": "#3b82f6"}, "A2": {"name": "High"}}}, mix={"s": {"A0": {"g": -3}, "A1": {"pan": 0.5}}})

    def get(self, pid):
        return self.api(f"/api/video/studio/projects/{pid}")["project"]

    def saved(self, pid, good, seconds=10):
        end = time.time() + seconds
        while not good(p := self.get(pid)) and time.time() < end:
            time.sleep(0.2)
        self.assertTrue(good(p), json.dumps({k: p.get(k) for k in ("tracks", "mix", "overlays", "audio")})[:1500])
        return p

    def middle(self, pid):
        self.api(f"/api/video/studio/projects/{pid}/export", {"quality": "draft"})
        end = time.time() + 60
        while (e := self.get(pid)["export"]).get("status") not in ("done", "error") and time.time() < end:
            time.sleep(0.2)
        self.assertEqual(e.get("status"), "done", e)
        r = subprocess.run(["ffmpeg", "-v", "error", "-ss", "0.5", "-i", e["output"], "-frames:v", "1", "-vf", "crop=4:4:iw/2:ih/2,format=rgb24", "-f", "rawvideo", "-"], capture_output=True, **QUIET)
        return "rgb"[max(range(3), key=lambda i: r.stdout[i])]

    def test_solo_and_order(self):
        pid = self.two()
        self.assertEqual(self.middle(pid), "b")
        pg = self.page(pid)
        self.until(pg, "!!" + BUTTON % ("O:1", ".nle-solo"))
        words = "document.querySelector('[data-stage]').textContent.includes('WORD')"
        self.until(pg, words)
        # solo: only the red one is left, in the viewer and in the export
        pg.run(BUTTON % ("O:0", ".nle-solo") + ".click()")
        self.saved(pid, lambda p: p["tracks"]["O"].get("solo"))
        self.until(pg, f"!({words})")
        self.assertEqual(self.middle(pid), "r")
        pg.run(BUTTON % ("O:0", ".nle-solo") + ".click()")
        self.until(pg, words)
        # the lower track goes above the other: with the keyboard
        name = BUTTON % ("O:0", ".nle-tname")
        pg.run(f"{name}.dispatchEvent(new KeyboardEvent('keydown',{{key:'ArrowUp',altKey:true,bubbles:true}}))")
        p = self.saved(pid, lambda p: p["overlays"][0]["id"] == "blue")
        self.assertEqual([(o["id"], o.get("row", 0)) for o in p["overlays"]], [("blue", 0), ("red", 1)])
        t = p["tracks"]
        self.assertEqual((t["rows"]["O1"]["name"], t["rows"]["O1"]["color"], t["rows"]["O2"]["name"], t["rows"]["O2"]["lock"], t["O"]["lock"]), ("Over", "#3b82f6", "Under", True, False))
        self.assertEqual(self.middle(pid), "r")
        # a sound track, dragged by its name: its channel in the mixer goes with it
        pg.run("""(()=>{const a=document.querySelector('[data-head="A:0"] .nle-tname'),b=document.querySelector('[data-head="A:1"]').getBoundingClientRect(),r=a.getBoundingClientRect(),x=r.left+5
          const go=(k,y,el)=>el.dispatchEvent(new PointerEvent(k,{bubbles:true,cancelable:true,button:0,pointerId:1,clientX:x,clientY:y}))
          go('pointerdown',r.top+5,a);go('pointermove',r.top+20,window);go('pointermove',b.top+b.height/2,window);go('pointerup',b.top+b.height/2,window)})()""")
        p = self.saved(pid, lambda p: p["audio"][0]["id"] == "s2")
        self.assertEqual((p["mix"]["s"]["A0"], p["mix"]["s"]["A1"]), ({"pan": 0.5}, {"g": -3}))
        self.assertEqual(p["tracks"]["rows"]["A1"]["name"], "High")
        pg.run(BUTTON % ("A:0", ".nle-solo") + ".click()")
        self.saved(pid, lambda p: p["mix"]["s"]["A0"].get("solo"))

    def test_an_ai_app_does_the_same(self):
        p = self.get(self.two())
        ai_edit.step(p, {"op": "track", "track": "under", "to": 2, "solo": True})
        self.assertEqual([(o["id"], o.get("row", 0)) for o in p["overlays"]], [("blue", 0), ("red", 1)])
        self.assertEqual((p["tracks"]["rows"]["O2"]["name"], p["tracks"]["rows"]["O2"]["solo"], p["tracks"]["rows"]["O2"]["lock"], bool(p["tracks"]["O"].get("lock"))), ("Under", True, True, False))
        ai_edit.step(p, {"op": "track", "track": "A1", "to": 2, "name": "Low"})
        self.assertEqual((p["mix"]["s"], [a["id"] for a in p["audio"]]), ({"A1": {"g": -3}, "A0": {"pan": 0.5}}, ["s2", "s1"]))
        ai_edit.step(p, {"op": "track", "track": "Low", "solo": True})
        self.assertEqual(ai_edit.view(p)["tracks"]["A2"], {"name": "Low", "solo": True})
        for bad in ({"track": "O7", "hide": True}, {"track": "V", "to": 1}, {"track": "O1", "to": 9}):
            with self.assertRaises(ai_edit.Problem):
                ai_edit.step(p, {"op": "track", **bad})


if __name__ == "__main__":
    unittest.main()
