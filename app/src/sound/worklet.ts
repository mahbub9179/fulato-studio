/** Runs the mixer live, next to the sound thread of the browser. Each playing element has its own input. */
import { Chain, Desk } from './dsp'
import { acts, type Mix, type Strip } from './types'
declare const registerProcessor: (name: string, c: unknown) => void
declare const AudioWorkletProcessor: { new(): { port: MessagePort } }
declare const sampleRate: number
type A = Float32Array
class FulatoDesk extends AudioWorkletProcessor {
  d = new Desk(sampleRate); bind: { key: string; sfx?: Strip; c?: Chain }[] = []; t = 0; rate = 0; n = 0; tmp: [A, A] = [new Float32Array(1024), new Float32Array(1024)]
  sum = new Map<string, [A, A]>(); watch = ''; cap = new Float32Array(2048); cp = 0; one = false; lr = 0; ll = 0; rr = 0
  constructor() {
    super()
    this.port.onmessage = (e) => {
      const m = e.data
      if (m.mix) this.d.set(m.mix as Mix)
      if (m.bind) { const [i, key, sfx] = m.bind as [number, string, Strip | undefined], o = this.bind[i], on = acts(sfx); const c = on ? (o?.c || new Chain(sampleRate)) : undefined; c?.set(sfx!); this.bind[i] = { key, sfx, c } }
      if (m.t !== undefined) { this.t = m.t; this.rate = m.rate }
      if (m.one !== undefined) this.one = m.one
      if (m.reset) this.d.loud.reset()
      if (m.watch !== undefined) this.watch = m.watch
    }
  }
  process(inputs: A[][], outputs: A[][]) {
    const [l, r] = outputs[0], n = l.length; for (const [, s] of this.sum) { s[0].fill(0); s[1].fill(0) }
    for (let i = 0; i < inputs.length; i++) {
      const q = inputs[i], b = this.bind[i]; if (!b || !q.length) continue
      const [x, y] = this.tmp; x.set(q[0]); y.set(q[1] || q[0]); if (b.c) b.c.run(x, y, n, this.t)
      let s = this.sum.get(b.key); if (!s) { s = [new Float32Array(n), new Float32Array(n)]; this.sum.set(b.key, s) } for (let k = 0; k < n; k++) { s[0][k] += x[k]; s[1][k] += y[k] }
    }
    this.d.run(this.sum, l, r, n, this.t); this.t += (n / sampleRate) * this.rate
    // how alike left and right are over about a third of a second: +1 the same, 0 unrelated, -1 opposite (silent on a phone's single speaker)
    const k0 = Math.exp(-n / (sampleRate * 0.3)); let a = 0, b = 0, c = 0; for (let k = 0; k < n; k++) { a += l[k] * r[k]; b += l[k] * l[k]; c += r[k] * r[k] } this.lr = this.lr * k0 + a; this.ll = this.ll * k0 + b; this.rr = this.rr * k0 + c
    if (this.one) for (let k = 0; k < n; k++) l[k] = r[k] = (l[k] + r[k]) * 0.5
    const w = this.watch === 'M' ? [l, r] : this.sum.get(this.watch) || this.d.b.get(this.watch); if (w) for (let k = 0; k < n; k++) { this.cap[this.cp] = (w[0][k] + w[1][k]) / 2; this.cp = (this.cp + 1) & 2047 }
    if ((this.n += n) >= 2400) { this.n = 0; const o = this.d.look() as any, e = Math.sqrt(this.ll * this.rr); o.c = this.ll + this.rr < 1e-5 ? null : e > 1e-9 ? this.lr / e : 0; if (w) { const c = new Float32Array(2048); for (let k = 0; k < 2048; k++) c[k] = this.cap[(this.cp + k) & 2047]; o.w = c } this.port.postMessage(o) }
    return true
  }
}
registerProcessor('fulato-desk', FulatoDesk)
