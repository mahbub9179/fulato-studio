/** Turns what the pointer did during a screen recording into slow zooms on the places that were clicked. */
import type { KF } from '../../Editor'

export type Dot = [number, number, number, number] // seconds, x, y (share of the screen), pressed
export type Zoom = { z: number; hold: number; move: number }
const EASE = [0.42, 0, 0.58, 1]
/** The moments of the clicks with their places. */
export const clicks = (l: Dot[]) => l.filter((d, i) => d[3] && !l[i - 1]?.[3])
/** Where the picture has to go so that a point comes to the middle, without showing the edge. */
export const toMiddle = (x: number, y: number, s: number): [number, number] => { const r = Math.max(0, (s - 1) / 2), f = (v: number) => +Math.max(-r, Math.min(r, -(v - 0.5) * s)).toFixed(4); return [f(x), f(y)] }
/** Clicks that follow each other within `hold` seconds are one zoom; the picture moves on inside it when the next click is somewhere else. */
export function groups(l: Dot[], hold: number): Dot[][] { const out: Dot[][] = []; for (const c of clicks(l)) { const g = out[out.length - 1]; if (g && c[0] - g[g.length - 1][0] <= hold) g.push(c); else out.push([c]) } return out }
/** Keyframes for the size and the place of a clip that starts at second `from` of the recording and is `dur` long. */
export function zooms(l: Dot[], from: number, dur: number, o: Zoom): KF | undefined {
  const s: number[][] = [], x: number[][] = [], y: number[][] = [], put = (t: number, z: number, a: number, b: number) => { const q = Math.max(0, Math.min(dur, +t.toFixed(3))); for (const [k, v] of [[s, z], [x, a], [y, b]] as [number[][], number][]) { const w = k[k.length - 1]; if (w && q <= w[0] + 0.001) { w[1] = v; continue } k.push([q, v, ...EASE]) } }
  for (const g of groups(l.map((d) => [d[0] - from, d[1], d[2], d[3]] as Dot).filter((d) => d[0] >= 0 && d[0] < dur - 0.3), o.hold)) {
    let at = toMiddle(g[0][1], g[0][2], o.z); const a = g[0][0] - o.move; put(a, 1, 0, 0); put(g[0][0] + 0.05, o.z, ...at)
    for (const c of g.slice(1)) { const n = toMiddle(c[1], c[2], o.z); if (Math.hypot(n[0] - at[0], n[1] - at[1]) < 0.08) continue; put(c[0] - o.move * 0.7, o.z, ...at); put(c[0] + 0.05, o.z, ...n); at = n }
    const e = g[g.length - 1][0] + o.hold * 0.8; if (e < dur) { put(e, o.z, ...at); put(e + o.move * 1.2, 1, 0, 0) }
  }
  return s.length ? ({ s, x, y } as unknown as KF) : undefined
}
