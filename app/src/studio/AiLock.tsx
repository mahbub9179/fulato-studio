import { Load, type Use } from './Load'
import { Flower } from './Flower'
import { OctagonX, Play, Square } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { api, post, useStore } from '../api'
import { useShown, worksOn } from './together'

type Work = { on: boolean; by?: string; text?: string; project?: string; since?: number; steps?: number; active?: boolean; at?: number; films?: string[] }
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** While an AI app works on the open film, the whole page is locked: nothing can be pressed, typed or played until all of its work is done.
 *  The flower works on the timeline (AiMouse.tsx); a small bar at the top says who works and for how long, or how far
 *  an export is. The one thing that always works is stopping the AI.
 *  When it works on another film, this page stays free, and the line of AiBar (together.tsx) says what it does. */
export default function AiLock({ children }: { children: ReactNode }) {
  const [w, setW] = useState<Work>({ on: false }), [paused, setPaused] = useState(false), [pct, setPct] = useState<number | null>(null), [use, setUse] = useState<Use>(), [now, setNow] = useState(Date.now() / 1000), [busy, setBusy] = useState(false), [sure, setSure] = useState(false), [more, setMore] = useState(false)
  const page = useRef<HTMLDivElement>(null), card = useRef<HTMLDivElement>(null), was = useRef<Element | null>(null)
  useEffect(() => {
    const ask = () => api('/api/status').then((r: any) => { setW(r.work || { on: false }); setPaused(!!r.paused) }).catch(() => {})
    void ask()
    const live = (e: Event) => {
      const m = (e as CustomEvent).detail
      if (m.type === 'studio_work') setW(m)
      else if (m.type === 'ai_access') setPaused(!!m.paused)
      else if (m.type === 'studio_hello') void ask()  // the connection was lost for a moment
    }
    window.addEventListener('fulato-live', live)
    return () => window.removeEventListener('fulato-live', live)
  }, [])
  const film = useShown(), on = worksOn(w, film)
  useEffect(() => {
    if (!on) return
    was.current = document.activeElement
    window.dispatchEvent(new Event('fulato-hold'))  // the editor stops playing and saves what the person did last
    const hush = () => document.querySelectorAll<HTMLMediaElement>('video,audio').forEach((v) => v.pause())
    hush(); card.current?.focus()  // not the button: a space pressed out of habit must never stop the AI
    const inside = (t: EventTarget | null) => t instanceof Element && !!t.closest('.ai-now')
    const keys = (e: KeyboardEvent) => { if (inside(e.target) && ['Enter', ' ', 'Tab'].includes(e.key)) { e.stopImmediatePropagation(); return } if (!/^F(5|11|12)$/.test(e.key) && !((e.ctrlKey || e.metaKey) && /^[rwt]$/i.test(e.key))) { e.preventDefault(); e.stopImmediatePropagation() } }
    const drop = (e: Event) => {
      if (inside(e.target)) return
      e.preventDefault(); e.stopImmediatePropagation()
      if (e.type === 'pointerdown' && !matchMedia('(prefers-reduced-motion: reduce)').matches) card.current?.animate([{ transform: 'none' }, { transform: 'scale(1.07)' }, { transform: 'none' }], 320)  // here is what holds the page
    }
    const all = ['pointerdown', 'mousedown', 'click', 'dblclick', 'contextmenu', 'wheel', 'touchstart', 'dragover', 'drop', 'paste', 'cut'] as const
    window.addEventListener('keydown', keys, true); window.addEventListener('keyup', keys, true)
    all.forEach((k) => window.addEventListener(k, drop, { capture: true, passive: false }))
    const id = setInterval(() => setNow(Date.now() / 1000), 1000)
    setNow(Date.now() / 1000)
    return () => {
      clearInterval(id); window.removeEventListener('keydown', keys, true); window.removeEventListener('keyup', keys, true)
      all.forEach((k) => window.removeEventListener(k, drop, { capture: true })); setPct(null); setSure(false); setMore(false)
      if (was.current instanceof HTMLElement) was.current.focus({ preventScroll: true })
    }
  }, [on])
  useEffect(() => {  // how far an export is
    if (!on || !w.active || !w.project || w.text !== 'is exporting') { setPct(null); return }
    let go = true
    const look = () => api(`/api/video/studio/projects/${w.project}`).then((r: any) => { const x = r.project?.export; if (go && x?.status === 'running') { setPct(x.pct || 0); setUse(x.use) } }).catch(() => {})
    void look(); const id = setInterval(look, 2000)
    return () => { go = false; clearInterval(id) }
  }, [on, w.active, w.project, w.text])
  useEffect(() => { if (!sure) return; const id = setTimeout(() => setSure(false), 4000); return () => clearTimeout(id) }, [sure])
  const halt = (yes: boolean) => { setBusy(true); post('/api/pause', { on: yes }).then((r: any) => { setPaused(!!r.paused); if (yes) setW({ on: false }) }).catch((e: any) => useStore.getState().set({ toast: { text: String(e.message || e), ok: false, t: Date.now() } })).finally(() => setBusy(false)) }
  useEffect(() => {  // in the row of the editor's own top bar, wherever that is
    const h = document.querySelector('.nle-head')?.getBoundingClientRect()
    if (on) card.current?.style.setProperty('--at', `${h ? Math.max(4, h.top + h.height / 2 - 22) : 8}px`)
  }, [on, now])
  const quiet = w.active ? 0 : now - (w.at || now), out = pct !== null, says = quiet > 6 ? 'is thinking' : !w.active && w.text === 'is exporting' ? 'has exported the video' : w.text || 'is editing'
  return <>
    <div ref={page} style={{ display: 'contents' }} inert={on}>{children}</div>
    {on && <div className="ai-lock" role="dialog" aria-modal="true" aria-labelledby="ai-now-t">
      <div className="ai-now" ref={card} tabIndex={-1} data-out={out}>
        <div className="ai-now-row">
          <span className="ai-now-home"><Flower mood={quiet > 6 ? 'think' : 'dance'} size={36} pct={out ? pct : null} /></span>
          <h2 id="ai-now-t">{w.by}<span className="sr-only"> is working. The page opens again by itself.</span></h2>
          <p role="status" title={says}>{says}</p>
          {out ? <button className="ai-now-n" aria-expanded={more} title="What this computer is doing" onClick={() => setMore(!more)}>{Math.round(pct)}%</button>
            : <span className="ai-now-n">{clock(Math.max(0, now - (w.since || now)))}</span>}
          <button className="ai-now-stop" data-sure={sure} disabled={busy} title="Stop the AI and open the page" onClick={() => (sure ? halt(true) : setSure(true))}><Square size={11} fill="currentColor" />{sure ? 'Press again' : 'Stop'}</button></div>
        {out && more && <Load use={use} />}
      </div>
    </div>}
    {!on && paused && <div className="ai-off" role="status"><OctagonX size={16} /><span>You stopped the AI. It can't change anything now.</span>
      <button className="ai-do" disabled={busy} onClick={() => halt(false)}><Play size={13} />Let it work again</button></div>}
  </>
}
