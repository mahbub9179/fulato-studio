"""Makes the .ico of the installer from the picture of the page: icon.py OUT.ico   (needs Pillow)"""
import sys
from pathlib import Path

from PIL import Image

Image.open(Path(__file__).resolve().parents[2] / "app" / "public" / "icon.png").save(sys.argv[1], sizes=[(s, s) for s in (16, 24, 32, 48, 64, 128, 256)])
