"""What the studio started ends with it, also when the studio is ended by force."""
import subprocess
import sys
import time
import unittest
from pathlib import Path

import psutil

from fulato_studio import studio

ROOT = Path(__file__).resolve().parent.parent
STUDIO = """
import subprocess, sys
from fulato_studio import sandbox
more = {} if sys.platform == "win32" else {"start_new_session": True}
sleep = [sys.executable, "-c", "import time; time.sleep(120)"]
nest = [sys.executable, "-c", "import subprocess, sys, time; print(subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(120)']).pid, flush=True); time.sleep(120)"]
a = subprocess.Popen(sleep)
b = subprocess.Popen(nest, stdout=subprocess.PIPE, text=True, **more)
print(sandbox.end_with_us(a), sandbox.end_with_us(b), a.pid, b.pid, b.stdout.readline().strip(), flush=True)
sys.stdin.readline()
"""


def lives(x) -> bool:
    try:
        return x.is_running() and x.status() != psutil.STATUS_ZOMBIE
    except psutil.NoSuchProcess:
        return False
    except psutil.AccessDenied:  # Windows says this about a program that is just ending
        return psutil.pid_exists(x.pid)


class Ends(unittest.TestCase):
    def test_ended_by_force(self):
        other = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(120)"], creationflags=studio.NO_WINDOW)  # not ours to end
        self.addCleanup(other.wait)
        self.addCleanup(other.kill)
        p = subprocess.Popen([sys.executable, "-c", STUDIO], cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, creationflags=studio.NO_WINDOW)
        self.addCleanup(p.stdout.close)
        self.addCleanup(p.stdin.close)
        tied, tied2, *ids = p.stdout.readline().split()
        self.assertEqual((tied, tied2), ("True", "True"))
        ids = [int(x) for x in ids]
        if sys.platform == "win32":
            ids.pop()  # started before the tie, which only counts from then on
        all_ = [psutil.Process(i) for i in ids] + psutil.Process(p.pid).children(recursive=True)
        self.assertTrue(all(x.is_running() for x in all_))
        for x in [psutil.Process(p.pid), *psutil.Process(p.pid).children()] if sys.platform == "win32" else [p]:  # python.exe of a virtual environment only starts the real one
            if sys.platform != "win32" or x.pid not in ids:
                x.kill()
        p.wait()
        end = time.time() + 20
        while (left := [x for x in all_ if lives(x)]) and time.time() < end:
            time.sleep(0.1)
        self.assertEqual(left, [])
        self.assertIsNone(other.poll())


if __name__ == "__main__":
    unittest.main()
