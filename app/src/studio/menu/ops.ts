/** Changes to a project made by the menus: plain functions from one project to the next, for one item or many at once. */
import { codeSec } from '../tc'
import { clipLen, cutAt, starts, total, uid } from '../../Editor'
import type { Clip, Media, Project, Sel } from '../host'
import { markCopy } from '../kit/mark'

export type Kind = 'clip' | 'text' | 'audio' | 'overlay' | 'adjust'
export type Item = { kind: Kind; x: any; start: number; end: number; row: number }
export const KEY: Record<Kind, 'clips' | 'texts' | 'audio' | 'overlays' | 'adjust'> = { clip: 'clips', text: 'texts', audio: 'audio', overlay: 'overlays', adjust: 'adjust' }
const KINDS = Object.keys(KEY) as Kind[]
/** Overlays and adjustment layers share their tracks. */
export const lane = (k: Kind) => (k === 'adjust' ? 'overlay' : k)
export const lenOf = (k: Kind, x: any): number => (k === 'clip' ? clipLen(x) : x.dur === undefined ? x.out - x.in : x.dur)
const r3 = (v: number) => +v.toFixed(3)

/** Every item of the timeline with its place in time. */
export function all(p: Project): Item[] {
  const st = starts(p)
  return KINDS.flatMap((kind) => ((p[KEY[kind]] || []) as any[]).map((x, i) => { const start = kind === 'clip' ? st[i] : x.start; return { kind, x, start, end: start + lenOf(kind, x), row: kind === 'clip' ? 0 : x.row || 0 } }))
}
export const find = (p: Project, id: string) => all(p).find((i) => i.x.id === id)
export const pickSel = (i?: Item): Sel => (i ? { kind: i.kind, id: i.x.id } : null)
/** Changes the chosen items. */
export function change(p: Project, ids: Set<string>, f: (x: any, k: Kind) => any): Project {
  const n: any = { ...p }
  for (const k of KINDS) { const l = p[KEY[k]] as any[] | undefined; if (l?.some((x) => ids.has(x.id))) n[KEY[k]] = l.map((x) => (ids.has(x.id) ? f(x, k) : x)) }
  return n
}
export function without(p: Project, ids: Set<string>): Project {
  const n: any = { ...p }
  for (const k of KINDS) { const l = p[KEY[k]] as any[] | undefined; if (l?.some((x) => ids.has(x.id))) n[KEY[k]] = l.filter((x) => !ids.has(x.id)) }
  return n
}
/** Delete, and close the gap on every track something was taken from (the main track always closes its gaps). */
export function ripple(p: Project, ids: Set<string>): Project {
  const gone = all(p).filter((i) => ids.has(i.x.id) && i.kind !== 'clip'), n: any = without(p, ids)
  for (const k of KINDS) if (k !== 'clip' && n[KEY[k]]) n[KEY[k]] = n[KEY[k]].map((x: any) => {
    const cut = gone.filter((g) => lane(g.kind) === lane(k) && g.row === (x.row || 0) && g.end <= x.start + 0.02).reduce((a, g) => a + g.end - g.start, 0)
    return cut ? { ...x, start: Math.max(0, r3(x.start - cut)) } : x
  })
  return n
}
/** Moves the chosen free items (texts, layers, sounds). The main track has no gaps, so its clips stay. */
export function nudge(p: Project, ids: Set<string>, d: number): Project | null {
  const free = all(p).filter((i) => ids.has(i.x.id) && i.kind !== 'clip'); if (!free.length) return null
  const by = Math.max(-Math.min(...free.map((i) => i.start)), d), mine = new Set(free.map((i) => i.x.id))
  return change(p, mine, (x) => ({ ...x, start: +(x.start + by).toFixed(4) }))
}
// ── copy and paste, also from one timeline to another ──
type Kept = { items: { kind: Kind; x: any; at: number }[]; media: Record<string, Media> }
let board: Kept | null = null
export const kept = () => board
export function copy(p: Project, ids: Set<string>, media: Record<string, Media>): number {
  const l = all(p).filter((i) => ids.has(i.x.id)).sort((a, b) => a.start - b.start); if (!l.length) return 0; markCopy()
  const t0 = l[0].start, used: Record<string, Media> = {}
  for (const i of l) for (const m of [i.x.media, ...(i.x.mc?.angles || []).map((a: any) => a.media)]) if (m && media[m]) used[m] = media[m]
  board = { items: l.map((i) => ({ kind: i.kind, x: JSON.parse(JSON.stringify(i.x)), at: i.start - t0 })), media: used }
  return l.length
}
const again = (x: any) => ({ ...x, id: uid(), lk: undefined })
/** Pastes at the playhead. Clips go after the chosen clip, or (insert) into the timeline where the playhead is. */
export function paste(p: Project, now: number, after: string, insert = false): [Project, string[]] | null {
  if (!board) return null
  const ids: string[] = [], n: any = { ...p }, links = new Map<string, string>()
  const fresh = (x: any) => { const y = again(x); ids.push(y.id); if (x.lk) { if (!links.has(x.lk)) links.set(x.lk, uid()); y.lk = links.get(x.lk) } return y }
  const clips = board.items.filter((i) => i.kind === 'clip').map((i, k) => { const y = fresh(i.x); return k ? y : { ...y, trans: undefined } }), len = clips.reduce((a, c) => a + clipLen(c), 0)
  let t0 = now
  if (clips.length) {
    if (insert) { const q = openAt(p, now); n.clips = [...q.clips.slice(0, q.at), ...clips, ...q.clips.slice(q.at)] }
    else { const i = p.clips.findIndex((c) => c.id === after), at = i < 0 ? p.clips.length : i + 1; n.clips = [...p.clips.slice(0, at), ...clips, ...p.clips.slice(at)]; if (board.items.length > clips.length) t0 = starts(n as Project)[at] }
  }
  const free = board.items.filter((i) => i.kind !== 'clip')
  if (insert) { const d = Math.max(len, ...free.map((i) => i.at + lenOf(i.kind, i.x))); for (const k of KINDS) if (k !== 'clip' && n[KEY[k]] && (clips.length || free.some((f) => lane(f.kind) === lane(k)))) n[KEY[k]] = n[KEY[k]].map((x: any) => (x.start >= now - 0.01 ? { ...x, start: r3(x.start + d) } : x)) }
  for (const i of free) n[KEY[i.kind]] = [...(n[KEY[i.kind]] || []), { ...fresh(i.x), start: r3(t0 + i.at) }]
  return [n, ids]
}
/** The main track cut open at a time: where new clips go. */
function openAt(p: Project, now: number): { clips: Clip[]; at: number } {
  const st = starts(p), i = p.clips.findIndex((c, k) => now > st[k] + 0.05 && now < st[k] + clipLen(c) - 0.05)
  if (i < 0) { const k = p.clips.findIndex((_, j) => st[j] >= now - 0.05); return { clips: p.clips, at: k < 0 ? p.clips.length : k } }
  const c = p.clips[i], cut = c.in + (now - st[i]) * c.speed
  return { clips: [...p.clips.slice(0, i), { ...c, out: cut, ...cutAt(c, (cut - c.in) / c.speed, true) }, { ...c, id: uid(), in: cut, trans: undefined, ...cutAt(c, (cut - c.in) / c.speed, false) }, ...p.clips.slice(i + 1)], at: i + 1 }
}
export function duplicate(p: Project, ids: Set<string>): [Project, string[]] {
  const l = all(p).filter((i) => ids.has(i.x.id)), n: any = { ...p }, out: string[] = []
  const cl = l.filter((i) => i.kind === 'clip')
  if (cl.length) { const last = p.clips.findIndex((c) => c.id === cl[cl.length - 1].x.id), add = cl.map((i) => again(i.x)); out.push(...add.map((c) => c.id)); n.clips = [...p.clips.slice(0, last + 1), ...add, ...p.clips.slice(last + 1)] }
  const free = l.filter((i) => i.kind !== 'clip'); if (free.length) { const span = Math.max(...free.map((i) => i.end)) - Math.min(...free.map((i) => i.start)); for (const i of free) { const y = again(i.x); out.push(y.id); n[KEY[i.kind]] = [...n[KEY[i.kind]], { ...y, start: r3(i.start + span) }] } }
  return [n, out]
}
/** Joins an item with the next one when they were one piece before (the same file, going on where the first one stops). */
export function join(p: Project, id: string, media: Record<string, Media>): Project | string {
  const i = find(p, id); if (!i) return 'Select the first of the two clips.'
  const no = 'These two do not belong together: only clips that were split from one piece can be joined.'
  if (i.kind === 'clip') {
    const k = p.clips.findIndex((c) => c.id === id), a = p.clips[k], b = p.clips[k + 1]
    if (!b) return 'There is no clip after this one.'
    if (a.media !== b.media || a.speed !== b.speed || Math.abs(a.out - b.in) > 0.05) return no
    const kf = a.kf || b.kf ? Object.fromEntries([...new Set([...Object.keys(a.kf || {}), ...Object.keys(b.kf || {})])].map((n) => { const x = (a.kf as any)?.[n] || [], y = ((b.kf as any)?.[n] || []).map((q: any) => [r3(q[0] + clipLen(a)), ...q.slice(1)]); return [n, [...x, ...y.filter((q: any) => !x.some((z: any) => Math.abs(z[0] - q[0]) < 0.01))]] })) as any : undefined
    return { ...p, clips: [...p.clips.slice(0, k), { ...a, out: b.out, kf, fadeOut: b.fadeOut, le: b.le, ...(a.ca || b.ca ? { ca: { ...a.ca, out: b.ca?.out } } : {}), ...(a.efx || b.efx ? { efx: [...(a.efx || []), ...(b.efx || []).filter((e) => !a.efx?.some((f) => f.id === e.id))] } : {}) }, ...p.clips.slice(k + 2)] }
  }
  const nx = all(p).filter((y) => y.kind === i.kind && y.row === i.row && y.x.id !== id && Math.abs(y.start - i.end) < 0.05)[0]
  if (!nx) return 'There is nothing right after this one on its track.'
  const a = i.x, b = nx.x
  if (i.kind === 'text' ? a.text !== b.text : i.kind === 'adjust' ? false : a.media !== b.media || Math.abs((i.kind === 'audio' ? a.out : media[a.media]?.kind === 'image' ? a.in : a.in + a.dur) - b.in) > 0.05) return no
  return change(without(p, new Set([b.id])), new Set([id]), (x) => (i.kind === 'audio' ? { ...x, out: b.out, fadeOut: b.fadeOut, le: b.le } : { ...x, le: b.le, dur: r3(x.dur + lenOf(i.kind, b)), ...(i.kind === 'text' || i.kind === 'overlay' ? { out: x.anim !== 'none' && b.out === 'fade' ? undefined : b.out } : {}) }))
}
/** Sets how long an item is. A clip keeps its speed, so it shows more or less of its file. */
export function setLen(p: Project, id: string, want: number, media: Record<string, Media>): Project | string {
  const i = find(p, id); if (!i) return 'Select an item first.'
  if (want < 0.1) return 'That is too short.'
  const m = i.x.media ? media[i.x.media] : undefined, timed = !!m && m.kind !== 'image'
  const top = !timed ? 36000 : i.kind === 'clip' ? (m!.duration - i.x.in) / i.x.speed : m!.duration - i.x.in
  if (want > top + 0.02) return `This file is only long enough for ${top.toFixed(2)} s here.`
  const d = Math.min(want, top)
  return change(p, new Set([id]), (x) => (i.kind === 'clip' ? { ...x, out: r3(x.in + d * x.speed) } : i.kind === 'audio' ? { ...x, out: r3(x.in + d) } : { ...x, dur: r3(d) }))
}
/** New speed for the chosen clips. `keep` holds the length: the clip then shows another amount of its file. */
export function setSpeed(p: Project, ids: Set<string>, sp: number, keep: boolean, media: Record<string, Media>): Project {
  const s = Math.max(0.25, Math.min(4, sp))
  return change(p, ids, (x, k) => {
    if (k !== 'clip' || media[x.media]?.kind === 'image') return x
    const f = x.speed / s, kf = x.kf && !keep ? Object.fromEntries(Object.entries(x.kf).map(([n, l]) => [n, (l as any[]).map((q) => [r3(q[0] * f), ...q.slice(1)])])) : x.kf
    return { ...x, speed: +s.toFixed(4), kf, ...(keep ? { out: Math.min(media[x.media]?.duration || x.out, r3(x.in + clipLen(x) * s)) } : {}) }
  })
}
// ── transitions ──
/** The cut nearest to the playhead (or the start of the chosen clip): the number of the clip after it. */
export function cutNear(p: Project, now: number, sel: Sel): number {
  if (sel?.kind === 'clip' || sel?.kind === 'trans') { const i = p.clips.findIndex((c) => c.id === sel.id); if (i > 0) { const st = starts(p); return i + 1 < p.clips.length && Math.abs(st[i + 1] - now) < Math.abs(st[i] - now) ? i + 1 : i } }
  const st = starts(p); let best = -1
  for (let i = 1; i < p.clips.length; i++) if (best < 0 || Math.abs(st[i] - now) < Math.abs(st[best] - now)) best = i
  return best
}
export function transition(p: Project, i: number, what: 'both' | 'video' | 'audio', kind: string, dur: number): Project {
  const d = Math.max(0.1, Math.min(dur, clipLen(p.clips[i - 1]) * 0.9, clipLen(p.clips[i]) * 0.9))
  return { ...p, clips: p.clips.map((c, k) => {
    let y: any = c
    if (k === i && what !== 'audio') y = { ...y, trans: { kind, dur: +d.toFixed(2) } }
    if (what !== 'video' && k === i - 1) y = { ...y, fadeOut: +(d / 2).toFixed(2) }
    if (what !== 'video' && k === i) y = { ...y, fadeIn: +(d / 2).toFixed(2) }
    return y
  }) }
}
// ── what changed, for the history list ──
const NAMES: Record<string, string> = { clips: 'clip', texts: 'text', audio: 'sound', overlays: 'overlay', adjust: 'adjustment', marks: 'marker' }
const PROPS: [string, string[]][] = [['Color', ['look', 'lut']], ['Effects', ['gfx', 'efx']], ['Speed', ['speed', 'ramp']], ['Trim', ['in', 'out', 'dur']], ['Move', ['start', 'row', 'x', 'y']], ['Transform', ['tf', 'kf', 'fit', 'fx', 'fy', 'w', 'bgblur']], ['Transition', ['trans']], ['Sound', ['volume', 'fadeIn', 'fadeOut', 'sfx', 'voice', 'denoise', 'duck']], ['Text', ['text', 'font', 'size', 'color', 'bg', 'anim', 'tfx']], ['Clip color', ['col']], ['Flag', ['flag']], ['Enable or disable', ['off']], ['Link', ['lk']], ['Replace', ['media']]]
export function stepName(a: Project, b: Project): string {
  for (const k of ['clips', 'texts', 'overlays', 'adjust', 'audio', 'marks'] as const) {
    const x = (a[k] || []) as any[], y = (b[k] || []) as any[]; if (x === y) continue
    const many = (n: number) => `${n > 1 ? n + ' ' : ''}${NAMES[k]}${n > 1 ? 's' : ''}`, A = new Map(x.map((i) => [i.id, i])), B = new Map(y.map((i) => [i.id, i]))
    const add = y.filter((i) => !A.has(i.id)), gone = x.filter((i) => !B.has(i.id))
    if (add.length && gone.length) return `Replace ${many(add.length)}`
    if (add.length) { const cut = k !== 'marks' && add.every((n) => x.some((o) => o.media === n.media && o.text === n.text && B.has(o.id) && lenOf(k === 'clips' ? 'clip' : 'text', B.get(o.id)) < lenOf(k === 'clips' ? 'clip' : 'text', o) - 0.01)); return cut ? 'Split' : `Add ${many(add.length)}` }
    if (gone.length) return `Delete ${many(gone.length)}`
    const ch = y.filter((i) => JSON.stringify(i) !== JSON.stringify(A.get(i.id)))
    if (!ch.length) { if (x.map((i) => i.id).join() !== y.map((i) => i.id).join()) return `Reorder ${NAMES[k]}s`; continue }
    const o = A.get(ch[0].id), hit = PROPS.find(([, l]) => l.some((q) => JSON.stringify(ch[0][q]) !== JSON.stringify(o[q])))
    return `${hit?.[0] || 'Change'}: ${many(ch.length)}`
  }
  for (const [k, n] of [['mix', 'Mixer'], ['tracks', 'Tracks'], ['set', 'Project settings'], ['w', 'Frame size'], ['bg', 'Background'], ['gtl', 'Timeline grade'], ['groups', 'Clip groups'], ['name', 'Rename'], ['cover', 'Cover'], ['master', 'Loudness'], ['burn', 'Data burn-in']] as const) if (JSON.stringify((a as any)[k]) !== JSON.stringify((b as any)[k])) return n
  return 'Change'
}
/** The picture without any grade or effect: for the bypass view. */
export const bare = (p: Project): Project => ({ ...p, gtl: null, groups: [], adjust: [], clips: p.clips.map((c) => ({ ...c, look: undefined, lut: undefined, gfx: undefined, vers: undefined, ver: undefined, grp: undefined, efx: undefined } as any)), overlays: p.overlays.map((o) => ({ ...o, look: undefined, gfx: undefined })) })
/** Puts the grades and effects back into a project that was changed in the bypass view. */
export function dress(n: Project, was: Project): Project {
  const c = new Map(was.clips.map((x) => [x.id, x as any])), o = new Map(was.overlays.map((x) => [x.id, x as any]))
  const back = (x: any, y: any, l: string[]) => (y ? { ...x, ...Object.fromEntries(l.map((k) => [k, y[k]])) } : x)
  return { ...n, gtl: was.gtl, groups: was.groups, adjust: was.adjust, clips: n.clips.map((x) => back(x, c.get(x.id), ['look', 'lut', 'gfx', 'vers', 'ver', 'grp', 'efx'])), overlays: n.overlays.map((x) => back(x, o.get(x.id), ['look', 'gfx'])) }
}
/** The span of the chosen items. */
export function span(p: Project, ids: Set<string>): [number, number] | null {
  const l = all(p).filter((i) => ids.has(i.x.id)); return l.length ? [Math.min(...l.map((i) => i.start)), Math.max(...l.map((i) => i.end))] : null
}
/** The In and Out marks as a range inside the film, or null when neither is set. */
export function ioOf(p: Project): [number, number] | null {
  const io = (p as any).io as [number | null, number | null] | null | undefined, d = total(p); if (!io || (io[0] === null && io[1] === null)) return null
  const a = Math.max(0, Math.min(io[0] ?? 0, d)), b = Math.max(0, Math.min(io[1] ?? d, d)); return b - a > 0.02 ? [a, b] : null
}
export const secsOf = (text: string, fps: number): number | null => {
  const s = text.trim(); if (!s) return null
  if (/^\d+(\.\d+)?\s*s?$/.test(s) && !/^\d{5,}$/.test(s)) return parseFloat(s)
  const q = /^\d{5,8}$/.test(s) ? s.padStart(8, '0').match(/../g)! : s.split(/[:;]/), n = q.map(Number); if (n.some((v) => !Number.isFinite(v)) || n.length > 4) return null
  const [f, sec, m = 0, h = 0] = n.length === 4 || /^\d{5,8}$/.test(s) ? [...n].reverse() : [0, ...[...n].reverse()]
  return codeSec(h, m, sec, f, fps, s.includes(';'))
}
