/** Paths made by tracking: numbers over time, and a camera moving through a 3D scene. */
export type Cam = { p: [number, number, number]; q: [number, number, number, number] }

/** The row of numbers at time t (between two rows: in between), or null when t is far from every row. */
export function rowAt(rows: number[][] | undefined, t: number, gap = 0.4): number[] | null {
  if (!rows?.length) return null
  if (rows.length === 1) return rows[0].slice(1)
  let a = 0, b = rows.length - 1
  if (t <= rows[0][0]) return rows[0][0] - t > gap ? null : rows[0].slice(1)
  if (t >= rows[b][0]) return t - rows[b][0] > gap ? null : rows[b].slice(1)
  while (b - a > 1) { const m = (a + b) >> 1; if (rows[m][0] <= t) a = m; else b = m }
  const x = rows[a], y = rows[b], d = y[0] - x[0]
  if (d > gap * 2.5 && t - x[0] > gap && y[0] - t > gap) return null
  const k = d > 0 ? (t - x[0]) / d : 0
  return x.slice(1).map((v, i) => v + (y[i + 1] - v) * k)
}
export function camAt(rows: number[][] | undefined, t: number): Cam | null {
  const r = rowAt(rows, t, 1e9); if (!r || r.length < 7) return null
  const l = Math.hypot(r[3], r[4], r[5], r[6]) || 1
  return { p: [r[0], r[1], r[2]], q: [r[3] / l, r[4] / l, r[5] / l, r[6] / l] }
}
/** Where a point of the scene is in the picture (shares from the top left), or null behind the camera. */
export function project(c: Cam, fov: number, ar: number, v: number[]): [number, number] | null {
  const [x, y, z] = [v[0] - c.p[0], v[1] - c.p[1], v[2] - c.p[2]], [a, b, d, w] = [-c.q[0], -c.q[1], -c.q[2], c.q[3]]
  const tx = 2 * (b * z - d * y), ty = 2 * (d * x - a * z), tz = 2 * (a * y - b * x)
  const X = x + w * tx + b * tz - d * ty, Y = y + w * ty + d * tx - a * tz, Z = z + w * tz + a * ty - b * tx
  if (Z > -0.01) return null
  const f = 1 / Math.tan((fov * Math.PI) / 360)
  return [0.5 + ((X / -Z) * f) / ar / 2, 0.5 - ((Y / -Z) * f) / 2]
}
/** Rows from `at` on, counted from there (for the second half of a clip that was cut). */
export const rowsFrom = (rows: number[][], at: number) => { const i = Math.max(0, rows.findIndex((r) => r[0] > at) - 1); return rows.slice(i).map((r) => [+(r[0] - at).toFixed(4), ...r.slice(1)]) }
