/** Point curves for the grade, the picture engine and the curve boxes: a smooth line through the points that never overshoots them. */
export type Pt = [number, number]
export const CURVE_N = 256

/**
 * The slope at every point. A point that is a peak or a valley is flat; between a rise and a rise the slope is the one of the
 * parabola through its neighbors, held below three times the gentler side, so that a piece can never bend back.
 */
function slopes(p: Pt[]): number[] {
  const last = p.length - 1, rise = p.slice(1).map((q, i) => (q[1] - p[i][1]) / (q[0] - p[i][0]))
  const hold = (m: number, a: number, b: number) => (a * b <= 0 ? 0 : Math.sign(a) * Math.min(Math.abs(m), 3 * Math.min(Math.abs(a), Math.abs(b))))
  return p.map((_, i) => {
    if (last === 1) return rise[0]
    if (i > 0 && i < last) {
      const before = p[i][0] - p[i - 1][0], after = p[i + 1][0] - p[i][0]
      return hold((rise[i - 1] * after + rise[i] * before) / (before + after), rise[i - 1], rise[i])
    }
    // an end goes on as the curve next to it bends
    const [near, far] = i ? [rise[last - 1], rise[last - 2]] : [rise[0], rise[1]], w = i ? (p[last][0] - p[last - 1][0]) / (p[last][0] - p[last - 2][0]) : (p[1][0] - p[0][0]) / (p[2][0] - p[0][0])
    return hold(near + (near - far) * w, near, near)
  })
}

/** n values of the curve at the places at(i), kept between lo and hi. */
export function bake(p: Pt[], n: number, at: (i: number) => number, lo: number, hi: number) {
  const m = slopes(p), out = new Float32Array(n)
  for (let i = 0, s = 0; i < n; i++) {
    const x = at(i)
    while (s < p.length - 2 && x > p[s + 1][0]) s++
    const [x0, y0] = p[s], [x1, y1] = p[s + 1], w = x1 - x0, k = Math.min(1, Math.max(0, (x - x0) / w))
    // a soft step from one height to the next, plus what each end leans
    const step = y0 + (y1 - y0) * k * k * (3 - 2 * k), lean = w * k * (1 - k) * (m[s] * (1 - k) - m[s + 1] * k)
    out[i] = Math.min(hi, Math.max(lo, step + lean))
  }
  return out
}

export function curveTable(p?: Pt[]) {
  const pts: Pt[] = p && p.length >= 2 ? [...p].sort((a, b) => a[0] - b[0]) : [[0, 0], [1, 1]]
  return bake(pts, CURVE_N, (i) => i / (CURVE_N - 1), 0, 1)
}

/** The same around the color circle: 0 and 360 degrees are one place. */
export function hueTable(p: Pt[] | undefined, lo: number, hi: number) {
  if (!p || p.length < 3) return new Float32Array(CURVE_N)
  const one = [...p].sort((a, b) => a[0] - b[0]), turn = (d: number) => one.map(([x, y]) => [x + d, y] as Pt)
  return bake([...turn(-360).slice(-2), ...one, ...turn(360).slice(0, 2)], CURVE_N, (i) => (i / CURVE_N) * 360, lo, hi)
}
