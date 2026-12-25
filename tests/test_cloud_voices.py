"""Voices of the person's own ElevenLabs or OpenAI account. A small server on this computer plays the service: no key and no internet is needed."""
import base64
import json
import math
import re
import struct
import subprocess
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock

from fulato_studio import cloud_voices as cv
from fulato_studio import secure, studio, studio_kit

KEY = "sk_" + "a1b2c3d4" * 5
TONE = b"".join(struct.pack("<h", int(9000 * math.sin(i / 8))) for i in range(24000))


class Eleven(BaseHTTPRequestHandler):
    asked, refuse, mp3 = [], {}, b""

    def log_message(self, *a):
        pass

    def _send(self, code, body, kind="application/json"):
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.headers.get("xi-api-key") != KEY:
            return self._send(401, json.dumps({"detail": "bad key " + str(self.headers.get("xi-api-key"))}).encode())
        more = "next_page_token" not in self.path
        self._send(200, json.dumps({"voices": [{"voice_id": "voice" + "12"[not more], "name": "Rina" if more else "Omar", "labels": {"language": "bn" if more else "ur", "gender": "female"}}], "has_more": more, "next_page_token": "p2"}).encode())

    def do_POST(self):
        b = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        Eleven.asked.append((self.path, b))
        if b["model_id"] in Eleven.refuse:
            return self._send(*Eleven.refuse[b["model_id"]])
        self._send(200, Eleven.mp3, "audio/mpeg")


def openai_server(wrong: int):
    """Says other words than it was given for the first `wrong` answers."""
    from websockets.sync.server import serve
    left = [wrong]
    seen = []

    def talk(ws):
        seen.append(ws.request.headers.get("Authorization"))
        for m in ws:
            e = json.loads(m)
            seen.append(e)
            if e["type"] != "response.create":
                continue
            text = e["response"]["input"][0]["content"][0]["text"].strip("-\n")
            if left[0]:
                left[0] -= 1
                text = "Sure, here is something else entirely that nobody asked for."
            ws.send(json.dumps({"type": "response.output_audio_transcript.delta", "delta": text}))
            ws.send(json.dumps({"type": "response.output_audio.delta", "delta": base64.b64encode(TONE).decode()}))
            ws.send(json.dumps({"type": "response.done", "response": {"status": "completed"}}))
    s = serve(talk, "127.0.0.1", 0)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s, seen


def seconds(p: Path) -> float:
    return float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(p)], capture_output=True, text=True).stdout)


class CloudVoices(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)
        Eleven.asked, Eleven.refuse = [], {}
        if not Eleven.mp3:
            Eleven.mp3 = subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "sine=300:duration=2", "-f", "mp3", "pipe:1"], capture_output=True).stdout
        self.srv = ThreadingHTTPServer(("127.0.0.1", 0), Eleven)
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.addCleanup(self.srv.server_close)
        self.addCleanup(self.srv.shutdown)
        self.addCleanup(self.tmp.cleanup)
        for p in (mock.patch.object(studio_kit, "ROOT", self.dir), mock.patch.object(studio_kit, "_conf_file", lambda uid: self.dir / f"{uid}.json"),
                  mock.patch.dict(cv.BASE, {"eleven": f"http://127.0.0.1:{self.srv.server_port}"})):
            p.start()
            self.addCleanup(p.stop)
        cv._seen.clear()

    def test_a_key_is_checked_sealed_and_never_shown(self):
        with self.assertRaises(studio.Problem) as e:
            cv.keep("u", "eleven", "sk_" + "f" * 30)
        self.assertNotIn("ffff", str(e.exception))
        self.assertFalse(cv.state("u")["l"][0]["ready"])
        s = cv.keep("u", "eleven", KEY)
        self.assertTrue(s["l"][0]["ready"])
        self.assertNotIn(KEY, json.dumps(s))
        kept = (self.dir / "u.json").read_text(encoding="utf-8")
        if secure.seal("probe").startswith(secure.SEALED):  # a Linux computer without a keychain cannot seal
            self.assertNotIn(KEY, kept)
        self.assertEqual([v["id"] for v in cv.voices("u")], ["eleven:voice1", "eleven:voice2"])
        self.assertIn("bn", cv.voices("u")[0]["name"])
        self.assertEqual(cv.voices("somebody else"), [])
        cv.keep("u", "eleven", "", ai=False)
        self.assertEqual((len(cv.voices("u")), len(cv.voices("u", ai=True))), (2, 0))
        cv.keep("u", "eleven", "")
        self.assertEqual(cv.voices("u"), [])

    def test_eleven_speaks_and_takes_a_model_that_the_account_has(self):
        cv.keep("u", "eleven", KEY)
        Eleven.refuse = {"eleven_v4": (403, b'{"detail":{"message":"This model is not in your plan"}}')}
        out = self.dir / "a.m4a"
        cv.speak("u", "eleven:voice1", "\u0986\u09ae\u09be\u09b0 \u09a8\u09be\u09ae", 1, out)
        self.assertEqual([b["model_id"] for _, b in Eleven.asked], ["eleven_v4", "eleven_v3"])
        self.assertAlmostEqual(seconds(out), 2, delta=0.15)
        cv.speak("u", "eleven:voice1", "Hello", 1.6, out)
        self.assertAlmostEqual(seconds(out), 1.25, delta=0.15)
        Eleven.refuse = {"eleven_v4": (401, b'{"detail":{"status":"quota_exceeded","message":"You have 0 credits, key ' + KEY.encode() + b'"}}')}
        with self.assertRaises(studio.Problem) as e:
            cv.speak("u", "eleven:voice1", "Hello", 1, self.dir / "b.m4a")
        self.assertIn("credit", str(e.exception))
        self.assertNotIn(KEY, str(e.exception))
        self.assertFalse((self.dir / "b.m4a").exists())

    def test_no_key_or_a_strange_voice_sends_nothing(self):
        for v in ("eleven:voice1", "openai:marin"):
            with self.assertRaises(studio.Problem):
                cv.speak("u", v, "Hello", 1, self.dir / "c.m4a")
        cv.keep("u", "eleven", KEY)
        with self.assertRaises(studio.Problem):
            cv.speak("u", "eleven:../../v1/user", "Hello", 1, self.dir / "c.m4a")
        self.assertEqual(Eleven.asked, [])
        self.assertEqual(cv.split("af_heart"), ("", ""))
        self.assertEqual(cv.split("other:x"), ("", ""))

    def _openai(self, wrong):
        s, seen = openai_server(wrong)
        self.addCleanup(s.shutdown)
        studio_kit._keep("u", voice_openai=secure.seal(KEY))
        p = mock.patch.dict(cv.BASE, {"openai_live": f"ws://127.0.0.1:{s.socket.getsockname()[1]}"})
        p.start()
        self.addCleanup(p.stop)
        return seen

    def test_openai_reads_word_for_word_or_not_at_all(self):
        seen = self._openai(1)
        out = self.dir / "d.m4a"
        cv.speak("u", "openai:marin", "Hello world, this is my film.", 1, out)
        self.assertAlmostEqual(seconds(out), 1.16, delta=0.12)
        self.assertEqual(seen[0], f"Bearer {KEY}")
        self.assertEqual(sum(isinstance(e, dict) and e["type"] == "response.create" for e in seen), 2)
        self._openai(3)
        with self.assertRaises(studio.Problem):
            cv.speak("u", "openai:marin", "Hello world, this is my film.", 1, self.dir / "e.m4a")
        self.assertFalse((self.dir / "e.m4a").exists())

    def test_long_texts_are_cut_between_sentences(self):
        t = " ".join(f"This is sentence number {i}." for i in range(80))
        l = cv.parts(t)
        self.assertTrue(all(len(x) <= 600 and x.endswith(".") for x in l))
        self.assertEqual(" ".join(l), t)
        self.assertEqual(re.sub(r"\s", "", "".join(cv.parts("a" * 1500))), "a" * 1500)
        self.assertTrue(cv.same("It costs $25 in 2026!", "it costs twenty-five dollars in twenty twenty-six"))
        self.assertTrue(cv.same("Hello, world.", "Hello world"))
        self.assertTrue(cv.same("2026", "twenty twenty-six"))
        self.assertFalse(cv.same("It costs $25 in 2026!", "I am not able to tell what things cost"))
        self.assertFalse(cv.same("Hello, world.", "Of course! What do you want me to read?"))


if __name__ == "__main__":
    unittest.main()
