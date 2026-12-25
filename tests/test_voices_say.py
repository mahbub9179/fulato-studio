"""The voices of the studio: each text gets a voice that speaks its language, and nothing is offered that cannot work."""
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import numpy as np

from fulato_studio import studio, studio_tools
from fulato_studio.say_lang import guess

SAID = {
    "en": ["Hello, this is our trip.", "Fulato Studio", "Subscribe!", ""],
    "es": ["Hola, hoy vamos a la montaña con mis amigos.", "Muy bien, gracias por ver"],
    "fr": ["Bonjour, aujourd'hui nous allons à la plage.", "C'est le début d'un long voyage."],
    "it": ["Ciao, oggi andiamo al mare con gli amici.", "L'inizio della giornata è bello"],
    "pt": ["Olá, hoje vamos à praia com os amigos.", "Obrigado por assistir, até mais"],
    "de": ["Hallo, heute gehen wir an den Strand."], "tr": ["Bugün plaja gidiyoruz, çok güzel."],
    "hi": ["\u0928\u092e\u0938\u094d\u0924\u0947"], "bn": ["\u0986\u09ae\u09b0\u09be"], "ru": ["\u0421\u0435\u0433\u043e\u0434\u043d\u044f"],
}


class Kokoro:
    def __init__(self):
        self.asked = []

    def create(self, text, voice, speed, lang):
        self.asked.append((voice, lang, speed))
        return np.sin(np.arange(24000) / 9).astype(np.float32) * 0.4, 24000


class Speaker:
    def __init__(self):
        self.k = Kokoro()

    def _load_kokoro(self):
        return self.k

    def _master(self, wav):
        return wav


class Say(unittest.TestCase):
    def test_language_of_a_text(self):
        for code, texts in SAID.items():
            for x in texts:
                self.assertEqual(guess(x), code, x)

    def test_every_offered_voice_exists(self):
        self.assertNotIn("clone", studio_tools.VOICES)  # needs a model that does not come with the studio
        for k, (name, voice, lang) in studio_tools.VOICES.items():
            self.assertTrue(name and (voice and lang or k in ("auto", "bn")), k)

    def test_auto_takes_the_voice_of_the_language(self):
        with tempfile.TemporaryDirectory() as d:
            sp = Speaker()
            with mock.patch.object(studio_tools, "OUT", Path(d)), mock.patch.object(studio_tools, "_speak_engine", lambda: sp), \
                    mock.patch.object(studio, "add_media", lambda f, uid: {"id": "x", "path": str(f)}), mock.patch.object(studio, "by_ai", lambda m, k: m):
                for code in ("en", "es", "fr", "it", "pt", "hi", "bn"):
                    m = studio_tools.speak(SAID[code][0], "auto", "", 1.25, "owner", True)
                    self.assertGreater(Path(m["path"]).stat().st_size, 1000, code)
                    voice, lang, speed = sp.k.asked[-1]
                    self.assertEqual((voice, lang), ("hf_alpha", "bn") if code == "bn" else (studio_tools.DUB[code][0], studio_tools.DUB[code][2]))
                    self.assertEqual(speed, 1 if code == "bn" else 1.25, code)
                n = len(sp.k.asked)
                with self.assertRaisesRegex(studio.Problem, "do not speak German"):
                    studio_tools.speak(SAID["de"][0], "auto", "", 1, "owner", True)
                self.assertEqual(len(sp.k.asked), n)


if __name__ == "__main__":
    unittest.main()
