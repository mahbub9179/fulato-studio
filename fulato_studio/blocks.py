"""Ready motion graphics, all made for Fulato Studio. They live in blocks/*.block as short pieces of HTML, CSS and script, need no internet, and fit any shape.

A piece starts with  === name | Title | groups | seconds | over  (over: it lies on a film), then a line about it, its values
(- id: kind = what it says at first) and the parts --html, --css and --js. In the CSS 3u is three hundredths of the shorter side of the picture.
"""
from __future__ import annotations

import html
import json
import re
from functools import lru_cache
from pathlib import Path

HERE = Path(__file__).with_name("blocks")
GROUPS = ("Titles", "Names", "Captions", "Charts and maps", "Phones and social", "Overlays", "Transitions", "Backgrounds", "3D", "Pictures", "Hand drawn", "Logos", "Code", "Reveals", "Movement")
KINDS = {"text": "string", "lines": "string", "color": "color", "number": "number", "yes": "boolean", "choice": "enum", "picture": "string"}
BASE = ("[data-composition-id]{position:absolute;inset:0;overflow:hidden;color:var(--ink,#fff);font-family:Inter,sans-serif;-webkit-font-smoothing:antialiased}*{box-sizing:border-box}"
        ".fill{position:absolute;inset:0;width:100%;height:100%}")


def _value(line: str) -> dict:
    m = re.fullmatch(r"- (\w+): (\w+)(?:\((.*?)\))? =(?: (.*))?", line)
    if not m or m[2] not in KINDS:
        raise ValueError(f"not a value: {line}")
    name, kind, more, first = m[1], m[2], m[3], (m[4] or "").replace("\\n", "\n")
    v = {"id": name, "type": KINDS[kind], "label": name[0].upper() + name[1:]}
    if kind == "number":
        first = float(first) if "." in first else int(first)
        if more:
            v["min"], v["max"] = (float(x) if "." in x else int(x) for x in more.split(".."))
    elif kind == "yes":
        first = first == "yes"
    elif kind == "choice":
        v["options"] = more.split("|")
    elif kind == "picture":
        v["picture"] = True
    return {**v, "default": first}


@lru_cache(1)
def everything() -> dict[str, dict]:
    """name: {name, title, groups, seconds, over, about, values, html, css, js}"""
    out = {}
    for f in sorted(HERE.glob("*.block")):
        for piece in re.split(r"^=== ", f.read_text(encoding="utf-8").replace("\r\n", "\n"), flags=re.M)[1:]:
            top, _, rest = piece.partition("\n")
            name, title, groups, seconds, *more = (x.strip() for x in top.split("|"))
            head, *parts = re.split(r"^--(html|css|js)\n", rest, flags=re.M)
            said = [x for x in head.splitlines() if x.strip()]
            b = {"name": name, "title": title, "groups": [g.strip() for g in groups.split(",")], "seconds": float(seconds), "over": "over" in more, "three": "three" in more, "about": said[0],
                 "values": [_value(x) for x in said[1:]], "html": "", "css": "", "js": "", **{parts[i]: parts[i + 1].strip() for i in range(0, len(parts), 2)}}
            if name in out or set(b["groups"]) - set(GROUPS):
                raise ValueError(f"block {name}: twice, or a group that does not exist")
            out[name] = b
    return out


def page(name: str) -> str:
    """The block as a file of a scene."""
    b = everything()[name]
    css = re.sub(r"(?<![\w.#-])(-?(?:\d*\.)?\d+)u\b", r"calc(var(--u)*\1)", b["css"])
    css = re.sub(r":scope \.(tall|wide|square) ", r"[data-composition-id].\1 ", css)
    back = "[data-composition-id]{background:var(--back)}" if any(v["id"] == "back" for v in b["values"]) else ""
    vals = html.escape(json.dumps(b["values"], ensure_ascii=False), quote=True)
    code = f"const {{ v, root, W, H, D, tl, $, $$, u, rand, el, svg, words, rows, num, count, canvas, frame, shader, picture, leave, clamp }} = kit\n{b['js']}"
    script = (f'<script type="module">\nimport * as THREE from "./assets/lib/three.module.min.js"\nfulatoScene.block((kit) => {{\n{code}\n}})\n</script>' if b["three"] else f"<script>\nfulatoScene.block((kit) => {{\n{code}\n}})\n</script>")
    return (f'<!doctype html>\n<html lang="en"><head><meta charset="UTF-8"><title>{html.escape(b["title"])}</title></head><body>\n<template>\n<div data-composition-id="{name}" data-duration="{b["seconds"]:g}" '
            f"data-composition-variables='{vals}'>\n{b['html']}\n</div>\n<style>\n{BASE}\n{back}\n{css}\n</style>\n{script}\n</template>\n</body></html>\n")


def row(b: dict) -> dict:
    """What a list shows of a block."""
    return {"name": b["name"], "title": b["title"], "about": b["about"], "groups": b["groups"], "seconds": b["seconds"], "over": b["over"], "video": f"/api/scenes/see/{b['name']}"}


def find(q: str, count: int = 12) -> dict:
    l = everything().values()
    words = [w.rstrip("s") for w in re.findall(r"[a-z0-9]+", str(q or "").lower()) if len(w) > 1 or w == "3d"]
    if not words:
        return {"blocks": len(l), "groups": {g: n for g in GROUPS if (n := sum(g in b["groups"] for b in l))}, "next": "Search for a word or a group."}

    def score(b: dict) -> int:
        name, tags, text = f"{b['name']} {b['title']}".lower(), " ".join(b["groups"]).lower(), f"{b['about']} {' '.join(v['id'] for v in b['values'])}".lower()
        return sum(6 * (w in name) + 4 * (w in tags) + (w in text) for w in words) + 5 * all(w in f"{name} {tags} {text}" for w in words)
    got = sorted((b for b in l if score(b)), key=lambda b: -score(b))[:max(1, min(40, count))]
    return {"found": [{**row(b), "size": "any", "values": [v["id"] for v in b["values"]]} for b in got], "next": "make_scene or edit_scene with blocks: [name] brings one in and tells its values."}
