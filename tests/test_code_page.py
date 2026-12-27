"""The code of scenes and films: through the tools of AI apps, over the routes of the page, and typed by hand in the editor."""
import json
import unittest
import urllib.error
import urllib.request

from tests.page import PageTest

TSX = """import { AbsoluteFill, useCurrentFrame } from "fulato"

export default function Scene() {
  const frame = useCurrentFrame()
  return (
    <AbsoluteFill style={{ background: "#204060" }}>
      <h1 style={{ color: "#ffffff", fontSize: 80 }}>Hello</h1>
    </AbsoluteFill>
  )
}
"""


class Asks(PageTest):
    def tool(self, tool, **a):
        key = (self.dir / "data" / "ai" / "local.key").read_text(encoding="utf-8")
        r = urllib.request.Request(f"http://127.0.0.1:{self.port}/mcp", json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": tool, "arguments": a}}).encode(),
                                   {"Content-Type": "application/json", "Authorization": f"Bearer {key}", "X-AI-App": "claude-code"})
        with urllib.request.urlopen(r, timeout=60) as x:
            r = json.loads(x.read())["result"]
        s = r["content"][0]["text"]
        return (s if r.get("isError") else json.loads(s) if s[:1] in "{[" else s), bool(r.get("isError"))


class Tools(Asks):
    """In a studio of its own: the page is locked while an AI app works."""

    def test_a_scene_and_a_film_are_changed_through_their_code(self):
        page = '<!doctype html><html><head><style>h1{color:#ff0000}</style></head>\n<body><div id="r" data-composition-id="main" data-width="640" data-height="360" data-duration="2" data-fps="30">\n<h1 id="big">Hello</h1>\n</div></body></html>\n'
        made, bad = self.tool("make_scene", name="Code", files={"index.html": page, "style.css": "h2 { color: red }\n"})
        self.assertFalse(bad, made)
        sid = made["scene"]
        r, bad = self.tool("edit_scene", scene=sid, edits=[{"path": "index.html", "old": ">Hello<", "new": ">Hi there<"}])
        self.assertIn('+<h1 id="big">Hi there</h1>', r["changed"])
        r, bad = self.tool("edit_scene", scene=sid, edits=[{"path": "index.html", "old": '<h1 id="bgi">Hi there</h1>', "new": "x"}])
        self.assertTrue(bad)
        self.assertIn('<h1 id="big">Hi there</h1>', r)  # the most similar line, to try again
        r, bad = self.tool("edit_scene", scene=sid, edits=[{"path": "index.html", "lines": [3, 3], "new": '<h1 id="big">Line three</h1>'}])
        self.assertFalse(bad, r)
        r, bad = self.tool("edit_scene", scene=sid, patch="--- a/style.css\n+++ b/style.css\n@@ -1 +1 @@\n-h2 { color: red }\n+h2 { color: blue }\n")
        self.assertFalse(bad, r)
        r, _ = self.tool("read_scene", scene=sid, search="color")
        self.assertEqual({x.split(":")[0] for x in r["found"]}, {"index.html", "style.css"})
        r, _ = self.tool("read_scene", scene=sid, path="index.html", lines=[3, 3])
        self.assertIn("Line three", json.dumps(r))
        l = self.tool("read_scene", scene=sid, versions=True)[0]["versions"]
        self.assertTrue(l)
        self.assertIn("-<h1", self.tool("read_scene", scene=sid, compare=l[-1]["id"])[0]["diff"])
        r, bad = self.tool("edit_scene", scene=sid, restore=l[-1]["id"])
        self.assertFalse(bad, r)
        self.assertIn(">Hello<", self.api(f"/api/scenes/{sid}?path=index.html")["text"])
        # the same by hand
        self.assertEqual(self.api(f"/api/scenes/{sid}/code?search=h2")["found"][0]["file"], "style.css")
        self.assertEqual(self.api(f"/api/scenes/{sid}/code", {"search": "h2", "new": "h3"})["count"], 1)
        self.assertTrue(self.api(f"/api/scenes/{sid}/versions")["versions"])
        # the film
        pid = self.api("/api/video/studio/projects", {"name": "Film", "w": 640, "h": 360})["project"]["id"]
        r, bad = self.tool("edit_project", project=pid, summary="Text", steps=[{"op": "code", "edits": [{"old": '"texts": []', "new": '"texts": [{"text": "By code", "start": 1, "dur": 2}]'}]}])
        self.assertFalse(bad, r)
        t = self.tool("get_project", project=pid, detail="code")[0]
        self.assertIn("By code", t if isinstance(t, str) else json.dumps(t))
        cut = self.api(f"/api/video/studio/projects/{pid}")["project"]
        t = self.api(f"/api/video/studio/projects/{pid}/code", {"cut": cut})["text"]
        r = self.api(f"/api/video/studio/projects/{pid}/code", {"cut": cut, "text": t.replace("By code", "By hand")})
        self.assertEqual((r["cut"]["texts"][0]["text"], len(r["ids"]), r["said"]), ("By hand", 1, []))
        self.assertEqual(self.api(f"/api/video/studio/projects/{pid}")["project"]["texts"][0]["text"], "By code")  # only the editor saves
        with self.assertRaises(urllib.error.HTTPError) as e:
            self.api(f"/api/video/studio/projects/{pid}/code", {"cut": cut, "text": "{"})
        self.assertEqual(e.exception.code, 400)
        self.assertIn("Line ", e.exception.read().decode())

    def test_only_the_film_of_the_ai_is_locked(self):
        mine, its = self.film([{"media": self.clip()}]), self.film([{"media": self.clip()}])
        locked = "!!document.querySelector('.ai-lock')"
        r, bad = self.tool("create_project", name="Its first", aspect="16:9")  # from here on it is known which film it works on
        self.assertFalse(bad, r)
        pg = self.page(mine)
        self.until(pg, "!document.querySelector('.ai-lock')&&!document.querySelector('[inert]')")
        r, bad = self.tool("edit_project", project=its, summary="Louder", steps=[{"op": "set", "ids": ["c0"], "volume": 0.5}])
        self.assertFalse(bad, r)
        self.assertEqual(self.api("/api/status")["work"]["films"], [its])
        pg.run("new Promise(r=>setTimeout(r,1200))")
        self.assertFalse(pg.run(locked), "another film stays free")
        r, bad = self.tool("edit_project", project=mine, summary="Louder", steps=[{"op": "set", "ids": ["c0"], "volume": 0.5}])
        self.assertFalse(bad, r)
        self.until(pg, locked)
        self.tool("read_notes", project=mine)  # it waits for the person
        self.until(pg, "!document.querySelector('.ai-lock')&&!document.querySelector('[inert]')")
        self.assertEqual(pg.errors, [])


class Hand(Asks):
    def test_typed_by_hand(self):
        sid, pid = self.api("/api/scenes", {"name": "Card", "files": {"scene.tsx": TSX}, "aspect": "16:9"})["scene"], self.film([], w=640, h=360)
        self.api(f"/api/scenes/{sid}/place", {"project": pid, "start": 0})
        pg = self.page(pid)
        self.until(pg, "(()=>{const b=[...document.querySelectorAll('.nle-rail button')].find(b=>b.textContent.trim()==='Code');b&&b.click();return !!b})()")
        self.until(pg, "document.querySelector('.cd textarea')?.value.includes('useCurrentFrame')")
        pg.run("""window.T=()=>document.querySelector('.cd textarea');window.K=(key,o={})=>T().dispatchEvent(new KeyboardEvent('keydown',{key,code:o.code||'',bubbles:true,cancelable:true,...o}));
          window.at=(s,n=s.length)=>{const i=T().value.indexOf(s)+n;T().focus();T().setSelectionRange(i,i);document.dispatchEvent(new Event('selectionchange',{bubbles:true}))};window.type=(s)=>{for(const c of s)document.execCommand('insertText',false,c)};1""")
        # a suggestion brings its import with it, and Tab goes through its places
        pg.run("at('useCurrentFrame()\\n',17);K('Enter');1")
        self.until(pg, "T().value.includes('useCurrentFrame()\\n  \\n')")
        pg.run("type('const x = interpo');1")
        self.until(pg, "document.querySelector('.cd-tips [aria-selected=true]')?.textContent.includes('interpolate')")
        pg.run("new Promise(r=>setTimeout(r,1500))")  # a pause in the middle of the word
        pg.run("K('Enter');1")
        self.until(pg, "T().value.includes('const x = interpolate(frame, [0, 20], [0, 1]') && T().value.includes('useCurrentFrame, interpolate }')")
        self.assertEqual(pg.run("T().value.slice(T().selectionStart,T().selectionEnd)"), "frame")
        pg.run("K('Tab');1")
        self.until(pg, "T().value.slice(T().selectionStart,T().selectionEnd)==='0, 20'")
        # a line down and up again, a comment, undo
        before = pg.run("T().value")
        pg.run("K('ArrowDown',{altKey:true});1")
        self.until(pg, f"T().value!=={json.dumps(before)}")
        pg.run("K('ArrowUp',{altKey:true});1")
        self.until(pg, f"T().value==={json.dumps(before)}")
        pg.run("K('/',{ctrlKey:true,code:'Slash'});1")
        self.until(pg, "T().value.includes('\\n  // const x = interpolate')")
        pg.run("K('z',{ctrlKey:true});1")
        self.until(pg, f"T().value==={json.dumps(before)}")
        # find and replace
        pg.run("K('h',{ctrlKey:true});1")
        self.until(pg, "!!document.querySelector('.cd-find [aria-label=\"Replace with\"]')")
        fill = "(s,v)=>{const i=document.querySelector(s);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,v);i.dispatchEvent(new Event('input',{bubbles:true}))}"
        pg.run(f"({fill})('.cd-find [aria-label=\"Find in this file\"]','Hello');({fill})('.cd-find [aria-label=\"Replace with\"]','Goodbye');1")
        self.until(pg, "document.querySelector('.cd-find small').textContent.endsWith('of 1')")
        pg.run("[...document.querySelectorAll('.cd-find button')].find(b=>b.textContent==='All').click();1")
        self.until(pg, "T().value.includes('>Goodbye<')")
        # a color by hand, live in the viewer
        pg.run("K('Escape');at('#204060',3);T().dispatchEvent(new KeyboardEvent('keyup',{key:'ArrowLeft',bubbles:true}));1")
        self.until(pg, "!!document.querySelector('.cd-held input[type=color]')")
        pg.run(f"({fill})('.cd-held input[type=color]','#f0f0f0');1")
        self.until(pg, "T().value.includes('background: \"#f0f0f0\"')")
        self.assertGreater(self.light(pg, 200, 15), 150)
        self.assertIn("#f0f0f0", self.api(f"/api/scenes/{sid}?path=scene.tsx")["text"])
        # an AI app knows what is open there
        pg.run("(()=>{const i=T().value.indexOf('Goodbye');T().focus();T().setSelectionRange(i,i+7);T().dispatchEvent(new KeyboardEvent('keyup',{key:'ArrowLeft',bubbles:true}))})()")
        for _ in range(50):
            seen = json.dumps(self.tool("get_project", project=pid)[0])
            if "code_open" in seen and "Goodbye" in seen:
                break
            pg.run("new Promise(r=>setTimeout(r,100))")
        self.assertIn("scene.tsx", seen.split("code_open")[1][:300])
        self.assertIn("Goodbye", seen)
        # the version from before comes back
        pg.run("document.querySelector('.cd [aria-label=\"Earlier versions\"]').click();1")
        self.until(pg, "document.querySelector('.cd-diff')?.textContent.includes('+')")
        pg.run("[...document.querySelectorAll('.cd-vl button')].at(-1).click();1")
        self.until(pg, "document.querySelector('.cd-diff').textContent.includes('-      <h1') && !!document.querySelector('.cd-vl li:last-child button[aria-current]')")
        pg.run("[...document.querySelectorAll('.cd-vers button')].find(b=>b.textContent==='Bring this version back').click();1")
        self.until(pg, "document.querySelector('.cd textarea')?.value.includes('>Hello<')")
        self.assertEqual(self.api(f"/api/scenes/{sid}?path=scene.tsx")["text"], TSX)
        # the viewer follows the typing: a slow computer also shows the word that is only half there
        self.assertEqual([e for e in pg.errors if "interpo is not defined" not in e], [])

    def test_the_whole_film_by_hand(self):
        pid = self.film([{"media": self.clip()}], texts=[{"id": "t1", "text": "Before", "start": 0, "dur": 2}])
        pg = self.page(pid)
        self.until(pg, "(()=>{const b=[...document.querySelectorAll('.nle-rail button')].find(b=>b.textContent.trim()==='Code');b&&b.click();return !!b})()")
        self.until(pg, "document.querySelector('.cd textarea')?.value.includes('Before')")
        put = "(()=>{const t=document.querySelector('.cd textarea'),v=t.value.replace(%s,%s);Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(t,v);t.dispatchEvent(new Event('input',{bubbles:true}));return 1})()"
        press = "[...document.querySelectorAll('.cd-foot button')].find(b=>b.textContent==='Put into the film').click();1"
        pg.run(put % ("'\"Before\"'", "'\"After\" \"x\"'"))
        self.until(pg, "!document.querySelector('.cd-foot .btn-primary').disabled")
        pg.run(press)
        self.until(pg, "document.querySelector('.cd [role=alert]')?.textContent.startsWith('Line ')")
        pg.run(put % ("'\"After\" \"x\"'", "'\"After\"'"))
        pg.run(press)
        self.until(pg, "document.querySelector('.cd-foot .btn-primary').disabled && document.querySelector('.cd textarea').value.includes('After')")
        end = 80
        while end and self.api(f"/api/video/studio/projects/{pid}")["project"]["texts"][0]["text"] != "After":
            end -= 1
            pg.run("new Promise(r=>setTimeout(r,100))")
        self.assertTrue(end)
        pg.run("window.dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true,bubbles:true}));1")
        self.until(pg, "document.querySelector('.cd textarea').value.includes('\"Before\"')")
        self.assertEqual(pg.errors, [])


if __name__ == "__main__":
    unittest.main()
