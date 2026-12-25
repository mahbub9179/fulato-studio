/** Single pictures for the pages: node thumbnails, the color picker, stills and scopes. They come from the same engine as the preview. */
import type { Clip, Media, Project } from '../Editor'
import type { LiveOpts } from '../gfx/live'

type El = HTMLVideoElement | HTMLImageElement
const layers = new Map<string, () => El | null>()
/** Each clip or overlay on the viewer says where its untouched picture is. */
export function regPic(id: string, f: () => El | null) { layers.set(id, f); return () => { if (layers.get(id) === f) layers.delete(id) } }
export const picEl = (id: string) => layers.get(id)?.() || null
let live: typeof import('../gfx/live') | null = null
export const loadLive = async () => (live ||= await import('../gfx/live'))

/** Draws what is on the viewer now into a new canvas, `w` wide. `raw` leaves out look and nodes; `view` stops at one node. */
export async function shoot(id: string, o: LiveOpts, w: number, aspect: number, more: { raw?: boolean; view?: LiveOpts['view'] } = {}): Promise<HTMLCanvasElement | null> {
  const el = picEl(id), L = await loadLive()
  if (!el || (el instanceof HTMLVideoElement ? el.readyState < 2 : !el.naturalWidth)) return null
  const c = document.createElement('canvas'); c.width = Math.max(2, Math.round(w)); c.height = Math.max(2, Math.round(w / aspect))
  const q = { ...o, playing: false, split: 0, view: more.view, ...(more.raw ? { look: undefined, steps: [], lut: undefined, key: '' } : {}) }; let ok = L.drawLive(c, el, q)
  if (await L.cubesHere()) ok = L.drawLive(c, el, q)
  return ok ? c : null
}
/** The color (0..1) around a point of a canvas, averaged over a few pixels. */
export function colorAt(c: HTMLCanvasElement, x: number, y: number, r = 2): [number, number, number] {
  const g = c.getContext('2d', { willReadFrequently: true })!, X = Math.round(x * c.width), Y = Math.round(y * c.height)
  const d = g.getImageData(Math.max(0, Math.min(c.width - 1, X - r)), Math.max(0, Math.min(c.height - 1, Y - r)), 2 * r + 1, 2 * r + 1).data
  const s = [0, 0, 0]; let n = 0
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 8) { s[0] += d[i]; s[1] += d[i + 1]; s[2] += d[i + 2]; n++ }
  return s.map((v) => v / Math.max(1, n) / 255) as [number, number, number]
}
export const hexOf = (c: number[]) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('')
export function hsvOf([r, g, b]: number[]): [number, number, number] {
  const x = Math.max(r, g, b), n = Math.min(r, g, b), d = x - n
  const h = d ? (x === r ? ((g - b) / d + 6) % 6 : x === g ? (b - r) / d + 2 : (r - g) / d + 4) / 6 : 0
  return [h, x ? d / x : 0, x]
}
export type { Clip, Media, Project }

// ── pictures of clips that are not on the viewer: the clip strip, LightBox and shot matching ──
const spare = new Map<string, HTMLVideoElement | HTMLImageElement>()
let line: Promise<unknown> = Promise.resolve()
const until = (el: HTMLElement, ev: string, ms = 6000) => new Promise<void>((ok, no) => { const h = setTimeout(() => no(new Error('slow')), ms); el.addEventListener(ev, () => { clearTimeout(h); ok() }, { once: true }); el.addEventListener('error', () => { clearTimeout(h); no(new Error('not readable')) }, { once: true }) })
/** A picture through a LUT, mixed between its eight nearest colors. */
async function under(el: El, l: { id: string; amt: number }, w: number): Promise<El | HTMLCanvasElement> {
  const L = await loadLive(); if (!L.cubeOf(l.id)) await L.cubesHere()
  const t = L.cubeOf(l.id) as { n: number; px: Uint8Array } | undefined, W = el instanceof HTMLVideoElement ? el.videoWidth : el.naturalWidth, H = el instanceof HTMLVideoElement ? el.videoHeight : el.naturalHeight; if (!t || !W || !H) return el
  const z = Math.min(1, (w * 1.5) / Math.min(W, H)), c = document.createElement('canvas'); c.width = Math.max(2, Math.round(W * z)); c.height = Math.max(2, Math.round(H * z))
  const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(el, 0, 0, c.width, c.height); const im = g.getImageData(0, 0, c.width, c.height), d = im.data, { n, px } = t, k = (n - 1) / 255
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i] * k, y = d[i + 1] * k, b = d[i + 2] * k, r0 = Math.min(n - 2, r | 0), y0 = Math.min(n - 2, y | 0), b0 = Math.min(n - 2, b | 0), fr = r - r0, fy = y - y0, fb = b - b0; let R = 0, G = 0, B = 0
    for (let q = 0; q < 8; q++) { const a = q & 1, e = (q >> 1) & 1, f = q >> 2, m = (a ? fr : 1 - fr) * (e ? fy : 1 - fy) * (f ? fb : 1 - fb), o = ((y0 + e) * n * n + (b0 + f) * n + r0 + a) * 4; R += px[o] * m; G += px[o + 1] * m; B += px[o + 2] * m }
    d[i] += (R - d[i]) * l.amt; d[i + 1] += (G - d[i + 1]) * l.amt; d[i + 2] += (B - d[i + 2]) * l.amt
  }
  g.putImageData(im, 0, 0); return c
}
/** One frame of a file, `at` seconds in, drawn with a clip's grade. One at a time, so the editor stays quick. */
export function still(mid: string, kind: string, at: number, o: LiveOpts, w: number, aspect: number, raw = false): Promise<HTMLCanvasElement | null> {
  const go = async () => {
    let el = spare.get(mid)
    if (!el) {
      if (kind === 'image') { el = new Image(); el.crossOrigin = 'anonymous' } else { el = document.createElement('video'); el.muted = true; el.preload = 'auto'; el.playsInline = true }
      const p = until(el, kind === 'image' ? 'load' : 'loadeddata'); el.src = o.url(mid); await p
      spare.set(mid, el); if (spare.size > 6) { const [k, x] = spare.entries().next().value!; if (x instanceof HTMLVideoElement) { x.removeAttribute('src'); x.load() } spare.delete(k) }
    }
    if (el instanceof HTMLVideoElement && Math.abs(el.currentTime - at) > 0.02) { const p = until(el, 'seeked'); el.currentTime = Math.min(at, Math.max(0, el.duration - 0.05)); await p }
    // a video that was just moved can hand out an empty picture for a moment
    if (el instanceof HTMLVideoElement) for (let i = 0; i < 8; i++) { const q = document.createElement('canvas'); q.width = q.height = 8; const g = q.getContext('2d')!; g.drawImage(el, 0, 0, 8, 8); if (g.getImageData(0, 0, 8, 8).data.some((x, j) => j % 4 < 3 && x > 4)) break; await new Promise((ok) => setTimeout(ok, 60)) }
    const L = await loadLive(), c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.max(2, Math.round(w / aspect))
    const q = { ...o, playing: false, ...(raw ? { look: undefined, steps: [], lut: undefined, key: '' } : {}) }; const src = o.under ? await under(el, o.under, w) : el; let ok = L.drawLive(c, src, q)
    if (!raw && await L.settled(q)) { ok = L.drawLive(c, src, q); L.redraw() }
    return ok ? c : null
  }
  const r = line.then(go, go).catch(() => null); line = r; return r as Promise<HTMLCanvasElement | null>
}
/** Levels (0..1) of red, green and blue below which the given shares of the pixels lie. */
export function levels(c: HTMLCanvasElement, at: number[]): number[][] {
  const k = Math.min(1, 200 / c.width), q = document.createElement('canvas'); q.width = Math.max(1, Math.round(c.width * k)); q.height = Math.max(1, Math.round(c.height * k))
  const g = q.getContext('2d', { willReadFrequently: true })!; g.drawImage(c, 0, 0, q.width, q.height); const d = g.getImageData(0, 0, q.width, q.height).data, h = [0, 1, 2].map(() => new Float64Array(256)); let n = 0
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 40) { n++; h[0][d[i]]++; h[1][d[i + 1]]++; h[2][d[i + 2]]++ }
  return h.map((x) => at.map((s) => { let a = 0; for (let v = 0; v < 256; v++) { a += x[v]; if (a >= s * n) return v / 255 } return 1 }))
}
/** Curves that give one picture the levels of another. In a large even area (a wall, a sky) many shares have the same level: they get the middle of what they should become, not the darkest of it. */
export function curvesTo(from: number[][], to: number[][]): Record<'r' | 'g' | 'b', [number, number][]> {
  const one = (a: number[], b: number[]) => { const l: [number, number][] = [[0, Math.max(0, Math.min(0.25, b[0] - a[0]))]]; for (let i = 0, j = 0; i < a.length; i = j) { while (j < a.length && a[j] <= a[i] + 0.03) j++; const mid = (v: number[]) => v.slice(i, j).reduce((s, x) => s + x, 0) / (j - i), x = mid(a), p = l[l.length - 1]; if (x > p[0] + 0.03 && x < 0.97) l.push([+x.toFixed(4), +Math.max(p[1] + 0.004, Math.min(1, mid(b))).toFixed(4)]) } const e = l[l.length - 1]; l.push([1, +Math.max(e[1], Math.min(1, 1 + (b[b.length - 1] - a[a.length - 1]) * 0.5)).toFixed(4)]); return l }
  return { r: one(from[0], to[0]), g: one(from[1], to[1]), b: one(from[2], to[2]) }
}
