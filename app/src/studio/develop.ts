/** Photo edits: how a picture is cropped and turned, and how it is written at its full size. */
import type { LiveOpts } from '../gfx/live'
import { loadLive } from './frame'
import type { Crop } from './lib'

export const CROP0: Crop = { x: 0, y: 0, w: 1, h: 1, r: 0, q: 0, fh: false, fv: false }
export const plain = (c?: Crop) => !c || (!c.r && !c.q && !c.fh && !c.fv && c.x < 1e-4 && c.y < 1e-4 && c.w > 0.9999 && c.h > 0.9999)
/** The picture's size after quarter turns. */
export const turned = (c: Crop, w: number, h: number): [number, number] => (c.q % 2 ? [h, w] : [w, h])
export const cropSize = (c: Crop | undefined, w: number, h: number): [number, number] => { const k = c || CROP0, [W, H] = turned(k, w, h); return [Math.max(1, Math.round(W * k.w)), Math.max(1, Math.round(H * k.h))] }
/** True when no corner of the frame lies outside the straightened picture. */
export function inside(c: Crop, w: number, h: number): boolean {
  const [W, H] = turned(c, w, h), a = (-c.r * Math.PI) / 180, e = 0.5 + 1e-4
  if (c.w < 0.02 || c.h < 0.02 || c.x < -1e-4 || c.y < -1e-4 || c.x + c.w > 1.0001 || c.y + c.h > 1.0001) return false
  return [[c.x, c.y], [c.x + c.w, c.y], [c.x, c.y + c.h], [c.x + c.w, c.y + c.h]].every(([x, y]) => { const X = (x - 0.5) * W, Y = (y - 0.5) * H; return Math.abs(X * Math.cos(a) - Y * Math.sin(a)) <= W * e && Math.abs(X * Math.sin(a) + Y * Math.cos(a)) <= H * e })
}
/** Makes the frame smaller around its middle until it fits; first it moves the middle towards the picture's middle when that is needed. */
export function fitCrop(c: Crop, w: number, h: number): Crop {
  if (inside(c, w, h)) return c
  const at = (k: number, m: number): Crop => { const cx = (c.x + c.w / 2) * (1 - m) + 0.5 * m, cy = (c.y + c.h / 2) * (1 - m) + 0.5 * m; return { ...c, w: c.w * k, h: c.h * k, x: cx - (c.w * k) / 2, y: cy - (c.h * k) / 2 } }
  for (const m of [0, 0.5, 1]) { let lo = 0, hi = 1; if (!inside(at(0.25, m), w, h)) continue; lo = 0.25; for (let i = 0; i < 24; i++) { const k = (lo + hi) / 2; if (inside(at(k, m), w, h)) lo = k; else hi = k } return at(lo, m) }
  return { ...CROP0, q: c.q, fh: c.fh, fv: c.fv }
}
/** The largest frame of a shape (width / height) around the frame's middle. */
export function shape(c: Crop, w: number, h: number, ar: number): Crop {
  const [W, H] = turned(c, w, h), k = ar / (W / H), nw = k >= 1 ? 1 : k, nh = k >= 1 ? 1 / k : 1
  const cx = Math.min(1 - nw / 2, Math.max(nw / 2, c.x + c.w / 2)), cy = Math.min(1 - nh / 2, Math.max(nh / 2, c.y + c.h / 2))
  return fitCrop({ ...c, w: nw, h: nh, x: cx - nw / 2, y: cy - nh / 2 }, w, h)
}
/** Cuts, turns and flips a finished picture. */
export function cut(src: CanvasImageSource, w: number, h: number, c: Crop | undefined, long: number, back = ''): HTMLCanvasElement {
  const k = c || CROP0, [W, H] = turned(k, w, h), [cw, ch] = cropSize(k, w, h), s = long ? Math.min(1, long / Math.max(cw, ch)) : 1, out = document.createElement('canvas')
  out.width = Math.max(1, Math.round(cw * s)); out.height = Math.max(1, Math.round(ch * s)); const g = out.getContext('2d')!; g.imageSmoothingQuality = 'high'
  if (back) { g.fillStyle = back; g.fillRect(0, 0, out.width, out.height) }
  g.scale(s, s); g.translate(-k.x * W + W / 2, -k.y * H + H / 2); g.rotate(((k.q * 90 + k.r) * Math.PI) / 180); g.scale(k.fh ? -1 : 1, k.fv ? -1 : 1); g.drawImage(src, -w / 2, -h / 2, w, h)
  return out
}
const pics = new Map<string, Promise<HTMLImageElement>>()
export function picture(url: string): Promise<HTMLImageElement> {
  let p = pics.get(url); if (p) return p
  p = new Promise((ok, no) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.decoding = 'async'; i.onload = () => ok(i); i.onerror = () => { pics.delete(url); no(new Error('The picture could not be read.')) }; i.src = url })
  pics.set(url, p); if (pics.size > 4) pics.delete(pics.keys().next().value!); return p
}
/** A photo with its edits. The color work runs at the photo's own size, or at half of it when the graphics card can't hold it; `scale` tells which. */
export async function develop(url: string, o: LiveOpts, c: Crop | undefined, long = 0, type = 'image/jpeg'): Promise<{ cv: HTMLCanvasElement; scale: number }> {
  const i = await picture(url), w = i.naturalWidth, h = i.naturalHeight, edited = !!o.look || !!o.steps.length, back = type === 'image/jpeg' ? '#000' : ''
  if (!edited) return { cv: cut(i, w, h, c, long, back), scale: 1 }
  const L = await loadLive()
  // a small result does not need the full size: work at twice what is asked for
  const want = long ? Math.min(1, (2 * long) / Math.max(...cropSize(c, w, h))) : 1
  for (const k of [want, want / 2, want / 4]) {
    const f = document.createElement('canvas'); f.width = Math.round(w * k); f.height = Math.round(h * k); if (Math.max(f.width, f.height) > 16384) continue
    const q = { ...o, playing: false, split: 0, view: undefined }; let ok = L.drawLive(f, i, q); if (ok && await L.settled(q)) ok = L.drawLive(f, i, q)
    if (ok) { const g = f.getContext('2d', { willReadFrequently: false }); const mid = g?.getImageData(f.width >> 1, f.height >> 1, 1, 1).data; if (mid && mid[3] === 0 && type === 'image/jpeg' && k > want / 4) continue; if (f.style.filter && g) { const z = document.createElement('canvas'); z.width = f.width; z.height = f.height; const y = z.getContext('2d')!; y.filter = f.style.filter; y.drawImage(f, 0, 0); return { cv: cut(z, z.width, z.height, c, long, back), scale: k } } return { cv: cut(f, f.width, f.height, c, long, back), scale: k } }
  }
  throw new Error('This device could not draw the photo.')
}
export const toBlob = (c: HTMLCanvasElement, type: string, q: number) => new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('The picture could not be written.'))), type, q))
