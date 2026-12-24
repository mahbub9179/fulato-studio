/** Sound effects of the Video Studio on a phone, in plain code: the preview runs it live (voiceWorklet.ts) and the export runs the
 *  same code, so both sound the same. The effects are the PC's own recipes (fulato_studio/voice_fx.json, written as ffmpeg filters);
 *  the small filters below do what those ffmpeg filters do. */
import FX from '../../fulato_studio/voice_fx.json'

export type Voice = { fx?: string; ch?: 'left' | 'right' | 'mono'; loud?: boolean; eq?: [number, number, number]; comp?: number; rev?: number; echo?: number; lim?: boolean; vclean?: boolean }
type Buf = Float32Array
type Stage = { run: (l: Buf, r: Buf) => void; late?: number }
const SR = 48000
const DENOISE = 'highpass=f=70,afftdn=nf=-25,acompressor=threshold=-20dB:ratio=3:attack=5:release=80'

/** The recipe of a setting, in the order the PC uses (studio_ai.voice). */
export function recipe(v: Voice, denoise: boolean): string {
  const out: string[] = []
  if (denoise) out.push(DENOISE)
  if (v.fx && (FX as Record<string, string>)[v.fx]) out.push((FX as Record<string, string>)[v.fx])
  if (v.vclean) out.push('highpass=f=80,afftdn=nf=-25,deesser=i=0.4,acompressor=threshold=-22dB:ratio=2.5:attack=8:release=120:makeup=1.5')
  if (v.eq?.some((g) => g)) out.push(`bass=g=${v.eq[0]}:f=250,equalizer=f=1000:t=q:w=1:g=${v.eq[1]},treble=g=${v.eq[2]}:f=5000`)
  if (v.comp) out.push(`acompressor=threshold=${-10 - 20 * v.comp}dB:ratio=${1.5 + 6.5 * v.comp}:attack=10:release=150:makeup=${1 + 3 * v.comp}`)
  if (v.rev) out.push(`aecho=0.9:0.9:23|37|53|71|97|131|173|229:${[0.42, 0.36, 0.31, 0.26, 0.21, 0.17, 0.13, 0.1].map((x) => x * v.rev!).join('|')}`)
  if (v.echo) out.push(`aecho=0.8:0.9:320|640|960:${[0.5, 0.28, 0.14].map((x) => x * v.echo!).join('|')}`)
  return out.join(',')
}
export const hasVoice = (v?: Voice, denoise?: boolean) => !!(denoise || (v && (v.fx || v.ch || v.loud || v.eq?.some((g) => g) || v.comp || v.rev || v.echo || v.lim || v.vclean)))
/** The loudness (LUFS) a setting asks for, or 0. */
export const wantLoud = (v?: Voice, denoise?: boolean) => (denoise ? -16 : v?.loud ? -14 : 0)

const num = (s: string | undefined, d: number) => { const m = /^(-?[\d.]+)(dB)?$/.exec(s || ''); return m ? (m[2] ? 10 ** (+m[1] / 20) : +m[1]) : d }

// ------------------------------------------------------------------ the filters
function biquad(type: 'hp' | 'lp' | 'pk' | 'ls' | 'hs', f: number, q: number, gain = 0): Stage {
  const w = (2 * Math.PI * Math.min(f, SR * 0.49)) / SR, c = Math.cos(w), al = Math.sin(w) / (2 * q), A = 10 ** (gain / 40), sq = 2 * Math.sqrt(A) * al
  const [b0, b1, b2, a0, a1, a2] = type === 'hp' ? [(1 + c) / 2, -(1 + c), (1 + c) / 2, 1 + al, -2 * c, 1 - al]
    : type === 'lp' ? [(1 - c) / 2, 1 - c, (1 - c) / 2, 1 + al, -2 * c, 1 - al]
      : type === 'pk' ? [1 + al * A, -2 * c, 1 - al * A, 1 + al / A, -2 * c, 1 - al / A]
        : type === 'ls' ? [A * (A + 1 - (A - 1) * c + sq), 2 * A * (A - 1 - (A + 1) * c), A * (A + 1 - (A - 1) * c - sq), A + 1 + (A - 1) * c + sq, -2 * (A - 1 + (A + 1) * c), A + 1 + (A - 1) * c - sq]
          : [A * (A + 1 + (A - 1) * c + sq), -2 * A * (A - 1 + (A + 1) * c), A * (A + 1 + (A - 1) * c - sq), A + 1 - (A - 1) * c + sq, 2 * (A - 1 - (A + 1) * c), A + 1 - (A - 1) * c - sq]
  const s = [new Float64Array(2), new Float64Array(2)], one = (x: Buf, z: Float64Array) => {
    for (let i = 0; i < x.length; i++) { const v = x[i], y = (b0 / a0) * v + z[0]; z[0] = (b1 / a0) * v - (a1 / a0) * y + z[1]; z[1] = (b2 / a0) * v - (a2 / a0) * y; x[i] = y }
  }
  return { run: (l, r) => { one(l, s[0]); one(r, s[1]) } }
}
function compressor(th: number, ratio: number, attack: number, release: number, makeup: number): Stage {
  const a = Math.exp(-1 / (SR * attack / 1000)), d = Math.exp(-1 / (SR * release / 1000)); let e = 0
  return { run: (l, r) => {
    for (let i = 0; i < l.length; i++) {
      const p = Math.max(l[i] * l[i], r[i] * r[i]); e = p > e ? a * e + (1 - a) * p : d * e + (1 - d) * p
      const g = (e > th * th ? (Math.sqrt(e) / th) ** (1 / ratio - 1) : 1) * makeup; l[i] *= g; r[i] *= g
    }
  } }
}
/** Peaks above the limit are turned down at once and let go slowly. */
function limiter(lim: number): Stage {
  const d = Math.exp(-1 / (SR * 0.05)); let e = 0
  return { run: (l, r) => { for (let i = 0; i < l.length; i++) { e = Math.max(Math.abs(l[i]), Math.abs(r[i]), e * d); if (e > lim) { l[i] *= lim / e; r[i] *= lim / e } } } }
}
function crusher(bits: number, mix: number): Stage {
  const n = 2 ** (bits - 1), f = (x: Buf) => { for (let i = 0; i < x.length; i++) x[i] += (Math.round(x[i] * n) / n - x[i]) * mix }
  return { run: (l, r) => { f(l); f(r) } }
}
/** A sound line that can be read at any delay (in samples, fractions allowed). */
class Line {
  b: Buf; w = 0; n: number
  constructor(max: number) { this.n = 2 ** Math.ceil(Math.log2(max + 8)); this.b = new Float32Array(this.n) }
  put(v: number) { this.b[this.w & (this.n - 1)] = v; this.w++ }
  /** delay 0 = the sample put last */
  at(d: number) { const p = this.w - 1 - d, i = Math.floor(p), k = p - i, m = this.n - 1; return this.b[i & m] * (1 - k) + this.b[(i + 1) & m] * k }
}
const pair = (max: number) => [new Line(max), new Line(max)] as const
function echo(ig: number, og: number, ms: number[], dec: number[]): Stage {
  const d = ms.map((x) => Math.round((x / 1000) * SR)), [a, b] = pair(Math.max(...d))
  const f = (x: Buf, q: Line) => { for (let i = 0; i < x.length; i++) { q.put(x[i]); let s = x[i] * ig; for (let k = 0; k < d.length; k++) s += q.b[(q.w - 1 - d[k]) & (q.n - 1)] * dec[k]; x[i] = s * og } }
  return { run: (l, r) => { f(l, a); f(r, b) } }
}
/** Delays that swing with a slow wave: vibrato, chorus, flanger. out = dry * x + every swinging copy. */
function swing(dry: number, og: number, v: { d: number; depth: number; f: number; g: number }[]): Stage {
  const [a, b] = pair((Math.max(...v.map((x) => x.d + x.depth)) / 1000) * SR + 4); let t = 0
  return { run: (l, r) => {
    for (let i = 0; i < l.length; i++, t++) {
      a.put(l[i]); b.put(r[i]); let x = l[i] * dry, y = r[i] * dry
      for (const q of v) { const d = ((q.d + (q.depth * (1 + Math.sin((2 * Math.PI * q.f * t) / SR))) / 2) / 1000) * SR; x += a.at(d) * q.g; y += b.at(d) * q.g }
      l[i] = x * og; r[i] = y * og
    }
  } }
}
function phaser(ig: number, og: number, delay: number, decay: number, speed: number): Stage {
  const [a, b] = pair((delay / 1000) * SR + 4); let t = 0
  return { run: (l, r) => { for (let i = 0; i < l.length; i++, t++) { const d = 1 + ((delay / 1000) * SR - 2) * (0.5 + 0.5 * Math.sin((2 * Math.PI * speed * t) / SR)); const x = l[i] * ig + a.at(d) * decay, y = r[i] * ig + b.at(d) * decay; a.put(x); b.put(y); l[i] = x * og; r[i] = y * og } } }
}
function tremolo(f: number, d: number): Stage {
  let t = 0
  return { run: (l, r) => { for (let i = 0; i < l.length; i++, t++) { const g = 1 - d * (0.5 - 0.5 * Math.cos((2 * Math.PI * f * t) / SR)); l[i] *= g; r[i] *= g } } }
}
/** Holds every sample as long as a low sample rate would. */
function hold(rate: number): Stage {
  let k = 1, x = 0, y = 0
  return { run: (l, r) => { for (let i = 0; i < l.length; i++) { k += rate / SR; if (k >= 1) { k -= 1; x = l[i]; y = r[i] } l[i] = x; r[i] = y } } }
}
function deesser(amount: number): Stage {
  const hp = biquad('hp', 5500, 0.707), d = Math.exp(-1 / (SR * 0.01)); let e = 0, all = 0, hl = new Float32Array(0), hr = hl
  return { run: (l, r) => {
    if (hl.length !== l.length) { hl = new Float32Array(l.length); hr = new Float32Array(l.length) }
    hl.set(l); hr.set(r); hp.run(hl, hr)
    for (let i = 0; i < l.length; i++) {
      e = Math.max(Math.abs(hl[i]), Math.abs(hr[i]), e * d); all = Math.max(Math.abs(l[i]), Math.abs(r[i]), all * d)
      const g = Math.max(0, Math.min(1, (e / (all + 1e-6) - 0.35) * 3)) * Math.min(1, amount * 1.6); l[i] -= hl[i] * g; r[i] -= hr[i] * g
    }
  } }
}
/** A higher or lower voice at the same speed: reads the sound faster or slower, and jumps back (or ahead) by whole waves of the voice. */
function pitch(ratio: number): Stage {
  const [a, b] = pair(8192), F = 384, LO = F * Math.max(1, ratio) + 8, HI = LO + 1500, C = 480
  let d = ratio > 1 ? HI : LO + 700, old = 0, fade = 0
  const jump = () => {
    const back = ratio > 1; let best = 0, top = -Infinity
    for (let j = 640; j <= 1440; j += 4) {
      const q = back ? d + j : d - j
      if (q < 0) continue
      let s = 0, e = 1e-9
      for (let i = 0; i < C; i += 4) { const x = a.b[Math.floor(a.w - 1 - d - i) & (a.n - 1)], y = a.b[Math.floor(a.w - 1 - q - i) & (a.n - 1)]; s += x * y; e += y * y }
      const v = s / Math.sqrt(e)
      if (v > top) { top = v; best = j }
    }
    old = d; d = back ? d + best : Math.max(LO - F, d - best); fade = F
  }
  return { late: LO + 700, run: (l, r) => {
    for (let i = 0; i < l.length; i++) {
      a.put(l[i]); b.put(r[i]); d += 1 - ratio
      if (fade) old += 1 - ratio
      else if (ratio > 1 ? d < LO : d > HI) jump()
      if (fade) { const k = fade / F; l[i] = a.at(d) * (1 - k) + a.at(Math.max(0, old)) * k; r[i] = b.at(d) * (1 - k) + b.at(Math.max(0, old)) * k; fade-- } else { l[i] = a.at(d); r[i] = b.at(d) }
    }
  } }
}
function fft(re: Float64Array, im: Float64Array, inv: boolean) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t } }
  for (let len = 2; len <= n; len <<= 1) {
    const g = ((inv ? 2 : -2) * Math.PI) / len, wr = Math.cos(g), wi = Math.sin(g)
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0
      for (let k = 0; k < len / 2; k++) {
        const p = i + k, q = p + len / 2, x = re[q] * cr - im[q] * ci, y = re[q] * ci + im[q] * cr
        re[q] = re[p] - x; im[q] = im[p] - y; re[p] += x; im[p] += y
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t
      }
    }
  }
  if (inv) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n }
}
/** Works on the notes inside short pieces of sound: robot (every wave starts together), whisper (no order at all) and noise removal
 *  (what is always there is background, and is turned down). Left and right go through one transform. */
function spectral(mode: 'robot' | 'whisper' | 'clean'): Stage {
  const N = mode === 'clean' ? 1024 : 512, H = N / 4, win = Float64Array.from({ length: N }, (_, i) => Math.sqrt(0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N)))
  const il = new Float32Array(N), ir = new Float32Array(N), ol = new Float32Array(N), or = new Float32Array(N), re = new Float64Array(N), im = new Float64Array(N), hop = Array.from({ length: 2 }, () => new Float32Array(H))
  const B = N / 2 + 1, sm = new Float64Array(B), low = new Float64Array(B).fill(1e9), next = new Float64Array(B).fill(1e9), gain = new Float64Array(B).fill(1), raw = new Float64Array(B)
  let k = 0, frames = 0
  const piece = () => {
    for (let i = 0; i < N; i++) { re[i] = il[i] * win[i]; im[i] = ir[i] * win[i] }
    fft(re, im, false)
    if (mode === 'clean') {
      if (frames && frames % 140 === 0) { low.set(next); next.fill(1e9) }  // the quietest level of the last seconds
      for (let q = 0; q < B; q++) {
        const m = (N - q) % N, p = re[q] ** 2 + im[q] ** 2 + re[m] ** 2 + im[m] ** 2
        sm[q] = frames ? 0.8 * sm[q] + 0.2 * p : p
        if (sm[q] < low[q]) low[q] = sm[q]
        if (sm[q] < next[q]) next[q] = sm[q]
        raw[q] = Math.max(0.2, 1 - Math.sqrt((3.2 * low[q]) / (sm[q] * 0.6 + p * 0.4 + 1e-12)))
      }
      for (let q = 0; q < B; q++) {
        const g = (raw[Math.max(0, q - 1)] + 2 * raw[q] + raw[Math.min(B - 1, q + 1)]) / 4, m = (N - q) % N
        gain[q] += (g - gain[q]) * (g > gain[q] ? 0.7 : 0.35); re[q] *= gain[q]; im[q] *= gain[q]; if (m !== q) { re[m] *= gain[q]; im[m] *= gain[q] }
      }
    } else for (let q = 0; q < B; q++) {
      const m = (N - q) % N, lr = (re[q] + re[m]) / 2, li = (im[q] - im[m]) / 2, rr = (im[q] + im[m]) / 2, ri = (re[m] - re[q]) / 2
      const L = Math.hypot(lr, li), R = Math.hypot(rr, ri), t = mode === 'robot' || m === q ? 0 : Math.random() * 2 * Math.PI, c = Math.cos(t), s = Math.sin(t)
      re[q] = L * c - R * s; im[q] = L * s + R * c; if (m !== q) { re[m] = L * c + R * s; im[m] = -L * s + R * c }
    }
    fft(re, im, true); frames++
    for (let i = 0; i < N; i++) { ol[i] += (re[i] * win[i]) / 2; or[i] += (im[i] * win[i]) / 2 }
    hop[0].set(ol.subarray(0, H)); hop[1].set(or.subarray(0, H))
    ol.copyWithin(0, H); or.copyWithin(0, H); ol.fill(0, N - H); or.fill(0, N - H); il.copyWithin(0, H); ir.copyWithin(0, H)
  }
  return { late: N, run: (l, r) => { for (let i = 0; i < l.length; i++) { il[N - H + k] = l[i]; ir[N - H + k] = r[i]; l[i] = hop[0][k]; r[i] = hop[1][k]; if (++k === H) { k = 0; piece() } } } }
}
const volume = (g: number): Stage => ({ run: (l, r) => { for (let i = 0; i < l.length; i++) { l[i] *= g; r[i] *= g } } })

/** Reads a recipe written as ffmpeg filters. */
function stages(text: string): Stage[] {
  const out: Stage[] = []
  for (const part of text.match(/(?:[^,']|'[^']*')+/g) || []) {
    const eq = part.indexOf('='), name = eq < 0 ? part : part.slice(0, eq), rest = eq < 0 ? '' : part.slice(eq + 1), pos: string[] = [], o: Record<string, string> = {}
    for (const a of rest.match(/(?:[^:']|'[^']*')+/g) || []) { const m = /^(\w+)=(.*)$/.exec(a); if (m) o[m[1]] = m[2]; else pos.push(a) }
    const n = (k: string, d: number) => num(o[k], d), list = (s: string) => s.split('|').map(Number)
    if (name === 'highpass') out.push(biquad('hp', n('f', 100), 0.707))
    else if (name === 'lowpass') out.push(biquad('lp', n('f', 8000), 0.707))
    else if (name === 'equalizer') out.push(biquad('pk', n('f', 1000), n('w', 1), n('g', 0)))
    else if (name === 'bass') out.push(biquad('ls', n('f', 100), 0.6, n('g', 0)))
    else if (name === 'treble') out.push(biquad('hs', n('f', 3000), 0.6, n('g', 0)))
    else if (name === 'acompressor') out.push(compressor(n('threshold', 0.125), n('ratio', 2), n('attack', 20), n('release', 250), n('makeup', 1)))
    else if (name === 'alimiter') out.push(limiter(n('limit', 1)))
    else if (name === 'acrusher') out.push(crusher(n('bits', 8), n('mix', 0.5)))
    else if (name === 'volume') out.push(volume(num(pos[0], 1)))
    else if (name === 'aecho') out.push(echo(+pos[0], +pos[1], list(pos[2]), list(pos[3])))
    else if (name === 'vibrato') out.push(swing(0, 1, [{ d: 0.05, depth: 5 * n('d', 0.5), f: n('f', 5), g: 1 }]))
    else if (name === 'tremolo') out.push(tremolo(n('f', 5), n('d', 0.5)))
    else if (name === 'chorus') { const [d, g, f, dp] = pos.slice(2).map(list); out.push(swing(+pos[0], +pos[1], d.map((x, i) => ({ d: x, depth: dp[i], f: f[i], g: g[i] })))) }
    else if (name === 'flanger') out.push(swing(0.58, 1, [{ d: n('delay', 0) + 0.1, depth: n('depth', 2), f: n('speed', 0.5), g: 0.42 }]))
    else if (name === 'aphaser') out.push(phaser(n('in_gain', 0.4), n('out_gain', 0.74), n('delay', 3), n('decay', 0.4), n('speed', 0.5)))
    else if (name === 'deesser') out.push(deesser(n('i', 0.4)))
    else if (name === 'afftdn') out.push(spectral('clean'))
    else if (name === 'afftfilt') out.push(spectral(/random/.test(rest) ? 'whisper' : 'robot'))
    else if (name === 'asetrate') out.push(pitch(+pos[0] / SR))
    else if (name === 'aresample') { if (+pos[0] < SR) out.push(hold(+pos[0])) } else if (name !== 'atempo') throw new Error(`Unknown sound filter ${name}`)
  }
  return out
}

/** One sound going through a setting. Keep it for the whole sound: echoes and levels carry on from one piece to the next. */
export class VoiceDsp {
  private s: Stage[]; private ch; private lim: Stage | null; private peak: Stage | null
  /** How many samples later the changed sound comes out. */
  late: number
  constructor(v: Voice, denoise: boolean, public gain = 1) {
    this.s = stages(recipe(v, denoise)); this.ch = v.ch; this.late = Math.round(this.s.reduce((n, x) => n + (x.late || 0), 0))
    this.peak = wantLoud(v, denoise) ? limiter(0.84) : null; this.lim = v.lim ? limiter(0.75) : null
  }
  run(l: Buf, r: Buf) {
    if (this.ch === 'left') r.set(l)
    else if (this.ch === 'right') l.set(r)
    else if (this.ch === 'mono') for (let i = 0; i < l.length; i++) l[i] = r[i] = (l[i] + r[i]) / 2
    for (const s of this.s) s.run(l, r)
    if (this.gain !== 1) for (let i = 0; i < l.length; i++) { l[i] *= this.gain; r[i] *= this.gain }
    this.peak?.run(l, r); this.lim?.run(l, r)
  }
}
