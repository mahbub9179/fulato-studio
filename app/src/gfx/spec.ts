/** How loud each pitch of a sound is through its time, for bars that follow the music. Read from the PC, from the export page's data, or worked out on the phone. */
export type SpecData = { fps: number; n: number; v: Uint8Array }
const has = new Map<string, SpecData>()
export const setSpec = (m: string, d: { fps: number; n: number; v: string | Uint8Array }) => { has.set(m, { fps: d.fps, n: d.n, v: typeof d.v === 'string' ? Uint8Array.from(atob(d.v), (c) => c.charCodeAt(0)) : d.v }) }
export const specReady = (m: string) => has.has(m)
export function specAt(m: string, t: number): number[] | null {
  const d = has.get(m); if (!d || t < 0) return null
  const rows = Math.floor(d.v.length / d.n), x = t * d.fps, a = Math.floor(x), k = x - a; if (a >= rows) return Array(d.n).fill(0)
  const b = Math.min(rows - 1, a + 1), o = Array(d.n); for (let i = 0; i < d.n; i++) o[i] = (d.v[a * d.n + i] * (1 - k) + d.v[b * d.n + i] * k) / 255
  return o
}
/** The same numbers the PC makes (fulato_studio/studio_kit.py, spectrum), for a phone. */
export function makeSpec(x: Float32Array, sr: number, fps = 30, n = 48): SpecData {
  const N = 2048, frames = Math.max(1, Math.floor((x.length / sr) * fps)), v = new Uint8Array(frames * n), re = new Float32Array(N), im = new Float32Array(N), win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)))
  const edge = Array.from({ length: n + 1 }, (_, i) => 40 * (12000 / 40) ** (i / n)), was = new Float32Array(n)
  for (let f = 0; f < frames; f++) {
    const at = Math.round((f / fps) * sr) - N / 2; for (let i = 0; i < N; i++) { re[i] = (x[at + i] || 0) * win[i]; im[i] = 0 } fft(re, im)
    for (let b = 0; b < n; b++) { const lo = Math.max(1, Math.floor((edge[b] * N) / sr)), hi = Math.min(N / 2, Math.max(lo + 1, Math.ceil((edge[b + 1] * N) / sr))); let m = 0; for (let i = lo; i < hi; i++) m = Math.max(m, Math.hypot(re[i], im[i])); const db = 20 * Math.log10((m * 4) / N + 1e-9) + (b / n) * 18, q = Math.max(0, Math.min(1, (db + 62) / 56)); was[b] = q > was[b] ? was[b] + (q - was[b]) * 0.75 : was[b] + (q - was[b]) * 0.3; v[f * n + b] = Math.round(was[b] * 255) }
  }
  return { fps, n, v }
}
function fft(re: Float32Array, im: Float32Array) {
  const n = re.length; for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t } }
  for (let l = 2; l <= n; l <<= 1) { const a = (-2 * Math.PI) / l, cr = Math.cos(a), ci = Math.sin(a); for (let i = 0; i < n; i += l) { let wr = 1, wi = 0; for (let k = 0; k < l / 2; k++) { const p = i + k, q = p + l / 2, tr = re[q] * wr - im[q] * wi, ti = re[q] * wi + im[q] * wr; re[q] = re[p] - tr; im[q] = im[p] - ti; re[p] += tr; im[p] += ti; const z = wr * cr - wi * ci; wi = wr * ci + wi * cr; wr = z } } }
}
