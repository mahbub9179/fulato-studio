"""The editor page, walked through like a person would: every page, every tab, the tools of the timeline and the phone layout, without one error."""
import json
import time
import unittest

from tests.page import PageTest

HOOK = """window.bad=[];addEventListener('error',e=>bad.push(e.message));addEventListener('unhandledrejection',e=>bad.push(String(e.reason&&e.reason.message||e.reason)));
const ce=console.error;console.error=(...a)=>{bad.push(a.map(String).join(' ').slice(0,300));ce(...a)}"""


class EditorPage(PageTest):
    def make(self):
        a = self.clip()
        return self.film([{"media": a}, {"media": a, "trans": {"kind": "fade", "dur": 0.5}, "speed": 2}],
                         texts=[{"id": "x0", "text": "Hello there", "start": 0, "dur": 3, "x": .5, "y": .8, "size": 80, "color": "#ffffff", "font": "bold", "anim": "none"}],
                         audio=[{"id": "m0", "media": a, "start": 0.5, "in": 0, "out": 3, "volume": 0.5}], marks=[{"id": "k0", "t": 1, "name": "Here"}])

    def press(self, pg, js, kinds="pointerdown mousedown pointerup mouseup click"):
        self.assertTrue(pg.run(f"""(()=>{{const x={js};if(!x)return false;const r=x.getBoundingClientRect();
            for(const k of {json.dumps(kinds.split())})x.dispatchEvent(new (k[0]==='p'?PointerEvent:MouseEvent)(k,{{bubbles:true,cancelable:true,button:k==='contextmenu'?2:0,clientX:r.x+20,clientY:r.y+8,pointerId:1}}));return true}})()"""), js)
        time.sleep(0.15)

    def key(self, pg, key, **more):
        pg.run(f"document.body.dispatchEvent(new KeyboardEvent('keydown',{{key:{json.dumps(key)},code:{json.dumps(more.pop('code', ''))},bubbles:true,cancelable:true,...{json.dumps(more)}}}))")
        time.sleep(0.2)

    def saved(self, pid, n):
        end = time.time() + 12
        while (c := len(self.api(f"/api/video/studio/projects/{pid}")["project"]["clips"])) != n and time.time() < end:
            time.sleep(0.2)
        self.assertEqual(c, n)

    def test_every_page_and_tab(self):
        pg = self.page(self.make(), HOOK)
        for n in ("Media", "Photo", "Cut", "Effects", "Color", "Audio", "Deliver", "Edit"):
            self.tab(pg, n)
            self.until(pg, f"document.querySelector('footer [role=tab][aria-selected=true]').textContent.trim()==={json.dumps(n)}")
            time.sleep(0.4)
        rail = pg.run("[...document.querySelectorAll('.nle-rail button')].map(x=>x.textContent.trim())")
        self.assertEqual(rail[:9], ["Media", "Audio", "Text", "Captions", "Effects", "Transitions", "Filters", "Stickers", "AI Tools"])
        for i in range(9):
            self.press(pg, f"document.querySelectorAll('.nle-rail button')[{i}]")
            self.assertGreater(pg.run("document.querySelector('[data-library]').innerText.length"), 60, rail[i])
        for it, want in (("c0", "Speed"), ("x0", "Animation"), ("m0", "Audio")):
            self.press(pg, f"document.querySelector('[data-id={it}]')")
            self.until(pg, f"[...document.querySelectorAll('aside')].some(x=>x.innerText.includes({json.dumps(want)}))")
        self.assertEqual(pg.run("window.bad"), [])

    def test_the_tools_of_the_timeline(self):
        pid = self.make()
        pg = self.page(pid, HOOK)
        self.tab(pg, "Edit")
        self.press(pg, "document.querySelector('[data-toolbox]')")
        self.until(pg, "document.body.innerText.includes('Ripple delete')")
        self.press(pg, "document.querySelector('[data-toolbox]')")
        self.press(pg, "document.querySelector('[data-marks-btn]')")
        self.until(pg, "[...document.querySelectorAll('input')].some(x=>x.value==='Here')")
        self.press(pg, "document.querySelector('[data-marks-btn]')")
        self.press(pg, "document.querySelector('[data-id=c0]')")
        self.press(pg, "document.querySelector('[data-id=c0]')", "contextmenu")
        self.until(pg, "!!document.querySelector('[role=menu],.nle-menu')")
        self.key(pg, "Escape")
        for _ in range(3):
            self.press(pg, "document.querySelector('[title^=\"Next frame\"]')")
        self.press(pg, "document.querySelector('.nle-split')")
        self.saved(pid, 3)
        self.press(pg, "document.querySelector('[title^=\"Undo (\"]')")
        self.saved(pid, 2)
        self.assertEqual(pg.run("window.bad"), [])

    def test_a_finished_export_shows_its_card(self):
        pid = self.make()
        pg = self.page(pid, HOOK)
        self.api(f"/api/video/studio/projects/{pid}/export", {"res": 480})
        self.until(pg, "document.body.innerText.includes('Your video is ready')", 90)
        self.assertEqual(pg.run("window.bad"), [])

    def test_on_a_phone(self):
        from fulato_studio.engine.browser import Page
        pg = Page(self.b, 390, 844, scripts=(HOOK,))
        self.addCleanup(pg.close)
        pg.open(f"http://127.0.0.1:{self.port}/?project={self.make()}")
        self.until(pg, "!!document.querySelector('[data-stage]')&&!!document.querySelector('.nle-mobbar')")
        for i in range(1, pg.run("document.querySelectorAll('.nle-mobbar button').length")):
            self.press(pg, f"document.querySelectorAll('.nle-mobbar button')[{i}]")
        self.assertEqual(pg.run("window.bad"), [])


if __name__ == "__main__":
    unittest.main()
