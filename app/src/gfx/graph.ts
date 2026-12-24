/**
 * The picture engine's data: a clip's node graph, keyframes, modifiers and expressions.
 * The preview, the export page (fulato_studio/gfx.js) and the phone's exporter all read it through this file.
 */
import { rowsFrom } from './cam'

/** [time in the clip, value] and, for the move to the next keyframe: nothing (straight), -1 (hold) or a cubic Bézier x1, y1, x2, y2 */
export type KPt = [number, number, ...number[]]

/** cubic Bézier easing (like CSS cubic-bezier): progress 0..1 in, eased progress out */
export function bez(x1: number, y1: number, x2: number, y2: number, u: number) {
  const f = (a: number, b: number, s: number) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3
  let lo = 0, hi = 1
  for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (f(x1, x2, m) < u) lo = m; else hi = m }
  return f(y1, y2, (lo + hi) / 2)
}
/** how far along the move from keyframe q to the next one is, at progress u (its easing) */
export function kfEase(q: KPt, u: number) {
  if (q.length === 3 && q[2] === -1) return u >= 1 ? 1 : 0
  if (q.length >= 6) return bez(q[2], q[3], q[4], q[5], u)
  return u
}
export function kfAt(pts: KPt[] | undefined, t: number, d: number) {
  if (!pts || !pts.length) return d
  if (t <= pts[0][0]) return pts[0][1]
  for (let i = 1; i < pts.length; i++) {
    const [t1, v1] = pts[i - 1], [t2, v2] = pts[i]
    if (t <= t2) return v1 + (v2 - v1) * kfEase(pts[i - 1], t2 > t1 ? (t - t1) / (t2 - t1) : 1)
  }
  return pts[pts.length - 1][1]
}

/** Keyframes cut `at` seconds in: the part before and the part after. The curve between two keyframes keeps its shape (de Casteljau). */
export function cutKeys(pts: KPt[], at: number): [KPt[], KPt[]] {
  if (at < 0) return [[], pts.map((q) => [+(q[0] - at).toFixed(4), ...q.slice(1)] as KPt)]  // the start moves back: everything comes that much later
  const v = +kfAt(pts, at, pts[0]?.[1] ?? 0).toFixed(5), l = pts.filter((q) => q[0] < at), r = pts.filter((q) => q[0] > at).map((q) => [+(q[0] - at).toFixed(4), ...q.slice(1)] as KPt)
  const q = l[l.length - 1], z = pts.find((k) => k[0] > at), exact = pts.find((k) => k[0] === at)
  let a = q, b: KPt = exact ? [0, ...exact.slice(1)] as KPt : [0, v]
  if (!exact && q && z) {
    if (q.length === 3 && q[2] === -1) b = [0, v, -1]
    else if (q.length >= 6) {
      const u = (at - q[0]) / (z[0] - q[0]), [x1, y1, x2, y2] = q.slice(2) as number[], X = (s: number) => 3 * x1 * s * (1 - s) ** 2 + 3 * x2 * s * s * (1 - s) + s ** 3
      let lo = 0, hi = 1; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (X(m) < u) lo = m; else hi = m }
      const s = (lo + hi) / 2, mid = (p: number[], o: number[]) => [p[0] + (o[0] - p[0]) * s, p[1] + (o[1] - p[1]) * s], A = mid([0, 0], [x1, y1]), B = mid([x1, y1], [x2, y2]), C = mid([x2, y2], [1, 1]), D = mid(A, B), E = mid(B, C), P = mid(D, E), f = (n: number) => +n.toFixed(5)
      if (Math.abs(P[1]) > 1e-4) a = [q[0], q[1], f(A[0] / P[0]), f(A[1] / P[1]), f(D[0] / P[0]), f(D[1] / P[1])] as unknown as KPt
      if (Math.abs(1 - P[1]) > 1e-4) b = [0, v, f((E[0] - P[0]) / (1 - P[0])), f((E[1] - P[1]) / (1 - P[1])), f((C[0] - P[0]) / (1 - P[0])), f((C[1] - P[1]) / (1 - P[1]))] as unknown as KPt
    }
  }
  return [[...l.slice(0, -1), ...(a ? [a] : []), [+at.toFixed(4), v] as KPt], [b, ...r]]
}

/** A modifier drives a number by itself: shake, perturb, wave, bounce, audio or a written expression. */
export type Mod = { m: 'shake' | 'perturb' | 'wave' | 'bounce' | 'audio' | 'expr'; a?: number; f?: number; ph?: number; x?: string }
/** A power window: which part of the picture a node works on. Positions are shares of the frame, sizes shares of its height. */
export type Win = {
  t: 'circle' | 'rect' | 'poly' | 'curve' | 'grad'; x: number; y: number; w: number; h: number; r: number; soft: number; in?: number; inv?: boolean
  op?: 'add' | 'sub' | 'and'; pts?: [number, number][]; o?: number; off?: boolean
  /** tracking: [seconds in the clip, dx, dy, scale, degrees] */
  path?: [number, number, number, number, number][]
}
/** The qualifier: picks pixels by color. lo/hi with soft edges; hue in turns 0..1. */
export type Qual = {
  m: 'hsl' | 'rgb' | 'lum' | '3d'; h?: [number, number, number]; s?: [number, number, number]; l?: [number, number, number]
  r?: [number, number, number]; g?: [number, number, number]; b?: [number, number, number]
  pts?: [number, number, number][]; tol?: number; soft?: number; blur?: number; lo?: number; hi?: number; grow?: number; inv?: boolean; off?: boolean
}
export type GNode = {
  id: string; k: string; x: number; y: number; name?: string; off?: boolean; col?: string
  p: Record<string, any>; kf?: Record<string, KPt[]>; mod?: Record<string, Mod>
  win?: Win[]; q?: Qual; mix?: number; kinv?: boolean; kg?: number; ko?: number; blend?: string
  /** shared node: its settings live in project.gshare[sh] and change everywhere at once */
  sh?: string
  /** bookmarked in the node tree */
  bm?: boolean
  /** compound node: the nodes inside it */
  sub?: Graph
}
/** a link: the output of `a` into input `i` of `b`. 'in' is the clip's picture, 'out' the result. Input 9 is the matte. */
export type GLink = { a: string; b: string; i: number }
export type Graph = { n: GNode[]; l: GLink[]; off?: boolean }

export const gid = () => Math.random().toString(36).slice(2, 8)

/** A plain chain: in → each node → out. */
export function chain(nodes: GNode[]): Graph {
  const l: GLink[] = []; let last = 'in'
  nodes.forEach((n, i) => { n.x = 140 + i * 130; n.y = 60; l.push({ a: last, b: n.id, i: 0 }); last = n.id })
  l.push({ a: last, b: 'out', i: 0 })
  return { n: nodes, l }
}
export const emptyGraph = (): Graph => ({ n: [], l: [{ a: 'in', b: 'out', i: 0 }] })
/** True when the graph changes the picture. */
export const alive = (g?: Graph | null) => !!g && !g.off && g.n.some((n) => !n.off) && !g.l.some((e) => e.a === 'in' && e.b === 'out')

/** Puts a node after `after` (or at the end): what was connected there now goes through it. */
export function insertAfter(g: Graph, node: GNode, after?: string): Graph {
  const out = g.l.find((e) => e.b === 'out'), from = after && (after === 'in' || g.n.some((n) => n.id === after)) ? after : out?.a || 'in'
  const src = g.n.find((n) => n.id === from), x = src ? src.x + 130 : 140, y = src ? src.y : 60
  const push = g.n.map((n) => (n.y > y - 40 && n.y < y + 40 && n.x >= x - 20 ? { ...n, x: n.x + 130 } : n))
  return { ...g, n: [...push, { ...node, x, y }], l: [...g.l.map((e) => (e.a === from && e.i !== 9 ? { ...e, a: node.id } : e)), { a: from, b: node.id, i: 0 }] }
}
/** Takes nodes out; the picture passes through where they were. */
export function removeNodes(g: Graph, ids: string[]): Graph {
  let l = g.l
  for (const id of ids) {
    const into = l.find((e) => e.b === id && e.i === 0)
    l = l.filter((e) => e.b !== id).flatMap((e) => (e.a !== id ? [e] : into && !ids.includes(e.b) ? [{ ...e, a: into.a }] : into ? [{ ...e, a: into.a }] : []))
  }
  l = l.filter((e) => !ids.includes(e.a) && !ids.includes(e.b))
  if (!l.some((e) => e.b === 'out')) l = [...l, { a: 'in', b: 'out', i: 0 }]
  return { ...g, n: g.n.filter((n) => !ids.includes(n.id)), l }
}
/** Would linking a → b make a loop? */
export function loops(g: Graph, a: string, b: string): boolean {
  if (a === b) return true
  const seen = new Set<string>(), walk = (id: string): boolean => id === b || g.l.filter((e) => e.b === id).some((e) => !seen.has(e.a) && (seen.add(e.a), walk(e.a)))
  return walk(a)
}
/** Connects two nodes; an input holds one link, so an older one is replaced. */
export function connect(g: Graph, a: string, b: string, i: number): Graph {
  if (b === 'in' || a === 'out' || loops(g, a, b)) return g
  return { ...g, l: [...g.l.filter((e) => !(e.b === b && e.i === i)), { a, b, i }] }
}
export const freshIds = (g: Graph): Graph => {
  const m = new Map(g.n.map((n) => [n.id, gid()])), id = (s: string) => m.get(s) || s
  return { ...g, n: g.n.map((n) => ({ ...n, id: id(n.id), sub: n.sub && freshIds(n.sub) })), l: g.l.map((e) => ({ ...e, a: id(e.a), b: id(e.b) })) }
}

// ── numbers that move by themselves ──
const fr = (v: number) => v - Math.floor(v)
export const rnd = (n: number) => fr(Math.sin(n * 127.1 + 311.7) * 43758.5453)
/** Smooth noise, about -1..1. */
/** Pins of the Warper: where they rest is q[2], q[3]; poses move them, at the times they were set, with a spring or a bounce when that was chosen. */
export function posed(p: Record<string, any>, t: number): number[][] {
  const pts = (p.pts || []) as number[][], po = ((p.po || []) as { t: number; q: number[][] }[]).filter((x) => x && Array.isArray(x.q)).sort((a, b) => a.t - b.t); if (!po.length) return pts
  const at = (k: number, i: number) => po[k].q[i] || [pts[i][0], pts[i][1]]; let k = po.length - 1; while (k > 0 && po[k].t > t) k--
  const nx = po[k + 1], u = nx && t > po[k].t ? Math.min(1, (t - po[k].t) / Math.max(1e-4, nx.t - po[k].t)) : 0, m = p.mv || 'smooth', g = Math.max(0, Math.min(1, p.sg ?? 0.5))
  let e = u
  if (m === 'smooth') e = u * u * (3 - 2 * u)
  else if (m === 'hold') e = 0
  else if (m === 'spring') e = 1 - Math.exp(-(9 - 5.5 * g) * u) * Math.cos(u * Math.PI * (2 + 5 * g)) * (1 - u * u * u)
  else if (m === 'bounce') { let b = 0; const n = 7.5625, d = 2.75; if (u < 1 / d) e = n * u * u; else { b = u < 2 / d ? n * (u - 1.5 / d) ** 2 + 0.75 : u < 2.5 / d ? n * (u - 2.25 / d) ** 2 + 0.9375 : n * (u - 2.625 / d) ** 2 + 0.984375; e = 1 - (1 - b) * g * 2 * 0.9 } }
  if (u >= 1 && m !== 'hold') e = 1
  return pts.map((q, i) => { const a = at(k, i), b = nx ? at(k + 1, i) : a; return [a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e, q[2] ?? q[0], q[3] ?? q[1]] })
}
export const wob = (x: number, seed = 0) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return (rnd(i + seed * 57) * (1 - u) + rnd(i + 1 + seed * 57) * u) * 2 - 1 }
const hashS = (s: string) => { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 9973; return h }

/** gone: seconds that ran before this piece when a clip was cut, so what moves by itself goes on where it was */
export type Vars = { t: number; gone?: number; dur: number; fps: number; audio?: (t: number) => number }
/** Works out a written expression: + - * / % ^, brackets, t, dur, frame, value, audio and sin cos abs floor ceil sqrt min max random noise clamp mix step.
 *  It has its own reader (no eval), so a project file can never run code. */
export function expr(src: string, vars: Record<string, number>, seed = 0): number {
  const tk = src.match(/\d*\.?\d+(?:e[-+]?\d+)?|[a-z_]\w*|<=|>=|==|[-+*/%^(),<>?:]/gi) || []
  let i = 0
  const FN: Record<string, (...a: number[]) => number> = {
    sin: Math.sin, cos: Math.cos, tan: Math.tan, abs: Math.abs, floor: Math.floor, ceil: Math.ceil, round: Math.round, sqrt: (v) => Math.sqrt(Math.max(0, v)), exp: Math.exp, log: (v) => Math.log(Math.max(1e-9, v)),
    min: Math.min, max: Math.max, pow: Math.pow, random: (v = 0) => rnd(v + seed), noise: (v = 0) => wob(v, seed), clamp: (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mix: (a, b, k) => a + (b - a) * k,
    step: (e, v) => (v >= e ? 1 : 0), saw: (v) => fr(v), tri: (v) => 1 - Math.abs(fr(v) * 2 - 1),
  }
  const need = (c: string) => { if (tk[i] !== c) throw new Error(`Expected “${c}”`); i++ }
  const tern = (): number => { const c = cmp(); if (tk[i] === '?') { i++; const a = tern(); need(':'); const b = tern(); return c ? a : b } return c }
  const cmp = (): number => { let a = add(); while (['<', '>', '<=', '>=', '=='].includes(tk[i])) { const o = tk[i++], b = add(); a = +(o === '<' ? a < b : o === '>' ? a > b : o === '<=' ? a <= b : o === '>=' ? a >= b : a === b) } return a }
  const add = (): number => { let a = mul(); while (tk[i] === '+' || tk[i] === '-') a = tk[i++] === '+' ? a + mul() : a - mul(); return a }
  const mul = (): number => { let a = una(); while (tk[i] === '*' || tk[i] === '/' || tk[i] === '%') { const o = tk[i++], b = una(); a = o === '*' ? a * b : o === '/' ? (b ? a / b : 0) : b ? a % b : 0 } return a }
  const una = (): number => (tk[i] === '-' ? (i++, -una()) : tk[i] === '+' ? (i++, una()) : pw())
  const pw = (): number => { const a = atom(); if (tk[i] === '^') { i++; return Math.pow(a, una()) } return a }
  const atom = (): number => {
    const c = tk[i++]
    if (c === undefined) throw new Error('The expression ends too early')
    if (c === '(') { const v = tern(); need(')'); return v }
    if (/^[\d.]/.test(c)) return parseFloat(c)
    if (tk[i] === '(') { const f = FN[c.toLowerCase()]; if (!f) throw new Error(`Unknown function “${c}”`); i++; const a: number[] = []; if (tk[i] !== ')') { a.push(tern()); while (tk[i] === ',') { i++; a.push(tern()) } } need(')'); return f(...a) }
    if (c.toLowerCase() === 'pi') return Math.PI
    if (c in vars) return vars[c]
    throw new Error(`Unknown word “${c}”`)
  }
  const v = tern()
  if (i < tk.length) throw new Error(`Unexpected “${tk[i]}”`)
  return Number.isFinite(v) ? v : 0
}
export function modAt(m: Mod, key: string, v: number, r: Vars): number {
  const a = m.a ?? 0.1, f = m.f ?? 1, s = hashS(key) + (m.ph || 0), T = r.t + (r.gone || 0)
  if (m.m === 'shake') return v + a * (wob(T * f * 6, s) * 0.7 + wob(T * f * 13, s + 3) * 0.3)
  if (m.m === 'perturb') return v + a * wob(T * f, s)
  if (m.m === 'wave') return v + a * Math.sin((T * f + (m.ph || 0)) * Math.PI * 2)
  if (m.m === 'bounce') return v + a * Math.abs(Math.sin(T * f * Math.PI)) * Math.exp(-(m.ph || 0) * T)
  if (m.m === 'audio') return v + a * (r.audio?.(r.t) || 0)
  try { return expr(m.x || 'value', { t: T, time: T, dur: r.dur + (r.gone || 0), frame: Math.round(T * r.fps), fps: r.fps, value: v, v, audio: r.audio?.(r.t) || 0 }, s) } catch { return v }
}
/** A number setting of a node right now: its keyframes, then its modifier. `key` may point into a list setting ("gain.0"). */
export function numAt(n: GNode, key: string, base: number, r: Vars): number {
  let v = n.kf?.[key] ? kfAt(n.kf[key], r.t, base) : base
  const m = n.mod?.[key]
  if (m) v = modAt(m, n.id + key, v, r)
  return Number.isFinite(v) ? v : base
}
/** Where a tracked window is now: [dx, dy, scale, degrees]. */
export function pathAt(path: Win['path'], t: number): [number, number, number, number] {
  if (!path?.length) return [0, 0, 1, 0]
  const g = (q: number[]): [number, number, number, number] => [q[1], q[2], q[3] ?? 1, q[4] ?? 0]
  if (t <= path[0][0]) return g(path[0])
  for (let i = 1; i < path.length; i++) if (t <= path[i][0]) { const a = path[i - 1], b = path[i], k = (t - a[0]) / Math.max(1e-6, b[0] - a[0]); return [1, 2, 3, 4].map((j) => a[j] + (b[j] - a[j]) * k) as [number, number, number, number] }
  return g(path[path.length - 1])
}
/** A smooth closed line through points (Catmull-Rom), as a polygon the shader can use. */
export function smoothPts(pts: [number, number][], max = 64): [number, number][] {
  const n = pts.length; if (n < 3) return pts
  const per = Math.max(1, Math.floor(max / n)), out: [number, number][] = []
  for (let i = 0; i < n; i++) {
    const [a, b, c, d] = [pts[(i - 1 + n) % n], pts[i], pts[(i + 1) % n], pts[(i + 2) % n]]
    for (let j = 0; j < per; j++) { const u = j / per, q = (k: 0 | 1) => 0.5 * (2 * b[k] + (c[k] - a[k]) * u + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * u * u + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * u ** 3); out.push([q(0), q(1)]) }
  }
  return out
}

/** The graph for one half of a clip cut `at` seconds in: keyframes, tracked paths, paint strokes and other videos keep their moment. */
export function cutGraph(g: Graph | undefined, at: number, first: boolean): Graph | undefined {
  if (!g || first) return g
  const sh = (t: number) => +(t - at).toFixed(4)
  const one = (n: GNode): GNode => {
    const o: GNode = { ...n }
    if (n.kf) o.kf = Object.fromEntries(Object.entries(n.kf).map(([k, pts]) => [k, pts.length ? cutKeys(pts, at)[1] : pts]))
    if (n.win) o.win = n.win.map((w) => (w.path ? { ...w, path: w.path.map((q) => [sh(q[0]), q[1], q[2], q[3], q[4]] as [number, number, number, number, number]) } : w))
    const p = n.p as any
    if (p?.st?.length) o.p = { ...n.p, st: p.st.map((x: any) => (x.a === undefined && x.b === undefined ? x : { ...x, ...(x.a === undefined ? {} : { a: sh(x.a) }), ...(x.b === undefined ? {} : { b: sh(x.b) }) })).filter((x: any) => x.b === undefined || x.b > 0) }
    for (const k of ['trk', 'cam']) if (p?.[k]?.length > 1) o.p = { ...o.p, [k]: rowsFrom(p[k], at) }
    if (n.k === 'media') o.p = { ...n.p, at: +((p?.at || 0) + at * (p?.spd ?? 1)).toFixed(3) }
    if (n.sub) o.sub = cutGraph(n.sub, at, false)
    return o
  }
  return { ...g, n: g.n.map(one) }
}
