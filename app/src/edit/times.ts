/** When each clip starts and ends on the timeline, and how the other tracks follow when the cut changes. */
import { type Clip, type Aud, type Project, OVERLAP, clipLen } from './model'

export const overlapOf = (clips: Clip[], i: number) => (i > 0 && clips[i].trans && OVERLAP.includes(clips[i].trans!.kind) ? clips[i].trans!.dur : 0)
/** What lies over the clips: titles, sounds, overlays, adjustment layers. */
export const over = (x?: Partial<Project>) => ({ texts: x?.texts || [], audio: x?.audio || [], overlays: x?.overlays || [], adjust: x?.adjust || [] })
export function starts(p: Project) {
  let t = 0
  return p.clips.map((c, i) => { t -= overlapOf(p.clips, i); const s = t; t += clipLen(c); return s })
}
const mainEnd = (p: Project) => { const st = starts(p); return p.clips.length ? st[st.length - 1] + clipLen(p.clips[p.clips.length - 1]) : 0 }
/** Where the last picture, text or overlay ends. What comes after it is black, with sound only. */
export const seenEnd = (p: Project) => Math.max(mainEnd(p), ...p.texts.map((t) => t.start + t.dur), ...(p.overlays || []).map((o) => o.start + o.dur), 0)
export function total(p: Project) {
  return Math.max(mainEnd(p), ...p.texts.map((t) => t.start + t.dur), ...p.audio.map((a) => a.start + a.out - a.in),
    ...(p.overlays || []).map((o) => o.start + o.dur), 0)
}
/** Where a moment of the old timeline lands after the clips changed (trim, speed, split, reorder, delete),
 *  so captions and titles stay on the words and pictures they belong to. */
function retime(t: number, a: Project, b: Project) {
  const as = starts(a), bs = starts(b), aEnd = mainEnd(a), bEnd = mainEnd(b)
  if (t >= aEnd) return t + bEnd - aEnd
  const i = a.clips.findIndex((c, k) => t >= as[k] && t < as[k] + clipLen(c))
  if (i < 0) return t
  const c = a.clips[i], s = c.in + (t - as[i]) * c.speed
  const inside = (n: Clip) => n.media === c.media && s >= n.in && s < n.out
  let j = b.clips.findIndex((n) => n.id === c.id && inside(n))
  if (j < 0) j = b.clips.findIndex(inside)
  if (j >= 0) { const n = b.clips[j]; return bs[j] + (s - n.in) / n.speed }
  j = b.clips.findIndex((n) => n.id === c.id && n.media !== c.media); if (j >= 0) return bs[j] + (t - as[i]) * clipLen(b.clips[j]) / Math.max(0.01, clipLen(c))  // the same clip with a new file, such as after an AI tool
  if (Math.abs(aEnd - bEnd) < 0.002) return t  // a slip, a roll or another angle: nothing moved
  j = b.clips.findIndex((n) => n.id === c.id && s < n.in); if (j >= 0) return bs[j]  // only its beginning is gone: go to where it begins now
  for (let k = i + 1; k < a.clips.length; k++) { const q = b.clips.findIndex((n) => n.id === a.clips[k].id); if (q >= 0) return bs[q] }
  return bEnd
}
export function followClips(before: Project, next: Project): Project {
  if (before.clips === next.clips) return next
  return {
    ...next, texts: next.texts.flatMap((x) => {
      const s = retime(x.start, before, next), e = retime(x.start + x.dur, before, next)
      if (e - s < 0.05 && x.dur > 0.2) return []  // its part of the video was deleted
      return [{ ...x, start: Math.max(0, +s.toFixed(3)), dur: Math.max(0.2, +(e - s).toFixed(3)) }]
    }),
    overlays: (next.overlays || []).map((o) => {
      const s = retime(o.start, before, next)
      return { ...o, start: Math.max(0, +s.toFixed(3)) }
    }),
    audio: followLinks(before, next),
  }
}
/** Sounds linked with a clip move with it. */
function followLinks(a: Project, b: Project): Aud[] {
  const as = starts(a), bs = starts(b), d = new Map<string, number>()
  b.clips.forEach((c, k) => { if (!c.lk) return; const i = a.clips.findIndex((y) => y.id === c.id); if (i >= 0 && !d.has(c.lk)) d.set(c.lk, bs[k] - as[i]) })
  if (![...d.values()].some((v) => Math.abs(v) > 0.001)) return b.audio
  return b.audio.map((x) => { const v = x.lk ? d.get(x.lk) : 0, was = a.audio.find((y) => y.id === x.id); return v && was && was.start === x.start ? { ...x, start: Math.max(0, +(x.start + v).toFixed(3)) } : x })
}
