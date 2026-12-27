/* The clock of a page that is drawn frame by frame. It is put in before the page's own code.
   __fulatoSeek(time, frame) puts everything on the page at that moment and is done when the picture is ready to be taken:
   timelines, CSS and Web animations, requestAnimationFrame, timers, Date, elements with a start and a length, and the frames of videos. */
(() => {
  if (window.__fulatoSeek) return
  window.__timelines = window.__timelines || {}
  const real = { raf: window.requestAnimationFrame.bind(window), st: window.setTimeout.bind(window), ct: window.clearTimeout.bind(window), now: performance.now.bind(performance), date: Date.now.bind(Date) }
  const T0 = 1767225600000 // the page believes it is this moment when the film starts: the same in every export
  let at = 0, armed = false, id = 1, frames = new Map(), timers = new Map()
  const F = (window.__fulato = window.__fulato || {}), EPS = 1e-6
  // until the film starts, the page's clock stands at zero: how long a page takes to load never moves its animations
  performance.now = () => at * 1000
  Date.now = () => T0 + Math.round(at * 1000)
  const D = Date; class Day extends D { constructor(...a) { a.length ? super(...a) : super(T0 + Math.round(at * 1000)) } }
  Day.now = Date.now; window.Date = Day
  let s = 1234567 // the same "random" numbers in every worker
  Math.random = () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  window.requestAnimationFrame = (f) => { frames.set(++id, f); return id }
  window.cancelAnimationFrame = (n) => { frames.delete(n) }
  window.setTimeout = (f, ms = 0, ...a) => { if (typeof f !== 'function' || (!armed && !(ms >= 20))) return real.st(f, ms, ...a); timers.set(++id + 1e9, { t: at * 1000 + Math.max(0, +ms || 0), f: () => f(...a) }); return id + 1e9 }
  window.clearTimeout = (n) => { timers.delete(n) || real.ct(n) }
  window.setInterval = (f, ms = 0, ...a) => { const k = ++id + 2e9, step = Math.max(4, +ms || 0), go = (t) => timers.set(k, { t, f: () => { go(t + step); f(...a) } }); go(at * 1000 + step); return k }
  window.clearInterval = (n) => { timers.delete(n) }
  const wait = (ms) => new Promise((r) => real.st(r, ms))
  const num = (e, k, d = 0) => { const v = parseFloat(e.getAttribute(k)); return v === v ? v : d }
  /** when an element with its own times begins on the film's clock, counting the pages it lies in */
  const begin = (e) => { let t = 0; for (let p = e; p; p = p.parentElement) if (p.hasAttribute('data-start')) t += num(p, 'data-start') * (p === e || p.hasAttribute('data-composition-id') ? 1 : 0); return t }

  // videos: their exact frames come from the studio, so the page never plays them
  F.videos = []
  function takeVideos() {
    for (const v of document.querySelectorAll('video')) {
      if (v.__f) continue
      const src = v.getAttribute('src') || v.querySelector('source')?.getAttribute('src') || v.getAttribute('data-src') || ''
      v.__f = 1; v.removeAttribute('src'); v.querySelectorAll('source').forEach((x) => x.remove()); v.preload = 'none'
      if (v.id === '') v.id = `fv${F.videos.length}`
      F.videos.push({ el: v, id: v.id, src, start: begin(v), dur: num(v, 'data-duration', 1e9), from: num(v, 'data-media-start'), rate: num(v, 'data-playback-rate', 1) || 1, loop: v.hasAttribute('loop') })
    }
  }
  const LOOK = ['objectFit', 'objectPosition', 'borderRadius', 'filter', 'transform', 'transformOrigin', 'opacity', 'mixBlendMode', 'clipPath', 'zIndex', 'boxShadow', 'border', 'maskImage', 'maskSize', 'maskPosition', 'maskRepeat']
  function follow(x, on) { // the page may move, fade or hide the video itself: its picture does the same
    const g = getComputedStyle(x.el), c = x.cv
    for (const k of LOOK.slice(0, 12)) if (x.was[k] !== g[k]) c.style[k] = x.was[k] = g[k]
    const vis = on && g.visibility !== 'hidden' ? '' : 'hidden'; if (c.style.visibility !== vis) c.style.visibility = vis
    const at = `${x.el.offsetLeft},${x.el.offsetTop},${x.el.offsetWidth},${x.el.offsetHeight}`; if (at !== x.at) { x.at = at; F.lay(x) }
  }
  function place(x) { // a canvas exactly over the video, shown the way the video would be
    const v = x.el, c = document.createElement('canvas'); c.id = `__render_frame_${x.id}__`; c.width = x.w; c.height = x.h
    v.style.aspectRatio ||= `${x.shownW || x.w} / ${x.shownH || x.h}`
    const g = getComputedStyle(v)
    x.was = {}; for (const k of LOOK) c.style[k] = x.was[k] = g[k]
    if (g.position === 'static' && getComputedStyle(v.parentElement).position === 'static') v.parentElement.style.position = 'relative'
    c.style.position = 'absolute'; c.style.margin = '0'; c.style.boxSizing = g.boxSizing
    v.insertAdjacentElement('afterend', c); v.style.maskImage = 'linear-gradient(transparent, transparent)' // hidden, with its own look still readable
    x.cv = c; x.g = c.getContext('2d', { willReadFrequently: false }); x.n = -1; F.lay(x)
  }
  F.lay = (x) => { const v = x.el, c = x.cv; c.style.left = `${v.offsetLeft}px`; c.style.top = `${v.offsetTop}px`; c.style.width = `${v.offsetWidth}px`; c.style.height = `${v.offsetHeight}px` }
  /** sizes: { video id: { key, w, h } }, where the frames of each video wait. */
  F.feed = (sizes) => { for (const x of F.videos) { const q = sizes[x.id]; if (q) { Object.assign(x, q); if (!x.cv) place(x); x.n = -1 } } }
  /** an effect that is on right now may still show the last picture of a video that has ended */
  const needed = (x, t) => (window.__gfxData?.items || []).some((i) => t >= i.a - EPS && t < i.b - EPS && (i.el === x.id || Object.values(i.media || {}).includes(x.id)))
  async function pull(t, n) {
    await Promise.all(F.videos.map(async (x) => {
      if (!x.cv) return
      const on = t >= x.start - EPS && t < x.start + x.dur - EPS
      follow(x, on)
      if (!on && x.cv.width && !needed(x, t)) { x.cv.width = x.cv.height = 0; x.n = -1 } // a clip that is over gives its memory back: a long film has hundreds of them
      if (!on || x.n === n) return
      if (!x.cv.width) { x.cv.width = x.w; x.cv.height = x.h }
      const r = await fetch(`v/${x.key}/${n}`); if (!r.ok) throw new Error(`No frame ${n} of ${x.src}`)
      const b = await r.arrayBuffer()
      if (x.clear) x.g.putImageData(new ImageData(new Uint8ClampedArray(b), x.w, x.h), 0, 0)
      else { // the video's own numbers; the graphics card turns them into colors
        const f = new VideoFrame(b, { format: 'I420', codedWidth: x.w, codedHeight: x.h, timestamp: 0, colorSpace: { primaries: 'bt709', transfer: 'iec61966-2-1', matrix: 'bt709', fullRange: false } })
        x.g.drawImage(f, 0, 0); f.close()
      }
      x.n = n
    }))
  }

  /** everything the page needs before the first picture: fonts, pictures, 3D models */
  F.ready = async () => {
    const own = window.__gfxData || document.querySelector('.wr') ? [] : window.fulatoScene?.fonts?.('_fonts', await fetch('_fonts/mine.json').then((r) => r.json()).catch(() => [])) || [] // a film brings its fonts itself
    if (own.length && document.querySelector('[data-composition-src]')) await Promise.all([...document.fonts].filter((f) => f.unicodeRange.startsWith('U+0-FF') || f.unicodeRange.startsWith('U+0000-00FF')).map((f) => f.load().catch(() => 0))) // blocks measure their words
    await F.mount?.()
    takeVideos()
    for (const f of document.fonts) if (!own.includes(f.family.replace(/["']/g, ''))) f.load().catch(() => 0)
    const until = real.now() + 20000
    await Promise.race([document.fonts.ready, wait(8000)])
    await Promise.all([...document.images].map((i) => (i.complete ? Promise.race([i.decode().catch(() => 0), wait(15000)]) : new Promise((r) => { i.addEventListener('load', r); i.addEventListener('error', r); real.st(r, 15000) }))))
    const t0 = real.now()
    while (window.__fulatoWait && real.now() < until) { await wait(20); due(real.now() - t0); frame() } // a page can say that it still loads something: what it waits for goes on
    F.timed = [...document.querySelectorAll('[data-start]')].filter((e) => !e.hasAttribute('data-composition-id') || e.hasAttribute('data-composition-src') || e.parentElement?.closest('[data-composition-id]')).filter((e) => e.tagName !== 'AUDIO')
      .map((e) => ({ e, a: begin(e), b: begin(e) + num(e, 'data-duration', 1e9) }))
    armed = true; at = 0
    return { videos: F.videos.map(({ id, src, start, dur, from, rate, loop }) => ({ id, src, start, dur, from, rate, loop })), canvas: !!document.querySelector('canvas') }
  }
  function lines(t) {
    const all = window.__timelines || {}
    for (const k of Object.keys(all)) {
      const tl = all[k]; if (!tl) continue
      let u = t
      if (k !== 'main') { const host = document.querySelector(`[data-mount="${CSS.escape(k)}"]`) || document.querySelector(`[data-composition-id="${CSS.escape(k)}"]`), a = host && host.parentElement?.closest('[data-composition-id]') ? begin(host) : 0; u = t - a }
      const d = typeof tl.duration === 'function' ? tl.duration() : 1e9
      const v = Math.max(0, Math.min(u, d))
      if (typeof tl.totalTime === 'function') { tl.pause?.(); tl.totalTime(v, false) } else if (typeof tl.seek === 'function') tl.seek(v)
    }
    for (const a of document.getAnimations?.() || []) {
      if (a.__at === undefined) { const e = a.effect?.target; a.__at = e?.closest ? begin(e.closest('[data-start]') || document.documentElement) : 0; try { a.pause() } catch {} }
      try { a.currentTime = Math.max(0, (t - a.__at) * 1000) } catch {}
    }
  }
  function due(ms) {
    for (let i = 0; i < 1000; i++) { // timers in the order they are due
      let k, best = Infinity; for (const [n, x] of timers) if (x.t <= ms + EPS && x.t < best) { best = x.t; k = n }
      if (k === undefined) break
      const x = timers.get(k); timers.delete(k); try { x.f() } catch (e) { console.error(String(e?.stack || e)) }
    }
  }
  function frame() { const now = frames; frames = new Map(); for (const f of now.values()) try { f(at * 1000) } catch (e) { console.error(String(e?.stack || e)) } }
  const ticks = () => { due(at * 1000); frame() }
  /** A page that moves by its own clock is taken through the time before t as a browser would, 60 times a second: every part of an export then finds it in the same state. */
  let last = -1
  async function walk(t) {
    if (last < 0) for (const tl of Object.values(window.__timelines || {})) tl?.pause?.() // these are put in place by lines()
    for (let k = last < 0 ? 0 : Math.floor(last * 60 + 1e-3) + 1; k / 60 < t - 1e-4 && (frames.size || timers.size); k++) { at = k / 60; ticks(); await 0 }
    last = t
  }
  window.__fulatoSeek = async (t, n) => {
    await walk(t)
    at = t
    for (const x of F.timed) { const v = t >= x.a - EPS && t < x.b - EPS ? '' : 'hidden'; if (x.v !== v) { x.v = v; x.e.style.visibility = v || (x.e.classList.contains('clip') ? 'visible' : '') } }
    lines(t); ticks()
    if (F.videos.length) await pull(t, n)
    if (window.__fulatoFrame) await window.__fulatoFrame(t, n) // a page that draws by itself (three.js, canvas)
    if (window.__gfxDraw) await window.__gfxDraw()
    return true
  }
  /** the same text means the same picture, for pages whose look is all in their elements */
  F.state = () => { const h = (document.getElementById('root') || document.body).innerHTML; let a = 5381, b = 52711; for (let i = 0; i < h.length; i++) { const c = h.charCodeAt(i); a = Math.imul(a, 33) ^ c; b = Math.imul(b, 31) + c | 0 } return `${a}.${b}.${h.length}` }
  F.paint = () => new Promise((r) => real.raf(() => real.raf(r)))

  // ── films of the studio: only what lies over the clips ──
  F.onlyTop = () => { const s = document.createElement('style'); s.textContent = 'html,body,#root{background:transparent!important}.wr,.flash,[data-under]{display:none!important}'; document.head.append(s); F.videos = F.videos.filter((x) => !x.el.closest('.wr,[data-under]')) }
  /** What the look of clip i does to every color, as a table, or '' when it does more than change colors (blur, grain, light at the edges, masks, movement):
      the same colors are drawn in two orders and at five moments, and the answer must always be the same. */
  F.bake = async (i, N) => {
    const it = window.__gfxData?.items.find((x) => x.el === `v${i}`), out = it && document.getElementById(it.cv)
    if (!it || it.aud) return ''
    const same0 = JSON.stringify([it.look, it.steps.map((s) => [s.g, s.dur]), it.w, it.h, Object.keys(it.media).length && it.el]), had = (F.baked = F.baked || {})
    if (same0 in had) return had[same0]
    return (had[same0] = await F.bakeOne(it, out, i, N))
  }
  F.bakeOne = async (it, out, i, N) => {
    const k = Math.min(3, window.devicePixelRatio || 1), W = Math.round(it.w * k), H = Math.round(it.h * k), M = N * N * N, step = 255 / (N - 1)
    if (M > W * H || step % 1) return ''
    const old = document.getElementById(`__render_frame_v${i}__`); if (old) old.id = ''
    const c = document.createElement('canvas'); c.width = W; c.height = H; c.id = `__render_frame_v${i}__`; c.style.display = 'none'; document.body.append(c)
    const g = c.getContext('2d'), rd = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true }), keep = [it.fit, it.look]
    it.fit = 'stretch'
    let first = null, same = true
    try {
      for (let q = 0; q < 5 && same; q++) {
        const im = new ImageData(W, H), d = im.data, mul = q % 2 ? 7919 * 31 : 1 // the second order is mixed up, so that neighbors differ
        const at = (p) => (q % 2 ? (p * mul + 12345) % M : p % M)
        for (let p = 0; p < W * H; p++) { const v = at(p); d[p * 4] = (v % N) * step; d[p * 4 + 1] = (Math.floor(v / N) % N) * step; d[p * 4 + 2] = Math.floor(v / N / N) * step; d[p * 4 + 3] = 255 }
        g.putImageData(im, 0, 0)
        window.__timelines.main.totalTime(it.a + (it.b - it.a) * ((q * 0.618034 + 0.02) % 1), false)
        await window.__gfxDraw()
        rd.clearRect(0, 0, W, H); rd.drawImage(out, 0, 0); const r = rd.getImageData(0, 0, W, H).data
        const sum = new Uint8Array(M * 3), seen = new Uint8Array(M)
        for (let p = 0; p < W * H && same; p++) {
          const v = at(p), a = p * 4
          if (r[a + 3] !== 255) same = false
          else if (!seen[v]) { seen[v] = 1; sum[v * 3] = r[a]; sum[v * 3 + 1] = r[a + 1]; sum[v * 3 + 2] = r[a + 2] }
          else if (Math.abs(sum[v * 3] - r[a]) + Math.abs(sum[v * 3 + 1] - r[a + 1]) + Math.abs(sum[v * 3 + 2] - r[a + 2]) > 4) same = false
        }
        if (seen.some((x) => !x)) same = false
        if (!first) first = sum
        else for (let p = 0; p < M * 3 && same; p++) if (Math.abs(first[p] - sum[p]) > 2) same = false
      }
    } finally { it.fit = keep[0]; c.remove(); if (old) old.id = `__render_frame_v${i}__` }
    if (!same) return ''
    let s = ''; for (let p = 0; p < first.length; p += 8192) s += String.fromCharCode(...first.subarray(p, p + 8192)); return btoa(s)
  }
})()
