"""The About window, opened from the end of the menu bar: the studio, and the person who makes it."""
import json
import os
import re
import time
import unittest
from pathlib import Path

try:
    from .page import ROOT, PageTest
except ImportError:
    from page import ROOT, PageTest

NAME = re.search(r"name: '(\w+)'", (ROOT / "app/src/studio/maker.ts").read_text(encoding="utf-8"))[1]
SEE = os.environ.get("ABOUT_PICTURES")  # a folder: the windows are kept there as pictures
STATE = """(()=>{const w=document.querySelector('.fm-win');if(!w)return null;const i=[...w.querySelectorAll('img')],r=w.getBoundingClientRect(),b=w.querySelector('.fm-win-b');
return {title:w.querySelector('header b').textContent,loaded:i.every(x=>x.complete&&x.naturalWidth>0),pictures:i.length,does:w.querySelectorAll('.ab-does li').length,name:w.querySelector('h3').textContent,
links:[...w.querySelectorAll('a')].map(a=>[a.href,a.target,a.rel]),inside:r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight,wide:b.scrollWidth>b.clientWidth+1,
cut:[...w.querySelectorAll('h2,h3,b,p,span,a,small')].filter(e=>e.scrollWidth>e.clientWidth+1&&getComputedStyle(e).display!=='inline').map(e=>e.textContent),
seen:(()=>{const p=w.querySelector('.ab-pic').getBoundingClientRect(),q=b.getBoundingClientRect();return p.top<q.bottom-60&&p.bottom>q.top+60})()}})()"""


class AboutWindow(PageTest):
    def look(self, pg, name):
        time.sleep(0.5)
        if SEE:
            (Path(SEE) / f"{name}.png").write_bytes(pg.shot())

    def right(self, s):
        self.assertEqual((s["title"], s["name"], s["does"], s["pictures"]), ("About Fulato Studio", NAME, 6, 2))
        self.assertTrue(s["loaded"] and s["inside"], s)
        self.assertFalse(s["wide"] or s["cut"], s)
        self.assertEqual([x[0].split("?")[0] for x in s["links"]], ["https://fulato.com/", "https://github.com/mahbub9179/fulato-studio", "https://wa.me/8801791791236"])
        self.assertTrue(all(t == "_blank" and "noopener" in r for _, t, r in s["links"]))

    def test_from_the_menu_bar(self):
        pg = self.page(self.film([]))
        names = pg.run("[...document.querySelectorAll('.fm-bar [role=menuitem]')].map(x=>x.textContent)")
        self.assertEqual(names[-2:], ["Help", "About"])
        for line in ("About Fulato Studio", f"About {NAME}"):
            pg.run("[...document.querySelectorAll('.fm-bar [role=menuitem]')].pop().dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0}))")
            self.until(pg, "!!document.querySelector('.fm-list')")
            if line == f"About {NAME}":
                self.look(pg, "menu")
            pg.run(f"[...document.querySelectorAll('.fm-list [role=menuitem]')].find(x=>x.textContent.trim()==={json.dumps(line)}).click()")
            self.until(pg, f"({STATE})?.loaded")
            self.look(pg, "computer" if line == "About Fulato Studio" else "computer-maker")
            s = pg.run(STATE)
            self.right(s)
            self.assertTrue(s["seen"])
            pg.run("document.querySelector('.fm-win').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))")
            self.until(pg, "!document.querySelector('.fm-win')")
        for w in (1366, 1180, 1024):  # the last menu can be reached in a small window too
            pg.call("Emulation.setDeviceMetricsOverride", {"width": w, "height": 768, "deviceScaleFactor": 1, "mobile": False})
            time.sleep(0.3)
            self.assertTrue(pg.run("(()=>{const a=[...document.querySelectorAll('.fm-bar [role=menuitem]')].pop().getBoundingClientRect(),e=document.elementFromPoint(a.x+a.width/2,a.y+a.height/2);return a.right<=innerWidth&&e?.textContent==='About'})()"), w)

    def test_on_a_phone(self):
        from fulato_studio.engine.browser import Page
        pid = self.film([])
        pg = Page(self.b, 390, 844)
        self.addCleanup(pg.close)
        pg.open(f"http://127.0.0.1:{self.port}/?project={pid}")
        self.until(pg, "!!document.querySelector('[data-stage]')")
        self.assertTrue(pg.run("(()=>{const b=[...document.querySelectorAll('button')].find(x=>/^menu$/i.test(x.getAttribute('aria-label')||x.title||''));b&&b.click();return !!b})()"))
        for line in ("About", f"About {NAME}"):
            self.until(pg, f"(()=>{{const b=[...document.querySelectorAll('.fm-sheet-b button')].find(x=>x.textContent.replace('✓','').trim()==={json.dumps(line)});b&&b.click();return !!b}})()")
        self.until(pg, f"({STATE})?.loaded")
        self.look(pg, "phone-maker")
        s = pg.run(STATE)
        self.right(s)
        self.assertTrue(s["seen"])
        for n, y in (("phone-top", 0), ("phone-end", 9999)):
            pg.run(f"document.querySelector('.fm-win-b').scrollTop={y}")
            self.look(pg, n)


if __name__ == "__main__":
    unittest.main()
