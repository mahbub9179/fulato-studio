"""What a scene is made of: its texts, pictures, shapes and groups as a tree, each with the time it is seen, its place in the picture and its line in
the code. A layer can be switched off; that is one style rule in index.html, so the code of the scene stays as it is."""
from __future__ import annotations

import hashlib
import html
import json
import re
import threading
from pathlib import Path

from . import scenes
from .accounts import Problem

MOST = 700  # layers of one scene
OFF = re.compile(r'\s*<style id="fulato-off">.*?</style>', re.S)
PATH = re.compile(r"(?:#[A-Za-z_][\w-]*|body)(?: > [a-z][a-z0-9-]*:nth-child\(\d{1,4}\))*")
HIDE = "{visibility:hidden!important;opacity:0!important}"
_kept: dict[str, tuple[str, dict]] = {}
_guard = threading.Lock()

# Remembers in the page what was seen at each moment; `list` gives it as one list, parents first.
WALK = r"""(() => {
  if (window.__layers) return
  const W = innerWidth, H = innerHeight, all = new Map(), had = new Map(), skip = /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT|LINK|META|TITLE|BR|WBR|SOURCE|TRACK)$/, soft = /^(SPAN|B|I|EM|STRONG|SMALL|A|U|S|MARK|CODE|SUB|SUP|BR|WBR|DIV)$/
  const INNER = /^(AbsoluteFill|Sequence|Series|Img|Video|OffthreadVideo|Audio|Html5Audio|Html5Video|Composition|Loop|Freeze|Still|Fragment|Scene|Root|App)$/
  const part = (e) => { // the name of the component that made this element
    const k = Object.keys(e).find((x) => x.startsWith('__reactFiber$')); let f = k && e[k].return
    for (; f; f = f.return) { if (typeof f.type === 'string') return ''; const n = typeof f.type === 'function' ? f.type.displayName || f.type.name : ''; if (n && n.length > 2 && !INNER.test(n)) return n }
    return ''
  }
  const path = (e) => { const l = []; for (let x = e; x && x !== document.documentElement; x = x.parentElement) { if (x.id && /^[A-Za-z_][\w-]*$/.test(x.id) && document.querySelectorAll('#' + x.id).length === 1) { l.unshift('#' + x.id); break } if (x === document.body) { l.unshift('body'); break } l.unshift(x.tagName.toLowerCase() + ':nth-child(' + ([...x.parentElement.children].indexOf(x) + 1) + ')') } return l.join(' > ') }
  const words = (e) => (e.innerText || e.textContent || '').replace(/\s+/g, ' ').trim()
  const flat = (e, g) => { // a text whose words or letters have boxes of their own is one text
    if (!words(e)) return false
    for (const x of e.querySelectorAll('*')) { if (skip.test(x.tagName)) continue; if (!soft.test(x.tagName)) return false; if (x.tagName === 'DIV') { const d = getComputedStyle(x); if (!d.display.startsWith('inline') && !(g.display.includes('flex') && words(x).length < 24 && !x.querySelector('div'))) return false } if (x.id) return false }
    return true
  }
  const paint = (g) => (g.backgroundImage !== 'none' || !/^(transparent|rgba\(\d+, \d+, \d+, 0\))$/.test(g.backgroundColor) || g.boxShadow !== 'none' || g.backdropFilter && g.backdropFilter !== 'none' || ['Top', 'Left', 'Right', 'Bottom'].some((s) => parseFloat(g['border' + s + 'Width']) > 0 && g['border' + s + 'Style'] !== 'none'))
  const look = (t, off) => {
    let n = 0
    const go = (e, up, op, seen) => {
      if (n > 6000 || skip.test(e.tagName)) return []
      n++
      const g = getComputedStyle(e), k = path(e), away = off.has(k), tag = e.tagName
      const o = away ? op : op * +g.opacity, on = seen && g.display !== 'none' && o > 0.02, vis = on && (away || g.visibility !== 'hidden')
      let kind = tag === 'IMG' || tag === 'PICTURE' ? 'picture' : tag === 'VIDEO' ? 'video' : tag === 'AUDIO' ? 'sound' : tag === 'CANVAS' ? 'canvas' : tag === 'svg' || tag === 'SVG' ? 'drawing' : tag === 'IFRAME' ? 'page' : flat(e, g) ? 'text' : ''
      const leaf = !!kind, face = paint(g), kids = leaf ? [] : [...e.children].flatMap((c) => go(c, k, o, on))
      if (!leaf) {
        if (kids.length === 1 && !e.id && !face) return kids // a box around one thing is no layer
        if (!kids.length) { if (!face) return []; kind = /url\(/.test(g.backgroundImage) ? 'picture' : 'shape' } else kind = 'group'
      }
      const r = e.getBoundingClientRect(), b = [r.left / W, r.top / H, r.width / W, r.height / H], area = Math.max(0, Math.min(1, b[0] + b[2]) - Math.max(0, b[0])) * Math.max(0, Math.min(1, b[1] + b[3]) - Math.max(0, b[1]))
      const show = kind === 'sound' || vis && (kind === 'group' ? kids.some((x) => x.show) || face && area > 0 : area > 0.00002)
      const src = (e.currentSrc || e.getAttribute('src') || (kind === 'picture' && (g.backgroundImage.match(/url\("([^"]+)/) || [])[1]) || '').split(/[?#]/)[0].split('/').pop()
      const p = part(e), sig = [tag, typeof e.className === 'string' ? e.className : '', e.id, src, p, kind === 'text' ? g.fontSize + g.fontWeight : ''].join('|')
      // one place in the page can hold one thing after another: another element of another kind is a layer of its own
      const l = had.get(k) || []; if (!l.length) had.set(k, l)
      let a = l.find((x) => x.e === e) || l.find((x) => x.sig === sig && (kind === 'text' || !kids.length || kids.some((c) => x.kids.has(c.k)))); if (a) a.e = e
      else { a = { id: k + (l.length ? '@' + l.length : ''), path: k, e, sig, kind, ts: [], says: [], name: e.id || '', part: p, cls: typeof e.className === 'string' ? e.className.split(/\s+/)[0] : '', src, best: 0, off: away, kids: new Set() }; l.push(a); all.set(a.id, a) }
      if (kind === 'group') a.kind = kind
      if (e.dataset.start !== undefined && +e.dataset.duration > 0) a.own = [+e.dataset.start, +e.dataset.start + +e.dataset.duration]
      for (const x of kids) a.kids.add(x.k)
      if (show) {
        a.ts.push(t)
        const v = area * o; if (v > a.best) { a.best = v; a.box = b.map((x) => +x.toFixed(4)); a.at = t }
        if (kind === 'text') { const w = words(e).slice(0, 90), l = a.says[a.says.length - 1]; if (!l || l[0] !== w) a.says.push([w, t, t]); else l[2] = t }
      }
      return [{ k: a.id, show }]
    }
    return go(document.querySelector('[data-composition-id]:not([data-composition-src])') || document.body, '', 1, true)
  }
  window.__layers = { look: (t, off) => { look(t, new Set(off)) }, list: () => [...all.values()].map((a) => ({ ...a, e: 0, alone: had.get(a.path).length === 1, kids: [...a.kids] })) }
})()"""


def off_of(page: str) -> list[str]:
    """The layers that are switched off in this page."""
    m = OFF.search(page)
    return [s for s in (x.strip() for x in html.unescape(m[0][m[0].index(">") + 1:]).split("{")[0].split(",")) if PATH.fullmatch(s)] if m else []


def _put_off(page: str, l: list[str]) -> str:
    page = OFF.sub("", page)
    if not l:
        return page
    tag = f'<style id="fulato-off">{", ".join(l)}{HIDE}</style>'
    at = re.search(r"</head\s*>", page, re.I)
    return page[:at.start()] + tag + page[at.start():] if at else re.sub(r"<body[^>]*>", lambda m: m[0] + tag, page, count=1, flags=re.I)


def switch(sid: str, layer: str, off: bool) -> dict:
    if not PATH.fullmatch(str(layer)):
        raise Problem("That is no layer of this scene.")
    f = scenes._folder(sid) / "index.html"
    page = f.read_text(encoding="utf-8")
    l = [x for x in off_of(page) if x != layer] + ([layer] if off else [])
    scenes.write({"files": {"index.html": _put_off(page, l[-200:])}}, "You", sid, look=False)
    with _guard:  # the tree is the same, only this layer has changed
        if sid in _kept:
            for x in _flat(_kept[sid][1]["layers"]):
                if x["id"] == layer:
                    x["off"] = off
            _kept[sid] = (_sign(sid), _kept[sid][1])
    return {"scene": sid, "layer": layer, "off": off}


def _flat(l: list[dict]):
    for x in l:
        yield x
        yield from _flat(x.get("layers") or [])


def _sign(sid: str) -> str:
    from .scene_link import _sig
    return hashlib.sha256(repr(_sig(scenes._folder(sid))).encode()).hexdigest()


def times(seconds: float) -> list[float]:
    step = max(0.25, seconds / 140)
    n = max(2, int(seconds / step))
    return [round(min(seconds - 0.03, (i + 0.5) * seconds / n), 3) for i in range(n)]


def look(folder: Path, seconds: float) -> list[dict]:
    """The tree of a scene in this folder."""
    from .engine import stills
    off = off_of((folder / "index.html").read_text(encoding="utf-8"))
    ts = times(max(0.1, seconds))

    def f(tab, job):
        tab.page.run(WALK, 60)
        for t in ts:
            tab.page.run(f"__fulatoSeek({t!r},{round(t * stills.FINE)})", 60)
            tab.page.run(f"__layers.look({t!r},{json.dumps(off)})", 60)
        return tab.page.run("__layers.list()", 60)
    got, _ = stills.visit(folder, f, 640)
    return _tree(folder, got, ts, seconds)


def _tree(folder: Path, got: list[dict], ts: list[float], seconds: float) -> list[dict]:
    from .scene_link import _files
    code = [(f.relative_to(folder).as_posix(), f.read_text(encoding="utf-8")) for f in _files(folder)]
    half = (ts[1] - ts[0]) / 2 if len(ts) > 1 else seconds / 2
    all_, child = {x["id"]: x for x in got}, {k for x in got for k in x["kids"]}

    def span(a: float, b: float) -> dict:
        a, b = a - half, b + half
        return {"from": 0 if a < 0.02 else round(a, 1), "to": round(seconds if b > seconds - 0.02 else b, 1)}

    def one(x: dict, deep: int) -> dict | None:
        kids = [y for k in x["kids"] if k in all_ and deep < 40 and (y := one(all_[k], deep + 1))]
        if x["kind"] == "group" and not kids or not x["ts"] and not kids and not x["off"]:
            return None
        said = [s for s in x["says"] if s[0]]
        moments = len({s[0] for s in said}) > 1 and sum(any(c.isalpha() for c in s[0]) for s in said) > 1 and not _grows(said)
        name = (said[0][0] if said else "") or _nice(x["name"]) or _nice(x["part"]) or x["src"] or _nice(x["cls"])
        ts_ = x["ts"] or [t for k in kids for t in (k["from"], k["to"])] or [0]
        out = {"id": x["id"], "kind": x["kind"], "name": name[:80], **(span(min(ts_), max(ts_))), "box": x.get("box"), "at": x.get("at", ts_[0]), "off": x["off"],
               "sure": x["alone"]}  # the same place in the page is always the same thing: it can be switched off
        if x.get("own"):
            out.update({"from": round(max(0, x["own"][0]), 2), "to": round(min(seconds, x["own"][1]), 2)})
        if moments:
            out["says"] = [{"text": s[0], "at": s[1], **span(s[1], s[2])} for s in said[:200]]
        if at := _line(code, x, said):
            out["file"], out["line"] = at
        if kids:
            out["layers"] = kids
        return out
    tops = [y for x in got if x["id"] not in child and (y := one(x, 0))]
    while len(tops) == 1 and tops[0].get("layers") and not tops[0]["off"]:  # the page itself is no layer
        tops = tops[0]["layers"]
    n = 0

    def cut(l: list[dict]) -> list[dict]:
        nonlocal n
        out = []
        for x in l:
            if n >= MOST:
                break
            n += 1
            if x.get("layers"):
                x["layers"] = cut(x["layers"])
            out.append(x)
        return out
    return cut(tops)


def _grows(said: list) -> bool:
    """Typed letter by letter, or a number that counts: one text, not many."""
    pairs = list(zip(said, said[1:]))
    return bool(pairs) and sum(a[0].startswith(b[0]) or b[0].startswith(a[0]) or re.sub(r"[\d.,:%\s]", "", a[0]) == re.sub(r"[\d.,:%\s]", "", b[0]) for a, b in pairs) > len(pairs) * 0.6


def _nice(s: str) -> str:
    s = re.sub(r"(?<=[a-z0-9])(?=[A-Z])|[-_]+", " ", s or "").strip()
    return s[:1].upper() + s[1:].lower() if s else ""


def _line(code: list, x: dict, said: list) -> tuple[str, int] | None:
    finds = [re.escape(x["name"]).join((r"\bid\s*=\s*\{?[\"']", r"[\"']"))] if x["name"] else []
    if said:
        finds += [re.escape(html.escape(said[0][0], quote=False)), r"[\s\S]{0,60}?".join(re.escape(w) for w in said[0][0].split()[:3])]
    if x["src"]:
        finds.append(re.escape(x["src"]))
    if x["part"]:
        finds.append(rf"\b(?:function|const)\s+{re.escape(x['part'])}\b")
    if x["cls"]:
        finds.append(rf"class(?:Name)?=\{{?[\"'][^\"']*\b{re.escape(x['cls'])}\b")
    for q in finds:
        for rel, t in code:
            if m := re.search(q, t):
                return rel, t.count("\n", 0, m.start()) + 1
    return None


def layers(sid: str) -> dict:
    """The layers of a scene. Looked at once for every state of its code."""
    m, now = scenes.get(sid), _sign(sid)
    with _guard:
        had = _kept.get(sid)
    if had and had[0] == now:
        return had[1]
    folder = scenes._folder(sid)
    try:
        l = look(folder, float(m["seconds"]))
    except (RuntimeError, OSError) as e:
        raise Problem("The layers could not be read: " + str(e)[-300:]) from None
    out = {"scene": sid, "name": m["name"], "seconds": m["seconds"], "count": sum(1 for _ in _flat(l)), "layers": l}
    with _guard:
        _kept[sid] = (now, out)
        while len(_kept) > 40:
            _kept.pop(next(iter(_kept)))
    return out
