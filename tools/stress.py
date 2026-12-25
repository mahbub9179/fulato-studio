"""Draws many short films and tells how often a page gives no picture. For a short time only."""
import shutil
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from fulato_studio.engine import browser, render  # noqa: E402
from tests.test_cli import PAGE  # noqa: E402

tabs, render.SHARE, secs = int(sys.argv[1]), int(sys.argv[2]), float(sys.argv[3])
call, hung = browser.Page.call, []


def patient(self, method, params=None, timeout=60):
    if method != "Page.captureScreenshot":
        return call(self, method, params, timeout)
    for i in range(4):
        t = time.time()
        try:
            got = call(self, method, params, 8)
            if i:
                hung.append(f"film {n}: answered at try {i + 1} after {time.time() - t:.2f} s")
            return got
        except browser.BrowserError as e:
            hung.append(f"film {n}: {str(e)[:80]} try {i + 1}, browser alive: {self.b.proc.poll() is None}, other calls: " + str(call(self, "Runtime.evaluate", {"expression": "document.visibilityState", "returnByValue": True}, 5)["result"].get("value")))
    log = (self.b.dir / "stderr.log").read_text(errors="ignore")[-900:]
    hung.append("browser said: " + " / ".join(log.split("\n")[-6:]))
    raise browser.BrowserError("no picture after 4 tries")


browser.Page.call = patient
d = Path(tempfile.mkdtemp(prefix="fulato-stress-"))
(d / "s").mkdir()
(d / "s/index.html").write_text(PAGE, encoding="utf-8")
n = bad = 0
worst, end = 0.0, time.time() + secs
while time.time() < end:
    n, t = n + 1, time.time()
    try:
        render.Job(d / "s", d / f"{n}.mp4", tabs=tabs, quality="draft").run()
    except BaseException as e:
        bad += 1
        hung.append(f"film {n}: {type(e).__name__} {str(e)[:100]}")
    worst = max(worst, time.time() - t)
print("\n".join(hung[:20]))
print(f"tabs={tabs} share={render.SHARE}: {n} films, {bad} bad, {len(hung)} lines, slowest {worst:.1f} s")
browser.close_all()
shutil.rmtree(d, ignore_errors=True)
