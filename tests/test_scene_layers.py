"""What lies inside a scene: its layers, hiding them, and a scene that is on the timeline before its film is made."""
import json
import os
import subprocess
import threading
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path
from unittest import mock

from fulato_studio import scene_layers, scene_link, scenes, studio
from fulato_studio.accounts import Problem
from tests.page import QUIET, Folder, PageTest

PAGE = """<!doctype html>
<html><head><script src="assets/lib/motion.js"></script><style>
  html, body { margin: 0; overflow: hidden }
  h1 { position: absolute; left: 40px; top: 40px; margin: 0; font: 900 60px Inter; color: #ffffff }
  #card { position: absolute; left: 40px; top: 160px; width: 300px; height: 120px; background: #ff0000 }
</style></head>
<body><div id="r" data-composition-id="main" data-start="0" data-width="640" data-height="360" data-duration="2" data-fps="30">
  <h1 id="title">Big title</h1>
  <div id="card"><p id="note">Inside the card</p></div>
</div>
<script>
  window.__timelines = window.__timelines || {}
  const tl = motion.timeline({ paused: true })
  tl.fromTo('#title', { opacity: 0 }, { opacity: 1, duration: 0.3 }, 0.2)
  tl.to('#card', { x: 60, duration: 1.8, ease: 'none' }, 0)
  window.__timelines['main'] = tl
</script></body></html>
"""


def flat(l):
    for x in l:
        yield x
        yield from flat(x.get("layers") or [])


class Files(unittest.TestCase):
    def setUp(self):
        self.tmp = Folder()
        self.addCleanup(self.tmp.cleanup)
        for name in ("SCENES", "SHOTS"):
            p = mock.patch.object(scenes, name, Path(self.tmp.name) / name.lower())
            p.start()
            self.addCleanup(p.stop)

    def make(self, files):
        return scenes.write({"name": "T", "files": files}, "T", look=False)["scene"]

    def test_layers_and_hiding_one(self):
        sid = self.make({"index.html": PAGE})
        l = {x["name"]: x for x in flat(scene_layers.layers(sid)["layers"])}
        self.assertIn("Big title", l)
        self.assertEqual((l["Big title"]["kind"], l["Big title"]["file"]), ("text", "index.html"))
        self.assertEqual(PAGE.splitlines()[l["Big title"]["line"] - 1].strip(), '<h1 id="title">Big title</h1>')
        inner = next(x for x in flat(scene_layers.layers(sid)["layers"]) if x["name"] == "Inside the card")
        self.assertGreater(inner["box"][1], l["Big title"]["box"][1])
        was = (scenes.SCENES / sid / "index.html").read_text(encoding="utf-8")
        scene_layers.switch(sid, l["Big title"]["id"], True)
        again = {x["name"]: x for x in flat(scene_layers.layers(sid)["layers"])}
        self.assertTrue(again["Big title"]["off"])
        self.assertFalse(again["Inside the card"]["off"])
        scene_layers.switch(sid, l["Big title"]["id"], False)
        self.assertEqual((scenes.SCENES / sid / "index.html").read_text(encoding="utf-8"), was)

    def test_moving_one(self):
        sid = self.make({"index.html": PAGE})
        f = scenes.SCENES / sid / "index.html"
        find = lambda: next(x for x in flat(scene_layers.layers(sid)["layers"]) if x["name"] == "Big title")  # noqa: E731
        was, x = f.read_text(encoding="utf-8"), find()
        scene_layers.switch(sid, x["id"], True)
        scene_layers.move(sid, x["id"], {"x": 64, "y": 36})
        scene_layers.switch(sid, x["id"], False)
        scene_layers.move(sid, x["id"], {"rotate": 90, "scale": 0.5})  # what is not named stays
        y = find()
        self.assertEqual(y["moved"], {"x": 64, "y": 36, "rotate": 90, "scale": 0.5})
        self.assertAlmostEqual(y["box"][0] + y["box"][2] / 2, x["box"][0] + x["box"][2] / 2 + 0.1, delta=0.01)
        self.assertAlmostEqual(y["box"][1] + y["box"][3] / 2, x["box"][1] + x["box"][3] / 2 + 0.1, delta=0.01)
        self.assertAlmostEqual(y["box"][3] * 360, x["box"][2] * 640 / 2, delta=3)
        for bad in ({"x": "a"}, {"x": float("nan")}, {"scale": 0}):
            with self.assertRaises(Problem):
                scene_layers.move(sid, x["id"], bad)
        with self.assertRaises(Problem):
            scene_layers.move(sid, "h1{}</style>", {"x": 1})
        scene_layers.move(sid, x["id"], None)
        self.assertEqual(f.read_text(encoding="utf-8"), was)

    def test_a_file_is_taken_out_but_never_the_scene_itself(self):
        sid = self.make({"index.html": PAGE, "extra.css": "p { color: red }"})
        scenes.write({"files": {"more.css": "p { color: blue }"}, "remove": ["extra.css"]}, "T", sid, look=False)
        there = scenes.SCENES / sid
        self.assertEqual([(there / f).exists() for f in ("extra.css", "more.css")], [False, True])
        with self.assertRaises(Problem):
            scenes.write({"remove": ["index.html"]}, "T", sid, look=False)
        self.assertTrue((there / "index.html").is_file())

    def test_a_react_scene_in_two_files(self):
        sid = scenes.write({"name": "T", "seconds": 1, "aspect": "16:9", "files": {
            "scene.tsx": 'import { AbsoluteFill } from "fulato"\nimport Card from "./parts/Card"\nexport default function Scene() { return <AbsoluteFill><Card words="From the other file" /></AbsoluteFill> }\n',
            "parts/Card.tsx": 'export default function Card({ words }: { words: string }) { return <h1 id="one" style={{ color: "#fff" }}>{words}</h1> }\n'}}, "T", look=False)["scene"]
        l = {x["name"]: x for x in flat(scene_layers.layers(sid)["layers"])}
        self.assertIn("From the other file", l)

    def test_who_reads_while_new_code_goes_in_never_finds_the_scene_gone(self):
        sid, on, wrong, seen = self.make({"index.html": PAGE}), [True], [], [0]

        def look():
            while on:
                try:
                    self.assertIn("data-composition-id", scenes.for_page(sid)["index.html"])
                    seen[0] += 1
                except Exception as e:
                    wrong.append(repr(e))
        l = [threading.Thread(target=look) for _ in range(3)]
        for t in l:
            t.start()
        try:
            for i in range(25):
                scenes.write({"files": {"index.html": PAGE.replace("Big title", f"Title {i}")}}, "T", sid, look=False)
        finally:
            on.clear()
            for t in l:
                t.join()
        self.assertEqual(wrong, [])
        self.assertGreater(seen[0], 5)
        with self.assertRaises(Problem):  # one that is really not there is said at once
            scenes.for_page("nothere1")

    def test_the_viewer_gets_every_file_while_new_code_goes_in(self):
        sid, on, wrong, seen = self.make({"index.html": PAGE}), [True], [], [0]
        x = {"job": None}
        at = scene_link._open(sid, x)["url"].rsplit("/", 1)[0]
        self.addCleanup(lambda: scene_link._shut(x["job"]))

        def look():
            while on:
                for name in ("assets/lib/motion.js", "index.html?live"):
                    try:
                        with urllib.request.urlopen(f"{at}/{name}", timeout=20) as r:
                            self.assertGreater(len(r.read()), 300)
                        seen[0] += 1
                    except Exception as e:
                        wrong.append(f"{name}: {e!r}")
        l = [threading.Thread(target=look) for _ in range(3)]
        for t in l:
            t.start()
        try:
            for i in range(25):
                scenes.write({"files": {"index.html": PAGE.replace("Big title", f"Title {i}")}}, "T", sid, look=False)
        finally:
            on.clear()
            for t in l:
                t.join()
        self.assertEqual(wrong, [])
        self.assertGreater(seen[0], 5)
        with self.assertRaises(urllib.error.HTTPError) as no:  # what is not there is said at once
            urllib.request.urlopen(f"{at}/assets/none.js", timeout=5)
        self.assertEqual(no.exception.code, 404)
        no.exception.close()

    def test_a_copy_that_is_being_drawn_is_no_second_scene(self):
        sid = self.make({"index.html": PAGE})
        copy = scenes.SCENES / f".{sid}-film-abc123"
        copy.mkdir()
        (copy / "scene.json").write_text(json.dumps(scenes.get(sid)), encoding="utf-8")
        self.assertEqual([m["id"] for m in scenes.every()], [sid])

    def test_nobody_waits_for_a_deleted_scene_or_with_the_projects_held(self):
        sid = self.make({"index.html": PAGE})
        pr = {"overlays": [{"id": "a", "media": "m1", "in": 0, "dur": 2}, {"id": "b", "media": "m2", "in": 0, "dur": 2}]}
        files = {"m1": {"blank": sid, "duration": 2}, "m2": {"blank": "gone1234", "duration": 2}}
        with mock.patch.object(studio, "media", lambda: files), mock.patch.object(scenes, "render") as made:
            self.assertEqual(scenes.empty(pr), [sid])
            with studio._lock, self.assertRaises(studio.Problem):
                scenes.whole(pr)
            made.assert_not_called()


class Places(PageTest):
    """On the timeline at once, in the viewer at once, and never empty in the finished film."""

    def scene(self):
        return self.api("/api/scenes", {"name": "Card", "files": {"index.html": PAGE}, "see_through": True})["scene"]

    def test_panels(self):
        sid, pid = self.scene(), self.film([{"media": self.clip()}])
        r = self.api(f"/api/scenes/{sid}/place", {"project": pid, "start": 0})
        self.assertEqual(len(r["ids"]), 1)
        pg = self.page(pid)
        press = lambda name: self.until(pg, f"(()=>{{const b=[...document.querySelectorAll('.nle-rail button')].find(b=>b.textContent.trim()==={json.dumps(name)});b&&b.click();return !!b}})()")
        press("Layers")
        self.until(pg, "(()=>{const b=document.querySelector('button.ly-x');b&&b.click();return !!b})()")
        self.until(pg, "document.querySelector('.ly-in')?.textContent.includes('Big title')")
        self.assertIn("Video 1", pg.run("document.querySelector('.ly').textContent"))
        self.assertTrue(pg.run("(()=>{const b=[...document.querySelectorAll('.ly-in .ly-n')].find(b=>b.textContent.includes('Big title'));b.click();return !!b})()"))
        # its code, at its line
        pg.run("[...document.querySelectorAll('.ly-in .ly-r')].find(b=>b.textContent.includes('Big title')).querySelector('.ly-c').click()")
        self.until(pg, "document.querySelector('.cd-pad textarea')?.value.includes('Big title')")
        self.until(pg, "!!document.querySelector('.cd-hot')")
        self.assertEqual(pg.run("getComputedStyle(document.querySelector('.cd-pad textarea')).webkitTextFillColor"), "rgba(0, 0, 0, 0)")  # the colors behind it show
        self.assertGreater(pg.run("document.querySelectorAll('.cd-pad .k-text').length"), 3)
        # typed here, saved there
        pg.run("(()=>{const t=document.querySelector('.cd-pad textarea'),i=t.value.indexOf('Big title');t.focus();t.setSelectionRange(i,i+9);document.execCommand('insertText',false,'New words')})()")
        end = time.time() + 8
        while not (done := "New words" in self.api(f"/api/scenes/{sid}")["index.html"]) and time.time() < end:
            time.sleep(0.1)
        self.assertTrue(done)
        self.assertEqual(pg.errors, [])

    def test_a_layer_is_held_and_moved_in_the_viewer(self):
        sid, pid = self.scene(), self.film([{"media": self.clip()}])
        self.api(f"/api/scenes/{sid}/place", {"project": pid, "start": 0})
        pg = self.page(pid)
        self.until(pg, "document.querySelector('svg[data-spot]')?.getBoundingClientRect().width > 300 && !!document.querySelector('[data-stage] iframe')")
        # on the red card; the place is asked for in the same breath, as the page may still be finding its size
        pg.run("(()=>{const m=document.querySelector('svg[data-spot]').getScreenCTM(),x=m.a*300+m.e,y=m.d*260+m.f;document.elementFromPoint(x,y).dispatchEvent(new MouseEvent('dblclick',{bubbles:true,clientX:x,clientY:y}))})()")
        self.until(pg, "!!document.querySelector('.gr[data-grip]')", 25)
        # where the frame is in the picture: the page around it may still be finding its size
        box = lambda: pg.run("""(async()=>{for(let i=0;i<3;i++)await new Promise(requestAnimationFrame);const r=document.querySelector('.gr-b').getBBox(),m=document.querySelector('svg[data-spot]').getScreenCTM(),
          o=document.querySelector('.gr').getBoundingClientRect();return [r.x-(m.e-o.left),r.y-(m.f-o.top),r.width,r.height,m.a]})()""")  # noqa: E731
        pg.run("document.querySelector('[data-stage]').parentElement.style.paddingLeft='40px'")  # the picture moves and keeps its size
        end = time.time() + 5
        while abs((r := box())[0] - 40 * r[4]) > 1.5 and time.time() < end:
            time.sleep(0.05)
        self.assertAlmostEqual(r[0], 40 * r[4], delta=1.5, msg="the frame stays on the layer")
        pg.run("document.querySelector('[data-stage]').parentElement.style.paddingLeft=''")
        drag = """(async(sel,dx,dy)=>{const e=document.querySelector(sel),r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,o=(t,x,y)=>new PointerEvent(t,{bubbles:true,cancelable:true,clientX:x,clientY:y,button:0,pointerId:1,ctrlKey:true});
          e.dispatchEvent(o('pointerdown',x,y));for(let i=1;i<=5;i++){window.dispatchEvent(o('pointermove',x+dx*i/5,y+dy*i/5));await new Promise(r=>setTimeout(r,30))}window.dispatchEvent(o('pointerup',x+dx,y+dy))})"""
        code = lambda: self.api(f"/api/scenes/{sid}")["index.html"]  # noqa: E731

        def put(want, seconds=10):
            end = time.time() + seconds
            while time.time() < end:
                m = scene_layers.moved_of(code())
                if want(m):
                    return m
                time.sleep(0.1)
            self.fail(f"Not written: {m}")
        a = box()
        pg.run(drag + "('.gr-b',60,-30)")
        m = put(lambda m: len(m) == 1)
        b, k = box(), pg.run("document.querySelector('svg[data-spot]').getScreenCTM().a")
        self.assertAlmostEqual(b[0] - a[0], 60, delta=2)
        self.assertAlmostEqual(b[1] - a[1], -30, delta=2)
        name, v = next(iter(m.items()))
        self.assertAlmostEqual(v["x"], 60 / k, delta=1)
        self.until(pg, "!!document.querySelector('.gr[data-grip]')")
        time.sleep(1)  # the page with the new code takes over
        self.assertAlmostEqual(box()[0], b[0], delta=2)
        pg.run(drag + f"('.gr-c:last-of-type',{-b[2] / 4},{b[3] / 4})")  # the lower left corner, half as much again
        m = put(lambda m: m[name]["scale"] > 1.2)
        self.assertAlmostEqual(m[name]["scale"], 1.5, delta=0.05)
        self.until(pg, "!document.querySelector('[aria-label=\"Take the last move back\"]').disabled")
        pg.run("document.querySelector('.gr-b').dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true,bubbles:true,cancelable:true}))")
        put(lambda m: m[name]["scale"] == 1)
        self.until(pg, "!!document.querySelector('.gr[data-grip]') && !document.querySelector('[aria-label=\"Back to its own place\"]').disabled")
        time.sleep(1)
        pg.run("document.querySelector('[aria-label=\"Back to its own place\"]').click()")
        put(lambda m: not m)
        self.assertEqual(code(), PAGE)
        pg.run("window.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))")
        self.until(pg, "!document.querySelector('.gr')")
        self.assertEqual(pg.errors, [])

    def test_its_film_takes_the_place_of_the_empty_one(self):
        sid, pid = self.scene(), self.film([], w=640, h=360)
        at = time.time()
        self.api(f"/api/scenes/{sid}/place", {"project": pid, "start": 0})
        self.assertLess(time.time() - at, 5)
        end = time.time() + 50
        while time.time() < end:
            p, m = self.api(f"/api/video/studio/projects/{pid}")["project"], self.api("/api/video/studio/media")["media"]
            if not m[p["overlays"][0]["media"]].get("blank"):
                break
            time.sleep(0.2)
        self.assertFalse(m[p["overlays"][0]["media"]].get("blank"))
        self.assertAlmostEqual(p["overlays"][0]["dur"], 2, delta=0.1)

    def test_an_export_right_away_shows_the_scene(self):
        from PIL import Image
        sid, pid = self.scene(), self.film([], w=640, h=360)
        self.api(f"/api/scenes/{sid}/place", {"project": pid, "start": 0})
        self.api(f"/api/video/studio/projects/{pid}/export", {"res": 480})
        end = time.time() + 60
        while (e := self.api(f"/api/video/studio/projects/{pid}")["project"]["export"]).get("status") not in ("done", "error") and time.time() < end:
            time.sleep(0.3)
        self.assertEqual(e.get("status"), "done", e)
        shot = self.dir / "shot.png"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", "1", "-i", e["output"], "-frames:v", "1", str(shot)], check=True, **QUIET)
        with Image.open(shot) as im:
            r, g, b = im.convert("RGB").getpixel((im.width * 200 // 640, im.height * 260 // 360))
        self.assertTrue(r > 180 and g < 70 and b < 70, (r, g, b))


class Reel(PageTest):
    """A minute, upright, in many layers and with letters of another script: it opens at once and its pictures are right."""

    def ai(self, tool, **a):
        key = (self.dir / "data" / "ai" / "local.key").read_text(encoding="utf-8")
        r = urllib.request.Request(f"http://127.0.0.1:{self.port}/mcp", json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": tool, "arguments": a}}).encode(),
                                   {"Content-Type": "application/json", "Authorization": f"Bearer {key}", "X-AI-App": "claude-code"})
        with urllib.request.urlopen(r, timeout=60) as x:
            r = json.loads(x.read())["result"]
        self.assertFalse(r.get("isError"), r)
        return json.loads(r["content"][0]["text"])

    def test_a_minute_in_twelve_tracks(self):
        said = "\u0986\u09ae\u09be\u09b0 \u09b8\u09cb\u09a8\u09be\u09b0"
        card = PAGE.replace("Big title", said).replace("font: 900 60px Inter", "font: 700 60px 'Noto Serif Bengali'").replace('data-duration="2"', 'data-duration="60"').replace('data-width="640" data-height="360"', 'data-width="1080" data-height="1920"')
        sid = self.ai("make_scene", name="Card", files={"index.html": card}, see_through=True)["scene"]
        pid = self.api("/api/video/studio/projects", {"name": "Reel", "w": 1080, "h": 1920})["project"]["id"]
        at = time.time()
        r = self.ai("place_scene", scene=sid, project=pid, start=0, track="Cards")
        self.assertLess(time.time() - at, 8)
        self.assertNotIn("tip", r)
        steps = [{"op": "add_text", "text": f"{said} {i}", "start": i, "duration": 58, "x": 0.5, "y": 0.3 + i * 0.05, "size": 60, "font": ("Baloo Da 2", "Noto Serif Bengali")[i % 2], "track": f"Line {i + 1}"} for i in range(11)]
        self.ai("edit_project", project=pid, summary="Eleven lines", steps=steps)
        p = self.api(f"/api/video/studio/projects/{pid}")["project"]
        self.assertEqual(len({x.get("row", 0) for x in p["texts"]}), 11)
        self.assertIn("Cards", [v.get("name") for v in p["tracks"]["rows"].values()])
        from fulato_studio.engine.browser import Page
        pg = Page(self.b, 1500, 860, scripts=("localStorage.setItem('fulato.pro','1')",))
        self.addCleanup(pg.close)
        at = time.time()
        pg.open(f"http://127.0.0.1:{self.port}/?project={pid}")
        self.until(pg, "(()=>{const s=document.querySelector('[data-stage]');return !!s&&[...s.querySelectorAll('*')].some(e=>e.children.length===0&&e.textContent.includes(' 0'))})()")
        opened = time.time() - at
        self.until(pg, "!!document.querySelector('[data-stage] iframe[title=Scene]')")  # the scene has no film yet and shows all the same
        print(f"\nopened in {opened:.2f} s")
        self.assertLess(opened, 2 if os.environ.get("CI") is None else 10)
        l = self.ai("scene_layers", scene=sid)["layers"]
        mine = next(x for x in flat(l) if x["name"] == said)
        self.assertTrue(next(x for x in flat(self.ai("scene_layers", scene=sid, hide=[mine["id"]])["layers"]) if x["id"] == mine["id"])["off"])
        self.assertFalse(next(x for x in flat(self.ai("scene_layers", scene=sid, show=[mine["id"]])["layers"]) if x["id"] == mine["id"])["off"])
        self.assertEqual(pg.errors, [])


if __name__ == "__main__":
    unittest.main()
