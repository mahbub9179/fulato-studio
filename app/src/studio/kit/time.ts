/** Spoken words on the timeline, and edits that take time out of the whole film. Plain functions on the project. */
import { clipLen, cutAt, starts, total, uid } from '../../Editor'
import type { Clip, Media, Project } from '../host'
import { roleOf } from '../prod/data'
import { apart, freeRow } from '../prod/split'

export type Said = { w: Record<string, [number, number, string][]>; b: Record<string, [number, number][]>; u: Record<string, [number, number][]> }
/** One thing that is heard: a word, a breath, a sound that is no word, or a pause between them. Times are seconds of the film. */
export type Bit = { id: string; a: number; b: number; w: string; k: 'word' | 'breath' | 'sound' | 'pause'; src: string; media: string; m0: number; m1: number }
type Part = { id: string; media: string; start: number; in: number; dur: number; sp: number }
const r3 = (v: number) => +v.toFixed(3)

/** Every item with speech: clips, layers and sound tracks, without the music. */
export function voices(p: Project, media: Record<string, Media>): Part[] {
  const s = starts(p), can = (m?: Media) => !!m && m.kind !== 'image' && (m.kind === 'audio' || !!m.has_audio)
  return [...p.clips.flatMap((c, i) => (can(media[c.media]) && !c.off && c.volume > 0 ? [{ id: c.id, media: c.media, start: s[i], in: c.in, dur: clipLen(c), sp: c.speed }] : [])),
    ...p.overlays.flatMap((o) => (can(media[o.media]) && !o.off && o.volume > 0 ? [{ id: o.id, media: o.media, start: o.start, in: o.in || 0, dur: o.dur, sp: 1 }] : [])),
    ...p.audio.flatMap((a) => (can(media[a.media]) && !a.off && a.volume > 0 && !a.duck && !['mx', 'fx'].includes(roleOf(p, media, `A${a.row || 0}`)) ? [{ id: a.id, media: a.media, start: a.start, in: a.in, dur: a.out - a.in, sp: 1 }] : []))]
}
/** What is said, in the order of the film. Pauses of at least `gap` seconds are bits of their own. */
export function bitsOf(p: Project, media: Record<string, Media>, g: Said, gap = 0.7): Bit[] {
  const out: Bit[] = []
  for (const v of voices(p, media)) {
    const put = (a: number, b: number, w: string, k: Bit['k'], i: number) => { const x = Math.max(a, v.in), y = Math.min(b, v.in + v.dur * v.sp); if (y - x < Math.min(0.03, (b - a) / 2)) return; out.push({ id: `${v.id}:${k}:${i}`, a: r3(v.start + (x - v.in) / v.sp), b: r3(v.start + (y - v.in) / v.sp), w, k, src: v.id, media: v.media, m0: x, m1: y }) }
    g.w[v.media]?.forEach(([a, b, w], i) => put(a, b, w, 'word', i)); g.b[v.media]?.forEach(([a, b], i) => put(a, b, '', 'breath', i)); g.u[v.media]?.forEach(([a, b], i) => put(a, b, '', 'sound', i))
  }
  out.sort((x, y) => x.a - y.a || x.b - y.b)
  const all: Bit[] = []; let end = 0
  out.forEach((x, i) => { if (i && x.a - end >= gap) all.push({ id: `pause:${r3(end)}`, a: r3(end), b: x.a, w: '', k: 'pause', src: '', media: '', m0: 0, m1: 0 }); all.push(x); end = Math.max(end, x.b) })
  return all
}
export const bare = (s: string) => s.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{M}\p{N}']/gu, '')
export const FILLERS = 'um, uh, umm, uhh, uhm, erm, er, ah, eh, hmm, hm, mm, mmm, \u0989\u09ae, \u0989\u09ae\u09ae, \u0986\u09b9, \u098f\u09b9, \u0987\u09af\u09bc\u09c7, अं, उम्म, आ, ام, آآ'
/** Words said again right after themselves: "I I think", "we we should", and starts that break off: "th- the". */
export function stutters(l: Bit[]): Set<string> {
  const w = l.filter((x) => x.k === 'word'), out = new Set<string>(), near = (a: Bit, b: Bit) => b.a - a.b < 0.9 && a.src === b.src
  for (let i = 0; i < w.length - 1; i++) {
    const a = bare(w[i].w), b = bare(w[i + 1].w); if (!a || !near(w[i], w[i + 1])) continue
    if (a === b && !/^\p{N}+$/u.test(a) && !['very', 'no', 'yes', 'bye', 'ha', '\u0996\u09c1\u09ac', '\u09a8\u09be'].includes(a)) out.add(w[i].id)
    else if (/[-–—…]$/.test(w[i].w.trim()) && a.length < b.length && b.startsWith(a)) out.add(w[i].id)
    else if (i < w.length - 3 && a === bare(w[i + 2].w) && b === bare(w[i + 3].w) && near(w[i + 1], w[i + 2]) && a.length + b.length > 2) { out.add(w[i].id); out.add(w[i + 1].id) }
  }
  return out
}
/** Joins what touches or overlaps, and leaves out what is too short to cut. */
export function spans(l: [number, number][], join = 0.06, least = 0.05): [number, number][] {
  const out: [number, number][] = []; for (const [a, b] of [...l].sort((x, y) => x[0] - y[0])) { const z = out[out.length - 1]; if (z && a - z[1] <= join) z[1] = Math.max(z[1], b); else out.push([a, b]) } return out.filter(([a, b]) => b - a >= least)
}
/** The time to cut for the chosen bits: a removed word takes the small gap behind it along, but never touches its neighbours. */
export function cutsFor(all: Bit[], gone: Set<string>, keep = 0.12): [number, number][] {
  const out: [number, number][] = [], stay = all.filter((x) => !gone.has(x.id) && x.k !== 'pause')
  for (const x of all) { if (!gone.has(x.id)) continue
    if (x.k === 'pause') { if (x.b - x.a > keep * 2) out.push([x.a + keep, x.b - keep]); continue }
    const lo = Math.max(0, ...stay.filter((s) => s.a < x.a).map((s) => s.b)), hi = Math.min(...stay.filter((s) => s.a >= x.a).map((s) => s.a), x.b + 9)
    out.push([Math.max(x.a - 0.02, Math.min(x.a, lo)), Math.max(x.b, Math.min(hi - 0.04, x.b + 0.18))]) }
  return spans(out)
}
/** Takes stretches of time out of the film. Every track moves along; music and effects run on underneath and only end earlier. */
export function takeOut(p: Project, media: Record<string, Media>, list: [number, number][]): Project {
  const len = total(p), cut = spans(list.map(([a, b]) => [Math.max(0, a), Math.min(len, b)] as [number, number]), 0, 0.02); if (!cut.length) return p
  const to = (t: number) => r3(t - cut.reduce((s, [a, b]) => s + Math.max(0, Math.min(t, b) - a), 0)), within = (t: number) => cut.some(([a, b]) => t >= a && t < b)
  /** what stays of a piece from s to e, in seconds from its start */
  const left = (s: number, e: number): [number, number][] => { let at = s; const out: [number, number][] = []; for (const [a, b] of cut) { if (b <= s || a >= e) continue; if (a > at) out.push([at - s, a - s]); at = Math.max(at, b) } if (at < e) out.push([at - s, e - s]); return out.filter(([a, b]) => b - a > 0.05) }
  const st = starts(p), clips = p.clips.flatMap((c, i) => {
    const d = clipLen(c), l = left(st[i], st[i] + d); if (l.length === 1 && l[0][0] === 0 && Math.abs(l[0][1] - d) < 0.002) return [c]
    return l.map(([a, b], k) => { let x: Clip = { ...c }; if (b < d - 0.001) x = { ...x, out: r3(c.in + b * c.speed), ...cutAt(x, b, true), fadeOut: 0.012 } as Clip; if (a > 0.001) x = { ...x, in: r3(c.in + a * c.speed), ...cutAt(x, a, false), trans: undefined, fadeIn: 0.012 } as Clip; return k ? { ...x, id: uid() } : x })
  })
  const pieces = <X extends { id: string; start: number }>(l: X[], dur: (x: X) => number, make: (x: X, a: number, b: number) => X) => l.flatMap((x) => { const d = dur(x), q = left(x.start, x.start + d); return q.length === 1 && q[0][0] === 0 && Math.abs(q[0][1] - d) < 0.002 ? [{ ...x, start: to(x.start) }] : q.map(([a, b], k) => ({ ...make(x, a, b), start: to(x.start + a), id: k ? uid() : x.id })) })
  const whole = <X extends { start: number; dur: number }>(l: X[]) => l.flatMap((x) => { const a = to(x.start), b = to(x.start + x.dur); return b - a < 0.1 ? [] : [{ ...x, start: a, dur: r3(b - a) }] })
  const runs = (a: Project['audio'][number]) => !!a.duck || ['mx', 'fx'].includes(roleOf(p, media, `A${a.row || 0}`))
  const audio = [...p.audio.filter(runs).flatMap((x) => { const a = to(x.start), b = to(x.start + x.out - x.in); return b - a < 0.1 ? [] : [{ ...x, start: a, out: r3(x.in + b - a) }] }),
    ...pieces(p.audio.filter((a) => !runs(a)), (x) => x.out - x.in, (x, a, b) => ({ ...x, ...cutAt({ ...x, ...cutAt(x, b, true) }, a, false), in: r3(x.in + a), out: r3(x.in + b), ...(a > 0.001 ? { fadeIn: 0.012 } : {}), ...(b < x.out - x.in - 0.001 ? { fadeOut: 0.012 } : {}) }))]
  const film = (o: Project['overlays'][number]) => media[o.media]?.kind === 'video', cutO = (o: Project['overlays'][number], a: number, b: number) => ({ ...o, ...cutAt({ ...o, ...cutAt(o as any, b, true) } as any, a, false), in: r3((o.in || 0) + a), dur: r3(b - a) }) as typeof o
  return { ...p, clips, audio, overlays: [...pieces(p.overlays.filter(film), (o) => o.dur, cutO), ...whole(p.overlays.filter((o) => !film(o)))], texts: whole(p.texts), adjust: whole(p.adjust || []), marks: (p.marks || []).filter((m) => !within(m.t)).map((m) => ({ ...m, t: to(m.t) })), io: null }
}
/** The film from a to b as a film of its own. */
export const only = (p: Project, media: Record<string, Media>, a: number, b: number): Project => takeOut(p, media, [[0, a], [b, total(p) + 1]])
/** Subtitles without the words that were cut. */
export function unsay(p: Project, words: Bit[]): Project {
  const w = words.filter((x) => x.k === 'word'); if (!w.length || !p.texts.some((t) => t.cap)) return p
  return { ...p, texts: p.texts.flatMap((t) => { if (!t.cap || t.tr) return [t]; const mine = w.filter((x) => (x.a + x.b) / 2 >= t.start - 0.05 && (x.a + x.b) / 2 <= t.start + t.dur + 0.05); if (!mine.length) return [t]; const l = t.text.split(/(\s+)/); for (const x of mine) { const i = l.findIndex((q) => q.trim() && bare(q) === bare(x.w)); if (i >= 0) l.splice(i, 1) } const s = l.join('').replace(/\s+/g, ' ').trim(); return s ? [s === t.text ? t : { ...t, text: s }] : [] }) }
}
/** Nothing is heard of the voices from a to b; the picture stays whole. The sound of a clip gets a track of its own for that. */
export function hush(p: Project, media: Record<string, Media>, list: [number, number][]): Project {
  let q = p; const cut = spans(list, 0.02, 0.02)
  for (let i = 0; i < q.clips.length; i++) { const s = starts(q)[i], c = q.clips[i], e = s + clipLen(c); if (c.volume > 0 && cut.some(([a, b]) => a < e && b > s)) { const x = apart(q, media, i); if (typeof x !== 'string') q = x } }
  const st = starts(q), clips = q.clips.flatMap((c, i) => {  // clips whose speed was changed keep their sound: the word gets a piece of its own
    const d = clipLen(c), l = cut.filter(([a, b]) => a < st[i] + d && b > st[i]); if (!l.length || c.volume <= 0 || !(media[c.media]?.has_audio)) return [c]
    const at = [0, ...l.flatMap(([a, b]) => [Math.max(0, a - st[i]), Math.min(d, b - st[i])]), d]; return at.slice(1).flatMap((b, k) => { const a = at[k]; if (b - a < 0.05) return []; let x: Clip = { ...c }; if (b < d - 0.001) x = { ...x, out: r3(c.in + b * c.speed), ...cutAt(x, b, true) } as Clip; if (a > 0.001) x = { ...x, in: r3(c.in + a * c.speed), ...cutAt(x, a, false), trans: undefined } as Clip; return [{ ...x, id: k ? uid() : c.id, ...(k % 2 ? { volume: 0 } : {}) }] })
  })
  const holes = <X extends { id: string; start: number }>(l: X[], dur: (x: X) => number, make: (x: X, a: number, b: number) => X, hit: (x: X) => boolean) => l.flatMap((x) => { const d = dur(x), in0 = cut.filter(([a, b]) => a < x.start + d && b > x.start); if (!in0.length || !hit(x)) return [x]; let at = 0; const out: X[] = []; for (const [a, b] of [...in0, [x.start + d, 0] as [number, number]]) { const e = Math.max(0, a - x.start); if (e - at > 0.04) out.push({ ...make(x, at, e), start: r3(x.start + at), id: out.length ? uid() : x.id }); at = Math.max(at, b - x.start) } return out })
  const ids = new Set(voices(q, media).map((v) => v.id))
  return { ...q, clips, audio: holes(q.audio, (x) => x.out - x.in, (x, a, b) => ({ ...x, in: r3(x.in + a), out: r3(x.in + b), fadeIn: a > 0 ? 0.008 : x.fadeIn, fadeOut: b < x.out - x.in - 0.001 ? 0.008 : x.fadeOut }), (x) => ids.has(x.id)), overlays: q.overlays.flatMap((o) => (ids.has(o.id) && cut.some(([a, b]) => a < o.start + o.dur && b > o.start) ? cutLayer(o, cut) : [o])) }
}
function cutLayer(o: Project['overlays'][number], cut: [number, number][]) {
  const at = [0, ...cut.filter(([a, b]) => a < o.start + o.dur && b > o.start).flatMap(([a, b]) => [Math.max(0, a - o.start), Math.min(o.dur, b - o.start)]), o.dur]
  return at.slice(1).flatMap((b, k) => { const a = at[k]; if (b - a < 0.04) return []; const x = { ...o, ...cutAt({ ...o, ...cutAt(o as any, b, true) } as any, a, false) } as typeof o; return [{ ...x, id: k ? uid() : o.id, start: r3(o.start + a), in: r3((o.in || 0) + a), dur: r3(b - a), ...(k % 2 ? { volume: 0 } : {}) }] })
}
/** A sound put on a free track. */
export const lay = (p: Project, media: string, start: number, a: number, b: number, more: Record<string, any> = {}): Project => ({ ...p, audio: [...p.audio, { id: uid(), media, start: r3(start), in: r3(a), out: r3(b), volume: 1, row: freeRow(p.audio, start, start + b - a, more.from || 0), ...more, from: undefined } as any] })
/** Whole sentences, for clips and pictures that follow what is said. */
export type Line = { a: number; b: number; text: string; l: Bit[] }
export function sentences(l: Bit[], most = 14): Line[] {
  const out: Line[] = []; let g: Bit[] = []; const end = () => { if (g.length) out.push({ a: g[0].a, b: g[g.length - 1].b, text: g.map((x) => x.w.trim()).join(' '), l: g }); g = [] }
  for (const x of l) { if (x.k !== 'word') continue; const z = g[g.length - 1]; if (z && (x.a - z.b > 0.8 || (g.length >= most && (/[,;:]$/.test(z.w) || g.length >= most * 1.8)))) end(); g.push(x); if (/[.!?।…]["')]*$/.test(x.w)) end() }
  end(); return out
}
