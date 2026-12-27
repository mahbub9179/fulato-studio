"""Free media for AI apps, the lock of the page while they work, the library of moving graphics and the film recipes."""
import json
import shutil
import tempfile
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from socketserver import TCPServer
from pathlib import Path
from unittest import mock

from fulato_studio import ai_tools, blocks, free_media, recipes, safety, scenes, studio, studio_kit, work

HIT = {"thumb": "", "w": 0, "h": 0, "by": "Ana", "page": "https://example.org/x", "kind": "audio", "who": "openverse"}


class Free(unittest.TestCase):
    def test_only_what_every_film_may_use(self):
        l = [{**HIT, "id": "1", "name": "Named", "lic": "CC BY 4.0", "secs": 60}, {**HIT, "id": "2", "name": "Free", "lic": "CC0 1.0", "secs": 90},
             {**HIT, "id": "3", "name": "Not for business", "lic": "CC BY-NC 4.0", "secs": 60}, {**HIT, "id": "4", "name": "No changes", "lic": "CC BY-ND 4.0", "secs": 60}, {**HIT, "id": "5", "name": "Too short", "lic": "CC0", "secs": 3}]
        with mock.patch.object(studio_kit, "stock", return_value={"l": l}) as s:
            r = free_media.search("admin", {"kind": "music", "search": "funny", "library": "openverse"})["found"]
        self.assertEqual([x["id"] for x in r], ["2", "1"])
        self.assertEqual([x["name_the_maker"] for x in r], [False, True])
        self.assertIn("music", s.call_args[0][3])
        with self.assertRaises(studio.Problem):
            free_media.search("admin", {"kind": "film", "search": "x"})

    def test_a_busy_library_is_asked_again(self):
        good = {"query": {"pages": {"7": {"pageid": 7, "title": "File:Surf.webm", "index": 1, "imageinfo": [{"url": "https://example.org/s.webm", "width": 1920, "height": 1080, "duration": 9, "extmetadata": {"LicenseShortName": {"value": "CC0"}}}]}}}}
        with mock.patch.object(studio_kit, "_get", side_effect=[studio.Problem("no"), {"error": {"code": "cirrussearch-too-busy-error"}}, good]) as g, mock.patch.object(studio_kit, "_wait") as w:
            r = free_media.search("admin", {"kind": "video", "search": "surfing", "library": "commons"})["found"]
        self.assertEqual(([x["name"] for x in r], g.call_count, w.call_count), (["Surf"], 3, 1))
        good["query"]["pages"]["9"] = {**good["query"]["pages"]["7"], "pageid": 9, "title": "File:Reef.webm"}
        with mock.patch.object(studio_kit, "_get", side_effect=[{"pages": [{"id": 9, "key": "File:Reef.webm"}, {"id": 1, "key": "Surfing"}, {"id": 7, "key": "File:Surf.webm"}]}, good]) as g:
            r = free_media.search("admin", {"kind": "video", "search": "surfing", "library": "commons"})["found"]
        self.assertEqual(([x["name"] for x in r], g.call_args[0][1]["pageids"]), (["Reef", "Surf"], "9|7"))  # the newer search, in its own order

    def test_another_library_when_the_chosen_one_is_busy(self):
        def ask(uid, who, kind, q, page):
            if who == "commons":
                raise studio_kit.Busy("commons.wikimedia.org is busy and asks to wait about 10 minutes.")
            return {"l": [{**HIT, "id": "openverse-1", "name": "Rain", "lic": "CC0 1.0", "secs": 9}]}
        with mock.patch.object(studio_kit, "stock", side_effect=ask):
            r = free_media.search("admin", {"kind": "sound", "search": "rain", "library": "commons"})
            self.assertEqual([x["id"] for x in r["found"]], ["openverse-1"])
            self.assertIn("10 minutes", r["not_answered"][0])
            studio_kit._found["admin:commons-audio-7"] = {**HIT, "id": "commons-audio-7", "who": "commons", "name": "Heavy rain 02", "lic": "CC0", "secs": 9, "url": "https://example.org/r.ogg", "ext": ""}
            with mock.patch.object(studio_kit, "stock_add", side_effect=studio_kit.Busy("It is busy.")):
                bad = free_media.get("admin", ["commons-audio-7"])["bad"][0]
        self.assertEqual((bad["why"], [x["id"] for x in bad["similar_elsewhere"]]), ("It is busy.", ["openverse-1"]))

    def test_a_download_reaches_media_and_the_credits(self):
        d = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, d, True)
        studio_kit._found["admin:openverse-audio-9"] = {**HIT, "id": "openverse-audio-9", "name": "Laugh", "lic": "CC BY 4.0", "secs": 2, "url": "https://example.org/a.mp3", "ext": ".mp3"}

        def fetch(url, out, most, j=None):
            out.write_bytes(b"sound")
            return "audio/mpeg"
        with mock.patch.object(studio, "DERIVED", d), mock.patch.object(free_media, "CREDITS", d / "credits.json"), mock.patch.object(studio_kit, "_fetch", fetch), \
                mock.patch.object(studio_kit, "_add", lambda out, uid: {"id": "abc123", "name": out.name}):
            r = free_media.get("admin", ["openverse-audio-9", "never-searched"])
            self.assertEqual([x[0] for x in r["got"]], ["abc123"])
            self.assertEqual(len(r["bad"]), 1)
            self.assertEqual(free_media.credits_of({"audio": [{"media": "abc123"}]}), ["“Laugh” by Ana, CC BY 4.0, https://example.org/x"])
            self.assertEqual(free_media.credits_of({"audio": [{"media": "other"}]}), [])


class Wiki(BaseHTTPRequestHandler):
    """Answers like Wikimedia: 429 for a program without a name and an address, and now and then for others."""
    asked, busy, after = [], 0, "1"

    def do_GET(self):
        c = type(self)
        c.asked.append((time.time(), self.headers["User-Agent"]))
        ok = "+https://github.com/mahbub9179/fulato-studio)" in self.headers["User-Agent"] and c.busy <= 0
        c.busy -= 1
        self.send_response(200 if ok else 429)
        self.send_header("Content-Length", "11")
        if not ok and c.after:
            self.send_header("Retry-After", c.after)
        self.end_headers()
        self.wfile.write(b'{"ok":true}' if ok else b"please wait")

    def log_message(self, *a):
        pass


class Server(ThreadingHTTPServer):
    server_bind = TCPServer.server_bind  # without looking up a name, see engine/render.py


class Polite(unittest.TestCase):
    def setUp(self):
        s = Server(("127.0.0.1", 0), Wiki)
        threading.Thread(target=s.serve_forever, daemon=True).start()
        self.addCleanup(s.server_close)
        self.addCleanup(s.shutdown)
        self.url = f"http://127.0.0.1:{s.server_address[1]}/"
        Wiki.asked, Wiki.busy, Wiki.after = [], 0, "1"
        studio_kit._rest.clear()
        self.addCleanup(studio_kit._rest.clear)

    def test_the_studio_says_its_name(self):
        self.assertEqual(studio_kit._get(self.url), {"ok": True})
        self.assertRegex(Wiki.asked[0][1], r"^FulatoStudio/[\d.]+ \(\+https://github\.com/mahbub9179/fulato-studio\)$")
        self.assertNotIn("@", studio_kit.AGENT)  # the program and its public page, never a person

    def test_it_comes_back_after_the_pause(self):
        Wiki.busy = 2
        self.assertEqual(studio_kit._get(self.url), {"ok": True})
        t = [x[0] for x in Wiki.asked]
        self.assertEqual(len(t), 3)
        self.assertGreater(min(t[1] - t[0], t[2] - t[1]), 0.95)

    def test_a_long_pause_is_told_and_kept(self):
        Wiki.busy, Wiki.after = 99, "600"
        for _ in range(2):
            with self.assertRaisesRegex(studio_kit.Busy, "about 10 minutes"):
                studio_kit._get(self.url)
        self.assertEqual(len(Wiki.asked), 1)  # it is not asked again meanwhile

    def test_pauses_grow(self):
        for n, least in enumerate((1.5, 3, 6, 12)):
            self.assertTrue(least <= studio_kit._pause(n) <= least * 1.25)


class Hub:
    def __init__(self):
        self.said = []

    def emit(self, kind, **kw):
        self.said.append((kind, kw))


class Lock(unittest.TestCase):
    def setUp(self):
        work.free()
        self.hub = Hub()
        p = mock.patch.object(safety, "halted", return_value=False)
        p.start()
        self.addCleanup(p.stop)
        self.addCleanup(work.free)

    def test_locks_from_the_first_change_to_the_end(self):
        self.assertFalse(work.begin(self.hub, "Codex", "looks", starts=False))
        self.assertFalse(work.state()["on"])
        work.begin(self.hub, "Codex", "Adds a title", "abc123")
        self.assertEqual((work.state()["by"], work.state()["text"], work.state()["active"]), ("Codex", "Adds a title", True))
        work.end("Codex")
        self.assertTrue(work.state()["on"])  # it thinks: the page stays locked
        work.free("Codex")
        self.assertFalse(work.state()["on"])
        self.assertEqual((self.hub.said[0][0], self.hub.said[0][1]["on"], self.hub.said[-1][1]["on"]), ("studio_work", True, False))

    def test_opens_by_itself_when_the_app_is_silent_or_stopped(self):
        work.begin(self.hub, "Codex", "x")
        with mock.patch.object(work, "QUIET", -1):
            self.assertTrue(work.state()["on"])  # one step may take long
            work.end("Codex")
            self.assertFalse(work.state()["on"])
        work.begin(self.hub, "Codex", "x")
        with mock.patch.object(safety, "halted", return_value=True):
            self.assertFalse(work.state()["on"])

    def test_only_the_film_it_works_on(self):
        work.begin(self.hub, "Codex", "x")
        self.assertEqual(work.state()["films"], [""])  # not known yet: every page is locked
        work.begin(self.hub, "Codex", "x", "one")
        work.begin(self.hub, "Codex", "looks", "two", starts=False)
        self.assertEqual(work.state()["films"], ["one"])
        work.begin(self.hub, "Cursor", "x", "new")
        work.on_film("Cursor", "three")
        self.assertEqual(work.state()["films"], ["one", "three"])

    def test_two_apps(self):
        for n in ("Codex", "Cursor"):
            work.begin(self.hub, n, "x")
        work.free("Codex")
        self.assertEqual(work.state()["by"], "Cursor")


class Library(unittest.TestCase):
    def test_words_of_a_block(self):
        d = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, d, True)
        f = d / "b.html"
        f.write_text("<html><head><title>No</title><style>a{b:c}</style></head><body><h1>Maya Chen</h1><p>Host &amp; friend</p><i>·</i><script>const x='<b>no</b>'</script></body></html>", encoding="utf-8")
        self.assertEqual([w[2] for w in scenes._words(f.read_text(encoding="utf-8"))], ["Maya Chen", "Host & friend"])
        scenes._set_words(f, {"text:0": "\u09ae\u09be\u09b9\u09bf <script>", "text:9": "x"})
        t = f.read_text(encoding="utf-8")
        self.assertIn("<h1>\u09ae\u09be\u09b9\u09bf &lt;script&gt;</h1>", t)
        self.assertIn("Host &amp; friend", t)

    def test_groups(self):
        r = scenes.library()
        self.assertGreaterEqual(len(r["blocks"]), 80)
        for b in r["blocks"]:
            self.assertTrue(b["groups"] and set(b["groups"]) <= set(r["groups"]), b["name"])
            self.assertTrue((blocks.HERE / "see" / f"{b['name']}.webm").is_file(), b["name"])


class Recipes(unittest.TestCase):
    def test_every_name_in_a_recipe_exists(self):
        import re
        for film, (_, steps) in recipes.FILMS.items():
            for cap in re.findall(r"cap-[a-z-]+", steps):
                self.assertIn(cap, studio.DESIGNS, film)
        said = json.dumps(recipes.FILMS) + recipes.RULES
        for tool in ("find_free_media", "cut_cameras", "remove_silence", "capture_website", "find_beats", "check_film", "view_project"):
            self.assertIn(tool, said)
            self.assertIn(tool, ai_tools.NAMES)
        self.assertIn("Vlog", recipes.text("vlog"))
        self.assertIn("vlog", recipes.text())


if __name__ == "__main__":
    unittest.main()
