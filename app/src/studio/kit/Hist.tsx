/** Edit history as a tree: nothing you did is lost, not even after Undo and a different change. */
import { useEffect, useRef, useState } from 'react'
import { GitBranch, ListPlus } from 'lucide-react'
import { toast } from '../../api'
import { tr } from '../menu/i18n'
import { stepName } from '../menu/ops'
import { Btn, Check, Win } from '../menu/Win'
import { rows, type Node, type Tree } from './tree'
import './kit.css'

const H = 30, W = 15, COL = ['#f2a93b', '#5aa9ff', '#41c98a', '#c58cff', '#ff8d7a', '#4fd0d8']
const ago = (t: number) => { const s = Math.round((Date.now() - t) / 1000); return s < 60 ? tr('now') : s < 3600 ? `${Math.floor(s / 60)} ${tr('min')}` : `${Math.floor(s / 3600)} ${tr('h')}` }
export function HistWin({ E, close }: { E: any; close: () => void }) {
  const t = E.tree.current as Tree, [, redraw] = useState(0), [all, setAll] = useState(true), l = rows(t).filter((r) => all || r.lane === 0), now = useRef<HTMLButtonElement>(null), at = new Map(l.map((r, i) => [r.x.id, i])), lanes = Math.min(9, Math.max(0, ...l.map((r) => r.lane))), way = new Set(t.way().map((x) => x.id))
  useEffect(() => { now.current?.scrollIntoView({ block: 'center' }) }, [])
  const name = (x: Node) => { const u = t.n.get(x.up); return u ? tr(stepName(u.p, x.p)) : tr('Opened') }, go = (x: Node) => { E.goTo(x.id); redraw((n) => n + 1) }, X = (n: number) => 12 + Math.min(9, n) * W
  const keep = (x: Node) => void E.makeTl(`${E.p.name} ${tr('version')}`, { ...x.p, id: undefined, name: undefined, export: {}, rq: undefined }, true).then(() => toast(tr('Kept as its own timeline. Switch to it in the Timeline menu.'))).catch((e: any) => toast(String(e?.message || e), false))
  const key = (e: React.KeyboardEvent) => { const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!d) return; e.preventDefault(); const b = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[data-step]')], i = b.indexOf(document.activeElement as HTMLElement); b[Math.max(0, Math.min(b.length - 1, i + d))]?.focus() }
  return <Win title="History" sub={t.branches ? undefined : 'Go back, change something else, and the old way stays here as a branch.'} close={close} size="is-s" foot={<>{t.branches > 0 && <Check v={all} set={setAll} l={`${tr('Branches')} (${t.branches})`} />}<span className="flex-1" /><Btn l="Undo" off={!E.past.length} on={() => { E.run('undo'); setTimeout(() => redraw((n) => n + 1), 60) }} /><Btn l="Redo" off={!E.future.length} on={() => { E.run('redo'); setTimeout(() => redraw((n) => n + 1), 60) }} /><Btn l="Close" main on={close} /></>}>
    {!l.length ? <p className="fm-p">{tr('Nothing was changed since you opened this project.')}</p> : <div className="kt-hist" onKeyDown={key} style={{ height: l.length * H, ['--w' as any]: `${X(lanes) + 14}px` }}>
      <svg width={X(lanes) + 12} height={l.length * H} aria-hidden>{l.map((r, i) => { const u = at.get(r.x.up); if (u === undefined) return null; const a = X(r.from), b = X(r.lane), y0 = u * H + H / 2, y1 = i * H + H / 2; return <path key={r.x.id} d={a === b ? `M${a} ${y0}V${y1}` : `M${a} ${y0}C${a} ${y0 + H * 0.8} ${b} ${y0 + H * 0.2} ${b} ${y0 + H}V${y1}`} stroke={COL[r.lane % 6]} strokeOpacity={way.has(r.x.id) || r.lane ? 0.85 : 0.35} fill="none" strokeWidth="1.8" /> })}
        {l.map((r, i) => <circle key={r.x.id} cx={X(r.lane)} cy={i * H + H / 2} r={r.x.id === t.cur ? 5.5 : 3.6} fill={r.x.id === t.cur ? '#fff' : COL[r.lane % 6]} stroke={r.x.id === t.cur ? COL[r.lane % 6] : 'none'} strokeWidth="2.4" />)}</svg>
      {l.map((r, i) => <div key={r.x.id} style={{ top: i * H }} data-now={r.x.id === t.cur || undefined} data-off={!way.has(r.x.id) || undefined}><button type="button" data-step ref={r.x.id === t.cur ? now : undefined} aria-current={r.x.id === t.cur || undefined} onClick={() => go(r.x)}><span>{name(r.x)}</span>{r.x.kids.length > 1 && <GitBranch size={13} aria-label={tr('Branches here')} />}<small>{ago(r.x.at)}</small></button>
        <button type="button" className="nle-icon" title={tr('Keep as a timeline of its own')} aria-label={`${tr('Keep as a timeline of its own')}: ${name(r.x)}`} disabled={E.inside} onClick={() => keep(r.x)}><ListPlus size={14} /></button></div>)}</div>}</Win>
}
