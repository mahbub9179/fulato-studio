/** What the creator tools share: the way to the PC, tables read from CSV and JSON, and putting a drawn graphic on the timeline. */
import { post } from '../../api'
import { clipLen, starts, uid } from '../../Editor'
import { chain, type GNode, type Graph } from '../../gfx/graph'
import type { Clip, Media, Project } from '../host'
import { oops, useJob } from '../prod/data'
import type { Target } from '../edit'

export { oops }
export const KIT = '/api/video/studio/kit/'
export const kit = <T = any>(what: string, body: any = {}) => post(KIT + what, body) as Promise<T>
export const useKit = (done: (r: any, kind: string) => void) => useJob(done, KIT)
/** What the PC cannot do is said in one line; the window stays usable. */
export const ask = async <T = any>(what: string, body: any = {}): Promise<T | null> => { try { return await kit<T>(what, body) } catch (e) { oops(e); return null } }

// ── tables ──
/** The cells of a CSV text; the sign between them (comma, semicolon, tab) is found by itself. */
export function cells(src: string): string[][] {
  const s = src.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n'), head = s.split('\n').find((l) => l.trim()) || '', by = ['\t', ';', ','].map((d) => [d, head.split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0], out: string[][] = []
  let row: string[] = [], v = '', q = false
  for (let i = 0; i < s.length; i++) { const c = s[i]; if (q) { if (c === '"') { if (s[i + 1] === '"') { v += '"'; i++ } else q = false } else v += c } else if (c === '"' && !v.trim()) { q = true; v = '' } else if (c === by) { row.push(v.trim()); v = '' } else if (c === '\n') { row.push(v.trim()); out.push(row); row = []; v = '' } else v += c }
  row.push(v.trim()); out.push(row); return out.filter((r) => r.some((x) => x))
}
/** 1,234.5 and 12 % and $30 are numbers; a word is not. */
export const amount = (s: unknown): number => { if (typeof s === 'number') return s; const t = String(s ?? '').replace(/[\s$€£₹\u09f3%]/g, ''), u = /^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t) ? t.replace(/,/g, '') : /^-?\d+,\d+$/.test(t) ? t.replace(',', '.') : t; return u === '' ? NaN : Number(u) }
/** A table with names over its columns, from CSV or JSON. */
export function table(src: string): { cols: string[]; rows: string[][] } {
  const t = src.trim(); if (!t) return { cols: [], rows: [] }
  if (/^[[{]/.test(t)) {
    let j: any; try { j = JSON.parse(t) } catch { throw new Error('This is not valid JSON.') }
    if (!Array.isArray(j)) { const l = Object.values(j).find((x) => Array.isArray(x) && x.length && typeof x[0] === 'object'); j = l || Object.entries(j).map(([k, v]) => [k, v]) }
    if (!j.length) return { cols: [], rows: [] }
    if (Array.isArray(j[0])) { const l = j.map((r: any[]) => r.map((x) => String(x ?? ''))); return Number.isNaN(amount(l[0][1])) ? { cols: l[0], rows: l.slice(1) } : { cols: l[0].map((_: any, i: number) => (i ? `Value ${i}` : 'Name')), rows: l } }
    const cols = [...new Set(j.flatMap((r: any) => Object.keys(r || {})))] as string[]; return { cols, rows: j.map((r: any) => cols.map((c) => (typeof r[c] === 'object' && r[c] ? JSON.stringify(r[c]) : String(r[c] ?? '')))) }
  }
  const l = cells(t), named = l.length > 1 && l[0].slice(1).every((x) => Number.isNaN(amount(x))); return named ? { cols: l[0], rows: l.slice(1) } : { cols: l[0]?.map((_, i) => (i ? `Value ${i}` : 'Name')) || [], rows: l }
}
/** The rows of a chart: a name and its numbers. */
export function chartRows(src: string): { cols: string[]; rows: [string, ...number[]][] } { const t = table(src); return { cols: t.cols.slice(1), rows: t.rows.map((r) => [r[0], ...r.slice(1).map((x) => { const v = amount(x); return Number.isFinite(v) ? v : 0 })] as [string, ...number[]]).filter((r) => r.length > 1).slice(0, 60) } }

// ── on the timeline ──
/** The first upper track that is empty from a to b. */
export function lane(p: Project, a: number, b: number): number { const l = [...p.overlays, ...(p.adjust || [])] as { start: number; dur: number; row?: number }[]; for (let r = 0; ; r++) if (!l.some((x) => (x.row || 0) === r && x.start < b - 0.001 && x.start + x.dur > a + 0.001)) return r }
export const node = (k: string, p: Record<string, any>, name?: string): GNode => ({ id: uid(), k, x: 150, y: 60, p, ...(name ? { name } : {}) })
/** Puts a graph over a part of the film as an item of its own, one step of the history. */
export function addLayer(E: any, g: Graph, start: number, dur: number): string {
  const q = E.pRef.current as Project, a = Math.max(0, +start.toFixed(3)), d = Math.max(0.2, +dur.toFixed(3)), it = { id: uid(), start: a, dur: d, row: lane(q, a, a + d), b: 1, c: 1, s: 1, h: 0, w: 0, g: 0, bl: 0, gfx: g } as any
  E.commit({ ...q, adjust: [...(q.adjust || []), it] }); E.pickAdj(it.id); return it.id
}
export const addGraphic = (E: any, p: Record<string, any>, start: number, dur: number, name: string) => addLayer(E, chain([node('show', p, name)]), start, dur)
/** The clip of the main track at a moment, and where it starts. */
export const under = (p: Project, t: number): { c?: Clip; st: number; i: number } => { const s = starts(p); let i = p.clips.findIndex((c, k) => t >= s[k] - 0.001 && t < s[k] + clipLen(c) - 0.001); if (i < 0 && p.clips.length && t >= s[s.length - 1]) i = p.clips.length - 1; return { c: p.clips[i], st: s[i] || 0, i } }
export type Heard = { id: string; name: string; media: string; start: number; in: number; dur: number; sp: number }
/** Everything on the timeline that can be heard. */
export function heard(p: Project, media: Record<string, Media>): Heard[] {
  const s = starts(p); return [...p.audio.map((a) => ({ id: a.id, name: media[a.media]?.name || '', media: a.media, start: a.start, in: a.in, dur: a.out - a.in, sp: 1 })), ...p.clips.flatMap((c, i) => (media[c.media]?.has_audio && media[c.media].kind !== 'image' && !c.off ? [{ id: c.id, name: media[c.media].name, media: c.media, start: s[i], in: c.in, dur: clipLen(c), sp: c.speed }] : []))]
}
/** Reads a text file the user picks. */
export const pickText = (accept: string): Promise<{ name: string; text: string } | null> => new Promise((ok) => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.oncancel = () => ok(null); i.onchange = async () => { const f = i.files?.[0]; ok(f ? { name: f.name, text: await f.text() } : null) }; i.click() })
/** Where a graphic of the project lives: the item and its node. */
export function showOf(p: Project, sel: any): { t: Target; n: GNode; start: number; dur: number } | null {
  const j = sel?.kind === 'adjust' ? p.adjust?.find((x) => x.id === sel.id) : null, n = j?.gfx?.n.find((x) => x.k === 'show'); return j && n ? { t: { s: 'adj', id: j.id }, n, start: j.start, dur: j.dur } : null
}
