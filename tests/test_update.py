"""Updates: only a checked release goes in, nothing of the person is touched, and the last version comes back when the new one does not work."""
import contextlib
import functools
import hashlib
import http.server
import io
import json
import os
import shutil
import subprocess
import tempfile
import threading
import time
import unittest
import zipfile
from pathlib import Path
from unittest import mock

from fulato_studio import cli, update


def program(v: str, setup: str = "print('setup')", **more) -> dict:
    return {"fulato_studio/__init__.py": f'VERSION = "{v}"\n', "fulato_studio/server.py": "", "install.py": setup, "README.md": f"This is {v}", **more}


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_): ...


class Update(unittest.TestCase):
    def setUp(self):
        self.d = Path(tempfile.mkdtemp(prefix="fulato-update-"))
        self.addCleanup(shutil.rmtree, self.d, True)
        self.root, self.web = self.d / "studio", self.d / "web"
        self.web.mkdir()
        self.write(program("1.0.0", **{"old.py": "old"}))
        (self.root / "data").mkdir()
        (self.root / "data" / "film.json").write_text("mine")
        s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(self.web)))
        threading.Thread(target=s.serve_forever, daemon=True).start()
        self.addCleanup(s.server_close)
        self.addCleanup(s.shutdown)
        env = mock.patch.dict(os.environ, {"FULATO_UPDATE_FROM": f"http://127.0.0.1:{s.server_port}"})
        for m in (env, mock.patch.object(update, "ROOT", self.root), mock.patch.object(update, "HOME", self.root / "data" / "update"), mock.patch.object(update, "VERSION", "1.0.0")):
            m.start()
            self.addCleanup(m.stop)
        update.state.update(new=None, error="", looked=0.0)

    def write(self, files: dict):
        for n, t in files.items():
            (self.root / n).parent.mkdir(parents=True, exist_ok=True)
            (self.root / n).write_text(t, encoding="utf-8")

    def release(self, v: str, files: dict | None = None, **over):
        with zipfile.ZipFile(self.web / "p.zip", "w") as z:
            for n, t in (files or program(v)).items():
                z.writestr(n, t)
        x = {"version": v, "file": "p.zip", "sha256": hashlib.sha256((self.web / "p.zip").read_bytes()).hexdigest(), "size": 1, "commit": "", "notes": "What is new", **over}
        (self.web / "release.json").write_text(json.dumps(x))

    def text(self, n: str) -> str:
        return (self.root / n).read_text(encoding="utf-8") if (self.root / n).exists() else ""

    @contextlib.contextmanager
    def now_is(self, v: str):
        with mock.patch.object(update, "VERSION", v):
            yield

    def test_what_python_kept_of_the_version_before_is_not_read(self):
        f = self.root / "fulato_studio" / "__init__.py"
        os.environ.pop("PYTHONDONTWRITEBYTECODE", None)  # setUp puts the environment back
        update._setup("1.0.0", lambda s: None)
        at = f.stat()
        f.write_text('VERSION = "1.1.0"\n', encoding="utf-8")
        os.utime(f, ns=(at.st_atime_ns, at.st_mtime_ns))  # as long and as old as the file before
        update._setup("1.1.0", lambda s: None)

    def test_a_new_version_goes_in_and_back(self):
        self.release("1.1.0", program("1.1.0", **{"new/one.py": "new"}))
        s = update.seek({})
        self.assertEqual((s["ready"], s["notes"], s["error"], self.text("README.md")), ("1.1.0", "What is new", "", "This is 1.0.0"))  # loaded, and nothing changed yet
        self.assertEqual(update.install(), "1.1.0")
        self.assertEqual((self.text("README.md"), self.text("new/one.py"), self.text("data/film.json")), ("This is 1.1.0", "new", "mine"))
        with self.now_is("1.1.0"):
            s = update.status({})
            self.assertEqual((s["back"], s["ready"], s["done"]["from"]), ("1.0.0", "", "1.0.0"))
            self.assertEqual(update.go_back(), "1.0.0")
        self.assertEqual((self.text("README.md"), self.text("new/one.py"), self.text("old.py")), ("This is 1.0.0", "", "old"))
        self.assertEqual(update.seek({})["ready"], "")  # it does not come again by itself
        self.assertEqual(update.seek({}, by_hand=True)["ready"], "1.1.0")

    def command(self, *a: str) -> tuple[int, str]:
        out = io.StringIO()
        with mock.patch.object(cli, "say", lambda *x: out.write(" ".join(map(str, x)) + "\n")), contextlib.redirect_stdout(out), mock.patch("fulato_studio.__main__.running", return_value=False), mock.patch("fulato_studio.VERSION", update.VERSION):
            code = cli.main(["update", *a])
        return code, out.getvalue()

    def test_the_command_looks_installs_and_goes_back(self):
        self.release("1.0.0")
        self.assertEqual(self.command()[0], 0)
        self.assertIn("newest version: 1.0.0", self.command()[1])
        self.assertEqual(self.command("--back")[0], 2)  # nothing to go back to
        self.release("1.1.0")
        code, text = self.command("--check")
        self.assertEqual((code, self.text("README.md")), (0, "This is 1.0.0"))
        self.assertIn("1.1.0", text)
        code, text = self.command()
        self.assertEqual((code, self.text("README.md"), self.text("data/film.json")), (0, "This is 1.1.0", "mine"))
        self.assertIn("Fulato Studio is now 1.1.0", text)
        with self.now_is("1.1.0"):
            self.assertEqual(self.command("--back")[0], 0)
        self.assertEqual(self.text("README.md"), "This is 1.0.0")
        self.release("1.2.0", program("1.2.0", "raise SystemExit(1)"))
        code, text = self.command()
        self.assertEqual((code, self.text("README.md")), (2, "This is 1.0.0"))
        self.assertIn("You go on with 1.0.0", text)

    def test_a_file_that_a_version_dropped_goes_away_and_comes_back(self):
        self.release("1.1.0", program("1.1.0", **{"gone.py": "x"}))
        update.seek({})
        update.install()
        with self.now_is("1.1.0"):
            self.release("1.2.0")
            update.seek({})
            update.install()
            self.assertEqual((self.text("gone.py"), self.text("old.py")), ("", "old"))  # old.py is not from a release, so it is left alone
        with self.now_is("1.2.0"):
            update.go_back()
            self.assertEqual((self.text("gone.py"), self.text("README.md")), ("x", "This is 1.1.0"))

    def test_the_last_version_comes_back_when_the_new_one_fails(self):
        for setup, files in (("raise SystemExit(1)", {}), ("", {"fulato_studio/server.py": "import nothing_like_this"})):
            self.release("1.1.0", {**program("1.1.0", setup), **files, "extra.py": "x"})
            self.assertEqual(update.seek({}, by_hand=True)["ready"], "1.1.0")
            self.assertRaises(update.Bad, update.install)
            self.assertEqual((self.text("README.md"), self.text("extra.py"), self.text("fulato_studio/server.py")), ("This is 1.0.0", "", ""))
            s = update.status({})
            self.assertEqual((s["ready"], s["skipped"]["version"], s["back"]), ("", "1.1.0", ""))

    def test_what_is_refused(self):
        self.release("1.1.0", sha256="0" * 64)
        self.assertIn("checksum", update.seek({})["error"])
        for name in ("../out.py", "/abs.py", "data/film.json", "C:/x.py", "models/a.bin", "a/../../b.py", ".git/config"):
            i = zipfile.ZipInfo("x")
            i.filename = name
            with zipfile.ZipFile(self.web / "p.zip", "w") as z:
                for n, t in program("1.1.0").items():
                    z.writestr(n, t)
                z.writestr(i, "bad")
            (self.web / "release.json").write_text(json.dumps({"version": "1.1.0", "file": "p.zip", "sha256": hashlib.sha256((self.web / "p.zip").read_bytes()).hexdigest()}))
            self.assertEqual((update.seek({})["ready"], "wrong place" in update.state["error"]), ("", True), name)
        self.release("1.1.0", program("1.0.5"))  # says one thing, is another
        self.assertIn("not the version", update.seek({})["error"])
        self.release("1.1.0", file="../p.zip")
        self.assertIn("can be read", update.seek({})["error"])
        self.assertEqual((self.text("README.md"), self.text("data/film.json")), ("This is 1.0.0", "mine"))

    def test_nothing_new(self):
        self.assertEqual((update.seek({})["new"], update.state["error"]), ("", ""))  # no release at all
        for v in ("1.0.0", "0.9.9"):
            self.release(v)
            self.assertEqual((update.seek({})["new"], update.seek({})["ready"]), ("", ""))
        with mock.patch.dict(os.environ, {"FULATO_UPDATE_FROM": "http://127.0.0.1:1"}):
            self.assertIn("internet", update.seek({})["error"])

    def test_a_changed_file_on_disk_is_not_used(self):
        self.release("1.1.0")
        update.seek({})
        (self.root / "data" / "update" / "p.zip").write_bytes(b"other")
        self.assertRaises(update.Bad, update.install)
        self.assertEqual(self.text("README.md"), "This is 1.0.0")

    def test_only_when_nobody_works(self):
        self.release("1.1.0")
        done, busy = [], [True]
        real = time.sleep
        with mock.patch.object(update.time, "sleep", lambda s: real(0.01)), mock.patch.object(update, "last_use", [time.time()]):
            update.watch({}, lambda: busy[0], lambda: done.append(1))
            real(0.5)
            self.assertEqual((done, update.status({})["ready"]), ([], "1.1.0"))  # somebody used it a moment ago
            update.last_use[0] = 0
            real(0.3)
            self.assertEqual(done, [])  # a job runs
            with update.using():
                busy[0] = False  # inside, so there is no moment without work
                real(0.3)
                self.assertEqual(done, [])  # a command runs
            for _ in range(200):
                if done:
                    break
                real(0.02)
        self.assertEqual(done, [1])

    def test_switched_off(self):
        self.release("1.1.0")
        real = time.sleep
        with mock.patch.object(update.time, "sleep", lambda s: real(0.01)):
            cfg = {"updates": False}
            update.watch(cfg, lambda: "", lambda: self.fail("it was switched off"))
            real(0.3)
        self.assertEqual((update.state["looked"], update.status(cfg)["auto"]), (0.0, False))
        self.assertIsNone(update.at_start(False))

    def test_a_copy_made_with_git(self):
        def git(*a, at=self.root):
            return subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "core.autocrlf=false", *a], cwd=at, check=True, capture_output=True, text=True).stdout.strip()
        far = self.d / "far"
        shutil.copytree(self.root, far, ignore=shutil.ignore_patterns("data"))
        (far / ".gitignore").write_text("data/\n__pycache__/\n")
        git("init", "-q", "-b", "main", at=far)
        git("add", "-A", at=far)
        git("commit", "-qm", "one", at=far)
        git("clone", "-q", str(far), str(self.d / "copy"))
        for n, t in program("1.1.0").items():
            (far / n).write_text(t)
        git("commit", "-qam", "two", at=far)
        git("tag", "v1.1.0", at=far)
        commit = git("rev-parse", "HEAD", at=far)
        (far / "README.md").write_text("not finished")
        git("commit", "-qam", "a push that is not a release", at=far)
        copy = self.d / "copy"
        with mock.patch.object(update, "ROOT", copy), mock.patch.object(update, "HOME", copy / "data" / "update"):
            self.release("1.1.0", commit="0" * 40)
            self.assertIn("announced", update.seek({})["error"])
            self.release("1.1.0", commit=commit)
            (copy / "README.md").write_text("my change")
            self.assertIn("by hand", update.seek({})["error"])
            git("checkout", "README.md", at=copy)
            self.assertEqual(update.seek({})["ready"], "1.1.0")
            update.install()
            self.assertEqual((copy / "README.md").read_text(), "This is 1.1.0")
            with self.now_is("1.1.0"):
                update.go_back()
            self.assertEqual((copy / "README.md").read_text(), "This is 1.0.0")


if __name__ == "__main__":
    unittest.main()
