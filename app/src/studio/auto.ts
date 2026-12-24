import type { Grade } from '../grade'
import { curvesTo, levels } from './frame'
/** Curves that set black and white points and an even middle for a picture. */
export function autoCurves(q: HTMLCanvasElement) {
  const l = levels(q, [0.005, 0.5, 0.995]), mid = l.reduce((s, x) => s + x[1], 0) / 3, aim = Math.max(0.3, Math.min(0.55, mid * 0.6 + 0.42 * 0.4))
  return curvesTo(l, l.map((x) => [0.02, aim + (x[1] - mid) * 0.45, 0.97]))
}

const KEYS = ['exposure', 'whites', 'blacks', 'temperature', 'tint', 'contrast'] as const
/** Finds the light and color sliders that give a picture an even middle, clean black and white points and no color cast. `draw` shows a small copy with a look. */
export async function autoLight(draw: (g: Grade) => Promise<HTMLCanvasElement | null>): Promise<Grade['adjust'] | null> {
  const a: Record<string, number> = Object.fromEntries(KEYS.map((k) => [k, 0]))
  let aim = 0, cast = [0, 0]
  const score = async () => {
    const c = await draw({ adjust: a }); if (!c) return Infinity; const l = levels(c, [0.01, 0.5, 0.99]), mean = (i: number) => (l[0][i] + l[1][i] + l[2][i]) / 3, lo = mean(0), mid = mean(1), hi = mean(2)
    if (!aim) { aim = Math.max(0.32, Math.min(0.55, mid * 0.6 + 0.42 * 0.4)); cast = [(l[0][1] - l[2][1]) * 0.45, (l[1][1] - (l[0][1] + l[2][1]) / 2) * 0.45] }
    const d = [mid - aim, (lo - 0.03) * 0.7, (hi - 0.96) * 0.7, l[0][1] - l[2][1] - cast[0], l[1][1] - (l[0][1] + l[2][1]) / 2 - cast[1]]
    return d.reduce((s, x) => s + x * x, 0) + KEYS.reduce((s, k) => s + a[k] * a[k] * 0.004, 0)
  }
  let best = await score(); if (best === Infinity) return null
  for (const step of [0.24, 0.12, 0.06, 0.03]) for (const k of KEYS) for (const s of [step, -step]) for (let n = 0; n < 3; n++) { const o = a[k]; a[k] = Math.max(-0.7, Math.min(0.7, o + s)); const v = await score(); if (v < best - 1e-6) best = v; else { a[k] = o; break } }
  return Object.fromEntries(Object.entries(a).filter(([, v]) => Math.abs(v) > 0.005).map(([k, v]) => [k, +v.toFixed(2)]))
}
