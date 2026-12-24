import { useEffect, useRef } from 'react'
/** How a menu reaches a tool that lives on a page. A page that is not open yet gets the message as soon as it opens. */
type Fn = (arg?: any) => void
const subs = new Map<string, Set<Fn>>(), late = new Map<string, { arg: any; until: number }>()
export function emit(name: string, arg?: any): boolean {
  const s = subs.get(name)
  if (s?.size) { s.forEach((f) => f(arg)); return true }
  late.set(name, { arg, until: Date.now() + 6000 }); return false
}
export function on(name: string, f: Fn): () => void {
  if (!subs.has(name)) subs.set(name, new Set())
  subs.get(name)!.add(f)
  const w = late.get(name); if (w) { late.delete(name); if (w.until > Date.now()) setTimeout(() => f(w.arg), 0) }
  return () => { subs.get(name)?.delete(f) }
}
/** Registers a page's tools; the newest functions are always the ones that run. */
export function useBus(map: Record<string, Fn>) {
  const r = useRef(map); r.current = map
  useEffect(() => { const off = Object.keys(map).map((k) => on(k, (a) => r.current[k]?.(a))); return () => off.forEach((f) => f()) }, []) // eslint-disable-line react-hooks/exhaustive-deps
}
