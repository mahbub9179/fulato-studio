import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, ChevronRight, Menu as MenuIcon, X } from 'lucide-react'
import { toast } from '../../api'
import { tr } from './i18n'

/** One line of a menu. `why` says what is missing when it cannot run yet: clicking it then tells the user. */
export type Item = '-' | { l: string; id?: string; key?: string; run?: () => void; on?: boolean; off?: boolean; why?: string; sub?: Item[] | (() => Item[]); dot?: string; raw?: boolean }
export type Menu = { l: string; items: () => Item[] }
type Real = Exclude<Item, '-'>
export const subOf = (i: Real): Item[] => (typeof i.sub === 'function' ? i.sub() : i.sub || [])
const text = (i: Real) => (i.raw ? i.l : tr(i.l))

/** One open list. Its flyout opens on hover, with the right arrow, or with a click. */
function List({ items, at, keyOf, close, back, level = 0, label }: { items: Item[]; at: { x: number; y: number; w?: number }; keyOf: (id: string) => string; close: () => void; back: (dir: -1 | 0 | 1) => void; level?: number; label: string }) {
  const me = useRef<HTMLDivElement>(null), [pos, setPos] = useState<{ x: number; y: number } | null>(null), [open, setOpen] = useState(-1), [spot, setSpot] = useState({ x: 0, y: 0, w: 0 }), wait = useRef<any>(0)
  useLayoutEffect(() => {
    const r = me.current!.getBoundingClientRect()
    const x = at.x + r.width > innerWidth - 6 ? (at.w !== undefined ? Math.max(6, at.x - at.w - r.width + 4) : Math.max(6, innerWidth - r.width - 6)) : at.x
    setPos({ x, y: Math.max(6, Math.min(at.y, innerHeight - r.height - 6)) })
    if (level > 0 || (me.current as any).dataset.kb) me.current!.querySelector<HTMLElement>('[role^=menuitem]')?.focus({ preventScroll: true })
  }, [at.x, at.y]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => clearTimeout(wait.current), [])
  const show = (k: number, el: HTMLElement) => { const r = el.getBoundingClientRect(); setSpot({ x: r.right - 2, y: r.top - 5, w: r.width }); setOpen(k) }
  const rows = () => [...me.current!.querySelectorAll<HTMLElement>(':scope > [role^=menuitem]')]
  const run = (i: Real) => { if (i.off) return toast(tr(i.why || 'This needs something to be selected first.'), false); close(); i.run?.() }
  const key = (e: React.KeyboardEvent) => {
    const l = rows(), i = l.indexOf(document.activeElement as HTMLElement), go = (k: number) => l[(k + l.length) % l.length]?.focus()
    const cur = i >= 0 ? items[+l[i].dataset.i!] as Real : null
    if (e.key === 'ArrowDown') go(i + 1); else if (e.key === 'ArrowUp') go(i < 0 ? l.length - 1 : i - 1); else if (e.key === 'Home') go(0); else if (e.key === 'End') go(l.length - 1)
    else if (e.key === 'ArrowRight') { if (cur?.sub && !cur.off) show(+l[i].dataset.i!, l[i]); else back(1) }
    else if (e.key === 'ArrowLeft') back(level ? 0 : -1)
    else if (e.key === 'Escape') { if (level) back(0); else close() }
    else if (e.key === 'Enter' || e.key === ' ') { if (cur) { if (cur.sub && !cur.off) show(+l[i].dataset.i!, l[i]); else run(cur) } }
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { const c = e.key.toLowerCase(), k = [...l.slice(i + 1), ...l.slice(0, i + 1)].find((x) => x.textContent?.trim().toLowerCase().startsWith(c)); k?.focus() }
    else if (e.key !== 'Tab') return
    e.preventDefault(); e.stopPropagation()
  }
  const kid = open >= 0 ? items[open] as Real : null
  return <>
    <div ref={me} role="menu" aria-label={label} className="fm-list" style={pos ? { left: pos.x, top: pos.y } : { left: at.x, top: at.y, visibility: 'hidden' }} onKeyDown={key} onContextMenu={(e) => e.preventDefault()}>
      {items.map((i, k) => i === '-' ? <hr key={k} /> : (
        <button key={k} data-i={k} role={i.on === undefined ? 'menuitem' : 'menuitemcheckbox'} aria-checked={i.on} aria-disabled={i.off || undefined} aria-haspopup={i.sub ? 'menu' : undefined} aria-expanded={i.sub ? open === k : undefined} tabIndex={-1}
          title={i.off ? tr(i.why || 'This needs something to be selected first.') : undefined}
          onPointerEnter={(e) => { const el = e.currentTarget; clearTimeout(wait.current); wait.current = setTimeout(() => { if (i.sub && !i.off) show(k, el); else setOpen(-1) }, 110); el.focus({ preventScroll: true }) }}
          onClick={(e) => { if (i.sub && !i.off) show(k, e.currentTarget); else run(i) }}>
          <span className="fm-tick" aria-hidden>{i.dot ? <i style={{ background: i.dot }} data-on={i.on || undefined} /> : i.on ? <svg viewBox="0 0 12 12" width="11" height="11"><path d="M2 6.4 4.8 9 10 3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg> : null}</span>
          <span className="fm-l">{text(i)}</span>
          {i.sub ? <ChevronRight size={13} className="fm-more" aria-hidden /> : (i.key || (i.id && keyOf(i.id))) ? <kbd>{i.key || keyOf(i.id!)}</kbd> : null}
        </button>))}
    </div>
    {kid?.sub && <List key={open} label={text(kid)} items={subOf(kid)} at={spot} keyOf={keyOf} close={close} level={level + 1} back={(d) => { if (d === 0) { setOpen(-1); rows().find((r) => +r.dataset.i! === open)?.focus() } else back(d) }} />}
  </>
}

/** The menus across the top. Click one, then move over the others; arrow keys, Escape and a click outside work as in any desktop app. */
export function MenuBar({ menus, keyOf, end }: { menus: Menu[]; keyOf: (id: string) => string; end?: React.ReactNode }) {
  const bar = useRef<HTMLDivElement>(null), [open, setOpen] = useState(-1), [at, setAt] = useState({ x: 0, y: 0 }), before = useRef<HTMLElement | null>(null)
  const tabs = () => [...bar.current!.querySelectorAll<HTMLElement>('[role=menuitem]')]
  const show = (i: number, focus = false) => { const l = tabs(), k = (i + l.length) % l.length, r = l[k].getBoundingClientRect(); if (open < 0) before.current = document.activeElement as HTMLElement; setAt({ x: r.left, y: r.bottom + 1 }); setOpen(k); if (focus) setTimeout(() => document.querySelector<HTMLElement>('.fm-list [role^=menuitem]')?.focus(), 20) }
  const close = () => { setOpen(-1); const b = before.current; before.current = null; if (b && document.contains(b) && !bar.current?.contains(b)) b.focus({ preventScroll: true }); else (document.activeElement as HTMLElement)?.blur?.() }
  useEffect(() => {
    if (open < 0) return
    const out = (e: PointerEvent) => { const t = e.target as HTMLElement; if (!t.closest?.('.fm-list') && !bar.current?.contains(t)) close() }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !(document.activeElement as HTMLElement)?.closest?.('.fm-list')) { e.stopPropagation(); close() } }
    addEventListener('pointerdown', out, true); addEventListener('keydown', esc, true); addEventListener('blur', close); addEventListener('resize', close)
    return () => { removeEventListener('pointerdown', out, true); removeEventListener('keydown', esc, true); removeEventListener('blur', close); removeEventListener('resize', close) }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  const key = (e: React.KeyboardEvent) => {
    const l = tabs(), i = l.indexOf(e.target as HTMLElement); if (i < 0) return
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { const k = (i + (e.key === 'ArrowRight' ? 1 : -1) + l.length) % l.length; l[k].focus(); if (open >= 0) show(k) }
    else if (['ArrowDown', 'Enter', ' '].includes(e.key)) show(i, true); else return
    e.preventDefault(); e.stopPropagation()
  }
  return <div ref={bar} className="fm-bar" role="menubar" aria-label="Fulato Studio" onKeyDown={key}>
    {menus.map((m, i) => <button key={m.l} role="menuitem" aria-haspopup="menu" aria-expanded={open === i} tabIndex={i ? -1 : 0} className={i ? '' : 'is-app'}
      onPointerDown={(e) => { if (e.button) return; e.preventDefault(); if (open === i) close(); else show(i) }} onPointerEnter={() => { if (open >= 0 && open !== i) show(i) }}>{tr(m.l)}</button>)}
    <span className="flex-1" />{end}
    {open >= 0 && createPortal(<div className="nle fm-root"><List key={open} label={tr(menus[open].l)} items={menus[open].items()} at={at} keyOf={keyOf} close={close} back={(d) => { if (d) show(open + d, true) }} /></div>, document.body)}
  </div>
}

/** The same menus on a phone: one sheet, each menu opens in place. */
export function MenuSheet({ menus, close }: { menus: Menu[]; close: () => void }) {
  const [path, setPath] = useState<{ l: string; items: Item[] }[]>([]), cur = path[path.length - 1]
  useEffect(() => { const f = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close() } }; addEventListener('keydown', f, true); return () => removeEventListener('keydown', f, true) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return createPortal(<div className="nle fm-root is-mob"><div className="fm-dim" onClick={close} />
    <div className="fm-sheet" role="dialog" aria-label="Menu">
      <div className="fm-sheet-h">{cur ? <button className="nle-icon" aria-label={tr('Back')} onClick={() => setPath(path.slice(0, -1))}><ChevronDown size={20} className="rotate-90" /></button> : <MenuIcon size={18} className="mx-2" />}
        <b>{cur ? cur.l : tr('Menu')}</b><button className="nle-icon" aria-label={tr('Close')} onClick={close}><X size={19} /></button></div>
      <div className="fm-sheet-b scroll-thin">{cur ? cur.items.map((i, k) => i === '-' ? <hr key={k} /> : (
        <button key={k} aria-disabled={i.off || undefined} onClick={() => { if (i.off) return toast(tr(i.why || 'This needs something to be selected first.'), false); if (i.sub) return setPath([...path, { l: text(i), items: subOf(i) }]); close(); i.run?.() }}>
          <span className="fm-tick" aria-hidden>{i.dot ? <i style={{ background: i.dot }} data-on={i.on || undefined} /> : i.on ? '✓' : null}</span><span className="fm-l">{text(i)}</span>{i.sub && <ChevronRight size={17} className="fm-more" />}</button>))
        : menus.map((m) => <button key={m.l} onClick={() => setPath([{ l: tr(m.l), items: m.items() }])}><span className="fm-l">{tr(m.l)}</span><ChevronRight size={17} className="fm-more" /></button>)}</div>
    </div></div>, document.body)
}
/** Every line of every menu with the way to it: for the search window, the shortcuts and the console. */
export function flat(menus: Menu[]): { path: string[]; item: Real }[] {
  const out: { path: string[]; item: Real }[] = []
  const go = (l: Item[], path: string[]) => { for (const i of l) if (i !== '-') { if (i.sub) { if (path.length < 4) go(subOf(i), [...path, i.l]) } else out.push({ path, item: i }) } }
  for (const m of menus) go(m.items(), [m.l])
  return out
}
