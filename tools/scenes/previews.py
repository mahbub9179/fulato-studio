"""Draws the small moving preview of every ready block again (fulato_studio/blocks/see). Run it after changing a block:
python tools/scenes/previews.py [names…]"""
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from fulato_studio import blocks, scenes  # noqa: E402
from fulato_studio.engine import stills  # noqa: E402

W, H, FPS = 400, 224, 15
OUT = blocks.HERE / "see"


def draw(b: dict) -> str:
    with tempfile.TemporaryDirectory() as t:
        d = Path(t)
        (d / "compositions").mkdir()
        (d / f"compositions/{b['name']}.html").write_text(blocks.page(b["name"]), encoding="utf-8")
        (d / "index.html").write_text(scenes._shell(1920, 1080, b["seconds"], 30, scenes._mount(b["name"], f"compositions/{b['name']}.html", 1920, 1080, 0, b["seconds"], None)), encoding="utf-8")
        scenes._tidy(d)
        n = round(min(b["seconds"], 6) * FPS)
        got, said = stills.stills(d, [i / FPS for i in range(n)], W, 2)
    if said:
        return f"{b['name']}: {said[0][:200]}"
    back = Image.new("RGBA", (W, H))
    for y in range(H):  # what lies over a film is shown on a plain sky
        back.paste((70 + y // 6, 92 + y // 5, 122 + y // 8, 255), (0, y, W, y + 1))
    p = subprocess.Popen(["ffmpeg", "-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-", "-c:v", "libvpx-vp9", "-crf", "34", "-b:v", "0", "-g", "240", "-row-mt", "1", "-pix_fmt", "yuv420p", "-an",
                          str(OUT / f"{b['name']}.webm")], stdin=subprocess.PIPE)
    for _, im in got:
        im = im.convert("RGBA").resize((W, H))
        p.stdin.write((Image.alpha_composite(back, im) if b["over"] else im).convert("RGB").tobytes())
    p.stdin.close()
    p.wait()
    return ""


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    l = [b for b in blocks.everything().values() if not sys.argv[1:] or b["name"] in sys.argv[1:]]
    with ThreadPoolExecutor(4) as pool:
        print("\n".join(x for x in pool.map(draw, l) if x) or f"{len(l)} previews")
    stills.close()
