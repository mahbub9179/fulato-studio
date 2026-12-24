/** Edits of the Cut page: each takes a project and gives back the changed one (or a sentence that says why not). */
import { clipLen, cutAt, kfCut, newFit, startBy, starts, total, uid } from '../Editor'
import type { Clip, Media, Ovl, Project } from './host'

const isP = (x: Project | string): x is Project => typeof x !== 'string'
export const done = isP
export const newClip = (mid: string, a: number, b: number, p?: Project, m?: Media): Clip => ({ id: uid(), media: mid, in: a, out: b, speed: 1, volume: 1, ...(p ? newFit(p, m) : { fit: 'cover' as const }) })
export const at = (p: Project, t: number) => { const st = starts(p), i = p.clips.findIndex((c, k) => t >= st[k] - 0.001 && t < st[k] + clipLen(c) - 0.001); return { i, st: st[i] ?? 0, c: p.clips[i] as Clip | undefined } }
/** The cut nearest to a moment: its place in the row and its time. */
export function nearest(p: Project, t: number): { i: number; t: number } {
  const st = starts(p), l = [...st.map((x, i) => ({ i, t: x })), { i: p.clips.length, t: total({ ...p, texts: [], audio: [], overlays: [], adjust: [] }) }]
  return l.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a))
}
const put = (p: Project, i: number, n: number, ...c: Clip[]) => { const clips = [...p.clips]; clips.splice(i, n, ...c); return { ...p, clips } }
export const smartInsert = (p: Project, c: Clip, t: number) => put(p, nearest(p, t).i, 0, c)
export const append = (p: Project, c: Clip) => put(p, p.clips.length, 0, c)
/** The new clip takes the place of the one at the playhead with its own length; the rest moves along. */
export function rippleOver(p: Project, c: Clip, t: number): Project | string {
  const { i, c: old } = at(p, t); if (!old) return 'Put the playhead on a clip first.'
  return put(p, i, 1, { ...c, trans: old.trans })
}
export const topOvl = (mid: string, start: number, dur: number, from: number): Ovl => ({ id: uid(), media: mid, start: +start.toFixed(3), dur: +dur.toFixed(3), in: +from.toFixed(3), x: 0.5, y: 0.5, w: 1, opacity: 1, round: false, anim: 'none', volume: 0, key: '', keyStrength: 0.15 })
export const onTop = (p: Project, mid: string, a: number, b: number, t: number): Project => ({ ...p, overlays: [...p.overlays, topOvl(mid, t, b - a, a)] })
/** A closer picture of the clip from the playhead on, held on a point of the frame (a face), at most `secs` long. */
export function closeUp(p: Project, t: number, secs: number, zoom: number, face?: [number, number]): Project | string {
  const { i, st, c } = at(p, t); if (!c) return 'Put the playhead on a clip first.'
  const a = t - st, b = Math.min(clipLen(c), a + secs); if (b - a < 0.2) return 'There is too little of this clip left after the playhead.'
  const part = (x: number, y: number, first: boolean): Clip => ({ ...c, ...cutAt({ ...c, ...cutAt(c, y, true) }, x, false), id: first ? c.id : uid(), in: +(c.in + x * c.speed).toFixed(3), out: +(c.in + y * c.speed).toFixed(3), trans: x > 0 ? undefined : c.trans })
  const [fx, fy] = face || [0.5, 0.42], tf: any = c.tf || {}, s = (tf.s || 1) * zoom, room = Math.max(0, (s - 1) / 2), lim = (v: number) => +Math.max(-room, Math.min(room, v)).toFixed(4)
  const near: Clip = { ...part(a, b, a < 0.05), kf: undefined, tf: { ...tf, s: +s.toFixed(3), x: lim(-(fx - 0.5) * s), y: lim(0.42 - 0.5 - (fy - 0.5) * s) } as any }
  return put(p, i, 1, ...(a >= 0.05 ? [part(0, a, true)] : []), near, ...(clipLen(c) - b >= 0.05 ? [part(b, clipLen(c), false)] : []))
}
/** Changes places with the clip before (-1) or after (1). */
export function swap(p: Project, id: string, dir: 1 | -1): Project | string {
  const i = p.clips.findIndex((c) => c.id === id), j = i + dir; if (i < 0) return 'Choose a clip first.'
  if (j < 0 || j >= p.clips.length) return dir < 0 ? 'This is already the first clip.' : 'This is already the last clip.'
  const clips = [...p.clips]; [clips[i], clips[j]] = [{ ...clips[j], trans: clips[i].trans }, { ...clips[i], trans: clips[j].trans }]; return { ...p, clips }
}
/** Moves the cut in front of clip i by d seconds: 'a' = the end of the clip before, 'b' = the start of this one, 'roll' = both. */
export function trim(p: Project, media: Record<string, Media>, i: number, side: 'a' | 'b' | 'roll', d: number): Project {
  const A = p.clips[i - 1], B = p.clips[i]; if (!A || !B) return p
  const top = (c: Clip) => (media[c.media]?.kind === 'video' ? media[c.media].duration : 3600), MIN = 0.1
  const la = (v: number) => Math.max(MIN - clipLen(A), Math.min((top(A) - A.out) / A.speed, v)), still = media[B.media]?.kind !== 'video', lb = (v: number) => Math.max(still ? -3600 : -B.in / B.speed, Math.min(clipLen(B) - MIN, v))
  const v = side === 'a' ? la(d) : side === 'b' ? lb(d) : la(lb(d)), clips = [...p.clips]
  if (side !== 'b') clips[i - 1] = { ...A, out: +(A.out + v * A.speed).toFixed(4) }
  if (side !== 'a') clips[i] = startBy(B, still, v)
  return { ...p, clips }
}
/** Clips from..to of one multicam, shown as planned: [seconds from the first of them, angle]. With `snd`, that angle's sound runs under all. */
export function byPlan(p: Project, media: Record<string, Media>, from: number, to: number, plan: [number, number][], snd = -1): Project | string {
  const A = p.clips[from], mc = A?.mc; if (!mc) return 'Put the playhead on a multicam clip.'
  const L = p.clips.slice(from, to + 1).reduce((s, c) => s + clipLen(c), 0), zero = A.in + mc.angles[mc.a].off, list: Clip[] = []
  for (let k = 0; k < plan.length; k++) {
    const a = plan[k][0], b = Math.min(L, plan[k + 1]?.[0] ?? L), g = mc.angles[plan[k][1]]; if (!g || b - a < 0.05) continue
    const s = zero + a * A.speed - g.off, e = Math.min(zero + b * A.speed - g.off, media[g.media]?.duration ?? 0); if (s < -0.02 || e - s < 0.08) return `Angle ${plan[k][1] + 1} has no picture at ${a.toFixed(1)} s.`
    list.push({ ...A, id: list.length ? uid() : A.id, media: g.media, in: +Math.max(0, s).toFixed(3), out: +e.toFixed(3), mc: { ...mc, a: plan[k][1] }, kf: undefined, orig: undefined, ramp: undefined, trans: list.length ? undefined : A.trans, ...(snd >= 0 ? { volume: 0 } : {}) } as Clip)
  }
  if (!list.length) return 'There is nothing to switch.'
  const q = put(p, from, to - from + 1, ...list); if (snd < 0) return q
  const g = mc.angles[snd], s = Math.max(0, zero - g.off), late = Math.max(0, g.off - zero), t0 = starts(p)[from], keep = p.audio.filter((x) => !(x.media === g.media && Math.abs(x.start - (t0 + late)) < 0.05))
  return { ...q, audio: [...keep, { id: uid(), media: g.media, start: +(t0 + late).toFixed(3), in: +s.toFixed(3), out: +Math.min(media[g.media]?.duration ?? s, s + L - late).toFixed(3), volume: A.volume || 1 } as any] }
}
/** Another angle from `local` seconds on, to the end of clip i. */
export function angle(p: Project, media: Record<string, Media>, i: number, local: number, b: number): Project | string {
  const c = p.clips[i], mc = c?.mc, g = mc?.angles[b]; if (!mc || !g) return 'Put the playhead on a multicam clip.'
  const cut = c.in + local * c.speed, d = mc.angles[mc.a].off - g.off, s = cut + d, e = Math.min(c.out + d, media[g.media]?.duration ?? 0)
  if (s < 0 || e - s < 0.1) return `Angle ${b + 1} has no picture at this point.`
  const right = { ...c, ...(local < 0.05 ? {} : cutAt(c, local, false)), id: uid(), media: g.media, in: +s.toFixed(3), out: +e.toFixed(3), mc: { ...mc, a: b }, kf: undefined, orig: undefined, ramp: undefined, trans: undefined } as Clip
  return local < 0.05 ? put(p, i, 1, { ...right, id: c.id, trans: c.trans }) : c.out - cut < 0.1 ? p : put(p, i, 1, { ...c, out: +cut.toFixed(3), ...cutAt(c, local, true) }, right)
}
/** Clips that stay too long on one picture, and cuts that come too fast. */
export type Flag = { i: number; a: number; b: number; k: 'long' | 'short' }
export const boring = (p: Project, long: number, short: number): Flag[] => { const st = starts(p); return p.clips.flatMap((c, i): Flag[] => { const n = clipLen(c); return n > long ? [{ i, a: st[i], b: st[i] + n, k: 'long' }] : n < short ? [{ i, a: st[i], b: st[i] + n, k: 'short' }] : [] }) }
/** How fast a clip runs in fast review: long ones quicker, so all take about four seconds. */
export const reviewRate = (n: number) => Math.max(1, Math.min(8, Math.round((n / 4) * 2) / 2))
export { kfCut }
