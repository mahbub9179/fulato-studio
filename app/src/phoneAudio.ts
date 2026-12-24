/** The sound of a Video Studio project, mixed on the phone itself (Web Audio), a few seconds at a time so long videos fit in memory. */
import * as M from 'mediabunny'
import { forExport } from './Editor'
import { clipStarts, getMedia, type PProject } from './phoneStudioApi'
import { VoiceDsp, hasVoice, wantLoud, type Voice } from './voiceDsp'
import { Chain, Desk } from './sound/dsp'
import { acts, mixActs, type Strip } from './sound/types'

export const RATE = 48000
type Item = { media: string; at: number; len: number; src: number; speed: number; vol: number; fi: number; fo: number; duck: number; talk: boolean; voice?: Voice; clean?: boolean; key: string; sfx?: Strip }

/** Everything on the timeline that makes a sound, with tracks and clips that are switched off left out. */
function items(p: PProject): Item[] {
  const fl = { ...forExport.FLAGS0, ...(p.tracks || {}) }, out: Item[] = []
  const add = (media: string, i: Omit<Item, 'media'>) => { if (i.vol > 0 && i.len > 0 && getMedia(media)?.sound) out.push({ media, ...i }) }
  const st = clipStarts(p.clips)
  if (!fl.V.mute) p.clips.forEach((c, k) => !c.off && add(c.media, { at: st[k], len: (c.out - c.in) / c.speed, src: c.in, speed: c.speed, vol: c.volume ?? 1, fi: c.fadeIn || 0, fo: c.fadeOut || 0, duck: 0, talk: true, voice: c.voice, clean: !!c.denoise, key: 'V', sfx: c.sfx }))
  for (const a of p.audio) if (!forExport.rowFlags(fl, 'A', a.row || 0).mute) add(a.media, { at: a.start, len: a.out - a.in, src: a.in, speed: 1, vol: a.volume ?? 1, fi: a.fadeIn || 0, fo: a.fadeOut || 0, duck: a.duck || 0, talk: !a.duck, voice: a.voice, clean: !!a.denoise, key: 'A' + (a.row || 0), sfx: a.sfx })
  for (const o of p.overlays || []) if (!o.key && !forExport.rowFlags(fl, 'O', o.row || 0).mute) add(o.media, { at: o.start, len: Math.min(o.dur, (getMedia(o.media)?.dur || 0) - (o.in || 0)), src: o.in || 0, speed: 1, vol: o.volume ?? 1, fi: 0, fo: 0, duck: 0, talk: false, key: 'O', sfx: o.sfx })
  return out
}

/** Changes how long a sound is without changing its pitch (WSOLA: overlapping pieces, each moved to where it fits best).
 *  With `curve`, `secs` long: which second of the sound plays at each second of the result. */
export function stretch(b: AudioBuffer, speed: number, curve?: { secs: number; at: (t: number) => number }): AudioBuffer {
  const N = 2048, H = N / 2, S = 512, len = Math.max(N, Math.floor(curve ? curve.secs * b.sampleRate : b.length / speed)), out = new AudioBuffer({ length: len, numberOfChannels: b.numberOfChannels, sampleRate: b.sampleRate })
  const src = Array.from({ length: b.numberOfChannels }, (_, c) => b.getChannelData(c)), dst = src.map((_, c) => out.getChannelData(c)), m = src[0]
  const win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N))
  let prev = 0
  for (let o = 0, k = 0; o < len; o += H, k++) {
    const want = Math.round(curve ? curve.at(o / b.sampleRate) * b.sampleRate : k * H * speed)
    let best = Math.max(0, Math.min(b.length - N, want))
    if (k > 0) {  // compare with what would have followed the last piece
      let top = -Infinity
      const at = prev + H
      for (let d = -S; d <= S; d += 8) {
        const q = want + d
        if (q < 0 || q + N > b.length || at + H > b.length) continue
        let s = 0, e = 1e-6
        for (let i = 0; i < H; i += 8) { s += m[q + i] * m[at + i]; e += m[q + i] * m[q + i] }
        const v = s / Math.sqrt(e)
        if (v > top) { top = v; best = q }
      }
    }
    prev = best
    src.forEach((x, c) => { for (let i = 0; i < N && o + i < len && best + i < x.length; i++) dst[c][o + i] += x[best + i] * (k === 0 && i < H ? 1 : win[i]) })
  }
  return out
}

/** Opens sound files once and reads any part of them. */
export class Sounds {
  private open_ = new Map<string, InstanceType<typeof M.Input>>()
  async read(id: string, s0: number, s1: number): Promise<AudioBuffer | null> {
    const m = getMedia(id)
    if (!m) return null
    if (!this.open_.has(id)) this.open_.set(id, new M.Input({ source: new M.BlobSource(m.blob), formats: M.ALL_FORMATS }))
    const track = await this.open_.get(id)!.getPrimaryAudioTrack()
    if (!track || !(await track.canDecode())) return null
    let buf: AudioBuffer | null = null
    for await (const w of new M.AudioBufferSink(track).buffers(Math.max(0, s0 - 0.05), s1 + 0.05)) {
      const r = w.buffer.sampleRate
      buf ??= new AudioBuffer({ length: Math.max(1, Math.ceil((s1 - s0 + 0.05) * r)), numberOfChannels: Math.min(2, w.buffer.numberOfChannels), sampleRate: r })
      const pos = Math.round((w.timestamp - s0) * r), to = Math.max(0, pos)
      for (let ch = 0; ch < buf.numberOfChannels && to < buf.length; ch++) {
        const d = w.buffer.getChannelData(ch).subarray(Math.max(0, -pos)).subarray(0, buf.length - to)
        if (d.length) buf.copyToChannel(d as Float32Array<ArrayBuffer>, ch, to)
      }
    }
    return buf
  }
  close() { this.open_.forEach((i) => i.dispose()); this.open_.clear() }
}

/** How loud a sound is (LUFS), with the quiet parts left out as EBU R128 does; -99 when there is nothing to hear. */
const lufs = (l: number[]) => -0.691 + 10 * Math.log10(l.reduce((n, v) => n + v, 0) / Math.max(1, l.length) + 1e-12)
function loudness(pow: number[]): number {
  const loud = pow.filter((v) => lufs([v]) > -70), rel = lufs(loud) - 10, l = loud.filter((v) => lufs([v]) > rel)
  return l.length ? lufs(l) : -99
}
const gains = new Map<string, Promise<number>>()
/** The level a file needs, after its effects, to be as loud as its setting asks. Measured once, on up to a minute of it. */
export function voiceGain(id: string, v: Voice | undefined, clean: boolean): Promise<number> {
  const want = wantLoud(v, clean), key = JSON.stringify([id, { ...v, lim: 0 }, clean])
  if (!want) return Promise.resolve(1)
  if (!gains.has(key)) gains.set(key, (async () => {
    const dur = getMedia(id)?.dur || 0, snd = new Sounds(), pow: number[] = [], n = Math.min(4, Math.ceil(dur / 15))
    try {
      for (let k = 0; k < n; k++) {
        const t = n < 2 ? 0 : (k * (dur - 15)) / (n - 1), b = await snd.read(id, t, Math.min(dur, t + 15))
        if (b) { const x = await flat(b); new VoiceDsp({ ...v, loud: false, lim: false }, clean).run(x.getChannelData(0), x.getChannelData(1)); pow.push(...(await kWeighted(x))) }
      }
    } finally { snd.close() }
    const l = loudness(pow)
    return l < -90 ? 1 : Math.max(0.05, Math.min(12, 10 ** ((want - l) / 20)))
  })().catch(() => { gains.delete(key); return 1 }))
  return gains.get(key)!
}
/** Any sound as 48 kHz stereo. */
async function flat(b: AudioBuffer, secs = b.duration, rate = 1): Promise<AudioBuffer> {
  const oc = new OfflineAudioContext(2, Math.max(1, Math.round(secs * RATE)), RATE), n = oc.createBufferSource()
  n.buffer = b; n.playbackRate.value = rate; n.connect(oc.destination); n.start(); return oc.startRendering()
}

export class Mixer {
  private list: Item[]
  private snd = new Sounds()
  private slow = new Map<Item, Promise<AudioBuffer | null>>()
  private speech: number[][] = []
  private fx = new Map<Item, { dsp: VoiceDsp; at: number }>()
  private gain = 1
  private desk: Desk | null = null
  private own = new Map<Item, Chain>()
  constructor(private p: PProject) { this.list = items(p); this.plug() }
  /** The mixer, when the project uses it. */
  private plug() { this.own.clear(); this.desk = null; if (!mixActs(this.p.mix) && !this.list.some((i) => acts(i.sfx))) return; this.desk = new Desk(RATE); this.desk.set(this.p.mix || {}); for (const i of this.list) if (acts(i.sfx)) { const c = new Chain(RATE); c.set(i.sfx!); this.own.set(i, c) } }
  get heard() { return this.list.length > 0 }
  /** Works out ducking (where people talk) and, when asked, the loudness of the part that is exported. */
  async prepare(a: number, b: number, stop: () => void) {
    if (this.list.some((i) => i.duck)) this.speech = await speechRegions(this.p)
    const want = this.p.master?.lufs
    if (!want || !this.heard) return
    const pow: number[] = []
    for (let t = a; t < b; t += 5) { stop(); pow.push(...(await kWeighted(await this.mix(t, Math.min(5, b - t))))) }
    const l = loudness(pow)
    if (l > -90) this.gain = Math.min(8, 10 ** ((want - l) / 20))
    this.fx.clear(); this.plug()
  }
  /** [t, t + secs) of an item, before its volume. */
  private async part(i: Item, t: number, secs: number): Promise<AudioBuffer | null> {
    const s0 = i.src + (t - i.at) * i.speed
    if (i.speed === 1 || i.len * i.speed > 180) { const b = await this.snd.read(i.media, s0, s0 + secs * i.speed); return b && flat(b, secs, i.speed) }
    if (!this.slow.has(i)) this.slow.set(i, this.snd.read(i.media, i.src, i.src + i.len * i.speed).then((x) => x && stretch(x, i.speed)))
    const b = await this.slow.get(i)!
    if (!b) return null
    const oc = new OfflineAudioContext(2, Math.max(1, Math.round(secs * RATE)), RATE), n = oc.createBufferSource()
    n.buffer = b; n.connect(oc.destination); n.start(0, t - i.at); return oc.startRendering()
  }
  /** The same with its sound effects. They carry on from the piece before, so echoes do not stop at the joins. */
  private async changed(i: Item, t: number, secs: number): Promise<AudioBuffer | null> {
    let st = this.fx.get(i)
    if (!st || Math.abs(st.at - t) > 1e-3) {
      const dsp = new VoiceDsp(i.voice || {}, !!i.clean, await voiceGain(i.media, i.voice, !!i.clean)), pre = Math.min(t - i.at, 2) + dsp.late / RATE
      st = { dsp, at: t }; this.fx.set(i, st)
      const x = pre > 0 && await this.part(i, t + dsp.late / RATE - pre, pre)  // the start comes out late, and a start in the middle has echoes already
      if (x) dsp.run(x.getChannelData(0), x.getChannelData(1))
    }
    const x = await this.part(i, t + st.dsp.late / RATE, secs)
    if (x) st.dsp.run(x.getChannelData(0), x.getChannelData(1))
    st.at = t + secs; return x
  }
  /** One item's sound on its way to `end`, at its place in [from, from + secs). */
  private async place(i: Item, from: number, secs: number, oc: OfflineAudioContext, end: AudioNode) {
    const a = Math.max(from, i.at), b = Math.min(from + secs, i.at + i.len)
    if (b <= a) return
    let buf: AudioBuffer | null, off = 0
    const n = oc.createBufferSource(), g = oc.createGain()
    if (hasVoice(i.voice, i.clean)) buf = await this.changed(i, a, b - a)
    else if (i.speed !== 1 && i.len * i.speed <= 180) {
      if (!this.slow.has(i)) this.slow.set(i, this.snd.read(i.media, i.src, i.src + i.len * i.speed).then((x) => x && stretch(x, i.speed)))
      buf = await this.slow.get(i)!; off = a - i.at
    } else { const s0 = i.src + (a - i.at) * i.speed; buf = await this.snd.read(i.media, s0, s0 + (b - a) * i.speed); n.playbackRate.value = i.speed }
    if (!buf) return
    const vol = (t: number) => i.vol * forExport.fadeGain(t - i.at, i.len, i.fi, i.fo) * (i.duck ? 1 - (1 - 10 ** (-i.duck / 20)) * forExport.duckAt(this.speech, t) : 1)
    g.gain.setValueAtTime(vol(a), 0)
    if (i.fi || i.fo || i.duck) for (let t = a; t < b; t += 0.04) g.gain.linearRampToValueAtTime(vol(Math.min(b, t + 0.04)), Math.min(b, t + 0.04) - from)
    n.buffer = buf; n.connect(g).connect(end); n.start(a - from, off); n.stop(b - from)
  }
  /** Sound of [from, from + secs) of the timeline. */
  async mix(from: number, secs: number): Promise<AudioBuffer> {
    const oc = new OfflineAudioContext(2, Math.max(1, Math.round(secs * RATE)), RATE)
    let end: AudioNode = oc.destination
    if (this.gain !== 1) {  // peaks that the new level would cut off are rounded instead
      const sh = oc.createWaveShaper(), g = oc.createGain(); g.gain.value = this.gain / 4; sh.oversample = '2x'
      sh.curve = Float32Array.from({ length: 4097 }, (_, i) => { const v = ((i - 2048) / 2048) * 4, a = Math.abs(v); return Math.sign(v) * (a < 0.7 ? a : 0.7 + 0.2 * Math.tanh((a - 0.7) / 0.2)) })
      g.connect(sh).connect(oc.destination); end = g
    }
    if (this.desk) {  // through the mixer: every track by itself, then the desk
      const n = Math.round(secs * RATE), sum = new Map<string, [Float32Array, Float32Array]>(), N = 256
      for (const i of this.list) {
        const c = this.own.get(i); if (i.at >= from + secs || (i.at + i.len <= from && !c)) continue
        const o = new OfflineAudioContext(2, n, RATE); await this.place(i, from, secs, o, o.destination); const b = await o.startRendering(), l = b.getChannelData(0), r = b.getChannelData(1)
        if (c) for (let k = 0; k < n; k += N) c.run(l.subarray(k, k + N), r.subarray(k, k + N), Math.min(N, n - k), from + k / RATE)
        const s = sum.get(i.key); if (!s) sum.set(i.key, [l, r]); else for (let k = 0; k < n; k++) { s[0][k] += l[k]; s[1][k] += r[k] }
      }
      const out = new AudioBuffer({ length: n, numberOfChannels: 2, sampleRate: RATE }), L = out.getChannelData(0), R = out.getChannelData(1)
      for (let k = 0; k < n; k += N) this.desk.run(new Map([...sum].map(([q, [l, r]]) => [q, [l.subarray(k, k + N), r.subarray(k, k + N)]])), L.subarray(k, k + N), R.subarray(k, k + N), Math.min(N, n - k), from + k / RATE)
      const src = oc.createBufferSource(); src.buffer = out; src.connect(end); src.start()
    } else for (const i of this.list) await this.place(i, from, secs, oc, end)
    for (const i of this.slow.keys()) if (i.at + i.len < from) { this.slow.delete(i); this.fx.delete(i) }
    return oc.startRendering()
  }
  close() { this.snd.close(); this.slow.clear(); this.fx.clear() }
}

/** Power of 0.4 s blocks after the K-weighting filters (how loud people hear it). */
async function kWeighted(b: AudioBuffer): Promise<number[]> {
  const oc = new OfflineAudioContext(2, b.length, b.sampleRate), n = oc.createBufferSource(), s = oc.createBiquadFilter(), h = oc.createBiquadFilter()
  s.type = 'highshelf'; s.frequency.value = 1682; s.gain.value = 4; h.type = 'highpass'; h.frequency.value = 38; h.Q.value = -6
  n.buffer = b; n.connect(s).connect(h).connect(oc.destination); n.start()
  const r = await oc.startRendering(), L = r.getChannelData(0), R = r.getChannelData(1), N = Math.round(0.4 * b.sampleRate), out: number[] = []
  for (let i = 0; i + N <= r.length; i += N) { let e = 0; for (let k = i; k < i + N; k += 2) e += L[k] * L[k] + R[k] * R[k]; out.push((e * 2) / N) }
  return out
}

/** Where people talk (or anything but ducked music makes sound): [[start, end], ...], as studio.speech_regions does on the PC. */
export async function speechRegions(p: PProject): Promise<number[][]> {
  const on: number[][] = [], snd = new Sounds()
  try {
    for (const i of items(p).filter((x) => x.talk)) {
      const lv: number[] = [], secs = i.len * i.speed
      for (let t = 0; t < secs; t += 20) {
        const b = await snd.read(i.media, i.src + t, i.src + Math.min(secs, t + 20))
        const d = b?.getChannelData(0), n = b ? b.sampleRate / 20 : 0
        for (let k = 0; k < Math.min(20, secs - t) * 20; k++) {
          let e = 0, c = 0
          if (d) for (let q = Math.floor(k * n); q < Math.min(d.length, (k + 1) * n); q += 4) { e += d[q] * d[q]; c++ }
          lv.push(10 * Math.log10(e / Math.max(1, c) + 1e-10) + 20 * Math.log10(Math.max(i.vol, 1e-3)))
        }
      }
      const gate = Math.max(-42, Math.max(...lv.slice(0, 1e5)) - 32)
      let from = -1
      for (let k = 0; k <= lv.length; k++) {
        const loud = k < lv.length && lv[k] > gate
        if (loud && from < 0) from = k
        if (!loud && from >= 0) { on.push([i.at + from / 20 / i.speed, i.at + k / 20 / i.speed + 0.25]); from = -1 }
      }
    }
  } finally { snd.close() }
  on.sort((a, b) => a[0] - b[0])
  const out: number[][] = []
  for (const [a, b] of on) { const l = out[out.length - 1]; if (l && a - l[1] < 0.8) l[1] = Math.max(l[1], b); else out.push([a, b]) }
  return out.filter(([a, b]) => b - a >= 0.2).slice(0, 2000).map((r) => r.map((v) => +v.toFixed(2)))
}
