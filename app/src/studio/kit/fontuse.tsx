/** Which fonts a film uses, one family in place of another, and the brand colors offered by every color field. */
import { useEffect, useRef } from 'react'
import { missing, useFonts } from '../../fonts'
import type { Project } from '../host'
import { useKept } from './store'

const BUILT = new Set(['sans', 'bold', 'serif', 'mono', 'bangla'])
/** Every family a project asks for by name, with how many items use it. */
export function fontsOf(p: Project): Map<string, number> {
  const out = new Map<string, number>(), add = (f: any) => { if (typeof f === 'string' && f && !BUILT.has(f)) out.set(f, (out.get(f) || 0) + 1) }
  const walk = (v: any): void => { if (Array.isArray(v)) { if (v.length && typeof v[0] === 'object') v.forEach(walk) } else if (v && typeof v === 'object') { if ((v.k === 'text' || v.k === 'show') && v.p) add(v.p.fn); Object.values(v).forEach(walk) } }
  p.texts.forEach((t) => add(t.font)); for (const k of ['clips', 'overlays', 'adjust', 'groups', 'gtl', 'gshare']) walk((p as any)[k]); return out
}
/** The same project with one family in place of another, everywhere. */
export function swapFont(p: Project, from: string, to: string): Project {
  const walk = (v: any): any => { if (Array.isArray(v)) return v.length && typeof v[0] === 'object' ? v.map(walk) : v; if (v && typeof v === 'object') { const o = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)])); if ((o.k === 'text' || o.k === 'show') && o.p?.fn === from) o.p = { ...o.p, fn: to }; return o } return v }
  const q: any = { ...p, texts: p.texts.map((t) => (t.font === from ? { ...t, font: to } : t)) }; for (const k of ['clips', 'overlays', 'adjust', 'groups', 'gtl', 'gshare']) if (q[k]) q[k] = walk(q[k]); return q
}
/** Says once per project that fonts are missing. */
const told = new Set<string>()
export function useMissing(E: any) {
  const f = useFonts(), box = useRef(E); box.current = E
  useEffect(() => { const e = box.current; if (!f.ready || !e.pid || told.has(e.pid)) return; told.add(e.pid); const l = missing(fontsOf(e.pRef.current).keys(), f); if (l.length) e.ask('fonts', 'missing') }, [f.ready, E.pid])  // eslint-disable-line react-hooks/exhaustive-deps
}
/** The colors of the brand kit in use, as swatches in the color picker of the browser. */
export function BrandColors() {
  const [v] = useKept<{ cur: string; l: { id: string; cols: string[] }[] }>('brands', { cur: '', l: [] }), cols = (v.l.find((x) => x.id === v.cur) || v.l[0])?.cols || [], n = cols.length
  useEffect(() => { if (!n) return; const f = (e: Event) => { const t = e.target as HTMLInputElement; if (t?.type === 'color' && !t.hasAttribute('list')) t.setAttribute('list', 'fl-brand') }; document.addEventListener('pointerdown', f, true); document.addEventListener('focusin', f, true); return () => { document.removeEventListener('pointerdown', f, true); document.removeEventListener('focusin', f, true) } }, [n])
  return n ? <datalist id="fl-brand">{cols.map((c) => <option key={c} value={c} />)}</datalist> : null
}
