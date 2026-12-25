"""Is a scene all right? The page is opened and looked at in several moments: errors, files that are missing, text that leaves the picture, lies on other
text, can't be read or is too small, moments where nothing is to be seen, and motion that goes on after the end."""
from __future__ import annotations

import io
import re
from pathlib import Path

LOOK = r"""(() => {
  const W = innerWidth, H = innerHeight, out = [], name = (e) => { let s = e.tagName.toLowerCase(); if (e.id) return s + '#' + e.id; if (e.classList.length) s += '.' + [...e.classList].slice(0, 2).join('.'); const p = e.parentElement; return p && p !== document.body ? (p.id ? '#' + p.id : p.classList[0] ? '.' + p.classList[0] : p.tagName.toLowerCase()) + ' > ' + s : s }
  const texts = [], walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.data.trim() && !/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|TITLE)$/.test(n.parentElement.tagName) ? 1 : 2) }), of = new Map()
  while (walk.nextNode()) { const e = walk.currentNode.parentElement, k = e.closest('[aria-label]') || (getComputedStyle(e).display.startsWith('inline') && e.parentElement !== document.body ? e.parentElement : e); if (!of.has(k)) of.set(k, []); of.get(k).push(walk.currentNode) }
  let i = 0
  for (const [e, nodes] of of) {
    if (e.closest('[data-check="off"]')) continue
    // every piece of the text is cut only by the boxes around itself: words can have a box each
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, area = 0, left = 0, op = 1, hid = false
    for (const n of nodes) {
      let cx0 = -1e9, cy0 = -1e9, cx1 = 1e9, cy1 = 1e9, o = 1
      for (let p = n.parentElement; p; p = p.parentElement) {
        const g = getComputedStyle(p); o *= +g.opacity; if (g.display === 'none') hid = true
        if (p === document.body || p === document.documentElement || p.id === 'root' || p.hasAttribute('data-composition-id') || g.overflowX === 'visible' && g.overflowY === 'visible' && g.clipPath === 'none') continue
        const b = p.getBoundingClientRect(), i = g.clipPath.match(/^inset\(([^)]*)\)/), l = i ? i[1].split(' ').map(parseFloat) : [0], per = i && i[1].includes('%') ? 1 : 0, q = [l[0], l[1] ?? l[0], l[2] ?? l[0], l[3] ?? l[1] ?? l[0]].map((v, n) => (per ? v / 100 * (n % 2 ? b.width : b.height) : v))
        cx0 = Math.max(cx0, b.left + q[3]); cy0 = Math.max(cy0, b.top + q[0]); cx1 = Math.min(cx1, b.right - q[1]); cy1 = Math.min(cy1, b.bottom - q[2])
      }
      if (n === nodes[0]) op = o
      const r = document.createRange(); r.selectNodeContents(n)
      for (const b of r.getClientRects()) if (b.width && b.height) {
        x0 = Math.min(x0, b.left); y0 = Math.min(y0, b.top); x1 = Math.max(x1, b.right); y1 = Math.max(y1, b.bottom)
        area += b.width * b.height; left += Math.max(0, Math.min(b.right, cx1) - Math.max(b.left, cx0)) * Math.max(0, Math.min(b.bottom, cy1) - Math.max(b.top, cy0))
      }
    }
    if (!area) continue
    const g = getComputedStyle(nodes[0].parentElement); if (hid || g.visibility === 'hidden' || op < .05) continue
    const seen = left / area; if (seen < .1) continue
    const s = e.getBoundingClientRect(), k = e.offsetWidth ? s.width / e.offsetWidth : 1, clear = g.webkitTextFillColor === 'rgba(0, 0, 0, 0)' || g.color === 'rgba(0, 0, 0, 0)' || g.mixBlendMode !== 'normal'
    out.push({ i: i++, e: name(e), t: (e.getAttribute('aria-label') || nodes.map((n) => n.data).join(nodes.length > 1 ? ' ' : '')).replace(/\s+/g, ' ').trim().slice(0, 60), x: x0, y: y0, w: x1 - x0, h: y1 - y0, op, seen, size: parseFloat(g.fontSize) * (g.rotate === 'none' ? k : 1), color: clear ? '' : g.color, font: g.fontFamily, stroke: parseFloat(g.webkitTextStrokeWidth) > 1 || g.textShadow !== 'none' })
    window.__checked = window.__checked || []; window.__checked[i - 1] = e
  }
  for (let a = 0; a < out.length; a++) for (let b = a + 1; b < out.length; b++) if (window.__checked[a].contains(window.__checked[b]) || window.__checked[b].contains(window.__checked[a])) (out[a].kin = out[a].kin || []).push(b)
  return { W, H, texts: out }
})()"""

FACTS = r"""(() => {
  const l = window.__timelines || {}, root = document.querySelector('[data-composition-id]:not([data-composition-src])'), end = +root?.getAttribute('data-duration') || 0, bad = []
  for (const im of document.images) if (im.complete && !im.naturalWidth && im.getAttribute('src')) bad.push(im.getAttribute('src').slice(0, 120))
  const net = [...new Set(performance.getEntriesByType('resource').map((r) => r.name).filter((u) => /^https?:/.test(u) && new URL(u).host !== location.host).map((u) => u.slice(0, 140)))]
  const pen = document.createElement('canvas').getContext('2d'), wide = (f) => { pen.font = f; return pen.measureText('mmmMWl1i@\u0993\u0986').width }, fonts = new Set()
  for (const e of document.querySelectorAll('body *')) if ([...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) && !/^(SCRIPT|STYLE)$/.test(e.tagName)) fonts.add(getComputedStyle(e).fontFamily.split(',')[0].trim().replace(/^["']|["']$/g, ''))
  const gone = [...fonts].filter((f) => !/^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-.*|inherit)$/i.test(f) && wide(`40px "${f}", monospace`) === wide('40px monospace') && wide(`40px "${f}", serif`) === wide('40px serif'))
  const lines = Object.entries(l).filter(([, t]) => t && typeof t.duration === 'function').map(([k, t]) => { const host = document.querySelector(`[data-mount="${CSS.escape(k)}"]`); return [k, t.duration(), host ? +host.getAttribute('data-duration') || end : end] })
  return { lines, any: lines.some((x) => x[1] > 0) || (window.motion?.globalTimeline?.getChildren() || []).some((a) => !a.paused() && a.totalDuration() > 0) || !!window.__fulatoFrame || document.getAnimations().length > 0 || !!document.querySelector('video'), bad, net, gone, mounts: [...document.querySelectorAll('[data-composition-src]')].filter((e) => !e.children.length).map((e) => e.getAttribute('data-composition-src')) }
})()"""


def _light(c) -> float:
    v = [x / 255 for x in c[:3]]
    v = [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in v]
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]


def _contrast(im, k: float, t: dict) -> float | None:
    """How well a text stands out from what is behind it, as drawn (1 to 21)."""
    import numpy as np
    n = [float(x) for x in re.findall(r"[\d.]+", t["color"])]
    if len(n) < 3 or t["op"] < 0.6:
        return None
    x0, y0, x1, y1 = (round(v) for v in (t["x"] * k, t["y"] * k, (t["x"] + t["w"]) * k, (t["y"] + t["h"]) * k))
    a = np.asarray(im.crop((max(0, x0 - 2), max(0, y0 - 2), min(im.width, x1 + 2), min(im.height, y1 + 2))).convert("RGBA"), dtype=float).reshape(-1, 4)
    if a.shape[0] < 30 or a[:, 3].mean() < 128:
        return None
    a = a[:, :3]
    far = np.abs(a - np.array(n[:3])).max(1)
    back = a[far > 40]
    back = np.median(back, 0) if len(back) > len(a) * 0.15 else np.median(a, 0)
    x, y = sorted((_light(n), _light(back)))
    return (y + 0.05) / (x + 0.05)


def inspect(folder: Path, seconds: float, see_through: bool = False, keep: dict | None = None) -> tuple[list, list]:
    """(errors, warnings), each {what, where, at, fix}. `keep` gets the texts that stand still at each moment, and the picture without its words."""
    import numpy as np
    from PIL import Image

    from .engine import stills
    errors, warnings, said_of = [], [], set()

    def say(bad: bool, what: str, fix: str = "", where: str = "", at: float | None = None) -> None:
        key = (what.split(":")[0], where)
        if key in said_of:
            return
        said_of.add(key)
        (errors if bad else warnings).append({"what": what, **({"where": where} if where else {}), **({"at": at} if at is not None else {}), **({"fix": fix} if fix else {})})

    ts = [round(seconds * q, 3) for q in (0.04, 0.16, 0.3, 0.44, 0.58, 0.72, 0.86, 0.97)]

    def look(tab, job):
        out = []
        if keep is not None:
            keep.pop("bare", None)
        for t in ts:
            for d in (0.05, 0):  # a moment earlier too: what still moves is not judged
                at = max(0.0, t - d)
                tab.page.run(f"__fulatoSeek({at!r},{round(at * stills.FINE)})", 60)
                out.append((t, d, tab.page.run(LOOK, 60)))
            out[-1] = (*out[-1], tab.page.shot("png"))
            if keep is not None:
                bare = tab.page.run("!!document.querySelector('img,video,canvas') || [...document.querySelectorAll('body *')].some((e) => getComputedStyle(e).backgroundImage.includes('url('))", 60)
                if bare:
                    tab.page.run("(()=>{const s=document.createElement('style');s.id='__bare';s.textContent='*{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;-webkit-text-stroke:0!important}';document.head.append(s)})()", 60)
                keep.setdefault("bare", []).append(tab.page.shot("png") if bare else None)
                if bare:
                    tab.page.run("document.getElementById('__bare').remove()", 60)
        return out, tab.page.run(FACTS, 60)
    (seen, facts), said = stills.visit(folder, look, 640)
    for x in said[:6]:
        say(True, f"The page has an error: {x.splitlines()[0][:240]}", "Repair the script. Nothing after an error runs.", f"{m[1]}:{m[2]}" if (m := re.search(r"/[0-9a-f]{8,}/((?:[\w-]+/)*[\w.-]+\.(?:html|m?js|jsx|tsx?)):(\d+):\d+", x)) else "")
    for src in facts["mounts"]:
        say(True, f"A block is empty: {src}", "Its file is missing or has an error.", src)
    for src in facts["bad"]:
        say(True, f"A picture is missing: {src}", "Give the file as media: [id] and use the name in the answer.", src)
    if not facts["any"]:
        say(not see_through and not facts["lines"], "Nothing moves: no timeline was found", 'Register it after its tweens: window.__timelines["main"] = tl, with the data-composition-id of the first element as the name.')
    for k, d, end in facts["lines"]:
        if end and end + 0.15 < d < 1e6:
            say(False, f"The motion of {k} goes on after the end: it takes {d:.2f} s and has {end:g} s", "Make data-duration longer, or the motion shorter.", k)
    if facts["net"]:
        say(False, "Some files come from the internet: " + ", ".join(facts["net"][:3]), "They can change or be gone, and the scene then looks different. Put them into assets/.")
    if facts["gone"]:
        say(False, f"These fonts are not on this computer: {', '.join(facts['gone'][:4])}", "Another font is drawn instead. Use one from the list of fonts, or a file in assets/ with @font-face.")
    pics, small, whole, cut, out, came = [], None, set(), {}, {}, set()
    for n, ((_, _, was), (t, _, now, raw)) in enumerate(zip(seen[::2], seen[1::2])):
        im = Image.open(io.BytesIO(raw))
        im.load()
        k, W, H = im.width / now["W"], now["W"], now["H"]
        a = np.asarray(im.convert("RGBA"), dtype=np.int16)
        pics.append(a)
        before = {(x["e"], x["t"]): x for x in was["texts"]}
        still = {}
        for i, x in enumerate(now["texts"]):
            b = before.get((x["e"], x["t"]))
            if b and all(abs(b[q] - x[q]) < 1 for q in "xywh") and abs(b["op"] - x["op"]) < 0.02 and x["op"] > 0.3:
                still[i] = x
        if keep is not None:
            raw = keep["bare"][n]
            keep.setdefault("still", []).append((t, W, H, [x for x in still.values() if x["seen"] > 0.9], Image.open(io.BytesIO(raw)).convert("RGB") if raw else None))
        for i, x in still.items():
            word, big = f"“{x['t'][:40]}”", x["size"] > H * 0.2 or x["w"] > W * 1.15
            over = max(-x["x"], -x["y"], x["x"] + x["w"] - W, x["y"] + x["h"] - H) / min(W, H)
            if x["x"] + x["w"] <= 0 or x["y"] + x["h"] <= 0 or x["x"] >= W or x["y"] >= H:  # it waits outside for its moment
                out.setdefault((x["e"], x["t"]), (word, t))
                continue
            came.add((x["e"], x["t"]))
            if x["seen"] > 0.98 and over > 0.015:
                say(not big, f"Text leaves the picture: {word} by {round(over * min(W, H))} px", "Make it smaller, let it wrap (max-width), or move it. If it is meant to be cut, put data-check=\"off\" on it.", x["e"], t)
            if x["seen"] < 0.78 and len(x["t"]) > 1:  # single figures roll through their box in a counter
                cut.setdefault((x["e"], x["t"]), (word, t))
            else:
                whole.add((x["e"], x["t"]))
            if x["size"] < min(W, H) * 0.0165 and len(x["t"]) > 1:
                small = small or (x, t)
            r = _contrast(im, k, x) if x["color"] and x["seen"] > 0.9 and over <= 0 else None
            if r and r < (1.35 if x["stroke"] else 2.6):
                say(r < 1.35, f"Text can hardly be read: {word} has a contrast of {r:.1f} to 1", "Make it lighter or darker than what is behind it (3 to 1 or more), or put a plate behind it.", x["e"], t)
            for j, y in still.items():
                if j > i and j not in (x.get("kin") or []) and min(x["op"], y["op"]) > 0.5 and min(x["seen"], y["seen"]) > 0.9 and x["t"] != y["t"] and min(len(x["t"]), len(y["t"])) > 1:
                    w, h = min(x["x"] + x["w"], y["x"] + y["w"]) - max(x["x"], y["x"]), min(x["y"] + x["h"], y["y"] + y["h"]) - max(x["y"], y["y"])
                    if w > 4 and h > 4 and w * h > 0.18 * min(x["w"] * x["h"], y["w"] * y["h"]) and min(x["size"], y["size"]) > 0.3 * max(x["size"], y["size"]):
                        say(True, f"Two texts lie on each other: {word} and “{y['t'][:40]}”", "Move one of them, or let the first leave before the second comes.", x["e"], t)
    for key, (word, t) in out.items():
        if key not in came and not any((x["e"], x["t"]) == key and x["x"] + x["w"] > 0 and x["y"] + x["h"] > 0 and x["x"] < q[2]["W"] and x["y"] < q[2]["H"] for q in seen for x in q[2]["texts"]):
            say(False, f"Text stands outside the picture: {word}", "It is never to be seen at the moments that were checked. Move it in, or delete it.", key[0], t)
    for key, (word, t) in cut.items():
        if key not in whole:  # it may be on its way in or out: only what is never whole is a mistake
            say(False, f"Text is cut off by the box around it: {word}", "Give the box more room, or a line height of 1.2 or more.", key[0], t)
    if small:
        say(False, f"Text is very small: “{small[0]['t'][:40]}” is {small[0]['size']:.0f} px high", f"On a phone it can't be read. Use {max(20, round(min(seen[0][2]['W'], seen[0][2]['H']) * 0.022))} px or more.", small[0]["e"], small[1])
    drawn = [a[..., 3].max() > 8 if see_through else a[..., :3].reshape(-1, 3).std(0).max() > 1.5 for a in pics]
    if not any(drawn):
        say(True, "Nothing is ever to be seen", "Look at a frame with view_scene, and check that elements are inside the first element and not hidden.")
    elif not see_through and not all(drawn[1:-1]):
        t = next(t for t, d in list(zip(ts, drawn))[1:-1] if not d)
        say(False, "The picture is empty in the middle of the scene", "Start the next element earlier, or make the scene shorter.", "", t)
    if any(drawn) and len(pics) > 2 and all(np.abs(a - pics[0]).max() < 6 for a in pics[1:]) and facts["any"]:
        say(False, "The picture never changes", "Check that the timeline moves elements that exist.")
    return errors, warnings
