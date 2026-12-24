/** Cuts where sound and picture do not change at the same moment, and scenes that are cut into each other. Plain functions on the project. */
import { clipLen, cutAt, starts, uid } from '../../Editor'
import type { Clip, Media, Project } from '../host'

type Aud = Project['audio'][number]
const MIN = 0.1, FADE = 0.04
const heard = (m?: Media) => !!m && (m.kind === 'audio' || !!m.has_audio)
/** A free sound track for this stretch of time: the first one with room, or a new one below. */
export function freeRow(l: Aud[], a: number, b: number, from = 0): number {
  for (let r = from; ; r++) if (!l.some((x) => (x.row || 0) === r && x.start < b - 0.001 && x.start + x.out - x.in > a + 0.001)) return r
}
const mine = (p: Project, c: Clip) => (c.lk ? p.audio.filter((a) => a.lk === c.lk && a.media === c.media) : [])
/** The sound of clip i on a track of its own, linked with its picture. Clips that already have it stay as they are. */
export function apart(p: Project, media: Record<string, Media>, i: number): Project | string {
  const c = p.clips[i]; if (mine(p, c).length) return p
  if (!heard(media[c.media])) return 'This clip has no sound.'
  if (c.volume <= 0) return 'The sound of this clip is switched off.'
  if (c.ramp || Math.abs(c.speed - 1) > 0.001) return 'The speed of this clip was changed. Split edits need clips at normal speed.'
  const st = starts(p)[i], lk = c.lk || uid(), d = clipLen(c)
  const a: Aud = { id: uid(), media: c.media, start: +st.toFixed(4), in: c.in, out: c.out, volume: c.volume, row: freeRow(p.audio, st, st + d), lk, ...(c.denoise ? { denoise: true } : {}), ...(c.voice ? { voice: c.voice } : {}), ...(c.sfx ? { sfx: c.sfx } : {}), fadeIn: c.fadeIn ?? 0, fadeOut: c.fadeOut ?? 0 }
  return { ...p, clips: p.clips.map((x, k) => (k === i ? { ...x, volume: 0, lk } : x)), audio: [...p.audio, a] }
}
/** What the cut before clip i does now, in seconds: 0 = together, above 0 = the old sound runs on (L), below 0 = the new sound comes first (J). */
export function splitOf(p: Project, i: number): number {
  const at = starts(p)[i], B = p.clips[i], b = B && mine(p, B).sort((x, y) => x.start - y.start)[0]; return b ? +(b.start - at).toFixed(4) : 0
}
export function splitEdit(p: Project, media: Record<string, Media>, i: number, d: number): { p: Project; d: number } | string {
  const A = p.clips[i - 1], B = p.clips[i]; if (!A || !B) return 'There is no cut between two clips yet.'
  const x = apart(p, media, i - 1); if (typeof x === 'string') return x
  const y = apart(x, media, i); if (typeof y === 'string') return y
  const at = starts(y)[i], a0 = mine(y, A.lk ? A : y.clips[i - 1]).sort((u, v) => v.start - u.start)[0], b0 = mine(y, y.clips[i]).sort((u, v) => u.start - v.start)[0]; if (!a0 || !b0 || a0 === b0) return 'The two clips are linked with each other. Unlink them first.'
  const top = media[A.media].duration || 3600, endB = b0.start + b0.out - b0.in, v = +(d > 0 ? Math.min(d, top - A.out, endB - at - MIN) : Math.max(d, -B.in, a0.start + MIN - at)).toFixed(4), cut = at + v
  const a: Aud = { ...a0, out: +(a0.in + cut - a0.start).toFixed(4), fadeOut: FADE }, b: Aud = { ...b0, start: +cut.toFixed(4), in: +(b0.in + cut - b0.start).toFixed(4), fadeIn: FADE }
  const rest = y.audio.filter((q) => q.id !== a.id && q.id !== b.id); b.row = freeRow([...rest, a], b.start, b.start + b.out - b.in, b.row || 0)
  return { p: { ...y, audio: [...rest, a, b] }, d: v }
}
/** A hard cut that hits: nothing blends, the sound changes on the same frame. */
export function smash(p: Project, i: number): Project {
  const A = p.clips[i - 1], B = p.clips[i]; if (!A || !B) return p
  return { ...p, clips: p.clips.map((c, k) => (k === i - 1 ? { ...c, fadeOut: 0, ca: c.ca ? { ...c.ca, out: undefined } : c.ca } : k === i ? { ...c, trans: undefined, fadeIn: 0, ca: c.ca ? { ...c.ca, in: undefined } : c.ca } : c)) }
}
/** The piece from a to b (seconds of the timeline) of a row of clips. */
export function slice(l: Clip[], a: number, b: number): Clip[] {
  let t = 0; const out: Clip[] = []
  for (const c of l) {
    const d = clipLen(c), x = Math.max(0, a - t), y = Math.min(d, b - t); t += d; if (y - x < 0.02) continue
    let k: Clip = { ...c, id: uid(), trans: undefined, lk: undefined }
    if (y < d - 0.001) k = { ...k, out: +(k.in + y * k.speed).toFixed(4), ...cutAt(k, y, true) } as Clip
    if (x > 0.001) k = { ...k, in: +(k.in + x * k.speed).toFixed(4), ...cutAt(k, x, false) } as Clip
    out.push(k)
  }
  return out
}
/** Two scenes shown in turns. `each` seconds a turn; with `faster` the turns get shorter towards the end. */
export function weave(a: Clip[], b: Clip[], each: number, faster = false): Clip[] {
  const la = a.reduce((s, c) => s + clipLen(c), 0), lb = b.reduce((s, c) => s + clipLen(c), 0), n = Math.max(1, Math.round(Math.max(la, lb) / each)), w = Array.from({ length: n }, (_, k) => (faster ? 1.5 - (n > 1 ? k / (n - 1) : 0.5) : 1)), sum = w.reduce((s, v) => s + v, 0), out: Clip[] = []
  let x = 0, y = 0; for (const v of w) { const dx = (la * v) / sum, dy = (lb * v) / sum; out.push(...slice(a, x, x + dx), ...slice(b, y, y + dy)); x += dx; y += dy }
  return out
}
/** A short piece out of the middle of every clip. */
export const montage = (l: Clip[], each: number): Clip[] => l.flatMap((c) => { const d = clipLen(c); if (d <= each) return [{ ...c, trans: undefined }]; const a = (d - each) / 2; return slice([c], a, a + each) })
