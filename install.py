"""Sets up Fulato Studio in this folder. Run it again any time: finished steps are skipped.

  Install.bat  or  ./install.sh     set everything up
  ... --plan                        only say what would be done and how much it downloads
  ... --ai                          also the large AI packages (about 3 GB)
  ... --yes                         install missing programs without asking

Nothing is installed outside this folder, except the programs it asks you about first (Node.js, FFmpeg).
"""
from __future__ import annotations

import argparse
import hashlib
import os
import shutil
import subprocess
import sys
import urllib.request
import zipfile
from pathlib import Path

from fulato_studio import voices

ROOT = Path(__file__).resolve().parent
WIN = os.name == "nt"
PY = ROOT / ".venv" / ("Scripts/python.exe" if WIN else "bin/python")
SCENES = ROOT / "tools" / "scenes"  # builds scenes written with React
BROWSER = ROOT / "tools" / "browser"  # draws the films
CHROME = "158.0.8127.107"  # Chrome for Testing, the small build without a window
CHROME_FROM = os.environ.get("FULATO_BROWSER_FROM") or "https://storage.googleapis.com/chrome-for-testing-public"
CHROME_SHA = {"win64": "aee9722746aeb07693b43bde860e393ef4f1507bc39508676ab24cbdc8b88f9c"}  # of the program itself
FACE = "https://storage.googleapis.com/mediapipe-models/"
FILES = [  # (where, address, size, sha256)
    ("data/models/mediapipe/blaze_face_short_range.tflite", FACE + "face_detector/blaze_face_short_range/float16/latest/blaze_face_short_range.tflite", 229746, ""),
    ("data/models/mediapipe/face_landmarker.task", FACE + "face_landmarker/face_landmarker/float16/latest/face_landmarker.task", 3758596, ""),
    ("data/models/mediapipe/selfie_multiclass_256x256.tflite", FACE + "image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite", 16371837, ""),
]
VOICES = [(f"{voices.DIR}/{n}", f"{voices.FROM}/{n}", size, sha) for n, size, sha in voices.FILES]
PROGRAMS = [  # (command, name, winget, brew, apt)
    ("node", "Node.js 22 or newer", "OpenJS.NodeJS.LTS", "node", "nodejs npm"),
    ("ffmpeg", "FFmpeg", "Gyan.FFmpeg", "ffmpeg-full", "ffmpeg"),
]


def find(name: str) -> str | None:
    """A program, also when it was installed a moment ago and this window does not know its folder yet."""
    if sys.platform == "darwin" and name == "ffmpeg" and (hit := shutil.which(name, path="/opt/homebrew/opt/ffmpeg-full/bin")):
        return hit
    if hit := shutil.which(name):
        return hit
    if WIN:
        import winreg
        dirs = []
        for root, key in ((winreg.HKEY_LOCAL_MACHINE, r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment"), (winreg.HKEY_CURRENT_USER, "Environment")):
            try:
                with winreg.OpenKey(root, key) as k:
                    dirs.append(os.path.expandvars(winreg.QueryValueEx(k, "Path")[0]))
            except OSError:
                pass
        if hit := shutil.which(name, path=os.pathsep.join(dirs)):
            os.environ["PATH"] = str(Path(hit).parent) + os.pathsep + os.environ["PATH"]
            return hit
    return None


def ask(what: str, yes: bool) -> bool:
    if yes:
        return True
    try:  # an update runs the setup without anybody there
        return bool(sys.stdin and sys.stdin.isatty()) and input(f"  {what} [Y/n] ").strip().lower() in ("", "y", "yes")
    except EOFError:
        return False


def run(*cmd, cwd: Path = ROOT) -> None:
    cmd = [str(c) for c in cmd]
    exe = shutil.which(cmd[0]) or cmd[0]
    if subprocess.run([exe, *cmd[1:]], cwd=cwd).returncode:
        raise SystemExit(f"\nThis step failed: {' '.join(cmd)}\nThe reason is in the lines above. Run the setup again to continue from here.")


def stamp(name: str, *of: Path) -> tuple[Path, str]:
    """A step is done when it ran with exactly these files."""
    h = hashlib.sha256()
    for f in of:
        h.update(f.read_bytes().replace(b"\r\n", b"\n"))
    return ROOT / "data" / "setup" / name, h.hexdigest()


def done(s: tuple[Path, str]) -> bool:
    return s[0].is_file() and s[0].read_text() == s[1]


def mark(s: tuple[Path, str]) -> None:
    s[0].parent.mkdir(parents=True, exist_ok=True)
    s[0].write_text(s[1])


def page_stamp() -> tuple[Path, str]:
    app = ROOT / "app"
    return stamp("page", app / "package-lock.json", *sorted((f for f in (app / "src").rglob("*") if f.is_file()), key=lambda f: f.relative_to(app).as_posix().lower()))


def whole(rel: str, size: int) -> bool:
    f = ROOT / rel
    return f.is_file() and (f.stat().st_size == size or "mediapipe" in rel and f.stat().st_size > 1000)


def fetch(rel: str, url: str, size: int, sha: str) -> None:
    dest = ROOT / rel
    dest.parent.mkdir(parents=True, exist_ok=True)
    part = dest.with_name(dest.name + ".part")
    h, got = hashlib.sha256(), 0
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "fulato-studio-setup"}), timeout=60) as r, open(part, "wb") as f:
        while b := r.read(1 << 20):
            f.write(b)
            h.update(b)
            got += len(b)
            total = size or int(r.headers.get("Content-Length") or 0)
            print(f"\r  {dest.name}  {got / 1e6:.0f}{f' of {total / 1e6:.0f}' if total else ''} MB", end="", flush=True)
    print()
    if sha and h.hexdigest() != sha:
        part.unlink()
        raise SystemExit(f"{dest.name} is not the expected file (checksum), so it was not used.")
    part.replace(dest)


def platform_name() -> str:
    """The build of the browser for this computer, or nothing when there is none."""
    import platform
    arm = platform.machine().lower() in ("arm64", "aarch64")
    return "win64" if WIN else ("mac-arm64" if arm else "mac-x64") if sys.platform == "darwin" else "" if arm else "linux64"


def browser_at() -> Path:
    return BROWSER / f"{platform_name()}-{CHROME}"


def browser_ready() -> bool:
    return not platform_name() or any(f.is_file() for f in browser_at().glob("*/chrome-headless-shell*") if f.suffix in ("", ".exe"))


def browser() -> None:
    """A browser of its own for drawing films. The person's own browser is never used for it, except when this one can't be had."""
    name, at = platform_name(), browser_at()
    pack = BROWSER / "browser.zip"
    new = BROWSER / ".new"
    shutil.rmtree(new, ignore_errors=True)
    try:
        fetch(pack.relative_to(ROOT).as_posix(), f"{CHROME_FROM}/{CHROME}/{name}/chrome-headless-shell-{name}.zip", 0, "")
        with zipfile.ZipFile(pack) as z:
            for i in z.infolist():
                if i.filename.startswith(("/", "\\")) or ".." in Path(i.filename).parts or ":" in i.filename:
                    raise SystemExit("The browser package is not the expected file, so it was not used.")
                z.extract(i, new)
                if not WIN and (i.external_attr >> 16) & 0o111 and not i.is_dir():
                    os.chmod(new / i.filename, 0o755)
        exe = next((f for f in new.glob("*/chrome-headless-shell*") if f.suffix in ("", ".exe") and f.is_file()), None)
        if not exe or CHROME_SHA.get(name) and hashlib.sha256(exe.read_bytes()).hexdigest() != CHROME_SHA[name]:
            raise SystemExit("The browser is not the expected file (checksum), so it was not used.")
        shutil.rmtree(at, ignore_errors=True)
        new.rename(at)
        for old in BROWSER.iterdir():  # earlier versions of it
            if old.is_dir() and old != at and old.name.startswith(name + "-"):
                shutil.rmtree(old, ignore_errors=True)
    except (OSError, zipfile.BadZipFile) as e:
        print(f"  It could not be loaded ({e}). Films are drawn with Chrome or Edge of this computer until the setup runs again.")
    finally:
        pack.unlink(missing_ok=True)
        pack.with_name(pack.name + ".part").unlink(missing_ok=True)
        shutil.rmtree(new, ignore_errors=True)


APT = "libportaudio2 libgles2 libegl1 libnss3 libatk1.0-0* libatk-bridge2.0-0* libcups2* libasound2* libdbus-1-3 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 libxkbcommon0 libpango-1.0-0 libcairo2"
DNF = "portaudio libglvnd-gles libglvnd-egl nss atk at-spi2-atk cups-libs alsa-lib dbus-libs libXcomposite libXdamage libXfixes libXrandr mesa-libgbm libxkbcommon pango cairo"


def linux() -> str:
    """What this Linux still lacks, with the commands that bring it. Nothing is changed here, and the setup goes on, so that an update is not held up by it."""
    import ctypes
    exe = next(browser_at().glob("*/chrome-headless-shell"), None)
    text = lambda *c: (lambda r: r.stdout + r.stderr)(subprocess.run([str(x) for x in c], capture_output=True, text=True, errors="replace", timeout=60))  # noqa: E731
    miss = {x.split()[0] for x in text("ldd", exe).splitlines() if "not found" in x} if exe and shutil.which("ldd") else set()
    for so in ("libGLESv2.so.2", "libEGL.so.1", "libportaudio.so.2"):  # faces and the microphone
        try:
            ctypes.CDLL(so)
        except OSError:
            miss.add(so)
    todo = []
    if miss:
        new = "t64" if shutil.which("apt-cache") and "Package:" in text("apt-cache", "show", "libasound2t64") else ""
        how = f"  sudo apt install -y {APT.replace('*', new)}" if shutil.which("apt") else f"  sudo dnf install -y {DNF}" if shutil.which("dnf") else "  (install the packages of your system that have these files)"
        todo.append(f"Some libraries of the system are missing: {', '.join(sorted(miss))}\n{how}")
    elif exe:
        root = ["--no-sandbox"] if os.geteuid() == 0 else []
        try:
            said = text(exe, *root, "--disable-gpu", "--dump-dom", "about:blank")
        except subprocess.TimeoutExpired:
            said = ""
        if "No usable sandbox" in said:  # Ubuntu 23.10 and newer: only programs with a profile may build a sandbox
            f = ROOT / "data" / "setup" / "apparmor"
            f.parent.mkdir(parents=True, exist_ok=True)
            f.write_text(f'abi <abi/4.0>,\ninclude <tunables/global>\n\nprofile fulato-studio "{BROWSER}/*/*/chrome-headless-shell" flags=(unconfined) {{\n  userns,\n  include if exists <local/fulato-studio>\n}}\n')
            todo.append("This Linux does not let the browser that draws your films lock itself in. A small profile allows it, for this one program:\n"
                        f"  sudo install -m 644 '{f}' /etc/apparmor.d/fulato-studio\n  sudo apparmor_parser -r /etc/apparmor.d/fulato-studio")
    if "libx264" not in text("ffmpeg", "-hide_banner", "-encoders"):
        how = ("  sudo dnf install -y https://mirrors.rpmfusion.org/free/fedora/rpmfusion-free-release-$(rpm -E %fedora).noarch.rpm\n  sudo dnf install -y ffmpeg --allowerasing"
               if shutil.which("dnf") else "  (install the full FFmpeg of your system)")
        todo.append(f"This FFmpeg can't write H.264 films (libx264 is missing).\n{how}")
    return "\n\n".join(todo)


def mac() -> str:
    """The FFmpeg of Homebrew is a small one. The complete one lies beside it and is used when it is there."""
    if " zscale " in subprocess.run([find("ffmpeg"), "-hide_banner", "-filters"], capture_output=True, text=True).stdout:
        return ""
    return "This FFmpeg can't read the colors of HDR footage, which iPhones film by default. The complete one can:\n  brew install ffmpeg-full"


def programs(plan: bool, yes: bool = False) -> None:
    for cmd, name, winget, brew, apt in PROGRAMS:
        if find(cmd):
            print(f"  {name}: found")
            continue
        how = f"winget install --id {winget} -e" if WIN else f"brew install {brew}" if sys.platform == "darwin" else f"sudo apt install {apt}"
        if plan:
            print(f"  {name}: missing. It would be installed with: {how}")
            continue
        if WIN and shutil.which("winget") and ask(f"{name} is missing. Install it now with winget?", yes):
            subprocess.run(["winget", "install", "--id", winget, "-e", "--accept-source-agreements", "--accept-package-agreements"])
        elif sys.platform == "darwin" and shutil.which("brew") and ask(f"{name} is missing. Install it now with Homebrew?", yes):
            subprocess.run(["brew", "install", brew])
        elif sys.platform == "darwin" and not shutil.which("brew"):
            raise SystemExit(f"\n{name} is needed. Install Homebrew from https://brew.sh first, then\n  {how}\nand run the setup again.")
        if not find(cmd):
            raise SystemExit(f"\n{name} is needed. Install it with\n  {how}\nand run the setup again.")
    if find("node"):
        v = subprocess.run([find("node"), "-v"], capture_output=True, text=True).stdout.strip()
        if int(v.lstrip("v").split(".")[0] or 0) < 22:
            raise SystemExit(f"\nNode.js {v} is too old. Install version 22 or newer from https://nodejs.org and run the setup again.")


def main() -> None:
    ap = argparse.ArgumentParser(description="Sets up Fulato Studio in this folder.")
    ap.add_argument("--plan", action="store_true", help="only say what would be done")
    ap.add_argument("--ai", action="store_true", help="also the large AI packages (about 3 GB)")
    ap.add_argument("--gpu", action="store_true", help="speech to text on an NVIDIA card, without the large AI packages (about 1.3 GB)")
    ap.add_argument("--voices", action="store_true", help="also the speaking voices (354 MB), which load by themselves the first time you use them")
    ap.add_argument("--yes", action="store_true", help="install missing programs without asking")
    a = ap.parse_args()
    if (own := ROOT / "tools" / "uv").is_dir():  # an installer brings its own uv
        os.environ["PATH"] = str(own) + os.pathsep + os.environ["PATH"]
    nvidia = bool(shutil.which("nvidia-smi")) and sys.platform != "darwin"
    a.gpu = a.gpu and nvidia and not a.ai  # the large packages bring the same libraries
    app = ROOT / "app"
    pip, ai = stamp("python", ROOT / "requirements.txt"), stamp("ai", ROOT / "requirements-ai.txt")
    card = stamp("card", ROOT / "requirements-gpu.txt")
    page = page_stamp()
    built = app / "dist" / "built.txt"  # a release brings the page ready made
    tool = stamp("scenes", SCENES / "package-lock.json")
    left = [f for f in FILES + (VOICES if a.ai or a.voices else []) if not whole(f[0], f[2])]
    print("Fulato Studio setup\n\nPrograms")
    programs(a.plan, a.yes)
    if a.plan:
        for name, ok, what in (("Python packages", done(pip), "about 400 MB"), ("Editor page", done(page) and (app / "dist" / "index.html").is_file(), "about 60 MB"),
                               ("Browser for drawing films", browser_ready(), "about 120 MB"), ("Scene builder", done(tool), "about 12 MB"), ("Face models and voices" if a.ai or a.voices else "Face models", not left, f"{sum(f[2] for f in left) / 1e6:.0f} MB"),
                               *([("Speech on the graphics card", done(card), "about 1.3 GB")] if a.gpu else []), *([("Large AI packages", done(ai), "about 3 GB")] if a.ai else [])):
            print(f"  {name}: {'ready' if ok else 'to do, ' + what}")
        print("  Speech recognition: loads by itself with the first captions (0.5 GB, or 3 GB with an NVIDIA card and --gpu or --ai)")
        if not (a.ai or a.voices or voices.ready(ROOT / voices.DIR)):
            print("  Speaking voices: load by themselves with the first voice you make (354 MB)")
        return
    if not done(pip) or not PY.is_file():
        print("\nPython packages")
        if not PY.is_file():
            run("uv", "venv", "--python", "3.11", ".venv")
        run("uv", "pip", "install", "--python", PY, "-r", "requirements.txt")
        mark(pip)
    if a.ai and not done(ai):
        print("\nLarge AI packages")
        extra = ["--index", "https://download.pytorch.org/whl/cu126", "--index-strategy", "unsafe-best-match"] if nvidia else []
        run("uv", "pip", "install", "--python", PY, "-r", "requirements.txt", "-r", "requirements-ai.txt", *extra)
        mark(ai)
    if a.gpu and not done(card):
        print("\nSpeech on the graphics card")
        run("uv", "pip", "install", "--python", PY, "-r", "requirements-gpu.txt")
        mark(card)
    if built.is_file() and built.read_text() == page[1]:
        mark(page)
    if not done(page) or not (app / "dist" / "index.html").is_file():
        print("\nEditor page")
        run("npm", "ci", "--no-audit", "--no-fund", cwd=app)
        run("npm", "run", "build", cwd=app)
        built.write_text(page[1])
        mark(page)
    if not done(tool) or not (SCENES / "node_modules" / "esbuild").is_dir():
        print("\nScene builder")
        run("npm", "ci", "--no-audit", "--no-fund", cwd=SCENES)
        mark(tool)
    if not browser_ready():
        print("\nBrowser for drawing films")
        browser()
    if left:
        print("\nFace models" if len(left) <= 3 else "\nFace models and voices")
        for f in left:
            fetch(*f)
    more = linux() if sys.platform.startswith("linux") else mac() if sys.platform == "darwin" else ""
    if more:
        print(f"\nStill to do on this computer\n\n{more}\n\nRun these lines, then ./install.sh again.")
    print("\nChecking")
    run(PY, "-c", "import fulato_studio.server, fulato_studio.studio_ai, cv2, mediapipe, librosa, faster_whisper, kokoro_onnx; print('  everything loads')")
    if more:
        print("\nAlmost ready: not everything works before the lines under \"Still to do on this computer\" have been run.")
        return
    import fulato_studio
    mark((ROOT / "data" / "setup" / "ready", fulato_studio.VERSION))
    print(f"\nReady. Start it with {'Start.bat' if WIN else './start.sh'}, then open Connect AI in the editor to add Claude Code, Codex, Cursor and others.")


if __name__ == "__main__":
    sys.stdout.reconfigure(line_buffering=True)  # this script's lines and the programs' lines in the right order
    try:
        main()
    except KeyboardInterrupt:
        sys.exit("\nStopped. Run the setup again to continue.")
