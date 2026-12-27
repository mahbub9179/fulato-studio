import { useEffect, useRef, useState } from 'react'
import { Flower } from './Flower'
import { onLive, worksOn } from './together'

const KEY = 'fulato-ai-mouse'
export const mouseOn = () => { try { return localStorage.getItem(KEY) !== '0' } catch { return true } }
export const setMouseOn = (on: boolean) => { try { localStorage.setItem(KEY, on ? '1' : '0') } catch { /* private window */ } }

const WHERE: Record<string, string> = { view_project: '[data-monitor]', view_scene: '[data-monitor]', keep_subject_in_frame: '[data-monitor]', make_scene: '[data-monitor]', edit_scene: '[data-monitor]',
  import_media: '[data-library],.st-side', view_media: '[data-library],.st-side', make_music: '[data-library],.st-side', make_voice: '[data-library],.st-side', make_sound: '[data-library],.st-side', find_blocks: '[data-library],.st-side', capture_website: '[data-library],.st-side', measure_media: '[data-library],.st-side' }
type XY = { x: number; y: number }
const nap = (ms: number) => new Promise((r) => setTimeout(r, ms))
const doing = (t: string) => { const x = t.replace(/^is /, ''); return x && x[0].toUpperCase() + x.slice(1) }  // “is making a voice”: Making a voice
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** The part of an element that can be seen, inside its scrolling timeline and the window. */
function seen(el: Element | null): DOMRect | null {
  if (!el) return null
  const r = el.getBoundingClientRect(), b = el.closest('[data-tl-scroll]')?.getBoundingClientRect()
  const l = Math.max(r.left, b?.left ?? 0, 0), t = Math.max(r.top, b?.top ?? 0, 0), x = Math.min(r.right, b?.right ?? innerWidth, innerWidth), y = Math.min(r.bottom, b?.bottom ?? innerHeight, innerHeight)
  return x - l > 3 && y - t > 3 ? new DOMRect(l, t, x - l, y - t) : null
}

/** The flower is the hand of the AI app: it flies to every item that app changes and says what it does there. When it only waits for an
 *  export it goes back to the small bar at the top (AiLock.tsx). It never touches the page itself. */
export function AiMouse({ pid }: { pid: string }) {
  const box = useRef<HTMLDivElement>(null), at = useRef<XY | null>(null), queue = useRef<(() => Promise<void>)[]>([]), going = useRef(false), hide = useRef(0), idle = useRef(0), work = useRef(false), who = useRef({ by: '', label: '' })
  const [m, setM] = useState({ by: '', text: '', off: true, press: false, busy: false, left: false, think: false })
  useEffect(() => {
    let alive = true
    const put = (p: XY) => { at.current = p; if (box.current) box.current.style.transform = `translate3d(${p.x}px,${p.y}px,0)` }
    const home = (): XY | null => { const r = document.querySelector('.ai-now-home')?.getBoundingClientRect(); return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null }
    const glide = (to: XY) => new Promise<void>((done) => {
      const a = at.current || home() || { x: innerWidth * 0.5, y: innerHeight * 0.45 }, far = Math.hypot(to.x - a.x, to.y - a.y)
      setM((o) => ({ ...o, off: false, think: false, left: to.x > innerWidth - 300 }))
      if (still() || document.hidden || far < 2) { put(to); return done() }
      const ms = Math.min(850, 260 + far * 0.55), bend = Math.min(70, far * 0.14), nx = -(to.y - a.y) / far, ny = (to.x - a.x) / far, t0 = performance.now()
      const step = (now: number) => {
        if (!alive) return done()
        const k = Math.min(1, (now - t0) / ms), e = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2, arc = Math.sin(Math.PI * e) * bend  // a hand moves in a slight curve
        put({ x: a.x + (to.x - a.x) * e + nx * arc, y: a.y + (to.y - a.y) * e + ny * arc })
        if (k < 1) requestAnimationFrame(step); else done()
      }
      requestAnimationFrame(step)
    })
    const click = async () => { setM((o) => ({ ...o, press: true })); await nap(230); setM((o) => ({ ...o, press: false })); await nap(120) }
    const rest = () => { clearTimeout(hide.current); hide.current = window.setTimeout(() => setM((o) => (o.busy || work.current ? o : { ...o, off: true })), 3800) }
    const run = async () => {
      if (going.current) return
      going.current = true
      while (alive && queue.current.length) await queue.current.shift()!()
      going.current = false; rest()
    }
    const visit = (ids: string[]) => {
      const { by, label } = who.current; if (!by || by === 'You' || !mouseOn()) return
      const few = ids.length > 5 ? [0, 1, 2, 3, 4].map((i) => ids[Math.round(i * (ids.length - 1) / 4)]) : ids  // a long list: a few of them, first to last
      queue.current = [async () => {
        await nap(90); setM((o) => ({ ...o, by, text: label, off: false }))
        const spots = few.map((id) => seen(document.querySelector(`[data-tl-scroll] [data-id="${CSS.escape(id)}"]`))).filter(Boolean) as DOMRect[]
        if (!spots.length) { const r = seen(document.querySelector('[data-tl-scroll]')); if (r) spots.push(r) }
        for (const r of spots) { if (!alive) return; await glide({ x: r.left + Math.min(r.width * 0.5, 120), y: r.top + r.height * 0.55 }); await click() }
      }]
      void run()
    }
    const off = onLive((e) => {
      if (e.type === 'studio_work') {  // while the page is locked the flower stays where it worked last, and sways when the AI thinks
        const w = e as typeof e & { active?: boolean; films?: string[] }
        work.current = worksOn(w, pid); clearTimeout(idle.current)
        if (!work.current) return rest()
        if (w.active) setM((o) => ({ ...o, think: false })); else idle.current = window.setTimeout(() => setM((o) => ({ ...o, think: true })), 6000)
        return
      }
      if (e.project && e.project !== pid || !mouseOn()) return
      if (e.type === 'studio_edit') who.current = { by: e.by || 'AI', label: e.label || '' }
      if (e.type !== 'studio_busy') return
      if (!e.on) { setM((o) => ({ ...o, busy: false })); return rest() }
      setM((o) => ({ ...o, by: e.by || 'AI', text: e.text || '', busy: true }))
      if (e.tool === 'export_video') queue.current.push(async () => { const h = home(); if (h) { await glide(h); setM((o) => ({ ...o, off: true })) } })
      else queue.current.push(async () => { const r = seen(document.querySelector(WHERE[e.tool || ''] || '[data-tl-scroll]')) || seen(document.querySelector('[data-monitor]')); if (r) await glide({ x: r.left + r.width * 0.5, y: r.top + r.height * 0.5 }) })
      void run()
    })
    const went = (e: Event) => visit((e as CustomEvent<string[]>).detail)
    window.addEventListener('fulato-ai-at', went)
    return () => { alive = false; off(); window.removeEventListener('fulato-ai-at', went); clearTimeout(hide.current); clearTimeout(idle.current); queue.current = [] }
  }, [pid])
  return <div ref={box} className="ai-mouse" aria-hidden="true" data-off={m.off} data-press={m.press} data-left={m.left}>
    <i /><Flower mood={m.think ? 'think' : 'dance'} size={44} /><b>{m.think ? 'Thinking' : doing(m.text) || m.by}</b></div>
}
