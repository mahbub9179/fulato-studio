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


class Bengali(unittest.TestCase):
    def test_without_its_own_voice_a_kokoro_voice_reads_it(self):
        import threading
        from unittest import mock
        import numpy as np
        from fulato_studio import voice_out
        sp = voice_out.Speaker.__new__(voice_out.Speaker)
        sp.cfg, sp.bn, sp.bn_error, sp.bn_ready, sp._online_down_until = {"tts": {"en": {}, "bn": {}}}, None, "not here", threading.Event(), 0.0
        sp.bn_ready.set()
        kokoro = mock.Mock()
        kokoro.create.return_value = (np.zeros(2400), 24000)
        with mock.patch.object(sp, "_load_kokoro", return_value=kokoro):
            sp._synth_raw("\u0986\u099c \u0986\u09ae\u09b0\u09be", False)
        self.assertEqual(kokoro.create.call_args.kwargs["lang"], "bn")


if __name__ == "__main__":
    unittest.main()
