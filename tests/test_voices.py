"""The speaking voices load the first time somebody needs them, are checked, and the setup knows the same files."""
import functools
import hashlib
import http.server
import shutil
import tempfile
import threading
import unittest
from pathlib import Path
from unittest import mock

from fulato_studio import voices


class Voices(unittest.TestCase):
    def setUp(self):
        self.d = Path(tempfile.mkdtemp(prefix="fulato-voices-"))
        self.addCleanup(shutil.rmtree, self.d, True)
        web = self.d / "web"
        web.mkdir()
        a, b = b"a" * 3_000_000, b"b" * 10
        (web / "one.onnx").write_bytes(a)
        (web / "two.bin").write_bytes(b)

        class Quiet(http.server.SimpleHTTPRequestHandler):
            def log_message(self, *_): ...
        s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(web)))
        threading.Thread(target=s.serve_forever, daemon=True).start()
        self.addCleanup(s.shutdown)
        self.files = [("one.onnx", len(a), hashlib.sha256(a).hexdigest()), ("two.bin", len(b), hashlib.sha256(b).hexdigest())]
        for m in (mock.patch.object(voices, "FROM", f"http://127.0.0.1:{s.server_port}"), mock.patch.object(voices, "FILES", self.files)):
            m.start()
            self.addCleanup(m.stop)

    def test_they_load_once(self):
        at = self.d / "voices"
        self.assertFalse(voices.ready(at))
        self.assertEqual(voices.need(at, 20), "")
        self.assertEqual((voices.state["done"], sorted(p.name for p in at.iterdir())), (3_000_010, ["one.onnx", "two.bin"]))
        with mock.patch.object(voices, "FROM", "http://127.0.0.1:1"):
            self.assertEqual(voices.need(at), "")

    def test_a_wrong_file_is_not_used(self):
        at = self.d / "voices"
        with mock.patch.object(voices, "FILES", [self.files[0], ("two.bin", 10, "0" * 64)]):
            self.assertIn("checksum", voices.need(at, 20))
        self.assertEqual([p.name for p in at.iterdir()], ["one.onnx"])

    def test_no_internet_says_so(self):
        with mock.patch.object(voices, "FROM", "http://127.0.0.1:1"):
            self.assertIn("internet", voices.need(self.d / "voices", 20))

    def test_a_long_download_answers_in_between(self):
        with mock.patch.object(voices, "_load", lambda d: None):
            self.assertIn("Try again in a minute", voices.need(self.d / "voices", 0.05))
        voices.state["downloading"] = False
        voices._free.set()


if __name__ == "__main__":
    unittest.main()
