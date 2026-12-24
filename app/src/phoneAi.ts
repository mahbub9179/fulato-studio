/** Video Studio AI tools on the phone itself: background removal, reframing, following, lining up cameras, retouch and smooth
 *  slow motion. The models are small, free and fetched only when a tool is used (ondevice.ts); no picture leaves the phone. */
import * as M from 'mediabunny'
import { MODELS, applyMask, cutPicture, faces, hasModel, lanes, modelFile, subjectMask, type Face } from './ondevice'
import { hasDeviceVoice, langOfText, phoneVoices, voiceFile } from './deviceVoice'
import { lineUp } from './dsp'
import { Sounds } from './phoneAudio'
import { addMedia, getMedia, type PMedia, type PProject } from './phoneStudioApi'
import { canvas, eachFrame, need, open, remake, stem, tellBusy } from './phoneMake'
import { Flow, Skin } from './phoneGl'

const LONG = 90
/** The part of a video a tool works on; long parts would take a phone too long. */
function part(m: PMedia, at: number, to: number, max = LONG): [number, number] {
  const a = Math.max(0, Math.min(at || 0, m.dur - 0.1)), b = Math.min(m.dur, to > a ? to : m.dur)
  if (b - a > max) throw new Error(`On a phone this works on up to ${max} seconds. Split the clip and use it on the part you need.`)
  return [a, b]
}
const pct = (what: string) => { let last = -1; return (p: number) => { const n = Math.min(99, Math.floor(p * 100)); if (n > last) { last = n; tellBusy(`${what} ${n}%`) } } }
/** Pictures of a video at these times, small enough to look at. */
async function* stills(m: PMedia, times: number[], max: number): AsyncGenerator<[number, HTMLCanvasElement]> {
  const k = Math.min(1, max / Math.max(m.w, m.h)), c = canvas(m.w * k, m.h * k), x = c.getContext('2d', { willReadFrequently: true })!
  if (m.kind === 'image') { const b = await createImageBitmap(m.blob); x.drawImage(b, 0, 0, c.width, c.height); b.close(); yield [0, c]; return }
  const input = open(m)
  try {
    let i = 0
    for await (const s of new M.VideoSampleSink((await input.getPrimaryVideoTrack())!).samplesAtTimestamps(times)) { const t = times[i++]; if (!s) continue; s.draw(x, 0, 0, c.width, c.height); s.close(); yield [t, c] }
  } finally { input.dispose() }
}
const steps = (a: number, b: number, per: number) => { const n = Math.max(1, Math.ceil((b - a) * per)); return Array.from({ length: n + 1 }, (_, i) => Math.min(b - 0.02, a + (i * (b - a)) / n)) }

// ------------------------------------------------------------------ remove background
const PER = 6  // the subject is looked for this many times a second; frames in between get a mix of the masks around them
/** The subject of every part of the video, 320 x 320, one byte a point. */
async function masks(m: PMedia, a: number, b: number, on: (p: number) => void) {
  const times = steps(a, b, PER), got: { t: number; m: Uint8Array }[] = [], L = lanes(), free = Array.from({ length: L }, (_, i) => i), going = new Set<Promise<void>>()
  await modelFile(MODELS.cutout, (p) => tellBusy(`Downloading the free model… ${Math.round(p)}%`))
  let n = 0
  for await (const [t, c] of stills(m, times, 640)) {
    const lane = free.pop()!, at = { t, m: new Uint8Array(0) }  // several pictures at the same time, one per copy of the model
    got.push(at)
    const job: Promise<void> = subjectMask(c, undefined, undefined, lane).then((v) => { at.m = Uint8Array.from(v, (q) => Math.round(q * 255)); on(++n / times.length); free.push(lane); going.delete(job) })
    going.add(job)
    if (!free.length) await Promise.race(going)
  }
  await Promise.all(going)
  if (!got.length) throw new Error('Could not read the pictures of the clip.')
  const out = new Float32Array(320 * 320)
  let i = 0
  return (t: number) => {
    while (i > 0 && got[i].t > t) i--
    while (i < got.length - 1 && got[i + 1].t <= t) i++
    const p = got[i], n = got[Math.min(got.length - 1, i + 1)], k = n.t > p.t ? Math.max(0, Math.min(1, (t - p.t) / (n.t - p.t))) : 0
    for (let q = 0; q < out.length; q++) out[q] = (p.m[q] + (n.m[q] - p.m[q]) * k) / 255
    return out
  }
}
export async function cutout(m: PMedia, at: number, to: number): Promise<PMedia> {
  if (m.kind === 'audio') throw new Error('Pick a video or picture clip.')
  if (m.kind === 'image') return addMedia(await cutPicture(m.blob, { onPct: (p) => tellBusy(`Downloading the free model… ${Math.round(p)}%`) }), `${stem(m)} cutout.png`, true)
  const [a, b] = part(m, at, to), on = pct('Removing the background…'), mask = await masks(m, a, b, (p) => on(p * 0.6))
  return remake(m, 'cutout', async (k) => {
    const pic = canvas(k.W, k.H), px = pic.getContext('2d')!
    await eachFrame(m, k, (s) => { s.draw(px, 0, 0, k.W, k.H); applyMask(k.x.canvas, pic, mask(s.timestamp)); on(0.6 + (0.4 * (s.timestamp - a)) / (b - a)) }, a, b)
  }, { clear: true, max: 1280 })
}
let got = -1, fault = ''  // bytes of the model fetched so far, while it is being downloaded
export async function cutoutState(start = false) {
  if (start && got < 0) {
    got = 0; fault = ''
    void modelFile(MODELS.cutout, (p) => { got = (MODELS.cutout.size * p) / 100 }).catch((e) => { fault = String(e?.message || e) }).finally(() => { got = -1 })
  }
  return { installed: await hasModel(MODELS.cutout), libs: true, gpu: false, size_bytes: MODELS.cutout.size, downloading: got >= 0, done_bytes: Math.max(0, got), error: fault }
}

// ------------------------------------------------------------------ text to speech, with the phone's own voices
export async function voices() {
  if (!hasDeviceVoice()) return []
  const l = await phoneVoices().catch(() => []), name = new Intl.DisplayNames(['en'], { type: 'language' }), n: Record<string, number> = {}
  const own = l.map((v) => { let t = v.lang; try { t = name.of(v.lang) || v.lang } catch { /* an odd language code */ } n[t] = (n[t] || 0) + 1; return { id: v.id, name: `${t} ${n[t]}${v.online ? ' (needs internet)' : ''}` } })
  return [{ id: 'auto', name: 'Automatic (the language of the text)' }, ...own.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))]
}
export async function speak(b: any): Promise<PMedia> {
  const text = String(b.text || '').trim().slice(0, 2000)
  if (!text) throw new Error('Type what to say first.')
  if (!hasDeviceVoice()) throw new Error('Text to speech needs the newest Fulato Studio app. Update the app and try again.')
  const wav = await voiceFile({ text, rate: Math.max(0.5, Math.min(2, +b.speed || 1)), ...(b.voice && b.voice !== 'auto' ? { voice: String(b.voice) } : { lang: langOfText(text) || navigator.language || 'en-US' }) })
  return addMedia(wav, `Voice ${text.replace(/[^\p{L}\p{N}\p{M} ]+/gu, '').trim().slice(0, 24) || 'over'}.wav`, true)
}

// ------------------------------------------------------------------ auto reframe (fulato_studio/studio_ai.py subject, focus_for)
/** Where the main subject is, 0 to 1 across and down: a face first, otherwise what stands out. */
async function subject(m: PMedia, a: number, b: number): Promise<[number, number, boolean]> {
  const f: [number, number][] = [], o: [number, number][] = [], n = 5
  for await (const [, c] of stills(m, Array.from({ length: n }, (_, i) => a + (b - a) * (0.1 + (0.8 * i) / (n - 1))), 640)) {
    const all = await faces(c), top = all.sort((p, q) => q.w * q.h - p.w * p.h)[0]
    if (top) { f.push([top.x + top.w / 2, top.y + top.h / 2]); continue }
    if (o.length > 1) continue
    const v = await subjectMask(c)
    let s = 0, x = 0, y = 0
    v.forEach((q, i) => { s += q; x += q * (i % 320); y += q * Math.floor(i / 320) })
    if (s / v.length > 0.004) o.push([x / s / 320, y / s / 320])
  }
  const l = f.length ? f : o, mid = (i: 0 | 1) => l.map((p) => p[i]).sort((p, q) => p - q)[Math.floor(l.length / 2)]
  return l.length ? [mid(0), mid(1), !!f.length] : [0.5, 0.5, false]
}
export function focusFor(sw: number, sh: number, fw: number, fh: number, x: number, y: number, face: boolean): { fx: number; fy: number } {
  const sa = sw / Math.max(sh, 1), fa = fw / Math.max(fh, 1)
  const pos = (c: number, p: number, at = 0.5) => (p >= 0.999 ? 0.5 : +(Math.min(Math.max(c - p * at, 0), 1 - p) / (1 - p)).toFixed(3))
  return sa > fa ? { fx: pos(x, fa / sa), fy: 0.5 } : { fx: 0.5, fy: pos(y, sa / fa, face ? 0.36 : 0.5) }
}
export async function reframe(p: PProject, step: (s: string) => void) {
  const l = p.clips.filter((c) => ['video', 'image'].includes(getMedia(c.media)?.kind || '')), focus: Record<string, { fx: number; fy: number }> = {}
  for (const [i, c] of l.entries()) {
    step(`Finding the subject in clip ${i + 1} of ${l.length}…`)
    const m = getMedia(c.media)!, [x, y, face] = await subject(m, c.in, c.out)
    focus[c.id] = focusFor(m.w, m.h, p.w, p.h, x, y, face)
  }
  return { focus }
}

// ------------------------------------------------------------------ follow an object or a face
type Pt = [number, number, number]
export async function track(b: any): Promise<{ pts: Pt[]; lost: number }> {
  const m = need(String(b.media))
  if (m.kind !== 'video') throw new Error('Tracking works on video clips.')
  const t0 = Math.max(0, Math.min(+b.from || 0, m.dur - 0.1)), t1 = Math.max(t0 + 0.1, Math.min(+b.to || 0, m.dur, t0 + 60))
  const box = Array.isArray(b.box) && b.box.length === 4 ? (b.box as number[]).map((v) => Math.min(1, Math.max(0, +v || 0))) : null
  const on = pct(b.face ? 'Following the face…' : 'Following the object…'), pts: Pt[] = []
  let lost = 0, n = 0, last: [number, number] | null = null
  const add = (t: number, c: [number, number] | null) => {
    n++; on((t - t0) / (t1 - t0))
    if (!c) lost++
    const now: [number, number] | null = c && last ? [last[0] * 0.15 + c[0] * 0.85, last[1] * 0.15 + c[1] * 0.85] : c || last
    if (now) { last = now; pts.push([+t.toFixed(3), +now[0].toFixed(4), +now[1].toFixed(4)]) }
  }
  if (b.face) {
    const at = box ? [box[0] + box[2] / 2, box[1] + box[3] / 2] : null
    for await (const [t, c] of stills(m, steps(t0, t1, 8), 640)) {
      const l = await faces(c), mid = (f: Face): [number, number] => [f.x + f.w / 2, f.y + f.h / 2], ref: number[] | null = last || at
      const best = ref ? l.sort((p, q) => Math.hypot(mid(p)[0] - ref[0], mid(p)[1] - ref[1]) - Math.hypot(mid(q)[0] - ref[0], mid(q)[1] - ref[1]))[0] : l.sort((p, q) => q.w * q.h - p.w * p.h)[0]
      add(t, best ? mid(best) : null)
    }
  } else {
    if (!box) throw new Error('Choose what to follow first.')
    let f: Follow | null = null
    for await (const [t, c] of stills(m, steps(t0, t1, 15), 360)) {
      const g = grey(c)
      if (!f) { f = new Follow(g, c.width, c.height, box); add(t, [box[0] + box[2] / 2, box[1] + box[3] / 2]) } else add(t, f.next(g))
    }
  }
  if (pts.length < 2) throw new Error(b.face ? 'No face was found in that part of the video.' : 'Nothing could be followed there.')
  return { pts, lost: +(lost / Math.max(1, n)).toFixed(3) }
}
/** The picture as three planes (brightness and two colours), so a red ball on grass is easy to tell apart. */
function grey(c: HTMLCanvasElement): Float32Array[] {
  const d = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data, n = d.length / 4, y = new Float32Array(n), u = new Float32Array(n), v = new Float32Array(n)
  for (let i = 0; i < n; i++) { const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2]; y[i] = r * 0.3 + g * 0.59 + b * 0.11; u[i] = r - g; v[i] = b - g }
  return [y, u, v]
}
/** Finds the same small picture again in the next frame: normalised correlation around where it was, in three sizes. */
class Follow {
  private G = 20; private x: number; private y: number; private w: number; private h: number; private vx = 0; private vy = 0
  private first: Float32Array; private now: Float32Array
  constructor(p: Float32Array[], private W: number, private H: number, b: number[]) {
    this.w = Math.max(8, b[2] * W); this.h = Math.max(8, b[3] * H); this.x = (b[0] + b[2] / 2) * W; this.y = (b[1] + b[3] / 2) * H
    this.first = this.cut(p, this.x, this.y, 1); this.now = this.first.slice()
  }
  /** The box as G x G points of three planes, each with its average taken out, length 1. */
  private cut(p: Float32Array[], cx: number, cy: number, z: number): Float32Array {
    const { G, W, H } = this, o = new Float32Array(G * G * 3), w = this.w * z, h = this.h * z
    let e = 0
    for (let q = 0; q < 3; q++) {
      const at = q * G * G, s = p[q]
      let sum = 0
      for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
        const X = Math.max(0, Math.min(W - 1, Math.round(cx + ((i + 0.5) / G - 0.5) * w))), Y = Math.max(0, Math.min(H - 1, Math.round(cy + ((j + 0.5) / G - 0.5) * h)))
        const v = s[Y * W + X]; o[at + j * G + i] = v; sum += v
      }
      sum /= G * G
      for (let i = 0; i < G * G; i++) { o[at + i] -= sum; e += o[at + i] ** 2 }
    }
    const k = 1 / Math.sqrt(e + 1e-3)
    for (let i = 0; i < o.length; i++) o[i] *= k
    return o
  }
  private score(c: Float32Array) { let a = 0, b = 0; for (let i = 0; i < c.length; i++) { a += c[i] * this.now[i]; b += c[i] * this.first[i] } return a * 0.6 + b * 0.4 }
  next(p: Float32Array[]): [number, number] | null {
    const R = Math.max(10, Math.max(this.w, this.h) * 0.7), S = Math.max(1, Math.round(Math.min(this.w, this.h) / 12)), px = this.x + this.vx, py = this.y + this.vy
    let best = -1, bx = px, by = py, bz = 1
    const look = (x: number, y: number, z: number) => {
      if (x < 0 || y < 0 || x > this.W || y > this.H) return
      const s = this.score(this.cut(p, x, y, z)) - 0.02 * (Math.hypot(x - px, y - py) / R)
      if (s > best) { best = s; bx = x; by = y; bz = z }
    }
    for (let y = -R; y <= R; y += S * 2) for (let x = -R; x <= R; x += S * 2) look(px + x, py + y, 1)
    for (let q = S; q >= 0.5; q /= 2) { const cx = bx, cy = by; for (const j of [-q, 0, q]) for (const i of [-q, 0, q]) look(cx + i, cy + j, bz) }
    for (const z of [0.94, 1.06]) look(bx, by, z)
    if (best < 0.45) { this.vx *= 0.5; this.vy *= 0.5; return null }
    this.vx = (bx - this.x) * 0.6; this.vy = (by - this.y) * 0.6; this.x = bx; this.y = by; this.w *= bz; this.h *= bz
    if (best > 0.7) { const c = this.cut(p, bx, by, 1); for (let i = 0; i < c.length; i++) this.now[i] += (c[i] - this.now[i]) * 0.12 }  // it changes slowly: turning, light
    return [bx / this.W, by / this.H]
  }
}

// ------------------------------------------------------------------ multicam: line the angles up by their sound
const HZ = 100, SECS = 600
/** How strongly new sounds start, 100 times a second (first 10 minutes). */
async function onsets(snd: Sounds, m: PMedia): Promise<Float32Array> {
  const n = Math.floor(Math.min(SECS, m.dur) * HZ), e = new Float32Array(n)
  for (let t = 0; t < n / HZ; t += 20) {
    const b = await snd.read(m.id, t, Math.min(n / HZ, t + 20)); if (!b) continue
    const d = b.getChannelData(0), k = b.sampleRate / HZ
    for (let i = 0; i < 20 * HZ && t * HZ + i < n; i++) { let s = 0; for (let q = Math.floor(i * k); q < Math.min(d.length, (i + 1) * k); q++) s += d[q] * d[q]; e[t * HZ + i] = Math.log10(s / k + 1e-6) }
  }
  const o = new Float32Array(n)
  for (let i = 1; i < n; i++) o[i] = Math.max(-0.4, Math.min(1.5, e[i] - e[i - 1]))
  const avg = o.reduce((a, v) => a + v, 0) / Math.max(1, n)
  return o.map((v) => v - avg)
}
export async function multicam(ids: string[]) {
  ids = ids.map(String).slice(0, 9)
  if (ids.length < 2 || new Set(ids).size !== ids.length) throw new Error('Choose two to nine different video clips.')
  const l = ids.map((i) => { const m = need(i); if (m.kind !== 'video') throw new Error('Every angle must be one of your video clips.'); if (!m.sound) throw new Error(`“${m.name}” has no sound, so it can't be lined up by sound.`); if (m.dur < 1) throw new Error('A clip is too short to line up (less than one second of sound).'); return m })
  const snd = new Sounds()
  try {
    const base = await onsets(snd, l[0]), out = [{ media: ids[0], off: 0, sure: 1 }]
    for (const m of l.slice(1)) {
      const { lag, sure } = lineUp(base, await onsets(snd, m))
      out.push({ media: m.id, off: +(await exact(snd, l[0], m, lag / HZ)).toFixed(3), sure: +sure.toFixed(3) })
    }
    return { angles: out }
  } finally { snd.close() }
}
/** The same place found again on the sound itself, to a fraction of a frame. */
async function exact(snd: Sounds, a: PMedia, b: PMedia, off: number): Promise<number> {
  const s = Math.max(0, off), e = Math.min(a.dur, b.dur + off, s + 12)
  if (e - s < 0.5) return off
  const A = await snd.read(a.id, s, e), B = await snd.read(b.id, s - off, e - off); if (!A || !B) return off
  const to8k = (x: AudioBuffer) => { const d = x.getChannelData(0), k = x.sampleRate / 8000, o = new Float32Array(Math.floor(d.length / k)); for (let i = 0; i < o.length; i++) { let v = 0, n = 0; for (let q = Math.floor(i * k); q < (i + 1) * k && q < d.length; q++) { v += d[q]; n++ } o[i] = v / Math.max(1, n) } return o }
  const x = to8k(A), y = to8k(B), R = 320
  let best = 0, top = 0
  for (let d = -R; d <= R; d++) { let v = 0; for (let i = R; i < Math.min(x.length, y.length) - R; i++) v += x[i + d] * y[i]; if (v > top) { top = v; best = d } }
  return off + best / 8000
}

// ------------------------------------------------------------------ face and skin retouch
export async function retouch(m: PMedia, op: string, at: number, to: number): Promise<PMedia> {
  const q = /^retouch-(\d+)-(\d+)(?:-([fsc])-(\d+)-(\d+))?$/.exec(op)
  if (!q || m.kind === 'audio') throw new Error('Pick a video or picture clip.')
  const o = { smooth: +q[1] / 100, bright: +q[2] / 100, where: (q[3] || 'c') as 'f' | 's' | 'c', slim: +(q[4] || 0) / 100, body: +(q[5] || 0) / 100 }
  const name = op.replace('retouch-', 'retouch '), who = o.where !== 'c' || o.slim > 0 || o.body > 0, person = o.where === 's' || o.body > 0
  if (m.kind === 'image') {
    const b = await createImageBitmap(m.blob), k = Math.min(1, 4096 / Math.max(b.width, b.height)), c = canvas(b.width * k, b.height * k), x = c.getContext('2d')!
    x.drawImage(b, 0, 0, c.width, c.height); b.close()
    const f = who ? await faces(c) : [], gl = new Skin(c.width, c.height)
    if (o.where === 'f' && !f.length) throw new Error('No face was found in this picture. Choose “All skin tones” instead.')
    try { x.drawImage(gl.run(c, o, f, person ? await subjectMask(c) : null), 0, 0) } finally { gl.close() }
    return addMedia(await new Promise<Blob>((ok, no) => c.toBlob((r) => (r ? ok(r) : no(new Error('The phone ran out of memory for this picture.'))), 'image/png')), `${stem(m)} ${name}.png`, true)
  }
  const [a, b] = part(m, at, to), on = pct('Retouching…'), body = person ? await masks(m, a, b, (p) => on(p * 0.4)) : null, seen: { t: number; f: Face[] }[] = []
  if (who) for await (const [t, c] of stills(m, steps(a, b, 10), 640)) { seen.push({ t, f: await faces(c) }); on((person ? 0.4 : 0) + 0.2 * ((t - a) / (b - a))) }
  if (o.where === 'f' && !seen.some((s) => s.f.length)) throw new Error('No face was found in this clip. Choose “All skin tones” instead.')
  let i = 0, held: Face[] = []
  const at_ = (t: number): Face[] => {  // the faces around this moment, moved smoothly; one that is missed for a moment stays
    while (i < seen.length - 1 && seen[i + 1].t <= t) i++
    const p = seen[i]?.f.length ? seen[i].f : seen[i + 1]?.f || [], n = seen[i + 1], k = n ? Math.max(0, Math.min(1, (t - seen[i].t) / (n.t - seen[i].t))) : 0
    const now = p.map((f) => {
      const g = n?.f.reduce<Face | null>((r, h) => (Math.hypot(h.x - f.x, h.y - f.y) < f.w * 0.8 && (!r || Math.hypot(h.x - f.x, h.y - f.y) < Math.hypot(r.x - f.x, r.y - f.y)) ? h : r), null)
      return g ? { ...f, x: f.x + (g.x - f.x) * k, y: f.y + (g.y - f.y) * k, w: f.w + (g.w - f.w) * k, h: f.h + (g.h - f.h) * k, p: f.p.map(([x, y], j) => [x + (g.p[j][0] - x) * k, y + (g.p[j][1] - y) * k] as [number, number]) } : f
    })
    return (held = now.length || !seen[i + 1]?.f.length && !seen[i - 1]?.f.length ? now : held)
  }
  return remake(m, name, async (k) => {
    const pic = canvas(k.W, k.H), px = pic.getContext('2d')!, gl = new Skin(k.W, k.H)
    try { await eachFrame(m, k, (s) => { s.draw(px, 0, 0, k.W, k.H); k.x.drawImage(gl.run(pic, o, who ? at_(s.timestamp) : [], body ? body(s.timestamp) : null), 0, 0); on(0.6 + (0.4 * (s.timestamp - a)) / (b - a)) }, a, b) } finally { gl.close() }
  })
}

// ------------------------------------------------------------------ smooth slow motion
/** New pictures between the frames, moved along the motion between them, so slow parts play smoothly. */
export async function smoothSlow(m: PMedia, k: number, at: number, to: number): Promise<PMedia> {
  if (m.kind !== 'video') throw new Error('Pick a video clip.')
  const [a, b] = part(m, at, to, 20), on = pct('Making the in-between frames…')
  return remake(m, `smooth-${k}`, async ({ W, H, x, sink, snd, show, hear }) => {
    const total = (b - a) * k
    if (snd) { const { stretch } = await import('./phoneAudio'), s = await snd.read(m.id, a, b); if (s) await hear(stretch(s, 1 / k, { secs: total, at: (t) => t / k })) }
    const pair = [canvas(W, H), canvas(W, H)], gl = new Flow(W, H)
    let n = 0, was = -1, i = 0
    const FPS = 30
    /** Every output frame up to source time `end`, made from the two pictures at `was` and `end`. */
    const fill = async (A: HTMLCanvasElement, B: HTMLCanvasElement, end: number) => {
      gl.pair(A, B)
      for (; n / FPS / k + a < end - 1e-6 && n / FPS < total; n++) { x.drawImage(gl.at(Math.max(0, Math.min(1, (n / FPS / k + a - was) / (end - was)))), 0, 0); await show(n / FPS, 1 / FPS) }
      on((end - a) / (b - a))
    }
    try {
      for await (const s of sink.samples(a, b)) {
        const c = pair[i % 2]; s.draw(c.getContext('2d')!, 0, 0, W, H); const t = s.timestamp; s.close()
        if (i && t > was) await fill(pair[(i + 1) % 2], c, t)
        was = t; i++
      }
      if (!i) throw new Error('Could not read the pictures of the clip.')
      x.drawImage(pair[(i + 1) % 2], 0, 0)
      for (; n < Math.round(total * FPS); n++) await show(n / FPS, 1 / FPS)
    } finally { gl.close() }
  }, { max: 1280 })
}
