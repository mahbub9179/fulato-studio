"""Shares the test files between several computers: `part.py 2 4` prints what the second of four runs. `part.py 1 1 "test_a test_b"` only these."""
import sys
from pathlib import Path

LONG = {"test_stress": 290, "test_browsers": 250, "test_engine": 190, "test_editor_page": 115, "test_scene_layers": 81, "test_keys": 70, "test_code_page": 61,
        "test_tables": 61, "test_encoders": 60, "test_beatcut": 47, "test_camera": 43, "test_cli": 41, "test_viewer": 33, "test_lint": 27}  # seconds; the others are short


def parts(n: int, only: str = "") -> list[list[str]]:
    names = only.split() or [f.stem for f in (Path(__file__).parents[1] / "tests").glob("test_*.py")]
    out: list[list[str]] = [[] for _ in range(n)]
    for f in sorted(names, key=lambda f: (-LONG.get(f, 6), f)):
        min(out, key=lambda p: sum(LONG.get(x, 6) for x in p)).append(f)
    return out


if __name__ == "__main__":
    print(" ".join(sorted(parts(int(sys.argv[2]), " ".join(sys.argv[3:]))[int(sys.argv[1]) - 1])))
