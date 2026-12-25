/** Makes the finished video on the phone itself. The preview's own picture (ExportStage in edit/stage.tsx) is laid out at the video's
 *  size and drawn onto a canvas frame by frame, so colours, effects, text and transitions match the editor. Videos are decoded
 *  and encoded by the phone's video chip (WebCodecs, through mediabunny); nothing is uploaded. */
import { specAt } from './gfx/spec'
import { Capacitor } from '@capacitor/core'
import { Saver, b64, holdSaver, saveBlob } from './saver'
import * as M from 'mediabunny'
import { flushSync } from 'react-dom'
import { createRoot, type Root } from 'react-dom/client'
import { ExportStage, forExport } from './Editor'
import { Grader, LUT_TABLES } from './grade'
import { alive as gfxAlive } from './gfx/graph'
import { lookStep, stepsAt, touched, usedMedia } from './gfx/steps'
import { Mixer, RATE } from './phoneAudio'
import { gif } from './phoneGif'
import { clipStarts, duration, getMedia, type PProject } from './phoneStudioApi'

type Ctx = CanvasRenderingContext2D
type Pic = { src: HTMLCanvasElement | ImageBitmap; w: number; h: number }
const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c }

/** Reads one video forward, frame by frame, for one clip. */
class Reel {
  private it: AsyncGenerator<M.VideoSample, void, unknown> | null = null
  private next: M.VideoSample | null = null
  private input: InstanceType<typeof M.Input>
  private cv: HTMLCanvasElement | null = null
  private last = -1
  constructor(blob: Blob, private side: number) { this.input = new M.Input({ source: new M.BlobSource(blob), formats: M.ALL_FORMATS }) }
  async at(t: number): Promise<Pic | null> {
    if (!this.it || t < this.last - 0.01) {
      await this.it?.return(); this.next?.close()
      const tr = await this.input.getPrimaryVideoTrack()
      if (!tr) return null
      this.it = new M.VideoSampleSink(tr).samples(Math.max(await tr.getFirstTimestamp(), t)); this.next = (await this.it.next()).value || null
    }
    this.last = t
    let cur: M.VideoSample | null = null
    while (this.next && (this.next.timestamp <= t + 0.001 || (!this.cv && !cur))) { cur?.close(); cur = this.next; this.next = (await this.it.next()).value || null }
    if (cur) {
      const w = cur.displayWidth, h = cur.displayHeight, k = Math.min(1, this.side / Math.max(w, h))
      this.cv ??= canvas(w * k, h * k)
      cur.draw(this.cv.getContext('2d')!, 0, 0, this.cv.width, this.cv.height); cur.close()
    }
    return this.cv && { src: this.cv, w: this.cv.width, h: this.cv.height }
  }
  close() { this.next?.close(); this.next = null; void this.it?.return(); this.input.dispose(); if (this.cv) this.cv.width = 0 }
}

/** Turns a flat picture in space (3D moves), with true perspective. */
class Warp {
  private gl: WebGLRenderingContext
  private at: WebGLUniformLocation
  private size: WebGLUniformLocation
  constructor(public cv: HTMLCanvasElement) {
    const gl = cv.getContext('webgl', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: true })
    if (!gl) throw new Error('This phone can\'t draw 3D effects.')
    this.gl = gl
    const p = gl.createProgram()!
    const sh = (t: number, s: string) => { const o = gl.createShader(t)!; gl.shaderSource(o, s); gl.compileShader(o); gl.attachShader(p, o) }
    sh(gl.VERTEX_SHADER, 'attribute vec2 a;uniform mat4 m;uniform vec2 s;varying vec2 v;void main(){v=a;vec4 q=m*vec4(a*s,0.,1.);gl_Position=vec4(q.x*2./s.x-q.w,q.w-q.y*2./s.y,0.,q.w);}')
    sh(gl.FRAGMENT_SHADER, 'precision mediump float;uniform sampler2D t;varying vec2 v;void main(){gl_FragColor=texture2D(t,v);}')
    gl.linkProgram(p); gl.useProgram(p)
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0); gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p); gl.useProgram(p); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    this.at = gl.getUniformLocation(p, 'm')!; this.size = gl.getUniformLocation(p, 's')!
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
  }
  draw(src: HTMLCanvasElement, m: DOMMatrix) {
    const { gl, cv } = this
    gl.viewport(0, 0, cv.width, cv.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src)
    gl.uniform2f(this.size, cv.width, cv.height); gl.uniformMatrix4fv(this.at, false, m.toFloat32Array()); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    return cv
  }
}

const px = (s: string) => parseFloat(s) || 0
const off = (v: string | undefined) => !v || v === 'none' || v === 'normal'
const maskOf = (s: CSSStyleDeclaration) => s.getPropertyValue('mask-image') || s.getPropertyValue('-webkit-mask-image')
/** A CSS clip-path as a canvas path, for a box of w x h. */
function clipPath(css: string, w: number, h: number): Path2D | null {
  const m = css.match(/^(\w+)\((.*)\)/s)
  if (!m) return null
  const p = new Path2D(), len = (s: string, of: number) => (s.trim().endsWith('%') ? (px(s) / 100) * of : px(s)), [body, at = '50% 50%'] = m[2].split(/\s+at\s+/)
  if (m[1] === 'inset') {
    const [box, round] = body.split(/\s+round\s+/), v = box.trim().split(/\s+/), t = v[0], r = v[1] ?? t, b = v[2] ?? t, l = v[3] ?? r
    const x = len(l, w), y = len(t, h), W = Math.max(0, w - x - len(r, w)), H = Math.max(0, h - y - len(b, h))
    p.roundRect(x, y, W, H, round ? Math.min(W / 2, H / 2, len(round.trim().split(/\s+/)[0], Math.min(w, h))) : 0)
  } else if (m[1] === 'polygon') {
    body.replace(/^(nonzero|evenodd),\s*/, '').split(',').forEach((q, i) => { const [x, y] = q.trim().split(/\s+/); if (i) p.lineTo(len(x, w), len(y, h)); else p.moveTo(len(x, w), len(y, h)) })
    p.closePath()
  } else if (m[1] === 'circle' || m[1] === 'ellipse') {
    const [cx, cy] = at.trim().split(/\s+/), X = len(cx, w), Y = len(cy ?? '50%', h), r = body.trim().split(/\s+/)
    const near = (s: string | undefined, a: number, b: number, of: number) => (!s || s === 'closest-side' ? Math.min(a, b) : s === 'farthest-side' ? Math.max(a, b) : len(s, of))
    const rx = near(r[0], X, w - X, m[1] === 'circle' ? Math.hypot(w, h) / Math.SQRT2 : w)
    p.ellipse(X, Y, Math.max(0, rx), Math.max(0, m[1] === 'circle' ? rx : near(r[1], Y, h - Y, h)), 0, 0, Math.PI * 2)
  } else if (m[1] === 'path') return new Path2D(m[2].replace(/^[^"']*["']|["']$/g, ''))
  else return null
  return p
}
type Style = { m: DOMMatrix; op: number; filter: string; clip: string; blend: string; mask: string }

/** Draws the project at any moment onto `cv`. */
export class Painter {
  readonly cv: HTMLCanvasElement
  private x: Ctx
  private host = document.createElement('div')
  private root: Root
  private pool: HTMLCanvasElement[] = []
  private reels = new Map<string, Reel>()
  private stills = new Map<string, Promise<ImageBitmap>>()
  private pics = new Map<string, HTMLImageElement>()
  private grader: Grader | null = null
  private warp: Warp | null = null
  private items = new Map<string, any>()
  private at = new Map<string, number>()
  private media: Record<string, any>
  private t = 0
  private gfxCv: HTMLCanvasElement | null = null
  private scene: any
  private keep = new Set<string>()
  constructor(private p: PProject, private W: number, private H: number) {
    this.cv = canvas(W, H); this.x = this.cv.getContext('2d', { alpha: false }) as Ctx
    this.host.setAttribute('aria-hidden', 'true'); this.host.style.cssText = `position:fixed;left:-30000px;top:0;width:${W + 100}px;height:${H + 100}px;contain:strict;pointer-events:none`
    document.body.appendChild(this.host); this.root = createRoot(this.host)
    const st = clipStarts(p.clips)
    p.clips.forEach((c, i) => { this.items.set('clip:' + c.id, c); this.at.set('clip:' + c.id, st[i]) })
    for (const o of p.overlays || []) { this.items.set('ovl:' + o.id, o); this.at.set('ovl:' + o.id, o.start) }
    this.media = new Proxy({}, { get: (_, id) => { const m = getMedia(String(id)); return m && { name: m.name, kind: m.kind, duration: m.dur, w: m.w, h: m.h, has_audio: m.sound } } })
  }
  async frame(t: number) {
    this.t = t
    flushSync(() => this.root.render(<ExportStage p={this.p} media={this.media} t={t} w={this.W} h={this.H} />))
    const stage = this.host.querySelector<HTMLElement>('[data-stage]')!, used = new Set([...stage.querySelectorAll<HTMLElement>('[data-x]')].map((e) => e.dataset.x!))
    for (const [k, r] of this.reels) if (!used.has(k) && !this.keep.has(k)) { r.close(); this.reels.delete(k) }
    const x = this.x
    x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.filter = 'none'; x.globalCompositeOperation = 'source-over'; x.fillStyle = this.p.bg || '#000'; x.fillRect(0, 0, this.W, this.H)
    this.keep.clear(); await this.kids(stage, x)
    return this.cv
  }
  close() {
    this.reels.forEach((r) => r.close()); this.reels.clear(); this.stills.forEach((s) => s.then((b) => b.close(), () => {})); this.stills.clear(); this.pics.clear()
    this.root.unmount(); this.host.remove(); this.pool.forEach((c) => { c.width = 0 })
    this.grader?.gl.getExtension('WEBGL_lose_context')?.loseContext()
    this.warp?.cv.getContext('webgl')?.getExtension('WEBGL_lose_context')?.loseContext()
  }
  private take() { const c = this.pool.pop() || canvas(this.W, this.H), g = c.getContext('2d')!; g.reset(); return [c, g] as const }
  private give(c: HTMLCanvasElement) { this.pool.push(c) }

  private async kids(el: HTMLElement, x: Ctx) {
    const list = [...el.children].filter((e): e is HTMLElement => e instanceof HTMLElement).map((e) => ({ e, s: getComputedStyle(e) }))
    list.sort((a, b) => px(a.s.zIndex) - px(b.s.zIndex))
    for (const { e, s } of list) if (s.visibility !== 'hidden' && s.display !== 'none') await this.paint(e, s, x)
  }
  private style(s: CSSStyleDeclaration): Style {
    const [ox, oy] = s.transformOrigin.split(' ').map(px), t = off(s.transform) ? new DOMMatrix() : new DOMMatrix(s.transform)
    return { m: new DOMMatrix().translate(ox, oy).multiply(t).translate(-ox, -oy), op: +s.opacity, filter: off(s.filter) ? '' : s.filter, clip: off(s.clipPath) ? '' : s.clipPath, blend: off(s.mixBlendMode) ? '' : s.mixBlendMode, mask: off(maskOf(s)) ? '' : maskOf(s) }
  }
  private async paint(el: HTMLElement, s: CSSStyleDeclaration, x: Ctx) {
    if (+s.opacity < 0.002) return
    const w = px(s.width), h = px(s.height), st = this.style(s), abs = s.position === 'absolute'
    x.save(); if (abs) x.translate(px(s.left), px(s.top))
    const back = s.getPropertyValue('backdrop-filter') || s.getPropertyValue('-webkit-backdrop-filter')
    if (!off(back)) await this.behind(x, w, h, back, st)
    if ('txt' in el.dataset) await this.text(el, x, st, w, h)
    else {
      const leaf = !!el.dataset.x || !el.childElementCount
      await this.put(x, w, h, st, leaf, async (g) => {
        if (el.dataset.x) return this.hole(el, s, g, w, h)
        if (s.backgroundImage !== 'none') {
          const c = document.createElement('div')
          for (const k of ['backgroundImage', 'backgroundSize', 'backgroundPosition', 'backgroundRepeat', 'backgroundColor'] as const) c.style[k] = s[k]
          g.drawImage(await this.raster(c, w, h, 0), 0, 0)
        }
        else if (!/^(transparent|rgba\(.*, 0\))$/.test(s.backgroundColor)) { g.fillStyle = s.backgroundColor; g.fillRect(0, 0, w, h) }
        await this.kids(el, g)
      })
    }
    x.restore()
  }
  /** Draws something with its move, opacity, filter, cut-out, mask and blend mode. `leaf`: it is one single drawing. */
  private async put(x: Ctx, w: number, h: number, s: Style, leaf: boolean, draw: (g: Ctx) => Promise<void> | void) {
    const flat = s.m.is2D
    if (flat && !s.clip && !s.blend && !s.mask && (leaf || (!s.filter && s.op === 1))) {
      x.save(); x.transform(s.m.a, s.m.b, s.m.c, s.m.d, s.m.e, s.m.f); x.globalAlpha *= s.op
      if (s.filter) x.filter = this.scaled(s.filter, x) + (x.filter && x.filter !== 'none' ? ' ' + x.filter : '')
      await draw(x); x.restore(); return
    }
    const base = x.getTransform()
    let [c, g] = this.take()
    g.setTransform(base); if (flat) g.transform(s.m.a, s.m.b, s.m.c, s.m.d, s.m.e, s.m.f)
    const box = g.getTransform()
    await draw(g)
    if (s.filter) { const [c2, g2] = this.take(); g2.filter = this.scaled(s.filter, g); g2.drawImage(c, 0, 0); this.give(c); c = c2; g = g2 }
    const path = s.clip && clipPath(s.clip, w, h)
    g.filter = 'none'; g.globalAlpha = 1; g.globalCompositeOperation = 'destination-in'; g.setTransform(box)
    if (path) g.fill(path)
    if (s.mask) await this.mask(g, s.mask, w, h)
    let src = c
    if (!flat) { this.warp ??= new Warp(canvas(this.W, this.H)); src = this.warp.draw(c, base.multiply(s.m).multiply(base.inverse())) }
    x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha *= s.op
    if (s.blend) x.globalCompositeOperation = (s.blend === 'plus-lighter' ? 'lighter' : s.blend) as GlobalCompositeOperation
    x.drawImage(src, 0, 0); x.restore(); this.give(c)
  }
  /** Keeps what the mask shows. `g` is set to destination-in and to the box of the element. */
  private async mask(g: Ctx, css: string, w: number, h: number) {
    const d = document.createElement('div'); d.style.cssText = 'background-size:100% 100%;background-repeat:no-repeat'; d.style.backgroundImage = css
    g.drawImage(await this.raster(d, w, h, 0), 0, 0)
  }
  private scaled(f: string, x: Ctx) {
    const m = x.getTransform(), k = Math.sqrt(Math.abs(m.a * m.d - m.b * m.c)) || 1
    return Math.abs(k - 1) < 0.02 ? f : f.replace(/([\d.]+)px/g, (_, n) => `${(+n * k).toFixed(2)}px`)
  }
  /** An adjustment layer: what is already drawn, seen through a filter. */
  private async behind(x: Ctx, w: number, h: number, filter: string, s: Style) {
    const [c, g] = this.take()
    g.filter = filter
    if (filter.includes('blur')) { const m = 24; g.drawImage(x.canvas, -m, -m, this.W + 2 * m, this.H + 2 * m) }  // keeps the edges from going see-through
    g.drawImage(x.canvas, 0, 0); g.filter = 'none'; g.globalCompositeOperation = 'destination-in'; g.setTransform(x.getTransform())
    if (s.mask) await this.mask(g, s.mask, w, h)
    x.save(); x.beginPath(); x.rect(0, 0, w, h); x.clip(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha *= s.op; x.drawImage(c, 0, 0); x.restore(); this.give(c)
  }

  private plain(e: HTMLElement) { for (const k of ['transform', 'opacity', 'filter', 'clipPath', 'mixBlendMode', 'backdropFilter', 'webkitBackdropFilter'] as const) (e.style as any)[k] = '' }
  /** A text: its letters are drawn once by the browser itself and kept, and only the picture moves. */
  private async text(el: HTMLElement, x: Ctx, s: Style, w: number, h: number) {
    const outer = el.firstElementChild as HTMLElement | null, inner = outer?.firstElementChild as HTMLElement | null
    if (!outer || !inner) return
    const W = outer.offsetWidth, H = outer.offsetHeight, one = !outer.style.background, copy = outer.cloneNode(true) as HTMLElement
    const so = this.style(getComputedStyle(outer)), si = this.style(getComputedStyle(inner))
    this.plain(copy); if (one) this.plain(copy.firstElementChild as HTMLElement)
    copy.style.textAlign = getComputedStyle(el).textAlign; copy.style.width = `${W + 1}px`
    const pad = Math.ceil(px(outer.style.fontSize) * 1.2 + 24), pic = await this.raster(copy, W + 1, H, pad)
    const draw = (g: Ctx) => { g.drawImage(pic, -pad, -pad) }
    await this.put(x, w, h, s, true, (a) => {
      a.translate(outer.offsetLeft, outer.offsetTop)
      return this.put(a, W, H, so, true, (b) => (one ? this.put(b, W, H, si, true, draw) : draw(b)))
    })
  }
  /** One element drawn by the browser into a picture (kept, because most look the same on the next frame). */
  private async raster(el: HTMLElement, w: number, h: number, pad: number): Promise<HTMLImageElement> {
    if (!el.style.width) { el.style.width = `${w}px`; el.style.height = `${h}px` }
    const key = `${w}|${h}|${pad}|${el.outerHTML}`, had = this.pics.get(key)
    if (had) { this.pics.delete(key); this.pics.set(key, had); return had }
    const W = Math.ceil(w + pad * 2), H = Math.ceil(h + pad * 2), xml = new XMLSerializer().serializeToString(el)
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><foreignObject x="0" y="0" width="${W}" height="${H}"><div xmlns="http://www.w3.org/1999/xhtml" style="font-family:${getComputedStyle(document.body).fontFamily.replace(/"/g, "'")};line-height:${getComputedStyle(document.body).lineHeight};padding:${pad}px;box-sizing:border-box;width:${W}px;height:${H}px"><style>*{box-sizing:border-box}</style>${xml}</div></foreignObject></svg>`
    const im = new Image(); im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
    await im.decode()
    this.pics.set(key, im)
    if (this.pics.size > 24) this.pics.delete(this.pics.keys().next().value!)
    return im
  }

  /** A picture that has a node graph: the same engine as the preview, at the video's own size. */
  private async nodes(key: string, c: any, p: Pic, w: number, h: number, fit0: 'cover' | 'contain' | 'stretch', fx: number, fy: number): Promise<HTMLCanvasElement | null> {
    const pr = this.p as any, clip = key.startsWith('clip:'), a = this.at.get(key)!, len = clip ? (c.out - c.in) / c.speed : c.dur, total = duration(this.p)
    if (clip ? !touched(pr, c, a, len) : !forExport.ovlDrawn(c)) return null
    const { engine } = await import('./gfx/engine'), e = engine(); if (!e) return null
    const steps = [...lookStep(c.look, this.t, len), ...(clip ? stepsAt(pr, c, a, len, this.t, total) : gfxAlive(c.gfx) ? [{ g: c.gfx, t: this.t - a, dur: len }] : [])]
    const got = new Map<string, any>(), W = Math.max(2, Math.round(w)), H = Math.max(2, Math.round(h))
    for (const u of usedMedia(steps, pr.gshare)) {
      const m = getMedia(u.m), k = `gm:${key}:${u.id}`; if (!m) continue
      if (m.kind === 'image') { if (!this.stills.has(m.id)) this.stills.set(m.id, createImageBitmap(m.blob)); got.set(u.id, await this.stills.get(m.id)) }
      else { if (!this.reels.has(k)) this.reels.set(k, new Reel(m.blob, Math.max(this.W, this.H))); got.set(u.id, (await this.reels.get(k)!.at(Math.min(m.dur - 0.001, u.at)))?.src) }
      this.keep.add(k)
    }
    if (steps.some((s) => JSON.stringify(s.g).includes('"scene"')) && !this.scene) this.scene = (await import('./gfx/scene3d')).drawScene
    let src: any = p.src, fit: 'cover' | 'contain' | 'stretch' = clip ? fit0 : 'stretch'
    const look = forExport.gradeOf(c.look), kc: string = clip ? c.tf?.key || '' : c.key || ''
    if (look || kc || (clip && c.lut?.id)) {
      this.grader ??= new Grader(canvas(2, 2)); const g = this.grader.canvas; if (g.width !== W || g.height !== H) { g.width = W; g.height = H }
      this.grader.draw(src, look || {}, { fit: fit0, fx, fy, seed: Math.floor(this.t * 24) % 997, key: kc, keyStrength: (clip ? c.tf?.keyStrength : c.keyStrength) ?? 0.15, lut: clip && c.lut?.id ? c.lut : undefined }); src = g; fit = 'stretch'
    }
    this.gfxCv ??= canvas(W, H); const cv = this.gfxCv; if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H }
    const ok = e.draw(cv, src, steps, { t: this.t, dur: len, fps: 30, share: pr.gshare, scene: this.scene, lut: (id) => LUT_TABLES.get(id), media: (_, n) => got.get(n.id) || null, audio: (x) => this.loud(x), spec: specAt }, { fit, fx, fy })
    return ok ? cv : null
  }
  private loud(x: number) { return forExport.loudAt(this.p as any, this.media, x) }

  /** The picture of a clip or an overlay at this moment. */
  private async pic(key: string): Promise<Pic | null> {
    const c = this.items.get(key), m = c && getMedia(c.media)
    if (!m) return null
    if (m.kind === 'image') {
      if (!this.stills.has(m.id)) this.stills.set(m.id, createImageBitmap(m.blob))
      const b = await this.stills.get(m.id)!
      return { src: b, w: b.width, h: b.height }
    }
    if (!this.reels.has(key)) this.reels.set(key, new Reel(m.blob, Math.max(this.W, this.H) * 1.5))
    const from = c.in || 0, end = Math.min(m.dur, c.out ?? m.dur) - 0.001
    return this.reels.get(key)!.at(Math.max(0, Math.min(end, from + (this.t - this.at.get(key)!) * (c.speed || 1))))
  }
  private async hole(el: HTMLElement, s: CSSStyleDeclaration, g: Ctx, w: number, h: number) {
    const key = el.dataset.x!, c = this.items.get(key), p = await this.pic(key)
    if (!p || w < 1 || h < 1) return
    if (el.dataset.blur) {  // the soft copy behind a picture that does not fill the frame
      const k = 1 / 12, a = canvas(w * k, h * k), b = canvas(w * k, h * k), y = b.getContext('2d')!
      this.fit(a.getContext('2d')!, p, a.width, a.height, 'cover', 0.5, 0.5)
      y.filter = `blur(${+el.dataset.blur * k}px) brightness(.8)`; y.drawImage(a, 0, 0); g.imageSmoothingQuality = 'high'; g.drawImage(b, 0, 0, w, h); return
    }
    const clip = key.startsWith('clip:'), look = clip ? forExport.gradeOf(c.look) : null, kc: string = clip ? c.tf?.key || '' : c.key || '', [fx, fy] = s.objectPosition.split(' ').map((v) => px(v) / 100)
    const r = px(s.borderTopLeftRadius), fit0 = s.objectFit === 'contain' ? 'contain' as const : s.objectFit === 'fill' && c.fit === 'fill' ? 'stretch' as const : 'cover' as const
    if (r) { g.save(); g.beginPath(); g.roundRect(0, 0, w, h, r); g.clip() }
    const nd = await this.nodes(key, c, p, w, h, fit0, fx, fy)
    if (nd) g.drawImage(nd, 0, 0, w, h)
    else if (look || kc || (clip && c.lut?.id)) {
      this.grader ??= new Grader(canvas(2, 2))
      const cv = this.grader.canvas, W = Math.round(w), H = Math.round(h)
      if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H }
      this.grader.draw(p.src as HTMLCanvasElement, look || {}, { fit: fit0, fx, fy, seed: Math.floor(this.t * 24) % 997, key: kc, keyStrength: (clip ? c.tf?.keyStrength : c.keyStrength) ?? 0.15, lut: clip && c.lut?.id ? c.lut : undefined })
      g.drawImage(cv, 0, 0, w, h)
    } else this.fit(g, p, w, h, fit0, fx, fy)
    if (r) g.restore()
  }
  private fit(g: Ctx, p: Pic, w: number, h: number, fit0: 'cover' | 'contain' | 'stretch', fx: number, fy: number) {
    if (fit0 === 'stretch') { g.drawImage(p.src, 0, 0, w, h); return }
    const cover = fit0 === 'cover', k = (cover ? Math.max : Math.min)(w / p.w, h / p.h)
    if (cover) { const sw = Math.min(p.w, w / k), sh = Math.min(p.h, h / k); g.drawImage(p.src, (p.w - sw) * fx, (p.h - sh) * fy, sw, sh, 0, 0, w, h) }
    else g.drawImage(p.src, (w - p.w * k) * fx, (h - p.h * k) * fy, p.w * k, p.h * k)
  }
}

// ------------------------------------------------------------------ saving
let lastFile: { name: string; url: string }[] = []
/** Share the last export (in the app), or download it (in a browser). */
export async function shareLast() {
  if (Capacitor.isNativePlatform()) return Saver.share()
  if (!lastFile.length) throw new Error('Export the video again to save it.')
  for (const f of lastFile) { const a = document.createElement('a'); a.href = f.url; a.download = f.name; document.body.appendChild(a); a.click(); a.remove() }
}
/** Why this phone can't export, or '' when it can. */
export function cantExport(fmt: string): string {
  if (fmt !== 'gif' && !('VideoEncoder' in window)) return 'This phone\'s "Android System WebView" is too old to make videos. Update it in the Play Store, then open Fulato Studio again.'
  if (Capacitor.isNativePlatform() && !Capacitor.isPluginAvailable('VideoSaver')) return 'Saving videos needs the Fulato Studio app 1.4.0 or newer. Install the newest Fulato Studio.apk before you start: Android may ask you to remove the old app first, and that clears its chats, keys and projects on this phone.'
  return ''
}

// ------------------------------------------------------------------ export
type Opts = { fmt?: 'mp4' | 'hevc' | 'webm' | 'gif' | 'audio'; res?: string; fps?: number; rate?: string }
export type Done = { name: string; native: boolean; gallery: boolean; cover?: string }
const stopper = (signal?: AbortSignal) => () => { if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError') }

/** Makes the video (or sound) of [a, b) into `target`. */
async function encode(p: PProject, o: Required<Pick<Opts, 'fmt' | 'fps'>> & { W: number; H: number; bitrate: number; a: number; b: number }, target: M.Target, stream: boolean, onPct: (n: number) => void, stop: () => void) {
  const { W, H, fps, bitrate, a, b, fmt } = o, web = fmt === 'webm', sound = fmt === 'audio'
  const mix = new Mixer(p), video = !sound
  if (sound && !mix.heard) { mix.close(); throw new Error('This video has no sound to export.') }
  const codec = video ? await M.getFirstEncodableVideoCodec(fmt === 'hevc' ? ['hevc'] : web ? ['vp9', 'vp8', 'av1'] : ['avc', 'vp9', 'av1'], { width: W, height: H, bitrate }) : null
  if (video && !codec) throw new Error(fmt === 'hevc' ? "This phone can't make HEVC videos of this size. Pick MP4." : `This phone can't make a ${Math.min(W, H)}p video. Pick a smaller size.`)
  const acodec = mix.heard ? await M.getFirstEncodableAudioCodec(web ? ['opus'] : ['aac', 'opus'], { numberOfChannels: 2, sampleRate: RATE, bitrate: 192_000 }) : null
  if (mix.heard && !acodec) throw new Error("This phone can't save sound in a video.")
  const out = new M.Output({ format: web ? new M.WebMOutputFormat() : new M.Mp4OutputFormat({ fastStart: stream ? false : 'in-memory' }), target })
  const paint = video ? new Painter(p, W, H) : null
  try {
    const vs = paint && new M.CanvasSource(paint.cv, { codec: codec!, bitrate, keyFrameInterval: 2 }), as = acodec && new M.AudioBufferSource({ codec: acodec, bitrate: 192_000 })
    if (vs) out.addVideoTrack(vs, { frameRate: fps })
    if (as) out.addAudioTrack(as)
    await mix.prepare(a, b, stop); await out.start()
    const n = Math.max(1, Math.round((b - a) * fps)), len = video ? n / fps : b - a
    let heard = 0
    const hear = async (to: number) => { while (as && heard < len && heard <= to) { stop(); await as.add(await mix.mix(a + heard, Math.min(5, len - heard))); heard += 5; if (sound) onPct((heard / len) * 100) } }
    for (let f = 0; paint && vs && f < n; f++) {
      stop(); await hear(f / fps)  // sound goes in just ahead of the pictures
      await paint.frame(a + f / fps); await vs.add(f / fps, 1 / fps); onPct(((f + 1) / n) * 100)
    }
    await hear(len); stop(); await out.finalize()
  } catch (e) { await out.cancel().catch(() => {}); throw e } finally { paint?.close(); mix.close() }
}
const even = (n: number) => Math.round(n / 2) * 2
/** A whole project made into one MP4 kept in memory: for compound clips and projects used as clips. */
export async function renderBlob(p: PProject): Promise<Blob> {
  const t = new M.BufferTarget(), W = even(p.w), H = even(p.h)
  await encode(p, { fmt: 'mp4', fps: 30, W, H, bitrate: W * H * 30 * 0.18, a: 0, b: duration(p) }, t, false, () => {}, () => {})
  return new Blob([t.buffer!], { type: 'video/mp4' })
}
export async function exportProject(p: PProject, b: { quality?: string; opts?: Opts; range?: [number, number]; tag?: string }, onPct: (n: number, step: string) => void, signal: AbortSignal): Promise<Done> {
  const o = b.opts || {}, fmt = o.fmt || 'mp4', fps = Math.max(10, Math.min(60, o.fps || 30)), native = Capacitor.isNativePlatform(), stop = stopper(signal), end = duration(p)
  const [a, z] = b.range ? [Math.max(0, b.range[0]), Math.min(end, b.range[1])] : [0, end]
  if (z - a < 0.05) throw new Error('The part to export is too short.')
  const more = !native || await Saver.types().then(() => true, () => false)
  if (!more && !['mp4', 'hevc'].includes(fmt)) throw new Error('Saving this format needs the newest Fulato Studio app. Pick MP4, or install the newest Fulato Studio.apk.')
  const short = Math.min(p.w, p.h), k = (fmt === 'gif' ? Math.min(1, 640 / Math.max(p.w, p.h)) * short : +(o.res || 0) || short) / short, W = even(p.w * k), H = even(p.h * k)
  const base = `${p.name.replace(/[^\p{L}\p{M}\p{N} _-]/gu, '').trim().slice(0, 60) || 'Fulato Studio video'}${b.tag ? ' ' + b.tag : ''}`
  const [ext, mime] = { mp4: ['mp4', 'video/mp4'], hevc: ['mp4', 'video/mp4'], webm: ['webm', 'video/webm'], gif: ['gif', 'image/gif'], audio: ['m4a', 'audio/mp4'] }[fmt], name = `${base}.${ext}`
  const step = (n: number) => onPct(Math.min(99, n), n < 99 ? 'Making the frames' : 'Saving')
  let lock: any = null
  const free = native ? holdSaver() : () => {}
  try { lock = await (navigator as any).wakeLock?.request('screen') } catch { /* the native saver keeps the screen on */ }
  await document.fonts.ready
  let gallery = false, blob: Blob | null = null
  try {
    if (fmt === 'gif') {
      const paint = new Painter(p, W, H), f = Math.min(15, fps), n = Math.max(1, Math.round((z - a) * f))
      if (native) await Saver.open()
      try { blob = await gif(W, H, f, n, async (i) => { stop(); const c = await paint.frame(a + i / f); step(((i + 1) / n) * 100); return c }) } finally { paint.close() }
    } else {
      const rate = o.rate ? parseFloat(o.rate) * 1e6 : W * H * fps * (b.quality === 'draft' ? 0.05 : b.quality === 'delivery' ? 0.22 : 0.12) * (fmt === 'hevc' ? 0.6 : 1), mem = new M.BufferTarget()
      if (native) await Saver.open()
      const target = native ? new M.StreamTarget(new WritableStream({  // straight to a file: a long video would not fit in memory
        write: async (c: { data: Uint8Array<ArrayBuffer>; position: number }) => { await Saver.write({ position: c.position, data: await b64(c.data) }) },
      }), { chunked: true, chunkSize: 2 ** 20 }) : mem
      await encode(p, { fmt, fps, W, H, bitrate: Math.round(rate), a, b: z }, target, native, step, stop)
      if (!native) blob = new Blob([mem.buffer!], { type: mime })
    }
    onPct(99, 'Saving')
    let cover: Blob | null = null
    if (p.cover != null && fmt !== 'audio' && more) {
      const paint = new Painter(p, W, H)
      try { const c = await paint.frame(Math.min(p.cover, end - 0.01)); cover = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92)) } finally { paint.close() }
    }
    const cname = cover ? `${base} cover.jpg` : undefined
    if (native) {
      gallery = fmt === 'gif' ? await saveBlob(blob!, name) : (await Saver.finish({ name, mime })).inGallery
      if (cover) await saveBlob(cover, cname!, true)
    } else {
      if (!b.tag) lastFile = []
      lastFile = lastFile.filter((f) => { const same = f.name === name || f.name === cname; if (same) URL.revokeObjectURL(f.url); return !same })
      lastFile.push({ name, url: URL.createObjectURL(blob!) }); if (cover) lastFile.push({ name: cname!, url: URL.createObjectURL(cover) })
    }
    return { name, native, gallery, cover: cname }
  } catch (e) { if (native) await Saver.cancel().catch(() => {}); throw e } finally { free(); lock?.release?.().catch?.(() => {}) }
}
