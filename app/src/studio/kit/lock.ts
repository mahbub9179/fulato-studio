/** Track-Locked timeline: what is not touched keeps its time. A cut, a trim or a delete on the main track leaves a gap instead of moving the rest up. */
import { clipLen, cutAt, OVERLAP, startBy, starts, uid, type Clip, type Media, type Project } from '../../Editor'

type Med = Record<string, Media>
type At = { c: Clip; s: number }
const over = (c: Clip) => (c.trans && OVERLAP.includes(c.trans.kind) ? c.trans.dur : 0), end = (x: At) => x.s + clipLen(x.c), r4 = (v: number) => +v.toFixed(4)
export const isGap = (c: Clip) => !!(c as any).gap
/** Clips whose places in time are already worked out. */
const laid = new WeakSet<Clip[]>()

/** An empty place of so many seconds: a switched-off clip that neither shows nor plays. A short file needs several in a row. */
function gap(len: number, by: Clip, m: Med): Clip[] {
  const still = m[by.media]?.kind !== 'video', top = still ? 3000 : Math.max(0.3, m[by.media].duration), sp = len < 0.3 ? 4 : 1, out: Clip[] = []
  for (let left = len; left > 0.012 && out.length < 60;) { const l = Math.min(left, top / sp); out.push({ id: uid(), media: by.media, in: 0, out: r4(l * sp), speed: sp, volume: 1, fit: 'cover', off: true, gap: true } as any); left -= l }
  return out
}
/** Puts clips at their times, with gaps between them. What would start too early loses its beginning. */
function lay(l: At[], m: Med): Clip[] {
  const out: Clip[] = []; let t = 0
  for (const x of [...l].sort((a, b) => a.s - b.s)) {
    let c = x.c; const o = out.length ? over(c) : 0, d = x.s - (t - o)
    if (d > 0.012) { const e = x.s - t; if (e > 0.012) { out.push(...gap(e, c, m)); if (c.trans) c = { ...c, trans: { kind: 'none', dur: 0.5 } }; t = x.s } }
    else if (d < -0.012) { if (clipLen(c) + d < 0.05) continue; c = startBy(c, m[c.media]?.kind !== 'video', -d) }
    out.push(c); t = t - (out.length > 1 ? over(c) : 0) + clipLen(c)
  }
  laid.add(out); return out
}
const items = (p: Project): At[] => { const s = starts(p); return p.clips.map((c, i) => ({ c, s: s[i] })).filter((x) => !isGap(x.c)) }

/** The clips after a change, with everything that was not changed at its old time. */
export function holdTime(prev: Project, next: Project, m: Med): Project {
  if (prev.clips === next.clips || laid.has(next.clips)) return next
  const was = new Map(items(prev).map((x) => [x.c.id, x])), now = new Set(next.clips.map((c) => c.id)), common = next.clips.filter((c) => was.has(c.id)).map((c) => c.id)
  const gone = prev.clips.filter((c) => !now.has(c.id)); if (gone.length && gone.every(isGap)) return next  // deleting a gap closes it
  if (common.join() !== prev.clips.filter((c) => now.has(c.id) && was.has(c.id)).map((c) => c.id).join()) return next  // two clips changed places
  const l = items(next).map(({ c, s }): At => {
    const o = was.get(c.id)
    if (o) { const d = (c.in - o.c.in) / o.c.speed; return { c, s: c.speed === o.c.speed && Math.abs(d) > 1e-3 && Math.abs(c.out - o.c.out) < 1e-3 ? o.s + d : o.s } }
    const q = [...was.values()].find((x) => x.c.media === c.media && x.c.speed === c.speed && c.in > x.c.in + 0.01 && Math.abs(c.out - x.c.out) < 0.01)
    return { c, s: q ? q.s + (c.in - q.c.in) / c.speed : s }  // the second half of a cut clip stays where it was
  })
  return { ...next, clips: lay(l, m) }
}
/** Moves a clip of the main track to a time. What lies there is covered, as on a tape. */
export function placeAt(p: Project, id: string, to: number, m: Med): Project {
  const l = items(p), me = l.find((x) => x.c.id === id); if (!me) return p
  const a = Math.max(0, to), b = a + clipLen(me.c), out: At[] = [{ c: me.c.trans ? { ...me.c, trans: { kind: 'none', dur: 0.5 } } : me.c, s: a }]
  for (const x of l) {
    if (x.c.id === id) continue
    const e = end(x), c = x.c; if (e <= a + 0.012 || x.s >= b - 0.012) { out.push(x); continue }
    const head = x.s < a - 0.05
    if (head) out.push({ s: x.s, c: { ...c, out: r4(c.in + (a - x.s) * c.speed), ...cutAt(c, a - x.s, true) } as Clip })
    if (e > b + 0.05) out.push({ s: b, c: { ...c, ...(head ? { id: uid() } : {}), in: r4(c.in + (b - x.s) * c.speed), trans: undefined, ...cutAt(c, b - x.s, false) } as Clip })
  }
  return { ...p, clips: lay(out, m) }
}
/** Takes every gap of the main track out; the clips move up. */
export const noGaps = (p: Project): Project => (p.clips.some(isGap) ? { ...p, clips: p.clips.filter((c) => !isGap(c)) } : p)
