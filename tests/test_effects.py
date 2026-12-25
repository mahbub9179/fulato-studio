"""The clip effects: what they are made of is known to the editor and to the export, and every drawing in them can be read."""
import json
import re
import unittest
import xml.dom.minidom as xml
from pathlib import Path
from urllib.parse import unquote

DATA = json.loads((Path(__file__).resolve().parent.parent / "fulato_studio" / "effects.json").read_text(encoding="utf-8"))
FX = {k: v for k, v in DATA.items() if not k.startswith("_")}


class Effects(unittest.TestCase):
    def test_every_effect_is_whole(self):
        filters = set(re.findall(r'<filter id="([^"]+)"', DATA["_svg"]))
        xml.parseString(f"<svg>{DATA['_svg']}</svg>")
        for k, v in FX.items():
            with self.subTest(k):
                self.assertLessEqual(set(v), {"name", "cat", "f", "svg", "ov", "loop", "fs", "body"})
                self.assertTrue(v.get("svg") is None or v["svg"] in filters)
                self.assertTrue(any(v.get(x) for x in ("f", "svg", "ov", "loop", "fs")))
                for o in v.get("ov", []):
                    self.assertLessEqual(set(o), {"bg", "o", "size", "blend", "bf", "mask", "loop"})
                    self.assertNotIn('"', o["bg"])  # it stands in a style="..."
                    for uri in re.findall(r"url\('data:image/svg\+xml,([^']*)'\)", o["bg"]):
                        xml.parseString(unquote(uri))
                    if o.get("size"):  # the mask covers the whole picture once, the tiles repeat: a dot in the mask would hide nearly all of them
                        self.assertNotRegex(o.get("mask", ""), r"radial-gradient\(circle, #000 0 \{\d+\}")
                    a, b = (o.get("loop") or {}).get("bgp", ("", ""))
                    self.assertEqual(re.sub(r"-?[\d.]+", "", a), re.sub(r"-?[\d.]+", "", b))  # the editor moves number by number

    def test_waves_do_not_depend_on_the_picture_size(self):
        """Noise is counted in pixels: it looked like grain at full size. The wave effects are made of stripes."""
        for f in ("fx-wavy", "fx-ripple", "fx-heat", "fx-melt"):
            self.assertNotIn("feTurbulence", re.search(rf'<filter id="{f}".*?</filter>', DATA["_svg"])[0])


if __name__ == "__main__":
    unittest.main()
