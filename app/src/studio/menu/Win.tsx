import { useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { tr } from './i18n'

/** A window over the editor. Escape and a click outside close it, Tab stays inside, and the focus goes back to where it was. */
export function Win({ title, sub, head, close, children, foot, size = '', side, onEnter }: { sub?: string; head?: React.ReactNode; title: string; close: () => void; children: React.ReactNode; foot?: React.ReactNode; size?: '' | 'is-s' | 'is-l' | 'is-xl'; side?: React.ReactNode; onEnter?: () => void }) {
  const box = useRef<HTMLDivElement>(null), id = useId(), last = useRef({ close, onEnter }); last.current = { close, onEnter }
  useEffect(() => {
    const was = document.activeElement as HTMLElement | null
    const f = box.current!.querySelector<HTMLElement>('[data-first]') || box.current!.querySelector<HTMLElement>('.fm-win-b input:not([type=checkbox]):not([type=radio]):not([type=color]), .fm-win-b select, .fm-win-b textarea') || box.current!
    f.focus({ preventScroll: true }); if (f instanceof HTMLInputElement && f.type === 'text') f.select()
    // Escape also when the focus was lost, because the button that had it is gone
    const lost = (e: KeyboardEvent) => { if (e.key === 'Escape' && (!document.activeElement || document.activeElement === document.body)) { e.preventDefault(); e.stopPropagation(); last.current.close() } }
    window.addEventListener('keydown', lost, true)
    return () => { window.removeEventListener('keydown', lost, true); if (was && document.contains(was)) was.focus({ preventScroll: true }) }
  }, [])
  const key = (e: React.KeyboardEvent) => {
    e.stopPropagation()
    if (e.key === 'Escape') { e.preventDefault(); last.current.close() }
    else if (e.key === 'Enter' && last.current.onEnter && !(e.target as HTMLElement).closest('button,textarea')) { e.preventDefault(); last.current.onEnter() }
    else if (e.key === 'Tab') {
      const l = [...box.current!.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea,a[href],[tabindex="0"]')].filter((x) => x.offsetParent !== null); if (!l.length) return
      const a = l[0], z = l[l.length - 1], at = document.activeElement
      if (e.shiftKey ? at === a || at === box.current : at === z) { e.preventDefault(); (e.shiftKey ? z : a).focus() }
    }
  }
  return createPortal(<div className="nle fm-root fm-back" onKeyDown={key} onPointerDown={(e) => { if (e.target === e.currentTarget) close() }}>
    <div ref={box} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} className={`fm-win ${size}`}>
      <header><b id={id}>{tr(title)}</b>{sub && <span className="fm-sub">{tr(sub)}</span>}{head && <div className="fm-head">{head}</div>}<button className="nle-icon" aria-label={tr('Close')} title={`${tr('Close')} (Esc)`} onClick={close}><X size={17} /></button></header>
      <div className="fm-win-m">{side}<div className="fm-win-b scroll-thin">{children}</div></div>
      {foot && <footer>{foot}</footer>}
    </div></div>, document.body)
}
/** A labelled line of a window. */
export const Row = ({ l, note, children, wide }: { l: string; note?: string; children: React.ReactNode; wide?: boolean }) => <div className={`fm-row ${wide ? 'is-wide' : ''}`}><span className="fm-row-l">{tr(l)}</span><div className="fm-row-c">{children}{note && <small>{tr(note)}</small>}</div></div>
export const Pick = ({ v, l, set, label, tight }: { v: string | number; l: readonly (readonly [string | number, string])[]; set: (v: any) => void; label: string; tight?: boolean }) => <div className={`fm-seg ${tight ? 'is-tight' : ''}`} role="radiogroup" aria-label={tr(label)}>{l.map(([k, n]) => <button key={k} type="button" role="radio" aria-checked={v === k} onClick={() => set(k)}>{tr(n)}</button>)}</div>
export const Check = ({ v, set, l }: { v: boolean; set: (v: boolean) => void; l: string }) => <label className="fm-check"><input type="checkbox" checked={v} onChange={(e) => set(e.target.checked)} /><span>{tr(l)}</span></label>
export const Btn = ({ on, l, main, off, first, why }: { on: () => void; l: string; main?: boolean; off?: boolean; first?: boolean; why?: string }) => <button type="button" title={off && why ? tr(why) : undefined} className={`fm-btn ${main ? 'is-main' : ''}`} disabled={off} data-first={first || undefined} onClick={on}>{tr(l)}</button>
