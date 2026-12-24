"""A website as material for a film: pictures of it, its words, colors, fonts, logos and images. It is only looked at: nothing is clicked or filled in."""
from __future__ import annotations

import base64
import io
import json
import re
import time
import urllib.parse
from pathlib import Path

from .browser import Browser, BrowserError, Page

READ = r"""(() => {
  const shown = (e) => { const b = e.getBoundingClientRect(), g = getComputedStyle(e); return b.width > 1 && b.height > 1 && g.visibility !== 'hidden' && +g.opacity > .05 }, tidy = (s) => (s || '').replace(/\s+/g, ' ').trim()
  const pen = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })
  const hex = (c) => { pen.clearRect(0, 0, 1, 1); pen.fillStyle = c; pen.fillRect(0, 0, 1, 1); const d = pen.getImageData(0, 0, 1, 1).data; return d[3] < 200 ? '' : '#' + [...d].slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('') }
  const colors = {}, fonts = {}, add = (o, k, n) => { if (k) o[k] = (o[k] || 0) + n }, pics = [], seen = new Set()
  const pic = (u, e, alt) => { if (!u || u.startsWith('data:') && u.length < 300 || seen.has(u)) return; seen.add(u); const b = e.getBoundingClientRect(); pics.push({ url: u, about: tidy(alt).slice(0, 120), w: Math.round(b.width), h: Math.round(b.height), y: Math.round(b.top + scrollY) }) }
  let n = 0
  for (const e of document.querySelectorAll('body, body *')) {
    if (++n > 12000) break; if (!shown(e)) continue
    const g = getComputedStyle(e), b = e.getBoundingClientRect(), text = [...e.childNodes].filter((x) => x.nodeType === 3).map((x) => x.data).join('').trim()
    if (g.backgroundColor !== 'rgba(0, 0, 0, 0)') add(colors, hex(g.backgroundColor), Math.min(b.width, 1440) * Math.min(b.height, 1200))
    if (text) { add(colors, hex(g.color), text.length * parseFloat(g.fontSize) * 40); add(fonts, g.fontFamily.split(',')[0].replace(/["']/g, '').trim(), text.length) }
    if (e.tagName === 'IMG') pic(e.currentSrc || e.src, e, e.alt); const bg = g.backgroundImage.match(/url\("?([^")]+)"?\)/); if (bg && b.width > 60) pic(bg[1], e, 'background')
  }
  const logos = []; for (const e of document.querySelectorAll('header svg, nav svg, a[href="/"] svg, [class*=logo i] svg, svg[class*=logo i]')) if (shown(e) && logos.length < 6) { const c = e.cloneNode(true), b = e.getBoundingClientRect(); if (b.width < 20) continue; c.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); if (!c.getAttribute('viewBox')) c.setAttribute('viewBox', `0 0 ${b.width} ${b.height}`); c.style.color = getComputedStyle(e).color; if (c.outerHTML.length < 60000) logos.push(c.outerHTML) }
  const files = []; for (const s of document.styleSheets) { try { for (const r of s.cssRules) if (r instanceof CSSFontFaceRule) { const u = r.style.getPropertyValue('src').match(/url\("?([^")]+\.(?:woff2?|ttf|otf)[^")]*)"?\)/); if (u) files.push({ url: new URL(u[1], s.href || location.href).href, name: r.style.getPropertyValue('font-family').replace(/["']/g, '') }) } } catch {} }
  const top = (o, k) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, k).map((x) => x[0])
  return { title: document.title, about: document.querySelector('meta[name=description]')?.content || '', image: document.querySelector('meta[property="og:image"]')?.content || '', icon: document.querySelector('link[rel~=icon]')?.href || '', colors: top(colors, 16), fonts: top(fonts, 8), files,
    headings: [...document.querySelectorAll('h1,h2,h3')].filter(shown).map((e) => tidy(e.innerText)).filter(Boolean).slice(0, 40), buttons: [...new Set([...document.querySelectorAll('button,a[class*=btn i],a[class*=button i]')].filter(shown).map((e) => tidy(e.innerText)).filter((s) => s && s.length < 40))].slice(0, 20),
    words: (document.body.innerText || '').replace(/\n{3,}/g, '\n\n').trim().slice(0, 40000), pics: pics.sort((a, b) => b.w * b.h - a.w * a.h).slice(0, 60), logos, high: Math.max(document.documentElement.scrollHeight, document.body.scrollHeight) }
})()"""


def _name(url: str, kind: str, had: set) -> str:
    base = re.sub(r"[^A-Za-z0-9_-]+", "-", Path(urllib.parse.unquote(urllib.parse.urlsplit(url).path)).stem).strip("-")[:40] or "picture"
    name, i = f"{base}{kind}", 2
    while name.lower() in had:
        name, i = f"{base}-{i}{kind}", i + 1
    had.add(name.lower())
    return name


def site(url: str, folder: Path, seconds: float = 45) -> dict:
    """Fills the folder: screenshots/, assets/ and site.json. What the page says is returned."""
    from PIL import Image
    shots, assets = folder / "screenshots", folder / "assets"
    until = time.time() + seconds
    with Browser() as b:
        b.call("Browser.setDownloadBehavior", {"behavior": "deny"})
        p = Page(b, 1440, 900)
        try:
            p.open(url, 30)
        except BrowserError as e:
            if "finish loading" not in str(e):
                raise
        if p.run("location.protocol") not in ("http:", "https:"):
            raise BrowserError("The page could not be opened.")
        time.sleep(1.2)
        p.run("""(async () => { const w = (ms) => new Promise((r) => setTimeout(r, ms)); for (let y = 0, n = 0; y < document.documentElement.scrollHeight && n < 24; y += 700, n++) { scrollTo(0, y); await w(110) } scrollTo(0, 0); await w(400) })()""", 30)
        got = p.run(READ, 30)
        if not got["words"] and not got["pics"]:
            raise BrowserError("The page is empty. It may need a sign-in, or it blocks programs that open it.")
        shots.mkdir(parents=True, exist_ok=True)
        assets.mkdir(parents=True, exist_ok=True)
        views = []
        for i in range(min(8, max(1, -(-int(got["high"]) // 900)))):
            y = min(i * 900, max(0, int(got["high"]) - 900))
            p.run(f"scrollTo(0,{y}),new Promise((r)=>setTimeout(r,250))")
            raw = p.shot("png")
            (shots / f"page-{i + 1}.png").write_bytes(raw)
            views.append(Image.open(io.BytesIO(raw)).convert("RGB"))
        w, h = 480, 300
        cols = min(4, len(views))
        sheet = Image.new("RGB", (cols * (w + 8) + 8, -(-len(views) // cols) * (h + 8) + 8), "#23262e")
        for i, im in enumerate(views):
            sheet.paste(im.resize((w, h)), (8 + i % cols * (w + 8), 8 + i // cols * (h + 8)))
        sheet.save(folder / "sheet.jpg", quality=86)
        have = {}  # what the page has loaded already is read from the browser: nothing is asked from the website a second time
        def tree(t: dict) -> None:
            for r in t.get("resources", []):
                have[r["url"]] = (t["frame"]["id"], r.get("mimeType", ""))
            for c in t.get("childFrames", []):
                tree(c)
        tree(p.call("Page.getResourceTree")["frameTree"])
        names, out = set(), []
        ends = {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "image/gif": ".gif", "image/svg+xml": ".svg", "image/avif": ".avif", "font/woff2": ".woff2", "font/woff": ".woff", "font/ttf": ".ttf", "font/otf": ".otf"}
        want = [(x["url"], x) for x in got["pics"]] + [(f["url"], {"about": f"font {f['name']}"}) for f in got["files"][:12]] + ([(got["icon"], {"about": "icon"})] if got["icon"] else [])
        for u, x in want:
            if time.time() > until or len(out) >= 60:
                break
            frame, kind = have.get(u, ("", ""))
            end = ends.get(kind) or (m[0].lower() if (m := re.search(r"\.(woff2?|ttf|otf|svg|png|jpe?g|webp)(?=$|\?)", u.lower())) else "")
            try:
                if u.startswith("data:"):
                    head, _, body = u.partition(",")
                    end, raw = ends.get(head[5:].split(";")[0], ""), base64.b64decode(body) if ";base64" in head else urllib.parse.unquote_to_bytes(body)
                    u = "inline"
                elif frame:
                    r = p.call("Page.getResourceContent", {"frameId": frame, "url": u}, 15)
                    raw = base64.b64decode(r["content"]) if r.get("base64Encoded") else r["content"].encode()
                else:
                    continue
            except (BrowserError, ValueError):
                continue
            if not end or len(raw) < 80:
                continue
            name = _name(u, end, names)
            if end == ".avif":
                try:
                    name = _name(u, ".png", names)
                    Image.open(io.BytesIO(raw)).save(assets / name)
                except OSError:
                    continue
            else:
                (assets / name).write_bytes(raw)
            out.append({"file": name, "about": x.get("about") or "", **({"shown": f"{x['w']}x{x['h']}"} if x.get("w") else {})})
        for i, svg in enumerate(got.pop("logos")):
            (assets / f"logo-{i + 1}.svg").write_text(svg, encoding="utf-8")
            out.insert(i, {"file": f"logo-{i + 1}.svg", "about": "logo or mark from the top of the page"})
        got.update(files=out)
        got.pop("pics")
    (folder / "site.json").write_text(json.dumps(got, ensure_ascii=False), encoding="utf-8")
    return got
