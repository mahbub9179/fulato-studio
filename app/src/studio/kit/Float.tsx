/** Windows that float: they can be moved, sized, docked and taken out onto another screen. */
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Minus, PictureInPicture2, X } from 'lucide-react'
import { toast } from '../../api'
import { tr } from '../menu/i18n'
import './kit.css'

type Pos = { x: number; y: number; w: number; h: number }
const read = (id: string): Pos | null => { try { return JSON.parse(localStorage.getItem('fulato.float.' + id) || 'null') } catch { return null } }
/** A second browser window with the look of the editor; whatever is drawn into it goes on working here. */
export function outside(name: string, title: string, w: number, h: number, gone: () => void): { win: Window; box: HTMLElement } | null {
  const o = window.open('', name, `popup,width=${Math.round(w)},height=${Math.round(h)}`); if (!o) { toast('The browser blocked the second window. Allow pop-ups for Fulato Studio and try again.', false); return null }
  o.document.body.innerHTML = ''; o.document.head.innerHTML = ''; o.document.title = title
  for (const s of document.querySelectorAll('style,link[rel=stylesheet]')) o.document.head.appendChild(s.cloneNode(true)); for (const a of ['class', 'data-theme', 'style', 'lang']) { const v = document.documentElement.getAttribute(a); if (v) o.document.documentElement.setAttribute(a, v) }
  const d = o.document.createElement('div'); d.className = 'nle fm-root kt-out'; o.document.body.style.margin = '0'; o.document.body.appendChild(d); o.addEventListener('pagehide', gone); return { win: o, box: d }
}
export function Float({ id, title, close, children, foot, w = 420, h = 360, dock, out = true, tools }: { id: string; title: string; close: () => void; children: React.ReactNode; foot?: React.ReactNode; w?: number; h?: number; dock?: boolean; out?: boolean; tools?: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null), had = useRef(read(id)).current, [min, setMin] = useState(false), [far, setFar] = useState<{ win: Window; box: HTMLElement } | null>(null), fr = useRef(far); fr.current = far
  const fit = (p: Pos): Pos => { const W = innerWidth, H = innerHeight, ww = Math.min(p.w, W - 16), hh = Math.min(p.h, H - 16); return { w: ww, h: hh, x: Math.max(8, Math.min(W - ww - 8, p.x)), y: Math.max(8, Math.min(H - 48, p.y)) } }
  const [pos, setPos] = useState<Pos>(() => fit(had || { w, h, x: innerWidth - w - 24, y: 84 }))
  useEffect(() => { try { localStorage.setItem('fulato.float.' + id, JSON.stringify(pos)) } catch { /* full */ } }, [pos, id])
  useEffect(() => { const f = () => setPos((p) => fit(p)); addEventListener('resize', f); return () => removeEventListener('resize', f) }, [])
  useEffect(() => { const el = box.current; if (!el || far || dock || min) return; const o = new ResizeObserver(() => { const r = el.getBoundingClientRect(); if (r.width > 40 && (Math.abs(r.width - pos.w) > 2 || Math.abs(r.height - pos.h) > 2) && innerWidth > 767) setPos((p) => ({ ...p, w: Math.round(r.width), h: Math.round(r.height) })) }); o.observe(el); return () => o.disconnect() }, [far, dock, min, pos.w, pos.h])
  useEffect(() => () => fr.current?.win.close(), [])
  const drag = (e: React.PointerEvent) => { if ((e.target as HTMLElement).closest('button,input,select') || dock || e.button) return; const el = e.currentTarget as HTMLElement, a = [e.clientX - pos.x, e.clientY - pos.y]; el.setPointerCapture(e.pointerId); const mv = (q: PointerEvent) => setPos((p) => fit({ ...p, x: q.clientX - a[0], y: q.clientY - a[1] })), up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up) }; el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up) }
  // the keyboard can move it too
  const key = (e: React.KeyboardEvent) => { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); close(); return } const d = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[e.key]; if (d && e.altKey && !dock) { e.preventDefault(); setPos((p) => fit({ ...p, x: p.x + d[0], y: p.y + d[1] })) } }
  const inner = <><header onPointerDown={far ? undefined : drag}><b>{tr(title)}</b>{tools}<span className="flex-1" />
    {out && innerWidth > 767 && <button type="button" className="nle-icon" title={tr(far ? 'Back into the editor' : 'Open in its own window')} aria-label={tr(far ? 'Back into the editor' : 'Open in its own window')} onClick={() => { if (far) { far.win.close(); setFar(null) } else setFar(outside('fulato-' + id, tr(title), pos.w, pos.h, () => setFar(null))) }}><PictureInPicture2 size={15} /></button>}
    {!far && !dock && <button type="button" className="nle-icon" title={tr(min ? 'Open again' : 'Make small')} aria-label={tr(min ? 'Open again' : 'Make small')} aria-expanded={!min} onClick={() => setMin(!min)}><Minus size={15} /></button>}
    <button type="button" className="nle-icon" title={tr('Close')} aria-label={tr('Close')} onClick={close}><X size={15} /></button></header>
    {!min && <div className="kt-float-b scroll-thin">{children}</div>}{!min && foot && <footer>{foot}</footer>}</>
  if (far) return createPortal(<div className="kt-float is-out" onKeyDown={key}>{inner}</div>, far.box)
  return createPortal(<div ref={box} className={`nle fm-root kt-float ${dock ? 'is-dock' : ''} ${min ? 'is-min' : ''}`} role="dialog" aria-label={tr(title)} tabIndex={-1} onKeyDown={key} style={dock ? { height: pos.h } : { left: pos.x, top: pos.y, width: pos.w, height: min ? undefined : pos.h }}>{inner}</div>, document.body)
}
