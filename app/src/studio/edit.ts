/** Changing a node graph: which graph of the project is open, and every action on its nodes. The pages share these. */
import type { Clip, Project } from '../Editor'
import { emptyGraph, freshIds, gid, insertAfter, kfAt, removeNodes, type GNode, type Graph, type KPt } from '../gfx/graph'
import { KIND, defaults, withDef } from '../gfx/nodes'

/** Which graph is open: a clip's own, its group's (before or after the clip's), an overlay's, an adjustment layer's or the whole timeline's. `path` = compound nodes entered. */
export type Target = { s: 'clip' | 'ovl' | 'adj' | 'pre' | 'post' | 'tl'; id: string; path?: string[] }
export type Ed = {
  p: () => Project
  /** change while dragging */ live: (p: Project) => void
  /** end of a drag: one undo step */ done: () => void
  /** a change at once */ now: (p: Project) => void
}
const inside = (g: Graph | undefined, path: string[]): Graph | undefined => (path.length ? inside(g?.n.find((n) => n.id === path[0])?.sub, path.slice(1)) : g)
const into = (g: Graph, path: string[], v: Graph): Graph => (path.length ? { ...g, n: g.n.map((n) => (n.id === path[0] ? { ...n, sub: into(n.sub || emptyGraph(), path.slice(1), v) } : n)) } : v)

export function rootG(p: Project, t: Target): Graph | undefined {
  if (t.s === 'clip') return p.clips.find((c) => c.id === t.id)?.gfx
  if (t.s === 'ovl') return p.overlays.find((c) => c.id === t.id)?.gfx
  if (t.s === 'adj') return p.adjust?.find((c) => c.id === t.id)?.gfx
  if (t.s === 'tl') return p.gtl || undefined
  return p.groups?.find((g) => g.id === t.id)?.[t.s]
}
export const getG = (p: Project, t: Target): Graph => inside(rootG(p, t), t.path || []) || emptyGraph()
export function setG(p: Project, t: Target, v: Graph): Project {
  const g = into(rootG(p, t) || emptyGraph(), t.path || [], v), put = <T extends { id: string }>(l: T[] | undefined, x: object) => (l || []).map((c) => (c.id === t.id ? { ...c, ...x } : c))
  if (t.s === 'clip') return { ...p, clips: put(p.clips, { gfx: g }) }
  if (t.s === 'ovl') return { ...p, overlays: put(p.overlays, { gfx: g }) }
  if (t.s === 'adj') return { ...p, adjust: put(p.adjust, { gfx: g }) }
  if (t.s === 'tl') return { ...p, gtl: g }
  return { ...p, groups: put(p.groups, { [t.s]: g }) }
}
/** A node with what its shared settings say. */
export const full = (p: Project, n: GNode): GNode => { const s = n.sh ? p.gshare?.[n.sh] : undefined; return s ? { ...n, ...s, id: n.id, x: n.x, y: n.y, sh: n.sh } as GNode : n }
/** Changes one node (its shared settings when it is a shared node). */
export function patchNode(p: Project, t: Target, id: string, ch: Partial<GNode> | ((n: GNode) => Partial<GNode>)): Project {
  const g = getG(p, t), n = g.n.find((x) => x.id === id); if (!n) return p
  const f = full(p, n), c = typeof ch === 'function' ? ch(f) : ch
  if (n.sh && p.gshare?.[n.sh]) {
    const { x, y, ...rest } = c, own = { ...(x !== undefined ? { x } : {}), ...(y !== undefined ? { y } : {}) }
    const q = Object.keys(rest).length ? { ...p, gshare: { ...p.gshare, [n.sh]: { ...p.gshare[n.sh], ...rest } } } : p
    return Object.keys(own).length ? setG(q, t, { ...g, n: g.n.map((x) => (x.id === id ? { ...x, ...own } : x)) }) : q
  }
  return setG(p, t, { ...g, n: g.n.map((x) => (x.id === id ? { ...x, ...c } : x)) })
}
export const fresh = (k: string, p: Record<string, any> = {}, more: Partial<GNode> = {}): GNode => ({ id: gid(), k, x: 0, y: 0, p, ...(k === 'comp' ? { sub: emptyGraph() } : {}), ...more })

/** Adds a node after the chosen one. A node without a picture input is placed on top with a Merge. */
export function addNode(g: Graph, k: string, after?: string, p: Record<string, any> = {}): [Graph, string] {
  const kind = KIND[k], n = fresh(k, p)
  if (!kind) return [g, '']
  if (kind.ins === 0 || (kind.cat === 'shape' && !p.asMask)) {
    const m = fresh('merge'), q = insertAfter(g, m, after), at = q.n.find((x) => x.id === m.id)!
    n.x = at.x; n.y = at.y + 95
    return [{ ...q, n: [...q.n, n], l: [...q.l, { a: n.id, b: m.id, i: 1 }] }, n.id]
  }
  return [insertAfter(g, n, after), n.id]
}
const xy = (g: Graph, id: string) => g.n.find((n) => n.id === id) || { x: 10, y: 60 }
/** A branch next to the chosen node, joined by a Parallel or a Layer mixer (an existing one gets one more input). */
export function addBranch(g: Graph, kind: 'par' | 'lay', sel?: string): [Graph, string] {
  const last = g.l.find((e) => e.b === 'out')?.a, at = sel && g.n.some((n) => n.id === sel) ? sel : last && last !== 'in' ? last : ''
  const n = fresh('corr')
  if (!at) return [insertAfter(g, n), n.id]
  const src = g.l.find((e) => e.b === at && e.i === 0)?.a || 'in', here = xy(g, at)
  const to = g.l.find((e) => e.a === at && e.i !== 9), mx = to && g.n.find((x) => x.id === to.b && x.k === kind)
  if (mx) {
    const used = g.l.filter((e) => e.b === mx.id && e.i !== 9).map((e) => e.i), i = [0, 1, 2, 3, 4, 5, 6, 7].find((q) => !used.includes(q))
    if (i === undefined) return [g, at]
    n.x = here.x; n.y = Math.max(...used.map((q) => xy(g, g.l.find((e) => e.b === mx.id && e.i === q)!.a).y)) + 85
    return [{ ...g, n: [...g.n, n], l: [...g.l, { a: src, b: n.id, i: 0 }, { a: n.id, b: mx.id, i }] }, n.id]
  }
  const m = fresh(kind), q = insertAfter(g, m, at)
  n.x = here.x; n.y = here.y + 85
  return [{ ...q, n: [...q.n, n], l: [...q.l, { a: src, b: n.id, i: 0 }, { a: n.id, b: m.id, i: 1 }] }, n.id]
}
/** Outside node: works on everything the chosen node's mask leaves out. */
export function addOutside(g: Graph, sel: string): [Graph, string] {
  const n = fresh('corr', {}, { kinv: true, name: 'Outside' }), q = insertAfter(g, n, sel)
  return [{ ...q, l: [...q.l, { a: sel, b: n.id, i: 9 }] }, n.id]
}
/** Red, green and blue apart, a node on each, and back together. */
export function addSplitter(g: Graph, sel?: string): [Graph, string] {
  const c = fresh('comb'), q0 = insertAfter(g, c, sel), at = xy(q0, c.id), src = q0.l.find((e) => e.b === c.id && e.i === 0)!.a
  const q = { ...q0, n: q0.n.map((n) => (n.x >= at.x && n.id !== c.id ? { ...n, x: n.x + 260 } : n.id === c.id ? { ...n, x: n.x + 260 } : n)), l: q0.l.filter((e) => e.b !== c.id) }
  let first = ''
  ;(['r', 'g', 'b'] as const).forEach((ch, i) => {
    const s = fresh('chan', { ch }, { x: at.x, y: at.y - 80 + i * 80 }), w = fresh('corr', {}, { x: at.x + 130, y: at.y - 80 + i * 80, name: ['Red', 'Green', 'Blue'][i] }); first ||= w.id
    q.n.push(s, w); q.l.push({ a: src, b: s.id, i: 0 }, { a: s.id, b: w.id, i: 0 }, { a: w.id, b: c.id, i })
  })
  return [q, first]
}
/** The chosen nodes become one compound node. */
export function makeCompound(g: Graph, ids: string[]): [Graph, string] | null {
  const S = new Set(ids), ins = g.l.filter((e) => S.has(e.b) && !S.has(e.a)), outs = g.l.filter((e) => S.has(e.a) && !S.has(e.b))
  if (!ids.length || new Set(ins.map((e) => e.a)).size > 1 || new Set(outs.map((e) => e.a)).size > 1) return null
  const ns = g.n.filter((n) => S.has(n.id)), mx = Math.min(...ns.map((n) => n.x)), my = Math.min(...ns.map((n) => n.y))
  const c = fresh('comp', {}, { x: mx, y: my, name: 'Compound' })
  c.sub = { n: ns.map((n) => ({ ...n, x: n.x - mx + 140, y: n.y - my + 60 })), l: [...g.l.filter((e) => S.has(e.a) && S.has(e.b)), ...ins.map((e) => ({ ...e, a: 'in' })), ...(outs.length ? [{ a: outs[0].a, b: 'out', i: 0 }] : [{ a: ns[ns.length - 1].id, b: 'out', i: 0 }])] }
  return [{ ...g, n: [...g.n.filter((n) => !S.has(n.id)), c], l: [...g.l.filter((e) => !S.has(e.a) && !S.has(e.b)), ...(ins.length ? [{ a: ins[0].a, b: c.id, i: 0 }] : []), ...outs.map((e) => ({ ...e, a: c.id }))] }, c.id]
}
/** A compound node opens up into the graph around it. */
export function breakCompound(g: Graph, id: string): Graph {
  const c = g.n.find((n) => n.id === id); if (!c?.sub) return g
  const s = freshIds(c.sub), from = g.l.find((e) => e.b === id && e.i === 0)?.a, last = s.l.find((e) => e.b === 'out')?.a
  return { ...g, n: [...g.n.filter((n) => n.id !== id), ...s.n.map((n) => ({ ...n, x: n.x + c.x - 140, y: n.y + c.y - 60 }))],
    l: [...g.l.filter((e) => e.b !== id && e.a !== id), ...s.l.filter((e) => e.b !== 'out').flatMap((e) => (e.a === 'in' ? (from ? [{ ...e, a: from }] : []) : [e])), ...g.l.filter((e) => e.a === id).flatMap((e) => (last === 'in' ? (from ? [{ ...e, a: from }] : []) : last ? [{ ...e, a: last }] : []))] }
}
/** Copies of nodes with the links between them. */
export const cutOut = (g: Graph, ids: string[]): Graph => ({ n: g.n.filter((n) => ids.includes(n.id)), l: g.l.filter((e) => ids.includes(e.a) && ids.includes(e.b)) })
export function pasteInto(g: Graph, bits: Graph, after?: string): [Graph, string[]] {
  const f = freshIds(JSON.parse(JSON.stringify(bits))) as Graph
  if (f.n.length === 1) { const n = f.n[0]; if (KIND[n.k]?.ins !== 0) return [insertAfter(g, n, after), [n.id]] }
  return [{ ...g, n: [...g.n, ...f.n.map((n) => ({ ...n, x: n.x + 40, y: n.y + 110 }))], l: [...g.l, ...f.l] }, f.n.map((n) => n.id)]
}
export const cutNodes = removeNodes
/** Neat columns, from the picture to the result. */
export function tidy(g: Graph): Graph {
  const d = new Map<string, number>(), dep = (id: string, k = 0): number => { if (id === 'in' || k > 200) return 0; const h = d.get(id); if (h !== undefined) return h; const v = 1 + Math.max(0, ...g.l.filter((e) => e.b === id).map((e) => dep(e.a, k + 1))); d.set(id, v); return v }
  const row = new Map<number, number>(), n = [...g.n].sort((a, b) => a.y - b.y).map((x) => { const c = dep(x.id), r = row.get(c) || 0; row.set(c, r + 1); return { ...x, x: 10 + c * 130, y: 60 + r * 85 } })
  return { ...g, n }
}

// ── settings and keyframes ──
const near = (pts: KPt[] | undefined, t: number, fps: number) => (pts || []).findIndex(([q]) => Math.abs(q - t) < 0.6 / fps)
export const baseOf = (n: GNode, key: string): any => {
  const [a, i] = key.split('.')
  if (a === 'mix') return n.mix ?? 1
  if (a === 'kg') return n.kg ?? 1
  if (a === 'ko') return n.ko ?? 0
  if (/^w\d+$/.test(a) && i) return (n.win?.[+a.slice(1)] as any)?.[i] ?? 0
  const v = withDef(n.k, n.p)[a]
  return i === undefined ? v : (v || [])[+i]
}
export const valueOf = (n: GNode, key: string, t: number): any => { const b = baseOf(n, key); return typeof b === 'number' ? kfAt(n.kf?.[key], t, b) : b }
/** Sets a setting; a keyframed one changes its keyframe at this moment (or gets a new one). */
export function setVal(n: GNode, key: string, v: any, t: number, fps: number): Partial<GNode> {
  const pts = n.kf?.[key]
  if (pts && typeof v === 'number') { const i = near(pts, t, fps); return { kf: { ...n.kf, [key]: i >= 0 ? pts.map((q, j) => (j === i ? [q[0], v, ...q.slice(2)] as KPt : q)) : [...pts, [+t.toFixed(4), v] as KPt].sort((a, b) => a[0] - b[0]) } } }
  const [a, i] = key.split('.')
  if (a === 'mix' || a === 'kg' || a === 'ko') return { [a]: v }
  if (/^w\d+$/.test(a) && i) return { win: (n.win || []).map((w, j) => (j === +a.slice(1) ? { ...w, [i]: v } : w)) }
  if (i === undefined) return { p: { ...n.p, [a]: v } }
  const l = [...withDef(n.k, n.p)[a]]; l[+i] = v
  return { p: { ...n.p, [a]: l } }
}
/** Sets a whole list setting ([r,g,b,y], [x,y]); parts that have keyframes get theirs. */
export function setList(n: GNode, key: string, v: number[], t: number, fps: number): Partial<GNode> {
  let m = { ...n }
  v.forEach((x, i) => { m = { ...m, ...setVal(m, `${key}.${i}`, x, t, fps) } })
  return { p: m.p, ...(m.kf ? { kf: m.kf } : {}) }
}
export const kfState = (n: GNode, keys: string[], t: number, fps: number): 'none' | 'has' | 'here' => (keys.some((k) => near(n.kf?.[k], t, fps) >= 0) ? 'here' : keys.some((k) => n.kf?.[k]) ? 'has' : 'none')
export function toggleKf(n: GNode, keys: string[], t: number, fps: number): Partial<GNode> {
  const kf = { ...(n.kf || {}) }, on = kfState(n, keys, t, fps) === 'here'; let m = n
  for (const k of keys) {
    const pts = kf[k], v = valueOf(n, k, t); if (typeof v !== 'number') continue
    const i = near(pts, t, fps)
    if (on) { if (i < 0) continue; const rest = pts.filter((_, j) => j !== i); if (rest.length) kf[k] = rest; else { delete kf[k]; m = { ...m, kf: undefined, ...setVal({ ...m, kf: undefined }, k, v, t, fps) } } }
    else if (i < 0) kf[k] = [...(pts || []), [+t.toFixed(4), v] as KPt].sort((a, b) => a[0] - b[0])
  }
  return { p: m.p, mix: m.mix, kg: m.kg, ko: m.ko, win: m.win, kf: Object.keys(kf).length ? kf : undefined }
}
/** Which names of settings can carry keyframes on this node. */
export const kfKeys = (n: GNode, k: string): string[] => { const d = defaults(n.k)[k]; return Array.isArray(d) && typeof d[0] === 'number' ? d.map((_: any, i: number) => `${k}.${i}`) : [k] }
export const label = (n: GNode, key: string) => {
  const [a, i] = key.split('.'), q = KIND[n.k]?.p.find((x) => x.k === a)
  if (a === 'mix') return 'Mix'
  if (/^w\d+$/.test(a)) return `Window ${+a.slice(1) + 1} ${({ x: 'X', y: 'Y', w: 'width', h: 'height', r: 'turn', soft: 'softness', in: 'inside', o: 'opacity' } as any)[i] || i}`
  return `${q?.l || a}${i === undefined ? '' : ' ' + (q?.t === 'p' ? 'XY'[+i] : q?.t === 'c' ? 'RGB'[+i] : (q?.n || 0) >= 3 ? 'RGBY'[+i] : +i + 1)}`
}
export const nodeName = (n: GNode) => n.name || KIND[n.k]?.name || n.k
export type { Clip, Project }
