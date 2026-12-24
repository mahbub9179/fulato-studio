/** Makes the Studio's own sound effects and music on the phone, from the same recipes as the PC (fulato_studio/studio_sounds.json):
 *  sfx_gen.py's FFmpeg formulas, and music_gen.py's little orchestra. No samples and no downloads. */
import { convolve } from './dsp'

// ------------------------------------------------------------------ a formula of t, as FFmpeg's aevalsrc reads it
type Fn = (t: number) => number
const FUN: Record<string, (...a: number[]) => number> = {
  sin: Math.sin, exp: Math.exp, floor: Math.floor, min: Math.min, max: Math.max, random: () => Math.random(), sgn: (x) => (x > 0 ? 1 : x < 0 ? -1 : 0),
  lt: (a, b) => (a < b ? 1 : 0), gte: (a, b) => (a >= b ? 1 : 0), mod: (a, b) => a - Math.trunc(a / b) * b,
}
function formula(s: string): Fn {
  const tk = s.match(/\d+\.?\d*(?:e[-+]?\d+)?|\.\d+|[a-zA-Z]+|[-+*/(),]/g) || []
  let i = 0
  const eat = (c: string) => { if (tk[i++] !== c) throw new Error(`Bad sound formula near ${tk[i - 1]}`) }
  const atom = (): Fn => {
    const k = tk[i++]
    if (k === '-') { const f = atom(); return (t) => -f(t) }
    if (k === '+') return atom()
    if (k === '(') { const f = sum(); eat(')'); return f }
    if (k === 't') return (t) => t
    if (k === 'PI') return () => Math.PI
    if (/^[\d.]/.test(k)) { const v = +k; return () => v }
    const f = FUN[k]; if (!f) throw new Error(`Unknown sound function ${k}`)
    eat('('); const a = [sum()]; while (tk[i] === ',') { i++; a.push(sum()) } eat(')')
    const [x, y] = a
    return a.length === 1 ? (t) => f(x(t)) : (t) => f(x(t), y(t))
  }
  const mul = (): Fn => { let f = atom(); while (tk[i] === '*' || tk[i] === '/') { const o = tk[i++], a = f, b = atom(); f = o === '*' ? (t) => a(t) * b(t) : (t) => a(t) / b(t) } return f }
  function sum(): Fn { let f = mul(); while (tk[i] === '+' || tk[i] === '-') { const o = tk[i++], a = f, b = mul(); f = o === '+' ? (t) => a(t) + b(t) : (t) => a(t) - b(t) } return f }
  const f = sum()
  if (i !== tk.length) throw new Error('Bad sound formula')
  return f
}
const SR = 48000
function biquad(x: Float32Array, type: string, f: number, bw: number) {  // FFmpeg's highpass / lowpass (Q 0.707) and bandpass
  const w = (2 * Math.PI * Math.min(f, SR * 0.49)) / SR, c = Math.cos(w), s = Math.sin(w), al = type === 'bandpass' ? s * Math.sinh((Math.LN2 / 2) * bw * (w / s)) : s / (2 * Math.SQRT1_2), a0 = 1 + al
  const [b0, b1, b2] = type === 'lowpass' ? [(1 - c) / 2, 1 - c, (1 - c) / 2] : type === 'highpass' ? [(1 + c) / 2, -(1 + c), (1 + c) / 2] : [al, 0, -al]
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0
  for (let i = 0; i < x.length; i++) { const v = x[i], y = (b0 * v + b1 * x1 + b2 * x2 + 2 * c * y1 - (1 - al) * y2) / a0; x2 = x1; x1 = v; y2 = y1; y1 = y; x[i] = y }
}
function effect(src: string, dur: number): Float32Array {
  const n = Math.max(1, Math.round(dur * SR)), x = new Float32Array(n), e = /^aevalsrc='(.*)':d=/.exec(src)
  if (e) { const f = formula(e[1]); for (let i = 0; i < n; i++) x[i] = f(i / SR) } else {
    const [head, ...chain] = src.split(','), opt = (s: string) => Object.fromEntries(s.split('=').slice(1).join('=').split(':').map((o) => o.split('='))) as Record<string, string>
    const h = opt(head), a = +h.a
    let b0 = 0, b1 = 0, b2 = 0, last = 0
    for (let i = 0; i < n; i++) {
      const w = Math.random() * 2 - 1
      if (h.c === 'pink') { b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913; x[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2 * a } else if (h.c === 'brown') { last = (last + 0.02 * w) / 1.02; x[i] = last * 3.5 * a } else x[i] = w * a
    }
    for (const c of chain) {
      const name = c.slice(0, c.indexOf('=')), o = opt(c)
      if (name === 'volume') { const v = +c.split('=')[1]; for (let i = 0; i < n; i++) x[i] *= v } else if (name === 'tremolo') { const f = +o.f, d = +o.d; for (let i = 0; i < n; i++) x[i] *= 1 - d / 2 + (d / 2) * Math.sin((2 * Math.PI * f * i) / SR) } else if (name === 'afade') {
        const st = +(o.st || 0) * SR, d = Math.max(1, +o.d * SR), out = o.t === 'out'
        for (let i = 0; i < n; i++) { let k = Math.max(0, Math.min(1, (i - st) / d)); if (out) k = 1 - k; x[i] *= o.curve === 'exp' ? (k <= 0 ? 0 : Math.exp(-11.512925 * (1 - k))) : k }
      } else if (name === 'bandpass') biquad(x, name, +o.f, o.width_type === 'h' ? Math.log2((+o.f + +o.w / 2) / Math.max(20, +o.f - +o.w / 2)) : +o.w); else biquad(x, name, +o.f, 0)
    }
  }
  let g = 1
  for (let i = 0; i < n; i++) { const v = Math.abs(x[i]) * g; if (v > 0.9) g = 0.9 / Math.abs(x[i]); else g += (1 - g) * 0.0004; x[i] *= g }  // a limiter
  return x
}

// ------------------------------------------------------------------ music (fulato_studio/music_gen.py)
const MR = 44100, SIN = Float32Array.from({ length: 4097 }, (_, i) => Math.sin((2 * Math.PI * i) / 4096)), sn = (turns: number) => { const p = (turns - Math.floor(turns)) * 4096, i = p | 0; return SIN[i] + (SIN[i + 1] - SIN[i]) * (p - i) }
/** [times the note's pitch, how loud, how fast it fades] */
const TONE: Record<string, [number, number, number][]> = {
  sine: [[1, 1, 0]], saw: [1, 2, 3, 4, 5, 6].map((k) => [k, 0.55 / k, 0]), square: [1, 3, 5, 7].map((k) => [k, 0.7 / k, 0]),
  keys: [[1, 1, 0], [2, 0.35, 6], [3, 0.12, 9]], pluck: [[1, 1, 0], [2, 0.5, 10], [3, 0.25, 16]], bell: [[1, 1, 0], [2.76, 0.4, 3], [5.4, 0.2, 6]],
  pad: [0.997, 1, 1.004].flatMap((d) => [1, 2, 3, 4].map((k) => [d * k, 0.25 / k, 0] as [number, number, number])),
}
type Env = { a?: number; decay?: number; sustain?: number; rel?: number; pan?: number }
const DRUMS: Record<string, string[]> = {
  four: ['K...K...K...K...', '..h...h...h...ho'], pop: ['K.h.S.h.K.hKS.h.', ''], hiphop: ['K..h..K.S..h.K..', ''], halftime: ['K.......S.......', 'h.h.h.h.h.h.h.h.'],
  march: ['K.S.K.S.K.S.KSSS', ''], drive: ['KhhhKhhhKhhhKhho', '....S.......S...'], shuffle: ['K..h.hS..h.hK.hS', ''], soft: ['K.......K.......', '....h.......h...'], none: ['', ''],
}
function music(s: any): [Float32Array, Float32Array] {
  const beat = 60 / s.bpm, bar = beat * 4, bars = Math.max(8, Math.round(42 / bar / 4) * 4), n = Math.floor((bars * bar + 2.5) * MR), L = new Float32Array(n), R = new Float32Array(n)
  const scale = s.minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11], swing = s.swing || 0, prog: number[] = s.prog, pat = DRUMS[s.drums || 'pop'], lead = s.lead || 'keys', arp = s.arp || 'up', bass = s.bass || 'root'
  const add = (at: number, d: Float32Array, g: number, pan = 0) => { const i = Math.floor(at * MR), l = g * (1 - Math.max(0, pan)), r = g * (1 + Math.min(0, pan)); for (let k = 0; k < d.length && i + k < n; k++) { L[i + k] += d[k] * l; R[i + k] += d[k] * r } }
  const made = new Map<string, Float32Array>()  // the same note is played many times
  const note = (at: number, dur: number, midi: number, kind: string, g: number, { a = 0.005, decay = 3, sustain = 0.4, rel = 0.08, pan = 0 }: Env = {}) => {
    const len = Math.floor((dur + rel) * MR), key = [len, midi, kind, a, decay, sustain, rel].join()
    let d = made.get(key)
    if (!d) {
      const f = 440 * 2 ** ((midi - 69) / 12); d = new Float32Array(len)
      for (const [m, v, q] of TONE[kind] || TONE.sine) { const st = (f * m) / MR, fall = Math.exp(-q / MR); let e = v; for (let i = 0; i < len; i++) { d[i] += sn(st * i) * e; e *= fall } }
      const r = Math.min(len, Math.floor(rel * MR)), fall = Math.exp(-decay / MR); let e = 1
      for (let i = 0; i < len; i++) { d[i] *= Math.min(1, i / MR / a) * (sustain + (1 - sustain) * e) * (i >= len - r ? (len - 1 - i) / Math.max(1, r - 1) : 1); e *= fall }
      if (made.size < 160) made.set(key, d)
    }
    add(at, d, g, pan)
  }
  const make = (secs: number, f: (t: number, w: number) => number) => Float32Array.from({ length: Math.floor(secs * MR) }, (_, i) => f(i / MR, Math.random() * 2 - 1)), noise = (d: Float32Array) => { for (let i = d.length - 1; i > 0; i--) d[i] -= d[i - 1]; return d }
  const kick = make(0.45, (t) => Math.sin(2 * Math.PI * (48 * t + (90 / 28) * (1 - Math.exp(-t * 28)))) * Math.exp(-t * 7)), snare = () => make(0.3, (t, w) => w * 0.7 * Math.exp(-t * 16) + 0.5 * Math.sin(2 * Math.PI * 185 * t) * Math.exp(-t * 22))
  const hat = (open: boolean) => { const d = noise(make(open ? 0.25 : 0.06, (_, w) => w)); for (let i = 0; i < d.length; i++) d[i] *= 0.5 * Math.exp((-i / MR) * (open ? 14 : 70)); return d }
  const clap = () => make(0.25, (t, w) => w * 0.5 * [0, 0.011, 0.022].reduce((e, d) => e + (t >= d ? Math.exp(-(t - d) * 60) : 0), 0))
  const deg = (d: number, o = 0) => s.root + 12 * (o + Math.floor(d / 7)) + scale[((d % 7) + 7) % 7]
  for (let b = 0; b < bars; b++) {
    const d0 = prog[b % prog.length], chord = [deg(d0), deg(d0 + 2), deg(d0 + 4), ...(s.sevenths ? [deg(d0 + 6)] : [])], outro = b >= bars - 2, brk = bars >= 16 && (b === bars >> 1 || b === (bars >> 1) + 1), t0 = b * bar
    chord.forEach((m, k) => note(t0, bar, m, s.pad || 'pad', 0.07, { a: 0.25, decay: 0.6, sustain: 0.75, rel: 0.4, pan: (k - 1) * 0.3 }))
    if (b < 2) continue
    if (bass !== 'none' && !brk) {
      const hits: [number, number][] = bass === 'root' ? [[0, 1.8], [2, 1.8]] : bass === 'octave' ? Array.from({ length: 8 }, (_, i) => [i * 0.5, 0.4]) : bass === 'walk' ? [0, 1, 2, 3].map((i) => [i, 0.9]) : [[0, 0.6], [1.5, 0.4], [2, 0.6], [3.5, 0.4]]
      hits.forEach(([bt, ln], i) => note(t0 + bt * beat, ln * beat, chord[0] - 24 + (bass === 'octave' && i % 2 ? 12 : 0) + (bass === 'walk' ? scale[[0, 2, 4, 2][i % 4]] : 0), s.bright_bass ? 'saw' : 'sine', 0.24, { decay: 4, sustain: 0.5, rel: 0.05 }))
    }
    if (arp !== 'off') {
      const seq = arp === 'up' ? [...chord, chord[0] + 12] : arp === 'updown' ? [...chord, ...chord.slice(1).reverse()] : [...chord.slice().reverse(), chord[0] - 12], rate = s.arp_rate || 2
      for (let i = 0; i < 4 * rate; i++) if (!(brk && i % 2)) note(t0 + (i * beat) / rate + (i % 2 ? (swing * beat) / rate : 0), (beat / rate) * 0.9, seq[i % seq.length] + 12, s.arp_sound || 'pluck', 0.09, { decay: 7, sustain: 0.1, rel: 0.05, pan: i % 2 ? 0.35 : -0.35 })
    }
    if (lead !== 'off' && !outro && b >= 4 && (b >> 2) % 2 === 1) {
      const mot: number[] = s.motifs[(b >> 1) % s.motifs.length], rh: number[] = s.rhythm || [0, 1, 2, 3]
      rh.forEach((bt, i) => note(t0 + bt * beat, Math.max(0.2, ((rh[i + 1] ?? 4) - bt) * beat * 0.92), deg(d0 + mot[i % 4], 1 + (s.lead_oct || 0)), lead, 0.13, { a: 0.01, decay: 2.5, sustain: 0.5, rel: 0.12 }))
    }
    if (!brk && !outro) {
      for (let k = 0; k < 16; k++) for (const row of pat) {
        const c = row[k], at = t0 + (k * beat) / 4 + (k % 2 ? (swing * beat) / 4 : 0)
        if (c === 'K') add(at, kick, 0.55); else if (c === 'S') add(at, snare(), 0.25); else if (c === 'h' || c === 'o') add(at, hat(c === 'o'), 0.12, 0.2)
      }
      if (s.clap) for (const bt of [1, 3]) add(t0 + bt * beat, clap(), 0.22)
    }
  }
  const mix = s.reverb ?? 0.25, fade = Math.floor(2.5 * MR), rise = Math.floor(0.02 * MR), top = (d: Float32Array | Float64Array) => { let m = 1e-9; for (const v of d) if (Math.abs(v) > m) m = Math.abs(v); return m }
  for (const d of [L, R]) {
    if (mix > 0) { const ir = make(1.6, (t, w) => (t < 0.012 ? 0 : w * Math.exp(-t * 3.2))), wet = convolve(d, ir, n), k = (mix * top(d)) / top(wet); for (let i = 0; i < n; i++) d[i] += wet[i] * k }
    for (let i = 0; i < fade; i++) d[n - fade + i] *= (1 - i / (fade - 1)) ** 2
    for (let i = 0; i < rise; i++) d[i] *= i / rise
  }
  const m = 1.3 / Math.max(top(L), top(R))
  let e = 0; for (const d of [L, R]) for (let i = 0; i < n; i++) { d[i] = Math.tanh(d[i] * m); e += d[i] * d[i] }
  const g = Math.min(0.89, 0.16 / Math.sqrt(e / (2 * n)))  // about -16 LUFS, as on the PC
  for (const d of [L, R]) for (let i = 0; i < n; i++) d[i] *= g
  return [L, R]
}
self.onmessage = (e: MessageEvent<{ id: number; src?: string; dur?: number; spec?: any }>) => {
  const { id, src, dur, spec } = e.data
  try {
    const ch = spec ? music(spec) : [effect(src!, dur!)]
    ;(self as any).postMessage({ id, rate: spec ? MR : SR, ch }, ch.map((c) => c.buffer))
  } catch (x: any) { (self as any).postMessage({ id, error: String(x?.message || x) }) }
}
