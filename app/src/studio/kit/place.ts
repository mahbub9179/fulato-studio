/** From places in the source picture (shares of the file) to a shape in the frame, for nodes that hide or follow something. */
import type { Win } from '../../gfx/graph'
import type { Clip, Media, Project } from '../host'

export type Seen = { kind: string; a: number; b: number; n?: number; box: [number, number, number, number]; path: [number, number, number, number, number][] }
/** How the file lies in the frame before the clip is moved or scaled. */
export function cover(p: Project, c: Clip, m: Media) {
  if (c.fit === 'fill') return { sw: 1, sh: 1, ox: 0, oy: 0 }
  const ar = p.w / p.h, mr = ((m as any).w || 16) / ((m as any).h || 9), k = c.fit === 'contain' ? Math.min(ar / mr, 1) : Math.max(ar / mr, 1), sw = (mr * k) / ar, sh = k
  return { sw, sh, ox: (1 - sw) * (c.fx ?? 0.5), oy: (1 - sh) * (c.fy ?? 0.5) }
}
/** A window around what was seen. `time` turns seconds of the file into seconds of the item that carries the node. */
export function frameBox(p: Project, c: Clip, m: Media, f: Seen, time: (t: number) => number, more: Partial<Win> = {}): Win {
  const q = cover(p, c, m), [x, y, w, h] = f.box, tight = f.path.length > 700 ? Math.ceil(f.path.length / 700) : 1
  // a window's width counts in shares of the frame's height, so that a circle is round
  return { t: f.kind === 'face' || f.kind === 'mouth' ? 'circle' : 'rect', x: +(q.ox + (x + w / 2) * q.sw).toFixed(5), y: +(q.oy + (y + h / 2) * q.sh).toFixed(5), w: +((w * q.sw * p.w) / p.h).toFixed(5), h: +(h * q.sh).toFixed(5), r: 0, soft: 0.04, ...more,
    ...(f.path.length > 1 ? { path: f.path.filter((_, i) => i % tight === 0 || i === f.path.length - 1).map(([t, dx, dy, s, r]) => [+time(t).toFixed(3), +(dx * q.sw).toFixed(5), +(dy * q.sh).toFixed(5), s, r] as [number, number, number, number, number]) } : {}) }
}
