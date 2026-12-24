/** Drawn frames kept in memory, so the second play of a part with effects is smooth. The oldest ones go first when the limit is reached. */
import { pref } from './prefs'
/** How sharp effects are drawn while editing (Project Settings > Proxy resolution, Composition resolution, Frame cache). The menu host keeps it up to date. */
export const DRAW = { k: 1, long: 0, cache: 'smart' as 'none' | 'smart' | 'user' }
type F = { b: ImageBitmap; id: string; n: number }
const all = new Map<string, F>(); let size = 0
const drop = (k: string) => { const f = all.get(k); if (f) { size -= f.n; f.b.close(); all.delete(k) } }
export const cacheInfo = () => ({ n: all.size, mb: Math.round(size / 1048576), max: pref<number>('fmem') || 1024 })
export function clearFrames(id = '') { for (const [k, f] of all) if (!id || f.id === id) drop(k) }
export function getFrame(k: string): ImageBitmap | null { const f = all.get(k); if (!f) return null; all.delete(k); all.set(k, f); return f.b }
const busy = new Set<string>()
export function keepFrame(k: string, id: string, c: HTMLCanvasElement) {
  if (all.has(k) || busy.has(k) || busy.size > 2) return
  busy.add(k)
  createImageBitmap(c).then((b) => { const n = b.width * b.height * 4, top = (pref<number>('fmem') || 1024) * 1048576; all.set(k, { b, id, n }); size += n; for (const o of all.keys()) { if (size <= top) break; drop(o) } }).catch(() => {}).finally(() => busy.delete(k))
}
/** A number for each object: the same object, the same number. A changed setting is always a new object. */
const ids = new WeakMap<object, number>(); let next = 1
export const idOf = (o: any) => { if (!o || typeof o !== 'object') return String(o ?? ''); let n = ids.get(o); if (!n) { n = next++; ids.set(o, n) } return '#' + n }
