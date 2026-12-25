"""Every transition ends on the whole picture: what the clip looks like at the end of its transition is how it stays until its own end."""
import json
import re
import unittest
from pathlib import Path

DATA = json.loads((Path(__file__).resolve().parent.parent / "fulato_studio" / "transitions.json").read_text(encoding="utf-8"))
KINDS = {k: v for k, v in DATA.items() if not k.startswith("_")}
EDGE = [(x, y) for i in range(0, 101, 5) for x, y in ((i, 0), (i, 100), (0, i), (100, i))]
num = lambda s: float(re.match(r"\s*-?[\d.]+", s)[0])


def inside(poly, x, y):
    """The nonzero winding rule, as CSS uses it. The corners of the picture are looked at a hair inside."""
    x, y, w = min(max(x, .01), 99.99), min(max(y, .01), 99.99), 0
    for (x1, y1), (x2, y2) in zip(poly, poly[1:] + poly[:1]):
        side = (x2 - x1) * (y - y1) - (x - x1) * (y2 - y1)
        if y1 <= y < y2 and side > 0: w += 1
        elif y2 <= y < y1 and side < 0: w -= 1
    return w != 0


def hidden(shape, wide=16 / 9):
    """The places on the edge of the picture that a clip-path cuts away."""
    kind, body = re.fullmatch(r"(\w+)\((.*)\)", shape).groups()
    if kind == "inset":
        return [body] if any(num(v) > 0 for v in body.split("round")[0].split()) else []
    if kind == "polygon":
        poly = [tuple(num(v) for v in p.split()) for p in body.split(",")]
        return [p for p in EDGE if not inside(poly, *p)]
    size, _, at = body.partition(" at ")
    cx, cy = [num(v) for v in at.split()] if at else (50, 50)
    if kind == "ellipse":
        rx, ry = [num(v) for v in size.split()]
        return [(x, y) for x, y in EDGE if ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 > 1]
    r = num(size) * ((wide ** 2 + 1) / 2) ** .5  # a circle: in parts of the diagonal
    return [(x, y) for x, y in EDGE if ((x - cx) * wide) ** 2 + (y - cy) ** 2 > r * r]


class Transitions(unittest.TestCase):
    def test_the_end_shows_the_whole_picture(self):
        seen = 0
        for k, v in KINDS.items():
            shape = (v.get("to") or {}).get("clipPath")
            if not shape or shape == "none": continue
            seen += 1
            with self.subTest(k):
                for wide in (16 / 9, 9 / 16, 1): self.assertEqual(hidden(shape, wide), [])
        self.assertGreater(seen, 60)

    def test_the_end_is_at_rest(self):
        rest = {"xPercent": 0, "yPercent": 0, "x": 0, "y": 0, "rotation": 0, "rotationX": 0, "rotationY": 0, "skewX": 0, "skewY": 0, "scale": 1, "scaleX": 1, "scaleY": 1, "opacity": 1}
        for k, v in KINDS.items():
            for p, x in (v.get("to") or {}).items():
                if p in rest:
                    with self.subTest(k, p=p): self.assertEqual(x % 360 if p.startswith("rotation") else x, rest[p])


if __name__ == "__main__":
    unittest.main()
