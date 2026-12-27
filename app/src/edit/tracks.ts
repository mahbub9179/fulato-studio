/** The order of the tracks, and solo: show or hear only some of them. */
import { byRow, FLAGS0, type Flags, type Lane, type Project, rowCount, rowFlags, type RowLane, rowOf, setRowFlags } from './model'

const rowsIn = (p: Project, l: Lane): any[] => (l === 'V' ? p.clips : l === 'T' ? p.texts : l === 'A' ? p.audio : [...(p.overlays || []), ...(p.adjust || [])])
const PICTURE = ['T', 'O', 'V'] as const

/** Moves a whole track to another place among its kind: with its items, name, color, switches, and for sound its channel in the mixer. */
export function moveRow(p: Project, lane: RowLane, from: number, to: number): Project {
  const n = rowCount(p, lane); if (from === to || from < 0 || to < 0 || from >= n || to >= n) return p
  const order = Array.from({ length: n }, (_, i) => i); order.splice(to, 0, order.splice(from, 1)[0])
  const at = new Map(order.map((old, i) => [old, i])), put = <X extends { row?: number }>(l: X[]) => byRow(l.map((x) => ({ ...x, row: at.get(rowOf(x)) || 0 })))
  const flags: Flags = { ...FLAGS0, ...(p.tracks || {}) }, tracks = order.reduce((f, old, i) => setRowFlags(f, lane, i, rowFlags(flags, lane, old)), flags)
  const q: any = { ...p, tracks }
  if (lane === 'T') q.texts = put(p.texts); else if (lane === 'O') { q.overlays = put(p.overlays || []); q.adjust = put(p.adjust || []) } else {
    q.audio = put(p.audio)
    const keys = (o: any) => o && Object.fromEntries(Object.entries(o).map(([k, v]) => { const r = /^A(\d+)$/.exec(k); return [r && at.has(+r[1]) ? 'A' + at.get(+r[1]) : k, v] }))
    if (p.mix?.s) q.mix = { ...p.mix, s: keys(p.mix.s) }
    const d = (p as any).prod; if (d && (d.roles || d.lang?.a)) q.prod = { ...d, ...(d.roles ? { roles: keys(d.roles) } : {}), ...(d.lang?.a ? { lang: { ...d.lang, a: keys(d.lang.a) } } : {}) }
  }
  return q
}
/** Is only this track shown (picture) or heard (sound)? A sound track has its solo in the mixer. */
export const soloOf = (p: Project, f: Flags, lane: Lane, row: number) => (lane === 'A' ? !!p.mix?.s?.['A' + row]?.solo : rowFlags(f, lane, row).solo)
export function setSolo(p: Project, lane: Lane, row: number, on: boolean): Project {
  const flags: Flags = { ...FLAGS0, ...(p.tracks || {}) }
  if (lane !== 'A') return { ...p, tracks: setRowFlags(flags, lane, row, { solo: on, ...(on ? { hide: false } : {}) }) }
  const k = 'A' + row, s: any = { ...(p.mix?.s || {}) }, lg = s[k]?.lg, set = (x: string) => { const { solo: _, ...rest } = s[x] || {}; s[x] = on ? { ...rest, solo: true } : rest; if (!Object.keys(s[x]).length) delete s[x] }
  for (const x of new Set([k, ...(lg ? Object.keys(s).filter((y) => s[y].lg === lg) : [])])) set(x)
  return { ...p, mix: { ...p.mix, s }, ...(on ? { tracks: setRowFlags(flags, 'A', row, { mute: false }) } : {}) } as Project
}
/** The switches as they work: while a picture track has solo, the others are hidden. A solo on a track without items does nothing. */
export function working(p: Project, f: Flags): Flags {
  const rows = PICTURE.flatMap((l) => (l === 'V' ? [[l, 0]] : Array.from({ length: rowCount(p, l) }, (_, r) => [l, r])) as [Lane, number][])
  if (!rows.some(([l, r]) => rowFlags(f, l, r).solo && rowsIn(p, l).some((x) => l === 'V' || rowOf(x) === r))) return f
  return rows.reduce((g, [l, r]) => { const x = rowFlags(f, l, r); return x.solo || x.hide ? g : setRowFlags(g, l, r, { hide: true }) }, f)
}
