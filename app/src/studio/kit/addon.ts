/** Add-on packs: what is installed, and putting one of its things into the film. */
import { useEffect, useState } from 'react'
import { starts, uid, type Txt } from '../../Editor'
import { api, toast } from '../../api'
import type { GNode, Graph } from '../../gfx/graph'
import { addNode, getG, pasteInto, setG, type Target } from '../edit'
import { freshIds } from '../../gfx/graph'
import { withLook } from '../looks'
import type { Project } from '../host'
import { cutNear, transition } from '../menu/ops'
import { tr } from '../menu/i18n'
import { ask, kit, lane, node, under } from './data'

export type Item = { id: string; type: 'shader' | 'transition' | 'graph' | 'lut' | 'text' | 'sound' | 'look' | 'scene'; name: string; src?: string; p?: Record<string, number>; dur?: number; base?: string; graph?: Graph; style?: Record<string, any>; look?: any; gfx?: Graph }
export type Pack = { id: string; name: string; by: string; ver: string; about: string; on: boolean; at: number; url?: string; vers: { f: string; ver: string; at: number }[]; use?: string; items: Item[] }
let L: Pack[] | null = null; const subs = new Set<() => void>()
export const setPacks = (r: { l: Pack[] } | null) => { if (r?.l) { L = r.l; subs.forEach((f) => f()) } }
/** The installed packs; null while they are being read. An older engine or a phone without a PC has none. */
export function usePacks(): Pack[] | null {
  const [, go] = useState(0); useEffect(() => { const f = () => go((n) => n + 1); subs.add(f); if (!L) void kit<{ l: Pack[] }>('packs').then(setPacks).catch(() => setPacks({ l: [] })); return () => { subs.delete(f) } }, []); return L
}
export const KIND_OF: Record<Item['type'], [string, string]> = { shader: ['Effect', 'Add to Clip'], graph: ['Effect', 'Add to Clip'], transition: ['Transition', 'Put on the Cut'], lut: ['LUT', 'Add to Clip'], text: ['Title', 'Add to Timeline'], sound: ['Sound', 'Add to Timeline'], look: ['Look', 'Use on Clip'], scene: ['Scene', 'Add to Timeline'] }

/** What an effect works on: the chosen clip, overlay or layer, otherwise the clip under the playhead. */
export function aim(E: any): Target | null {
  const p = E.pRef.current as Project, s = E.sel; if (s?.kind === 'overlay' && p.overlays.some((x) => x.id === s.id)) return { s: 'ovl', id: s.id }
  if (s?.kind === 'adjust' && p.adjust?.some((x: any) => x.id === s.id)) return { s: 'adj', id: s.id }; if (s?.kind === 'clip' && p.clips.some((x) => x.id === s.id)) return { s: 'clip', id: s.id }
  const { c } = under(p, E.tRef.current); return c ? { s: 'clip', id: c.id } : null
}
const end = (g: Graph) => { const a = g.l.find((e) => e.b === 'out')?.a; return a && a !== 'in' ? a : undefined }
/** A shader over a cut: slider A rises to the cut and falls again, slider B runs from 0 to 1. */
export function putTransition(E: any, x: { name: string; src: string[]; p?: Record<string, any>; dur?: number; base?: string }): boolean {
  let q = E.pRef.current as Project; const i = cutNear(q, E.tRef.current, E.sel); if (i < 1) { toast(tr('There is no cut between two clips yet.'), false); return false }
  const d = Math.max(0.1, Math.min(5, x.dur || 0.6)), was = starts(q)[i]; if (x.base && x.base !== 'none') q = transition(q, i, 'video', x.base, d)
  const s = starts(q)[i], a = Math.max(0, +(s < was - 0.001 ? s : s - d / 2).toFixed(3)), n: GNode = { ...node('glsl', { ...x.p, a: 0, b: 0, src: x.src }, x.name), kf: { a: [[0, 0], [+(d / 2).toFixed(3), 1], [d, 0]], b: [[0, 0], [d, 1]] } }
  const it = { id: uid(), start: a, dur: d, row: lane(q, a, a + d), b: 1, c: 1, s: 1, h: 0, w: 0, g: 0, bl: 0, gfx: { n: [n], l: [{ a: 'in', b: n.id, i: 0 }, { a: n.id, b: 'out', i: 0 }] } } as any
  E.commit({ ...q, adjust: [...(q.adjust || []), it] }); E.setSel({ kind: 'adjust', id: it.id }); E.seek(+(a + d / 2).toFixed(3)); return true
}
export function putShader(E: any, x: { name: string; src: string[]; p?: Record<string, any> }): boolean {
  const t = aim(E), p = E.pRef.current as Project; if (!t) { toast(tr('Add a clip to the timeline first.'), false); return false }
  const g = getG(p, t), [h, id] = addNode(g, 'glsl', end(g), { ...x.p, src: x.src }); E.commit(setG(p, t, { ...h, n: h.n.map((n) => (n.id === id ? { ...n, name: x.name } : n)) })); return true
}
export async function putItem(E: any, k: Pack, x: Item): Promise<boolean> {
  const p = E.pRef.current as Project, src = (x.src || '').split('\n')
  if (x.type === 'transition') return putTransition(E, { ...x, src }); if (x.type === 'shader') return putShader(E, { ...x, src })
  if (x.type === 'text') { const t = { id: uid(), text: x.name, start: E.tRef.current, dur: 3, x: 0.5, y: 0.5, size: 80, color: '#ffffff', bg: '', font: 'bold', anim: 'pop', stroke: false, ...x.style } as Txt; E.commit({ ...p, texts: [...p.texts, t] }); E.setSel({ kind: 'text', id: t.id }); return true }
  if (x.type === 'sound') {
    const r = await ask<{ media: any }>('packuse', { id: k.id, item: x.id }); if (!r) return false; const m = r.media, q = E.pRef.current as Project, a = +(E.tRef.current as number).toFixed(3); E.setMedia((l: any) => ({ ...l, [m.id]: m }))
    let row = 0; while (q.audio.some((y: any) => (y.row || 0) === row && y.start < a + m.duration && y.start + y.out - y.in > a)) row++
    const s = { id: uid(), media: m.id, start: a, in: 0, out: m.duration, volume: 1, ...(row ? { row } : {}) } as any; E.commit({ ...q, audio: [...q.audio, s] }); E.setSel({ kind: 'audio', id: s.id }); return true
  }
  if (x.type === 'scene') {  // made into a film once, then a clip whose words and colors stay fields
    const r = await ask<{ scene: string }>('packuse', { id: k.id, item: x.id }); if (!r) return false
    try { await E.saveNow(); await api(`/api/scenes/${r.scene}/place`, { method: 'POST', body: JSON.stringify({ project: E.pid, start: +(E.tRef.current as number).toFixed(3) }) }); return true } catch (e) { toast(tr((e as Error).message), false); return false }
  }
  const t = aim(E); if (!t) { toast(tr('Add a clip to the timeline first.'), false); return false }
  if (x.type === 'look') {
    const put = <T extends { id: string }>(l: T[]) => l.map((y) => (y.id === t.id ? { ...y, ...withLook(y as any, { ...x, look: x.look || {} } as any) } : y))
    if (t.s === 'adj') { toast(tr('Choose a clip first.'), false); return false }
    E.commit(t.s === 'ovl' ? { ...p, overlays: put(p.overlays) } : { ...p, clips: put(p.clips) }); return true
  }
  if (x.type === 'lut') {
    const r = await ask<{ cube: string; name: string }>('packuse', { id: k.id, item: x.id }); if (!r) return false
    let id = ''; try { id = (await (await import('../Gallery')).addLutFile(new File([r.cube], `${r.name}.cube`))).id } catch (e) { toast(tr((e as Error).message), false); return false }
    const q = E.pRef.current as Project, g = getG(q, t); E.commit(setG(q, t, addNode(g, 'lut', end(g), { id })[0])); return true
  }
  let g = getG(p, t); const f = freshIds(JSON.parse(JSON.stringify(x.graph))), inner = { n: f.n, l: f.l.filter((e) => e.a !== 'in' && e.b !== 'out') }
  if (inner.l.length || inner.n.length < 2) g = pasteInto(g, inner, end(g))[0]; else { let at = end(g); for (const n of inner.n) { const r = pasteInto(g, { n: [n], l: [] }, at); g = r[0]; at = r[1][0] } }
  E.commit(setG(p, t, g)); return true
}
