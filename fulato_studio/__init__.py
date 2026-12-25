"""Fulato Studio: the open-source AI video editor."""
VERSION = "1.2.0"

import os  # noqa: E402
import sys  # noqa: E402

FULL = "/opt/homebrew/opt/ffmpeg-full/bin"  # Homebrew keeps the complete FFmpeg out of the PATH; the small one can't read the colors of HDR footage
if sys.platform == "darwin" and os.path.isdir(FULL) and FULL not in os.environ.get("PATH", ""):
    os.environ["PATH"] = FULL + os.pathsep + os.environ.get("PATH", "")

from . import quiet  # noqa: E402

quiet.hush()
