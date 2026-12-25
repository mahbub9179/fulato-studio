"""Tries the studio the way an AI app uses it, on a computer that has just been set up: the connection, a film with a title, music and an animated scene, real frames, and an export.

  python tools/tryout.py              the whole way without speech
  python tools/tryout.py --speech     also a voice-over and speech to text (loads about 0.9 GB)

It works in the data folder of this copy, so use a fresh copy and not the one with your films. It ends with 1 when something is wrong.
On GitHub it runs in .github/workflows/systems.yml."""
from __future__ import annotations

import argparse
import base64
import json
import os
import platform
import queue
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import fulato_studio  # noqa: E402, F401  # finds the FFmpeg that the studio uses
PY = ROOT / ".venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
bad: list[str] = []


def say(ok: bool, what: str, more: str = "") -> bool:
    print(f"{'ok    ' if ok else 'WRONG '} {what}{'  ' + more if more else ''}", flush=True)
    if not ok:
        bad.append(what)
        if os.environ.get("GITHUB_ACTIONS"):
            print(f"::error title={platform.system()} {platform.machine()}::{what}: {more[:900]}".replace("\n", "%0A"), flush=True)
    return ok


class Bridge:
    """An AI app: it starts connect/bridge.mjs and talks to it over stdin and stdout. The bridge starts the studio."""

    def __init__(self, env: dict):
        self.p = subprocess.Popen([shutil.which("node"), str(ROOT / "connect" / "bridge.mjs")], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8", env=env)
        self.n, self.got = 0, queue.Queue()
        threading.Thread(target=lambda: [self.got.put(json.loads(x)) for x in self.p.stdout], daemon=True).start()

    def ask(self, method: str, params: dict | None = None, wait: float = 600) -> dict:
        self.n += 1
        self.p.stdin.write(json.dumps({"jsonrpc": "2.0", "id": self.n, "method": method, "params": params or {}}) + "\n")
        self.p.stdin.flush()
        while (m := self.got.get(timeout=wait)).get("id") != self.n:
            pass
        if "error" in m:
            raise RuntimeError(m["error"]["message"])
        return m["result"]

    def tool(self, name: str, /, **a):
        r = self.ask("tools/call", {"name": name, "arguments": a})
        text = "\n".join(c["text"] for c in r["content"] if c["type"] == "text")
        if r.get("isError"):
            raise RuntimeError(f"{name}: {text[:900]}")
        self.pictures = [base64.b64decode(c["data"]) for c in r["content"] if c["type"] == "image"]
        try:
            return json.loads(text)
        except ValueError:
            return text


def ff(*a) -> str:
    r = subprocess.run([shutil.which(a[0]), *map(str, a[1:])], capture_output=True, text=True, encoding="utf-8", errors="replace", stdin=subprocess.DEVNULL)
    if r.returncode:
        raise RuntimeError(r.stderr[-600:])
    return r.stdout + r.stderr


def show(name: str, picture: Path, out: Path) -> None:
    """A small copy of a picture in the log, because a log can be read without a download."""
    small = out / f"{name}.jpg"
    ff("ffmpeg", "-v", "error", "-y", "-i", picture, "-vf", "scale=480:-2", "-frames:v", "1", "-q:v", "6", small)
    print(f"PICTURE {name} {base64.b64encode(small.read_bytes()).decode()} END", flush=True)


def programs_left(root: str) -> list[str]:
    import psutil
    left = []
    for p in psutil.process_iter(["cmdline"]):
        try:
            c = " ".join(p.info["cmdline"] or [])
        except (psutil.Error, TypeError):
            continue
        if p.pid != os.getpid() and root in c and ("headless-shell" in c or "fulato_studio" in c):
            left.append(c[:160])
    return left


def go(speech: bool) -> None:
    out = Path(tempfile.mkdtemp(prefix="fulato-tryout-"))
    home = out / "home"
    home.mkdir()
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    (home / "app.json").write_text(json.dumps({"root": str(ROOT), "port": port, "python": str(PY if PY.is_file() else sys.executable)}), encoding="utf-8")
    env = {**os.environ, "FULATO_STUDIO_HOME": str(home), "PYTHONUTF8": "1"}
    films_at = Path.home() / f"fulato-tryout-{os.getpid()}"  # the studio refuses folders of the system, and the temporary folder is one
    shutil.rmtree(films_at, ignore_errors=True)
    films_at.mkdir(parents=True)
    took = time.time()

    def step(what: str, f) -> object:
        t = time.time()
        try:
            r = f()
        except Exception as e:
            say(False, what, f"{type(e).__name__}: {e}")
            return None
        say(True, what, f"{time.time() - t:.1f} s")
        return r

    clips = []
    for i, src in enumerate(("testsrc2", "smptebars")):
        clips.append(out / f"clip{i}.mp4")
        ff("ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"{src}=size=1280x720:rate=30:duration=4", "-f", "lavfi", "-i", f"sine=frequency={300 + 200 * i}:duration=4", "-pix_fmt", "yuv420p", "-c:a", "aac", clips[-1])
    b = Bridge(env)
    try:
        hello = step("an AI app connects, and the studio starts by itself", lambda: b.ask("initialize", {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "tryout", "version": "1"}}))
        if not hello:
            return
        tools = b.ask("tools/list")["tools"]
        say(hello["serverInfo"]["name"] == "fulato-studio" and len(tools) > 30, "it gets the tools", str(len(tools)))
        media = step("files are imported", lambda: b.tool("import_media", paths=[str(c) for c in clips]))
        if not media:
            return
        pid = b.tool("create_project", name="Tryout", aspect="16:9", media=[m["id"] for m in media["media"]])["timeline"]["id"]
        step("a title is added", lambda: b.tool("edit_project", project=pid, summary="A title", steps=[{"op": "add_text", "text": "Hello from here", "start": 0.3, "duration": 3}]))
        step("music is composed", lambda: b.tool("make_music", mood="calm", seconds=8))
        scene = step("a scene is made from a ready graphic", lambda: b.tool("make_scene", name="Chart", blocks=["chart-bars"]))
        if scene:
            sid = scene.get("scene") if isinstance(scene.get("scene"), str) else (scene.get("scene") or scene)["id"]
            if step("the scene is drawn", lambda: b.tool("view_scene", scene=sid, count=1)) is not None and b.pictures:
                (out / "scene.img").write_bytes(b.pictures[0])
                show("scene", out / "scene.img", out)
            step("the scene lands on the timeline", lambda: finish(b, b.tool("place_scene", scene=sid, project=pid)))
        if step("frames of the film", lambda: b.tool("view_project", project=pid, times=[1.5])) is not None and b.pictures:
            (out / "film.img").write_bytes(b.pictures[0])
            show("film", out / "film.img", out)
        step("the film is checked", lambda: b.tool("check_film", project=pid))
        r = step("the film is exported", lambda: finish(b, b.tool("export_video", project=pid, quality="looks", output_dir=str(films_at))))
        films = sorted(films_at.rglob("*.mp4"))
        if say(bool(films), "the file is there", json.dumps(r)[:700]):
            i = json.loads(ff("ffprobe", "-v", "error", "-show_entries", "stream=codec_name,width,height:format=duration", "-of", "json", films[0]))
            v = next(s for s in i["streams"] if "width" in s)
            say(float(i["format"]["duration"]) > 8 and v["width"] >= 1280 and len(i["streams"]) == 2, "it has picture, sound and the right length", json.dumps(i)[:400])
            for name, at in (("export-title", 1.5), ("export-scene", 11)):
                ff("ffmpeg", "-v", "error", "-y", "-ss", at, "-i", films[0], "-frames:v", "1", out / f"{name}.png")
                show(name, out / f"{name}.png", out)
        if speech:
            v = step("a voice speaks", lambda: finish(b, b.tool("make_voice", text="Good morning. The river was quiet, and the boats came home.")))
            if v:
                mid = (v.get("media") or v) if isinstance(v, dict) else {}
                mid = mid["id"] if isinstance(mid, dict) else mid[0]["id"] if isinstance(mid, list) else mid
                t = step("the voice is written down", lambda: finish(b, b.tool("transcript", media=mid, language="en")))
                say("river" in json.dumps(t).lower() and "boats" in json.dumps(t).lower(), "the words are right", json.dumps(t)[:300])
    finally:
        b.p.stdin.close()
        try:
            b.p.wait(20)
        except subprocess.TimeoutExpired:
            b.p.kill()
        stop(port)
        time.sleep(4)
        left = programs_left(str(ROOT))
        say(not left, "nothing keeps running after the studio was stopped", " | ".join(left))
        log = ROOT / "logs" / "studio.log"
        if bad and log.is_file():
            print(log.read_text(encoding="utf-8", errors="replace")[-6000:])
        shutil.rmtree(out, ignore_errors=True)
        shutil.rmtree(films_at, ignore_errors=True)
        print(f"{time.time() - took:.0f} s")


def finish(b: Bridge, r):
    while isinstance(r, dict) and r.get("job") and not r.get("done") and r.get("state") not in ("done", "failed"):
        n = b.tool("wait_for", job=r["job"])
        if not (isinstance(n, dict) and n.get("job")):
            return n
        r = n
    return r


def stop(port: int) -> None:
    """The way a terminal window or the system stops it."""
    import psutil
    for c in psutil.process_iter(["cmdline"]):
        try:
            a = c.info["cmdline"] or []
        except (psutil.Error, TypeError):
            continue
        if "fulato_studio" in a and str(port) in a:
            try:
                c.terminate()
            except psutil.Error:
                pass


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--speech", action="store_true")
    a = ap.parse_args()
    go(a.speech)
    sys.exit(f"{len(bad)} wrong: {'; '.join(bad)}" if bad else 0)
