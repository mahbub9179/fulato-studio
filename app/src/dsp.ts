/** Small maths shared by the sound tools: a fast Fourier transform and lining two signals up. */

/** In-place FFT of n = 2^k complex numbers. */
export function fft(re: Float64Array, im: Float64Array, back = false) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let b = n >> 1
    for (; j & b; b >>= 1) j ^= b
    j ^= b
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const h = len >> 1, a = ((back ? 2 : -2) * Math.PI) / len, wr = new Float64Array(h), wi = new Float64Array(h)
    for (let i = 0; i < h; i++) { wr[i] = Math.cos(a * i); wi[i] = Math.sin(a * i) }
    for (let i = 0; i < n; i += len) for (let k = 0; k < h; k++) {
      const p = i + k, q = p + h, r = re[q] * wr[k] - im[q] * wi[k], s = re[q] * wi[k] + im[q] * wr[k]
      re[q] = re[p] - r; im[q] = im[p] - s; re[p] += r; im[p] += s
    }
  }
  if (back) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n }
}
export const pow2 = (n: number) => 1 << Math.ceil(Math.log2(Math.max(2, n)))

/** Two real signals convolved (one FFT carries both). */
export function convolve(a: Float32Array | Float64Array, b: Float32Array | Float64Array, len: number): Float64Array {
  const n = pow2(a.length + b.length), re = new Float64Array(n), im = new Float64Array(n)
  re.set(a); im.set(b); fft(re, im)
  for (let i = 0; i <= n / 2; i++) {  // split the two spectra, multiply them
    const j = (n - i) & (n - 1), ar = (re[i] + re[j]) / 2, ai = (im[i] - im[j]) / 2, br = (im[i] + im[j]) / 2, bi = (re[j] - re[i]) / 2
    const r = ar * br - ai * bi, m = ar * bi + ai * br
    re[i] = r; im[i] = m; re[j] = r; im[j] = -m
  }
  fft(re, im, true)
  return re.subarray(0, len)
}
/** How many samples after `a` the signal `b` started, and how alike they are there (0 to 1). */
export function lineUp(a: Float32Array, b: Float32Array): { lag: number; sure: number } {
  const c = convolve(a, b.slice().reverse(), a.length + b.length - 1)
  let k = 0
  for (let i = 1; i < c.length; i++) if (c[i] > c[k]) k = i
  const e = (v: Float32Array) => v.reduce((n, x) => n + x * x, 0)
  return { lag: k - (b.length - 1), sure: Math.max(0, Math.min(1, c[k] / (Math.sqrt(e(a) * e(b)) || 1))) }
}
