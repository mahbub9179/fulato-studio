/** Beside the menus: which cut this is, whether the picture is locked, the next date, and how much length is left. */
import { total } from '../../Editor'
import type { Project } from '../host'
import { tr } from '../menu/i18n'
import { usePrefs } from '../menu/prefs'
import { hms, prodOf } from './data'
import { dueText, nextMile } from './dates'
import type { Here } from './here'
import './prod.css'

/** Another window with the same film: it is said even when the other chips are off, because two people saving over each other lose work. */
export function Others({ h, reload }: { h: Here; reload: () => void }) {
  if (!h.others.length && !h.newer) return null
  const o = h.others[0], who = !o || o.same ? tr('Also open in another window') : `${o.name} ${tr('has this project open too')}`
  return <span className="pr-chips">{h.newer ? <button type="button" className="pr-chip" data-over title={tr('The film was saved there after your last save. Undo brings your version back.')} onClick={reload}>{tr('Changed in another window: load it')}</button>
    : <span className="pr-chip" title={tr('Work on it in one window at a time: the last save counts. For work side by side make a second timeline and join them later.')}>{who}{h.others.length > 1 ? ` +${h.others.length - 1}` : ''}</span>}</span>
}
export default function Chips({ p, ask }: { p: Project; ask: (k: string, arg?: string) => void }) {
  const pf = usePrefs(), pr = prodOf(p); if (pf.chips === false) return null
  const m = nextMile(pr), left = pr.target ? pr.target - total(p) : 0, open = (pr.notes || []).filter((x) => !x.done).length; if (!pr.stage && !pr.lock && !pr.target && !m && !open) return null
  return <span className="pr-chips">
    {(pr.stage || pr.lock) && <button type="button" className="pr-chip" title={tr('Cut Stages and Versions')} onClick={() => ask('stages')}>{pr.lock && <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden><path d="M3.5 5.5V4a2.5 2.5 0 0 1 5 0v1.5M2.5 5.5h7v5h-7z" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" /></svg>}{tr(pr.lock ? 'Picture Lock' : pr.stage!)}{pr.round ? ` · ${tr('Round')} ${pr.round}` : ''}</button>}
    {m && <button type="button" className="pr-chip" data-over={m[1]!.due! < new Date().toISOString().slice(0, 10) || undefined} title={`${tr(m[0])}: ${m[1]!.due}`} onClick={() => ask('plan')}>{tr(m[0])}: {dueText(m[1]!.due!)}</button>}
    {!!pr.target && <button type="button" className="pr-chip" data-over={left < -0.5 || undefined} title={tr('Planned length')} onClick={() => ask('plan')}>{left < -0.5 ? `+${hms(-left)}` : `${hms(left)} ${tr('to go')}`}</button>}
    {!!open && <button type="button" className="pr-chip" title={tr('Open review notes')} onClick={() => ask('plan', 'notes')}>{open} {tr(open === 1 ? 'note' : 'notes')}</button>}
  </span>
}
