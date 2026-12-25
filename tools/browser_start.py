"""How long the browser that draws the films needs to start and to give its first picture, with different switches. For looking into a slow computer."""
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from fulato_studio.engine import browser  # noqa: E402

real, extra = subprocess.Popen, ([], [])


def start(cmd, *a, **k):
    if "about:blank" in cmd:
        cmd = [x for x in cmd if not any(x.startswith(y) for y in extra[1])]
        cmd[-1:-1] = extra[0]
    return real(cmd, *a, **k)


subprocess.Popen = start
page = "data:text/html,<body style='background:linear-gradient(red,blue);filter:blur(2px)'>Hello"
for name, more, less, gpu in (("as it is", [], [], True), ("once more", [], [], True), ("own key store", ["--use-mock-keychain", "--password-store=basic"], [], True),
                              ("no angle", [], ["--use-angle"], True), ("software", [], [], False), ("software, own key store", ["--use-mock-keychain"], [], False)):
    extra = (more, less)
    t, took = time.time(), []
    try:
        with browser.Browser(gpu) as b:
            took.append(("start", time.time() - t))
            p = browser.Page(b, 1280, 720)
            took.append(("tab", time.time() - t))
            p.open(page)
            took.append(("page", time.time() - t))
            p.shot()
            took.append(("picture", time.time() - t))
            p.shot()
            took.append(("second", time.time() - t))
            said = (b.dir / "stderr.log").read_text(encoding="utf-8", errors="ignore").strip()[-600:]
        took.append(("closed", time.time() - t))
    except Exception as e:
        said = f"{type(e).__name__}: {e}"
    print(f"{name:26}", "  ".join(f"{k} {v:.2f}" for k, v in took), flush=True)
    print("   ", said.replace("\n", "\n    "), flush=True)
