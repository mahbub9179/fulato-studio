import { alive, chain, type GNode, type Graph } from './graph'
import type { Step } from './engine'
import type { Grade } from '../grade'

/** What the picture engine reads from a project. The PC export gets the same list from studio_gfx.steps. */
export type Group = { id: string; name: string; col?: string; pre?: Graph; post?: Graph }
export type GfxClip = { id: string; gfx?: Graph; grp?: string; lt?: number; media?: string; look?: Grade }
export type GfxProject = { groups?: Group[]; gshare?: Record<string, Partial<GNode>>; gtl?: Graph | null; adjust?: { start: number; dur: number; lt?: number; gfx?: Graph; row?: number; off?: boolean }[]; set?: Record<string, any> }
/** The media that came from camera RAW files; the editor keeps this up to date. */
export const RAWS = new Set<string>()
const one = (k: string, p: Record<string, any>): Graph => ({ n: [{ id: 'set', k, x: 0, y: 0, p }], l: [{ a: 'in', b: 'set', i: 0 }, { a: 'set', b: 'out', i: 0 }] })
const kept = new WeakMap<object, { raw?: Graph; end?: Graph }>(), r3 = (v: number) => Math.round(v * 1000) / 1000, in1 = (v: number, m: number) => Math.max(-m, Math.min(m, v))
/** The graphs Project Settings add: `raw` on RAW photos, `end` on the finished picture. The same as studio_set.look. */
export function setLook(s?: Record<string, any>): { raw?: Graph; end?: Graph } {
  if (!s) return {}; const had = kept.get(s); if (had) return had
  const o: { raw?: Graph; end?: Graph } = {}
  if (s.rawon === 'project') {
    const p: Record<string, any> = {}, ex = (s.rawexp || 0) + (s.rawiso ? Math.log2(s.rawiso / 800) : 0)
    if (ex) p.exp = r3(in1(ex, 4)); if (s.rawwb) p.temp = r3(in1((s.rawwb - 5600) / 5000, 1)); if (s.rawtint) p.tint = r3(s.rawtint / 100); if (s.rawhl) p.hl = -0.6
    if (Object.keys(p).length) o.raw = one('corr', p)
  }
  if (s.cm === 'aces') o.end = one('cst', { tm: 'film', ex: -0.7 })
  kept.set(s, o); return o
}
/** Every graph that changes a clip at moment t of the film, in the order they work: group before, clip, group after, adjustment layers, timeline. */
export function stepsAt(p: GfxProject, c: GfxClip, start: number, len: number, t: number, total: number): Step[] {
  const out: Step[] = [], add = (g: Graph | null | undefined, t0: number, dur: number, gone?: number) => { if (alive(g)) out.push({ g: g!, t: Math.max(0, t - t0), dur, gone }) }
  const gr = c.grp ? p.groups?.find((x) => x.id === c.grp) : undefined, own = setLook(p.set)
  if (own.raw && c.media && RAWS.has(c.media)) add(own.raw, start, len)
  const lt = c.lt || 0  // a group has one set of keyframes for all its clips: a cut piece reads them where it was
  add(gr?.pre, start - lt, len + lt); add(c.gfx, start, len, lt); add(gr?.post, start - lt, len + lt)
  for (const a of p.adjust || []) if (a.gfx && !a.off && t >= a.start && t < a.start + a.dur) add(a.gfx, a.start, a.dur, a.lt)
  add(p.gtl, 0, total); add(own.end, 0, total)
  return out
}
/** Does the engine work on this clip at any time? (then it gets its own canvas) */
export const touched = (p: GfxProject, c: GfxClip, start: number, len: number): boolean => {
  const gr = c.grp ? p.groups?.find((x) => x.id === c.grp) : undefined, own = setLook(p.set)
  return drawn(c.look) || !!own.end || (!!own.raw && !!c.media && RAWS.has(c.media)) || alive(c.gfx) || alive(gr?.pre) || alive(gr?.post) || alive(p.gtl) || (p.adjust || []).some((a) => alive(a.gfx) && !a.off && a.start < start + len && a.start + a.dur > start)
}

const N = (k: string, p: Record<string, any>): GNode => ({ id: 'fx_' + k, k, x: 0, y: 0, p })
/** The texture of the film looks, k = strength. */
const FILM: Record<string, (k: number) => GNode[]> = {
  'creator-camcorder': (k) => [N('chroma', { d: 0.0035 * k, rad: false }), N('grainp', { amt: 0.2 * k, s: 1.6, cl: 0.5 }), N('scan', { n: 540, d: 0.1 * k, bend: 0, px: 0 })],
  'vhs-playback': (k) => [N('analog', { ln: 0.25 * k, bl: 0.6 * k, sn: 0.16 * k, rl: 0, hm: 0.2 * k, tr: 0.25 * k }), N('scan', { n: 270, d: 0.2 * k, bend: 0, px: 0 })],
  'home-movie-8mm': (k) => [N('film', { st: 'neg', amt: 0.5 * k, hal: 0.3 * k, blm: 0.2 * k, gr: 0.45 * k, gs: 2, wv: 0.35 * k, fk: 0.3 * k, vg: 0, rich: 0.2 * k }), N('dirt', { d: 0.35 * k, sc: 0.3 * k, hr: 0.2 * k, jm: 0.1 * k, fk: 0.15 * k })],
  'editorial-halftone': (k) => [{ ...N('dots', { s: 7, a: 20, cm: true }), mix: k }],
  'two-ink-print': (k) => [N('duo', { a: '#16324f', b: '#d4553c', c: '#fbf3e4', amt: k }), N('paper', { st: 'paper', amt: 0.35 * k, s: 1 })],
}
const force = (l?: Grade) => Math.max(0, Math.min(1, l?.intensity ?? 1))
/** Does a look need the picture engine? (blur, pixelate, glow and the film looks) The preview and the export then draw it the same way. */
export const drawn = (l?: Grade): boolean => !!l && (!!(l.effects?.blur || l.effects?.pixelate || l.effects?.bloom) || (!!l.preset && !!FILM[l.preset] && force(l) > 0))
/** Blur, pixelate, glow and film texture of a clip's look, as nodes. */
export function lookStep(l: Grade | undefined, t: number, dur: number): Step[] {
  const e = l?.effects || {}, n = [...(e.blur ? [N('gblur', { r: e.blur * 14 })] : []), ...(e.pixelate ? [N('mosaic', { s: 4 + e.pixelate * 60 })] : []), ...(e.bloom ? [N('glow', { g: e.bloom * 0.6 })] : []), ...(l?.preset && FILM[l.preset] && force(l) ? FILM[l.preset](force(l)) : [])]
  return n.length ? [{ g: chain(n), t, dur }] : []
}
/** The media nodes with what their shared node says. */
export const usedMedia = (steps: Step[], share: Record<string, Partial<GNode>> = {}): { id: string; m: string; at: number }[] => {
  const walk = (g: Graph, t: number): { id: string; m: string; at: number }[] => g.n.flatMap((n) => {
    const s = n.sh ? share[n.sh] : undefined, p = s?.p || n.p
    return [...((s?.k || n.k) === 'media' && p.m && !n.off ? [{ id: n.id, m: p.m as string, at: Math.max(0, (p.at || 0) + t * (p.spd || 1)) }] : []), ...(n.sub ? walk(n.sub, t) : [])]
  })
  return steps.flatMap((s) => walk(s.g, s.t))
}
