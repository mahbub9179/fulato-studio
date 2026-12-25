/** What the check of a finished export found: every place with its time. A click goes there. */
import { useState } from 'react'
import { ShieldCheck, TriangleAlert } from 'lucide-react'
import { tr } from '../menu/i18n'
import './health.css'

export type Health = { problems: { t: number; d: number; kind: string; at: string; what: string; fix: string; ids: string[] }[]; more?: number; only?: string; not_checked?: string; took?: number }
export function HealthBox({ x, go }: { x: Health; go: (t: number) => void }) {
  const [all, setAll] = useState(false), l = x.problems || [], n = l.length + (x.more || 0)
  if (!n) return <div className="hc-ok" data-health="0">{x.not_checked ? <><TriangleAlert size={12} />{tr('The file could not be checked.')}</> : <><ShieldCheck size={12} />{tr(x.only ? 'Checked: no caption is cut off' : 'Checked: no black or frozen picture, no cut caption, sound not too loud')}</>}</div>
  return <div className="hc" data-health={n}><b><TriangleAlert size={12} />{n} {tr(n === 1 ? 'place to look at' : 'places to look at')}</b>
    {(all ? l : l.slice(0, 3)).map((p, i) => <button type="button" key={i} title={p.fix} onClick={() => go(p.t + Math.min(0.05, p.d / 2))}><time>{p.at}</time><span>{p.what}</span></button>)}
    {!all && l.length > 3 && <button type="button" className="is-more" onClick={() => setAll(true)}>{tr('Show all')} {l.length}</button>}</div>
}
