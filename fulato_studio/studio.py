"""Video Studio editor: projects edited by hand on a timeline, exported with HyperFrames.

A project is JSON in data/studio/projects: one main video track (clips play one after another), text items and
audio items placed on the timeline. Export writes a HyperFrames composition (HTML: <video>, <audio>, text with GSAP
animations) and renders it locally with `hyperframes render` (Chrome + ffmpeg on this PC, GPU encoding).
Source files are never changed: they are linked (or copied) into the render folder, and every export is a new file
in Videos\\Edited.
"""
from __future__ import annotations

import atexit
import html
import json
import logging
import math
import os
import re
import secrets
import shutil
import subprocess
import sys
import threading
import time
import unicodedata
import urllib.parse
from pathlib import Path

from . import studio_deliver, studio_fast, studio_gfx, studio_load, studio_mix
from .config import DATA as HOME
from .config import ROOT

DATA = HOME / "studio"
DERIVED = DATA / "derived"  # reversed / stabilised copies and still frames
KEYED = DATA / "keyed"  # green-screen versions of overlay videos, made once
PROJECTS = DATA / "projects"
RENDERS = DATA / "render"
HISTORY = DATA / "history"  # earlier versions of each project, taken from the autosaves
HISTORY_GAP = 120  # seconds between two kept versions while editing
HISTORY_KEEP = 40
TRASH_DAYS = 30  # a project in the trash is deleted for good after this many days
TEMPLATES = Path(__file__).with_name("studio_templates.json")
TPL_DIR = DATA / "templates"  # the generated template backgrounds
PROXIES = DATA / "proxies"  # small copies of big videos (over 1920 px), for smooth editing; export always uses the original
THUMBS = DATA / "thumbs"
MEDIA = DATA / "media.json"
OUT_DIR = Path(os.environ.get("FULATO_STUDIO_OUT") or Path.home() / "Videos" / "Edited")
HF_DIR = ROOT / "tools" / "hyperframes"
HF_BIN = HF_DIR / "node_modules" / "hyperframes" / "bin" / "hyperframes.mjs"
HF_CMD = [shutil.which("node") or "node", str(HF_BIN)]  # started directly: through the .cmd file, Windows would read a “&” in a file name as a second command
GSAP = HF_DIR / "node_modules" / "gsap" / "dist" / "gsap.min.js"
NO_WINDOW = 0x08000000 if os.name == "nt" else 0

VIDEO_EXT = {".mp4", ".mov", ".m4v", ".mkv", ".webm", ".avi"}
AUDIO_EXT = {".mp3", ".m4a", ".wav", ".aac", ".ogg", ".flac", ".opus"}
IMAGE_EXT = {".jpg", ".jpeg", ".png", ".webp", ".gif"}
SIZES = {"9:16": (1080, 1920), "16:9": (1920, 1080), "1:1": (1080, 1080), "4:5": (1080, 1350)}
FONTS = {"sans": "'Segoe UI', 'Nirmala UI', Arial, sans-serif", "bold": "'Arial Black', 'Segoe UI', 'Nirmala UI', sans-serif",
         "serif": "Georgia, 'Times New Roman', 'Nirmala UI', serif", "mono": "Consolas, 'Courier New', monospace",
         "bangla": "'Nirmala UI', 'Vrinda', 'Segoe UI', sans-serif"}


def _font_faces() -> str:
    """The renderer swaps system fonts for look-alikes (Segoe UI becomes Roboto) unless the page declares them itself. Declared
    here from the fonts of this PC, so an exported text has the same letters as the preview and nothing is asked from the internet."""
    out = []
    for fam, faces in {"Segoe UI": {300: "Light", 400: "", 600: "Semibold", 700: "Bold", 900: "Black"}, "Nirmala UI": {400: "", 700: "Bold"},
                       "Arial": {400: "", 700: "Bold"}, "Arial Black": {400: ""}, "Georgia": {400: "", 700: "Bold"},
                       "Times New Roman": {400: "", 700: "Bold"}, "Consolas": {400: "", 700: "Bold"}, "Courier New": {400: "", 700: "Bold"},
                       "Vrinda": {400: "", 700: "Bold"}}.items():
        for w, name in faces.items():
            names = [f"{fam} {name}".strip()] + ([f"{fam} Bold"] if w == 900 else [])
            for style in ("normal", "italic") if fam not in ("Nirmala UI", "Arial Black", "Vrinda") else ("normal",):
                src = ",".join(f"local('{n}{' Italic' if style == 'italic' else ''}')" for n in names)
                out.append(f"@font-face{{font-family:'{fam}';font-weight:{w};font-style:{style};src:{src}}}")
    return "".join(out)


FONT_FACES = _font_faces()


def font_css(k: str) -> str:
    """The family list of a font: a built-in one, or any family by its name with a plain one behind it. Written inside style="…"."""
    return FONTS.get(k) or f"'{html.escape(k.replace(chr(39), ''))}', {FONTS['sans']}"

# text motion shared with the preview (Editor.tsx reads the same file): in / out / loop
MOTION = json.loads((Path(__file__).with_name("motion.json")).read_text(encoding="utf-8"))
TRANSX = {k: v for k, v in json.loads((Path(__file__).with_name("transitions.json")).read_text(encoding="utf-8")).items() if not k.startswith("_")}
# text effect styles (glow, metal, gradient, 3D, outline...): CSS in em units, the same in the preview and the export
TEXTFX = {k: v for k, v in json.loads((Path(__file__).with_name("textfx.json")).read_text(encoding="utf-8")).items() if not k.startswith("_")}


MASKS = ("line", "mirror", "circle", "rect", "star", "heart")
_STAR = " ".join(f"{round(math.sin(i * math.pi / 5) * (0.5 if i % 2 == 0 else 0.2), 4)},{round(-math.cos(i * math.pi / 5) * (0.5 if i % 2 == 0 else 0.2), 4)}" for i in range(10))
_HEART = "M0 .38C-.12 .27-.5 .06-.5-.16-.5-.4-.22-.52 0-.3 .22-.52 .5-.4 .5-.16 .5 .06 .12 .27 0 .38Z"


def _mk(v) -> dict:
    """Shape mask on a clip: shape, centre x/y (share of the frame), width/height (share of the frame width), rotation, feather, invert."""
    if not isinstance(v, dict) or v.get("s") not in MASKS:
        return {}
    return {"s": v["s"], "x": _num(v.get("x"), -0.5, 1.5, 0.5), "y": _num(v.get("y"), -0.5, 1.5, 0.5), "w": _num(v.get("w"), 0.02, 3, 0.6),
            "h": _num(v.get("h"), 0.02, 3, 0.6), "r": _num(v.get("r"), -360, 360, 0), "f": _num(v.get("f"), 0, 1, 0), "inv": bool(v.get("inv"))}


def mask_svg(mk: dict, aspect: float) -> str:
    """The mask as an SVG picture (white = shown). The editor builds the same picture (Editor.tsx maskSvg)."""
    W, H = 1000, round(1000 * aspect)
    f1 = lambda n: f"{round(n, 1):g}"
    sw, sh = mk["w"] * W, mk["h"] * W
    s = mk["s"]
    if s == "line":
        shape = f'<rect x="-{3 * W}" y="0" width="{6 * W}" height="{3 * W}"/>'
    elif s == "mirror":
        shape = f'<rect x="-{3 * W}" y="{f1(-sh / 2)}" width="{6 * W}" height="{f1(sh)}"/>'
    elif s == "circle":
        shape = f'<ellipse rx="{f1(sw / 2)}" ry="{f1(sh / 2)}"/>'
    elif s == "rect":
        shape = f'<rect x="{f1(-sw / 2)}" y="{f1(-sh / 2)}" width="{f1(sw)}" height="{f1(sh)}" rx="{f1(min(sw, sh) * 0.04)}"/>'
    elif s == "star":
        shape = f'<polygon transform="scale({f1(sw)} {f1(sh)})" points="{_STAR}"/>'
    else:
        shape = f'<path transform="scale({f1(sw)} {f1(sh)})" d="{_HEART}"/>'
    sd = mk["f"] * 80
    flt = f'<filter id="b" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="{f1(sd)}"/></filter>' if sd > 0 else ""
    fa = ' filter="url(#b)"' if sd > 0 else ""
    g = f'<g transform="translate({f1(mk["x"] * W)} {f1(mk["y"] * H)}) rotate({f1(mk["r"])})">{shape}</g>'
    if mk["inv"]:
        body = (f'<defs>{flt}<mask id="m"><rect x="-20" y="-20" width="{W + 40}" height="{H + 40}" fill="#fff"/><g fill="#000"{fa}>{g}</g></mask></defs>'
                f'<rect x="-20" y="-20" width="{W + 40}" height="{H + 40}" fill="#fff" mask="url(#m)"/>')
    else:
        body = f'<defs>{flt}</defs><g fill="#fff"{fa}>{g}</g>'
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" preserveAspectRatio="none">{body}</svg>'


def mask_css(mk: dict, aspect: float) -> str:
    if not mk:
        return ""
    u = "url('data:image/svg+xml;charset=utf-8," + urllib.parse.quote(mask_svg(mk, aspect)) + "')"  # single quotes: it sits in a style="..." attribute
    return f"-webkit-mask-image:{u};mask-image:{u};-webkit-mask-size:100% 100%;mask-size:100% 100%;-webkit-mask-repeat:no-repeat;mask-repeat:no-repeat;"


# Arabic, Urdu, Persian and other joined writing: a letter taken alone loses its shape, so such a word stays in one piece
_JOINED = re.compile("[\u0600-\u07bf\u07c0-\u07ff\u0840-\u08ff\u1800-\u18af\ufb50-\ufdff\ufe70-\ufefc]")


def _letters(s: str) -> list[str]:
    """Letters as people read them: a Bengali or Hindi letter keeps its vowel signs and joined letters (the preview: graphemes)."""
    out: list[str] = []
    for ch in s:
        joined = bool(out) and out[-1] != " " and (
            unicodedata.category(ch)[0] == "M" or ch in "\u200c\u200d" or 0x1F3FB <= ord(ch) <= 0x1F3FF or out[-1][-1] == "\u200d"
            or (unicodedata.combining(out[-1][-1]) == 9 and unicodedata.category(ch) == "Lo")
            or (_JOINED.match(ch) and _JOINED.match(out[-1])))
        if joined:
            out[-1] += ch
        else:
            out.append(ch)
    return out


# a text's own style, written by hand or by an AI app: these CSS properties, sizes in em (Editor.tsx draws the same)
TEXT_CSS = ("color", "text-shadow", "filter", "background", "background-clip", "padding", "border", "border-radius", "box-shadow", "-webkit-text-stroke", "paint-order", "letter-spacing",
            "word-spacing", "line-height", "text-transform", "font-weight", "font-style", "font-stretch", "text-decoration")
_CSS_FN = {"rgb", "rgba", "hsl", "hsla", "hwb", "lab", "lch", "oklab", "oklch", "color", "color-mix", "linear-gradient", "radial-gradient", "conic-gradient", "repeating-linear-gradient",
           "repeating-radial-gradient", "repeating-conic-gradient", "calc", "min", "max", "clamp", "drop-shadow", "blur", "brightness", "contrast", "saturate", "hue-rotate", "invert", "sepia", "grayscale", ""}

# designed text: whole designs with their own letters, shapes and movement (fulato_studio/textdesign.js draws them, the preview has the same engine)
DESIGN_CATS = json.loads((Path(__file__).with_name("textdesign.json")).read_text(encoding="utf-8"))["_cats"]
DESIGNS = {k: v for k, v in json.loads((Path(__file__).with_name("textdesign.json")).read_text(encoding="utf-8")).items() if not k.startswith("_")}
_BN = "unicode-range:U+0951-0952,U+0964-0965,U+0980-09FE,U+1CD0-1CF9,U+200C-200D,U+20B9,U+25CC"
DESIGN_FONTS = (("FS Baloo", "baloo-latin", ""), ("FS Baloo", "baloo-bengali", _BN), ("FS Galada", "galada-latin", ""), ("FS Galada", "galada-bengali", _BN),
                ("FS Serif", "notoserif-latin", ""), ("FS Serif", "notoserif-bengali", _BN), ("FS Inter", "inter-latin", ""), ("FS Inter", "inter-cyrillic", "unicode-range:U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116"),
                ("FS Inter", "inter-greek", "unicode-range:U+0370-0377,U+037A-037F,U+0384-038A,U+038C,U+038E-03A1,U+03A3-03FF"), ("FS Sans Bengali", "notosans-bengali", _BN))


def _design_kit(folder: Path) -> tuple[str, str]:
    """Copies the engine and its fonts next to the page; returns the font CSS and the script tag."""
    here = Path(__file__).parent
    shutil.copy2(here / "textdesign.js", folder / "assets" / "textdesign.js")
    for _, f, _r in DESIGN_FONTS:
        shutil.copy2(here / "fonts" / f"{f}.woff2", folder / "assets" / f"{f}.woff2")
    faces = "".join(f"@font-face{{font-family:'{n}';font-weight:100 900;src:url(assets/{f}.woff2) format('woff2');{r}}}" for n, f, r in DESIGN_FONTS)
    system = "".join(f"@font-face{{font-family:'{n}';font-weight:700;src:local('{b}'),local('{n}')}}" for n, b in (("Microsoft YaHei UI", "Microsoft YaHei UI Bold"), ("Microsoft YaHei", "Microsoft YaHei Bold"), ("Yu Gothic UI", "Yu Gothic UI Bold"), ("Yu Gothic", "Yu Gothic Bold"), ("Malgun Gothic", "Malgun Gothic Bold"), ("Leelawadee UI", "Leelawadee UI Bold"), ("Segoe UI Black", "Segoe UI Black"), ("Ebrima", "Ebrima Bold"), ("Gadugi", "Gadugi Bold")))
    return faces + system, '<script src="assets/textdesign.js"></script>'


def text_css(v, size: float = 80) -> dict:
    """The usable part of a text's own style. Nothing in it can load a file, end the declaration or leave the text."""
    out = {}
    for k, x in list(v.items())[:40] if isinstance(v, dict) else []:
        k, x = str(k).strip().lower(), " ".join(str(x).split())
        k = "background-clip" if k == "-webkit-background-clip" else k
        if k not in TEXT_CSS or not x or len(x) > 1200 or not re.fullmatch(r"[\w\s#%.,()+*/$-]+", x) or "/*" in x or "--" in x or x.count("(") != x.count(")") or not {f.lower() for f in re.findall(r"([\w-]*)\(", x)} <= _CSS_FN:
            continue
        out[k] = re.sub(r"(-?[\d.]*\d)px\b", lambda m: f"{round(float(m[1]) / size, 4):g}em", x)  # so it grows with the text
    if out.get("background-clip") != "text":
        out.pop("background-clip", None)
    return out


def _tstyle(x: dict) -> dict:
    """The CSS a text wears: its own style, or that of its text effect."""
    css = x.get("css") or (TEXTFX.get(x.get("tfx")) or {}).get("css") or {}
    if css.get("background-clip") == "text" and "-webkit-background-clip" not in css:
        css = {**css, "-webkit-background-clip": "text", **({} if "color" in css else {"color": "transparent"})}
    return css


def _tfx_css(css: dict, color: str, skip: tuple = ()) -> str:
    """CSS for a text effect; $c is the text's own colour."""
    return "".join(f"{p}:{str(v).replace('$c', color)};" for p, v in css.items() if p not in skip)


def _tfx_shadow(css: dict, color: str, size: float) -> str:
    """The soft shadow of a text effect. It sits on the still box around the text, where no movement writes its own filter over it."""
    f = css.get("filter")
    return "filter:" + re.sub(r"(-?[\d.]+)em", lambda m: f"{round(float(m[1]) * size, 2)}px", f.replace("$c", color)) + ";" if f else ""


def _tfx_fill(css: dict) -> bool:
    """A gradient or picture fill cut to the letter shapes: it must sit on each letter once the text is split."""
    return css.get("background-clip") == "text"
ANIMS = ("none", "words", "letters", *MOTION["in"])
OUTS = ("none", *MOTION["out"])
# how each word comes in when captions go word by word (Editor.tsx WORD_MOVES): seconds, ease, from-state
WORD_MOVES = {"none": (0, "none", {}), "pop": (0.2, "back.out(2)", {"o": 0, "s": 0.6}), "bounce": (0.35, "bounce.out", {"o": 0, "y": -40}),
              "rise": (0.25, "power3.out", {"o": 0, "y": 30}), "fade": (0.2, "power1.out", {"o": 0}), "slam": (0.2, "power4.out", {"o": 0, "s": 2.2})}
LOOPS = ("none", *MOTION["loop"])
MAX_ITEMS = 10000  # clips, texts, sounds, overlays: each kind
# picture effects shared with the preview: CSS filters, SVG filters, layers on top and camera moves
_EFX_ALL = json.loads((Path(__file__).with_name("effects.json")).read_text(encoding="utf-8"))
EFX = {k: v for k, v in _EFX_ALL.items() if not k.startswith("_")}
EFX_SVG = _EFX_ALL["_svg"]
PRESETS = ("neutral", "warm-daylight", "clean-studio", "skin-soft", "food-pop", "night-lift", "muted-editorial",
           "vintage-wash", "mono-clean", "mono-fade", "soft-boost", "bright-pop", "deep-contrast", "creator-camcorder",
           "vhs-playback", "home-movie-8mm", "editorial-halftone", "two-ink-print")  # HyperFrames' tested looks
ADJUST = {"exposure": (-2, 2), "contrast": (-1, 1), "highlights": (-1, 1), "shadows": (-1, 1), "temperature": (-1, 1),
          "tint": (-1, 1), "vibrance": (-1, 1), "saturation": (-1, 1), "whites": (-1, 1), "blacks": (-1, 1)}
DETAILS = {"vignette": (0, 1), "grain": (0, 1), "vignetteMidpoint": (0, 1), "vignetteRoundness": (-1, 1), "vignetteFeather": (0, 1),
           "grainSize": (0, 1), "grainRoughness": (0, 1)}
EFFECTS = {"blur": (0, 1), "pixelate": (0, 1), "bloom": (0, 3)}
MOTIONS = ("none", "zoom-in", "zoom-out", "pan-left", "pan-right")
FILTERS = {k: v for k, v in json.loads((Path(__file__).with_name("filters.json")).read_text(encoding="utf-8")).items()
           if not k.startswith("_")}  # Fulato filter recipes, shared with the editor preview
BLENDS = ("normal", "multiply", "screen", "overlay", "plus-lighter", "lighten", "darken", "soft-light", "hard-light", "color-dodge", "color-burn", "difference", "exclusion", "luminosity")
KF_PROPS = {"s": (0.1, 4), "x": (-1, 1), "y": (-1, 1), "r": (-360, 360), "op": (0, 1)}
TRANS = ("none", "fade", "black", "white", "slide-left", "slide-up", "zoom", "wipe", "slide-right", "slide-down", "wipe-right", "wipe-up", "wipe-down", "split-v", "split-h", "iris", "diagonal", "zoom-out", "spin", "blur", "drop", "pop", "whip-left", "whip-right", "box", "corner", "diamond", "flip", "turn", "zoom-blur", "glitch", "swirl", "stretch", "tilt", "bounce", *TRANSX)
TRANS_TWEENS = {  # extra transitions: GSAP from / to / ease on the incoming clip (same as transStyle in Editor.tsx)
    "slide-right": ('{xPercent:-100}', '{xPercent:0}', "power3.inOut"),
    "slide-down": ('{yPercent:-100}', '{yPercent:0}', "power3.inOut"),
    "wipe-right": ('{clipPath:"inset(0% 0% 0% 100%)"}', '{clipPath:"inset(0% 0% 0% 0%)"}', "power2.inOut"),
    "wipe-up": ('{clipPath:"inset(100% 0% 0% 0%)"}', '{clipPath:"inset(0% 0% 0% 0%)"}', "power2.inOut"),
    "wipe-down": ('{clipPath:"inset(0% 0% 100% 0%)"}', '{clipPath:"inset(0% 0% 0% 0%)"}', "power2.inOut"),
    "split-v": ('{clipPath:"inset(0% 50% 0% 50%)"}', '{clipPath:"inset(0% 0% 0% 0%)"}', "power2.inOut"),
    "split-h": ('{clipPath:"inset(50% 0% 50% 0%)"}', '{clipPath:"inset(0% 0% 0% 0%)"}', "power2.inOut"),
    "iris": ('{clipPath:"circle(0% at 50% 50%)"}', '{clipPath:"circle(75% at 50% 50%)"}', "power2.inOut"),
    "diagonal": ('{clipPath:"polygon(0% 0%, 0% 0%, 0% 0%)"}', '{clipPath:"polygon(0% 0%, 200% 0%, 0% 200%)"}', "power2.inOut"),
    "zoom-out": ('{opacity:0,scale:0.6}', '{opacity:1,scale:1}', "power3.out"),
    "spin": ('{opacity:0,rotation:-90,scale:0.5}', '{opacity:1,rotation:0,scale:1}', "power3.out"),
    "blur": ('{opacity:0,filter:"blur(24px)"}', '{opacity:1,filter:"blur(0px)"}', "power3.out"),
    "drop": ('{yPercent:-100}', '{yPercent:0}', "bounce.out"),
    "pop": ('{opacity:0,scale:0.3}', '{opacity:1,scale:1}', "back.out(1.7)"),
    "whip-left": ('{xPercent:100,filter:"blur(16px)"}', '{xPercent:0,filter:"blur(0px)"}', "power4.out"),
    "whip-right": ('{xPercent:-100,filter:"blur(16px)"}', '{xPercent:0,filter:"blur(0px)"}', "power4.out"),
    "box": ('{clipPath:"inset(50% 50% 50% 50%)"}', '{clipPath:"inset(0% 0% 0% 0%)"}', "power2.inOut"),
    "corner": ('{clipPath:"circle(0% at 0% 0%)"}', '{clipPath:"circle(150% at 0% 0%)"}', "power2.inOut"),
    "diamond": ('{clipPath:"polygon(50% 50%, 50% 50%, 50% 50%, 50% 50%)"}', '{clipPath:"polygon(50% -50%, 150% 50%, 50% 150%, -50% 50%)"}', "power2.inOut"),
    "flip": ('{rotationY:-90,opacity:0,transformPerspective:900}', '{rotationY:0,opacity:1,transformPerspective:900}', "power3.out"),
    "turn": ('{rotationY:-70,xPercent:60,opacity:0,transformPerspective:900}', '{rotationY:0,xPercent:0,opacity:1,transformPerspective:900}', "power3.out"),
    "zoom-blur": ('{scale:1.6,opacity:0,filter:"blur(22px)"}', '{scale:1,opacity:1,filter:"blur(0px)"}', "expo.out"),
    "glitch": ('{xPercent:-12,skewX:25,opacity:0}', '{xPercent:0,skewX:0,opacity:1}', "steps(6)"),
    "swirl": ('{rotation:-200,scale:0.1,opacity:0}', '{rotation:0,scale:1,opacity:1}', "power3.out"),
    "stretch": ('{scaleX:0.02}', '{scaleX:1}', "expo.out"),
    "tilt": ('{yPercent:100,rotation:12}', '{yPercent:0,rotation:0}', "power3.out"),
    "bounce": ('{yPercent:-100}', '{yPercent:0}', "elastic.out(1,0.5)"),
}
OVERLAP = ("fade", "slide-left", "slide-up", "zoom", "wipe", *TRANS_TWEENS, *TRANSX)  # these play both clips at once

_lock = threading.RLock()
_hub = None
_renders: dict[str, subprocess.Popen] = {}
_queues: dict[str, list] = {}
_stopped: set = set()  # exports the user cancelled (taskkill ends them with code 1, not -9)  # project id -> exports waiting to start after the running one (export_versions)


class Problem(Exception):
    pass


def start(hub) -> None:
    global _hub
    _hub = hub
    for p in PROJECTS.glob("*.json"):  # an export that was running when the app closed
        pr = _read(p)
        if pr and pr.get("export", {}).get("status") == "running":
            pr["export"].update(status="error", error="Stopped when the app closed. Export again.")
            _write(p, pr)
        if pr and pr.get("trashed") and time.time() - pr["trashed"] > TRASH_DAYS * 86400:  # the trash empties itself
            try:
                delete(pr["id"], pr.get("owner", ""), True)
            except Exception:
                pass


def _read(p: Path, default=None):
    for i in range(20):
        try:
            return json.loads(p.read_text(encoding="utf-8"))
        except PermissionError:  # being swapped by a save this instant
            time.sleep(0.05)
        except Exception:
            return default
    return default


def _write(p: Path, data) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(f".{threading.get_ident()}.tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    for i in range(40):  # Windows refuses the swap while someone is reading the file; wait a moment
        try:
            os.replace(tmp, p)
            return
        except PermissionError:
            time.sleep(0.05 * (i + 1) ** 0.5)
    tmp.unlink(missing_ok=True)
    raise Problem("Could not save; the file is busy.")


def _emit(pr: dict, **kw) -> None:
    """Studio events go only to the account that owns the project (export runs on a background thread,
    where "the account that is talking" would be the owner of the PC, not the member who exported)."""
    if _hub:
        try:
            _hub.emit("studio", to=pr.get("owner") or "admin", **kw)
        except Exception:
            pass


# ── media ────────────────────────────────────────────────────────────────────
def probe(path: Path) -> dict:
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries",
                          "format=duration:stream=codec_type,codec_name,width,height,pix_fmt,color_range,color_space,color_transfer,color_primaries:stream_side_data=rotation",
                          "-of", "json", str(path)], capture_output=True, text=True, timeout=30,
                         creationflags=NO_WINDOW).stdout
    j = json.loads(out or "{}")
    st = j.get("streams", [])
    v = next((s for s in st if s.get("codec_type") == "video"), {})
    w, h = v.get("width", 0), v.get("height", 0)
    turn = next((round(-float(d["rotation"])) % 360 for d in v.get("side_data_list") or [] if d.get("rotation")), 0)  # clockwise
    if turn % 180 == 90:  # a phone held upright
        w, h = h, w
    return {"duration": round(float(j.get("format", {}).get("duration") or 0), 3), "w": w, "h": h, "has_audio": any(s.get("codec_type") == "audio" for s in st),
            "cv": color_gap(v), **({"hdr": 1} if v.get("color_transfer") in HDR else {}), **({"turn": turn} if turn else {})}


HDR = ("arib-std-b67", "smpte2084")  # iPhone and camera HDR (HLG, PQ)


def _from_hdr(src: Path, out: Path) -> bool:
    """HDR footage as a normal picture (BT.709), its bright parts rolled off instead of cut: browsers, titles and exports then all
    show the same colors. Up to 1440 lines on the short side. The graphics card does it when it can."""
    size = "w='if(gt(iw,ih),-2,min(1440,iw))':h='if(gt(iw,ih),min(1440,ih),-2)'"
    gpu = f"libplacebo={size}:tonemapping=bt.2390:colorspace=bt709:color_primaries=bt709:color_trc=bt709:range=tv:format=yuv420p"
    cpu = f"scale={size},zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,format=yuv420p"
    nv, x264 = ["-c:v", "h264_nvenc", "-preset", "p5", "-cq", "18", "-b:v", "0"], ["-c:v", "libx264", "-preset", "veryfast", "-crf", "17"]
    for hw, vf, enc in ((["-init_hw_device", "vulkan=vk:0", "-hwaccel", "auto"], gpu, nv), (["-init_hw_device", "vulkan=vk:0"], gpu, x264), ([], cpu, x264)):
        r = subprocess.run(["ffmpeg", "-v", "error", "-y", *hw, "-i", str(src), "-map", "0:v:0", "-map", "0:a:0?", "-vf", vf, *enc, "-g", "60", "-colorspace", "bt709", "-color_primaries", "bt709",
                            "-color_trc", "bt709", "-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart", str(out)], capture_output=True, creationflags=NO_WINDOW, timeout=4 * 3600)
        if r.returncode == 0 and out.is_file() and probe(out)["duration"]:
            return True
    out.unlink(missing_ok=True)
    return False


def hdr_wait(mid: str) -> bool:
    """True while there is no picture of HDR footage in normal colors yet: neither the small copy nor the large one."""
    return bool((media().get(mid) or {}).get("hdr")) and mid in _proxy_busy


_sdr_locks: dict = {}
_sdr_todo: list = []
_sdr_on = threading.Event()


def ensure_sdr(mid: str) -> None:
    """The large copy of HDR footage in normal colors, made now if it is not there yet. Exports and close looks need it, editing does not."""
    with _lock:
        gate = _sdr_locks.setdefault(mid, threading.Lock())
    with gate:
        it = media().get(mid) or {}
        if not it.get("hdr") or it.get("orig") or it.get("kind") != "video":
            return
        done = DERIVED / "sdr" / f"{mid}.mp4"
        done.parent.mkdir(parents=True, exist_ok=True)
        part = done.with_name(f"{mid}.part.mp4")
        if not _from_hdr(Path(it["path"]), part):
            raise Problem(f"The HDR colors of {it['name']} could not be read.")
        part.replace(done)
        info = probe(done)
        with _lock:
            l = media()
            if mid in l:
                l[mid].pop("turn", None)
                l[mid].update({"orig": l[mid]["path"], "path": str(done), **info, "hdr": 0})
                _write(MEDIA, l)


def ensure_all(pr: dict) -> None:
    """The same for a whole project. Called before the lock is taken: a copy can need a minute, and writes to Media itself."""
    m = media()
    for k in _used(pr):
        if (m.get(k) or {}).get("hdr") and Path(m[k]["path"]).is_file():
            ensure_sdr(k)


def _sdr_later(mid: str) -> None:
    """The large copies are made one after another, once all small ones are done, so that they never hold up the editing."""
    with _lock:
        if mid not in _sdr_todo:
            _sdr_todo.append(mid)
        if _sdr_on.is_set():
            return
        _sdr_on.set()

    def go():
        while True:
            while _proxy_busy:
                time.sleep(1)
            with _lock:
                if not _sdr_todo:
                    _sdr_on.clear()
                    return
                m = _sdr_todo.pop(0)
            try:
                ensure_sdr(m)
            except Exception as e:  # tried again when it is needed
                logging.getLogger("fulato_studio").warning("HDR copy of %s: %s", m, e)
    threading.Thread(target=go, daemon=True, name="hdr-copies").start()


def color_gap(v: dict) -> list | int:
    """Browsers only trust the color tags of a video when all three are there. Without them they guess from the height and
    take "full range" for "limited", so the preview has more contrast than the export. Returns [codec, matrix, full range]
    for such a video, else 0."""
    space, known = v.get("color_space", "unknown"), lambda k: v.get(k, "unknown") not in ("unknown", "unspecified", "reserved")
    if not v or all(known(k) for k in ("color_space", "color_transfer", "color_primaries")) or space not in ("bt709", "bt470bg", "smpte170m", "unknown", "unspecified"):
        return 0
    full = v.get("color_range") == "pc" or str(v.get("pix_fmt", "")).startswith("yuvj")
    hd, old = int(v.get("height") or 0) >= 720, space in ("bt470bg", "smpte170m")
    if not full and not (old and hd) and not (space == "bt709" and not hd):
        return 0
    return [v.get("codec_name", ""), 1 if space == "bt709" or (hd and not old) else 5, int(full)]


def media() -> dict:
    return _read(MEDIA, {}) or {}


def add_media(path: str | Path, uid: str = "") -> dict:
    p = Path(path)
    if not p.is_file():
        raise Problem(f"File not found: {p.name}")
    ext, is_raw = p.suffix.lower(), False
    from . import studio_media
    if ext in studio_media.PHOTO_EXT:  # camera RAW, TIFF, HEIC: opened as a picture every page can show; the original stays
        folder = DERIVED / "photos"
        folder.mkdir(parents=True, exist_ok=True)
        is_raw = ext in studio_media.RAW_EXT
        p = studio_media.photo_file(p, folder)
        ext = p.suffix.lower()
    kind = "video" if ext in VIDEO_EXT else "audio" if ext in AUDIO_EXT else "image" if ext in IMAGE_EXT else ""
    if not kind:
        raise Problem("Only video, audio and picture files can be added.")
    if kind == "video" and ext == ".webm" and p.name.split("-", 1)[-1].startswith(("Camera ", "Screen ")) and not probe(p)["duration"]:
        p = _fix_recording(p)  # a browser recording (camera or screen) carries no length: made into a normal mp4 once
    with _lock:
        m = media()
        for mid, it in m.items():
            if str(p) in (it["path"], it.get("orig")) and it.get("owner", "") == uid:  # never hand one account's media to another
                return {"id": mid, **it}
        info = probe(p) if kind != "image" else {"duration": 0, "has_audio": False, **_image_size(p)}
        if kind == "video" and not info["duration"]:
            raise Problem("That video could not be read.")
        mid = secrets.token_hex(5)
        m[mid] = {"path": str(p), "name": p.name, "kind": kind, **info, "added": time.time(), "owner": uid, **({"raw": True} if is_raw else {})}
        _write(MEDIA, m)
    from . import studio_set
    if m[mid].get("cv") or m[mid].get("hdr") or (_big(m[mid]) and studio_set.full(uid)["autoproxy"]):
        make_proxy(mid)  # big, or shown in wrong colors by browsers: a copy for editing starts at once, in the background
    return {"id": mid, **m[mid]}


def by_ai(m: dict, what: str) -> dict:
    """Remembers that a file was made or changed by an AI tool, for the disclosure list of a film."""
    with _lock:
        l = media()
        if m.get("id") in l and l[m["id"]].get("ai") != what:
            l[m["id"]]["ai"] = what
            _write(MEDIA, l)
    return {**m, "ai": what}


def _fix_recording(p: Path) -> Path:
    out = p.with_suffix(".mp4")
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(p), "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-r", "30",
                        "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k",
                        "-movflags", "+faststart", str(out)], capture_output=True, creationflags=NO_WINDOW, timeout=3600)
    if r.returncode or not out.is_file():
        raise Problem("The recording could not be saved.")
    try:
        p.unlink()
    except OSError:
        pass
    return out


def _image_size(p: Path) -> dict:
    from PIL import Image
    with Image.open(p) as im:
        return {"w": im.width, "h": im.height}


def media_for(uid: str, admin: bool, pr: dict | None = None) -> dict:
    """The files a person may see: the ones they added, plus the ones the open project uses. Paths stay on the PC."""
    used = {c["media"] for c in (pr or {}).get("clips", []) + (pr or {}).get("audio", []) + (pr or {}).get("overlays", [])}
    own = {k: it for k, it in media().items() if admin or it.get("owner") == uid or k in used}
    if new := [k for k, it in own.items() if it.get("kind") == "video" and "cv" not in it]:
        _learn(new)
    gone = lost(own)
    return {k: {**{x: v for x, v in it.items() if x != "path"}, **({"proxy": st} if (st := proxy_state(k, it)) else {}), **({"lost": True} if k in gone else {})} for k, it in own.items()}


def lost(items: dict) -> set:
    """The files that are no longer where they were. A drive that is not there is asked only once."""
    roots: dict = {}
    out = set()
    for k, it in items.items():
        p = Path(it.get("path") or "")
        if p.anchor not in roots:
            roots[p.anchor] = os.path.exists(p.anchor)
        if not roots[p.anchor] or not os.path.isfile(p):
            out.add(k)
    return out


# ── proxies: a 720p copy of a big video, made in the background, used only while editing ──
_proxy_busy: set = set()
_gate: list = []


def _proxy_gate():
    """As many copies at once as this computer can make without slowing the editor down (studio_fast.workers)."""
    with _lock:
        if not _gate:
            _gate.append(threading.BoundedSemaphore(studio_fast.workers()))
        return _gate[0]




def _big(it: dict) -> bool:
    return it.get("kind") == "video" and max(int(it.get("w") or 0), int(it.get("h") or 0)) > 1920


_learning = threading.Lock()


def _learn(mids: list) -> None:
    """Videos added before `color_gap` existed are looked at once, in the background."""
    if not _learning.acquire(blocking=False):
        return

    def run():
        try:
            for mid in mids:
                try:
                    gap = probe(media_path(mid)).get("cv", 0)
                except Exception:
                    gap = 0
                with _lock:
                    m = media()
                    if mid in m:
                        m[mid]["cv"] = gap
                        _write(MEDIA, m)
                if gap:
                    make_proxy(mid)
        finally:
            _learning.release()
    threading.Thread(target=run, daemon=True).start()


def proxy_file(mid: str) -> Path:
    return PROXIES / f"{mid}.mp4"


PROXY = {"540": (540, 26, 15), "720": (720, 24, 15), "1080": (1080, 22, 15), "720i": (720, 24, 1)}  # Project Settings > Optimized media format: height, quality, key frames


def proxy_state(mid: str, it: dict) -> str:
    """"ready", "making", "none" (needed, not made yet) or "" (none needed)."""
    if proxy_file(mid).is_file():
        return "ready"
    if mid in _proxy_busy:
        return "making"
    return "none" if _big(it) or it.get("cv") or it.get("hdr") else ""


def make_proxy(mid: str, fmt: str = "720", again: bool = False) -> str:
    """`again` replaces a proxy that was made in another format."""
    it = media().get(mid)
    if not it or it.get("kind") != "video":
        raise Problem("Only videos get a proxy.")
    with _lock:
        if again and mid not in _proxy_busy:
            proxy_file(mid).unlink(missing_ok=True)
        if mid in _proxy_busy or proxy_file(mid).is_file():
            return proxy_state(mid, it)
        _proxy_busy.add(mid)
    threading.Thread(target=_proxy_run, args=(mid, fmt), daemon=True).start()
    return "making"


def _tag_copy(src: Path, out: Path, gap: list) -> bool:
    """The same pictures with the missing color tags written in: nothing is encoded again, so nothing is lost."""
    codec, mat, full = gap
    f = {"h264": "h264_metadata=colour_primaries=1:transfer_characteristics=1:matrix_coefficients={}:video_full_range_flag={}",
         "hevc": "hevc_metadata=colour_primaries=1:transfer_characteristics=1:matrix_coefficients={}:video_full_range_flag={}",
         "av1": "av1_metadata=color_primaries=1:transfer_characteristics=1:matrix_coefficients={}:color_range={}"}.get(codec)
    if not f:
        return False
    if codec == "av1":
        full = "pc" if full else "tv"
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-map", "0:v:0", "-map", "0:a:0?", "-c", "copy", "-bsf:v", f.format(mat, full),
                        *(["-tag:v", "hvc1"] if codec == "hevc" else []), "-movflags", "+faststart", str(out)], capture_output=True, creationflags=NO_WINDOW, timeout=3600)
    return r.returncode == 0 and out.is_file()


def _proxy_run(mid: str, fmt: str = "720") -> None:
    try:
        with _proxy_gate():
            src = media_path(mid)
            PROXIES.mkdir(parents=True, exist_ok=True)
            tmp = PROXIES / f"{mid}.part.mp4"
            from . import studio_set
            hw = bool(studio_set.full((media().get(mid) or {}).get("owner", ""))["hwdec"])
            z, crf, gop = PROXY.get(fmt, PROXY["720"])
            it = media().get(mid) or {}
            hdr = bool(it.get("hdr")) and not it.get("orig")  # straight from the original; the large copy comes later
            gap, tags = 0 if hdr else it.get("cv"), ""
            if gap and not _big(it) and _tag_copy(src, tmp, gap):
                tmp.replace(proxy_file(mid))
                return
            if gap:
                tags = f":in_range={'pc' if gap[2] else 'tv'}:in_color_matrix={'bt709' if gap[1] == 1 else 'bt601'}:out_range=tv:out_color_matrix=bt709,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv"
                z = z if _big(it) else min(1080, int(it.get("h") or z), int(it.get("w") or z)) // 2 * 2
            if "turn" not in it and not it.get("orig"):
                it = {**it, "turn": probe(src).get("turn", 0)}  # added before this was kept
            if studio_fast.small_copy(src, tmp, int(it.get("w") or 0), int(it.get("h") or 0), z, crf, gop, hdr, int(it.get("turn") or 0), tags, hw):
                tmp.replace(proxy_file(mid))
            else:
                tmp.unlink(missing_ok=True)
            if hdr:
                _sdr_later(mid)
    except Exception as e:
        logging.getLogger("fulato_studio").warning("editing copy of %s: %s", mid, e)
    finally:
        _proxy_busy.discard(mid)


def _used(pr: dict) -> set:
    return {c.get("media") for c in pr.get("clips", []) + pr.get("audio", []) + pr.get("overlays", [])} | studio_gfx.media_of(pr)


def may_use(mid: str, uid: str, admin: bool) -> bool:
    """A file is open to an admin, to the account that added it, and to the owner of a project that uses it."""
    it = media().get(mid)
    if not it:
        return False
    if admin or it.get("owner") == uid:
        return True
    for p in PROJECTS.glob("*.json"):
        pr = _read(p)
        if pr and pr.get("owner") == uid and mid in _used(pr):
            return True
    return False


def media_path(mid: str) -> Path:
    it = media().get(mid)
    if not it:
        raise Problem("Media not found.")
    if not Path(it["path"]).is_file():
        raise Problem(f"The file {it['name']} is missing. Find it again on the Media page.")
    return Path(it["path"])


def thumb(mid: str) -> Path:
    t = THUMBS / f"{mid}.jpg"
    if mid in media() and t.exists():  # stays, also while the file itself is missing
        return t
    src, it = media_path(mid), media()[mid]
    if not t.exists() and it["kind"] != "audio":
        THUMBS.mkdir(parents=True, exist_ok=True)
        at = min(1.0, it.get("duration", 0) / 3) if it["kind"] == "video" else 0
        # a picture has no time to go to: with "-ss 0" ffmpeg writes nothing for it
        subprocess.run(["ffmpeg", "-v", "error", "-y", *(["-ss", str(at)] if at else []), "-i", str(src), "-frames:v", "1",
                        "-vf", "scale=320:-2", str(t)], timeout=60, creationflags=NO_WINDOW)
    if not t.exists():
        raise Problem("No picture for this file.")
    return t


# ── projects ─────────────────────────────────────────────────────────────────
def _pp(pid: str) -> Path:
    if not re.fullmatch(r"[0-9a-f]{10}", pid or ""):
        raise Problem("Project not found.")
    return PROJECTS / f"{pid}.json"


def projects(uid: str, admin: bool, trash: bool = False) -> list[dict]:
    """The account's projects; with trash=True only the ones in the trash."""
    from . import studio_prod
    out = []
    for p in PROJECTS.glob("*.json"):
        pr = _read(p)
        if pr and (admin or pr.get("owner") == uid) and bool(pr.get("trashed")) == trash:
            shut = studio_prod.locked(pr["id"], uid)
            first = "" if shut else next((c["media"] for c in pr.get("clips", [])), "")
            out.append({k: pr.get(k) for k in ("id", "name", "w", "h", "updated", "created", "export", "trashed", "fam", "fps")}
                       | {"folder": pr.get("folder", "")} | ({"locked": True} if shut else {})
                       | {"duration": duration(pr), "thumb": first, "clips": len(pr.get("clips", []))})
    return sorted(out, key=lambda x: -(x["updated"] or 0))


# ── storage: what each project takes on this PC, and clearing what can be made again ──
CLEAN_DIR = DATA / "clean"  # cleaned / voiced / ducked sound copies (studio_ai.CLEAN)


def _size(p: Path) -> int:
    try:
        if p.is_file():
            return p.stat().st_size
        return sum(f.stat().st_size for f in p.rglob("*") if f.is_file()) if p.is_dir() else 0
    except OSError:
        return 0


def _media_cache(mid: str, proxies: bool) -> list[Path]:
    """Files made from one media item that are made again when needed."""
    out = [*CLEAN_DIR.glob(f"{mid}.*"), THUMBS / f"{mid}.jpg"]
    if proxies and mid not in _proxy_busy:
        out.append(proxy_file(mid))
    return [p for p in out if p.is_file()]


def storage(pid: str, uid: str, admin: bool) -> dict:
    """Bytes for one project: its edit and history, cache (made again when needed), copies the editor made,
    the original files it uses (never removed here) and its latest export."""
    pr = get(pid, uid, admin)
    m = media()
    mids = [x for x in _used(pr) if x in m]
    made = sum(_size(Path(m[x]["path"])) for x in mids if Path(m[x]["path"]).is_relative_to(DERIVED))
    orig = sum(_size(Path(m[x]["path"])) for x in mids if not Path(m[x]["path"]).is_relative_to(DERIVED))
    cache = _size(RENDERS / pid) + _size(DATA / "chunks" / pid) + sum(_size(f) for x in mids for f in _media_cache(x, True))
    out = Path((pr.get("export") or {}).get("output") or "")
    return {"edit": _size(_pp(pid)) + _size(HISTORY / pid), "cache": cache, "made": made, "originals": orig,
            "export": _size(out) if str(out) not in ("", ".") else 0}


def storage_all(uid: str, admin: bool) -> dict:
    """Every project of this account (trash included), and the cache this account can clear."""
    per = {p["id"]: storage(p["id"], uid, admin) for p in projects(uid, admin) + projects(uid, admin, True)}
    files = {f for x in _own_media(uid, admin) for f in _media_cache(x, False)}  # a file two projects share counts once
    return {"projects": per, "cache": sum(_size(RENDERS / p) + _size(DATA / "chunks" / p) for p in per) + sum(_size(f) for f in files),
            "proxies": sum(_size(proxy_file(x)) for x in _own_media(uid, admin)), "packs": _size(DATA / "packs") if admin else 0}


def _own_media(uid: str, admin: bool) -> set:
    m = media()
    own = {k for k, v in m.items() if admin or v.get("owner") == uid}
    for p in projects(uid, admin) + projects(uid, admin, True):
        own |= _used(_read(_pp(p["id"])) or {})
    return {x for x in own if x in m}


def clear_cache(uid: str, admin: bool, pid: str = "", proxies: bool = False) -> dict:
    """Removes files the editor makes again when needed (render folders, sound copies, thumbnails; proxies if asked)
    for one project or all of this account's. Original files, edits, history, exports and packs are never touched."""
    with _lock:
        if pid:
            pr = get(pid, uid, admin)
            pids, mids = [pid], {x for x in _used(pr) if x in media()}
        else:
            pids = [p["id"] for p in projects(uid, admin) + projects(uid, admin, True)]
            mids = _own_media(uid, admin)
        if any(p in _renders for p in pids):
            raise Problem("Wait for the export to finish first.")
        files = [f for x in mids for f in _media_cache(x, proxies)]
        freed = sum(_size(RENDERS / p) + _size(DATA / "chunks" / p) for p in pids) + sum(_size(f) for f in files)
        if any(RENDERS / p in _previews for p in pids):
            stop_previews()
        for p in pids:
            shutil.rmtree(RENDERS / p, ignore_errors=True)
            shutil.rmtree(DATA / "chunks" / p, ignore_errors=True)
        for f in files:
            try:
                f.unlink()
            except OSError:
                freed -= _size(f)  # in use right now: left for next time
        if admin and not pid:  # keyed copies are named by their settings, not by owner: only a full clear by the admin
            for f in KEYED.glob("*"):
                if f.is_file():
                    n = _size(f)
                    try:
                        f.unlink()
                        freed += n
                    except OSError:
                        pass
    return {"freed": freed}


def set_meta(pid: str, uid: str, admin: bool, body: dict) -> dict:
    """Rename a project or move it to a folder ("" = no folder) without touching the edit."""
    with _lock:
        pr = get(pid, uid, admin)
        if "name" in body:
            name = " ".join(str(body.get("name") or "").split())[:40]
            if not name:
                raise Problem("Give the project a name.")
            pr["name"] = name
        if "folder" in body:
            pr["folder"] = " ".join(str(body.get("folder") or "").split())[:30]
        _write(_pp(pid), pr)
    return {k: pr.get(k) for k in ("id", "name", "folder")}


def trash(pid: str, uid: str, admin: bool, back: bool = False) -> None:
    """Move a project to the trash (kept TRASH_DAYS days) or bring it back."""
    with _lock:
        pr = _mine(pid, uid, admin)
        if not back and pid in _renders:
            raise Problem("Wait for the export to finish first.")
        if back:
            pr.pop("trashed", None)
        else:
            pr["trashed"] = time.time()
        _write(_pp(pid), pr)


def _mine(pid: str, uid: str, admin: bool) -> dict:
    pr = _read(_pp(pid))
    if not pr or not (admin or pr.get("owner") == uid):
        raise Problem("Project not found.")
    return pr


def get(pid: str, uid: str, admin: bool) -> dict:
    pr = _mine(pid, uid, admin)
    from . import studio_prod
    if studio_prod.locked(pid, uid):
        raise Problem("This project is locked with a password.")
    return pr


def _next_name(uid: str) -> str:
    """A short default name: Fulato 1, Fulato 2, ... (the next number this account has not used)."""
    used = set()
    for p in PROJECTS.glob("*.json"):
        pr = _read(p)
        if pr and pr.get("owner") == uid:
            m = re.fullmatch(r"Fulato (\d+)", str(pr.get("name", "")).strip())
            if m:
                used.add(int(m.group(1)))
    n = 1
    while n in used:
        n += 1
    return f"Fulato {n}"


def templates() -> list[dict]:
    """The project starters shown on the Studio home page."""
    d = _read(TEMPLATES) or {}
    return [{"id": k, **v} for k, v in d.items() if not k.startswith("_") and isinstance(v, dict)]


def _tpl_bg(tid: str, t: dict) -> Path:
    """A template's background: an original two-colour gradient with a soft vignette, made once."""
    w, h = SIZES.get(t.get("aspect"), SIZES["9:16"])
    c0, c1 = (list(t.get("bg") or []) + ["0x111827", "0x334155"])[:2]
    if not all(re.fullmatch(r"0x[0-9a-fA-F]{6}", c) for c in (c0, c1)):
        c0, c1 = "0x111827", "0x334155"
    out = TPL_DIR / f"{tid}-{w}x{h}.png"
    if not out.exists():
        TPL_DIR.mkdir(parents=True, exist_ok=True)
        _ff(["-f", "lavfi", "-i", f"gradients=s={w}x{h}:c0={c0}:c1={c1}:x0=0:y0=0:x1={w}:y1={h}:nb_colors=2,vignette=PI/5",
             "-frames:v", "1"], out, "the template background")
    return out


def create(uid: str, name: str = "", aspect: str = "9:16", mids: list[str] | None = None, from_job: dict | None = None,
           template: str = "") -> dict:
    tpl = next((t for t in templates() if t["id"] == template), None) if template else None
    if template and not tpl:
        raise Problem("That template is not there.")
    if tpl:
        aspect, name = tpl["aspect"], name or tpl["name"]
    w, h = SIZES.get(aspect, SIZES["9:16"])
    pr = {"id": secrets.token_hex(5), "owner": uid, "name": (name or "").strip()[:40] or _next_name(uid), "w": w, "h": h,
          "fps": 30, "bg": "#000000", "clips": [], "texts": [], "audio": [], "overlays": [], "created": time.time(),
          "updated": time.time(), "export": {}}
    if from_job:
        _from_job(pr, from_job)
    for mid in mids or []:
        _append(pr, mid)  # the server passes only ids this account may use (may_use)
    _write(_pp(pr["id"]), pr)
    if tpl:  # background clip + texts, then saved through the same checks as any edit
        dur = float(tpl.get("dur") or 5)
        mid = add_media(_tpl_bg(tpl["id"], tpl), uid)["id"]
        pr["clips"] = [{"id": secrets.token_hex(4), "media": mid, "in": 0, "out": dur, "speed": 1, "volume": 1, "fit": "cover"}]
        pr["texts"] = []
        for t in tpl.get("texts") or []:
            st = float(t.get("start") or 0)
            pr["texts"].append({"x": 0.5, "y": 0.5, "size": 60, "color": "#ffffff", "bg": "", "font": "bold", "anim": "pop", "stroke": True, **t,
                                "id": secrets.token_hex(3), "start": st, "dur": float(t.get("dur") or dur - st)})
        return save(pr["id"], pr, uid, False)
    return pr


def _append(pr: dict, mid: str) -> None:
    it = media().get(mid)
    if not it:
        return
    if it["kind"] == "audio":
        pr["audio"].append({"id": secrets.token_hex(4), "media": mid, "start": 0, "in": 0, "out": it["duration"], "volume": 1})
    else:
        out = it["duration"] if it["kind"] == "video" else 3
        pr["clips"].append({"id": secrets.token_hex(4), "media": mid, "in": 0, "out": out, "speed": 1, "volume": 1, "fit": "cover"})


def _from_job(pr: dict, job: dict) -> None:
    """Open an automatic edit by hand: its cuts become clips of the original, its captions become text items."""
    meta = _read(Path(job["output"]).with_suffix(".json"), {}) or {}
    src = add_media(job["input"], pr["owner"])
    aspect = (job.get("opts") or {}).get("aspect")
    if aspect in SIZES:
        pr["w"], pr["h"] = SIZES[aspect]
    elif src.get("w") and src.get("h"):
        pr["w"], pr["h"] = SIZES["9:16"] if src["h"] > src["w"] else SIZES["16:9"]
    speed = float((meta.get("options") or {}).get("speed") or 1)
    ranges = meta.get("cuts") or [[0, src["duration"]]]
    for a, b in ranges:
        pr["clips"].append({"id": secrets.token_hex(4), "media": src["id"], "in": round(a, 3), "out": round(b, 3),
                            "speed": speed, "volume": 1, "fit": "cover"})
    # captions: 3-word groups on the new (cut) timeline
    starts, acc = [], 0.0
    for a, b in ranges:
        starts.append((a, b, acc))
        acc += (b - a) / speed
    words = []
    for w in meta.get("words") or []:
        for a, b, at in starts:
            if a <= w["s"] < b:
                words.append((at + (w["s"] - a) / speed, at + (min(w["e"], b) - a) / speed, w["w"]))
                break
    groups: list[list] = []
    for w in words:  # up to 3 words, and a new caption after a pause
        if not groups or len(groups[-1]) >= 3 or w[0] - groups[-1][-1][1] > 0.7:
            groups.append([])
        groups[-1].append(w)
    for g in groups:
        pr["texts"].append({"id": secrets.token_hex(4), "text": " ".join(x[2] for x in g).strip(), "start": round(g[0][0], 2),
                            "dur": round(max(0.4, min(g[-1][1] - g[0][0], 1.2 * len(g) + 0.6)), 2), "x": 0.5, "y": 0.78, "size": 64,
                            "color": "#ffffff", "bg": "", "font": "bold", "anim": "pop", "stroke": True, "cap": True})


def overlap(clips: list[dict], i: int) -> float:
    """How long clip i overlaps the one before it (cross transitions)."""
    if i == 0:
        return 0.0
    tr = clips[i].get("trans") or {}
    return float(tr.get("dur", 0)) if tr.get("kind") in OVERLAP else 0.0


def clip_starts(clips: list[dict]) -> list[float]:
    out, t = [], 0.0
    for i, c in enumerate(clips):
        t -= overlap(clips, i)
        out.append(t)
        t += (c["out"] - c["in"]) / c["speed"]
    return out


def duration(pr: dict) -> float:
    cl = pr.get("clips", [])
    st = clip_starts(cl)
    main = (st[-1] + (cl[-1]["out"] - cl[-1]["in"]) / cl[-1]["speed"]) if cl else 0
    ends = [main] + [t["start"] + t["dur"] for t in pr.get("texts", [])] +            [a["start"] + (a["out"] - a["in"]) for a in pr.get("audio", [])] +            [o["start"] + o["dur"] for o in pr.get("overlays", [])]
    return round(max(ends), 3)


def _look(v) -> dict:
    """Keep only HyperFrames grading keys with legal values."""
    v = v if isinstance(v, dict) else {}
    out: dict = {}
    if v.get("preset") in PRESETS:
        out["preset"] = v["preset"]
        out["intensity"] = _num(v.get("intensity"), 0, 1, 1)
    for group, keys in (("adjust", ADJUST), ("details", DETAILS), ("effects", EFFECTS)):
        g = {k: round(_num((v.get(group) or {}).get(k), lo, hi, 0), 3) for k, (lo, hi) in keys.items()
             if _num((v.get(group) or {}).get(k), lo, hi, 0)}
        if g:
            out[group] = g
    if isinstance(v.get("filter"), str) and v["filter"] in FILTERS:
        out["filter"] = v["filter"]
        out["famt"] = round(_num(v.get("famt"), 0, 1, 1), 3)
    if "intensity" not in out and v.get("intensity") is not None:
        out["intensity"] = _num(v.get("intensity"), 0, 1, 1)
    wheels = {}
    for z in ("shadows", "midtones", "highlights"):
        w = (v.get("wheels") or {}).get(z) if isinstance(v.get("wheels"), dict) else None
        if isinstance(w, dict):
            q = {"hue": round(_num(w.get("hue"), 0, 359.99, 0), 2), "amount": round(_num(w.get("amount"), 0, 1, 0), 3),
                 "level": round(_num(w.get("level"), -1, 1, 0), 3)}
            if q["amount"] or q["level"]:
                wheels[z] = q
    if wheels:
        out["wheels"] = wheels
    curves = {}
    for ch in ("master", "red", "green", "blue"):
        pts = (v.get("curves") or {}).get(ch) if isinstance(v.get("curves"), dict) else None
        if isinstance(pts, list) and 2 <= len(pts) <= 16:
            ok = sorted({round(_num(q[0], 0, 1, 0), 4): round(_num(q[1], 0, 1, 0), 4) for q in pts
                         if isinstance(q, (list, tuple)) and len(q) == 2}.items())
            if len(ok) >= 2 and ok[0][0] == 0 and ok[-1][0] == 1:
                curves[ch] = [list(q) for q in ok]
    if curves:
        out["curves"] = curves
    hue = {}
    for ch, lim in (("hueVsHue", 180), ("hueVsSaturation", 1), ("hueVsLuma", 1)):
        pts = (v.get("hueCurves") or {}).get(ch) if isinstance(v.get("hueCurves"), dict) else None
        if isinstance(pts, list) and 3 <= len(pts) <= 16:
            ok = sorted({round(_num(q[0], 0, 359.99, 0), 2): round(_num(q[1], -lim, lim, 0), 4) for q in pts
                         if isinstance(q, (list, tuple)) and len(q) == 2}.items())
            if len(ok) >= 3:
                hue[ch] = [list(q) for q in ok]
    if hue:
        out["hueCurves"] = hue
    return out


def _ramp_info(v) -> dict | None:
    """Curve speed on a clip: the preset and the source range it was made from (to undo it)."""
    if not isinstance(v, dict) or (v.get("name") not in RAMPS and v.get("name") not in SMOOTH):
        return None
    return {"name": v["name"], "in": round(_num(v.get("in"), 0, 36000, 0), 3), "out": round(_num(v.get("out"), 0, 36000, 0), 3)}


def _fades(it: dict) -> str:
    """HyperFrames audio fade attributes (seconds), empty when there is no fade."""
    return "".join(f' data-fade-{k}="{it[f"fade{k.title()}"]}"' for k in ("in", "out") if it.get(f"fade{k.title()}"))


def _num(v, lo, hi, d):
    try:
        return max(lo, min(hi, float(v)))
    except Exception:
        return d


def _tf(v) -> dict:
    """Clip transform: scale, position (share of the frame), rotation, flips, opacity, blend, crop / mask, colour key."""
    v = v if isinstance(v, dict) else {}
    crop = v.get("crop") if isinstance(v.get("crop"), dict) else {}
    return {"s": _num(v.get("s"), 0.1, 4, 1), "x": _num(v.get("x"), -1, 1, 0), "y": _num(v.get("y"), -1, 1, 0),
            "r": _num(v.get("r"), -360, 360, 0), "fh": bool(v.get("fh")), "fv": bool(v.get("fv")), "op": _num(v.get("op"), 0, 1, 1),
            "blend": v.get("blend") if v.get("blend") in BLENDS else "normal",
            "crop": {k: _num(crop.get(k), 0, 0.45, 0) for k in "ltrb"}, "mask": "ellipse" if v.get("mask") == "ellipse" else "rect",
            "key": v.get("key") if re.fullmatch(r"#[0-9a-fA-F]{6}", str(v.get("key", ""))) else "",
            "keyStrength": _num(v.get("keyStrength"), 0.02, 0.6, 0.15), "auto": bool(v.get("auto"))}


def _kf(v, d: float) -> dict:
    """Keyframes per property: [[time in the clip (s), value], ...] sorted by time."""
    out = {}
    if isinstance(v, dict):
        for k, (lo, hi) in KF_PROPS.items():
            pts = v.get(k)
            if not isinstance(pts, list):
                continue
            ok = {}
            for q in pts[:200]:
                if isinstance(q, (list, tuple)) and len(q) in (2, 3, 6):
                    ez = []
                    if len(q) == 3 and q[2] == -1:
                        ez = [-1]  # hold until the next keyframe
                    elif len(q) == 6:  # cubic Bezier easing to the next keyframe
                        ez = [round(_num(q[2], 0, 1, 0), 3), round(_num(q[3], -0.5, 1.5, 0), 3), round(_num(q[4], 0, 1, 1), 3), round(_num(q[5], -0.5, 1.5, 1), 3)]
                    ok[round(_num(q[0], 0, d, 0), 3)] = [_num(q[1], lo, hi, lo), *ez]
            if ok:
                out[k] = [[t, *ok[t]] for t in sorted(ok)]
    return out


def _bez(x1: float, y1: float, x2: float, y2: float, u: float) -> float:
    """Cubic Bezier easing, as in the editor (and CSS cubic-bezier)."""
    f = lambda a, b, s: 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3
    lo, hi = 0.0, 1.0
    for _ in range(30):
        m = (lo + hi) / 2
        lo, hi = (m, hi) if f(x1, x2, m) < u else (lo, m)
    return f(y1, y2, (lo + hi) / 2)


def _kf_ease(q: list, u: float) -> float:
    if len(q) == 3 and q[2] == -1:
        return 1.0 if u >= 1 else 0.0
    if len(q) >= 6:
        return _bez(q[2], q[3], q[4], q[5], u)
    return u


def _tag(x: dict) -> dict:
    """What a menu puts on an item on the timeline: its colour, a flag, and the group of items it is linked with."""
    out = {k: x[k] for k in ("col", "flag") if re.fullmatch(r"#[0-9a-fA-F]{6}", str(x.get(k) or ""))}
    if re.fullmatch(r"[0-9a-z]{4,12}", str(x.get("lk") or "")):
        out["lk"] = x["lk"]
    if x.get("off"):  # switched off: stays on the timeline, is neither shown nor heard
        out["off"] = True
        if x.get("gap"):  # an empty place of the track-locked timeline
            out["gap"] = True
    if _num(x.get("lt"), 0, 36000, 0):  # cut from a longer piece: seconds that ran before this part
        out["lt"] = round(_num(x.get("lt"), 0, 36000, 0), 4)
    if _num(x.get("li"), 0, 36000, 0):  # the same, but only for a cut: a start effect goes on there, after a trim it plays from its beginning
        out["li"] = round(_num(x.get("li"), 0, 36000, 0), 4)
    if _num(x.get("le"), 0, 36000, 0):  # seconds a cut took off its end: a start effect keeps its speed in a short first piece
        out["le"] = round(_num(x.get("le"), 0, 36000, 0), 4)
    return out


def _gone(v) -> dict:
    """How long a repeating animation had run when its item was cut, so it goes on where it was."""
    n = round(_num(v, -10, 36000, 0), 4)  # below 0: it starts that much later
    return {"lo": n} if n else {}


def _burn(v) -> list:
    """Data shown over the viewer (timecode, clip name, date, a text), and burned into the export when asked for."""
    from . import studio_deliver as D
    out = []
    for b in v[:6] if isinstance(v, list) else []:
        if isinstance(b, dict) and b.get("k") in D.BURNS and b.get("at") in D.PLACES:
            out.append({"k": b["k"], "at": b["at"], **({"t": str(b.get("t") or "")[:80]} if b["k"] == "text" else {})})
    return out


def _clean_clips(raw: list, m: dict) -> list:
    """Every value of every clip checked (the project's clips, and a compound clip's own clips when it is edited)."""
    clips = []
    for c in raw[:MAX_ITEMS]:
        it = m.get(str(c.get("media")))
        if not it or it["kind"] == "audio":
            continue
        top = it["duration"] if it["kind"] == "video" else 3600
        a = _num(c.get("in"), 0, top, 0)
        b = _num(c.get("out"), a + 0.05, top if it["kind"] == "video" else 3600, top)
        clips.append({"id": str(c.get("id") or secrets.token_hex(4))[:12], "media": c["media"], "in": round(a, 3),
                      "out": round(b, 3), "speed": _num(c.get("speed"), 0.25, 4, 1), "volume": _num(c.get("volume"), 0, 2, 1),
                      "fit": c.get("fit") if c.get("fit") in ("contain", "fill") else "cover", "look": _look(c.get("look")),
                      "motion": c.get("motion") if c.get("motion") in MOTIONS else "none", "bgblur": bool(c.get("bgblur")),
                      "trans": _trans(c.get("trans")), "fx": _num(c.get("fx"), 0, 1, 0.5), "fy": _num(c.get("fy"), 0, 1, 0.5),
                      "denoise": bool(c.get("denoise")) and it["kind"] == "video" and bool(it.get("has_audio")),
                      "tf": _tf(c.get("tf")), "kf": _kf(c.get("kf"), (b - a) / _num(c.get("speed"), 0.25, 4, 1)),
                      "orig": str(c.get("orig")) if str(c.get("orig", "")) in m else "",
                      "fadeIn": round(_num(c.get("fadeIn"), 0, 10, 0), 2), "fadeOut": round(_num(c.get("fadeOut"), 0, 10, 0), 2),
                      "ca": {k: v for k, v in (("in", (c.get("ca") or {}).get("in")), ("out", (c.get("ca") or {}).get("out")),
                                                   ("loop", (c.get("ca") or {}).get("loop")))
                             if v and v in {"in": MOTION["in"], "out": MOTION["out"], "loop": MOTION["loop"]}[k]} | (_gone(c["ca"].get("lo")) if c["ca"].get("loop") in MOTION["loop"] else {})
                      if isinstance(c.get("ca"), dict) else {},
                      "mk": _mk(c.get("mk")),
                      "sub": _sub(c.get("sub")), **_mc(c.get("mc"), m),
                      "ramp": _ramp_info(c.get("ramp")), "off": bool(c.get("off")), "voice": _voice_opts(c.get("voice")),
                      "lut": _lut_opts(c.get("lut")), "efx": _efx_opts(c.get("efx")), **_seq(c.get("seq")), **studio_gfx.clip(c, m, _look), **studio_mix.of(c), **_tag(c),
                      **({"rc": True} if c.get("rc") else {})})
    for i in range(1, len(clips)):  # a cross transition can't be longer than either clip
        tr = clips[i]["trans"]
        room = min((clips[i - 1]["out"] - clips[i - 1]["in"]) / clips[i - 1]["speed"],
                   (clips[i]["out"] - clips[i]["in"]) / clips[i]["speed"]) - 0.05
        tr["dur"] = round(max(0.1, min(tr["dur"], room)), 3)
    if clips:
        clips[0]["trans"] = {"kind": "none", "dur": 0.5}
    return clips


def _snapshot(pr: dict, label: str = "", force: bool = False, uid: str = "", pin: bool = False) -> None:
    """Keeps the project as it was: at most one version every HISTORY_GAP seconds, the newest HISTORY_KEEP."""
    if not any(pr.get(k) for k in ("clips", "texts", "audio", "overlays", "adjust")):
        return  # an empty project (a new one, or a template before it is filled in) is nothing to go back to
    folder = HISTORY / pr["id"]
    gap, most = HISTORY_GAP, HISTORY_KEEP
    if uid:  # Preferences > Project Save and Load
        from . import studio_set
        p = studio_set.full(uid)
        if not p["backup"] and not force:
            return
        gap, most = p["every"] * 60, int(p["keep"])
    folder.mkdir(parents=True, exist_ok=True)
    have = sorted(folder.glob("*.json"))
    now = int(time.time() * 1000)
    if have and not force and now - int(have[-1].stem) < gap * 1000:
        return
    keep = {k: v for k, v in pr.items() if k != "export"}
    _write(folder / f"{now}.json", {"at": now / 1000, "label": label, "project": keep} | ({"pin": True} if pin else {}))
    for old in have[: max(0, len(have) + 1 - most)]:
        if not (_read(old) or {}).get("pin"):  # a version the editor named stays until the project is deleted
            old.unlink(missing_ok=True)


def history(pid: str, uid: str, admin: bool) -> list[dict]:
    """Earlier versions of a project, newest first, with what was in each."""
    get(pid, uid, admin)
    out = []
    for f in sorted((HISTORY / pid).glob("*.json"), reverse=True):
        h = _read(f) or {}
        q = h.get("project") or {}
        out.append({"id": f.stem, "at": h.get("at", 0), "label": h.get("label", ""), "name": q.get("name", ""),
                    "clips": len(q.get("clips") or []), "texts": len(q.get("texts") or []), "audio": len(q.get("audio") or []),
                    "dur": round(duration(q), 2) if q.get("clips") is not None else 0})
    return out


def history_read(pid: str, hid: str, uid: str, admin: bool) -> dict:
    """One earlier version, only to look at (to compare two cuts); nothing changes."""
    get(pid, uid, admin)
    h = _read(HISTORY / pid / f"{hid}.json") if re.fullmatch(r"\d{10,16}", str(hid)) else None
    if not h or not isinstance(h.get("project"), dict):
        raise Problem("Version not found.")
    return {**{k: h["project"].get(k) or [] for k in ("clips", "texts", "audio", "overlays", "adjust", "marks")}, **{k: h["project"][k] for k in ("tracks", "mix", "master", "io", "groups", "gtl", "gshare") if h["project"].get(k)}}


def history_get(pid: str, hid: str, uid: str, admin: bool) -> dict:
    """One earlier version; the current one is kept first, so going back can be undone from the list."""
    cur = get(pid, uid, admin)
    if not re.fullmatch(r"\d{10,16}", str(hid)):
        raise Problem("Version not found.")
    h = _read(HISTORY / pid / f"{hid}.json")
    if not h or not isinstance(h.get("project"), dict):
        raise Problem("Version not found.")
    with _lock:
        _snapshot(cur, "Before going back", force=True)
    q = h["project"]
    return {**q, "id": cur["id"], "owner": cur["owner"], "export": cur.get("export", {})}


def save(pid: str, body: dict, uid: str, admin: bool) -> dict:
    """Store an edited project after checking every value."""
    with _lock:
        pr = get(pid, uid, admin)
        try:
            _snapshot(pr, uid=uid)
        except Exception:
            pass  # history is a help, never a reason to lose the save
        used = _used(pr)
        m = {k: v for k, v in media().items() if admin or v.get("owner") == uid or k in used}  # never another account's files
        pr["name"] = str(body.get("name") or pr["name"]).strip()[:40] or pr["name"]
        from . import studio_set
        if body.get("aspect") in SIZES:
            pr["w"], pr["h"] = SIZES[body["aspect"]]
        if isinstance(body.get("set", pr.get("set")), dict):  # Project Settings
            pr["set"] = studio_set.clean(body.get("set", pr.get("set")), "project")
            if not admin:
                pr["set"] = {k: v for k, v in pr["set"].items() if k not in ("cache", "sync", "syncdir")}
            res = pr["set"].get("res")
            if res and body.get("aspect") in SIZES and abs(pr["w"] / pr["h"] - int(res.split("x")[0]) / int(res.split("x")[1])) > 0.01:
                pr["set"].pop("res")  # the shape was changed in the viewer: the size follows it
            elif res:
                pr["w"], pr["h"] = studio_set.canvas(res)
            pr["fps"] = pr["set"].get("fps", 30)
        pr["bg"] = body.get("bg") if re.fullmatch(r"#[0-9a-fA-F]{6}", str(body.get("bg", ""))) else pr.get("bg", "#000000")
        clips = _clean_clips(list(body.get("clips") or []), m)
        texts = []
        for t in (body.get("texts") or [])[:MAX_ITEMS]:
            txt = str(t.get("text") or "").strip()[:300]
            if not txt:
                continue
            texts.append({"id": str(t.get("id") or secrets.token_hex(4))[:12], "text": txt,
                          "start": round(_num(t.get("start"), 0, 36000, 0), 3), "dur": round(_num(t.get("dur"), 0.2, 36000, 2), 3),
                          "x": _num(t.get("x"), 0, 1, 0.5), "y": _num(t.get("y"), 0, 1, 0.5), "size": _num(t.get("size"), 12, 400, 72),
                          "color": t.get("color") if re.fullmatch(r"#[0-9a-fA-F]{6}", str(t.get("color", ""))) else "#ffffff",
                          "bg": t.get("bg") if re.fullmatch(r"#[0-9a-fA-F]{6}", str(t.get("bg", ""))) else "",
                          "font": t.get("font") if t.get("font") in FONTS or re.fullmatch(r"[\w .&+'-]{1,60}", str(t.get("font") or "")) else "sans",
                          "anim": t.get("anim") if t.get("anim") in ANIMS else "fade", "stroke": bool(t.get("stroke")),
                          "cap": bool(t.get("cap")), **({"tr": True} if t.get("tr") else {}),
                          "out": t.get("out") if t.get("out") in OUTS else "", "loop": t.get("loop") if t.get("loop") in LOOPS else "", **_gone(t.get("lo")),
                          **{k: (t.get(k) if re.fullmatch(r"#[0-9a-fA-F]{6}", str(t.get(k, ""))) else "") for k in ("hl", "hbg", "said")},
                          "wm": t.get("wm") if t.get("wm") in WORD_MOVES else "pop",
                          "tfx": t.get("tfx") if t.get("tfx") in TEXTFX else "", **({"dz": t["dz"], **({"big": str(t["big"])[:80]} if t.get("big") else {}), **({"acc": t["acc"]} if re.fullmatch(r"#[0-9a-fA-F]{6}", str(t.get("acc", ""))) else {})} if t.get("dz") in DESIGNS else {}), **({"css": own} if (own := text_css(t.get("css"), _num(t.get("size"), 12, 400, 72))) else {}), **_row(t), **_path(t.get("path")),
                          **({"arc": round(_num(t.get("arc"), -1, 1, 0), 2)} if _num(t.get("arc"), -1, 1, 0) else {}),
                          **({"rd": round(_num(t.get("rd"), 0, 1, 0.3), 2)} if t.get("rd") is not None else {}),
                          **({"al": t["al"]} if t.get("al") in ("l", "r") else {}), **_tag(t)})
        audio = []
        for a in (body.get("audio") or [])[:MAX_ITEMS]:
            it = m.get(str(a.get("media")))
            if not it or it["kind"] == "image":
                continue
            i = _num(a.get("in"), 0, it["duration"], 0)
            audio.append({"id": str(a.get("id") or secrets.token_hex(4))[:12], "media": a["media"],
                          "start": round(_num(a.get("start"), 0, 36000, 0), 3), "in": round(i, 3),
                          "out": round(_num(a.get("out"), i + 0.05, it["duration"], it["duration"]), 3),
                          "volume": _num(a.get("volume"), 0, 2, 1), "denoise": bool(a.get("denoise")), "voice": _voice_opts(a.get("voice")),
                          "fadeIn": round(_num(a.get("fadeIn"), 0, 10, 0), 2), "fadeOut": round(_num(a.get("fadeOut"), 0, 10, 0), 2), **_row(a),
                          **({"duck": round(_num(a.get("duck"), 3, 30, 12), 1)} if a.get("duck") else {}), **studio_mix.of(a), **_tag(a)})
        overlays = []
        for o in (body.get("overlays") or [])[:MAX_ITEMS]:
            it = m.get(str(o.get("media")))
            if not it or it["kind"] == "audio":
                continue
            top = it["duration"] if it["kind"] == "video" else 36000
            overlays.append({"id": str(o.get("id") or secrets.token_hex(4))[:12], "media": o["media"],
                             "start": round(_num(o.get("start"), 0, 36000, 0), 3),
                             "dur": round(_num(o.get("dur"), 0.2, top if it["kind"] == "video" else 36000, min(top, 4)), 3),
                             "in": round(_num(o.get("in"), 0, max(0, top - 0.1), 0), 3),
                             "x": _num(o.get("x"), 0, 1, 0.5), "y": _num(o.get("y"), 0, 1, 0.5), "w": _num(o.get("w"), 0.05, 4, 0.4),
                             "opacity": _num(o.get("opacity"), 0, 1, 1), "round": bool(o.get("round")),
                             "anim": o.get("anim") if o.get("anim") in ANIMS else "pop", **({"out": o["out"]} if o.get("out") in ("none", "fade") else {}), "volume": _num(o.get("volume"), 0, 2, 0),
                             "key": o.get("key") if re.fullmatch(r"#[0-9a-fA-F]{6}", str(o.get("key", ""))) else "",
                             "keyStrength": _num(o.get("keyStrength"), 0.02, 0.6, 0.15), "look": _look(o.get("look")), **_row(o), **_path(o.get("path")), **studio_gfx.of(o, m), **studio_mix.of(o), **_tag(o)})
        adjust = []
        for x in (body.get("adjust") or [])[:MAX_ITEMS]:
            if isinstance(x, dict):
                adjust.append({"id": str(x.get("id") or secrets.token_hex(4))[:12], "start": round(_num(x.get("start"), 0, 36000, 0), 3),
                               "dur": round(_num(x.get("dur"), 0.1, 36000, 3), 3), **{k: round(_num(x.get(k), lo, hi, d), 3) for k, (lo, hi, d) in ADJ_LAYER.items()}, **_row(x), **studio_gfx.of(x, m), **_tag(x)})
        marks = []  # timeline markers: a time, a name, a colour and a note (editing only; not in the video)
        for x in (body.get("marks", pr.get("marks")) or [])[:MAX_ITEMS]:
            if isinstance(x, dict):
                marks.append({"id": str(x.get("id") or secrets.token_hex(4))[:12], "t": round(_num(x.get("t"), 0, 36000, 0), 3),
                              "name": str(x.get("name") or "").strip()[:60],
                              "color": x.get("color") if re.fullmatch(r"#[0-9a-fA-F]{6}", str(x.get("color", ""))) else "#f5b301",
                              "note": str(x.get("note") or "").strip()[:300],
                              **({"dur": round(_num(x.get("dur"), 0.1, 36000, 1), 3)} if x.get("dur") else {})})
        pr["marks"] = sorted(marks, key=lambda x: x["t"])
        io = body.get("io", pr.get("io"))  # In and Out on the timeline: [in, out], each may be missing
        io = [None if x is None else round(_num(x, 0, 36000, 0), 3) for x in io] if isinstance(io, list) and len(io) == 2 else [None, None]
        pr["io"] = io if any(x is not None for x in io) and not (None not in io and io[1] <= io[0]) else None
        if re.fullmatch(r"[0-9a-f]{6,16}", str(body.get("fam") or "")):  # timelines that belong together share one family id
            pr["fam"] = body["fam"]
        pr["burn"] = _burn(body.get("burn", pr.get("burn")))
        d = body.get("dlv")  # the Deliver page: the settings used last, and the owner's own presets
        if isinstance(d, dict) and len(json.dumps(d)) < 200000:
            pr["dlv"] = {"cur": d.get("cur") if isinstance(d.get("cur"), dict) else {}, "own": [x for x in d.get("own") or [] if isinstance(x, dict)][:40] if isinstance(d.get("own"), list) else []}
        ms = body.get("master", pr.get("master"))  # the whole film's sound: loudness target in LUFS
        lufs = (ms or {}).get("lufs") if isinstance(ms, dict) else None
        pr["master"] = {"lufs": round(float(lufs), 1)} if isinstance(lufs, (int, float)) and not isinstance(lufs, bool) and -40 <= lufs <= -5 else {}
        pr.update(studio_gfx.project(body, pr, m))
        pr["mix"] = studio_mix.clean(body.get("mix", pr.get("mix")))
        from . import studio_prod
        pr["prod"] = studio_prod.clean(body.get("prod", pr.get("prod")))
        pr.update(clips=clips, texts=texts, audio=audio, overlays=overlays, adjust=adjust, tracks=_tracks(body.get("tracks", pr.get("tracks"))),
                  cover=None if body.get("cover", pr.get("cover")) is None else round(_num(body.get("cover", pr.get("cover")), 0, 36000, 0), 3),
                  updated=time.time())
        _write(_pp(pid), pr)
        studio_set.push(pr, admin)
        return pr


# text anchored by its left or right edge instead of its centre (lower thirds); the editor does the same
ANCHOR = {"l": ";transform:translate(0,-50%);text-align:left", "r": ";transform:translate(-100%,-50%);text-align:right"}  # streaming / podcasts / TV


def level_loudness(path: Path, lufs: int) -> dict:
    """Brings a finished video's sound to a loudness target (two-pass EBU R128, true peak -1.5 dB); the picture is copied."""
    meas = subprocess.run(["ffmpeg", "-hide_banner", "-i", str(path), "-vn", "-af", f"loudnorm=I={lufs}:TP=-1.5:LRA=11:print_format=json",
                           "-f", "null", "-"], capture_output=True, text=True, errors="ignore", creationflags=NO_WINDOW, timeout=3600)
    m = re.search(r"\{[^{}]*\"input_i\"[^{}]*\}", meas.stderr)
    if not m:
        raise Problem("This video has no sound to level.")
    j = json.loads(m.group(0))
    if float(j["input_i"]) < -70:  # silence: nothing to level
        return {"before": None, "after": None}
    af = (f"loudnorm=I={lufs}:TP=-1.5:LRA=11:measured_I={j['input_i']}:measured_TP={j['input_tp']}:measured_LRA={j['input_lra']}:"
          f"measured_thresh={j['input_thresh']}:offset={j['target_offset']}:linear=true,aresample=48000")
    tmp = path.with_name(path.stem + ".level" + path.suffix)
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(path), "-map", "0:v?", "-map", "0:a:0", "-c:v", "copy", "-af", af,
                        "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(tmp)], capture_output=True, text=True,
                       errors="ignore", creationflags=NO_WINDOW, timeout=3600)
    if r.returncode or not tmp.exists():
        tmp.unlink(missing_ok=True)
        raise Problem("Could not level the sound. " + r.stderr.strip()[-200:])
    tmp.replace(path)
    return {"before": round(float(j["input_i"]), 1), "after": lufs}


def _trans(v) -> dict:
    v = v if isinstance(v, dict) else {}
    return {"kind": v.get("kind") if v.get("kind") in TRANS else "none", "dur": round(_num(v.get("dur"), 0.1, 2, 0.5), 3)}


def delete(pid: str, uid: str, admin: bool) -> None:
    _mine(pid, uid, admin)  # a project whose password was forgotten can still be thrown away, only not opened
    if pid in _renders:
        raise Problem("Wait for the export to finish first.")
    if RENDERS / pid in _previews:
        stop_previews()  # it can no longer be stopped once its folder is gone
    _pp(pid).unlink(missing_ok=True)
    shutil.rmtree(RENDERS / pid, ignore_errors=True)
    shutil.rmtree(DATA / "chunks" / pid, ignore_errors=True)
    shutil.rmtree(HISTORY / pid, ignore_errors=True)
    from . import studio_prod
    studio_prod.forget(pid)


# ── HyperFrames composition ──────────────────────────────────────────────────
def _link(src: Path, dst: Path) -> None:
    if dst.exists():
        return
    try:
        os.link(src, dst)  # same drive: no copy, no extra space
    except OSError:
        shutil.copy2(src, dst)


def _keyed(src: Path, mid: str, color: str, strength: float, kind: str) -> Path:
    """A copy of an overlay with its green (or any colour) background made see-through. Made once and kept."""
    KEYED.mkdir(parents=True, exist_ok=True)
    tag = f"{mid}-{color[1:]}-{int(strength * 100)}"
    if kind == "image":
        out = KEYED / f"{tag}.png"
        if not out.exists():
            from PIL import Image
            im = Image.open(src).convert("RGBA")
            kr, kg, kb = (int(color[i:i + 2], 16) for i in (1, 3, 5))
            lim = 442 * strength * 1.6
            px = [(r, g, b, 0 if ((r - kr) ** 2 + (g - kg) ** 2 + (b - kb) ** 2) ** 0.5 < lim else a)
                  for r, g, b, a in im.getdata()]
            im.putdata(px)
            im.save(out)
        return out
    out = KEYED / f"{tag}.webm"
    if not out.exists():
        tmp = out.with_suffix(".part.webm")
        r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-vf",
                            f"scale='min(1280,iw)':-2,chromakey=0x{color[1:]}:{strength}:0.08,format=yuva420p",
                            "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-auto-alt-ref", "0", "-b:v", "5M",
                            "-deadline", "realtime", "-cpu-used", "8", "-an", str(tmp)],
                           capture_output=True, text=True, creationflags=NO_WINDOW)
        if r.returncode or not tmp.exists():
            raise Problem("Could not remove the background colour: " + r.stderr.strip()[-200:])
        os.replace(tmp, out)
    return out


def _ff(args: list, out: Path, what: str) -> Path:
    tmp = out.with_name(out.stem + ".part" + out.suffix)
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", *args, str(tmp)], capture_output=True, text=True, creationflags=NO_WINDOW)
    if r.returncode or not tmp.exists():
        tmp.unlink(missing_ok=True)
        raise Problem(f"Could not {what}: " + (r.stderr.strip()[-200:] or "ffmpeg failed"))
    os.replace(tmp, out)
    return out


def derive(mid: str, op: str, at: float, uid: str, admin: bool, to: float = 0) -> dict:
    """Make a new media item from one the user owns: reversed or stabilised video, or a still frame.
    Made once and kept; the original file is never changed."""
    if not may_use(mid, uid, admin):
        raise Problem("Media not found.")
    it = media().get(mid)
    if not it:
        raise Problem("Media not found.")
    src, stem = Path(it["path"]), Path(it["name"]).stem[:60]
    folder = DERIVED / mid
    folder.mkdir(parents=True, exist_ok=True)
    enc = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p"]
    snd = ["-c:a", "aac", "-b:a", "192k"] if it.get("has_audio") else ["-an"]
    if op == "freeze":
        if it["kind"] == "image":
            return {"id": mid, **it}
        if it["kind"] != "video":
            raise Problem("Pick a video clip.")
        t = max(0.0, min(float(at), max(0.0, it["duration"] - 0.05)))
        out = folder / f"{stem} frame {t:.2f}s.png"
        if not out.exists():
            _ff(["-ss", f"{t:.3f}", "-i", str(src), "-frames:v", "1"], out, "grab the frame")
    elif op == "reverse":
        if it["kind"] != "video":
            raise Problem("Only videos can be reversed.")
        out = folder / f"{stem} reversed.mp4"
        if not out.exists():
            # reverse in 4-second pieces so long clips do not fill the memory, then join them last-first
            parts, k, dur = [], 0, it["duration"]
            while k * 4 < dur:
                pp = folder / f"rev{k:04d}.mp4"
                _ff(["-ss", str(k * 4), "-t", "4", "-i", str(src), "-vf", "reverse",
                     *(["-af", "areverse"] if it.get("has_audio") else []), *enc, *snd], pp, "reverse the video")
                parts.append(pp)
                k += 1
            lst = folder / "rev.txt"
            lst.write_text("".join(f"file '{p.name}'\n" for p in reversed(parts)), encoding="utf-8")
            try:
                _ff(["-f", "concat", "-safe", "0", "-i", str(lst), "-c", "copy"], out, "reverse the video")
            finally:
                for p in parts:
                    p.unlink(missing_ok=True)
                lst.unlink(missing_ok=True)
    elif op == "stabilize":
        if it["kind"] != "video":
            raise Problem("Only videos can be stabilised.")
        out = folder / f"{stem} steady.mp4"
        if not out.exists():
            # two passes (vidstab): measure the shake, then move each frame back along a smoothed path and zoom
            # in just enough to hide the edges. The measurements file sits next to the output (a plain name, so
            # ffmpeg's filter text needs no Windows-path escaping).
            trf = folder / "shake.trf"
            r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-vf", "vidstabdetect=shakiness=6:accuracy=12:result=shake.trf",
                                "-f", "null", "-"], cwd=folder, capture_output=True, text=True, creationflags=NO_WINDOW)
            if r.returncode or not trf.exists():
                _ff(["-i", str(src), "-vf", "deshake=rx=48:ry=48:edge=mirror,scale=trunc(iw/2)*2:trunc(ih/2)*2", *enc, *snd], out, "stabilise the video")
            else:
                try:
                    tmp = folder / "steady.part.mp4"
                    r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-vf",
                                        "vidstabtransform=input=shake.trf:smoothing=24:optzoom=1:zoomspeed=0.2:interpol=bicubic,unsharp=5:5:0.6,scale=trunc(iw/2)*2:trunc(ih/2)*2",
                                        *enc, *snd, tmp.name], cwd=folder, capture_output=True, text=True, creationflags=NO_WINDOW)
                    if r.returncode or not tmp.exists():
                        tmp.unlink(missing_ok=True)
                        raise Problem("Could not stabilise the video: " + (r.stderr.strip()[-200:] or "ffmpeg failed"))
                    os.replace(tmp, out)
                finally:
                    trf.unlink(missing_ok=True)
    elif op == "cutout":
        from . import cutout
        if it["kind"] not in ("video", "image"):
            raise Problem("Pick a video or picture clip.")
        out = folder / f"{stem} cutout.{'png' if it['kind'] == 'image' else 'webm'}"
        if not out.exists():
            try:
                if it["kind"] == "image":
                    cutout.cut_image(src, out)
                else:
                    cutout.cut_video(src, out, float(it.get("duration") or 0), bool(it.get("has_audio")))
            except Problem:
                raise
            except Exception as e:  # noqa: BLE001 - shown to the user
                raise Problem(str(e)[:300] or "Could not remove the background.")
    elif op == "deflicker":
        if it["kind"] != "video":
            raise Problem("Remove flicker works on video clips.")
        out = folder / f"{stem} deflickered.mp4"
        if not out.exists():  # evens out the brightness from frame to frame (lights on mains power, time-lapses)
            _ff(["-i", str(src), "-vf", "deflicker=size=9:mode=pm,scale=trunc(iw/2)*2:trunc(ih/2)*2", *enc, *snd], out, "remove the flicker")
    elif re.fullmatch(r"mblur-[2-8]", op):
        if it["kind"] != "video":
            raise Problem("Motion blur works on video clips.")
        n = int(op[6:])
        out = folder / f"{stem} motion blur {n}.mp4"
        if not out.exists():  # each frame blended with its neighbours: movement smears, still parts stay sharp
            w = " ".join(str(min(k + 1, n - k)) for k in range(n))
            _ff(["-i", str(src), "-vf", f"tmix=frames={n}:weights='{w}',scale=trunc(iw/2)*2:trunc(ih/2)*2", *enc, *snd], out, "add motion blur")
    elif re.fullmatch(r"retouch-\d{1,3}-\d{1,3}(-[fsc]-\d{1,3}-\d{1,3})?", op):
        from . import studio_fix
        if it["kind"] not in ("video", "image"):
            raise Problem("Face retouch works on video and picture clips.")
        bits = op.split("-")[1:]
        sm, br = (min(100, int(v)) for v in bits[:2])
        where, slim, body = (bits[2], min(100, int(bits[3])), min(100, int(bits[4]))) if len(bits) == 5 else ("c", 0, 0)
        if not (sm or br or slim or body):
            raise Problem("Turn up one of the sliders first.")
        tag = f"{sm}-{br}" if len(bits) == 2 else f"{sm}-{br}-{where}-{slim}-{body}"
        out = folder / f"{stem} retouch {tag}.{'png' if it['kind'] == 'image' else 'mp4'}"
        if not out.exists():
            studio_fix.retouch(src, out, sm, br, where, slim, body)
    elif op.startswith("ramp-") and op[5:] in RAMPS:
        if it["kind"] != "video":
            raise Problem("Curve speed works on video clips.")
        a = max(0.0, min(float(at), it["duration"] - 0.2))
        b = max(a + 0.2, min(float(to or it["duration"]), it["duration"]))
        out = folder / f"{stem} {op} {a:.2f}-{b:.2f}.mp4"
        if not out.exists():
            _ramp(src, out, a, b, RAMPS[op[5:]], folder, enc, snd, bool(it.get("has_audio")))
    elif op in SMOOTH:
        if it["kind"] != "video":
            raise Problem("Smooth slow motion works on video clips.")
        k = SMOOTH[op]
        a = max(0.0, min(float(at), it["duration"] - 0.2))
        b = max(a + 0.2, min(float(to or it["duration"]), it["duration"], a + 20))
        out = folder / f"{stem} smooth {k}x {a:.2f}-{b:.2f}.mp4"
        if not out.exists():
            fps = max(24, min(60, round(_fps(src) or 30)))
            # new in-between frames from the optical flow between frames (RAFT on the GPU), so it plays smooth, not in steps
            from . import studio_flow, studio_tools
            with studio_tools._gpu:
                try:
                    studio_flow.slow(src, out, a, b, k, fps, bool(it.get("has_audio")), enc, ["-c:a", "aac", "-b:a", "192k"])
                except studio_flow.FlowError as e:
                    raise Problem(str(e))
    else:
        raise Problem("Unknown tool.")
    return add_media(out, uid)


SMOOTH = {"smooth-2": 2, "smooth-4": 4, "smooth-8": 8}  # smooth slow motion: how many times slower (at most 20 s of the source)


def _fps(src: Path) -> float:
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=avg_frame_rate", "-of", "csv=p=0", str(src)],
                       capture_output=True, text=True, creationflags=NO_WINDOW)
    try:
        n, d = (r.stdout.strip() or "0/1").split("/")
        return float(n) / float(d or 1)
    except (ValueError, ZeroDivisionError):
        return 0.0


# Curve speed presets: speed at evenly spaced points across the clip (smoothly joined).
RAMPS = {"montage": [1, 3, 0.4, 3, 1], "hero": [2.5, 2.5, 0.3, 2.5, 2.5], "bullet": [3, 0.25, 0.25, 0.25, 3],
         "jump": [1, 1, 6, 1, 1], "flash-in": [5, 2, 1, 1, 1], "flash-out": [1, 1, 1, 2, 5]}


def ramp_speed(pts: list, u: float) -> float:
    """Speed at position u (0..1) of the clip: cosine-smoothed between the preset points."""
    import math
    x = max(0.0, min(1.0, u)) * (len(pts) - 1)
    i = min(int(x), len(pts) - 2)
    k = (1 - math.cos((x - i) * math.pi)) / 2
    return pts[i] + (pts[i + 1] - pts[i]) * k


def _atempo(sp: float) -> str:
    """atempo only takes 0.5..2 per stage, so chain stages."""
    st = []
    while sp > 2:
        st.append("atempo=2"); sp /= 2
    while sp < 0.5:
        st.append("atempo=0.5"); sp /= 0.5
    st.append(f"atempo={sp:.4f}")
    return ",".join(st)


def _ramp(src: Path, out: Path, a: float, b: float, pts: list, folder: Path, enc: list, snd: list, has_audio: bool) -> None:
    """Cut [a, b] into short pieces, play each at its curve speed, then join them."""
    n = max(8, min(40, int((b - a) * 4)))
    parts = []
    try:
        for k in range(n):
            s0, ln = a + (b - a) * k / n, (b - a) / n
            sp = ramp_speed(pts, (k + 0.5) / n)
            pp = folder / f"ramp{k:03d}.mp4"
            _ff(["-ss", f"{s0:.4f}", "-t", f"{ln:.4f}", "-i", str(src),
                 "-vf", f"setpts=(PTS-STARTPTS)/{sp:.4f},fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2",
                 *(["-af", f"asetpts=PTS-STARTPTS,{_atempo(sp)}"] if has_audio else []), *enc, *snd], pp, "change the speed")
            parts.append(pp)
        lst = folder / "ramp.txt"
        lst.write_text("".join(f"file '{x.name}'\n" for x in parts), encoding="utf-8")
        try:
            _ff(["-f", "concat", "-safe", "0", "-i", str(lst), "-c", "copy"], out, "change the speed")
        finally:
            lst.unlink(missing_ok=True)
    finally:
        for x in parts:
            x.unlink(missing_ok=True)


def _clean(mid: str) -> Path:
    from . import studio_ai
    return studio_ai.clean(mid)


def _voice_opts(v) -> dict:
    from . import studio_ai
    return studio_ai.voice_opts(v)


def _efx_opts(v) -> list:
    out = []
    for e in (v if isinstance(v, list) else [])[:6]:
        if isinstance(e, dict) and e.get("id") in EFX and e["id"] not in {x["id"] for x in out}:
            out.append({"id": e["id"], "amt": round(_num(e.get("amt"), 0.05, 1, 0.7), 3)})
    return out


def _px(t: str, sc: float = 1) -> str:
    """{N} in an effect's CSS -> pixels at this size."""
    return re.sub(r"\{(-?[\d.]+)\}", lambda m: f"{round(float(m.group(1)) * sc, 2)}px", t)


def _efx_filter(e: dict, a: float) -> str:
    units = {"blur": "px", "hue-rotate": "deg"}
    f = [f"{fn}({round(base + per * a, 3)}{units.get(fn, '')})" for fn, base, per in e.get("f", [])]
    if e.get("fs"):  # body effects: drop-shadows in px, bigger with the amount
        f.append(_px(e["fs"], 0.4 + 0.6 * a))
    if e.get("svg"):
        f.append(f"url(#{e['svg']})")
    return " ".join(f)


def _loop(sel: str, a: dict, b: dict, lp: dict, start: float, dur: float, yoyo: bool, gone: float = 0) -> str:
    """A move that repeats until its clip ends, cut off exactly there (loopK in Editor.tsx draws the same). gone: how long it had run before a cut."""
    if dur <= 0:
        return ""
    y = ",yoyo:true" if yoyo else ""
    n = math.ceil((dur + gone) / lp["d"])
    return (f'tl.fromTo(gsap.fromTo("{sel}",{json.dumps(a)},{{...{json.dumps(b)},duration:{lp["d"]},ease:"{lp["ease"]}",repeat:{n}{y},paused:true,immediateRender:false}}),'
            f'{{totalTime:{round(gone, 4)}}},{{totalTime:{round(dur + gone, 4)},duration:{round(dur, 4)},ease:"none",immediateRender:false}},{start});')


def _efx_html(i: int, c: dict, t0: float, d: float, tl: list) -> tuple[str, str]:
    """Wrappers (opening, closing) around a clip's picture for its effects, plus their GSAP moves."""
    op, cl = "", ""
    for n, x in enumerate(c.get("efx") or []):
        e, a = EFX[x["id"]], x["amt"]
        f = _efx_filter(e, a)
        hide = "visibility:hidden;" if n == 0 else ""  # the effect only shows while its clip plays
        op += f'<div class="fk" id="k{i}_{n}"' + (f' style="{hide}filter:{f}"' if f else (f' style="{hide}"' if hide else "")) + ">"
        if n == 0:
            tl.append(f'tl.set("#k{i}_0",{{visibility:"visible"}},{t0});')
            tl.append(f'tl.set("#k{i}_0",{{visibility:"hidden"}},{round(t0 + d, 4)});')
        cl = "</div>" + cl
        lp = e.get("loop")
        one = ("s", "sx", "sy")
        if lp and lp.get("at") in ("in", "out"):  # once at the start or the end of the clip
            to = {k: (v - (1 if k in one else 0)) * a + (1 if k in one else 0) for k, v in lp["to"].items()}
            a0, a1 = (_gs(to), _rest(to)) if lp["at"] == "in" else (_rest(to), _gs(to))
            tl.append(_once(f"#k{i}_{n}", a0, a1, lp, t0, d, c.get("li", 0), c.get("le", 0)))
        elif lp:
            to = {k: (v - (1 if k in one else 0)) * a + (1 if k in one else 0) for k, v in lp["to"].items()}
            tl.append(_loop(f"#k{i}_{n}", _rest(to), _gs(to), lp, t0, d, lp.get("yoyo", True), c.get("lt", 0)))
    lay = ""
    for n, x in enumerate(c.get("efx") or []):
        e, a = EFX[x["id"]], x["amt"]
        for j, o in enumerate(e.get("ov", [])):
            sid = f"q{i}_{n}_{j}"
            st = f"background:{_px(o['bg'])};opacity:{round(o.get('o', 1) * a, 3)};"
            if o.get("size"):
                st += f"background-size:{_px(o['size'])};"
            if o.get("blend"):
                st += f"mix-blend-mode:{o['blend']};"
            if o.get("bf"):
                st += f"backdrop-filter:{_px(o['bf'])};-webkit-backdrop-filter:{_px(o['bf'])};"
            if o.get("mask"):
                st += f"mask-image:{_px(o['mask'])};-webkit-mask-image:{_px(o['mask'])};"
            lay += f'<div class="fq" id="{sid}" style="{st}"></div>'
            lp = o.get("loop")
            once = bool(lp) and lp.get("at") in ("in", "out")
            if lp:
                a0, a1 = {}, {}
                if "o" in lp:
                    a0["opacity"], a1["opacity"] = (round(v * o.get("o", 1) * a, 3) for v in lp["o"])
                if "bgp" in lp:
                    a0["backgroundPosition"], a1["backgroundPosition"] = (_px(v) for v in lp["bgp"])
                if not a0:
                    continue
                if once:
                    tl.append(_once(f"#{sid}", a0, a1, lp, t0, d, c.get("li", 0), c.get("le", 0)))
                else:
                    tl.append(_loop(f"#{sid}", a0, a1, lp, t0, d, lp.get("yoyo", True), c.get("lt", 0)))
    return op, lay + cl


def _lut_opts(v) -> dict:
    from . import studio_ai
    return studio_ai.lut_opts(v)


def _sound(it: dict) -> Path | None:
    """The processed copy a clip or audio track plays (noise removal, voice effect, LUT), or None for the file itself."""
    src = media().get(it["media"]) or {}
    has = src.get("kind") == "audio" or bool(src.get("has_audio"))
    den, vo, lut = bool(it.get("denoise")) and has, (it.get("voice") or {}) if has else {}, it.get("lut") or {}
    if src.get("kind") == "audio":
        lut = {}
    if not den and not vo and not lut:
        return None
    from . import studio_ai
    return studio_ai.voice(it["media"], den, vo, lut)


# ── auto ducking: music marked "duck" gets quieter wherever another sound (speech) plays ──
_levels: dict = {}


def _level(path: Path) -> "object":
    """Loudness of a sound file in dBFS, 20 values a second (8 kHz mono), kept per file."""
    import numpy as np
    key = (str(path), path.stat().st_mtime)
    if key not in _levels:
        r = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-vn", "-ac", "1", "-ar", "8000", "-f", "f32le", "-"],
                           capture_output=True, creationflags=NO_WINDOW, timeout=1800)
        a = np.frombuffer(r.stdout, np.float32)
        n = len(a) // 400
        rms = np.sqrt((a[:n * 400].reshape(n, 400).astype(np.float64) ** 2).mean(1)) if n else np.zeros(0)
        _levels[key] = 20 * np.log10(rms + 1e-7)
        if len(_levels) > 64:
            _levels.pop(next(iter(_levels)))
    return _levels[key]


def speech_regions(pr: dict) -> list[list[float]]:
    """Where on the timeline something other than ducked music makes sound: [[start, end], ...]."""
    import numpy as np
    trk = _tracks(pr.get("tracks"))
    m = media()
    src = []  # (sound file, media in, media out, timeline start, speed, volume)
    clips = [c for c in pr.get("clips") or [] if c.get("media") in m]
    if not trk["V"]["mute"]:
        for c, t0 in zip(clips, clip_starts(clips)):
            if c.get("volume", 1) > 0 and not c.get("off") and m[c["media"]].get("has_audio"):
                src.append((_sound(c) or Path(m[c["media"]]["path"]), c["in"], c["out"], t0, c.get("speed", 1), c["volume"]))
    for a in pr.get("audio") or []:
        if a.get("media") in m and not a.get("duck") and not a.get("off") and a.get("volume", 1) > 0 and not _off(trk, "A", a, "mute"):
            src.append((_sound(a) or Path(m[a["media"]]["path"]), a["in"], a["out"], a["start"], 1, a["volume"]))
    on = []
    for path, i, o, t0, sp, vol in src:
        try:
            lv = _level(Path(path))
        except Exception:
            continue
        if not len(lv):
            continue
        seg = lv[int(i * 20): int(o * 20) + 1] + 20 * math.log10(max(vol, 1e-3))
        if not len(seg):
            continue
        gate = max(-42.0, float(seg.max()) - 32)
        act = np.flatnonzero(seg > gate)
        if not len(act):
            continue
        # runs of loud windows -> timeline seconds
        cuts = np.flatnonzero(np.diff(act) > 1)
        for a0, a1 in zip(np.r_[act[0], act[cuts + 1]], np.r_[act[cuts], act[-1]]):
            on.append([t0 + (a0 / 20) / sp, t0 + ((a1 + 1) / 20) / sp + 0.25])  # +0.25 s: hold over short pauses
    on.sort()
    out: list[list[float]] = []
    for a, b in on:
        if out and a - out[-1][1] < 0.8:
            out[-1][1] = max(out[-1][1], b)
        else:
            out.append([a, b])
    return [[round(float(a), 2), round(float(b), 2)] for a, b in out if b - a >= 0.2][:2000]


DUCK_IN, DUCK_OUT = 0.25, 0.6  # seconds to go down before speech and to come back up after it


def _ducked(a: dict, regions: list) -> Path | None:
    """A copy of a music track with its volume lowered under `regions` (timeline seconds), made once and kept."""
    import hashlib
    import numpy as np
    base = _sound(a) or Path(media()[a["media"]]["path"])
    lo = 10 ** (-a["duck"] / 20)
    # the regions in the music file's own time
    mine = [[a["in"] + r0 - a["start"], a["in"] + r1 - a["start"]] for r0, r1 in regions
            if r1 > a["start"] and r0 < a["start"] + a["out"] - a["in"]]
    if not mine:
        return None
    tag = hashlib.sha1(json.dumps([str(base), base.stat().st_mtime, a["duck"], mine]).encode()).hexdigest()[:12]
    out = DATA / "clean" / f"{a['media']}.duck-{tag}.m4a"
    if out.exists():
        return out
    out.parent.mkdir(parents=True, exist_ok=True)
    end = max(r[1] for r in mine) + DUCK_OUT + 1
    grid = np.arange(0, end, 0.01)
    d = np.zeros_like(grid)
    for r0, r1 in mine:
        d = np.maximum(d, np.clip(np.minimum((grid - (r0 - DUCK_IN)) / DUCK_IN, ((r1 + DUCK_OUT) - grid) / DUCK_OUT), 0, 1))
    gain = 1 - (1 - lo) * d
    sr = 48000
    dec = subprocess.Popen(["ffmpeg", "-v", "error", "-i", str(base), "-vn", "-ac", "2", "-ar", str(sr), "-f", "f32le", "-"],
                           stdout=subprocess.PIPE, creationflags=NO_WINDOW)
    tmp = out.with_name(out.stem + ".part.m4a")
    enc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(sr), "-ac", "2", "-i", "-", "-c:a", "aac", "-b:a", "192k", str(tmp)],
                           stdin=subprocess.PIPE, creationflags=NO_WINDOW)
    pos = 0
    try:
        while True:
            buf = dec.stdout.read(sr * 2 * 4)  # one second
            if not buf:
                break
            x = np.frombuffer(buf[: len(buf) // 8 * 8], np.float32).reshape(-1, 2)
            t = (pos + np.arange(len(x))) / sr
            enc.stdin.write((x * np.interp(t, grid, gain, right=1.0)[:, None]).astype(np.float32).tobytes())
            pos += len(x)
    finally:
        enc.stdin.close()
        enc.wait(600)
        dec.wait(60)
    if enc.returncode or not tmp.exists():
        tmp.unlink(missing_ok=True)
        raise Problem("Could not lower the music under speech.")
    tmp.replace(out)
    return out


# text bent along an arc: each letter moved and turned. The editor has the same maths (Editor.tsx arcLayout).
_ARC_JS = """document.querySelectorAll('[data-arc]').forEach(function (el) {
  var b = +el.dataset.arc, cs = getComputedStyle(el), c = document.createElement('canvas').getContext('2d');
  c.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
  var sp = Array.prototype.slice.call(el.querySelectorAll('.ch')), w = sp.map(function (s) { return c.measureText(s.textContent).width; });
  var L = w.reduce(function (a, v) { return a + v; }, 0), T = Math.abs(b) * Math.PI * 1.5, R = L / T, g = b > 0 ? 1 : -1, x = 0;
  if (!(L > 0) || !T) return;
  sp.forEach(function (s, i) {
    var at = x + w[i] / 2 - L / 2, th = at / R; x += w[i];
    s.style.transform = 'translate(' + (R * Math.sin(th) - at).toFixed(2) + 'px,' + (g * R * (1 - Math.cos(th))).toFixed(2) + 'px) rotate(' + (g * th * 180 / Math.PI).toFixed(2) + 'deg)';
  });
});"""


def _gs(st: dict) -> dict:
    """A motion.json state as GSAP properties."""
    m = {"o": "opacity", "x": "x", "y": "y", "s": "scale", "sx": "scaleX", "sy": "scaleY", "r": "rotation", "rx": "rotationX", "ry": "rotationY", "sk": "skewX"}
    g = {m[k]: v for k, v in st.items() if k in m}
    fl = ([f"blur({st['b']}px)"] if "b" in st else []) + ([f"brightness({st['br']})"] if "br" in st else [])
    if fl:
        g["filter"] = " ".join(fl)
    if "clip" in st:
        t, r, b, l = st["clip"]
        g["clipPath"] = f"inset({t}% {r}% {b}% {l}%)"
    if "rx" in st or "ry" in st:
        g["transformPerspective"] = 600
    return g


def _rest(st: dict) -> dict:
    """The resting values of the properties a state moves."""
    base = {"o": 1, "x": 0, "y": 0, "s": 1, "sx": 1, "sy": 1, "r": 0, "rx": 0, "ry": 0, "sk": 0, "b": 0, "br": 1, "clip": [0, 0, 0, 0]}
    return _gs({k: base[k] for k in st})


def _anim_in(sel: str, k: str, at: float, words: int = 0) -> list[str]:
    a = MOTION["in"].get(k)
    if not a:
        return []
    return [f'tl.fromTo({sel},{json.dumps(_gs(a["from"]))},{{...{json.dumps(_rest(a["from"]))},duration:{a["d"]},ease:"{a["ease"]}"}},{at});']


def _anim_out(sel: str, k: str, end: float) -> list[str]:
    a = MOTION["out"].get(k)
    if not a:
        return []
    return [f'tl.fromTo({sel},{json.dumps(_rest(a["to"]))},{{...{json.dumps(_gs(a["to"]))},duration:{a["d"]},ease:"{a["ease"]}",immediateRender:false}},{round(max(0, end - a["d"] - 0.02), 3)});']


def _once(sel: str, a: dict, b: dict, lp: dict, t0: float, d: float, gone: float, rest: float = 0) -> str:
    """An effect's move at the start or the end of a clip (efxK in Editor.tsx). After a cut (gone) a start move only plays what was left of it."""
    dd = round(min(lp["d"], d + (gone + rest if lp["at"] == "in" else 0)), 4)
    if lp["at"] == "out" or not gone:
        return f'tl.fromTo("{sel}",{json.dumps(a)},{{...{json.dumps(b)},duration:{dd},ease:"{lp["ease"]}"}},{t0 if lp["at"] == "in" else round(t0 + d - dd, 4)});'
    left = round(dd - gone, 4)
    if left <= 0:
        return f'tl.set("{sel}",{json.dumps(b)},{t0});'
    return (f'tl.fromTo(gsap.fromTo("{sel}",{json.dumps(a)},{{...{json.dumps(b)},duration:{dd},ease:"{lp["ease"]}",paused:true,immediateRender:false}}),'
            f'{{time:{round(gone, 4)}}},{{time:{dd},duration:{left},ease:"none",immediateRender:false}},{t0});')


def _anim_loop(sel: str, k: str, start: float, dur: float, gone: float = 0) -> list[str]:
    a, late = MOTION["loop"].get(k), max(0, -gone)
    start, dur, gone = round(start + late, 4), dur - late, max(0, gone)
    return [_loop(sel.strip('"'), _rest(a["to"]), _gs(a["to"]), a, start, dur, bool(a.get("yoyo")), gone)] if a and dur > 0 else []


# adjustment layer settings: key -> (min, max, neutral). Drawn with a CSS backdrop-filter, the same in the preview and the export.
ADJ_LAYER = {"b": (0, 2, 1), "c": (0, 2, 1), "s": (0, 3, 1), "h": (-180, 180, 0), "w": (0, 1, 0), "g": (0, 1, 0), "bl": (0, 40, 0)}


def adj_css(x: dict) -> str:
    f = [f"brightness({x['b']})", f"contrast({x['c']})", f"saturate({x['s']})", f"hue-rotate({x['h']}deg)", f"sepia({x['w']})", f"grayscale({x['g']})"]
    if x["bl"] > 0:
        f.append(f"blur({x['bl']}px)")
    return " ".join(f)


def _row(x: dict) -> dict:
    """The track an item is on, within its kind (0 = the first: T1, O1, A1). Not written when 0."""
    r = int(_num(x.get("row"), 0, MAX_ROWS - 1, 0))
    return {"row": r} if r else {}


MAX_ROWS = 1000  # tracks per kind (text, overlay, audio)


def _tracks(v) -> dict:
    """Track switches saved with the project: lock (editing only), mute and hide (preview and export).
    T/O/V/A are the first track of each kind (as before); `rows` holds every track's name, colour, collapse and,
    for the second track on, its own lock / mute / hide (keys like "T2", "O3", "A2")."""
    v = v if isinstance(v, dict) else {}
    out = {k: {f: bool((v.get(k) or {}).get(f)) for f in ("lock", "mute", "hide")} for k in ("T", "O", "V", "A")}
    rows = {}
    for k, x in (list(v["rows"].items())[:4 * MAX_ROWS] if isinstance(v.get("rows"), dict) else []):
        if isinstance(x, dict) and re.fullmatch(r"[TOA]([1-9]\d{0,2}|1000)", str(k)):
            rows[k] = {"name": str(x.get("name") or "").strip()[:24],
                       "color": x.get("color") if re.fullmatch(r"#[0-9a-fA-F]{6}", str(x.get("color", ""))) else "",
                       **{f: bool(x.get(f)) for f in ("lock", "mute", "hide", "collapse")}}
    if rows:
        out["rows"] = rows
    return out


def _off(trk: dict, kind: str, it: dict, flag: str) -> bool:
    """Is this item's track muted / hidden? The first track uses the lane switch, the others their own."""
    r = int(it.get("row") or 0)
    return trk[kind][flag] if r == 0 else bool((trk.get("rows", {}).get(f"{kind}{r + 1}") or {}).get(flag))


def _follow(sel: str, it: dict, w: int, h: int) -> list:
    """A tracked text or overlay moves along its path (straight between the points, which come about 15 times a second)."""
    pts = [q for q in it.get("path") or [] if q[0] <= it["dur"] + 0.001]
    if len(pts) < 2:
        return []
    out = [f'tl.set("{sel}",{{left:{round(pts[0][1] * w)},top:{round(pts[0][2] * h)}}},{round(it["start"], 3)});']
    for a, b in zip(pts, pts[1:]):
        d = round(b[0] - a[0], 3)
        if d > 0:
            out.append(f'tl.to("{sel}",{{left:{round(b[1] * w)},top:{round(b[2] * h)},duration:{d},ease:"none"}},{round(it["start"] + a[0], 3)});')
    return out


def composition(pr: dict, folder: Path) -> Path:
    """Write the project as a HyperFrames project in `folder`; returns index.html."""
    trk = _tracks(pr.get("tracks"))
    pr = json.loads(json.dumps(pr))  # hidden / muted tracks change this copy only
    if trk["V"]["mute"]:
        for c in pr["clips"]:
            c["volume"] = 0
    for o in pr.get("overlays") or []:
        if _off(trk, "O", o, "mute"):
            o["volume"] = 0
    pr["overlays"] = [o for o in pr.get("overlays") or [] if not _off(trk, "O", o, "hide")]
    pr["adjust"] = [x for x in pr.get("adjust") or [] if not _off(trk, "O", x, "hide")]
    pr["texts"] = [x for x in pr.get("texts") or [] if not _off(trk, "T", x, "hide")]
    pr["audio"] = [a for a in pr.get("audio") or [] if not _off(trk, "A", a, "mute")]
    for k in ("overlays", "adjust", "texts", "audio"):
        pr[k] = [x for x in pr[k] if not x.get("off")]
    (folder / "assets").mkdir(parents=True, exist_ok=True)
    shutil.copy2(GSAP, folder / "assets" / "gsap.min.js")
    m = media()
    if pr.get("useProxy"):  # Use Proxy Media: quicker, less sharp
        m = {k: {**it, "path": str(proxy_file(k)), "hdr": 0} if it.get("kind") == "video" and proxy_file(k).is_file() else it for k, it in m.items()}
    used = {c["media"] for c in pr["clips"] if not c.get("off")} | {x["media"] for x in pr["overlays"] + pr["audio"]}
    if wait := [k for k in used if (m.get(k) or {}).get("hdr") and not m[k].get("orig") and Path(m[k]["path"]).is_file()]:  # still only the original
        for k in wait:
            ensure_sdr(k)
        m = {**m, **{k: it for k, it in media().items() if k in wait}}
    if away := lost({k: m[k] for k in used if k in m}):
        names = sorted(m[k]["name"] for k in away)
        raise Problem(f"{names[0]}{f' and {len(names) - 1} more' if len(names) > 1 else ''} {'are' if len(names) > 1 else 'is'} missing. The Media page can find it again.")
    w, h = pr["w"], pr["h"]
    total = max(duration(pr), 0.5)

    def asset(mid: str, path: Path | None = None) -> str:
        src = path or Path(m[mid]["path"])
        name = f"{mid}{src.suffix.lower()}" if not path else src.name
        _link(src, folder / "assets" / name)
        return f"assets/{name}"

    # overlays above every clip and adjustment layer, texts above every overlay, however many there are
    oz = max(100, len(pr["clips"]) + len(pr.get("adjust") or []) + 20)
    tz = max(200, oz + len(pr.get("overlays") or []) + 10)
    els, tl = [], []
    plan = []  # every sound of the film, for the mixer
    clips = [c for c in pr["clips"] if c["media"] in m]
    st = clip_starts(clips)
    film = {"w": w, "h": h, "total": total, "bg": pr["bg"], "clips": [], "page": [], "top": []}  # what the engine can do without a browser

    def loudness() -> list:  # for settings that move with the sound
        src = [(m[c["media"]]["path"], st[k], c["in"], c["out"], c["speed"], c["volume"]) for k, c in enumerate(clips)
               if m[c["media"]].get("has_audio") and c["volume"] and not c.get("off")]
        src += [(m[a["media"]]["path"], a["start"], a["in"], a["out"], 1, a["volume"]) for a in pr["audio"] if a["media"] in m]
        return studio_gfx.envelope(src, total, _pcm)
    from . import studio_kit
    gfx = studio_gfx.Page(pr, w, h, total, asset, m, loudness)
    for i, c in enumerate(clips):
        it, t0, had = m[c["media"]], round(st[i], 4), len(tl)
        d = round((c["out"] - c["in"]) / c["speed"], 4)
        fit = c.get("fit", "cover")
        pos = f'object-position:{round(c.get("fx", 0.5) * 100, 1)}% {round(c.get("fy", 0.5) * 100, 1)}%'
        timing = f'data-start="{t0}" data-duration="{d}" data-track-index="0"'
        inner = []
        soft = "position:absolute;inset:0;filter:blur(60px) brightness(.8);transform:scale(1.15)"  # the blurred background, as in the preview
        steps = [] if c.get("off") else studio_gfx.steps(pr, c, t0, d, total, bool(it.get("raw")))  # node graphs: the engine draws this clip
        eng = bool(steps) or (not c.get("off") and bool(_look(c.get("look"))))  # a look too: the same drawing as the preview
        if it["kind"] == "image":
            if c.get("bgblur") and fit == "contain":
                inner.append(f'<div style="{soft}"><img id="v{i}b" class="clip media" src="{asset(c["media"])}" {timing} alt="" style="object-fit:cover"></div>')
            key = (c.get("tf") or {}).get("key")
            isrc = asset(c["media"], _keyed(Path(it["path"]), c["media"], key, c["tf"].get("keyStrength", 0.15), "image")) if key else asset(c["media"], _sound(c))
            inner.append(f'<img id="v{i}" class="clip media" src="{isrc}" {timing} alt="" style="object-fit:{fit};{pos}">')
        else:
            key = (c.get("tf") or {}).get("key")
            src = (asset(c["media"], _keyed(Path(it["path"]), c["media"], key, c["tf"].get("keyStrength", 0.15), "video")) if key
                   else asset(c["media"], _sound(c)))
            media_t = f'data-media-start="{c["in"]}" data-playback-rate="{c["speed"]}"'
            if c.get("bgblur") and fit == "contain":
                inner.append(f'<div style="{soft}"><video id="v{i}b" class="clip media" src="{src}" {timing} {media_t} muted playsinline style="object-fit:cover"></video></div>')
            sound = 'data-has-audio="true"' if it["has_audio"] and c["volume"] > 0 else "muted"
            if sound != "muted" and not c.get("off"):
                plan.append(studio_mix.item(_sound(c) or it["path"], c, "V", t0, c["in"], d, c["speed"]))
            inner.append(f'<video id="v{i}" class="clip media" src="{src}" {timing} {media_t} data-volume="{c["volume"]}"{_fades(c)} {sound} '
                         f'playsinline style="object-fit:{fit};{pos}"></video>')
        if eng:
            inner.append(gfx.item(f"v{i}", steps, t0, d, w, h, fit, c.get("fx", 0.5), c.get("fy", 0.5), _look(c.get("look"))))
        if c.get("off"):  # deactivated clip: keeps its place in time, shows and plays nothing
            inner = [x.replace('data-has-audio="true"', "muted").replace('style="', 'style="visibility:hidden;', 1) for x in inner]
        tf = _tf(c.get("tf"))
        cr = tf["crop"]
        clip_path = (f'clip-path:ellipse({round(50 - (cr["l"] + cr["r"]) * 50, 2)}% {round(50 - (cr["t"] + cr["b"]) * 50, 2)}% at '
                     f'{round(50 + (cr["l"] - cr["r"]) * 50, 2)}% {round(50 + (cr["t"] - cr["b"]) * 50, 2)}%);' if tf["mask"] == "ellipse"
                     else f'clip-path:inset({cr["t"] * 100}% {cr["r"] * 100}% {cr["b"] * 100}% {cr["l"] * 100}%);' if any(cr.values()) else "")
        kf = c.get("kf") or {}

        def at(k, t, d0):
            pts = kf.get(k)
            if not pts:
                return d0
            if t <= pts[0][0]:
                return pts[0][1]
            for a, b in zip(pts, pts[1:]):
                if t <= b[0]:
                    return a[1] + (b[1] - a[1]) * _kf_ease(a, (t - a[0]) / (b[0] - a[0]) if b[0] > a[0] else 1)
            return pts[-1][1]

        def tfv(t):
            sc = at("s", t, tf["s"])
            return {"xPercent": round(at("x", t, tf["x"]) * 100, 3), "yPercent": round(at("y", t, tf["y"]) * 100, 3),
                    "rotation": round(at("r", t, tf["r"]), 3), "scaleX": round(sc * (-1 if tf["fh"] else 1), 4),
                    "scaleY": round(sc * (-1 if tf["fv"] else 1), 4), "opacity": round(at("op", t, tf["op"]), 4)}
        v0 = tfv(0)
        tf_css = (f'transform:translate({v0["xPercent"]}%,{v0["yPercent"]}%) rotate({v0["rotation"]}deg) scale({v0["scaleX"]},{v0["scaleY"]});'
                  f'opacity:{v0["opacity"]};{clip_path}{mask_css(c.get("mk") or {}, h / w)}')
        times = {q[0] for pts in kf.values() for q in pts if 0 < q[0] <= d}
        for pts in kf.values():  # an eased or held move: a point every 1/30 s, so the export matches the preview
            for a, b in zip(pts, pts[1:]):
                if len(a) > 2 and b[0] > a[0]:
                    n = max(1, min(900, math.ceil((b[0] - a[0]) * 30)))
                    times |= {round(a[0] + (b[0] - a[0]) * j / n, 4) for j in range(1, n)}
                    if a[2] == -1:
                        times.add(round(max(a[0], b[0] - 0.001), 4))
        times = sorted(t for t in times if 0 < t <= d)
        prev = 0.0
        for t in times:  # move between keyframes in straight lines
            tl.append(f'tl.fromTo("#x{i}",{json.dumps(tfv(prev))},{{...{json.dumps(tfv(t))},duration:{round(t - prev, 4)},ease:"none"}},{round(t0 + prev, 4)});')
            prev = t
        blend = f';mix-blend-mode:{tf["blend"]}' if tf["blend"] != "normal" else ""
        fo, fc = _efx_html(i, c, t0, d, tl)
        ca = c.get("ca") or {}
        simple = (not (tl[had:] or fo or fc or blend or key or times or clip_path or mask_css(c.get("mk") or {}, h / w) or c.get("bgblur") or ca.get("in") or ca.get("out") or ca.get("loop"))
                  and c.get("motion", "none") == "none" and v0 == {"xPercent": 0, "yPercent": 0, "rotation": 0, "scaleX": 1, "scaleY": 1, "opacity": 1})
        film["clips"].append({"i": i, "kind": it["kind"], "src": asset(c["media"], _sound(c)) if it["kind"] != "image" and not key else asset(c["media"]), "a": t0, "b": round(t0 + d, 4), "in": c.get("in", 0), "rate": c.get("speed", 1),
                              "fit": fit, "fx": c.get("fx", 0.5), "fy": c.get("fy", 0.5), "off": bool(c.get("off")), "simple": simple, "drawn": eng})
        els.append(f'<div class="wr" id="w{i}" style="z-index:{i + 1}{blend}"><div class="an" id="an{i}"><div class="mo" id="m{i}">{fo}<div class="tf" id="x{i}" style="{tf_css}">'
                   f'{"".join(inner)}</div>{fc}</div></div></div>')
        # clip animation: in at the start, out at the end, loop in between (same values as the preview)
        if ca.get("in"):
            tl.extend(_anim_in(f'"#an{i}"', ca["in"], t0))
        if ca.get("out") and d + c.get("li", 0) > 0.8:
            tl.extend(_anim_out(f'"#an{i}"', ca["out"], t0 + d))
        if ca.get("loop"):
            s0 = MOTION["in"][ca["in"]]["d"] if ca.get("in") else 0
            tl.extend(_anim_loop(f'"#an{i}"', ca["loop"], round(t0 + s0, 3), d - s0, ca.get("lo", 0)))
        # slow camera move over the whole clip
        mo = c.get("motion", "none")
        if mo == "zoom-in":
            tl.append(f'tl.fromTo("#m{i}",{{scale:1}},{{scale:1.18,duration:{d},ease:"none"}},{t0});')
        elif mo == "zoom-out":
            tl.append(f'tl.fromTo("#m{i}",{{scale:1.18}},{{scale:1,duration:{d},ease:"none"}},{t0});')
        elif mo in ("pan-left", "pan-right"):
            a, b = ("4%", "-4%") if mo == "pan-left" else ("-4%", "4%")
            tl.append(f'tl.fromTo("#m{i}",{{scale:1.15,xPercent:{a[:-1]}}},{{scale:1.15,xPercent:{b[:-1]},duration:{d},ease:"none"}},{t0});')
        # transition from the clip before
        tr = c.get("trans") or {}
        k, td = tr.get("kind", "none"), float(tr.get("dur", 0.5))
        if i and k != "none":
            if k == "fade":
                film["clips"][-1]["fade"] = td
            else:
                film["page"].append([round(t0 - (td / 2 if k in ("black", "white") else 0), 4), round(t0 + td, 4)])
            if k == "fade":
                tl.append(f'tl.fromTo("#w{i}",{{opacity:0}},{{opacity:1,duration:{td},ease:"none"}},{t0});')
            elif k == "slide-left":
                tl.append(f'tl.fromTo("#w{i}",{{xPercent:100}},{{xPercent:0,duration:{td},ease:"power3.inOut"}},{t0});')
            elif k == "slide-up":
                tl.append(f'tl.fromTo("#w{i}",{{yPercent:100}},{{yPercent:0,duration:{td},ease:"power3.inOut"}},{t0});')
            elif k == "zoom":
                tl.append(f'tl.fromTo("#w{i}",{{opacity:0,scale:1.35}},{{opacity:1,scale:1,duration:{td},ease:"power2.out"}},{t0});')
            elif k == "wipe":
                tl.append(f'tl.fromTo("#w{i}",{{clipPath:"inset(0% 100% 0% 0%)"}},{{clipPath:"inset(0% 0% 0% 0%)",duration:{td},ease:"power2.inOut"}},{t0});')
            elif k in TRANSX:  # fulato_studio/transitions.json
                x = TRANSX[k]
                a = {**x["from"], **({"transformOrigin": x["origin"]} if x.get("origin") else {})}
                b = {**x["to"], **({"transformOrigin": x["origin"]} if x.get("origin") else {}), "duration": td, "ease": x["ease"]}
                tl.append(f'tl.fromTo("#w{i}",{json.dumps(a)},{json.dumps(b)},{t0});')
            elif k in TRANS_TWEENS:
                a, b, ease = TRANS_TWEENS[k]
                tl.append(f'tl.fromTo("#w{i}",{a},{{{b[1:-1]},duration:{td},ease:"{ease}"}},{t0});')
            elif k in ("black", "white"):
                half = round(td / 2, 3)
                if k == "black":
                    tl.append(f'tl.fromTo("#w{i - 1}",{{opacity:1}},{{opacity:0,duration:{half},ease:"power1.in"}},{round(t0 - half, 3)});')
                    tl.append(f'tl.fromTo("#w{i}",{{opacity:0}},{{opacity:1,duration:{half},ease:"power1.out"}},{t0});')
                else:
                    els.append(f'<div id="f{i}" class="clip flash" data-start="{round(max(0, t0 - half), 3)}" data-duration="{td}" '
                               f'data-track-index="5" style="z-index:{len(clips) + 5}"><div id="f{i}i" class="flashi"></div></div>')
                    tl.append(f'tl.fromTo("#f{i}i",{{opacity:0}},{{opacity:1,duration:{half},ease:"power2.in"}},{round(max(0, t0 - half), 3)});')
                    tl.append(f'tl.to("#f{i}i",{{opacity:0,duration:{half},ease:"power2.out"}},{t0});')
                    tl.append(f'tl.to("#f{i}i",{{opacity:0,duration:{half},ease:"power2.out"}},{t0});')
    speech = speech_regions(pr) if any(a.get("duck") for a in pr["audio"]) else []
    for i, a in enumerate(pr["audio"]):
        if a["media"] in m:
            snd = (_ducked(a, speech) if a.get("duck") and speech else None) or _sound(a)
            plan.append(studio_mix.item(snd or m[a["media"]]["path"], a, f'A{int(a.get("row") or 0)}', a["start"], a["in"], a["out"] - a["in"]))
            els.append(f'<audio id="a{i}" class="clip" src="{asset(a["media"], snd)}" data-start="{a["start"]}" '
                       f'data-duration="{round(a["out"] - a["in"], 4)}" data-media-start="{a["in"]}" '
                       f'data-volume="{a["volume"]}"{_fades(a)} data-track-index="{20 + i}"></audio>')
    for i, x in enumerate(pr.get("adjust", [])):
        css = adj_css(x)
        els.append(f'<div id="j{i}" class="clip" data-start="{x["start"]}" data-duration="{x["dur"]}" data-track-index="{30 + i}" '
                   f'style="position:absolute;inset:0;z-index:{len(clips) + 10 + i};backdrop-filter:{css};-webkit-backdrop-filter:{css}"></div>')
    for i, o in enumerate(pr.get("overlays", [])):
        it = m.get(o["media"])
        if not it:
            continue
        src = asset(o["media"]) if not o.get("key") else asset(o["media"], _keyed(Path(it["path"]), o["media"], o["key"], o["keyStrength"], it["kind"]))
        timing = f'data-start="{o["start"]}" data-duration="{o["dur"]}" data-track-index="{40 + i}"'
        rnd = "border-radius:24px;" if o.get("round") else ""
        og = [{"g": o["gfx"], "t0": o["start"], "dur": o["dur"], "gone": o.get("lt", 0)}] if studio_gfx.alive(o.get("gfx")) else []
        oeng = bool(og) or bool(_look(o.get("look")))
        if it["kind"] == "image":
            el = f'<img id="o{i}" class="clip" src="{src}" {timing} alt="" style="{rnd}">'
        else:
            sound = 'data-has-audio="true"' if it["has_audio"] and o.get("volume", 0) > 0 and not o.get("key") else "muted"
            if sound != "muted":
                plan.append(studio_mix.item(it["path"], o, "O", o["start"], o["in"], o["dur"]))
            el = (f'<video id="o{i}" class="clip" src="{src}" {timing} data-media-start="{o["in"]}" data-volume="{o.get("volume", 0)}" '
                  f'{sound} playsinline style="{rnd}"></video>')
        if oeng:
            ow = round(o["w"] * w)
            oh = max(2, round(ow * (it.get("h") or 1) / (it.get("w") or 1)))
            el = f'<div style="position:relative;overflow:hidden;{rnd}">{el}{gfx.item(f"o{i}", og, o["start"], o["dur"], ow, oh, "stretch", 0.5, 0.5, _look(o.get("look")))}</div>'
        els.append(f'<div id="ov{i}" class="ov" style="left:{round(o["x"] * w)}px;top:{round(o["y"] * h)}px;width:{round(o["w"] * w)}px;'
                   f'z-index:{oz + i};opacity:{o["opacity"]}"><div id="o{i}i" class="ovi">{el}</div></div>')
        tl += _follow(f"#ov{i}", o, w, h)
        tl += _anim_in(f'"#o{i}i"', o["anim"] if o["anim"] != "words" else "pop", o["start"])
        if (o.get("out") or ("fade" if o["anim"] != "none" else "none")) == "fade" and o["dur"] + o.get("li", 0) > 0.8:
            tl += _anim_out(f'"#o{i}i"', "fade", o["start"] + o["dur"])
    designed = any(x.get("dz") in DESIGNS for x in pr["texts"])
    dfonts, dscript = _design_kit(folder) if designed else ("", "")
    for i, x in enumerate(pr["texts"]):
        if x.get("dz") in DESIGNS:  # a whole design: the engine makes the words, shapes and movement
            els.append(f'<div id="t{i}" class="clip txt" data-start="{x["start"]}" data-duration="{x["dur"]}" data-track-index="{10 + i}" style="max-width:none;left:{round(x["x"] * w)}px;top:{round(x["y"] * h)}px;'
                       f'z-index:{tz + i}{ANCHOR.get(x.get("al"), "")}"><div id="t{i}d"></div></div>')
            tl += _follow(f"#t{i}", x, w, h)
            spec = {"text": x["text"], "design": DESIGNS[x["dz"]], "dur": x["dur"], "size": x["size"], "max": round(w * 0.9), "color": x["color"], "accent": x.get("acc") or "", "key": x.get("big") or "",
                    "font": "" if x["font"] in FONTS else x["font"], "align": x.get("al") or ""}
            tl.append(f'FulatoText.add(tl,"t{i}d",{json.dumps(spec, ensure_ascii=False).replace("</", "<" + chr(92) + "/")},{x["start"]});')
            continue
        css = _tstyle(x)
        sty = (f"font-family:{font_css(x['font'])};font-size:{x['size']}px;color:{x['color']};"
               + (f"background:{x['bg']};padding:0.15em 0.45em;border-radius:{0.25 if x.get('rd') is None else round(x['rd'] * 0.75, 3)}em;" if x["bg"] and not css else "")
               + ("text-shadow:0 0 6px #000,0 3px 12px #000c;-webkit-text-stroke:2px #000;paint-order:stroke fill;" if x.get("stroke") and not css else "")
               + ("" if (fill := _tfx_fill(css) and (x["anim"] in ("letters", "words") or bool(x.get("arc"))))
                  else _tfx_css(css, x["color"], ("filter",))))
        k = x["anim"]
        pre = f'<style>#t{i} .lt,#t{i} .wd{{{_tfx_css(css, x["color"], ("padding", "filter"))}}}</style>' if fill else ""
        if k == "letters" or x.get("arc"):  # one span per letter: letter by letter, and/or bent along an arc (layout: _ARC_JS)
            parts, wi, li_ = [], 0, 0
            lines = [" ".join(x["text"].split("\n"))] if x.get("arc") else x["text"].split("\n")
            for n_, line in enumerate(lines):
                if n_:
                    parts.append("<br>")
                for ch in _letters(line):
                    if ch == " ":
                        wi += 1
                        parts.append('<span class="ch"><span class="lt">&nbsp;</span></span>')
                    else:
                        parts.append(f'<span class="ch"><span class="lt w{wi}" id="t{i}c{li_}">{html.escape(ch)}</span></span>')
                        li_ += 1
                wi += 1
            body = "".join(parts)
        elif k == "words":  # each word appears in turn
            parts = []
            rd = x.get("rd")
            pad = f' style="padding:0 {round(0.12 + (rd or 0) * 0.16, 3)}em;border-radius:{0.18 if rd is None else round(rd * 0.6, 3)}em"' if x.get("hbg") else ""
            for li, line in enumerate(x["text"].split("\n")):
                if li:
                    parts.append("<br>")
                for word in line.split(" "):
                    if word:
                        parts.append(f'<span class="wd" id="t{i}w{sum(p.startswith("<span") for p in parts)}"{pad}>{html.escape(word)}</span> ')
            body = "".join(parts).replace("</span> <br>", "</span><br>").rstrip()  # a space at the end would push the line off its centre
        else:
            body = "<br>".join(html.escape(line) for line in x["text"].split("\n"))
        arca = f' data-arc="{x["arc"]}"' if x.get("arc") else ""
        els.append(pre + f'<div id="t{i}" class="clip txt" data-start="{x["start"]}" data-duration="{x["dur"]}" data-track-index="{10 + i}" '
                   f'style="left:{round(x["x"] * w)}px;top:{round(x["y"] * h)}px;z-index:{tz + i}{ANCHOR.get(x.get("al"), "")};{_tfx_shadow(css, x["color"], x["size"])}">'
                   f'<div id="t{i}i" class="ti" style="{sty}"><div id="t{i}l"{arca}>{body}</div></div></div>')
        s0, e = x["start"], x["start"] + x["dur"]
        tl += _follow(f"#t{i}", x, w, h)
        spans = k == "letters" or bool(x.get("arc"))
        if k == "letters":
            n = sum(1 for ch in _letters(x["text"]) if ch not in " \n")
            gap = min(0.1, max(0.02, (x["dur"] - 0.5) * 0.5 / max(n, 1)))
            wd, we, wf = WORD_MOVES.get(x.get("wm") or "pop", WORD_MOVES["pop"])
            for j in range(n):
                if wd:
                    tl.append(f'tl.fromTo("#t{i}c{j}",{json.dumps(_gs(wf))},{{...{json.dumps(_rest(wf))},duration:{wd},ease:"{we}"}},{round(s0 + j * gap, 3)});')
        elif k == "words" and spans:  # word by word on an arc: the letters of each word move together
            n = sum(1 for line in x["text"].split("\n") for wd in line.split(" ") if wd)
            gap = min(0.35, max(0.08, (x["dur"] - 0.3) / max(n, 1)))
            wd, we, wf = WORD_MOVES.get(x.get("wm") or "pop", WORD_MOVES["pop"])
            words_at = [w_ for w_, word in enumerate(" ".join(x["text"].split("\n")).split(" ")) if word]
            for j, w_ in enumerate(words_at):
                at = round(s0 + j * gap, 3)
                if wd:
                    tl.append(f'tl.fromTo("#t{i} .w{w_}",{json.dumps(_gs(wf))},{{...{json.dumps(_rest(wf))},duration:{wd},ease:"{we}"}},{at});')
                if x.get("hl"):
                    tl.append(f'tl.set("#t{i} .w{w_}",{json.dumps({"color": x["hl"]})},{at});')
                    tl.append(f'tl.set("#t{i} .w{w_}",{json.dumps({"color": x.get("said") or x["color"]})},{round(at + gap, 3)});')
                elif x.get("said"):
                    tl.append(f'tl.set("#t{i} .w{w_}",{json.dumps({"color": x["said"]})},{round(at + gap, 3)});')
        elif k == "words":
            n = sum(1 for line in x["text"].split("\n") for wd in line.split(" ") if wd)
            gap = min(0.35, max(0.08, (x["dur"] - 0.3) / max(n, 1)))
            wd, we, wf = WORD_MOVES.get(x.get("wm") or "pop", WORD_MOVES["pop"])
            for j in range(n):
                at = round(s0 + j * gap, 3)
                if wd:
                    tl.append(f'tl.fromTo("#t{i}w{j}",{json.dumps(_gs(wf))},{{...{json.dumps(_rest(wf))},duration:{wd},ease:"{we}"}},{at});')
                if x.get("hl") or x.get("hbg"):
                    on = {"color": x.get("hl") or x["color"], **({"backgroundColor": x["hbg"]} if x.get("hbg") else {})}
                    off = {"color": x.get("said") or x["color"], **({"backgroundColor": "rgba(0,0,0,0)"} if x.get("hbg") else {})}
                    tl.append(f'tl.set("#t{i}w{j}",{json.dumps(on)},{at});')
                    tl.append(f'tl.set("#t{i}w{j}",{json.dumps(off)},{round(at + gap, 3)});')
                elif x.get("said"):
                    tl.append(f'tl.set("#t{i}w{j}",{json.dumps({"color": x["said"]})},{round(at + gap, 3)});')
        else:
            tl += _anim_in(f'"#t{i}i"', k, s0)
        out = x.get("out") or ("fade" if k != "none" else "none")
        if out != "none" and x["dur"] + x.get("li", 0) > 0.8:
            tl += _anim_out(f'"#t{i}i"', out, e)
        if x.get("loop") and x["loop"] != "none":
            a_in = MOTION["in"].get(k, {"d": 0})["d"] if k not in ("words", "letters") else 0
            tl += _anim_loop(f'"#t{i}l"', x["loop"], round(s0 + a_in, 3), x["dur"] - a_in, x.get("lo", 0))

    film["page"] += [[x["start"], x["start"] + x["dur"]] for x in pr["adjust"]]
    film["top"] = [[x["start"], x["start"] + x["dur"], False] for x in pr["texts"]] + [[o["start"], o["start"] + o["dur"], m[o["media"]]["kind"] != "image" or studio_gfx.alive(o.get("gfx")) or bool(_look(o.get("look")))] for o in pr["overlays"] if o["media"] in m]
    if trk["V"]["hide"]:
        for c in film["clips"]:
            c["off"] = True
    page = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width={w}, height={h}">
<title>{html.escape(pr["name"])}</title>
<script src="assets/gsap.min.js"></script>{dscript}
<style>
{FONT_FACES}{dfonts}{studio_kit.font_css(pr, folder)}
* {{ margin: 0; padding: 0; box-sizing: border-box; }}
html, body {{ width: {w}px; height: {h}px; overflow: hidden; background: {pr["bg"]}; }}
#root {{ position: relative; width: 100%; height: 100%; overflow: hidden; background: {pr["bg"]}; }}
.wr, .an, .mo, .tf, .fk, .fq {{ position: absolute; inset: 0; }}
.fq {{ pointer-events: none; }}{" .wr { visibility: hidden; }" if trk["V"]["hide"] else ""}
.mo {{ transform-origin: 50% 40%; }}
.media {{ position: absolute; inset: 0; width: 100%; height: 100%; }}
.ov {{ position: absolute; transform: translate(-50%, -50%); }}
.ov img, .ov video {{ display: block; width: 100%; height: auto; }}
.flash {{ position: absolute; inset: 0; }}
.flashi {{ position: absolute; inset: 0; background: #fff; opacity: 0; }}
.txt {{ position: absolute; transform: translate(-50%, -50%); width: max-content; max-width: {round(w * 0.9)}px; text-align: center; }}
.ti {{ display: inline-block; font-weight: 800; line-height: 1.15; white-space: pre-wrap; }}
.wd {{ display: inline-block; border-radius: 0.18em; }}
.ch, .lt {{ display: inline-block; white-space: pre; }}
{gfx.css()}
</style>
<script>document.fonts.forEach((f) => f.load().catch(() => 0))</script>
</head>
<body>
{('<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>' + EFX_SVG + '</defs></svg>') if any(c.get("efx") for c in pr["clips"]) else ""}
<div id="root" data-composition-id="main" data-start="0" data-duration="{total}" data-width="{w}" data-height="{h}" data-fps="{pr.get("fps", 30)}" data-layout-allow-overflow data-layout-allow-overlap>
{chr(10).join(els)}
</div>
<script>
{_ARC_JS if any(x.get("arc") for x in pr["texts"]) else ""}
const tl = gsap.timeline({{ paused: true }});
tl.to({{}}, {{ duration: {round(total, 4)} }}, 0); // the clock runs to the end of the film even when nothing on it moves
{chr(10).join(tl)}
window.__timelines["main"] = tl;
tl.seek(0);
</script>
{gfx.script(folder)}
</body>
</html>
"""
    (folder / "index.html").write_text(page, encoding="utf-8")
    (folder / "hyperframes.json").write_text(json.dumps({"paths": {"assets": "assets"}, "media": {"autoProxy": True}}), encoding="utf-8")
    (folder / "film.json").write_text(json.dumps(film), encoding="utf-8")
    (folder / "plan.json").write_text(json.dumps({"mix": pr.get("mix") or {}, "items": plan}), encoding="utf-8")
    if studio_mix.used(pr) and plan:
        (folder / "mix.json").write_text(json.dumps({"mix": pr.get("mix") or {}, "items": plan}), encoding="utf-8")
    else:
        (folder / "mix.json").unlink(missing_ok=True)
    return folder / "index.html"


def _hf_env() -> dict:
    return {**os.environ, "HYPERFRAMES_NO_TELEMETRY": "1", "HYPERFRAMES_SKIP_SKILLS": "1", "NO_COLOR": "1"}


def _sub(v) -> list:
    """The clips inside a compound clip, kept only so "Break apart" can put them back (they are checked again when they return)."""
    if not isinstance(v, list) or not v or len(v) > 60 or not all(isinstance(x, dict) for x in v):
        return []
    return v if len(json.dumps(v)) < 400_000 else []


def compound(pid: str, ids: list, uid: str, admin: bool, inside: str = "") -> dict:
    """Render clips that sit next to each other into one video (a compound clip), with their effects, masks, transitions and sound.
    With `inside` (a compound clip's id), its own clips are rendered again after they were edited."""
    if not HF_BIN.exists():
        raise Problem("The HyperFrames renderer is not installed (tools\\hyperframes).")
    pr = get(pid, uid, admin)
    if inside:
        host = next((c for c in pr["clips"] if c["id"] == str(inside)), None)
        if not host or not host.get("sub"):
            raise Problem("That compound clip is not in the project any more.")
        mine = {k: v for k, v in media().items() if admin or v.get("owner") == uid or k in _used(pr)}
        clips = _clean_clips(host["sub"], mine)
        if not clips:
            raise Problem("The compound clip is empty. Add a clip inside it first.")
    else:
        want = [str(x) for x in ids][:60]
        idx = [i for i, c in enumerate(pr["clips"]) if c["id"] in want]
        if not idx:  # one clip is "Render in Place": the same clip as finished video
            raise Problem("Choose a clip first.")
        if idx != list(range(idx[0], idx[0] + len(idx))):
            raise Problem("The clips must sit next to each other.")
        clips = json.loads(json.dumps([pr["clips"][i] for i in idx]))
    clips[0]["trans"] = _trans(None)
    sub = {**pr, "clips": clips, "texts": [], "audio": [], "overlays": [], "adjust": [], "gtl": None, "tracks": None, "mix": None}
    tag = secrets.token_hex(4)
    folder = RENDERS / f"compound-{tag}"
    shutil.rmtree(folder, ignore_errors=True)
    composition(sub, folder)
    DERIVED.mkdir(parents=True, exist_ok=True)
    out = DERIVED / f"compound {tag}.mp4"
    try:
        r = subprocess.run([*HF_CMD, "render", "--quality", "looks", "--gpu", "-o", str(out)], cwd=folder, capture_output=True,
                           text=True, encoding="utf-8", errors="ignore", env=_hf_env(), creationflags=NO_WINDOW, timeout=3600)
        if r.returncode == 0 and out.is_file():
            studio_mix.finish(folder, out, 0, max(duration(sub), 0.5))
    finally:
        shutil.rmtree(folder, ignore_errors=True)
    if r.returncode != 0 or not out.is_file():
        raise Problem("The compound clip could not be made.")
    m = add_media(out, uid)
    return {k: v for k, v in m.items() if k != "path"}


def bounce(pid: str, trk: str, rng, uid: str, admin: bool) -> dict:
    """The finished sound of the film, or of one track, as a new sound file in the media list (Bounce Mix to Track)."""
    from . import studio_deliver, studio_render
    pr = get(pid, uid, admin)
    if trk != "main" and not re.fullmatch(r"[VO]|A\d{1,2}|bus:B\d{1,2}", trk):
        raise Problem("Choose a track.")
    end = max(duration(pr), 0.5)
    a, b = (_num(rng[0], 0, end, 0), _num(rng[1], 0, end, end)) if isinstance(rng, list) and len(rng) == 2 else (0, end)
    if b - a < 0.1:
        raise Problem("That part is too short.")
    tag = secrets.token_hex(4)
    folder = RENDERS / f"bounce-{tag}"
    DERIVED.mkdir(parents=True, exist_ok=True)
    name = re.sub(r"[^\w \-]", "", pr["name"]).strip()[:40] or "Project"
    out = DERIVED / f"{name} mix {tag}.wav"
    try:
        composition({**pr, "gtl": None}, folder)
        plan = json.loads((folder / "plan.json").read_text(encoding="utf-8"))
        got = studio_render._sounds(plan, {"trk": trk, "disc": False}) if plan["items"] else []
        if not got or not got[0][1]["items"]:
            raise Problem("There is no sound on that track.")
        studio_mix.render(folder, got[0][1], a, b, out, studio_deliver.SOUND["wav"])
    finally:
        shutil.rmtree(folder, ignore_errors=True)
    return {k: v for k, v in add_media(out, uid).items() if k != "path"}


def _path(v) -> dict:
    """A motion-tracking path on a text or overlay: [seconds after its start, x, y] (share of the frame), in time order."""
    if not isinstance(v, list):
        return {}
    pts = []
    for q in v[:7200]:
        if isinstance(q, (list, tuple)) and len(q) == 3:
            try:
                pts.append([round(_num(q[0], 0, 36000, 0), 3), round(_num(q[1], -1, 2, 0.5), 4), round(_num(q[2], -1, 2, 0.5), 4)])
            except (TypeError, ValueError):
                continue
    pts.sort(key=lambda q: q[0])
    return {"path": pts} if len(pts) >= 2 else {}


def track(mid: str, t0: float, t1: float, box, face: bool, uid: str, admin: bool) -> dict:
    """Follow an object (box: x, y, w, h as a share of the video) or a face through a video from t0 to t1 (at most 120 s).
    Gives the centre about 15 times a second: [seconds in the video, x, y] as a share of the video."""
    import cv2
    if not may_use(mid, uid, admin):
        raise Problem("Media not found.")
    it = media().get(mid)
    if not it or it["kind"] != "video":
        raise Problem("Tracking works on video clips.")
    t0 = max(0.0, min(float(t0), it["duration"] - 0.1))
    t1 = max(t0 + 0.1, min(float(t1), it["duration"], t0 + 120))
    cap = cv2.VideoCapture(str(it["path"]))
    if not cap.isOpened():
        raise Problem("That video could not be opened.")
    cap.set(cv2.CAP_PROP_POS_MSEC, t0 * 1000)
    det = trk = None
    if face:
        from mediapipe.tasks import python as mpt
        from mediapipe.tasks.python import vision
        from .studio_fix import MP_DIR
        det = vision.FaceDetector.create_from_options(vision.FaceDetectorOptions(
            base_options=mpt.BaseOptions(model_asset_path=str(MP_DIR / "blaze_face_short_range.tflite")), min_detection_confidence=0.4))
    pts, last, lost, n, every = [], None, 0, 0, 1
    try:
        while True:
            ok, fr = cap.read()
            if not ok:
                break
            t = cap.get(cv2.CAP_PROP_POS_MSEC) / 1000
            if t > t1 + 0.001:
                break
            h, w = fr.shape[:2]
            sc = min(1.0, 960 / max(h, w))
            small = cv2.resize(fr, (round(w * sc), round(h * sc)), interpolation=cv2.INTER_AREA) if sc < 1 else fr
            sh, sw = small.shape[:2]
            if n == 0:
                fps = cap.get(cv2.CAP_PROP_FPS) or 30
                every = max(1, round(fps / 15))
            if face:
                import mediapipe as mp
                rgb = cv2.cvtColor(small, cv2.COLOR_BGR2RGB)
                found = det.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)).detections
                cs = [((d.bounding_box.origin_x + d.bounding_box.width / 2) / sw, (d.bounding_box.origin_y + d.bounding_box.height / 2) / sh,
                       d.bounding_box.width * d.bounding_box.height) for d in found]
                if cs:
                    if last is None:  # the face nearest the box (or the biggest one)
                        bx = (box[0] + box[2] / 2, box[1] + box[3] / 2) if box else None
                        c = min(cs, key=lambda q: (q[0] - bx[0]) ** 2 + (q[1] - bx[1]) ** 2) if bx else max(cs, key=lambda q: q[2])
                    else:  # the same face as before: the nearest one
                        c = min(cs, key=lambda q: (q[0] - last[0]) ** 2 + (q[1] - last[1]) ** 2)
                    cur = (c[0], c[1])
                else:
                    cur, lost = last, lost + 1
            else:
                if trk is None:
                    if not box:
                        raise Problem("Choose what to follow first.")
                    bx = [max(0, round(box[0] * sw)), max(0, round(box[1] * sh)), max(8, round(box[2] * sw)), max(8, round(box[3] * sh))]
                    trk = cv2.TrackerCSRT_create()
                    trk.init(small, tuple(bx))
                    cur = ((bx[0] + bx[2] / 2) / sw, (bx[1] + bx[3] / 2) / sh)
                else:
                    ok2, r = trk.update(small)
                    if ok2:
                        cur = ((r[0] + r[2] / 2) / sw, (r[1] + r[3] / 2) / sh)
                    else:
                        cur, lost = last, lost + 1
            if cur is not None:
                if last is not None:  # a little smoothing against jitter
                    cur = (last[0] * 0.35 + cur[0] * 0.65, last[1] * 0.35 + cur[1] * 0.65)
                last = cur
                if n % every == 0:
                    pts.append([round(t, 3), round(cur[0], 4), round(cur[1], 4)])
            n += 1
    finally:
        cap.release()
        if det:
            det.close()
    if len(pts) < 2:
        raise Problem("No face was found in that part of the video." if face else "Nothing could be followed there.")
    return {"pts": pts, "lost": round(lost / max(n, 1), 3)}


def _mc(v, m: dict) -> dict:
    """A multicam clip: its angles (media and how many seconds after the first angle each one started) and which one shows."""
    if not isinstance(v, dict) or not isinstance(v.get("angles"), list):
        return {}
    angles = [{"media": str(a.get("media")), "off": round(_num(a.get("off"), -36000, 36000, 0), 3)}
              for a in v["angles"][:25] if isinstance(a, dict) and m.get(str(a.get("media")), {}).get("kind") == "video"]
    if len(angles) < 2:
        return {}
    return {"mc": {"angles": angles, "a": int(_num(v.get("a"), 0, len(angles) - 1, 0))}}


def _pcm(path: str, sr: int, secs: float):
    import numpy as np
    out = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-t", str(secs), "-vn", "-ac", "1", "-ar", str(sr), "-f", "f32le", "-"],
                         capture_output=True, creationflags=NO_WINDOW, timeout=600)
    a = np.frombuffer(out.stdout, dtype=np.float32).astype(np.float64)
    return a - a.mean() if a.size else a


def multicam(ids: list, uid: str, admin: bool, sound: bool = False) -> dict:
    """Angles of one scene lined up by their sound: for each, how many seconds after the first angle it started
    (cross-correlation of the sound, 8 kHz, first 10 minutes), and how sure that is (0..1). With `sound`, sound files from a separate microphone count too."""
    import numpy as np
    mine = {k: v for k, v in media().items() if admin or v.get("owner") == uid}
    ids = [str(x) for x in ids][:25]
    if len(ids) < 2 or len(set(ids)) != len(ids):
        raise Problem("Choose two to 25 different video clips.")
    for i in ids:
        it = mine.get(i)
        if not it or it["kind"] not in (("video", "audio") if sound else ("video",)):
            raise Problem("Choose videos or sounds to line up." if sound else "Every angle must be one of your video clips.")
        if not it.get("has_audio"):
            raise Problem(f"“{it.get('name', 'A clip')}” has no sound, so it can't be lined up by sound.")
    sr, secs = 8000, 600
    base = _pcm(mine[ids[0]]["path"], sr, secs)
    out = [{"media": ids[0], "off": 0.0, "sure": 1.0}]
    for i in ids[1:]:
        b = _pcm(mine[i]["path"], sr, secs)
        if base.size < sr or b.size < sr:
            raise Problem("A clip is too short to line up (less than one second of sound).")
        n = 1 << int(math.ceil(math.log2(base.size + b.size)))
        c = np.fft.irfft(np.fft.rfft(base, n) * np.conj(np.fft.rfft(b, n)), n)
        k = int(np.argmax(c))
        lag = k if k < n - b.size else k - n  # base[t] ~ b[t - lag]: the angle started lag samples after the first
        norm = float(np.sqrt((base ** 2).sum() * (b ** 2).sum())) or 1.0
        out.append({"media": i, "off": round(lag / sr, 3), "sure": round(max(0.0, min(1.0, float(c[k]) / norm)), 3)})
    return {"angles": out}


def _seq(v) -> dict:
    """A clip made from another project (a nested sequence): which project, its name then, and when it was made."""
    if not isinstance(v, dict) or not re.fullmatch(r"[0-9a-f]{6,16}", str(v.get("id", ""))):
        return {}
    return {"seq": {"id": str(v["id"]), "name": str(v.get("name") or "")[:40], "at": round(_num(v.get("at"), 0, 1e11, 0), 3)}}


def nest(pid: str, src: str, uid: str, admin: bool) -> dict:
    """Another project (a sequence) rendered with everything in it - clips, text, overlays, sound - into one video,
    to be used as a clip in this project. The clip keeps which project it came from, so it can be made again after
    that project changes."""
    if not HF_BIN.exists():
        raise Problem("The HyperFrames renderer is not installed (tools\\hyperframes).")
    if str(src) == str(pid):
        raise Problem("A project can't be put inside itself.")
    get(pid, uid, admin)  # this project must be yours too
    pr = get(str(src), uid, admin)
    if not pr.get("clips") and not pr.get("texts"):
        raise Problem("That project is empty.")
    tag = secrets.token_hex(4)
    folder = RENDERS / f"nest-{tag}"
    shutil.rmtree(folder, ignore_errors=True)
    composition(pr, folder)
    DERIVED.mkdir(parents=True, exist_ok=True)
    safe = re.sub(r'[<>:"/\\|?*]+', "", pr["name"]).strip()[:30] or "project"
    out = DERIVED / f"{safe} sequence {tag}.mp4"
    try:
        r = subprocess.run([*HF_CMD, "render", "--quality", "looks", "--gpu", "-o", str(out)], cwd=folder, capture_output=True,
                           text=True, encoding="utf-8", errors="ignore", env=_hf_env(), creationflags=NO_WINDOW, timeout=7200)
        if r.returncode == 0 and out.is_file():
            studio_mix.finish(folder, out, 0, max(duration(pr), 0.5))
    finally:
        shutil.rmtree(folder, ignore_errors=True)
    if r.returncode != 0 or not out.is_file():
        raise Problem("That project could not be made into a clip.")
    m = add_media(out, uid)
    return {"media": {k: v for k, v in m.items() if k != "path"},
            "seq": {"id": pr["id"], "name": pr["name"][:40], "at": round(float(pr.get("updated") or time.time()), 3)}}


EXPORT_FMTS = {"mp4": ".mp4", "hevc": ".mp4", "webm": ".webm", "gif": ".gif", "audio": ".m4a"}
EXPORT_RES = ("project", "720", "1440", "2160")
EXPORT_FPS = (24, 25, 30, 50, 60)
EXPORT_RATES = ("", "4M", "8M", "16M", "40M")


def export_opts(v) -> dict:
    """The export settings: format, size (short side), frames a second and video bitrate."""
    v = v if isinstance(v, dict) else {}
    fps = int(_num(v.get("fps"), 1, 240, 30))
    return {"fmt": v.get("fmt") if v.get("fmt") in EXPORT_FMTS else "mp4", "res": v.get("res") if v.get("res") in EXPORT_RES else "project",
            "fps": fps if fps in EXPORT_FPS else 30, "rate": v.get("rate") if v.get("rate") in EXPORT_RATES else ""}


def _res_preset(w: int, h: int, res: str) -> str:
    """The renderer's own size preset for 1440p / 4K, when the project has a shape it knows (16:9, 9:16, 1:1)."""
    kind = "landscape" if w * 9 == h * 16 else "portrait" if w * 16 == h * 9 else "square" if w == h else ""
    if not kind or res not in ("1440", "2160"):
        return ""
    return f"{kind}-{'1440p' if res == '1440' else '4k'}"


def _needs_post(o: dict, w: int, h: int) -> bool:
    return (o["fmt"] in ("hevc", "gif", "audio") or o["res"] == "720" or (o["res"] in ("1440", "2160") and not _res_preset(w, h, o["res"]))
            or bool(o["rate"] and o["fmt"] == "mp4"))  # a set bitrate is encoded here (the renderer's GPU encoder keeps its own)


def _post_export(src: Path, final: Path, o: dict, w: int, h: int) -> None:
    """Turns the rendered MP4 into the chosen format: HEVC, a smaller or larger size, a GIF, or the sound only."""
    def run(args: list) -> bool:
        r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), *args, str(final)], capture_output=True, text=True,
                           errors="ignore", creationflags=NO_WINDOW, timeout=7200)
        return not r.returncode and final.exists() and final.stat().st_size > 0
    if o["fmt"] == "audio":
        if not run(["-vn", "-map", "0:a:0", "-c:a", "copy", "-movflags", "+faststart"]):
            raise Problem("This video has no sound to export.")
        return
    side = {"720": 720, "1440": 1440, "2160": 2160}.get(o["res"], 0)
    if o["fmt"] == "gif":
        g = min(o["fps"], 15)
        big = "640:-2" if w >= h else "-2:640"
        vf = f"fps={g},scale={big}:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4"
        if not run(["-an", "-filter_complex", vf, "-loop", "0"]):
            raise Problem("Could not make the GIF.")
        return
    vf = ["-vf", f"scale={side}:-2:flags=lanczos" if w <= h else f"scale=-2:{side}:flags=lanczos"] if side and not _res_preset(w, h, o["res"]) or o["res"] == "720" else []
    hevc = o["fmt"] == "hevc"
    rate = ["-b:v", o["rate"], "-maxrate", o["rate"], "-bufsize", o["rate"]] if o["rate"] else []
    gpu = ["-c:v", "hevc_nvenc" if hevc else "h264_nvenc", "-preset", "p5", *(rate or ["-rc", "vbr", "-cq", "23" if hevc else "21", "-b:v", "0"]),
           *(["-tag:v", "hvc1"] if hevc else []), "-pix_fmt", "yuv420p"]
    cpu = ["-c:v", "libx265" if hevc else "libx264", "-preset", "medium", *(rate or ["-crf", "22" if hevc else "18"]),
           *(["-tag:v", "hvc1"] if hevc else []), "-pix_fmt", "yuv420p"]
    for enc in (gpu, cpu):
        if run([*vf, *enc, "-c:a", "copy", "-movflags", "+faststart"]):
            return
    raise Problem("Could not convert the video.")


def export_versions(pid: str, uid: str, admin: bool, aspects, quality: str = "looks", part=None, opts=None) -> dict:
    """One click, several shapes: the same project exported as 9:16, 1:1, 16:9 (and 4:5), one after another.
    Positions are fractions of the frame and clips fill it, so each shape is reframed on its own."""
    shapes = []
    for a in aspects if isinstance(aspects, list) else []:
        if a in SIZES and a not in shapes:
            shapes.append(a)
    if not shapes:
        raise Problem("Pick at least one shape.")
    with _lock:
        get(pid, uid, admin)
        if pid in _renders:
            raise Problem("This video is already exporting.")
        jobs = [{"uid": uid, "admin": admin, "quality": quality, "part": part, "opts": opts, "aspect": a} for a in shapes]
        _queues[pid] = jobs[1:]
        return export(pid, uid, admin, quality, part, opts, shapes[0], {"i": 1, "of": len(shapes), "files": []})


def _next_in_queue(pid: str) -> None:
    """Starts the next waiting export of this project, carrying the finished files along."""
    jobs = _queues.get(pid)
    if not jobs:
        _queues.pop(pid, None)
        return
    ex = (_read(_pp(pid)) or {}).get("export") or {}
    if ex.get("status") == "cancelled":
        _queues.pop(pid, None)
        return
    b = dict(ex.get("batch") or {"i": 0, "of": len(jobs), "files": []})
    if ex.get("status") == "done" and ex.get("output"):
        b["files"] = [*b.get("files", []), ex["output"]]
    b["log"] = [*b.get("log", []), {k: ex[k] for k in ("status", "output", "error") if ex.get(k)}]
    b["i"] = b.get("i", 0) + 1
    j = jobs.pop(0)
    try:
        export(pid, j["uid"], j["admin"], j["quality"], j["part"], j["opts"], j["aspect"], b, bool(j.get("deliver")))
    except Exception as e:
        _queues.pop(pid, None)
        _update(pid, status="error", step="Stopped", error=str(e)[:300])


KNOWN_EXT = VIDEO_EXT | AUDIO_EXT | IMAGE_EXT | {".tif", ".tiff", ".exr", ".dpx", ".mxf"}


def bare_name(name: str) -> str:
    """A file name without its media extension: "film.mp4" is "film", "Trip v1.5" stays."""
    name = str(name).strip()
    while (dot := name.rfind(".")) > 0 and name[dot:].lower() in KNOWN_EXT:
        name = name[:dot].rstrip(" .")
    return name


def out_folder(path) -> Path:
    """The folder a person named for an export, made when it is not there yet. Never a folder of the system or of the studio itself."""
    raw = str(path or "").strip().strip('"')
    p = Path(raw).expanduser()
    if raw.startswith(("\\\\", "//")):
        raise Problem("Use a folder on this computer or on a drive with a letter, not a network address.")
    if not p.is_absolute():
        raise Problem("Give the whole path of the folder.")
    try:
        p = p.resolve()
    except (OSError, RuntimeError, ValueError):
        raise Problem("That folder can't be used.") from None
    env = [os.environ.get(k) for k in ("SystemRoot", "ProgramFiles", "ProgramFiles(x86)", "ProgramW6432", "ProgramData", "APPDATA", "LOCALAPPDATA")]
    never = [Path(x).resolve() for x in env if x] + [HOME, ROOT] + ([] if os.name == "nt" else [Path(x) for x in ("/bin", "/boot", "/dev", "/etc", "/lib", "/lib64", "/proc", "/root", "/run", "/sbin", "/sys", "/usr", "/var", "/System", "/Library", "/Applications", "/private/etc", "/private/var")])
    hidden = any(x.startswith((".", "$")) or x.lower() in ("system volume information", "recovery") for x in p.parts[1:])
    if p == Path(p.anchor) or hidden or any(p == x or x in p.parents for x in never):
        raise Problem("Videos can't be saved in a folder of the system or of a program. Choose a folder of your own, such as Videos or Desktop.")
    try:
        p.mkdir(parents=True, exist_ok=True)
    except OSError:
        raise Problem("That folder can't be made or written to.") from None
    if not os.access(p, os.W_OK):
        raise Problem("That folder can't be written to.")
    return p


def export(pid: str, uid: str, admin: bool, quality: str = "looks", part=None, opts=None, aspect=None, batch=None, deliver: bool = False, out_dir=None) -> dict:
    if not HF_BIN.exists():
        raise Problem("The HyperFrames renderer is not installed (tools\\hyperframes).")
    ensure_all(get(pid, uid, admin))
    with _lock:
        pr = get(pid, uid, admin)
        if pid in _renders:
            raise Problem("This video is already exporting.")
        x = studio_deliver.opts(opts) if deliver else {}
        if not pr["clips"] and not pr["texts"] and not (studio_deliver.is_sound(x) and pr["audio"]):
            raise Problem("Add a clip or some text first.")
        folder = RENDERS / pid
        shutil.rmtree(folder, ignore_errors=True)
        view = pr  # the project as rendered: another shape when one is asked for (the saved project keeps its own)
        if aspect in SIZES and tuple(SIZES[aspect]) != (pr["w"], pr["h"]):
            view = {**pr, "w": SIZES[aspect][0], "h": SIZES[aspect][1]}
        if x.get("alpha"):  # only the picture itself, on nothing
            view = {**view, "bg": "transparent"}
        composition(view, folder)
        if out_dir and not admin:
            raise Problem("Only the owner of this computer can choose the folder.")
        home = out_folder(out_dir) if out_dir else OUT_DIR
        home.mkdir(parents=True, exist_ok=True)
        named = bare_name(x.get("name") or "")
        base = named or (bare_name(re.sub(r'[<>:"/\\|?*]+', "", pr["name"])) or "video") + "-studio"
        if aspect in SIZES:
            base += "-" + aspect.replace(":", "x")
        o = export_opts(opts)
        if x:
            o["x"] = x
        ext = studio_deliver.ext(x, EXPORT_FMTS[o["fmt"]])
        n, out = 1, home / f"{base}{ext}"
        while out.exists():
            n += 1
            out = home / f"{base}-v{n}{ext}"
        post = _needs_post(o, view["w"], view["h"])
        first, more = ".mp4", []
        if x.get("fmt") in studio_deliver.FMTS and not studio_deliver.is_sound(x):
            first, more = studio_deliver.rendered(x)
            post = studio_deliver.needs_post(x, bool(_small(o, view["w"], view["h"])))
        target = out.with_name(out.name + ".render" if not ext else out.stem + ".render" + first) if post else out  # rendered first, then converted
        q = quality if quality in ("draft", "looks", "delivery") else "looks"
        rng = []
        if isinstance(part, (list, tuple)) and len(part) == 2:  # only a part of the film: a range, or the selected clip
            a, b = _num(part[0], 0, 36000, 0), _num(part[1], 0, 36000, 0)
            if b - a < 0.2:
                raise Problem("The part to export is too short.")
            rng = [round(a, 3), round(b, 3)]
        if x.get("burn"):
            names = [[round(a, 4), round(a + (c["out"] - c["in"]) / c["speed"], 4), (media().get(c["media"]) or {}).get("name", "")] for a, c in zip(clip_starts(pr["clips"]), pr["clips"])]
            studio_deliver.burn(folder / "index.html", x, view, o["fps"], names, time.strftime("%Y-%m-%d"))
        info = {"status": "running", "pct": 0, "step": "Starting", "output": str(out), "started": time.time(), "opts": o, **({"range": rng} if rng else {}),
                **({"batch": {**batch, "aspect": aspect}} if batch else {})}
        if studio_deliver.is_sound(x):  # nothing to draw: the sound is mixed straight from the files
            _renders[pid] = _NoProc()
            pr["export"] = info
            _write(_pp(pid), pr)
            threading.Thread(target=_sound_export, args=(pid, folder, out, x, rng or [0, max(duration(pr), 0.5)], (pr.get("master") or {}).get("lufs")), daemon=True).start()
            _emit(pr, project=pid, export=info)
            return info
        log = (folder / "render.log").open("w", encoding="utf-8", errors="ignore")
        preset = _res_preset(view["w"], view["h"], o["res"])
        hf_opts = ["--fps", str(o["fps"]), *(["--resolution", preset] if preset else []),
                   *(["--format", "webm"] if o["fmt"] == "webm" else []), *more]
        proc = subprocess.Popen([*HF_CMD, "render", "--quality", "draft" if o["fmt"] == "audio" else q, "--gpu", "-o", str(target), *hf_opts,
                                 *(["--start", str(rng[0]), "--end", str(rng[1])] if rng else [])], cwd=folder,
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8",
                                errors="ignore", env=_hf_env(), creationflags=NO_WINDOW)
        _renders[pid] = proc
        pr["export"] = info
        _write(_pp(pid), pr)
    threading.Thread(target=_watch, args=(pid, proc, log, target, out if post else None, o, view["w"], view["h"]), daemon=True).start()
    _emit(pr, project=pid, export=pr["export"])
    return pr["export"]


class _NoProc:
    """Stands for work that has no renderer to stop."""
    pid = 0


def _small(o: dict, w: int, h: int) -> int:
    """The short side to scale to after rendering, when the renderer can't make that size itself."""
    side = {"720": 720, "1440": 1440, "2160": 2160}.get(o["res"], 0)
    return side if side and (o["res"] == "720" or not _res_preset(w, h, o["res"])) else 0


def _sound_export(pid: str, folder: Path, out: Path, x: dict, rng: list, lufs) -> None:
    try:
        plan = json.loads((folder / "plan.json").read_text(encoding="utf-8"))
        if not plan["items"]:
            raise Problem("This video has no sound to export.")
        _update(pid, pct=20, step="Mixing sound")
        tmp = out.with_name(out.stem + ".mix.wav")
        try:
            loud = studio_mix.render(folder, plan, rng[0], rng[1], tmp, studio_deliver.SOUND["wav"])
            gain = []
            if isinstance(lufs, (int, float)) and loud.get("i", -99) > -70:
                _update(pid, pct=80, step="Levelling sound")
                gain = ["-af", f"loudnorm=I={lufs}:TP=-1.5:LRA=20:measured_I={loud['i']}:measured_TP={loud.get('tp', -1)}:measured_LRA={loud.get('lra', 5)}:measured_thresh={loud['i'] - 10}:linear=true,aresample=48000"]
            if bad := studio_deliver._ff(["-i", str(tmp), *studio_deliver.speakers(x, gain), *studio_deliver.SOUND[x["fmt"]], str(out)]):
                raise Problem(bad)
        finally:
            tmp.unlink(missing_ok=True)
        stopped = pid in _stopped
        if stopped:
            out.unlink(missing_ok=True)
        _update(pid, status="cancelled" if stopped else "done", pct=100, step="Stopped" if stopped else "Done", loud=loud, finished=time.time(), cover="")
    except Exception as e:
        out.unlink(missing_ok=True)
        _update(pid, status="error", step="Stopped", error=str(e)[:300] or "The export failed.")
    finally:
        _stopped.discard(pid)
        _renders.pop(pid, None)
    _next_in_queue(pid)


def export_jobs(pid: str, uid: str, admin: bool, jobs) -> dict:
    """The Deliver page's queue: any number of exports of this project, one after another. More can be added while it runs."""
    l = []
    for j in jobs[:100] if isinstance(jobs, list) else []:
        if isinstance(j, dict):
            l.append({"uid": uid, "admin": admin, "quality": j.get("quality", "looks"), "part": j.get("range"), "opts": j.get("opts"),
                      "aspect": j.get("aspect") if j.get("aspect") in SIZES else None, "deliver": True})
    if not l:
        raise Problem("Add a job to the queue first.")
    with _lock:
        pr = get(pid, uid, admin)
        if pid in _renders:
            _queues.setdefault(pid, []).extend(l)
            b = (pr.get("export") or {}).get("batch") or {"i": 1, "of": 1, "files": []}
            _update(pid, batch={**b, "of": b["of"] + len(l)})
            return get(pid, uid, admin)["export"]
        _queues[pid] = l[1:]
        j = l[0]
        try:
            return export(pid, uid, admin, j["quality"], j["part"], j["opts"], j["aspect"], {"i": 1, "of": len(l), "files": []}, True)
        except Exception:
            _queues.pop(pid, None)
            raise


def _watch(pid: str, proc: subprocess.Popen, log, out: Path, final: Path | None = None, o: dict | None = None, w: int = 0, h: int = 0) -> None:
    last, step = 0.0, "Starting"
    names = {"compile": "Preparing", "extract_video": "Reading clips", "process_audio": "Mixing sound",
             "start_browsers": "Starting", "capture": "Drawing frames", "encode": "Encoding", "assemble": "Finishing"}
    for line in proc.stdout:
        log.write(line)
        if line.startswith("@hf-progress"):
            try:
                j = json.loads(line.split(" ", 1)[1])
            except Exception:
                continue
            step = names.get(j.get("code", ""), step)
            if time.time() - last > 0.7:
                last = time.time()
                try:
                    _update(pid, pct=j.get("pct", 0), step=step)
                except Exception:
                    pass  # a missed progress tick is harmless; keep reading so the render never stalls
    code = proc.wait()
    log.close()
    _renders.pop(pid, None)
    time.sleep(0.2)
    x = (o or {}).get("x") or {}
    pics = out.is_dir()  # a folder of pictures has no sound and no cover
    if code == 0 and out.exists() and (any(out.iterdir()) if pics else out.stat().st_size > 0):
        now = _read(_pp(pid)) or {}
        if not pics and (o or {}).get("fmt") != "gif" and (RENDERS / pid / "mix.json").exists():  # the mixer's sound in place of the renderer's
            try:
                _update(pid, pct=99, step="Mixing sound")
                rng = (now.get("export") or {}).get("range") or [0, max(duration(now), 0.5)]
                _update(pid, loud=studio_mix.finish(RENDERS / pid, out, rng[0], min(rng[1], max(duration(now), 0.5))))
            except Exception as e:
                out.unlink(missing_ok=True)
                _update(pid, status="error", step="Stopped", error=str(e)[:300] or "Mixing the sound failed.")
                _next_in_queue(pid)
                return
        lufs = (now.get("master") or {}).get("lufs")
        if not pics and isinstance(lufs, (int, float)) and (o or {}).get("fmt") != "gif":
            try:
                _update(pid, pct=99, step="Levelling sound")
                level_loudness(out, lufs)
            except Exception:
                pass  # the video is still good, only not levelled
        if final is not None:  # HEVC, another size, GIF or sound only: convert the render
            try:
                _update(pid, pct=99, step="Converting")
                if x.get("fmt") in studio_deliver.FMTS:
                    studio_deliver.post(out, final, x, w, h, _small(o, w, h), o["rate"])
                else:
                    _post_export(out, final, o or export_opts({}), w, h)
            except Exception as e:
                shutil.rmtree(out, ignore_errors=True) if pics else out.unlink(missing_ok=True)
                _update(pid, status="error", step="Stopped", error=str(e)[:300] or "The export failed.")
                _next_in_queue(pid)
                return
            shutil.rmtree(out, ignore_errors=True) if pics else out.unlink(missing_ok=True)
            out = final
        cover = ""
        try:
            cur = _read(_pp(pid)) or {}
            at, rng = cur.get("cover"), (cur.get("export") or {}).get("range")
            if at is not None and rng:  # a part was exported: the cover frame counts from its start, and must be inside it
                at = at - rng[0] if rng[0] <= at < rng[1] else None
            if at is not None and not pics:  # the chosen cover frame, saved as a picture beside the video
                jpg = out.with_name(out.stem + "-cover.jpg")
                subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", str(at), "-i", str(out), "-frames:v", "1", "-q:v", "2", str(jpg)],
                               capture_output=True, creationflags=NO_WINDOW, timeout=120)
                cover = str(jpg) if jpg.exists() else ""
        except Exception:
            cover = ""
        _update(pid, status="done", pct=100, step="Done", finished=time.time(), cover=cover)
    else:
        tail = (RENDERS / pid / "render.log").read_text(encoding="utf-8", errors="ignore").strip().splitlines()[-4:]
        stopped = code == -9 or pid in _stopped
        _stopped.discard(pid)
        _update(pid, status="cancelled" if stopped else "error", step="Stopped",
                error=" ".join(tail)[-300:] or "The export failed.")
    _next_in_queue(pid)


def _update(pid: str, **kw) -> None:
    with _lock:
        pr = _read(_pp(pid))
        if not pr:
            return
        x = pr.setdefault("export", {})
        x.update(kw)
        if x.get("status") == "running":  # what the video card and the processor do meanwhile, and the most of it so far
            x["use"] = u = studio_load.now()
            x["peak"] = {**(x.get("peak") or {}), **{k: v if k == "card" else max(v, (x.get("peak") or {}).get(k, 0)) for k, v in u.items()}}
        else:
            x.pop("use", None)
        _write(_pp(pid), pr)
    _emit(pr, project=pid, export=pr["export"])


def show_file(p: Path) -> None:
    """Opens the folder with the file selected, in front of the browser: Windows leaves a window opened by a background program behind."""
    if sys.platform == "darwin":
        subprocess.Popen(["open", "-R", str(p)])
        return
    if os.name != "nt":
        subprocess.Popen(["xdg-open", str(p if p.is_dir() else p.parent)])
        return
    old = set(_folders())
    subprocess.Popen(["explorer", str(p)] if p.is_dir() else ["explorer", "/select,", str(p)])
    threading.Thread(target=_to_front, args=(p.name if p.is_dir() else p.parent.name, old), daemon=True).start()


def _folders() -> list[int]:
    """The open folder windows, the top one first."""
    import ctypes
    from ctypes import wintypes
    u, found = ctypes.WinDLL("user32"), []

    @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    def each(h, _):
        name = ctypes.create_unicode_buffer(64)
        u.GetClassNameW(wintypes.HWND(h), name, 64)
        if name.value == "CabinetWClass" and u.IsWindowVisible(wintypes.HWND(h)):
            found.append(h)
        return True
    u.EnumWindows(each, 0)
    return found


def _to_front(folder: str, old: set) -> None:
    import ctypes
    from ctypes import wintypes
    u = ctypes.WinDLL("user32")

    def title(h):
        t = ctypes.create_unicode_buffer(260)
        u.GetWindowTextW(wintypes.HWND(h), t, 260)
        return t.value
    for i in range(40):
        time.sleep(0.1)
        now = _folders()
        h = next((x for x in now if x not in old), None) or (next((x for x in now if title(x).startswith(folder)), None) if i > 7 else None)  # an open window of the folder is used again
        if h:
            w = wintypes.HWND(h)
            if u.IsIconic(w):
                u.ShowWindow(w, 9)
            for z in (-1, -2):  # above everything for a moment, then a normal window on top
                u.SetWindowPos(w, wintypes.HWND(z), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0040)
            u.SetForegroundWindow(w)
            return


def reveal(pid: str, uid: str, admin: bool) -> None:
    out = Path(get(pid, uid, admin).get("export", {}).get("output", ""))
    if not out.is_file():
        raise Problem("Export the video first.")
    show_file(out)


def cancel(pid: str, uid: str, admin: bool) -> None:
    get(pid, uid, admin)
    _queues.pop(pid, None)  # cancelling stops the whole queue of shapes
    p = _renders.get(pid)
    if p:
        _stopped.add(pid)
    if p and p.pid:
        subprocess.run(["taskkill", "/PID", str(p.pid), "/T", "/F"], capture_output=True, creationflags=NO_WINDOW)


_previews: set[Path] = set()  # folders whose preview server this engine started


def stop_previews(keep: Path | None = None) -> None:
    """Closes the preview servers Fulato Studio started (each is a program of its own that would run on for ever)."""
    if not HF_BIN.exists():
        return
    for folder in _previews | {f.parent.parent for f in RENDERS.glob("*/.hyperframes/preview") if any(f.iterdir())}:
        if folder == keep or not folder.is_dir():
            continue
        _previews.discard(folder)
        try:
            subprocess.run([*HF_CMD, "preview", "--stop"], cwd=folder, capture_output=True, timeout=30, env=_hf_env(), creationflags=NO_WINDOW)
        except (OSError, subprocess.SubprocessError):
            pass


def preview(pid: str, uid: str, admin: bool) -> str:
    """Open the project in the HyperFrames preview on localhost (frame-exact, the same engine as the export)."""
    pr = get(pid, uid, admin)
    folder = RENDERS / pid
    composition(pr, folder)
    stop_previews(folder)  # one at a time
    if not getattr(preview, "tidy", False):
        preview.tidy = True
        atexit.register(stop_previews)
    port = 3002 + int(pid[:4], 16) % 200
    _previews.add(folder)
    p = subprocess.Popen([*HF_CMD, "preview", "--background", "--no-open", "--port", str(port)], cwd=folder,
                         stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="ignore",
                         env=_hf_env(), creationflags=NO_WINDOW)
    from . import sandbox
    sandbox.end_with_us(p)  # the desktop app ends the engine by force, so tidying up at the end is not enough
    try:
        said = p.communicate(timeout=90)[0]
    except subprocess.TimeoutExpired:
        p.kill()
        raise Problem("The HyperFrames preview did not start in time.") from None
    m = re.search(r"https?://(?:localhost|127\.0\.0\.1):\d+\S*", said)
    if not m:
        raise Problem("The HyperFrames preview did not start. " + said.strip()[-200:])
    return m.group(0).rstrip(".,)")
