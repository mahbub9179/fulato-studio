"""The installers: what can be checked without making them. The finished ones are installed and started in .github/workflows/release.yml."""
import configparser
import os
import plistlib
import re
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BOX = ROOT / "packaging"
SH = shutil.which("sh")
INSTALL = """#!/bin/sh
mkdir -p .venv/bin data/setup
printf '#!/bin/sh\\necho started "$@" >> data/started\\n' > .venv/bin/python
chmod +x .venv/bin/python
sed -n 's/^VERSION = "\\(.*\\)"/\\1/p' fulato_studio/__init__.py | tr -d '\\n' > data/setup/ready
"""


class Files(unittest.TestCase):
    def test_every_file_the_installers_name_is_there(self):
        iss = (BOX / "windows" / "fulato-studio.iss").read_text(encoding="utf-8")
        for f in set(re.findall(r"\{app\}\\(packaging\\[\w.\\-]+)", iss)):
            self.assertTrue((ROOT / f.replace("\\", "/")).is_file(), f)
        self.assertIn("PrivilegesRequired=lowest", iss)
        self.assertIn("{autodesktop}", iss)
        self.assertIn("{autoprograms}", iss)

    def test_the_entry_of_the_menu_and_the_mac_app(self):
        c = configparser.ConfigParser(interpolation=None)
        c.optionxform = str
        c.read(BOX / "linux" / "fulato-studio.desktop", encoding="utf-8")
        e = c["Desktop Entry"]
        self.assertEqual((e["Type"], e["Name"], e["Icon"], e["Terminal"]), ("Application", "Fulato Studio", "fulato-studio", "false"))
        self.assertTrue(e["Categories"].endswith(";"))
        x = plistlib.loads((BOX / "macos" / "Info.plist").read_bytes())
        self.assertTrue((BOX / "macos" / x["CFBundleExecutable"]).is_file())

    @unittest.skipUnless(SH, "no sh here")
    def test_the_scripts_can_be_read(self):
        for f in [*BOX.rglob("*.sh"), BOX / "linux" / "AppRun", BOX / "macos" / "launch", ROOT / "install.sh"]:
            r = subprocess.run([SH, "-n", f.relative_to(ROOT).as_posix()], cwd=ROOT, capture_output=True, text=True)
            self.assertEqual((r.returncode, b"\r" in f.read_bytes() and os.name != "nt"), (0, False), f"{f}: {r.stderr}")


@unittest.skipUnless(SH, "no sh here")
class Unix(unittest.TestCase):
    """studio.sh with a small stand-in for a release: it is put in place, set up, started, renewed and removed."""

    def setUp(self):
        self.dir = Path(tempfile.mkdtemp(prefix="fulato-studio-test-"))
        self.addCleanup(shutil.rmtree, self.dir, True)
        self.rel, self.at = self.dir / "release", self.dir / "a place" / "studio"
        for d in ("fulato_studio", "app/public"):
            (self.rel / d).mkdir(parents=True)
        shutil.copytree(BOX, self.rel / "packaging")
        shutil.copy(ROOT / "app" / "public" / "icon.png", self.rel / "app" / "public")
        (self.rel / "install.sh").write_bytes(INSTALL.encode())
        (self.rel / "fulato").write_bytes(b"#!/bin/sh\n")
        self.version("1.4.0")

    def version(self, v: str) -> None:
        (self.rel / "fulato_studio" / "__init__.py").write_bytes(f'VERSION = "{v}"\n'.encode())

    def run_it(self, *a, ok: int = 0) -> str:
        env = {**os.environ, "HOME": self.dir.as_posix(), "XDG_DATA_HOME": (self.dir / "share").as_posix(), "FULATO_HOME": self.at.as_posix(), "FULATO_PAYLOAD": self.rel.as_posix(),
               "FULATO_NO_TERMINAL": "1", "FULATO_STUDIO_PORT": "1"}
        r = subprocess.run([SH, (self.rel / "packaging" / "unix" / "studio.sh").as_posix(), *a], env=env, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=60)
        self.assertEqual(r.returncode, ok, r.stdout + r.stderr)
        return r.stdout

    def now(self) -> str:
        return (self.at / "fulato_studio" / "__init__.py").read_text()

    def test_install_start_renew_remove(self):
        self.assertIn("set up once", self.run_it())
        end = time.time() + 10
        while not (self.at / "data" / "started").is_file() and time.time() < end:
            time.sleep(0.1)
        self.assertIn("-m fulato_studio --app", (self.at / "data" / "started").read_text())
        if sys.platform != "darwin":
            entry = (self.dir / "share" / "applications" / "fulato-studio.desktop").read_text()
            self.assertIn(f'Exec="{self.at.as_posix()}/packaging/unix/studio.sh"', entry)
        self.assertNotIn("set up once", self.run_it())
        (self.at / "data" / "project.json").write_text("mine")
        self.version("1.10.0")
        self.assertIn("1.10.0 is set up", self.run_it())
        self.version("1.9.0")  # an older installer changes nothing
        self.run_it()
        self.assertIn("1.10.0", self.now())
        self.assertIn("still in", self.run_it("--remove"))
        self.assertEqual([x.name for x in self.at.iterdir()], ["data"])
        self.assertEqual((self.at / "data" / "project.json").read_text(), "mine")

    def test_a_setup_that_fails_is_said_and_goes_on_next_time(self):
        (self.rel / "install.sh").write_bytes(b"#!/bin/sh\nexit 1\n")
        self.assertIn("did not finish", self.run_it(ok=1))
        (self.at / "install.sh").write_bytes(INSTALL.encode())
        self.run_it()


@unittest.skipUnless(os.name == "nt", "Windows only")
class Windows(unittest.TestCase):
    def test_only_our_own_programs_are_stopped(self):
        d = Path(tempfile.mkdtemp(prefix="fulato-studio-test-"))
        self.addCleanup(shutil.rmtree, d, True)
        shutil.copytree(BOX, d / "packaging")
        ping = Path(os.environ["SystemRoot"]) / "System32" / "PING.EXE"
        shutil.copy(ping, d / "ours.exe")
        quiet = {"stdout": subprocess.DEVNULL, "creationflags": subprocess.CREATE_NO_WINDOW}
        ours, other = (subprocess.Popen([str(x), "-n", "60", "127.0.0.1"], **quiet) for x in (d / "ours.exe", ping))
        self.addCleanup(other.wait)
        self.addCleanup(other.kill)
        subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(d / "packaging" / "windows" / "stop.ps1")], timeout=60, **quiet)
        self.assertIsNotNone(ours.poll() if ours.poll() is not None else ours.wait(5))
        self.assertIsNone(other.poll())

    def test_setup_says_whether_it_worked(self):
        d = Path(tempfile.mkdtemp(prefix="fulato studio test-"))
        self.addCleanup(shutil.rmtree, d, True)
        shutil.copytree(BOX, d / "packaging")
        for code in (0, 1):
            (d / "Install.bat").write_text(f"@echo off\r\nif not \"%FULATO_NO_PAUSE%\"==\"1\" exit /b 7\r\nexit /b {code}\r\n")
            r = subprocess.run(["cmd", "/c", str(d / "packaging" / "windows" / "setup.cmd"), "--yes"], stdin=subprocess.DEVNULL, capture_output=True, timeout=30, creationflags=subprocess.CREATE_NO_WINDOW)
            self.assertEqual(r.returncode, code, r.stdout)


if __name__ == "__main__":
    unittest.main()
