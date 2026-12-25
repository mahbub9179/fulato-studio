"""My Libraries: folders that are set up once, the list of their files, the search of the AI apps, and who may read what."""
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

from fulato_studio import ai_edit, ai_tools, libraries, studio
from tests.page import PageTest

QUIET = {"creationflags": 0x08000000} if os.name == "nt" else {}
HERE = {"where": "This computer", "app": "test"}


def ff(*a):
    subprocess.run(["ffmpeg", "-v", "error", "-y", *map(str, a)], check=True, **QUIET)


def fill(root: Path) -> dict:
    """Three folders as people have them."""
    d = {k: root / k for k in ("Memes", "SFX", "Music")}
    for x in d.values():
        (x / "old").mkdir(parents=True)
    ff("-f", "lavfi", "-i", "testsrc2=s=320x180:r=30:d=2", "-pix_fmt", "yuv420p", d["Memes"] / "SurprisedCat_reaction.mp4")
    ff("-f", "lavfi", "-i", "testsrc2=s=200x100", "-frames:v", "1", d["Memes"] / "old" / "Café sign.png")
    ff("-f", "lavfi", "-i", "sine=d=0.4", d["SFX"] / "whoosh-fast.wav")
    ff("-f", "lavfi", "-i", "sine=d=40", "-metadata", "title=Morning Coffee", "-metadata", "genre=Jazz", d["Music"] / "track 07.mp3")
    (d["SFX"] / "read me.txt").write_text("no media")
    return d


class Libraries(unittest.TestCase):
    def setUp(self):
        self.root = Path(tempfile.mkdtemp(prefix="fulato-studio-test-"))
        self.addCleanup(shutil.rmtree, self.root, True)
        data = self.root / "data"
        data.mkdir()
        for o, k, v in ((libraries, "FILE", data / "libraries.json"), (libraries, "DB", data / "libraries.db"), (studio, "MEDIA", data / "media.json"), (studio, "DATA", data)):
            p = mock.patch.object(o, k, v)
            p.start()
            self.addCleanup(p.stop)
        self.d = fill(self.root / "files")

    def add(self, *names):
        for n in names:
            libraries.add("owner", True, True, str(self.d[n]), n)
        self.ready()

    def ready(self):
        end = time.time() + 20
        while libraries._busy and time.time() < end:
            time.sleep(0.05)
        self.assertFalse(libraries._busy)

    def names(self, *a, **k):
        return [x["name"] for x in libraries.find("owner", *a, **k)["found"]]

    def test_only_the_person_at_the_computer_sets_it_up(self):
        for admin, local in ((True, False), (False, True)):
            with self.assertRaises(studio.Problem):
                libraries.add("owner", admin, local, str(self.d["Memes"]))
        home = Path.home()
        for bad in (home, home.parent, Path(home.anchor), self.root / "data", self.root / "not there", Path("Memes"), Path(os.environ.get("SystemRoot") or "/etc")):
            with self.assertRaises(studio.Problem, msg=str(bad)):
                libraries.add("owner", True, True, str(bad))
        self.add("Memes")
        with self.assertRaises(studio.Problem):
            libraries.add("owner", True, True, str(self.d["Memes"]))

    def test_what_is_found(self):
        self.assertIn("No library", libraries.find("owner", "cat")["say"])
        self.add("Memes", "SFX", "Music")
        s = {x["name"]: x for x in libraries.state("owner")["l"]}
        self.assertEqual((s["Memes"]["files"], s["SFX"]["files"], s["Music"]["reading"]), (2, 1, 0))
        self.assertEqual(self.names("cat"), ["SurprisedCat_reaction.mp4"])
        self.assertEqual(self.names("surprised reaction"), ["SurprisedCat_reaction.mp4"])
        self.assertEqual(self.names("surprised dog"), [])
        self.assertEqual(self.names("cafe"), ["Café sign.png"])
        self.assertEqual(self.names("jazz"), ["track 07.mp3"])  # written in the file
        self.assertEqual(self.names("", "music"), ["track 07.mp3"])
        self.assertEqual(self.names("", "sound"), ["whoosh-fast.wav"])
        self.assertEqual(self.names("", "video"), ["SurprisedCat_reaction.mp4"])
        self.assertEqual(self.names("", "", "memes", 1), ["Café sign.png"])
        x = libraries.find("owner", "cat")["found"][0]
        self.assertEqual((x["seconds"], x["size"], x["library"]), (2.0, "320x180", "Memes"))
        libraries.tag("owner", True, True, x["id"], "Shock, wow")
        self.assertEqual(self.names("shock"), ["SurprisedCat_reaction.mp4"])
        with self.assertRaises(studio.Problem):
            libraries.find("owner", "", "", "Holiday")

    def test_changes_in_the_folder_are_seen(self):
        self.add("SFX")
        i = libraries.find("owner", "whoosh")["found"][0]["id"]
        (self.d["SFX"] / "whoosh-fast.wav").rename(self.d["SFX"] / "old" / "ding.wav")
        libraries._seen.clear()
        self.assertEqual((self.names("whoosh"), self.names("ding")), ([], ["ding.wav"]))
        with self.assertRaises(studio.Problem):
            libraries.take("owner", i)
        lid = libraries.mine("owner")[0]["id"]
        libraries.remove("owner", True, True, lid)
        self.assertEqual(libraries.state("owner")["l"], [])
        self.assertTrue((self.d["SFX"] / "old" / "ding.wav").is_file())

    def test_a_link_leads_nowhere_else(self):
        secret = self.root / "private.png"
        ff("-f", "lavfi", "-i", "testsrc2=s=64x64", "-frames:v", "1", secret)
        self.add("Memes")
        (self.root / "elsewhere").mkdir()
        shutil.copy(secret, self.root / "elsewhere" / "linked.png")
        if os.name == "nt":  # needs no special right, other than a link to a file
            subprocess.run(["cmd", "/c", "mklink", "/J", str(self.d["Memes"] / "way"), str(self.root / "elsewhere")], check=True, capture_output=True, **QUIET)
        else:
            (self.d["Memes"] / "way").symlink_to(self.root / "elsewhere")
            (self.d["Memes"] / "linked.png").symlink_to(secret)
        self.assertTrue((self.d["Memes"] / "way" / "linked.png").is_file())
        libraries._seen.clear()
        self.assertEqual(self.names("linked"), [])

    def test_a_folder_with_two_names(self):
        """Added through a link, as macOS and short names on Windows have them: a file is found under both names, and nothing else is."""
        way = self.root / "way"
        if os.name == "nt":
            subprocess.run(["cmd", "/c", "mklink", "/J", str(way), str(self.d["Memes"])], check=True, capture_output=True, **QUIET)
        else:
            way.symlink_to(self.d["Memes"])
        libraries.add("owner", True, True, str(way), "Memes")
        self.ready()
        f = (self.d["Memes"] / "SurprisedCat_reaction.mp4").resolve()
        for p in (way / f.name, f):
            self.assertEqual(libraries.inside("owner", str(p)), f)
        ff("-f", "lavfi", "-i", "testsrc2=s=64x64", "-frames:v", "1", self.root / "private.png")
        for p in (way / ".." / "private.png", self.root / "private.png", self.root / "way2" / f.name):
            self.assertIsNone(libraries.inside("owner", str(p)))
        with self.assertRaises(studio.Problem):
            libraries.add("owner", True, True, str(self.d["Memes"]), "Again")

    def test_no_id_leads_out_of_a_library(self):
        ff("-f", "lavfi", "-i", "testsrc2=s=64x64", "-frames:v", "1", self.root / "files" / "private.png")
        self.add("Memes")
        lid = libraries.mine("owner")[0]["id"]
        with libraries._db() as c:
            c.execute("INSERT INTO f (id, lib, rel, name, kind) VALUES ('local-x', ?, '../private.png', 'private.png', 'image')", (lid,))
        with self.assertRaises(studio.Problem):
            libraries.take("owner", "local-x")
        self.assertEqual(libraries.picture("owner", "local-x"), b"")
        i = libraries.find("owner", "cat")["found"][0]["id"]
        with self.assertRaises(studio.Problem):
            libraries.take("somebody else", i)
        self.assertTrue(libraries.picture("owner", i).startswith(b"\xff\xd8"))

    def test_an_ai_app_uses_a_find_at_once(self):
        self.add("Memes", "SFX")
        app = mock.Mock(cfg={}, hub=mock.Mock())
        with mock.patch.object(ai_tools.safety, "halted", return_value=False), mock.patch.object(ai_tools.connect, "allowed", return_value=True):
            r = json.loads(ai_tools.call(app, HERE, "find_local_media", {"search": "cat", "kind": "video"})[0]["text"])
            with self.assertRaises(ai_tools.Problem):
                ai_tools.call(app, {**HERE, "where": "Phone"}, "find_local_media", {"search": "cat"})
        p = {"id": "x", "w": 1920, "h": 1080, "fps": 30, "clips": [], "texts": [], "audio": [], "overlays": [], "adjust": [], "markers": []}
        ai_edit.step(p, {"op": "add_clip", "media": r["found"][0]["id"]})
        s = libraries.find("owner", "whoosh")["found"][0]["id"]
        ai_edit.step(p, {"op": "add_audio", "media": s, "start": 0.5})
        m = studio.media()
        self.assertEqual(Path(m[p["clips"][0]["media"]]["path"]), (self.d["Memes"] / "SurprisedCat_reaction.mp4").resolve())
        self.assertEqual(m[p["audio"][0]["media"]]["name"], "whoosh-fast.wav")
        self.assertEqual(ai_edit.media_id(r["found"][0]["id"]), p["clips"][0]["media"])  # the same file is not added twice

    def test_many_files(self):
        big = self.root / "files" / "big"
        big.mkdir()
        for i in range(3000):
            (big / f"clip {i:04d}.wav").write_bytes(b"")
        one = {"id": "b1", "dir": str(big), "name": "Big", "tags": [], "at": 0}
        libraries._keep("owner", [one])
        with mock.patch.object(libraries, "_look", return_value=(1.0, 0, 0, 1, "")):
            t = time.time()
            self.assertEqual(self.names("2999"), ["clip 2999.wav"])
            self.assertLess(time.time() - t, 4)
            self.ready()


class Window(PageTest):
    def test_from_the_folder_to_the_timeline(self):
        d = fill(self.dir / "files")
        for n, x in d.items():
            r = self.api("/api/video/studio/kit/libadd", {"dir": str(x), "name": n})
        self.assertEqual([x["name"] for x in r["l"]], ["Memes", "SFX", "Music"])
        pid = self.film([{"media": self.clip()}])
        pg = self.page(pid)
        self.tab(pg, "Media")
        self.until(pg, "(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Open my libraries');b&&b.click();return !!b})()")
        self.assertEqual(self.until(pg, "(()=>{const n=document.querySelectorAll('[data-local]').length;return n===4&&n})()"), 4)
        self.assertEqual(pg.run("document.querySelectorAll('.kt-lib[data-lib]').length"), 3)
        self.until(pg, "document.querySelector('[data-local] img')?.naturalWidth>100")
        pg.run("(()=>{const i=document.querySelector('.kt-q input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'cat');i.dispatchEvent(new Event('input',{bubbles:true}));return 1})()")
        self.until(pg, "document.querySelectorAll('[data-local]').length===1")
        pg.run("(()=>{document.querySelector('[data-local] button[aria-label^=\"Add at the playhead\"]').click();return 1})()")
        end, got = time.time() + 10, []
        while time.time() < end and not got:
            time.sleep(0.3)
            got = self.api(f"/api/video/studio/projects/{pid}")["project"]["overlays"]
        self.assertEqual(len(got), 1)
        self.assertEqual(self.api("/api/video/studio/media")["media"][got[0]["media"]]["name"], "SurprisedCat_reaction.mp4")


if __name__ == "__main__":
    unittest.main()
