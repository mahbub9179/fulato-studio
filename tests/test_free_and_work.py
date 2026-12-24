"""Free media for AI apps, the lock of the page while they work, the library of moving graphics and the film recipes."""
import json
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from fulato_studio import ai_tools, free_media, recipes, safety, scenes, studio, studio_kit, work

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
        with mock.patch.object(studio_kit, "_get", side_effect=[{"error": {"code": "cirrussearch-too-busy-error"}}, good]) as g, mock.patch.object(free_media.time, "sleep"):
            r = free_media.search("admin", {"kind": "video", "search": "surfing", "library": "commons"})["found"]
        self.assertEqual(([x["name"] for x in r], g.call_count), (["Surf"], 2))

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
        l = [{"name": "a", "type": "component", "tags": ["lower-third"], "preview": {"video": "https://static.heygen.ai/hyperframes-oss/a.mp4"}}, {"name": "b", "type": "block", "tags": ["chart"], "preview": {"video": "https://evil.example/b.mp4"}}]
        with mock.patch.object(scenes, "catalog", return_value=l):
            r = scenes.library()
        self.assertEqual([(b["name"], b["groups"], b["over"], bool(b["video"])) for b in r["blocks"]], [("a", ["Names"], True, True), ("b", ["Charts and maps"], False, False)])
        self.assertEqual(r["groups"], ["Names", "Charts and maps"])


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
