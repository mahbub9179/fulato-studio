/** From places in the source picture (shares of the file) to a shape in the frame, for nodes that hide or follow something. */
import type { Win } from '../../gfx/graph'
import type { Clip, Media, Project } from '../host'
import { seenAt } from '../../edit/model'

export type Seen = { kind: string; a: number; b: number; n?: number; box: [number, number, number, number]; path: [number, number, number, number, number][] }
/** How the file lies in the frame before the clip is moved or scaled. */
export function cover(p: Project, c: Clip, m: Media, local = 0) {
  if (c.fit === 'fill') return { sw: 1, sh: 1, ox: 0, oy: 0 }
  const ar = p.w / p.h, mr = ((m as any).w || 16) / ((m as any).h || 9), k = c.fit === 'contain' ? Math.min(ar / mr, 1) : Math.max(ar / mr, 1), sw = (mr * k) / ar, sh = k
  return { sw, sh, ox: (1 - sw) * seenAt(c, local).fx, oy: (1 - sh) * seenAt(c, local).fy }
}
/** The frame of this clip follows somebody, so places in the file move in the frame. */
const pans = (c: Clip) => c.fit === 'cover' && ((c.kf?.fx?.length || 0) > 1 || (c.kf?.fy?.length || 0) > 1)
/** The path of something seen, also at the moments when the frame of the clip changes its way. */
function rows(c: Clip, f: Seen): Seen['path'] {
  const l = f.path.length ? f.path : [[f.a, 0, 0, 1, 0] as Seen['path'][number]], ks = [...(c.kf?.fx || []), ...(c.kf?.fy || [])].map((k) => c.in + k[0] * c.speed).filter((t) => t > f.a && t < f.b)
  const all = [...new Set([...l.map((r) => r[0]), ...ks, f.b])].sort((a, b) => a - b), step = Math.ceil(all.length / 700)
  return all.filter((_, i) => i % step === 0 || i === all.length - 1).map((t) => {
    const i = l.findIndex((r) => r[0] >= t); if (i <= 0) { const e = i < 0 ? l[l.length - 1] : l[0]; return [t, e[1], e[2], e[3], e[4]] }
    const a = l[i - 1], b = l[i], k = (t - a[0]) / Math.max(1e-6, b[0] - a[0]), z = (j: 1 | 2 | 3 | 4) => a[j] + (b[j] - a[j]) * k; return [t, z(1), z(2), z(3), z(4)]
  })
}
/** A window around what was seen. `time` turns seconds of the file into seconds of the item that carries the node. */
export function frameBox(p: Project, c: Clip, m: Media, f: Seen, time: (t: number) => number, more: Partial<Win> = {}): Win {
  const at = (t: number) => (t - c.in) / c.speed, q = cover(p, c, m, at(f.a)), pan = pans(c), [x, y, w, h] = f.box, tight = f.path.length > 700 ? Math.ceil(f.path.length / 700) : 1
  // a window's width counts in shares of the frame's height, so that a circle is round
  return { t: f.kind === 'face' || f.kind === 'mouth' ? 'circle' : 'rect', x: +(q.ox + (x + w / 2) * q.sw).toFixed(5), y: +(q.oy + (y + h / 2) * q.sh).toFixed(5), w: +((w * q.sw * p.w) / p.h).toFixed(5), h: +(h * q.sh).toFixed(5), r: 0, soft: 0.04, ...more,
    ...(pan ? { path: rows(c, f).map(([t, dx, dy, s, r]) => { const z = cover(p, c, m, at(t)); return [+time(t).toFixed(3), +(dx * q.sw + z.ox - q.ox).toFixed(5), +(dy * q.sh + z.oy - q.oy).toFixed(5), s, r] as [number, number, number, number, number] }) }
      : f.path.length > 1 ? { path: f.path.filter((_, i) => i % tight === 0 || i === f.path.length - 1).map(([t, dx, dy, s, r]) => [+time(t).toFixed(3), +(dx * q.sw).toFixed(5), +(dy * q.sh).toFixed(5), s, r] as [number, number, number, number, number]) } : {}) }
}
