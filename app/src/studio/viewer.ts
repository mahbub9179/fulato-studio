/** What keeps the viewer from going black: a picture without the graphics card, the first picture of a clip before its film is
 *  loaded, and the place of the playhead, project by project. */
import { mediaUrl } from '../api'

export type Fit = { fit: 'cover' | 'contain' | 'stretch'; fx: number; fy: number }
type Pic = HTMLVideoElement | HTMLImageElement
export const ready = (el: Pic | null): el is Pic => !!el && (el instanceof HTMLVideoElement ? el.readyState >= 2 : !!el.naturalWidth)

/** Where a picture of sw x sh lies in a frame of w x h, as object-fit and object-position place it. */
export function placed(sw: number, sh: number, w: number, h: number, o: Fit): [number, number, number, number] {
  if (o.fit === 'stretch') return [0, 0, w, h]
  const k = (o.fit === 'contain' ? Math.min : Math.max)(w / sw, h / sh)
  return [(w - sw * k) * o.fx, (h - sh * k) * o.fy, sw * k, sh * k]
}
/** Paints the picture with the plain 2D canvas, for a computer without WebGL 2 or while the graphics card is lost. `css` holds the
 *  parts of the look that a filter can show. False when there is no picture yet. */
export function flat(cv: HTMLCanvasElement, el: Pic, o: Fit, css = ''): boolean {
  const g = cv.getContext('2d'), sw = el instanceof HTMLVideoElement ? el.videoWidth : el.naturalWidth, sh = el instanceof HTMLVideoElement ? el.videoHeight : el.naturalHeight
  if (!g || !sw || !sh || !ready(el)) return false
  g.save(); g.clearRect(0, 0, cv.width, cv.height)
  try { g.filter = css || 'none' } catch { /* this browser draws without filters */ }
  g.drawImage(el, ...placed(sw, sh, cv.width, cv.height, o)); g.restore()
  return true
}
/** The picture of a clip at one moment, made by the studio: shown until the browser has loaded the film itself. */
export const firstPic = (mid: string, at: number) => mediaUrl(`/api/video/studio/media/${mid}/thumb?at=${Math.max(0, at).toFixed(2)}`)

// ── the playhead of each project ──
const KEY = 'nle.at', MOST = 60
type Heads = [string, number][]
const heads = (): Heads => { try { const l = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(l) ? l.filter((x) => Array.isArray(x) && typeof x[0] === 'string' && Number.isFinite(x[1])) : [] } catch { return [] } }
export const headOf = (pid: string, end: number): number => { const t = heads().find((x) => x[0] === pid)?.[1] || 0; return t > 0 && t < end - 0.02 ? t : 0 }
export function keepHead(pid: string, t: number) { try { localStorage.setItem(KEY, JSON.stringify([[pid, +t.toFixed(3)], ...heads().filter((x) => x[0] !== pid)].slice(0, MOST))) } catch { /* not remembered */ } }
