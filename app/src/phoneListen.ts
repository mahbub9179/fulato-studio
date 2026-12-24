/** Speech to text on the phone itself: Whisper base (free, 78 MB, fetched once when it is first used). Gives every word with its
 *  time, the same as `words_of` on the PC. Sound never leaves the phone. */
import { MODELS, dropModel, hasModel, mb, modelFile, tensor, withModel, type Session, type Tensor } from './ondevice'
import { fft } from './dsp'
import { Sounds } from './phoneAudio'
import { getMedia, type PProject, clipStarts } from './phoneStudioApi'

export type Word = { s: number; e: number; w: string }
const SETS = [MODELS.ears, MODELS.words, MODELS.spelling]
export const LISTEN_SIZE = SETS.reduce((n, m) => n + m.size, 0)
export const canListen = async () => (await Promise.all(SETS.map(hasModel))).every(Boolean)
export const forgetListen = async () => { for (const m of SETS) await dropModel(m) }
const SR = 16000, MELS = 80, FRAMES = 3000, HOP = 160, WIN = 400
const EOT = 50257, SOT = 50258, NOTS = 50363, TS = 50364, SAY = 50359
const LANG: Record<string, number> = { en: 50259, zh: 50260, de: 50261, es: 50262, ru: 50263, ko: 50264, fr: 50265, ja: 50266, pt: 50267, tr: 50268, ar: 50272, it: 50274, id: 50275, hi: 50276, ur: 50290, bn: 50302 }
/** Layers and heads of the model that look at the sound of the word being written. */
const HEADS = [[3, 1], [4, 2], [4, 3], [4, 7], [5, 1], [5, 2], [5, 4], [5, 6]]

// ------------------------------------------------------------------ the sound as a picture (log-mel, as OpenAI's Whisper makes it)
let bank: { from: number; w: number[] }[] | null = null
const mels = () => (bank ??= (() => {
  const hz = (m: number) => (m < 15 ? (m * 200) / 3 : 1000 * Math.exp((m - 15) * (Math.log(6.4) / 27))), top = 15 + Math.log(8) / (Math.log(6.4) / 27)
  const p = Array.from({ length: MELS + 2 }, (_, i) => hz((top * i) / (MELS + 1)))
  return Array.from({ length: MELS }, (_, k) => {
    const [a, b, c] = p.slice(k, k + 3), w: number[] = []
    let from = -1
    for (let i = 0; i <= WIN / 2; i++) { const f = (i * SR) / WIN, v = Math.max(0, Math.min((f - a) / (b - a), (c - f) / (c - b))); if (v > 0) { if (from < 0) from = i; w.push((v * 2) / (c - a)) } }
    return { from: Math.max(0, from), w }
  })
})())
function melOf(x: Float32Array): Float32Array {
  const out = new Float32Array(MELS * FRAMES), win = Float64Array.from({ length: WIN }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WIN)), B = mels()
  // a 400-point transform out of power-of-two ones (Bluestein)
  const N = 1024, cr = new Float64Array(WIN), ci = new Float64Array(WIN), br = new Float64Array(N), bi = new Float64Array(N)
  for (let i = 0; i < WIN; i++) { const a = (Math.PI * ((i * i) % (2 * WIN))) / WIN; cr[i] = Math.cos(a); ci[i] = -Math.sin(a); br[i] = cr[i]; bi[i] = -ci[i]; if (i) { br[N - i] = br[i]; bi[N - i] = bi[i] } }
  fft(br, bi)
  const re = new Float64Array(N), im = new Float64Array(N), pw = new Float64Array(WIN / 2 + 1), at = (i: number) => x[i < 0 ? -i : i] || 0
  let top = -Infinity
  for (let f = 0; f < FRAMES; f++) {
    re.fill(0); im.fill(0)
    for (let i = 0; i < WIN; i++) { const v = at(f * HOP + i - WIN / 2) * win[i]; re[i] = v * cr[i]; im[i] = v * ci[i] }
    fft(re, im)
    for (let i = 0; i < N; i++) { const r = re[i] * br[i] - im[i] * bi[i]; im[i] = re[i] * bi[i] + im[i] * br[i]; re[i] = r }
    fft(re, im, true)
    for (let i = 0; i <= WIN / 2; i++) pw[i] = re[i] * re[i] + im[i] * im[i]
    for (let k = 0; k < MELS; k++) { let s = 0; const { from, w } = B[k]; for (let i = 0; i < w.length; i++) s += w[i] * pw[from + i]; const v = Math.log10(Math.max(1e-10, s)); out[k * FRAMES + f] = v; if (v > top) top = v }
  }
  for (let i = 0; i < out.length; i++) out[i] = (Math.max(out[i], top - 8) + 4) / 4
  return out
}

// ------------------------------------------------------------------ writing it down
let letters: Uint8Array[] | null = null
/** What each word piece of the model stands for, in bytes. */
async function pieces(): Promise<Uint8Array[]> {
  if (letters) return letters
  const v = JSON.parse(new TextDecoder().decode(await modelFile(MODELS.spelling))) as Record<string, number>, code = new Map<string, number>()
  let n = 0
  for (let b = 0; b < 256; b++) code.set(String.fromCodePoint((b >= 33 && b <= 126) || (b >= 161 && b <= 172) || (b >= 174 && b <= 255) ? b : 256 + n++), b)
  const out: Uint8Array[] = []
  for (const [k, i] of Object.entries(v)) out[i] = Uint8Array.from([...k], (c) => code.get(c) ?? 63)
  return (letters = out)
}
const nothing = (s: Session) => Object.fromEntries(s.inputNames.filter((n) => n.startsWith('past_key_values')).map((n) => [n, tensor('float32', new Float32Array(0), [1, 8, 0, 64])]))
const firstFeeds = (s: Session, hidden: Tensor) => ({ input_ids: tensor('int64', BigInt64Array.from([BigInt(SOT)]), [1, 1]), encoder_hidden_states: hidden, use_cache_branch: tensor('bool', [0], [1]), ...nothing(s) })
type Got = { tokens: number[]; looks: Float32Array[]; quiet: number; sure: number }
async function write(dec: Session, hidden: Tensor, lang: number, frames: number, stop?: AbortSignal): Promise<Got> {
  const ask = [SOT, lang, SAY], past = nothing(dec)
  const tokens: number[] = [], looks: Float32Array[] = []
  let ids = ask, old: Tensor[] = [], sum = 0, quiet = 0, lastTs = TS
  for (let step = 0; step < 224; step++) {
    if (stop?.aborted) throw new DOMException('Stopped', 'AbortError')
    // what it remembers stays in its own thread; the memory of the step before is let go after this one
    const r = await dec.run({ input_ids: tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]), encoder_hidden_states: hidden, use_cache_branch: tensor('bool', [+(step > 0)], [1]), ...past }, { keep: 'present', drop: old })
    old = []
    for (const n of dec.outputNames) if (n.startsWith('present')) { const k = n.replace('present', 'past_key_values'); if (step > 0 && n.includes('encoder')) old.push(r[n]); else { if (past[k].ref) old.push(past[k]); past[k] = r[n] } }
    const V = r.logits.dims[2], all = r.logits.data as Float32Array, l = all.subarray(all.length - V)
    if (!step) { const a = all.subarray(0, V); let m = -Infinity; for (const v of a) if (v > m) m = v; let s = 0; for (const v of a) s += Math.exp(v - m); quiet = Math.exp(a[50362] - m) / s }
    // the model writes times too: they come in pairs and only go up
    const a = tokens.at(-1) ?? -1, b = tokens.at(-2) ?? -1, isTs = (t: number) => t >= TS
    l[NOTS] = -Infinity; l[50362] = -Infinity
    for (let i = SOT; i < NOTS; i++) l[i] = -Infinity
    if (!tokens.length) { for (let i = 0; i < TS; i++) l[i] = -Infinity; for (let i = TS + 51; i < V; i++) l[i] = -Infinity } else {
      if (isTs(a)) { if (isTs(b) || tokens.length === 1) for (let i = TS; i < V; i++) l[i] = -Infinity; else for (let i = 0; i < EOT; i++) l[i] = -Infinity }
      for (let i = TS; i < Math.min(V, isTs(a) && !isTs(b) ? lastTs : lastTs + 1); i++) l[i] = -Infinity
      if (tokens.length > 11) {  // no going round in circles
        for (const n of [1, 2, 3, 4, 6, 8]) { const t = tokens.filter((x) => !isTs(x)), k = t.length; if (k >= n * 3 && t.slice(k - n).every((x, i) => x === t[k - 2 * n + i] && x === t[k - 3 * n + i])) l[t[k - n]] = -Infinity }
      }
    }
    let m = -Infinity; for (const v of l) if (v > m) m = v
    let s = 0, st = 0, bt = TS, bw = 0, tw = -Infinity, ww = -Infinity
    for (let i = 0; i < V; i++) { const p = Math.exp(l[i] - m); s += p; if (i >= TS) { st += p; if (l[i] > tw) { tw = l[i]; bt = i } } else if (l[i] > ww) { ww = l[i]; bw = i } }
    const pick = st > s - st && st > 0 && Math.log(st) > ww - m ? bt : ww > tw ? bw : bt
    // where the model was looking while it wrote this piece
    const see = new Float32Array(frames)
    for (const [L, H] of HEADS) { const t = r[`cross_attentions.${L}`]; if (!t) continue; const [, , q, n] = t.dims, d = t.data as Float32Array, at = (H * q + q - 1) * n; for (let i = 0; i < frames; i++) see[i] += d[at + i] / HEADS.length }
    looks.push(see); sum += Math.log(Math.exp(l[pick] - m) / s + 1e-9)
    if (pick === EOT) break
    tokens.push(pick); ids = [pick]
    if (isTs(pick)) lastTs = pick
  }
  await dec.free([...old, ...Object.values(past)])
  return { tokens, looks, quiet, sure: sum / Math.max(1, tokens.length + 1) }
}
/** The time each piece starts: the cheapest way through "piece by piece, moment by moment" (dynamic time warping). */
function times(looks: Float32Array[], frames: number): number[] {
  const n = looks.length, c = looks.map((r) => { let s = 0; for (const v of r) s += v; const k = 1 / (s || 1); return r.map((v) => v * k) })
  for (let f = 0; f < frames; f++) { let m = 0, v = 0; for (let i = 0; i < n; i++) m += c[i][f]; m /= n; for (let i = 0; i < n; i++) v += (c[i][f] - m) ** 2; v = Math.sqrt(v / n) || 1; for (let i = 0; i < n; i++) c[i][f] = (c[i][f] - m) / v }
  const D = Array.from({ length: n + 1 }, () => new Float32Array(frames + 1).fill(Infinity)), W = Array.from({ length: n + 1 }, () => new Uint8Array(frames + 1))
  D[0][0] = 0
  for (let i = 1; i <= n; i++) for (let f = 1; f <= frames; f++) { const a = D[i - 1][f - 1], b = D[i - 1][f], d = D[i][f - 1], m = Math.min(a, b, d); D[i][f] = m - c[i - 1][f - 1]; W[i][f] = m === a ? 0 : m === b ? 1 : 2 }
  const at = new Array<number>(n).fill(0)
  for (let i = n, f = frames; i > 0 && f > 0;) { at[i - 1] = (f - 1) * 0.02; const w = W[i][f]; if (w !== 2) i--; if (w !== 1) f-- }
  return at
}

const kept = new Map<string, Word[]>()
/** Every spoken word of a file with its time in it. */
export async function wordsOf(id: string, lang = 'auto', tell: (s: string) => void = () => {}, from = 0, to = Infinity): Promise<Word[]> {
  const m = getMedia(id); if (!m) throw new Error('That file is not on this phone any more.')
  const end = Math.min(m.dur, to), key = `${id}|${lang}|${from.toFixed(1)}|${end.toFixed(1)}`, had = kept.get(key)
  if (had) return had
  if (end - from > 900) throw new Error('On a phone captions work on up to 15 minutes of sound. Split the clip first.')
  let done = 0
  for (const f of SETS) { await modelFile(f, (p) => tell(`Downloading the free speech model… ${Math.round(((done + (f.size * p) / 100) / LISTEN_SIZE) * 100)}% of ${mb(LISTEN_SIZE)} MB`)); done += f.size }
  const P = await pieces(), snd = new Sounds(), out: Word[] = []
  let L = LANG[lang] || 0
  try {
    for (let t = from; t < end - 0.2;) {
      tell(`Listening… ${Math.round(((t - from) / (end - from)) * 100)}%`)
      const b = await snd.read(id, t, Math.min(end, t + 30)), secs = Math.min(30, end - t)
      const x = new Float32Array(SR * 30)
      if (b) {
        const oc = new OfflineAudioContext(1, Math.max(1, Math.ceil(secs * SR)), SR), n = oc.createBufferSource(); n.buffer = b; n.connect(oc.destination); n.start()
        x.set((await oc.startRendering()).getChannelData(0).subarray(0, x.length))
      }
      let loud = 0; for (const v of x) loud += v * v
      if (Math.sqrt(loud / (secs * SR)) < 0.0008) { t += 30; continue }
      const hidden = await withModel(MODELS.ears, async (s) => (await s.run({ [s.inputNames[0]]: tensor('float32', melOf(x), [1, MELS, FRAMES]) }))[s.outputNames[0]])
      const frames = Math.max(1, Math.min(1500, Math.ceil(secs * 50)))
      const got = await withModel(MODELS.words, async (s) => {
        if (!L) {  // the language it sounds like
          const r = await s.run(firstFeeds(s, hidden), { fetch: ['logits'] }), l = r.logits.data as Float32Array
          L = 50259; for (let i = 50259; i <= 50357; i++) if (l[i] > l[L]) L = i
        }
        return write(s, hidden, L, frames)
      })
      let next = t + 30
      if (!(got.quiet > 0.6 && got.sure < -1) && got.tokens.some((k) => k < EOT)) {
        const T = got.tokens, lastTs = T.at(-1)! >= TS && T.at(-2)! < EOT ? null : T.at(-1)! >= TS ? (T.at(-1)! - TS) * 0.02 : null
        if (end - t > 30 && lastTs && lastTs > 1) next = t + lastTs  // the last sentence was cut off: start again from it
        const word = T.map((k, i) => [k, i]).filter(([k]) => k < EOT), at = times(word.map(([, i]) => got.looks[i]), frames)
        const seg: [number, number][] = []
        for (const k of T) if (k >= TS) { const s = (k - TS) * 0.02; if (seg.length && seg[seg.length - 1][1] < 0) seg[seg.length - 1][1] = s; else { seg.push([s, -1]); } }
        const segOf = (i: number) => { let s = -1; for (let q = 0, on = false; q <= i; q++) if (T[q] >= TS) { if (!on) s++; on = !on } return seg[s] }
        let buf: number[] = [], start = 0, sg: [number, number] | undefined
        const push = (e: number) => {
          const w = new TextDecoder().decode(Uint8Array.from(buf)); buf = []
          if (!w.trim()) return
          const lo = sg ? sg[0] : 0, hi = sg && sg[1] > 0 ? sg[1] : secs, a = Math.max(lo, Math.min(hi, start)), z = Math.max(a + 0.05, Math.min(hi, e))
          if (/^[\s.,!?;:।'"…)\]»”-]+$/.test(w) && out.length) { out[out.length - 1].w += w.trim(); return }
          out.push({ s: +(t + a).toFixed(3), e: +(t + z).toFixed(3), w: w.trim() })
        }
        const solid = L === 50260 || L === 50266 || L === 50289  // languages without spaces: every whole letter is a word
        word.forEach(([k, i], j) => {
          const p = P[k] || new Uint8Array(0), fresh = p[0] === 32 || (solid && !new TextDecoder().decode(Uint8Array.from(buf)).includes('\ufffd'))
          if (buf.length && fresh) push(at[j])
          if (!buf.length) { start = at[j]; sg = segOf(i) }
          buf.push(...p)
        })
        if (buf.length) push(secs)
      }
      t = next
    }
  } finally { snd.close() }
  kept.set(key, out)
  return out
}

// ------------------------------------------------------------------ captions (fulato_studio/studio_ai.py group, _captions, _lyrics)
type Cap = { text: string; start: number; dur: number }
type W3 = [number, number, string]
export function group(words: W3[], n = 3): Cap[] {
  const g: W3[][] = []
  for (const w of words) { const l = g.at(-1); if (!l || l.length >= n || w[0] - l.at(-1)![1] > 0.7) g.push([w]); else l.push(w) }
  return g.map((l, k) => {
    const next = g[k + 1]?.[0][0], last = l.at(-1)![1]
    const end = next === undefined ? last + 0.15 : Math.min(next - last > 0.7 ? last + 0.15 : next, next)
    return { text: l.map((x) => x[2]).join(' ').trim(), start: +l[0][0].toFixed(3), dur: +Math.max(0.3, Math.min(end - l[0][0], 1.2 * l.length + 0.6)).toFixed(3) }
  })
}
const by = (a: W3, b: W3) => a[0] - b[0]
export async function captions(p: PProject, b: any, tell: (s: string) => void): Promise<{ captions: Cap[]; count: number }> {
  const lang = String(b.lang || 'auto'), words: W3[] = []
  if (b.source === 'music') {
    const songs = p.audio.filter((a) => getMedia(a.media) && (a.volume ?? 1) > 0)
    if (!songs.length) throw new Error('Add a song to the audio track first.')
    for (const a of songs) for (const w of await wordsOf(a.media, lang, tell, a.in, a.out)) if (w.s >= a.in && w.s < a.out) words.push([a.start + w.s - a.in, a.start + Math.min(w.e, a.out) - a.in, w.w])
    words.sort(by)
    const n = Math.max(3, Math.min(12, +b.words || 9)), g: W3[][] = []
    for (const w of words) { const l = g.at(-1); if (!l || l.length >= n || w[0] - l.at(-1)![1] > 0.6 || /[.!?;]$/.test(l.at(-1)![2].trimEnd())) g.push([w]); else l.push(w) }
    return { captions: g.map((l, k) => ({ text: l.map((x) => x[2]).join(' ').trim(), start: +l[0][0].toFixed(3), dur: +Math.max(0.4, Math.min(g[k + 1]?.[0][0] ?? l.at(-1)![1] + 1, l.at(-1)![1] + 0.8) - l[0][0]).toFixed(3) })), count: words.length }
  }
  type Part = { m: string; a: number; b: number; v: number; t: number }
  const st = clipStarts(p.clips), on = (x: any) => !x.off && (x.volume ?? 1) > 0, film = (id: string) => getMedia(id)?.kind === 'video' && !!getMedia(id)?.sound
  const video: Part[] = [...p.clips.flatMap((c, i) => (film(c.media) && on(c) ? [{ m: c.media, a: c.in, b: c.out, v: c.speed, t: st[i] }] : [])), ...(p.overlays || []).flatMap((o: any) => (film(o.media) && on(o) ? [{ m: o.media, a: o.in, b: o.in + o.dur, v: 1, t: o.start }] : []))]
  const tracks: Part[] = p.audio.flatMap((a) => (getMedia(a.media) && on(a) ? [{ m: a.media, a: a.in, b: a.out, v: 1, t: a.start }] : []))
  const want = (b.source === 'video' ? [video] : b.source === 'tracks' ? [tracks] : b.source === 'all' ? [[...video, ...tracks]] : [video, tracks]).filter((l) => l.length)  // a voice-over is heard when the video itself says nothing
  if (!want.length) throw new Error('No clip with sound to make captions from.')
  for (const l of want) {
    for (const [i, x] of l.entries()) for (const w of await wordsOf(x.m, lang, (y) => tell(l.length > 1 ? `Clip ${i + 1} of ${l.length}: ${y}` : y), x.a, x.b)) if (w.s >= x.a && w.s < x.b) words.push([x.t + (w.s - x.a) / x.v, x.t + (Math.min(w.e, x.b) - x.a) / x.v, w.w])
    if (words.length) break
  }
  words.sort(by)
  return { captions: group(words, Math.max(1, Math.min(8, +b.words || 3))), count: words.length }
}
