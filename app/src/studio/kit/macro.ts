/** Macros: what is done to one clip is written down, and done again to any number of others. */
import { create } from 'zustand'
import type { Project } from '../../Editor'
import { change, find, KEY, setSpeed, type Kind } from '../menu/ops'

export type Step = { k: 'set'; on: Kind; v: Record<string, any> } | { k: 'cmd'; id: string; l: string; at: number } | { k: 'norm'; to: number; peak: number } | { k: 'fade'; a: number; b: number }
export type Macro = { id: string; name: string; steps: Step[] }
export const useMacro = create<{ rec: boolean; steps: Step[]; lost: number }>(() => ({ rec: false, steps: [], lost: 0 }))
const st = useMacro.getState, put = (s: Step) => useMacro.setState((x) => ({ steps: [...x.steps, s] }))
/** Commands that mean the same on every clip. */
export const REPEAT = new Set(['split', 'freeze', 'addTr', 'addTrV', 'addTrA', 'dup', 'trimL', 'trimR'])
let last: { id: string; l: string; t: number } | null = null, quiet = 0
/** A command was started from a menu, a key or the toolbar. */
export const did = (id: string, l: string) => { if (st().rec) last = { id, l, t: Date.now() } }
/** A tool that measures each clip itself writes its own step. */
export function own(s: Step) { if (!st().rec) return; quiet = Date.now() + 1500; put(s) }

const TIME = new Set(['id', 'media', 'in', 'out', 'start', 'dur', 'row', 'lt', 'li', 'le', 'lo', 'lk', 'orig', 'text', 'kf', 'gap', 'sub', 'mc', 'ramp'])
const eq = (a: any, b: any) => a === b || JSON.stringify(a) === JSON.stringify(b)
/** The film changed: which settings of which item, or a step that belongs to one clip only? */
export function saw(p: Project, q: Project, at: number) {
  if (!st().rec) return
  if (Date.now() < quiet) { quiet = 0; return }
  for (const [k, key] of Object.entries(KEY) as [Kind, keyof Project][]) {
    const a = ((p as any)[key] || []) as any[], b = ((q as any)[key] || []) as any[]; if (a === b) continue
    const old = new Map(a.map((x) => [x.id, x])), whole = a.length === b.length && b.every((x) => old.has(x.id)), x = whole && b.find((y) => old.get(y.id) !== y && !eq(old.get(y.id), y))
    const v: Record<string, any> = {}; if (x) { const o = old.get(x.id); for (const n of new Set([...Object.keys(o), ...Object.keys(x)])) if (!TIME.has(n) && !eq(o[n], x[n])) v[n] = x[n] === undefined ? null : JSON.parse(JSON.stringify(x[n])) }
    if (Object.keys(v).length) {
      const l = st().steps, e = l[l.length - 1]
      if (e?.k === 'set' && e.on === k) useMacro.setState({ steps: [...l.slice(0, -1), { ...e, v: { ...e.v, ...v } }] }); else put({ k: 'set', on: k, v })
      return
    }
    if (last && Date.now() - last.t < 2500 && REPEAT.has(last.id)) { const i = find(p, a.find((y) => !b.includes(y))?.id || ''); put({ k: 'cmd', id: last.id, l: last.l, at: i ? Math.max(0, +(at - i.start).toFixed(3)) : 0 }); last = null; return }
    if (whole && !x) continue
    useMacro.setState((s) => ({ lost: s.lost + 1 })); return
  }
}
export const start = () => { last = null; quiet = 0; useMacro.setState({ rec: true, steps: [], lost: 0 }) }
export const stop = (): Step[] => { const l = st().steps; useMacro.setState({ rec: false }); return l }

const FITS: Record<string, Kind[]> = { look: ['clip', 'overlay'], gfx: ['clip', 'overlay'], lut: ['clip', 'overlay'], efx: ['clip', 'overlay'], volume: ['clip', 'audio', 'overlay'], fadeIn: ['clip', 'audio'], fadeOut: ['clip', 'audio'], sfx: ['clip', 'audio', 'overlay'], denoise: ['clip', 'audio'], voice: ['clip', 'audio'], opacity: ['overlay'] }
/** One "settings" step on the chosen items. */
export function setOn(p: Project, ids: Set<string>, s: Extract<Step, { k: 'set' }>, media: any): Project {
  const { speed, ...v } = s.v
  let q = change(p, ids, (x, k) => { const c: any = {}; for (const [n, y] of Object.entries(v)) if (k === s.on || (FITS[n]?.includes(k) && FITS[n].includes(s.on))) c[n] = y === null ? undefined : JSON.parse(JSON.stringify(y)); return Object.keys(c).length ? { ...x, ...c } : x })
  if (speed && s.on === 'clip') q = setSpeed(q, ids, speed, false, media)
  return q
}
/** Does the macro on the chosen items, one after another, as a single step of the history. */
export async function replay(get: () => any, m: Macro, ids: string[]): Promise<string> {
  const p0 = get().pRef.current as Project; let done = 0, bad = ''
  const wait = (ms = 60) => new Promise((ok) => setTimeout(ok, ms))
  for (const s of m.steps) {
    const E = get(), l = ids.filter((id) => find(E.pRef.current, id)), set = new Set(l); if (!l.length) break
    if (s.k === 'set') { const q = setOn(E.pRef.current, set, s, E.media); if (q !== E.pRef.current) E.commit(q); await wait() }
    else if (s.k === 'norm') { await E.normalize(set, s.to, s.peak); await wait() }
    else if (s.k === 'fade') { E.fades(set, s.a, s.b); await wait() }
    else for (const id of l) { const i = find(get().pRef.current, id); if (!i) continue; get().setSel({ kind: i.kind, id }); get().seek(Math.min(i.end - 0.05, i.start + (s.at || 0))); await wait(90); const r = String(await get().command(s.id)); if (/^Error/.test(r)) bad = r.replace(/^Error: /, '') ; await wait(90); for (let n = 0; n < 600 && get().busy; n++) await wait(100) }
    done++
  }
  const E = get(), at = E.past.indexOf(p0), n = E.past.length - Math.max(0, at); if (n > 1 && E.pRef.current !== p0) E.fold(n)
  return bad || (done ? '' : 'Nothing could be done on these items.')
}
const NAMES: Record<string, string> = { look: 'Color', gfx: 'Effects', lut: 'LUT', efx: 'Effects', tf: 'Position and size', volume: 'Volume', fadeIn: 'Fade in', fadeOut: 'Fade out', speed: 'Speed', sfx: 'Sound effects', denoise: 'Noise removal', voice: 'Voice', trans: 'Transition', ca: 'Animation', mk: 'Mask', off: 'Enable / disable', col: 'Clip color', flag: 'Flag', fit: 'Fit', opacity: 'Opacity', motion: 'Motion', bgblur: 'Blurred background', x: 'Position', y: 'Position', w: 'Size', size: 'Size', color: 'Color', font: 'Font', anim: 'Animation' }
/** What a step does, in words. */
export function words(s: Step): [string, string] {
  if (s.k === 'norm') return ['Normalize the sound', `${s.to} LUFS`]
  if (s.k === 'fade') return ['Audio fades', `${s.a} s / ${s.b} s`]
  if (s.k === 'cmd') return [s.l, s.at ? `${s.at.toFixed(1)} s` : '']
  const n = [...new Set(Object.keys(s.v).map((k) => NAMES[k] || k))], one = Object.values(s.v)
  const scale = s.v.tf && typeof s.v.tf.s === 'number' && s.v.tf.s !== 1 ? `${Math.round(s.v.tf.s * 100)}%` : ''
  return [n.join(', '), scale || (one.length === 1 && ['number', 'string'].includes(typeof one[0]) ? String(typeof one[0] === 'number' ? +one[0].toFixed(3) : one[0]) : '')]
}
