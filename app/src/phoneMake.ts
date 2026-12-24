/** Video Studio tools that make something new out of a file on the phone itself: a still frame, a reversed copy, colours matched
 *  to another clip, and the beat of a song. */
import * as M from 'mediabunny'
import { RATE, Sounds, stretch } from './phoneAudio'
import { NEEDS_PC, addMedia, getMedia, type PMedia } from './phoneStudioApi'

/** Tells the editor how far a long job is ("Removing the background… 40%"). */
export const tellBusy = (s: string) => window.dispatchEvent(new CustomEvent('nle-busy', { detail: s }))
export const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c }
export const need = (id: string) => { const m = getMedia(id); if (!m) throw new Error('That file is not on this phone any more.'); return m }
export const open = (m: PMedia) => new M.Input({ source: new M.BlobSource(m.blob), formats: M.ALL_FORMATS })
export const stem = (m: PMedia) => m.name.replace(/\.\w+$/, '').slice(0, 60)

export async function derive(id: string, op: string, at: number, to: number): Promise<PMedia> {
  const m = need(id)
  if (op === 'freeze') {
    if (m.kind === 'image') return m
    if (m.kind !== 'video') throw new Error('Pick a video clip.')
    const input = open(m)
    try {
      const t = Math.max(0, Math.min(at, m.dur - 0.05)), s = await new M.VideoSampleSink((await input.getPrimaryVideoTrack())!).getSample(t)
      if (!s) throw new Error('Could not read that frame.')
      const c = canvas(s.displayWidth, s.displayHeight); s.draw(c.getContext('2d')!, 0, 0, c.width, c.height); s.close()
      const b = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.95))
      return await addMedia(b!, `${stem(m)} frame ${t.toFixed(2)}s.jpg`, true)
    } finally { input.dispose() }
  }
  if (op === 'reverse') return reverse(m)
  if (op === 'deflicker') return deflicker(m)
  if (op === 'stabilize') return steady(m)
  if (/^mblur-[2-8]$/.test(op)) return blur(m, +op[6])
  if (op === 'cutout') return (await import('./phoneAi')).cutout(m, at, to)
  if (op.startsWith('retouch-')) return (await import('./phoneAi')).retouch(m, op, at, to)
  if (/^smooth-[248]$/.test(op)) return (await import('./phoneAi')).smoothSlow(m, +op.slice(-1), at, to)
  if (RAMPS[op.replace('ramp-', '')]) return ramp(m, op.replace('ramp-', ''), at, to)
  throw new Error(NEEDS_PC)
}

export type Ctx = CanvasRenderingContext2D
export type Kit = { W: number; H: number; x: Ctx; dur: number; sink: InstanceType<typeof M.VideoSampleSink>; snd: Sounds | null; show: (t: number, len: number) => Promise<void>; hear: (b: AudioBuffer) => Promise<void> }
/** Makes a new video out of `m`: `work` draws each frame on `x` and shows it, and adds the sound. */
export async function remake(m: PMedia, name: string, work: (k: Kit) => Promise<void>, o: { clear?: boolean; max?: number } = {}): Promise<PMedia> {
  if (m.kind !== 'video') throw new Error('Pick a video clip.')
  const input = open(m), snd = new Sounds(), k = Math.min(1, (o.max || 1920) / Math.max(m.w, m.h)), W = Math.round((m.w * k) / 2) * 2, H = Math.round((m.h * k) / 2) * 2
  const bitrate = Math.round(W * H * 30 * 0.18), codec = await M.getFirstEncodableVideoCodec(o.clear ? ['vp9', 'vp8'] : ['avc', 'vp9', 'av1'], { width: W, height: H, bitrate })
  const acodec = m.sound ? await M.getFirstEncodableAudioCodec(o.clear ? ['opus'] : ['aac', 'opus'], { numberOfChannels: 2, sampleRate: RATE, bitrate: 192_000 }) : null
  if (!codec) throw new Error("This phone can't make a video of this size.")
  const mem = new M.BufferTarget(), out = new M.Output({ format: o.clear ? new M.WebMOutputFormat() : new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: mem }), cv = canvas(W, H), x = cv.getContext('2d')!
  const vs = new M.CanvasSource(cv, { codec, bitrate, keyFrameInterval: 1, ...(o.clear ? { alpha: 'keep' as const } : {}) }), as = acodec ? new M.AudioBufferSource({ codec: acodec, bitrate: 192_000 }) : null
  out.addVideoTrack(vs); if (as) out.addAudioTrack(as)
  try {
    await out.start()
    await work({ W, H, x, dur: m.dur, sink: new M.VideoSampleSink((await input.getPrimaryVideoTrack())!), snd: as ? snd : null, show: (t, len) => vs.add(t, len), hear: async (b) => { await as?.add(b) } })
    await out.finalize()
  } catch (e) { await out.cancel().catch(() => {}); throw e } finally { input.dispose(); snd.close() }
  const ext = o.clear ? 'webm' : 'mp4'
  return addMedia(new Blob([mem.buffer!], { type: `video/${ext}` }), `${stem(m)} ${name}.${ext}`, true)
}

/** The video backwards, with its sound. Read in half-second pieces from the end, so it fits in a phone's memory. */
const reverse = (m: PMedia) => remake(m, 'reversed', async ({ W, H, x, sink, snd, show, hear, dur: D }) => {
  const pool: HTMLCanvasElement[] = [], P = 0.5
  let last = 0
  for (let hi = D; hi > 0.001; hi -= P) {
    const lo = Math.max(0, hi - P), got: { c: HTMLCanvasElement; at: number }[] = []
    for await (const s of sink.samples(lo, hi)) {
      if (s.timestamp >= lo - 1e-4 && s.timestamp < hi - 1e-4) { const c = pool.pop() || canvas(W, H); s.draw(c.getContext('2d')!, 0, 0, W, H); got.push({ c, at: s.timestamp }) }
      s.close()
    }
    for (let i = got.length - 1; i >= 0; i--) {  // a frame is shown until the one before it (in the original) starts
      const end = i > 0 ? D - got[i].at : D - lo, t = Math.max(last, D - (got[i + 1]?.at ?? hi)), len = Math.max(0.001, end - t)
      x.drawImage(got[i].c, 0, 0); await show(t, len); last = t + len; pool.push(got[i].c)
    }
    const b = await snd?.read(m.id, lo, hi)
    if (snd) {
      const n = Math.max(1, Math.round((hi - lo) * RATE)), r = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: RATE })
      if (b) for (let ch = 0; ch < 2; ch++) { const a = b.getChannelData(Math.min(ch, b.numberOfChannels - 1)), d = r.getChannelData(ch), q = b.sampleRate / RATE; for (let i = 0; i < n; i++) d[i] = a[Math.floor((n - 1 - i) * q)] || 0 }
      await hear(r)
    }
  }
  pool.forEach((c) => { c.width = 0 })
})

/** Every frame in order, changed by `draw`; the sound stays as it is. With `a` and `b` only that part of the file is made: the
 *  time before it is one still picture, so the clip's in and out points stay right. */
export async function eachFrame(m: PMedia, k: Kit, draw: (s: InstanceType<typeof M.VideoSample>, i: number) => void | Promise<void>, a = 0, b = Infinity) {
  let i = 0, last = 0, heard = 0
  k.dur = Math.min(k.dur, b)
  for await (const s of k.sink.samples(a, b)) {
    const t = i ? Math.max(last, s.timestamp) : a > 0.05 ? 0 : Math.max(0, s.timestamp), len = Math.max(0.001, s.timestamp + (s.duration || 1 / 30) - t)
    while (k.snd && heard < k.dur && heard <= s.timestamp) {
      const secs = Math.min(5, k.dur - heard), b = await k.snd.read(m.id, heard, heard + secs), r = new AudioBuffer({ length: Math.max(1, Math.round(secs * (b?.sampleRate || RATE))), numberOfChannels: 2, sampleRate: b?.sampleRate || RATE })
      if (b) for (let c = 0; c < 2; c++) r.copyToChannel(b.getChannelData(Math.min(c, b.numberOfChannels - 1)).subarray(0, r.length) as Float32Array<ArrayBuffer>, c)
      await k.hear(r); heard += secs
    }
    await draw(s, i++); s.close(); await k.show(t, len); last = t + len
  }
}
/** Looks at every frame once, very small. */
async function scan(m: PMedia, w: number, h: number, look: (d: Uint8ClampedArray) => void) {
  const input = open(m), c = canvas(w, h), x = c.getContext('2d', { willReadFrequently: true })!
  x.imageSmoothingQuality = 'high'
  try { for await (const s of new M.VideoSampleSink((await input.getPrimaryVideoTrack())!).samples()) { s.draw(x, 0, 0, w, h); s.close(); look(x.getImageData(0, 0, w, h).data) } } finally { input.dispose() }
}

const RAMPS: Record<string, number[]> = { montage: [1, 3, 0.4, 3, 1], hero: [2.5, 2.5, 0.3, 2.5, 2.5], bullet: [3, 0.25, 0.25, 0.25, 3], jump: [1, 1, 6, 1, 1], 'flash-in': [5, 2, 1, 1, 1], 'flash-out': [1, 1, 1, 2, 5] }
/** A part of the clip with a speed that changes along the way (the same curves as studio.ramp_speed on the PC). */
const ramp = (m: PMedia, name: string, at: number, to: number) => remake(m, `ramp-${name}`, async ({ W, H, x, dur, sink, snd, show, hear }) => {
  const a = Math.max(0, Math.min(at, dur - 0.2)), b = Math.max(a + 0.2, Math.min(to || dur, dur)), pts = RAMPS[name], N = 400, when = [0]
  const speed = (u: number) => { const q = u * (pts.length - 1), i = Math.min(Math.floor(q), pts.length - 2), k = (1 - Math.cos((q - i) * Math.PI)) / 2; return pts[i] + (pts[i + 1] - pts[i]) * k }
  for (let i = 0; i < N; i++) when.push(when[i] + (b - a) / N / speed((i + 0.5) / N))
  const total = when[N]
  let j = 0
  const src = (t: number) => { while (j > 0 && when[j] > t) j--; while (j < N - 1 && when[j + 1] <= t) j++; return ((b - a) * (j + Math.min(1, (t - when[j]) / (when[j + 1] - when[j])))) / N }
  const n = Math.max(1, Math.round(total * 30)), times = Array.from({ length: n }, (_, i) => a + src(i / 30))
  if (snd) {
    if (b - a > 180) throw new Error('Curve speed works on up to 3 minutes. Split the clip first.')
    const s = await snd.read(m.id, a, b)
    if (s) await hear(stretch(s, 1, { secs: n / 30, at: src }))
  }
  let i = 0
  for await (const s of sink.samplesAtTimestamps(times)) { if (s) { s.draw(x, 0, 0, W, H); s.close() } await show(i / 30, 1 / 30); i++ }
})

/** Each frame mixed with the ones before it (the middle one the strongest), as ffmpeg's tmix does on the PC. */
const blur = (m: PMedia, n: number) => remake(m, `motion blur ${n}`, async (k) => {
  const ring = Array.from({ length: n }, () => canvas(k.W, k.H)), w = ring.map((_, i) => Math.min(i + 1, n - i))
  await eachFrame(m, k, (s, i) => {
    s.draw(ring[i % n].getContext('2d')!, 0, 0, k.W, k.H)
    let sum = 0
    for (let q = 0; q < n; q++) { if (i - q < 0) break; sum += w[q]; k.x.globalAlpha = w[q] / sum; k.x.drawImage(ring[(i - q) % n], 0, 0) }
    k.x.globalAlpha = 1
  })
  ring.forEach((c) => { c.width = 0 })
})

/** Evens out the brightness from frame to frame (flickering lamps, time-lapses). */
async function deflicker(m: PMedia): Promise<PMedia> {
  const y: number[] = []
  if (m.kind === 'video') await scan(m, 64, 36, (d) => { let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] * 0.2126 + d[i + 1] * 0.7152 + d[i + 2] * 0.0722; y.push(s / (d.length / 4)) })
  return remake(m, 'deflickered', (k) => eachFrame(m, k, (s, i) => {
    const near = y.slice(Math.max(0, i - 4), i + 5), want = near.reduce((n, v) => n + v, 0) / Math.max(1, near.length), g = Math.max(0.5, Math.min(2, want / Math.max(1, y[i] || 1)))
    k.x.filter = Math.abs(g - 1) > 0.002 ? `brightness(${g.toFixed(4)})` : 'none'; s.draw(k.x, 0, 0, k.W, k.H); k.x.filter = 'none'
  }))
}

/** How far a line of brightness moved between two frames, in fractions of a step. */
function moved(a: Float32Array, b: Float32Array): number {
  const S = 14, e: number[] = []
  for (let d = -S; d <= S; d++) { let s = 0; for (let i = S; i < a.length - S; i++) s += Math.abs(b[i + d] - a[i]); e.push(s) }
  const i = e.indexOf(Math.min(...e))
  if (i === 0 || i === e.length - 1) return i - S
  const c = e[i - 1] - 2 * e[i] + e[i + 1]
  return i - S + (c > 0 ? (0.5 * (e[i - 1] - e[i + 1])) / c : 0)
}
/** Takes the shake out of a hand-held video: measures how the picture moves, and moves every frame back onto a smooth path. */
async function steady(m: PMedia): Promise<PMedia> {
  const w = m.w >= m.h ? 320 : 180, h = m.w >= m.h ? 180 : 320, X = [0], Y = [0]
  let pc: Float32Array | null = null, pr: Float32Array | null = null
  if (m.kind === 'video') await scan(m, w, h, (d) => {
    const c = new Float32Array(w), r = new Float32Array(h)
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const q = (j * w + i) * 4, v = d[q] * 0.3 + d[q + 1] * 0.6 + d[q + 2] * 0.1; c[i] += v / h; r[j] += v / w }
    const flat = (v: Float32Array) => { const o = new Float32Array(v.length); for (let i = 1; i < v.length - 1; i++) o[i] = v[i + 1] - v[i - 1]; return o }  // edges, so a change of light does not count as movement
    const fc = flat(c), fr = flat(r)
    if (pc && pr) { X.push(X[X.length - 1] + moved(pc, fc) / w); Y.push(Y[Y.length - 1] + moved(pr, fr) / h) }
    pc = fc; pr = fr
  })
  const LIM = 0.06, back = (p: number[]) => p.map((v, i) => { let s = 0, n = 0; for (let k = -24; k <= 24; k++) { const q = p[Math.max(0, Math.min(p.length - 1, i + k))], g = Math.exp(-0.5 * (k / 12) ** 2); s += q * g; n += g } return Math.max(-LIM, Math.min(LIM, s / n - v)) })
  const dx = back(X), dy = back(Y), z = 1 + 2 * Math.max(...dx.map(Math.abs), ...dy.map(Math.abs)) + 0.004  // zoomed in just enough to hide the edges
  return remake(m, 'steady', (k) => eachFrame(m, k, (s, i) => { const a = dx[Math.min(i, dx.length - 1)] * k.W, b = dy[Math.min(i, dy.length - 1)] * k.H; s.draw(k.x, a - ((z - 1) * k.W) / 2, b - ((z - 1) * k.H) / 2, k.W * z, k.H * z) }))
}

// ------------------------------------------------------------------ colour match (fulato_studio/studio_fix.py match)
const KEYS = ['exposure', 'temperature', 'tint', 'contrast', 'saturation'] as const, LIM = [1.5, 1, 1, 1, 1], SCALE = [0.25, 0.25, 0.25, 0.04, 0.04]
async function looks(id: string, a: number, b: number): Promise<Float32Array> {
  const m = need(id), c = canvas(128, 72), x = c.getContext('2d', { willReadFrequently: true })!, out: number[] = []
  const grab = () => { const d = x.getImageData(0, 0, 128, 72).data; for (let i = 0; i < d.length; i += 8) out.push(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255) }
  if (m.kind === 'image') { const i = await createImageBitmap(m.blob); x.drawImage(i, 0, 0, 128, 72); i.close(); grab() } else {
    const input = open(m)
    try {
      const sink = new M.VideoSampleSink((await input.getPrimaryVideoTrack())!)
      for (let k = 0; k < 6; k++) { const s = await sink.getSample(Math.max(0, a + (b - a) * (0.08 + 0.168 * k))); if (s) { s.draw(x, 0, 0, 128, 72); s.close(); grab() } }
    } finally { input.dispose() }
  }
  if (!out.length) throw new Error('Could not read the pictures of the clip.')
  return Float32Array.from(out)
}
/** Brightness, contrast, colour strength, warm-cold and green balance of the pictures after a grade. */
function stats(d: Float32Array, q: number[]): number[] {
  const [E, T, t, C, S] = q, e = 2 ** E, n = d.length / 3, cl = (v: number) => Math.max(0, Math.min(1, v))
  let l1 = 0, l2 = 0, sat = 0, warm = 0, green = 0
  for (let i = 0; i < d.length; i += 3) {
    let r = d[i] * e + T * 0.08 + t * 0.04, g = d[i + 1] * e - t * 0.08, b = d[i + 2] * e - (T * 0.08 - t * 0.04)
    r = (r - 0.5) * (1 + C) + 0.5; g = (g - 0.5) * (1 + C) + 0.5; b = (b - 0.5) * (1 + C) + 0.5
    const y = r * 0.2126 + g * 0.7152 + b * 0.0722
    r = cl(y + (r - y) * (1 + S)); g = cl(y + (g - y) * (1 + S)); b = cl(y + (b - y) * (1 + S))
    const l = r * 0.2126 + g * 0.7152 + b * 0.0722
    l1 += l; l2 += l * l; sat += Math.max(r, g, b) - Math.min(r, g, b); warm += r - b; green += g - (r + b) / 2
  }
  return [l1 / n, Math.sqrt(Math.max(0, l2 / n - (l1 / n) ** 2)), sat / n, warm / n, green / n]
}
function solve(A: number[][], y: number[]): number[] {
  const n = y.length, m = A.map((r, i) => [...r, y[i]])
  for (let i = 0; i < n; i++) {
    let p = i
    for (let r = i + 1; r < n; r++) if (Math.abs(m[r][i]) > Math.abs(m[p][i])) p = r
    ;[m[i], m[p]] = [m[p], m[i]]
    for (let r = 0; r < n; r++) if (r !== i) { const f = m[r][i] / (m[i][i] || 1e-12); for (let c = i; c <= n; c++) m[r][c] -= f * m[i][c] }
  }
  return m.map((r, i) => r[n] / (r[i] || 1e-12))
}
export async function match(b: any): Promise<Record<string, number>> {
  const want = stats(await looks(b.ref, +b.ref_in || 0, +b.ref_out || 0), KEYS.map((k) => +b.ref_adjust?.[k] || 0)), d = await looks(b.media, +b.in || 0, +b.out || 0)
  const err = (q: number[]) => stats(d, q).map((v, i) => (v - want[i]) / SCALE[i])
  let p = [0, 0, 0, 0, 0]
  for (let k = 0; k < 12; k++) {
    const e = err(p), J = p.map((_, j) => err(p.map((v, i) => (i === j ? v + 1e-3 : v))).map((v, i) => (v - e[i]) / 1e-3))  // J[j][i] = d err_i / d p_j
    const s = solve(p.map((_, r) => p.map((_, c) => J[r].reduce((n, v, i) => n + v * J[c][i], 0) + (r === c ? 0.02 : 0))), p.map((_, r) => J[r].reduce((n, v, i) => n + v * e[i], 0)))
    p = p.map((v, i) => Math.max(-LIM[i], Math.min(LIM[i], v - s[i])))
  }
  return Object.fromEntries(KEYS.map((k, i) => [k, +p[i].toFixed(3)]))
}

// ------------------------------------------------------------------ the beat of a song
export async function beats(id: string): Promise<{ bpm: number; beats: number[] }> {
  const m = need(id), snd = new Sounds(), HOP = 0.0125, on: number[] = [], prev = [0, 0, 0]
  try {
    for (let t = 0; t < Math.min(m.dur, 1200); t += 20) {
      const b = await snd.read(id, t, Math.min(m.dur, t + 20))
      if (!b) continue
      // bass, middle and treble on their own: a new sound in any of them counts
      const bands = await Promise.all((['lowpass', 'bandpass', 'highpass'] as const).map(async (type, i) => {
        const oc = new OfflineAudioContext(1, b.length, b.sampleRate), n = oc.createBufferSource(), f = oc.createBiquadFilter()
        f.type = type; f.frequency.value = [150, 900, 4000][i]; if (i === 1) f.Q.value = 0.5
        n.buffer = b; n.connect(f).connect(oc.destination); n.start(); return (await oc.startRendering()).getChannelData(0)
      }))
      const N = b.sampleRate * HOP, count = Math.round(Math.min(20, m.dur - t) / HOP)
      for (let k = 0; k < count; k++) {
        let v = 0
        bands.forEach((d, i) => { let e = 0; for (let q = Math.floor(k * N); q < Math.min(d.length, (k + 1) * N); q++) e += d[q] * d[q]; const l = Math.log10(e / N + 1e-6); v += Math.max(0, l - prev[i]) * [1.4, 1, 0.8][i]; prev[i] = l })
        on.push(v)
      }
    }
  } finally { snd.close() }
  const mean = on.reduce((n, v) => n + v, 0) / Math.max(1, on.length), sd = Math.sqrt(on.reduce((n, v) => n + (v - mean) ** 2, 0) / Math.max(1, on.length))
  if (on.length < 200 || sd < 1e-4) throw new Error('No clear beat found in this sound.')
  const f = on.map((v, i) => ((v + 0.5 * ((on[i - 1] || 0) + (on[i + 1] || 0))) / 2 - mean) / sd)
  let lag = 0, top = -Infinity
  const ac = (l: number) => { let s = 0; const a = Math.floor(l), k = l - a; for (let i = 0; i + a + 1 < f.length; i++) s += f[i] * (f[i + a] * (1 - k) + f[i + a + 1] * k); return s / (f.length - a) }
  for (let bpm = 60; bpm <= 200; bpm += 0.5) {  // songs near 120 a minute are the most likely
    const l = 60 / bpm / HOP, v = (ac(l) + 0.5 * ac(l * 2)) * Math.exp(-0.5 * (Math.log2(bpm / 120) / 0.9) ** 2)
    if (v > top) { top = v; lag = l }
  }
  const score = new Float32Array(f.length), from = new Int32Array(f.length).fill(-1)
  for (let i = 0; i < f.length; i++) {
    let best = 0
    for (let j = Math.max(0, Math.round(i - lag * 2)); j <= i - lag / 2; j++) { const v = score[j] - 100 * Math.log((i - j) / lag) ** 2; if (v > best) { best = v; from[i] = j } }
    score[i] = f[i] + best
  }
  let i = f.length - 1
  for (let j = Math.max(0, Math.round(f.length - lag)); j < f.length; j++) if (score[j] > score[i]) i = j
  const got: number[] = []
  for (; i >= 0; i = from[i]) got.unshift(+(i * HOP).toFixed(3))
  return { bpm: +(60 / (lag * HOP)).toFixed(1), beats: got }
}
