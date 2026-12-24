"""Where an export goes and what it is called, and slider values beyond their ends."""
import os
import tempfile
import unittest
from pathlib import Path

from fulato_studio import ai_edit, ai_tools, studio


class Names(unittest.TestCase):
    def test_a_media_extension_is_taken_off(self):
        for name, want in {"video.mp4": "video", "video.MP4": "video", "a.mp4.mov": "a", "Trip v1.5": "Trip v1.5", "Dr. Who": "Dr. Who", "film": "film", ".mp4": ".mp4", "song.wav ": "song"}.items():
            self.assertEqual(studio.bare_name(name), want)


class Folder(unittest.TestCase):
    def test_a_folder_of_the_person(self):
        with tempfile.TemporaryDirectory(dir=Path.home()) as d:
            new = Path(d) / "Films" / "2026"
            self.assertEqual(studio.out_folder(f'"{new}"'), new.resolve())
            self.assertTrue(new.is_dir())

    def test_no_folder_of_the_system(self):
        bad = ["", "Videos", "../x", str(Path(Path.home().anchor)), str(studio.ROOT / "app"), str(studio.HOME / "x"), str(Path.home() / ".ssh"), "\\\\server\\share", "//server/share"]
        bad += [os.environ[k] + "\\x" for k in ("SystemRoot", "ProgramFiles", "APPDATA", "LOCALAPPDATA")] if os.name == "nt" else ["/etc/x", "/usr/local/x"]
        for p in bad:
            with self.assertRaises(studio.Problem, msg=p):
                studio.out_folder(p)

    def test_only_an_app_on_this_computer_chooses(self):
        with self.assertRaises(ai_tools.Problem):
            ai_tools._export(None, {"project": "abcdef", "output_dir": str(Path.home())}, {"app": "x", "where": "With a key"})


class Sliders(unittest.TestCase):
    def test_a_value_too_far_is_said(self):
        got = ai_edit.outside([{"op": "set", "ids": "clips", "adjust": {"exposure": 1.5, "contrast": 1.5}, "speed": 9}, {"op": "add_text", "size": 900}])
        self.assertEqual(got, ["Step 1: contrast 1.5 is outside -1 to 1, 1 was used.", "Step 1: speed 9 is outside 0.25 to 4, 4 was used."])

    def test_the_description_names_every_end(self):
        text = ai_tools.NAMES["edit_project"]["description"]
        self.assertIn("exposure -2 to 2", text)
        for k in studio.ADJUST:
            self.assertRegex(text, rf"{k} -\d to \d")


if __name__ == "__main__":
    unittest.main()
