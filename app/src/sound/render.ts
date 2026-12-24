/** Mixes the sound of an export on the PC: node mix.cjs plan.json. Reads every sound through ffmpeg, runs the same desk as the preview, and puts the result under the finished picture. */
import { spawn, type ChildProcess } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { Chain, Desk } from './dsp'
import { acts, type Mix, type Strip } from './types'

type Item = { path: string; in: number; at: number; len: number; speed: number; vol: number; fi: number; fo: number; key: string; mono?: boolean; sfx?: Strip }
type Plan = { a: number; b: number; video?: string; out: string; codec: string[]; mix: Mix; items: Item[] }
const SR = 48000, N = 256, SLAB = N * 188, plan: Plan = JSON.parse(readFileSync(process.argv[2], 'utf-8'))
const tempo = (s: number) => { const o: string[] = []; while (s < 0.5) { o.push('atempo=0.5'); s /= 0.5 } o.push(`atempo=${s.toFixed(6)}`); return o.join(',') }
/** Reads one sound a piece at a time, so an hour of film needs little memory. */
class Src {
  p: ChildProcess; q: Buffer[] = []; have = 0; end = false; wake: (() => void) | null = null; c: Chain | null = null
  constructor(public it: Item, from: number) {
    const off = Math.max(0, from - it.at), n = it.len - off
    this.p = spawn('ffmpeg', ['-v', 'error', '-ss', String(it.in + off * it.speed), '-t', String(n * it.speed + 0.2), '-i', it.path, '-vn', '-af', `aresample=${SR}:async=1:first_pts=0${it.speed !== 1 ? ',' + tempo(it.speed) : ''}${it.mono ? ',pan=stereo|c0=c0|c1=c0' : ''}`, '-ac', '2', '-ar', String(SR), '-f', 'f32le', 'pipe:1'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
    this.p.stdout!.on('data', (b: Buffer) => { this.q.push(b); this.have += b.length; if (this.have > 8 << 20) this.p.stdout!.pause(); this.wake?.() }); const done = () => { this.end = true; this.wake?.() }; this.p.stdout!.on('end', done); this.p.on('error', done)
    if (acts(it.sfx)) { this.c = new Chain(SR); this.c.set(it.sfx!) }
  }
  async read(frames: number): Promise<Float32Array> {
    const need = frames * 8; while (this.have < need && !this.end) { this.p.stdout!.resume(); await new Promise<void>((r) => { this.wake = r }); this.wake = null }
    const out = new Uint8Array(need); let i = 0; while (i < need && this.q.length) { const b = this.q[0], k = Math.min(b.length, need - i); out.set(b.subarray(0, k), i); i += k; if (k === b.length) this.q.shift(); else this.q[0] = b.subarray(k) } this.have -= i
    return new Float32Array(out.buffer)
  }
  close() { this.p.kill() }
}
async function main() {
  const d = new Desk(SR); d.set(plan.mix || {})
  const pre = Math.max(0, plan.a - 3), first = Math.round(pre * SR), skip = Math.round((plan.a - pre) * SR), total = Math.round((plan.b - plan.a) * SR) + skip
  const enc = spawn('ffmpeg', ['-v', 'error', '-y', ...(plan.video ? ['-i', plan.video] : []), '-f', 'f32le', '-ar', String(SR), '-ac', '2', '-i', 'pipe:0', ...(plan.video ? ['-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy'] : []), ...plan.codec, plan.out], { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] })
  let err = ''; enc.stderr!.on('data', (b) => { err += b }); enc.stdin!.on('error', () => {}); const finished = new Promise<number>((r) => { enc.on('close', (c) => r(c ?? 1)); enc.on('error', () => r(1)) })
  const wait = plan.items.filter((i) => i.at < plan.b && i.at + i.len > pre).sort((x, y) => x.at - y.at), on: Src[] = [], L = new Float32Array(N), R = new Float32Array(N), sum = new Map<string, [Float32Array, Float32Array]>()
  for (let pos = 0; pos < total; pos += SLAB) {
    const n = SLAB, t0 = first + pos; while (wait.length && wait[0].at * SR < t0 + n) on.push(new Src(wait.shift()!, pre))
    const cur: { s: Src; from: number; to: number; x: Float32Array; l: Float32Array; r: Float32Array }[] = []
    for (const s of [...on]) { const at = Math.round(s.it.at * SR), z = at + Math.round(s.it.len * SR), from = Math.max(0, at - t0), to = Math.min(n, z - t0); if (to <= 0) { s.close(); on.splice(on.indexOf(s), 1); continue } cur.push({ s, from, to, x: await s.read(to - from), l: new Float32Array(N), r: new Float32Array(N) }) }
    const out = new Float32Array(n * 2)
    for (let o = 0; o < n; o += N) {
      for (const [, q] of sum) { q[0].fill(0); q[1].fill(0) }
      for (const c of cur) {
        const it = c.s.it, u0 = (t0 + o) / SR - it.at; if (o + N <= c.from && !c.s.c) continue
        for (let i = 0; i < N; i++) { const k = o + i; if (k < c.from || k >= c.to) { c.l[i] = c.r[i] = 0; continue } const u = u0 + i / SR; let g = it.vol; if (it.fi > 0) g = Math.min(g, it.vol * Math.max(0, u / it.fi)); if (it.fo > 0) g = Math.min(g, it.vol * Math.max(0, (it.len - u) / it.fo)); c.l[i] = c.x[(k - c.from) * 2] * g; c.r[i] = c.x[(k - c.from) * 2 + 1] * g }
        c.s.c?.run(c.l, c.r, N, (t0 + o) / SR); let q = sum.get(it.key); if (!q) { q = [new Float32Array(N), new Float32Array(N)]; sum.set(it.key, q) } for (let i = 0; i < N; i++) { q[0][i] += c.l[i]; q[1][i] += c.r[i] }
      }
      if (pos + o === Math.floor(skip / N) * N) d.loud.reset()
      d.run(sum, L, R, N, (t0 + o) / SR); for (let i = 0; i < N; i++) { out[(o + i) * 2] = L[i]; out[(o + i) * 2 + 1] = R[i] }
    }
    const a = Math.max(0, skip - pos), z = Math.min(n, total - pos); if (z > a && !enc.stdin!.destroyed && !enc.stdin!.write(Buffer.from(out.buffer, a * 8, (z - a) * 8))) await Promise.race([new Promise((r) => enc.stdin!.once('drain', r)), finished])
  }
  on.forEach((s) => s.close()); enc.stdin!.end(); const code = await finished; if (code) { process.stderr.write(err.slice(-600) || 'The sound could not be written.'); process.exit(1) }
  process.stdout.write(JSON.stringify(d.loud.read()))
}
main().catch((e) => { process.stderr.write(String(e?.stack || e).slice(0, 600)); process.exit(1) })
