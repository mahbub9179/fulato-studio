/** Point curves: the monotone cubic Hermite spline HyperFrames uses (Apache-2.0, see CREDITS.md), shared by the grade, the picture engine and the curve boxes. */
export type Pt = [number, number]
// ── curve spline (monotone cubic Hermite, as in HyperFrames) ──
function endTangent(h0: number, h1: number, d0: number, d1: number) {
  const m = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1)
  if (Math.sign(m) !== Math.sign(d0)) return 0
  if (Math.sign(d0) !== Math.sign(d1) && Math.abs(m) > 3 * Math.abs(d0)) return 3 * d0
  return m
}
function tangents(p: Pt[]) {
  const h: number[] = [], d: number[] = []
  for (let i = 1; i < p.length; i++) { const a = p[i][0] - p[i - 1][0]; h.push(a); d.push((p[i][1] - p[i - 1][1]) / a) }
  if (p.length === 2) return [d[0], d[0]]
  const m = new Array(p.length).fill(0)
  m[0] = endTangent(h[0], h[1], d[0], d[1])
  m[p.length - 1] = endTangent(h[h.length - 1], h[h.length - 2], d[d.length - 1], d[d.length - 2])
  for (let s = 1; s < p.length - 1; s++) {
    const a = d[s - 1], b = d[s]
    if (a === 0 || b === 0 || Math.sign(a) !== Math.sign(b)) continue
    const u = h[s - 1], w = h[s], f = 2 * w + u, g = w + 2 * u
    m[s] = (f + g) / (f / a + g / b)
  }
  return m
}
export function bake(p: Pt[], n: number, at: (i: number) => number, lo: number, hi: number) {
  const m = tangents(p), out = new Float32Array(n)
  let s = 0
  for (let i = 0; i < n; i++) {
    const x = at(i)
    while (s < p.length - 2 && x > p[s + 1][0]) s++
    const a = p[s], b = p[s + 1], dx = b[0] - a[0], k = Math.min(1, Math.max(0, (x - a[0]) / dx)), k2 = k * k, k3 = k2 * k
    const y = (2 * k3 - 3 * k2 + 1) * a[1] + (k3 - 2 * k2 + k) * dx * m[s] + (-2 * k3 + 3 * k2) * b[1] + (k3 - k2) * dx * m[s + 1]
    out[i] = Math.min(hi, Math.max(lo, y))
  }
  return out
}
export const CURVE_N = 256
export function curveTable(p?: Pt[]) {
  const pts = p && p.length >= 2 ? [...p].sort((a, b) => a[0] - b[0]) : [[0, 0], [1, 1]] as Pt[]
  return bake(pts, CURVE_N, (i) => i / (CURVE_N - 1), 0, 1)
}
export function hueTable(p: Pt[] | undefined, lo: number, hi: number) {
  if (!p || p.length < 3) return new Float32Array(CURVE_N)
  const o = [...p].sort((a, b) => a[0] - b[0])
  const ext = [...o.slice(-2).map(([x, y]) => [x - 360, y] as Pt), ...o, ...o.slice(0, 2).map(([x, y]) => [x + 360, y] as Pt)]
  return bake(ext, CURVE_N, (i) => (i / CURVE_N) * 360, lo, hi)
}
