"""Draws many short films and tells how often a page gives no picture, and whether the film is made all the same. For a short time only."""
import shutil
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from fulato_studio.engine import browser, render  # noqa: E402
from tests.test_cli import PAGE  # noqa: E402

tabs, render.SHARE, secs = int(sys.argv[1]), int(sys.argv[2]), float(sys.argv[3])
d = Path(tempfile.mkdtemp(prefix="fulato-stress-"))
(d / "s").mkdir()
(d / "s/index.html").write_text(PAGE, encoding="utf-8")
n, bad, again, worst, said, end = 0, 0, 0, 0.0, [], time.time() + secs
while time.time() < end:
    n, t = n + 1, time.time()
    job = render.Job(d / "s", d / f"{n}.mp4", tabs=tabs, quality="draft")
    try:
        job.run()
    except BaseException as e:
        bad += 1
        said.append(f"film {n}: {type(e).__name__} {str(e)[:200]}")
    if job.again:
        again += 1
        said.append(f"film {n}: opened again, {time.time() - t:.1f} s, {(d / f'{n}.mp4').is_file()}")
    worst = max(worst, time.time() - t)
print("\n".join(said[:20]))
print(f"tabs={tabs} share={render.SHARE}: {n} films, {bad} bad, {again} opened again, slowest {worst:.1f} s, still open {len([b for b in browser._all if b.proc.poll() is None])}")
browser.close_all()
shutil.rmtree(d, ignore_errors=True)
