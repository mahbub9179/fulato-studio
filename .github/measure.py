import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import psutil

lane, end, bad = int(sys.argv[1]), time.time() + 25 * 60, 0
if lane % 2 == 0:  # every other lane with the Chrome of the computer
    os.environ["FULATO_BROWSER"] = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
n = 0
while time.time() < end and bad < 2:
    n += 1
    for t in ("Long.test_a_card_that_gives_up", "Long.test_goes_on_where_it_was", "NothingWaitsForEver"):
        d = Path(tempfile.mkdtemp())
        s = time.time()
        with open(d / "out.log", "w") as o:
            p = subprocess.Popen([sys.executable, "-m", "unittest", "-v", f"tests.test_encoders.{t}"], stdout=o, stderr=o, env={**os.environ, "STAND": str(d)})
            try:
                code = p.wait(330)
            except subprocess.TimeoutExpired:
                code = "STANDS STILL"
        print(n, t, code, round(time.time() - s, 1), "s", flush=True)
        if code == 0:
            continue
        bad += 1
        if code != 1:
            for q in [psutil.Process(p.pid), *psutil.Process(p.pid).children(recursive=True)]:
                try:
                    print("  ", q.pid, q.ppid(), q.name(), round(time.time() - q.create_time()), "s", q.cpu_times().user, " ".join(q.cmdline())[:700])
                except psutil.Error:
                    pass
        print((d / "out.log").read_text("utf-8", "replace")[-5000:])
        for f in d.glob("*.txt"):
            x = f.read_text("utf-8", "replace")
            print("==", f.name, x[-7000:])
        for q in psutil.Process(p.pid).children(recursive=True) if p.poll() is None else []:
            q.kill()
        p.kill()
sys.exit(bool(bad))
