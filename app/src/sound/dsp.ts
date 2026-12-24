/** The sound engine: one piece of maths for the live preview (AudioWorklet), the PC's export (Node) and the phone. Stereo, any block size. */
import type { Band, Fx, Mix, Pt, Strip } from './types'

type A = Float32Array
export const db = (x: number) => 10 ** (x / 20), toDb = (x: number) => 20 * Math.log10(Math.max(1e-9, x))
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v)

export class Biquad {
  b0 = 1; b1 = 0; b2 = 0; a1 = 0; a2 = 0; x = new Float64Array(4)
  set(t: Band['t'] | 'bp', f: number, g: number, q: number, sr: number) {
    const w = 2 * Math.PI * clamp(f, 5, sr * 0.49) / sr, c = Math.cos(w), s = Math.sin(w), al = s / (2 * Math.max(0.05, q)), A = 10 ** (g / 40), r = 2 * Math.sqrt(A) * al
    let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0
    if (t === 'pk') { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A }
    else if (t === 'ls') { b0 = A * (A + 1 - (A - 1) * c + r); b1 = 2 * A * (A - 1 - (A + 1) * c); b2 = A * (A + 1 - (A - 1) * c - r); a0 = A + 1 + (A - 1) * c + r; a1 = -2 * (A - 1 + (A + 1) * c); a2 = A + 1 + (A - 1) * c - r }
    else if (t === 'hs') { b0 = A * (A + 1 + (A - 1) * c + r); b1 = -2 * A * (A - 1 + (A + 1) * c); b2 = A * (A + 1 + (A - 1) * c - r); a0 = A + 1 - (A - 1) * c + r; a1 = 2 * (A - 1 - (A + 1) * c); a2 = A + 1 - (A - 1) * c - r }
    else {
      a0 = 1 + al; a1 = -2 * c; a2 = 1 - al
      if (t === 'lp') { b0 = b2 = (1 - c) / 2; b1 = 1 - c } else if (t === 'hp') { b0 = b2 = (1 + c) / 2; b1 = -(1 + c) } else if (t === 'no') { b0 = b2 = 1; b1 = -2 * c } else { b0 = al; b1 = 0; b2 = -al }
    }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0; return this
  }
  tick(v: number, ch: 0 | 1) { const x = this.x, k = ch * 2, y = this.b0 * v + x[k]; x[k] = this.b1 * v - this.a1 * y + x[k + 1]; x[k + 1] = this.b2 * v - this.a2 * y; return y }
  run(b: A, n: number, ch: 0 | 1) { for (let i = 0; i < n; i++) b[i] = this.tick(b[i], ch); const k = ch * 2; if (Math.abs(this.x[k]) < 1e-18) this.x[k] = this.x[k + 1] = 0 }
  /** level in dB at a frequency (for drawing the curve) */
  at(f: number, sr: number) { const w = 2 * Math.PI * f / sr, c = Math.cos(w), s = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w), nr = this.b0 + this.b1 * c + this.b2 * c2, ni = -this.b1 * s - this.b2 * s2, dr = 1 + this.a1 * c + this.a2 * c2, di = -this.a1 * s - this.a2 * s2; return 10 * Math.log10(Math.max(1e-12, (nr * nr + ni * ni) / (dr * dr + di * di))) }
}
class Line { b: A; i = 0; m: number; constructor(n: number) { let k = 1; while (k < n + 4) k <<= 1; this.b = new Float32Array(k); this.m = k - 1 } put(v: number) { this.b[this.i = (this.i + 1) & this.m] = v } get(d: number) { return this.b[(this.i - d) & this.m] } at(d: number) { const k = Math.floor(d), f = d - k; return this.b[(this.i - k) & this.m] * (1 - f) + this.b[(this.i - k - 1) & this.m] * f } }
const co = (ms: number, sr: number) => Math.exp(-1 / (Math.max(0.05, ms) * 0.001 * sr))

export interface Proc { set(p: Record<string, number>): void; run(l: A, r: A, n: number): void; gr?: number }
class Reverb implements Proc {
  static C = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617]; static P = [556, 441, 341, 225]
  c: { b: A; i: number; s: number }[][]; a: { b: A; i: number }[][]; pre: Line; d = 0; fb = 0.8; dm = 0.4; w = 1
  constructor(private sr: number) { const k = sr / 44100, mk = (n: number) => ({ b: new Float32Array(Math.round(n * k)), i: 0, s: 0 }); this.c = [0, 23].map((o) => Reverb.C.map((n) => mk(n + o))); this.a = [0, 23].map((o) => Reverb.P.map((n) => mk(n + o))); this.pre = new Line(sr * 0.21) }
  set(p: Record<string, number>) { this.fb = 0.7 + p.size * 0.28; this.dm = p.damp * 0.4; this.d = Math.round(p.pre * 0.001 * this.sr); this.w = p.wid }
  run(l: A, r: A, n: number) {
    for (let i = 0; i < n; i++) {
      this.pre.put((l[i] + r[i]) * 0.015); const x = this.pre.get(this.d); let o0 = 0, o1 = 0
      for (let ch = 0; ch < 2; ch++) { let y = 0; for (const c of this.c[ch]) { const v = c.b[c.i]; c.s = v * (1 - this.dm) + c.s * this.dm + 1e-20; c.b[c.i] = x + c.s * this.fb; if (++c.i >= c.b.length) c.i = 0; y += v } for (const c of this.a[ch]) { const v = c.b[c.i]; c.b[c.i] = y + v * 0.5; if (++c.i >= c.b.length) c.i = 0; y = v - y } if (ch) o1 = y; else o0 = y }
      const a = (1 + this.w) / 2, b = (1 - this.w) / 2; l[i] = (o0 * a + o1 * b) * 3; r[i] = (o1 * a + o0 * b) * 3
    }
  }
}
class Delay implements Proc {
  a: Line; b: Line; d = 1000; t = 1000; fb = 0; pp = 0; f = new Biquad()
  constructor(private sr: number) { this.a = new Line(sr * 2.05); this.b = new Line(sr * 2.05) }
  set(p: Record<string, number>) { this.t = p.ms * 0.001 * this.sr; this.fb = p.fb; this.pp = p.pp; this.f.set('lp', p.hi, 0, 0.71, this.sr) }
  run(l: A, r: A, n: number) { for (let i = 0; i < n; i++) { this.d += (this.t - this.d) * 0.0008; const x = this.f.tick(this.a.at(this.d), 0), y = this.f.tick(this.b.at(this.d), 1), m = (l[i] + r[i]) * 0.5, pp = this.pp; this.a.put(l[i] * (1 - pp) + m * pp + (x * (1 - pp) + y * pp) * this.fb); this.b.put(r[i] * (1 - pp) + (y * (1 - pp)) * this.fb + x * pp); l[i] = x; r[i] = y } }
}
class Echo implements Proc {
  a: Line; b: Line; d = 1; k = 1; g = 0.5; constructor(private sr: number) { this.a = new Line(sr * 12.1); this.b = new Line(sr * 12.1) }
  set(p: Record<string, number>) { this.d = Math.round(p.ms * 0.001 * this.sr); this.k = Math.round(p.n); this.g = p.fall }
  run(l: A, r: A, n: number) { for (let i = 0; i < n; i++) { this.a.put(l[i]); this.b.put(r[i]); let x = 0, y = 0, g = this.g; for (let j = 1; j <= this.k; j++) { x += this.a.get(this.d * j) * g; y += this.b.get(this.d * j) * g; g *= this.g } l[i] = x; r[i] = y } }
}
/** Chorus and flanger: moving delay lines. */
class Mod implements Proc {
  a: Line; b: Line; ph = 0; r = 1; d = 0.5; ms = 18; fb = 0; lx = 0; ly = 0
  constructor(private sr: number, private fl: boolean) { this.a = new Line(sr * 0.09); this.b = new Line(sr * 0.09) }
  set(p: Record<string, number>) { this.r = p.r; this.d = p.d; this.ms = this.fl ? 3.2 : p.ms; this.fb = this.fl ? p.fb : 0 }
  run(l: A, r: A, n: number) {
    const k = this.sr / 1000, w = (2 * Math.PI * this.r) / this.sr, dep = this.fl ? this.ms * 0.92 * this.d : this.ms * 0.45 * this.d
    for (let i = 0; i < n; i++) { this.ph += w; if (this.ph > 6.283185) this.ph -= 6.283185; this.a.put(l[i] + this.lx * this.fb); this.b.put(r[i] + this.ly * this.fb)
      const p = this.ph, x = this.fl ? this.a.at((this.ms + dep * Math.sin(p)) * k) : (this.a.at((this.ms + dep * Math.sin(p)) * k) + this.a.at((this.ms * 1.3 + dep * Math.sin(p * 1 + 2.1)) * k)) * 0.7, y = this.fl ? this.b.at((this.ms + dep * Math.sin(p + 1.57)) * k) : (this.b.at((this.ms + dep * Math.sin(p + 1.57)) * k) + this.b.at((this.ms * 1.3 + dep * Math.sin(p + 3.9)) * k)) * 0.7
      this.lx = l[i] = x; this.ly = r[i] = y }
  }
}
class Phaser implements Proc {
  s = new Float64Array(12); ph = 0; r = 1; d = 1; fb = 0; lx = 0; ly = 0; constructor(private sr: number) {}
  set(p: Record<string, number>) { this.r = p.r; this.d = p.d; this.fb = p.fb }
  run(l: A, r: A, n: number) { const w = (2 * Math.PI * this.r) / this.sr; for (let i = 0; i < n; i++) { this.ph = (this.ph + w) % 6.283185; for (let ch = 0; ch < 2; ch++) { const f = 350 * 2 ** ((Math.sin(this.ph + ch * 0.8) * 0.5 + 0.5) * 4 * this.d), t = Math.tan(Math.PI * Math.min(0.45, f / this.sr)), a = (t - 1) / (t + 1); let v = (ch ? r[i] + this.ly * this.fb : l[i] + this.lx * this.fb); const dry = v; for (let j = 0; j < 6; j++) { const k = ch * 6 + j, y = a * v + this.s[k]; this.s[k] = v - a * y + 1e-20; v = y } if (ch) { this.ly = v; r[i] = (dry + v) * 0.5 } else { this.lx = v; l[i] = (dry + v) * 0.5 } } } }
}
class Trem implements Proc {
  ph = 0; r = 5; d = 0.5; st = 0; constructor(private sr: number, private pan: boolean) {}
  set(p: Record<string, number>) { this.r = p.r; this.d = p.d; this.st = p.st || 0 }
  run(l: A, r: A, n: number) { const w = (2 * Math.PI * this.r) / this.sr; for (let i = 0; i < n; i++) { this.ph = (this.ph + w) % 6.283185; if (this.pan) { const a = (Math.sin(this.ph) * this.d + 1) * 0.785398, m = l[i], q = r[i]; l[i] = m * Math.min(1, Math.cos(a) * 1.41421); r[i] = q * Math.min(1, Math.sin(a) * 1.41421) } else { l[i] *= 1 - this.d * (0.5 + 0.5 * Math.sin(this.ph)); r[i] *= 1 - this.d * (0.5 + 0.5 * Math.sin(this.ph + this.st * Math.PI)) } } }
}
class Pitch implements Proc {
  a: Line; b: Line; p = 0; k = 1; W: number; constructor(sr: number) { this.W = Math.round(sr * 0.045); this.a = new Line(this.W * 2); this.b = new Line(this.W * 2) }
  set(p: Record<string, number>) { this.k = 2 ** ((p.st + p.fine / 100) / 12) }
  run(l: A, r: A, n: number) { const W = this.W; for (let i = 0; i < n; i++) { this.a.put(l[i]); this.b.put(r[i]); this.p += (1 - this.k) / W; this.p -= Math.floor(this.p); const q = (this.p + 0.5) % 1, g = Math.sin(Math.PI * this.p) ** 2, h = 1 - g; l[i] = this.a.at(this.p * W + 1) * g + this.a.at(q * W + 1) * h; r[i] = this.b.at(this.p * W + 1) * g + this.b.at(q * W + 1) * h } }
}
class Dist implements Proc {
  f = new Biquad(); dr = 1; h = 0; g = 1; dc = new Biquad(); constructor(private sr: number) { this.dc.set('hp', 15, 0, 0.71, sr) }
  set(p: Record<string, number>) { this.dr = db(p.dr); this.h = p.hard; this.g = db(p.g); this.f.set('lp', p.hi, 0, 0.71, this.sr) }
  one(v: number, ch: 0 | 1) { const x = v * this.dr, s = Math.tanh(x), c = clamp(x, -1, 1); return this.f.tick(this.dc.tick(s + (c - s) * this.h, ch), ch) * this.g }
  run(l: A, r: A, n: number) { for (let i = 0; i < n; i++) { l[i] = this.one(l[i], 0); r[i] = this.one(r[i], 1) } }
}
class Crush implements Proc { q = 256; s = 1; c = 0; x = 0; y = 0; set(p: Record<string, number>) { this.q = 2 ** (Math.round(p.b) - 1); this.s = Math.round(p.s) } run(l: A, r: A, n: number) { for (let i = 0; i < n; i++) { if (this.c++ % this.s === 0) { this.x = Math.round(l[i] * this.q) / this.q; this.y = Math.round(r[i] * this.q) / this.q } l[i] = this.x; r[i] = this.y } } }
class Phone implements Proc { a = [new Biquad(), new Biquad(), new Biquad(), new Biquad()]; g = 1; constructor(private sr: number) {} set(p: Record<string, number>) { this.a[0].set('hp', p.lo, 0, 0.71, this.sr); this.a[1].set('hp', p.lo, 0, 1, this.sr); this.a[2].set('lp', p.hi, 0, 0.71, this.sr); this.a[3].set('lp', p.hi, 0, 1, this.sr); this.g = db(p.dr) } run(l: A, r: A, n: number) { for (let i = 0; i < n; i++) { let v = (l[i] + r[i]) * 0.5; for (const f of this.a) v = f.tick(v, 0); l[i] = r[i] = Math.tanh(v * this.g) / Math.max(1, this.g * 0.6) } } }
class Width implements Proc { w = 1; set(p: Record<string, number>) { this.w = p.w } run(l: A, r: A, n: number) { for (let i = 0; i < n; i++) { const m = (l[i] + r[i]) * 0.5, s = (l[i] - r[i]) * 0.5 * this.w; l[i] = m + s; r[i] = m - s } } }
class Excite implements Proc { f = new Biquad(); g = new Biquad(); a = 0; constructor(private sr: number) {} set(p: Record<string, number>) { this.f.set('hp', p.f, 0, 0.71, this.sr); this.g.set('hp', p.f, 0, 0.71, this.sr); this.a = p.a } run(l: A, r: A, n: number) { for (let i = 0; i < n; i++) for (let c = 0 as 0 | 1; ; c = 1) { const b = c ? r : l, h = this.f.tick(b[i], c); b[i] += this.g.tick(Math.tanh(h * 6) * 0.5 + h * Math.abs(h) * 2, c) * this.a; if (c) break } } }
class Deess implements Proc {
  h = [new Biquad(), new Biquad()]; w = [new Biquad(), new Biquad()]; e = 0; th = -30; m = 9; gr = 0; constructor(private sr: number) {}
  set(p: Record<string, number>) { for (const q of this.h) q.set('hp', p.f, 0, Math.SQRT1_2, this.sr); for (const q of this.w) q.set('lp', p.f, 0, Math.SQRT1_2, this.sr); this.th = p.th; this.m = p.ra }
  hi(v: number, c: 0 | 1) { return this.h[1].tick(this.h[0].tick(v, c), c) }
  lo(v: number, c: 0 | 1) { return this.w[1].tick(this.w[0].tick(v, c), c) }
  run(l: A, r: A, n: number) { const at = co(0.8, this.sr), re = co(60, this.sr); let g = 0; for (let i = 0; i < n; i++) { const a = this.hi(l[i], 0), b = this.hi(r[i], 1), v = Math.max(Math.abs(a), Math.abs(b)); this.e = v > this.e ? v + (this.e - v) * at : v + (this.e - v) * re; g = clamp((toDb(this.e) - this.th) * 0.8, 0, this.m); const k = db(-g); l[i] = this.lo(l[i], 0) + a * k; r[i] = this.lo(r[i], 1) + b * k } this.gr = -g }
}
class Dehum implements Proc { l: Biquad[] = []; a = 1; constructor(private sr: number) {} set(p: Record<string, number>) { this.a = p.a; const n = Math.round(p.n); while (this.l.length < n) this.l.push(new Biquad()); this.l.length = n; this.l.forEach((q, i) => q.set('no', p.f * (i + 1), 0, p.q, this.sr)) } run(l: A, r: A, n: number) { const a = this.a; for (const q of this.l) for (let i = 0; i < n; i++) { l[i] += (q.tick(l[i], 0) - l[i]) * a; r[i] += (q.tick(r[i], 1) - r[i]) * a } } }
class Level implements Proc {
  ms = 0; g = 0; t = -20; up = 10; dn = 10; sp = 400; fl = -52; gr = 0; constructor(private sr: number) {} set(p: Record<string, number>) { this.t = p.t; this.up = p.max; this.dn = p.cut; this.sp = p.sp; this.fl = p.fl }
  run(l: A, r: A, n: number) { const k = co(this.sp * 0.5, this.sr), s = co(this.sp, this.sr); for (let i = 0; i < n; i++) { const e = (l[i] * l[i] + r[i] * r[i]) * 0.5; this.ms = e + (this.ms - e) * k; const L = 10 * Math.log10(this.ms + 1e-12); if (L > this.fl) { const w = clamp(this.t - L, -this.dn, this.up); this.g = w + (this.g - w) * s } const q = db(this.g); l[i] *= q; r[i] *= q } this.gr = this.g }
}
class Osc implements Proc {
  w = 0; f = 1000; g = 0.1; ph = 0; b = new Float64Array(8); s = 22222; constructor(private sr: number) {} set(p: Record<string, number>) { this.w = Math.round(p.w); this.f = p.f; this.g = db(p.g) }
  rnd() { this.s = (Math.imul(this.s, 1664525) + 1013904223) | 0; return this.s / 2147483648 }
  run(l: A, r: A, n: number) { for (let i = 0; i < n; i++) { this.ph += this.f / this.sr; this.ph -= Math.floor(this.ph); const p = this.ph; let v = 0; if (this.w === 0) v = Math.sin(p * 6.2831853); else if (this.w === 1) v = p < 0.5 ? 1 : -1; else if (this.w === 2) v = p * 2 - 1; else if (this.w === 3) v = 1 - Math.abs(p * 4 - 2); else { const x = this.rnd(), b = this.b; if (this.w === 4) v = x; else if (this.w === 5) { b[0] = 0.99765 * b[0] + x * 0.099046; b[1] = 0.963 * b[1] + x * 0.2965164; b[2] = 0.57 * b[2] + x * 1.0526913; v = (b[0] + b[1] + b[2] + x * 0.1848) * 0.2 } else { b[3] = (b[3] + 0.02 * x) / 1.02; v = b[3] * 3.5 } } l[i] = r[i] = v * this.g } }
}
/** Complex FFT, n a power of two. */
export class Fft {
  c: Float64Array; s: Float64Array; rev: Uint32Array; constructor(public n: number) { this.c = new Float64Array(n / 2); this.s = new Float64Array(n / 2); for (let i = 0; i < n / 2; i++) { this.c[i] = Math.cos((2 * Math.PI * i) / n); this.s[i] = -Math.sin((2 * Math.PI * i) / n) } this.rev = new Uint32Array(n); const b = Math.log2(n); for (let i = 0; i < n; i++) { let r = 0; for (let j = 0; j < b; j++) r |= ((i >> j) & 1) << (b - 1 - j); this.rev[i] = r } }
  go(re: Float64Array, im: Float64Array, inv = false) { const n = this.n; for (let i = 0; i < n; i++) { const j = this.rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t } } for (let h = 1; h < n; h <<= 1) { const st = n / (h * 2); for (let i = 0; i < n; i += h * 2) for (let j = 0; j < h; j++) { const c = this.c[j * st], s = inv ? -this.s[j * st] : this.s[j * st], a = i + j, b = a + h, x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c; re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y } } if (inv) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n } }
}
/** Steady noise is followed per frequency (its lowest level over about a second) and turned down where nothing louder plays. */
class Denoise implements Proc {
  static N = 1024; f = new Fft(1024); win = new Float64Array(1024); i = new Float64Array(2048); o = new Float64Array(2048); p = 0; h = 0; re = new Float64Array(1024); im = new Float64Array(1024)
  lo = new Float64Array(513).fill(1e9); nx = new Float64Array(513).fill(1e9); sm = new Float64Array(513); g = new Float64Array(513).fill(1); c = 0; a = 16; s = 1.6
  constructor() { for (let k = 0; k < 1024; k++) this.win[k] = Math.sqrt(0.5 - 0.5 * Math.cos((2 * Math.PI * k) / 1024)) }
  set(p: Record<string, number>) { this.a = p.a; this.s = p.s }
  frame() {
    // left and right are carried together as one complex signal, with a common gain
    const N = 1024, { re, im } = this; for (let k = 0; k < N; k++) { const j = ((this.p + k) % N) * 2; re[k] = this.i[j] * this.win[k]; im[k] = this.i[j + 1] * this.win[k] } this.f.go(re, im)
    const min = db(-this.a); this.c++
    for (let k = 0; k <= 512; k++) { const m = (N - k) % N, e = re[k] * re[k] + im[k] * im[k] + re[m] * re[m] + im[m] * im[m]; this.sm[k] = this.sm[k] * 0.86 + e * 0.14; if (this.sm[k] < this.nx[k]) this.nx[k] = this.sm[k]; if (this.sm[k] < this.lo[k]) this.lo[k] = this.sm[k]; const no = this.lo[k] * 2.6 * this.s * this.s, z = e * 0.4 + this.sm[k] * 0.6, w = z > no ? Math.sqrt(1 - no / z) : 0, t = Math.max(min, w); this.g[k] += (t - this.g[k]) * (t > this.g[k] ? 0.6 : 0.18) }
    if (this.c % 220 === 0) { for (let k = 0; k <= 512; k++) { this.lo[k] = Math.max(this.nx[k], 1e-12); this.nx[k] = 1e9 } }
    for (let k = 0; k <= 512; k++) { const g = (this.g[Math.max(0, k - 1)] + this.g[k] * 2 + this.g[Math.min(512, k + 1)]) / 4, m = (N - k) % N; re[k] *= g; im[k] *= g; if (m !== k) { re[m] *= g; im[m] *= g } }
    this.f.go(re, im, true); for (let k = 0; k < N; k++) { const j = ((this.p + k) % N) * 2; this.o[j] += re[k] * this.win[k] * 0.5; this.o[j + 1] += im[k] * this.win[k] * 0.5 }
  }
  run(l: A, r: A, n: number) { for (let i = 0; i < n; i++) { const j = this.p * 2; this.i[j] = l[i]; this.i[j + 1] = r[i]; l[i] = this.o[j]; r[i] = this.o[j + 1]; this.o[j] = this.o[j + 1] = 0; this.p = (this.p + 1) % 1024; if (++this.h === 256) { this.h = 0; this.frame() } } }
}
/** The echo of a room is the sound of a moment ago, fading at the speed of the room: a frequency that only does that is turned down, one that holds or grows passes. */
class Dereverb extends Denoise {
  d = 0.5; q: Float64Array[] = []; k = 0; e2 = new Float64Array(513); mn = 0.1; am = 0.7; dl = 8; constructor(private sr: number) { super() }
  set(p: Record<string, number>) { this.am = p.a * 1.5; this.mn = db(-p.m); this.dl = Math.max(2, Math.round((0.045 * this.sr) / 256)); this.d = 10 ** ((-6 * this.dl * 256) / this.sr / Math.max(0.1, p.t)); while (this.q.length < 24) this.q.push(new Float64Array(513)) }
  frame() {
    const N = 1024, { re, im } = this; for (let k = 0; k < N; k++) { const j = ((this.p + k) % N) * 2; re[k] = this.i[j] * this.win[k]; im[k] = this.i[j + 1] * this.win[k] } this.f.go(re, im)
    const now = this.q[this.k % 24], was = this.q[(this.k - this.dl + 240) % 24]; this.k = (this.k + 1) % 240
    for (let k = 0; k <= 512; k++) { const m = (N - k) % N, e = re[k] * re[k] + im[k] * im[k] + re[m] * re[m] + im[m] * im[m]; now[k] = this.sm[k] = this.sm[k] * 0.6 + e * 0.4; const late = Math.max(was[k] * this.d, this.e2[k]); this.e2[k] = late * this.d ** (1 / this.dl); const z = e * 0.5 + this.sm[k] * 0.5, x = z > 1e-14 ? clamp((late / z - this.d) / (1 - this.d), 0, 1) : 0, w = Math.max(this.mn, 1 - this.am * Math.sqrt(x)); this.g[k] += (w - this.g[k]) * (w > this.g[k] ? 0.75 : 0.45) }
    for (let k = 0; k <= 512; k++) { const g = (this.g[Math.max(0, k - 1)] + this.g[k] * 2 + this.g[Math.min(512, k + 1)]) / 4, m = (N - k) % N; re[k] *= g; im[k] *= g; if (m !== k) { re[m] *= g; im[m] *= g } }
    this.f.go(re, im, true); for (let k = 0; k < N; k++) { const j = ((this.p + k) % N) * 2; this.o[j] += re[k] * this.win[k] * 0.5; this.o[j + 1] += im[k] * this.win[k] * 0.5 }
  }
}
/** The lows are compared with their own level a moment ago (a pop) and with the voice above them (wind), and only they are turned down. */
class Pop implements Proc {
  h = [new Biquad(), new Biquad()]; w = [new Biquad(), new Biquad()]; lo = 0; av = 1e-4; wi = 1e-5; hi = 0; g = 0; o = { p: 20, th: 9, w: 14 }; gr = 0; constructor(private sr: number) {}
  set(p: Record<string, number>) { for (const q of this.h) q.set('hp', p.f, 0, Math.SQRT1_2, this.sr); for (const q of this.w) q.set('lp', p.f, 0, Math.SQRT1_2, this.sr); this.o = { p: p.p, th: p.th, w: p.w } }
  run(l: A, r: A, n: number) {
    const at = co(0.6, this.sr), re = co(30, this.sr), slow = co(600, this.sr), hk = co(120, this.sr), ga = co(0.5, this.sr), gb = co(70, this.sr), { h, w, o } = this
    for (let i = 0; i < n; i++) {
      const a = h[1].tick(h[0].tick(l[i], 0), 0), b = h[1].tick(h[0].tick(r[i], 1), 1), x = w[1].tick(w[0].tick(l[i], 0), 0), y = w[1].tick(w[0].tick(r[i], 1), 1), v = Math.max(Math.abs(x), Math.abs(y)), u = Math.max(Math.abs(a), Math.abs(b))
      this.lo = v > this.lo ? v + (this.lo - v) * at : v + (this.lo - v) * re; this.hi = u + (this.hi - u) * hk; const L = toDb(this.lo), k = Math.min(this.lo, this.av * 3); this.wi = v + (this.wi - v) * hk; this.av = Math.max(1e-4, k + (this.av - k) * slow)
      const pop = L > -46 ? clamp((L - toDb(Math.max(this.av, this.hi * 1.57)) - o.th) * 2, 0, o.p) : 0, wind = L > -50 ? clamp((toDb(this.wi) - toDb(this.hi) - 1) * 1.6, 0, o.w) : 0, t = Math.max(pop, wind); this.g = t > this.g ? t + (this.g - t) * ga : t + (this.g - t) * gb
      const q = db(-this.g); l[i] = a + x * q; r[i] = b + y * q
    } this.gr = -this.g
  }
}
class MidSide implements Proc {
  m = [new Biquad(), new Biquad(), new Biquad()]; b = [new Biquad(), new Biquad(), new Biquad()]; c = [new Biquad(), new Biquad()]; w = 1; f = 0; constructor(private sr: number) {}
  set(p: Record<string, number>) { const s = this.sr; this.m[0].set('ls', 180, p.ml, 0.71, s); this.m[1].set('pk', p.mf, p.mg, 0.9, s); this.m[2].set('hs', 7000, p.mh, 0.71, s); this.b[0].set('ls', 180, p.sl, 0.71, s); this.b[1].set('pk', p.sf, p.sg, 0.9, s); this.b[2].set('hs', 7000, p.sh, 0.71, s); this.w = p.w; this.f = p.b; for (const q of this.c) q.set('hp', Math.max(10, p.b), 0, 0.71, s) }
  run(l: A, r: A, n: number) { for (let i = 0; i < n; i++) { let m = (l[i] + r[i]) * 0.5, s = (l[i] - r[i]) * 0.5; for (const q of this.m) m = q.tick(m, 0); for (const q of this.b) s = q.tick(s, 0); if (this.f >= 10) for (const q of this.c) s = q.tick(s, 0); s *= this.w; l[i] = m + s; r[i] = m - s } }
}
const MAKE: Record<string, (sr: number) => Proc> = { reverb: (s) => new Reverb(s), delay: (s) => new Delay(s), echo: (s) => new Echo(s), chorus: (s) => new Mod(s, false), flanger: (s) => new Mod(s, true), phaser: (s) => new Phaser(s), trem: (s) => new Trem(s, false), autopan: (s) => new Trem(s, true), pitch: (s) => new Pitch(s), dist: (s) => new Dist(s), crush: () => new Crush(), phone: (s) => new Phone(s), width: () => new Width(), excite: (s) => new Excite(s), deess: (s) => new Deess(s), dehum: (s) => new Dehum(s), nr: () => new Denoise(), derev: (s) => new Dereverb(s), pop: (s) => new Pop(s), ms: (s) => new MidSide(s), level: (s) => new Level(s), osc: (s) => new Osc(s) }
/** Effects that add to the sound; their "mix" keeps the dry sound at full level up to the middle. */
const SPACE = new Set(['reverb', 'delay', 'echo', 'chorus', 'flanger'])
export const mix0 = (k: string) => (k === 'reverb' ? 0.25 : SPACE.has(k) ? 0.35 : 1)

/** Expander/gate, compressor and limiter work on the louder of the two sides. */
class Dyn {
  ge = 0; gh = 0; gg = 0; ce = 0; gr = 0; gateGr = 0; limGr = 0; l?: Line; r?: Line; g = 1; look: number; q: { v: number; i: number }[] = []; n = 0
  constructor(private sr: number) { this.look = Math.round(sr * 0.004) }
  gate(l: A, r: A, n: number, o: NonNullable<Strip['gate']>) { const at = co(o.at, this.sr), re = co(o.re, this.sr), hold = o.ho * 0.001 * this.sr, ek = co(5, this.sr); for (let i = 0; i < n; i++) { const v = Math.max(Math.abs(l[i]), Math.abs(r[i])); this.ge = v > this.ge ? v : v + (this.ge - v) * ek; const d = toDb(this.ge) - o.th; let w = 0; if (d >= 0) this.gh = hold; else if (this.gh > 0) this.gh--; else w = Math.max(-80, d * (o.ra - 1)); this.gg = w > this.gg ? w + (this.gg - w) * at : w + (this.gg - w) * re; const k = db(this.gg); l[i] *= k; r[i] *= k } this.gateGr = this.gg }
  comp(l: A, r: A, n: number, o: NonNullable<Strip['comp']>) { const at = co(o.at, this.sr), re = co(o.re, this.sr), sl = 1 - 1 / o.ra, kn = Math.max(0.01, o.kn), mk = db(o.mk); for (let i = 0; i < n; i++) { const x = toDb(Math.max(Math.abs(l[i]), Math.abs(r[i]))) - o.th, w = x < -kn / 2 ? 0 : x > kn / 2 ? x * sl : (sl * (x + kn / 2) ** 2) / (2 * kn); this.ce = w > this.ce ? w + (this.ce - w) * at : w + (this.ce - w) * re; const k = db(-this.ce) * mk; l[i] *= k; r[i] *= k } this.gr = -this.ce }
  lim(l: A, r: A, n: number, o: NonNullable<Strip['lim']>) { this.l ||= new Line(this.look + 2); this.r ||= new Line(this.look + 2); const c = db(o.ce), re = co(o.re, this.sr), at = co(1.1, this.sr); let low = 1; for (let i = 0; i < n; i++) { const v = Math.max(Math.abs(l[i]), Math.abs(r[i])), q = this.q; while (q.length && q[q.length - 1].v <= v) q.pop(); q.push({ v, i: this.n }); if (q[0].i < this.n - this.look) q.shift(); this.n++; const w = q[0].v > c ? c / q[0].v : 1; this.g = w < this.g ? w + (this.g - w) * at : w + (this.g - w) * re; this.l.put(l[i]); this.r.put(r[i]); l[i] = clamp(this.l.get(this.look) * this.g, -c, c); r[i] = clamp(this.r.get(this.look) * this.g, -c, c); if (this.g < low) low = this.g } this.limGr = toDb(low) }
}
const bz = (a: number, b: number, u: number) => 3 * (1 - u) * (1 - u) * u * a + 3 * (1 - u) * u * u * b + u * u * u
/** A value of an automation line at a time (the same points as keyframes: straight, held or bezier). */
export function line(l: Pt[] | undefined, t: number, d: number) {
  if (!l?.length) return d; if (t <= l[0][0]) return l[0][1]
  let i = l.length - 1; while (i > 0 && l[i][0] > t) i--; const a = l[i], b = l[i + 1]; if (!b || a[2] === -1) return a[1]
  let u = (t - a[0]) / Math.max(1e-6, b[0] - a[0]); if (a.length >= 6) { let lo = 0, hi = 1; for (let k = 0; k < 18; k++) { const m = (lo + hi) / 2; if (bz(a[2], a[4], m) < u) lo = m; else hi = m } u = bz(a[3], a[5], (lo + hi) / 2) } return a[1] + (b[1] - a[1]) * u
}
/** One channel strip: phase, gate, EQ, compressor, effects, limiter, fader and pan. */
export class Chain {
  eq: Biquad[] = []; dyn: Dyn; fx = new Map<string, { k: string; p: Proc; key: string }>(); s: Strip = {}; gl = -1; gr = -1; eqKey = ''; pk = [0, 0]; ms = [0, 0]; tl = new Float32Array(1024); tr = new Float32Array(1024)
  constructor(private sr: number) { this.dyn = new Dyn(sr) }
  set(s: Strip) {
    this.s = s; const key = JSON.stringify(s.eq || []); if (key !== this.eqKey) { this.eqKey = key; (s.eq || []).forEach((b, i) => (this.eq[i] ||= new Biquad()).set(b.t, b.f, b.g, b.q, this.sr)) }
    const on = new Set((s.fx || []).map((f) => f.id)); for (const id of this.fx.keys()) if (!on.has(id)) this.fx.delete(id)
    for (const f of s.fx || []) { if (!MAKE[f.k]) continue; let x = this.fx.get(f.id); if (!x || x.k !== f.k) { x = { k: f.k, p: MAKE[f.k](this.sr), key: '' }; this.fx.set(f.id, x) } const k = JSON.stringify(f.p); if (k !== x.key) { x.key = k; x.p.set(f.p) } }
  }
  /** fader: false = only the processing (a single clip's own chain still has its pan and gain) */
  run(l: A, r: A, n: number, t: number, dead = false) {
    const s = this.s
    if (s.ph) for (let i = 0; i < n; i++) { l[i] = -l[i]; r[i] = -r[i] }
    if (s.gate && !s.gate.off) this.dyn.gate(l, r, n, s.gate); else this.dyn.gateGr = 0
    if (s.eq && !s.eqOff) s.eq.forEach((b, i) => { if (!b.off && (b.g || b.t === 'hp' || b.t === 'lp' || b.t === 'no')) { this.eq[i].run(l, n, 0); this.eq[i].run(r, n, 1) } })
    if (s.comp && !s.comp.off) this.dyn.comp(l, r, n, s.comp); else this.dyn.gr = 0
    for (const f of s.fx || []) { const x = this.fx.get(f.id); if (!x || f.off) continue; const m = f.mix ?? mix0(f.k); if (m >= 0.999 && !SPACE.has(f.k)) { x.p.run(l, r, n); continue } const a = this.tl, b = this.tr; for (let i = 0; i < n; i++) { a[i] = l[i]; b[i] = r[i] } x.p.run(a, b, n); const dry = SPACE.has(f.k) ? Math.min(1, 2 - 2 * m) : 1 - m, wet = SPACE.has(f.k) ? Math.min(1, 2 * m) : m; for (let i = 0; i < n; i++) { l[i] = l[i] * dry + a[i] * wet; r[i] = r[i] * dry + b[i] * wet } }
    const g = dead || s.mute || line(s.au?.mute, t, 0) >= 0.5 ? 0 : (() => { const v = (s.g || 0) + line(s.au?.g, t, 0); return v <= -60 ? 0 : db(v) })(), p = clamp((s.au?.pan?.length ? line(s.au.pan, t, 0) : s.pan || 0), -1, 1), L = g * (p > 0 ? Math.cos(p * Math.PI / 2) : 1), R = g * (p < 0 ? Math.cos(-p * Math.PI / 2) : 1)
    if (this.gl < 0) { this.gl = L; this.gr = R } const k = 1 - Math.exp(-n / (this.sr * 0.012)); const dl = (this.gl + (L - this.gl) * k - this.gl) / n, dr = (this.gr + (R - this.gr) * k - this.gr) / n
    let a = this.gl, b = this.gr; for (let i = 0; i < n; i++) { l[i] *= a += dl; r[i] *= b += dr } this.gl = Math.abs(a - L) < 1e-6 ? L : a; this.gr = Math.abs(b - R) < 1e-6 ? R : b
    if (s.lim && !s.lim.off) this.dyn.lim(l, r, n, s.lim); else this.dyn.limGr = 0
    for (let i = 0; i < n; i++) { const x = Math.abs(l[i]), y = Math.abs(r[i]); if (x > this.pk[0]) this.pk[0] = x; if (y > this.pk[1]) this.pk[1] = y }
  }
  /** peak since the last look, and how much gate, compressor and limiter hold back (dB) */
  look() { const o = [this.pk[0], this.pk[1], Math.min(0, this.dyn.gateGr), this.dyn.gr, this.dyn.limGr]; this.pk = [0, 0]; return o }
}
/** Loudness after ITU-R BS.1770 / EBU R128: momentary, short-term, integrated, range and true peak. */
export class Loud {
  f = [new Biquad(), new Biquad()]; acc = 0; n = 0; hop: number; h: number[] = []; pw: number[] = []; pa = 0; all: number[] = []; sh: number[] = []; tp = 0; m = -99; s = -99; buf = [new Float64Array(12), new Float64Array(12)]; static T: number[][]
  constructor(private sr: number) { this.hop = Math.round(sr * 0.1); this.reset() }
  reset() {
    // the two K-weighting filters, for any sample rate
    const w = (f0: number, Q: number, G: number, hp: boolean, q: Biquad) => { const K = Math.tan((Math.PI * f0) / this.sr); if (!hp) { const V = 10 ** (G / 20), Vb = V ** 0.4996667741545416, a = 1 + K / Q + K * K; q.b0 = (V + (Vb * K) / Q + K * K) / a; q.b1 = (2 * (K * K - V)) / a; q.b2 = (V - (Vb * K) / Q + K * K) / a; q.a1 = (2 * (K * K - 1)) / a; q.a2 = (1 - K / Q + K * K) / a } else { const a = 1 + K / Q + K * K; q.b0 = 1; q.b1 = -2; q.b2 = 1; q.a1 = (2 * (K * K - 1)) / a; q.a2 = (1 - K / Q + K * K) / a } q.x.fill(0) }
    w(1681.974450955533, 0.7071752369554196, 3.999843853973347, false, this.f[0]); w(38.13547087602444, 0.5003270373238773, 0, true, this.f[1]); this.h = []; this.pw = []; this.pa = 0; this.all = []; this.sh = []; this.acc = this.n = this.tp = 0; this.m = this.s = -99
    if (!Loud.T) Loud.T = [0.25, 0.5, 0.75].map((d) => Array.from({ length: 12 }, (_, i) => { const x = i - 5.5 - (d - 0.5), v = Math.abs(x) < 1e-9 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x); return v * (0.5 + 0.5 * Math.cos((Math.PI * x) / 6.5)) }))
  }
  run(l: A, r: A, n: number) {
    for (let i = 0; i < n; i++) {
      for (let c = 0 as 0 | 1; ; c = 1) { const v = c ? r[i] : l[i], y = this.f[1].tick(this.f[0].tick(v, c), c); this.acc += y * y; this.pa += v * v; const b = this.buf[c]; b.copyWithin(0, 1); b[11] = v; const a = Math.abs(v); if (a > this.tp) this.tp = a; if (a > this.tp * 0.5) for (const T of Loud.T) { let s = 0; for (let k = 0; k < 12; k++) s += b[k] * T[k]; if (s < 0) s = -s; if (s > this.tp) this.tp = s } if (c) break }
      if (++this.n >= this.hop) { this.h.push(this.acc / this.n); this.pw.push(this.pa / this.n / 2); this.acc = this.n = this.pa = 0; if (this.h.length > 30) this.h.shift(); if (this.pw.length > 3) this.pw.shift(); const M = (k: number) => { const q = this.h.slice(-k); return q.reduce((x, y) => x + y, 0) / q.length }; if (this.h.length >= 4) { const z = M(4); this.m = lufs(z); this.all.push(z) } if (this.h.length >= 30) { const z = M(30); this.s = lufs(z); if (this.sh.length < 200000) this.sh.push(z) } }
    }
  }
  read() {
    const gate = (l: number[], rel: number) => { const a = l.filter((z) => lufs(z) > -70); if (!a.length) return []; const t = lufs(a.reduce((x, y) => x + y, 0) / a.length) + rel; return a.filter((z) => lufs(z) > t) }
    const g = gate(this.all, -10), i = g.length ? lufs(g.reduce((x, y) => x + y, 0) / g.length) : -99, q = gate(this.sh, -20).map(lufs).sort((a, b) => a - b), lra = q.length > 1 ? q[Math.min(q.length - 1, Math.floor(q.length * 0.95))] - q[Math.floor(q.length * 0.1)] : 0
    const e = this.pw.reduce((x, y) => x + y, 0) / Math.max(1, this.pw.length); return { m: this.m, s: this.s, i, lra, rms: e > 0 ? 10 * Math.log10(e) : -99, tp: this.tp > 0 ? toDb(this.tp) : -99 }
  }
}
export const lufs = (z: number) => (z > 0 ? -0.691 + 10 * Math.log10(z) : -99)
/** The whole desk: tracks -> buses -> main. */
export class Desk {
  ch = new Map<string, Chain>(); main: Chain; loud: Loud; mix: Mix = {}; solo = false; bus: string[] = []; b = new Map<string, [A, A]>()
  constructor(public sr: number) { this.main = new Chain(sr); this.loud = new Loud(sr) }
  chain(k: string) { let c = this.ch.get(k); if (!c) { c = new Chain(this.sr); c.set(this.mix.s?.[k] || {}); this.ch.set(k, c) } return c }
  set(m: Mix) { this.mix = m; this.bus = (m.b || []).map((b) => b.id); for (const [k, c] of this.ch) c.set(m.s?.[k] || {}); for (const k of this.bus) this.chain(k); this.main.set(m.m || {}); this.solo = Object.entries(m.s || {}).some(([k, s]) => s.solo && !this.bus.includes(k)) }
  /** inputs: a stereo pair per track key (changed in place); the sum goes to l and r */
  run(input: Map<string, [A, A]>, l: A, r: A, n: number, t: number) {
    l.fill(0, 0, n); r.fill(0, 0, n); for (const k of this.bus) { let q = this.b.get(k); if (!q) { q = [new Float32Array(1024), new Float32Array(1024)]; this.b.set(k, q) } q[0].fill(0, 0, n); q[1].fill(0, 0, n) }
    const add = (a: A, b: A, x: A, y: A, g: number) => { for (let i = 0; i < n; i++) { x[i] += a[i] * g; y[i] += b[i] * g } }
    const go = (k: string, a: A, b: A) => { const s = this.mix.s?.[k] || {}, isBus = this.bus.includes(k); this.chain(k).run(a, b, n, t, this.solo && !isBus && !s.solo); const to = s.out && s.out !== k && this.b.has(s.out) && this.bus.includes(s.out) && !isBus ? this.b.get(s.out)! : null; if (to) add(a, b, to[0], to[1], 1); else add(a, b, l, r, 1); if (!isBus) for (const [q, g] of Object.entries(s.snd || {})) { const z = this.bus.includes(q) && this.b.get(q); if (z && g > -60) add(a, b, z[0], z[1], db(g)) } }
    for (const [k, [a, b]] of input) go(k, a, b); for (const k of this.bus) { const [a, b] = this.b.get(k)!; go(k, a, b) }
    this.main.run(l, r, n, t); this.loud.run(l, r, n)
  }
  look() { return { s: Object.fromEntries([...this.ch].map(([k, c]) => [k, c.look()])), m: this.main.look(), l: this.loud.read() } }
}
/** Frequency curve of an EQ in dB, for drawing. */
export const eqAt = (eq: Band[], f: number, sr = 48000) => eq.reduce((s, b) => (b.off || (!b.g && !['hp', 'lp', 'no'].includes(b.t)) ? s : s + new Biquad().set(b.t, b.f, b.g, b.q, sr).at(f, sr)), 0)
export type { Fx }
