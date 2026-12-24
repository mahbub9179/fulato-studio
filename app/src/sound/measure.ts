/** Looks at whole sound files: loudness, tone, hits, and new versions of them (stretched, cut to a length). Runs in the browser, on the PC and on a phone. */
import { mediaUrl } from '../api'
import { Fft, Loud, lufs } from './dsp'
import type { Band } from './types'

const SR = 48000, kept = new Map<string, Promise<AudioBuffer>>()
/** The sound of a file as 48 kHz stereo (the last four are kept). */
export function sound(mid: string): Promise<AudioBuffer> {
  let b = kept.get(mid)
  if (!b) {
    b = (async () => { const r = await fetch(mediaUrl(`/api/video/studio/media/${mid}/file`)); if (!r.ok) throw new Error('The sound could not be opened.'); try { return await new OfflineAudioContext(2, 1, SR).decodeAudioData(await r.arrayBuffer()) } catch { throw new Error('This file has no sound that can be read.') } })()
    kept.set(mid, b); b.catch(() => kept.delete(mid)); if (kept.size > 4) kept.delete(kept.keys().next().value!)
  }
  return b
}
const chans = (b: AudioBuffer, a: number, z: number) => { const s = Math.max(0, Math.round(a * SR)), e = Math.min(b.length, Math.round(z * SR)); return [b.getChannelData(0).subarray(s, e), b.getChannelData(b.numberOfChannels > 1 ? 1 : 0).subarray(s, e)] as const }
const rest = () => new Promise<void>((r) => setTimeout(r))
/** Loudness of a part: integrated LUFS and true peak in dB. */
export async function loudOf(mid: string, a: number, z: number) {
  const [l, r] = chans(await sound(mid), a, z), m = new Loud(SR), pow: number[] = []
  for (let i = 0; i < l.length; i += SR * 10) { const n = Math.min(SR * 10, l.length - i); m.run(l.subarray(i, i + n), r.subarray(i, i + n), n); await rest() }
  const o = m.read(); if (o.i < -90 && l.length) { let e = 0; for (let i = 0; i < l.length; i++) e += l[i] * l[i] + r[i] * r[i]; pow.push(e / l.length); o.i = lufs(pow[0]) }  // shorter than 0.4 s
  return o
}
export const BANDS = [31, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000]
/** The tone of a part: average level in third-octave bands (dB), quiet moments left out. */
export async function toneOf(mid: string, a: number, z: number): Promise<number[]> {
  const [l, r] = chans(await sound(mid), a, z), N = 4096, f = new Fft(N), re = new Float64Array(N), im = new Float64Array(N), sums: { e: number; b: number[] }[] = [], step = Math.max(N, Math.floor(l.length / 600))
  for (let i = 0, k = 0; i + N <= l.length; i += step, k++) { for (let j = 0; j < N; j++) { re[j] = (l[i + j] + r[i + j]) * (0.25 - 0.25 * Math.cos((2 * Math.PI * j) / N)); im[j] = 0 } f.go(re, im); const b = BANDS.map((c) => { const x = Math.max(1, Math.round((c / 1.122 * N) / SR)), y = Math.max(x + 1, Math.round((c * 1.122 * N) / SR)); let s = 0; for (let q = x; q < y; q++) s += re[q] * re[q] + im[q] * im[q]; return s }); sums.push({ e: b.reduce((x, y) => x + y, 0), b }); if (k % 60 === 59) await rest() }
  if (!sums.length) throw new Error('This part is too short to compare.')
  const top = Math.max(...sums.map((s) => s.e)), q = sums.filter((s) => s.e > top * 0.002); return BANDS.map((_, i) => 10 * Math.log10(q.reduce((s, x) => s + x.b[i], 0) / q.length + 1e-12))
}
/** The EQ that brings one tone close to another. */
export function matchEq(mine: number[], want: number[]): Band[] {
  const use = BANDS.map((f, i) => ({ f, d: want[i] - mine[i] })).filter((x) => x.f >= 80 && x.f <= 12500), mean = use.reduce((s, x) => s + x.d, 0) / use.length
  const at = (lo: number, hi: number) => { const l = use.filter((x) => x.f >= lo && x.f <= hi); return +Math.max(-12, Math.min(12, l.reduce((s, x) => s + x.d - mean, 0) / l.length)).toFixed(1) }
  return [{ t: 'hp', f: 40, g: 0, q: 0.71, off: true }, { t: 'ls', f: 120, g: at(80, 160), q: 0.71 }, { t: 'pk', f: 350, g: at(200, 550), q: 0.8 }, { t: 'pk', f: 1200, g: at(700, 2000), q: 0.8 }, { t: 'pk', f: 3800, g: at(2500, 5500), q: 0.8 }, { t: 'hs', f: 8000, g: at(6300, 12500), q: 0.71 }]
}
/** Moments where a new sound starts (hits, words), in seconds of the file. */
export async function hitsOf(mid: string, a: number, z: number): Promise<number[]> {
  const [l, r] = chans(await sound(mid), a, z), H = 480, n = Math.floor(l.length / H), e = new Float32Array(n); let hp = 0, px = 0
  for (let i = 0; i < n; i++) { let s = 0; for (let j = i * H; j < (i + 1) * H; j++) { const x = l[j] + r[j]; hp = 0.95 * (hp + x - px); px = x; s += x * x * 0.3 + hp * hp } e[i] = 10 * Math.log10(s / H + 1e-9) }
  const out: number[] = []; let last = -100, bg = e[0] ?? -90
  for (let i = 2; i < n; i++) { const up = e[i] - Math.max(bg, -60), rise = e[i] - Math.min(e[i - 1], e[i - 2]); if (up > 7 && rise > 4 && i - last > 9) { out.push(+(a + (i * H) / SR).toFixed(3)); last = i } bg += (e[i] - bg) * (e[i] > bg ? 0.18 : 0.06) }
  return out
}
/** A 16-bit WAV file. */
export function wav(l: Float32Array, r: Float32Array): Blob {
  const n = l.length, b = new DataView(new ArrayBuffer(44 + n * 4)), s = (o: number, t: string) => { for (let i = 0; i < t.length; i++) b.setUint8(o + i, t.charCodeAt(i)) }
  s(0, 'RIFF'); b.setUint32(4, 36 + n * 4, true); s(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 2, true); b.setUint32(24, SR, true); b.setUint32(28, SR * 4, true); b.setUint16(32, 4, true); b.setUint16(34, 16, true); s(36, 'data'); b.setUint32(40, n * 4, true)
  for (let i = 0; i < n; i++) { b.setInt16(44 + i * 4, Math.max(-1, Math.min(1, l[i])) * 32767, true); b.setInt16(46 + i * 4, Math.max(-1, Math.min(1, r[i])) * 32767, true) } return new Blob([b.buffer], { type: 'audio/wav' })
}
/** Music brought to another length: a piece is left out, or played twice, where it sounds alike on both sides, so the beat goes on. */
export async function toLength(mid: string, a: number, z: number, want: number): Promise<{ wav: Blob; len: number }> {
  const [l, r] = chans(await sound(mid), a, z), H = 1200, N = 2048, f = new Fft(N), re = new Float64Array(N), im = new Float64Array(N), n = Math.floor((l.length - N) / H), ft: Float32Array[] = [], C = 24
  if (n < 80) throw new Error('This music is too short to change its length.')
  for (let i = 0; i < n; i++) { for (let j = 0; j < N; j++) { re[j] = (l[i * H + j] + r[i * H + j]) * (0.5 - 0.5 * Math.cos((2 * Math.PI * j) / N)); im[j] = 0 } f.go(re, im); const v = new Float32Array(C); for (let k = 0; k < C; k++) { const x = Math.floor(2 * 1.27 ** k) + k, y = Math.min(N / 2, Math.floor(2 * 1.27 ** (k + 1)) + k + 1); let s = 0; for (let q = Math.min(x, N / 2 - 1); q < y; q++) s += re[q] * re[q] + im[q] * im[q]; v[k] = Math.log10(s + 1e-6) } ft.push(v); if (i % 400 === 399) await rest() }
  const parts: [number, number][] = [[0, l.length]]; const W = 20, dist = (i: number, j: number) => { let d = 0; for (let w = -W; w < W; w += 2) { const x = ft[i + w], y = ft[j + w]; for (let k = 0; k < C; k++) { const e = x[k] - y[k]; d += e * e } } return d }
  let len = l.length / SR
  for (let round = 0; round < 12 && (len < want - 0.05 || (!round && len > want + 0.05)); round++) {
    const cut = len > want, D = Math.min(Math.abs(len - want), ((n - 2 * W) * H) / SR * (cut ? 1 : 0.7)), d0 = Math.round((D * SR) / H), room = Math.min(Math.round((1.5 * SR) / H), Math.max(2, Math.round(d0 * 0.3)))
    let best = 1e18, bi = -1, bd = 0; for (let d = Math.max(20, cut ? d0 - room : d0); d <= (cut ? d0 : d0 + room); d++) for (let i = W + 4; i + d < n - W; i += 2) { const v = dist(i, i + d) * (1 + Math.abs(d - d0) / room * 0.15); if (v < best) { best = v; bi = i; bd = d } } if (bi < 0) break
    // fine alignment of the join, by comparing the waves
    const A = bi * H, B = (bi + bd) * H; let off = 0, top = -1e18; for (let o = -900; o <= 900; o += 3) { let s = 0; for (let j = 0; j < 2400; j += 6) s += (l[A + j] || 0) * (l[B + o + j] || 0); if (s > top) { top = s; off = o } }
    if (cut) { parts.length = 0; parts.push([0, A], [B + off, l.length]) } else { const [x, y] = parts.pop()!; void x; parts.push([parts.length ? A : 0, B + off], [A, y]) } len = parts.reduce((s, q) => s + (q[1] - q[0]) / SR, 0); if (cut) break; await rest()
  }
  const X = Math.round(0.03 * SR), total = Math.round(Math.min(len, Math.max(want, 1)) * SR), L = new Float32Array(total), R = new Float32Array(total); let pos = 0
  parts.forEach(([s, e], k) => { const first = k === 0, last = k === parts.length - 1; for (let i = first ? 0 : -X; i < e - s + (last ? 0 : X); i++) { const o = pos + i, q = s + i; if (o < 0 || o >= total || q < 0 || q >= l.length) continue; let g = 1; if (!first && i < X) g = Math.sin(((i + X) / (2 * X)) * Math.PI / 2); if (!last && i > e - s - X) g = Math.min(g, Math.cos(((i - (e - s - X)) / (2 * X)) * Math.PI / 2)); L[o] += l[q] * g; R[o] += r[q] * g } pos += e - s })
  const F = Math.min(total, Math.round(1.2 * SR)); if (len > want + 0.02 || len < want) for (let i = 0; i < F; i++) { const g = Math.cos((i / F) * Math.PI / 2); L[total - F + i] *= g; R[total - F + i] *= g }
  return { wav: wav(L, R), len: total / SR }
}
/** A sound with moments moved in time: pts = [where it is in the file, where it should be], in seconds from `a`. The pitch stays. */
export async function warp(mid: string, a: number, z: number, pts: [number, number][]): Promise<{ wav: Blob; len: number }> {
  const { stretch } = await import('../phoneAudio'), [l, r] = chans(await sound(mid), a, z), b = new AudioBuffer({ length: l.length, numberOfChannels: 2, sampleRate: SR }); b.copyToChannel(l as any, 0); b.copyToChannel(r as any, 1)
  const q = [...pts].sort((x, y) => x[1] - y[1]), secs = q[q.length - 1][1], at = (t: number) => { let i = 0; while (i < q.length - 2 && q[i + 1][1] <= t) i++; const [x, y] = [q[i], q[i + 1]]; return x[0] + ((t - x[1]) / Math.max(1e-4, y[1] - x[1])) * (y[0] - x[0]) }
  const o = stretch(b, 1, { secs, at }); return { wav: wav(o.getChannelData(0), o.getChannelData(1)), len: o.duration }
}
