"""How texts look in an export: fonts, shapes, designs and text effects as CSS. A part of studio.py."""
from __future__ import annotations

import html
import json
import math
import re
import shutil
import unicodedata
import urllib.parse
from pathlib import Path

from . import studio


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
    return studio.FONTS.get(k) or f"'{html.escape(k.replace(chr(39), ''))}', {studio.FONTS['sans']}"

# text effect styles (glow, metal, gradient, 3D, outline...): CSS in em units, the same in the preview and the export
TEXTFX = {k: v for k, v in json.loads((Path(__file__).with_name("textfx.json")).read_text(encoding="utf-8")).items() if not k.startswith("_")}


MASKS = ("line", "mirror", "circle", "rect", "star", "heart")
_STAR = " ".join(f"{round(math.sin(i * math.pi / 5) * (0.5 if i % 2 == 0 else 0.2), 4)},{round(-math.cos(i * math.pi / 5) * (0.5 if i % 2 == 0 else 0.2), 4)}" for i in range(10))
_HEART = "M0 .38C-.12 .27-.5 .06-.5-.16-.5-.4-.22-.52 0-.3 .22-.52 .5-.4 .5-.16 .5 .06 .12 .27 0 .38Z"


def _mk(v) -> dict:
    """Shape mask on a clip: shape, centre x/y (share of the frame), width/height (share of the frame width), rotation, feather, invert."""
    if not isinstance(v, dict) or v.get("s") not in MASKS:
        return {}
    return {"s": v["s"], "x": studio._num(v.get("x"), -0.5, 1.5, 0.5), "y": studio._num(v.get("y"), -0.5, 1.5, 0.5), "w": studio._num(v.get("w"), 0.02, 3, 0.6),
            "h": studio._num(v.get("h"), 0.02, 3, 0.6), "r": studio._num(v.get("r"), -360, 360, 0), "f": studio._num(v.get("f"), 0, 1, 0), "inv": bool(v.get("inv"))}


def mask_svg(mk: dict, aspect: float) -> str:
    """The mask as an SVG picture (white = shown). The editor builds the same picture (maskSvg in app/src/edit/model.tsx)."""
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


# a text's own style, written by hand or by an AI app: these CSS properties, sizes in em (app/src/edit/motion.tsx draws the same)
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

# the same files under the names people know, for texts, graphics and scenes (engine/kit.js and app/src/textkit/fonts.css have the same list)
_LAT = "unicode-range:U+0000-024F,U+02BB-02DC,U+2000-206F,U+20A0-20B8,U+20BA-20CF,U+2122,U+2190-2215,U+FEFF,U+FFFD"
NAMED_FONTS = {"Baloo Da 2": ("400 800", (("baloo-latin", _LAT), ("baloo-bengali", _BN))), "Galada": ("400", (("galada-latin", _LAT), ("galada-bengali", _BN))),
               "Inter": ("100 900", (("inter-latin", _LAT), *((f, r) for n, f, r in DESIGN_FONTS if f in ("inter-cyrillic", "inter-greek")))),
               "Noto Sans Bengali": ("100 900", (("inter-latin", _LAT), ("notosans-bengali", _BN))),
               "Noto Serif Bengali": ("100 900", (("notoserif-latin", _LAT), ("notoserif-bengali", _BN)))}


def named_font(fam: str, folder: Path) -> str:
    """@font-face rules of a font that comes with the studio; its files are put beside the page."""
    weight, files = NAMED_FONTS[fam]
    (folder / "assets").mkdir(parents=True, exist_ok=True)
    for f, _ in files:
        shutil.copy2(Path(__file__).parent / "fonts" / f"{f}.woff2", folder / "assets" / f"{f}.woff2")
    return "".join(f"@font-face{{font-family:\"{fam}\";font-weight:{weight};src:url('assets/{f}.woff2') format('woff2');{r}}}" for f, r in files)


def _own_fonts(folder: Path) -> str:
    """Copies the fonts of the studio next to the page and returns their CSS."""
    (folder / "assets").mkdir(parents=True, exist_ok=True)
    for _, f, _r in DESIGN_FONTS:
        shutil.copy2(Path(__file__).parent / "fonts" / f"{f}.woff2", folder / "assets" / f"{f}.woff2")
    return "".join(f"@font-face{{font-family:'{n}';font-weight:100 900;src:url(assets/{f}.woff2) format('woff2');{r}}}" for n, f, r in DESIGN_FONTS)


def _design_kit(folder: Path) -> tuple[str, str]:
    """Copies the engine and its fonts next to the page; returns the font CSS and the script tag."""
    faces = _own_fonts(folder)
    shutil.copy2(Path(__file__).parent / "textdesign.js", folder / "assets" / "textdesign.js")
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
