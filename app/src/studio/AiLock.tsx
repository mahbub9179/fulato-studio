import { Load, type Use } from './Load'
import { OctagonX, Play } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { api, post, useStore } from '../api'

type Work = { on: boolean; by?: string; text?: string; project?: string; since?: number; steps?: number; active?: boolean; at?: number }
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/** While an AI app works, the whole page is locked: nothing can be pressed, typed or played until all of its work is done.
 *  The person sees who works, on what and for how long. The one thing that always works is stopping the AI. */
export default function AiLock({ children }: { children: ReactNode }) {
  const [w, setW] = useState<Work>({ on: false }), [paused, setPaused] = useState(false), [pct, setPct] = useState<number | null>(null), [use, setUse] = useState<Use>(), [now, setNow] = useState(Date.now() / 1000), [busy, setBusy] = useState(false)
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
  const on = w.on
  useEffect(() => {
    if (!on) return
    was.current = document.activeElement
    window.dispatchEvent(new Event('fulato-hold'))  // the editor stops playing and saves what the person did last
    const hush = () => document.querySelectorAll<HTMLMediaElement>('video,audio').forEach((v) => v.pause())
    hush(); card.current?.focus()  // not the button: a space pressed out of habit must never stop the AI
    const inside = (t: EventTarget | null) => t instanceof Element && !!t.closest('.ai-lock')
    const keys = (e: KeyboardEvent) => { if (inside(e.target) && ['Enter', ' ', 'Tab'].includes(e.key)) { e.stopImmediatePropagation(); return } if (!/^F(5|11|12)$/.test(e.key) && !((e.ctrlKey || e.metaKey) && /^[rwt]$/i.test(e.key))) { e.preventDefault(); e.stopImmediatePropagation() } }
    const drop = (e: Event) => { if (!inside(e.target)) { e.preventDefault(); e.stopImmediatePropagation() } }
    const all = ['pointerdown', 'mousedown', 'click', 'dblclick', 'contextmenu', 'wheel', 'touchstart', 'dragover', 'drop', 'paste', 'cut'] as const
    window.addEventListener('keydown', keys, true); window.addEventListener('keyup', keys, true)
    all.forEach((k) => window.addEventListener(k, drop, { capture: true, passive: false }))
    const id = setInterval(() => setNow(Date.now() / 1000), 1000)
    setNow(Date.now() / 1000)
    return () => {
      clearInterval(id); window.removeEventListener('keydown', keys, true); window.removeEventListener('keyup', keys, true)
      all.forEach((k) => window.removeEventListener(k, drop, { capture: true })); setPct(null)
      if (was.current instanceof HTMLElement) was.current.focus({ preventScroll: true })
    }
  }, [on])
  useEffect(() => {  // how far an export is
    if (!on || !w.project || w.text !== 'is exporting') { setPct(null); return }
    let go = true
    const look = () => api(`/api/video/studio/projects/${w.project}`).then((r: any) => { const x = r.project?.export; if (go && x?.status === 'running') { setPct(x.pct || 0); setUse(x.use) } }).catch(() => {})
    void look(); const id = setInterval(look, 3000)
    return () => { go = false; clearInterval(id) }
  }, [on, w.project, w.text])
  const halt = (yes: boolean) => { setBusy(true); post('/api/pause', { on: yes }).then((r: any) => { setPaused(!!r.paused); if (yes) setW({ on: false }) }).catch((e: any) => useStore.getState().set({ toast: { text: String(e.message || e), ok: false, t: Date.now() } })).finally(() => setBusy(false)) }
  const quiet = w.active ? 0 : now - (w.at || now)
  return <>
    <div ref={page} style={{ display: 'contents' }} inert={on}>{children}</div>
    {on && <div className="ai-lock" role="dialog" aria-modal="true" aria-labelledby="ai-lock-t">
      <div className="ai-lock-card" ref={card} tabIndex={-1}>
        <img className="ai-lock-ring" src="./logo.svg" alt="" />
        <div className="ai-lock-say"><h2 id="ai-lock-t">{w.by} is working</h2>
          <p role="status">{quiet > 20 ? 'is thinking about the next step' : w.text || 'is editing'}{pct !== null && quiet <= 20 ? `, ${Math.round(pct)}%` : ''}</p></div>
        <span className="ai-lock-time">{clock(Math.max(0, now - (w.since || now)))}</span>
        <button className="ai-lock-stop" disabled={busy} onClick={() => halt(true)}><OctagonX size={16} />Stop the AI</button>
        {pct !== null && quiet <= 20 && <Load use={use} />}
        {pct !== null && <i className="ai-lock-bar" style={{ transform: `scaleX(${pct / 100})` }} />}
      </div>
      <p className="ai-lock-note">The page opens again by itself when all of the work is done.</p>
    </div>}
    {!on && paused && <div className="ai-off" role="status"><OctagonX size={16} /><span>You stopped the AI. It can't change anything now.</span>
      <button className="ai-do" disabled={busy} onClick={() => halt(false)}><Play size={13} />Let it work again</button></div>}
  </>
}
