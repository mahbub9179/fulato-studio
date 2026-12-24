"""The studio sends no usage statistics, and neither do the libraries in it."""
import subprocess
import sys
import unittest

from fulato_studio import quiet, studio
from fulato_studio.studio_fix import MP_DIR

FACE = MP_DIR / "blaze_face_short_range.tflite"
LOOK = """
import sys, threading, time
import fulato_studio
import mediapipe as mp, numpy as np, psutil
from mediapipe.tasks import python as t
from mediapipe.tasks.python import vision
seen, me = set(), psutil.Process()
def look():
    while True:
        seen.update(c.raddr.ip for c in me.net_connections() if c.raddr)
        time.sleep(.01)
threading.Thread(target=look, daemon=True).start()
d = vision.FaceDetector.create_from_options(vision.FaceDetectorOptions(base_options=t.BaseOptions(model_asset_path=sys.argv[1])))
d.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.zeros((256, 256, 3), np.uint8)))
d.close()
time.sleep(3)
print("SEEN", *sorted(seen - {"127.0.0.1", "::1"}))
"""


class Quiet(unittest.TestCase):
    @unittest.skipUnless(sys.platform == "win32" and FACE.is_file(), "Windows with the face model only")
    def test_finding_a_face_tells_nobody(self):
        self.assertTrue(quiet.hush())
        r = subprocess.run([sys.executable, "-c", LOOK, str(FACE)], cwd=studio.ROOT, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=60, creationflags=studio.NO_WINDOW)
        self.assertIn("SEEN", r.stdout, r.stderr[-400:])
        self.assertEqual(r.stdout.split("SEEN")[1].split(), [])


if __name__ == "__main__":
    unittest.main()
