/** The media library of an account: bins, smart bins, tags and photo edits. The engine keeps it on a PC, the phone keeps its own. */
import { useSyncExternalStore } from 'react'
import { api, post, toast } from '../api'
import { uid } from '../Editor'
import type { Graph } from '../gfx/graph'
import type { Media, Project } from './host'

export type Bin = { id: string; name: string; up?: string; col?: string; lock?: boolean }
export type Rule = { f: string; op: string; v: string }
export type Smart = { id: string; name: string; any?: boolean; rules: Rule[] }
export type Sub = { id: string; name: string; in: number; out: number }
export type Crop = { x: number; y: number; w: number; h: number; r: number; q: number; fh: boolean; fv: boolean }
export type PEdit = { look?: any; gfx?: Graph; crop?: Crop }
export type Meta = { name?: string; note?: string; scene?: string; shot?: string; take?: string; cam?: string; angle?: string; about?: string; day?: string; size?: string; reel?: string; line?: string; prop?: string; ward?: string; light?: string; beat?: string; src?: string; lic?: string; licid?: string; until?: string; holder?: string; composer?: string; publisher?: string; rights?: string; use?: string; bin?: string; rate?: number; flag?: 'pick' | 'reject' | ''; col?: string; tags?: string[]; people?: string[]; albums?: string[]; cuts?: number[]; subs?: Sub[]; edit?: PEdit }
export type Lib = { bins: Bin[]; smart: Smart[]; albums: Bin[]; meta: Record<string, Meta>; ready?: boolean }
let lib: Lib = { bins: [], smart: [], albums: [], meta: {} }, who = '', wait: any = 0, todo: any = {}
const subs = new Set<() => void>(), tell = () => subs.forEach((f) => f())
export const getLib = () => lib
/** Reads the library once for each account that signs in. */
export async function loadLib(force = false) {
  const me = localStorage.getItem('session') || '-'; if (who === me && !force) return; if (who && who !== me) { todo = {}; lib = { bins: [], smart: [], albums: [], meta: {} } } who = me
  try {
    const r = await api<any>('/api/video/studio/library'), first = !lib.ready, n: Lib = { bins: r.bins || [], smart: r.smart || [], albums: r.albums || [], meta: { ...(r.meta || {}) }, ready: true }
    // what was changed while the library was still on its way: new bins join the ones that are there and never replace them
    for (const k of ['bins', 'smart', 'albums'] as const) if (todo[k]) { const l = first ? [...n[k], ...todo[k].filter((x: any) => !(n[k] as any[]).some((y) => y.id === x.id))] : todo[k]; (n as any)[k] = l; todo[k] = l }
    for (const [k, v] of Object.entries<any>(todo.meta || {})) if (v) n.meta[k] = { ...n.meta[k], ...v }; else delete n.meta[k]
    lib = n
  } catch (e: any) { who = ''; toast(/not found/i.test(String(e?.message)) ? 'Close Fulato Studio and open it again to use bins and tags.' : String(e?.message || e), false) }
  tell()
}
async function flush() { clearTimeout(wait); wait = 0; if (!lib.ready && (todo.bins || todo.smart || todo.albums)) { await loadLib(); if (!lib.ready) { wait = setTimeout(flush, 3000); return } } const b = todo; todo = {}; if (!Object.keys(b).length) return; try { await post('/api/video/studio/library', b) } catch (e: any) { toast(String(e?.message || e), false) } }
addEventListener('pagehide', () => { void flush() })
export const flushLib = flush
/** Shows a change at once and saves it a moment later. */
export function setLib(c: { bins?: Bin[]; smart?: Smart[]; albums?: Bin[]; meta?: Record<string, Partial<Meta> | null> }) {
  const meta = { ...lib.meta }; for (const [k, v] of Object.entries(c.meta || {})) if (v) meta[k] = { ...meta[k], ...v }; else delete meta[k]
  lib = { ...lib, ...(c.bins ? { bins: c.bins } : {}), ...(c.smart ? { smart: c.smart } : {}), ...(c.albums ? { albums: c.albums } : {}), meta }; tell()
  const q = { ...todo, ...c, meta: { ...todo.meta } }; for (const [k, v] of Object.entries(c.meta || {})) q.meta[k] = v ? { ...(q.meta[k] || {}), ...v } : null; todo = q
  clearTimeout(wait); wait = setTimeout(flush, 500)
}
export const tagAll = (ids: string[], c: Partial<Meta> | ((m: Meta) => Partial<Meta>)) => setLib({ meta: Object.fromEntries(ids.map((id) => [id, typeof c === 'function' ? c(lib.meta[id] || {}) : c])) })
export const useLib = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, getLib)
export const usedIn = (p: Project) => new Set([...p.clips, ...p.audio, ...p.overlays].map((x) => x.media))
export const newBin = (l: Bin[], name = 'Bin'): Bin => { let n = 1; while (l.some((b) => b.name === `${name} ${n}`)) n++; return { id: uid(), name: `${name} ${n}` } }
/** The bin and every bin inside it. */
export const under = (l: Bin[], id: string): Set<string> => { const s = new Set([id]); for (let go = true; go;) { go = false; for (const b of l) if (b.up && s.has(b.up) && !s.has(b.id)) { s.add(b.id); go = true } } return s }
/** Kinds of shots; the first five are what Analyze finds by itself. */
export const SHOT_SIZES = ['Close-up', 'Medium', 'Wide', 'Aerial', 'Detail', 'Extreme wide', 'Medium close-up', 'Extreme close-up', 'Over the shoulder', 'Two-shot', 'POV', 'Insert', 'Cutaway']
export const RULES: [string, string, [string, string][], 'text' | 'num' | [string, string][]][] = (() => {
  const T: [string, string][] = [['has', 'contains'], ['is', 'is'], ['not', 'is not']], N: [string, string][] = [['more', 'at least'], ['less', 'at most']], Y: [string, string][] = [['is', 'is'], ['not', 'is not']]
  return [['name', 'Name', T, 'text'], ['tag', 'Keyword', T, 'text'], ['person', 'Person', T, 'text'], ['about', 'Description', T, 'text'], ['scene', 'Scene', T, 'text'], ['kind', 'Type', Y, [['video', 'Video'], ['image', 'Picture'], ['audio', 'Sound']]],
    ['rate', 'Rating', N, 'num'], ['flag', 'Flag', Y, [['pick', 'Picked'], ['reject', 'Rejected']]], ['size', 'Shot size', Y, SHOT_SIZES.map((x) => [x, x] as [string, string])], ['day', 'Light', Y, ['Day', 'Night', 'Indoor'].map((x) => [x, x] as [string, string])],
    ['long', 'Seconds long', N, 'num'], ['wide', 'Short side, pixels', N, 'num'], ['new', 'Days since added', N, 'num'], ['used', 'In this project', Y, [['yes', 'Used']]], ['sound', 'Has sound', Y, [['yes', 'Yes']]]] as any
})()
export function fits(s: Smart, id: string, m: Media, x: Meta, used: Set<string>): boolean {
  const one = (r: Rule) => {
    const v = r.v.toLowerCase(), num = { rate: x.rate || 0, long: m.duration, wide: Math.min(m.w, m.h), new: (Date.now() / 1000 - ((m as any).added || 0)) / 86400 }[r.f as 'rate']
    if (num !== undefined) return r.op === 'less' ? num <= +r.v : num >= +r.v
    const l = ({ name: [x.name || m.name], tag: x.tags || [], person: x.people || [], about: [x.about || '', x.note || ''], scene: [x.scene || ''], kind: [m.kind], flag: [x.flag || ''], size: [x.size || ''], day: [x.day || ''], used: [used.has(id) ? 'yes' : 'no'], sound: [m.has_audio || m.kind === 'audio' ? 'yes' : 'no'] } as Record<string, string[]>)[r.f] || []
    const is = l.some((q) => q.toLowerCase() === v); return r.op === 'is' ? is : r.op === 'not' ? !is : l.some((q) => q.toLowerCase().includes(v))
  }
  return s.rules.length ? (s.any ? s.rules.some(one) : s.rules.every(one)) : false
}
export const LABELS: [string, string][] = [['#e5484d', 'Red'], ['#f5a524', 'Orange'], ['#f2d13c', 'Yellow'], ['#46a758', 'Green'], ['#2f9fd0', 'Blue'], ['#8e6cef', 'Purple'], ['#e177b8', 'Pink'], ['#9a8f82', 'Grey']]
