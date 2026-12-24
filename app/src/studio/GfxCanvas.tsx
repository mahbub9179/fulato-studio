import { useEffect, useRef } from 'react'
import type { LiveOpts } from '../gfx/live'
import { DRAW, getFrame, idOf, keepFrame } from './menu/frames'

let mod: typeof import('../gfx/live') | null = null
const load = () => import('../gfx/live').then((m) => (mod = m))
/** The clip's picture drawn by the node engine. It rests while nothing changes, and lowers its size while playing if the graphics card can't keep up. */
export function GfxCanvas({ src, opts, on, style }: { src: () => HTMLVideoElement | HTMLImageElement | null; opts: LiveOpts; on: boolean; style?: React.CSSProperties }) {
  const cv = useRef<HTMLCanvasElement>(null), L = useRef({ src, opts, until: 0 })
  L.current.src = src; L.current.opts = opts; L.current.until = performance.now() + 500
  useEffect(() => {
    if (!on) return
    let raf = 0, live = true, last = 0, slow = 0, scale = 1, seen = 0, from: Element | null = null
    const again = () => { L.current.until = performance.now() + 500 }
    const loop = (now: number) => {
      if (!live) return
      raf = requestAnimationFrame(loop)
      const { opts: o, src: s, until } = L.current, el = s(), c = cv.current
      if (el !== from) { from?.removeEventListener('seeked', again); from?.removeEventListener('loadeddata', again); from?.removeEventListener('load', again); from = el; for (const k of ['seeked', 'loadeddata', 'load']) el?.addEventListener(k, again) }
      if (!mod || !el || !c || (now > until && !o.playing && !mod.poked())) { last = now; return }
      if (el instanceof HTMLVideoElement ? el.readyState < 2 : !el.naturalWidth) return
      if (o.playing) {  // a running average of the time between frames
        const d = now - last; if (d < 200) slow = slow * 0.92 + d * 0.08
        if (++seen > 24) { seen = 0; if (slow > 30 && scale > 0.4) scale *= 0.8; else if (slow < 18.5 && scale < 1) scale = Math.min(1, scale * 1.12) }
      } else { scale = 1; slow = 16; seen = 0 }
      last = now
      const d = Math.min(2, devicePixelRatio || 1), top = DRAW.long || (o.playing ? 1280 : 2560), k = scale * DRAW.k * Math.min(1, top / Math.max(1, c.clientWidth * d, c.clientHeight * d))
      const w = Math.max(2, Math.round(c.clientWidth * d * k)), h = Math.max(2, Math.round(c.clientHeight * d * k))
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h }
      // the frame cache: a part that was drawn before is shown from memory
      const at = el instanceof HTMLVideoElement ? Math.round(el.currentTime * o.fps) : 0, may = !!o.id && !o.view && !o.split && !!o.steps.length && (DRAW.cache === 'smart' || (DRAW.cache === 'user' && !!o.keep))
      const key = may ? [o.id, at, Math.round(o.t * o.fps), w, h, o.fit, o.fx, o.fy, idOf(o.look), idOf(o.share), ...o.steps.map((x) => idOf(x.g))].join('|') : '', had = key ? getFrame(key) : null
      if (had) { const g = c.getContext('2d')!; g.clearRect(0, 0, w, h); g.drawImage(had, 0, 0); return }
      try { if (mod.drawLive(c, el, o) && key && mod.whole && !(el instanceof HTMLVideoElement && el.seeking) && o.playing) keepFrame(key, o.id!, c) } catch (e) { console.warn('Effects:', e); live = false }
    }
    if (mod) raf = requestAnimationFrame(loop); else load().then(() => { if (live) raf = requestAnimationFrame(loop) }).catch(() => {})
    return () => { live = false; cancelAnimationFrame(raf); for (const k of ['seeked', 'loadeddata', 'load']) from?.removeEventListener(k, again) }
  }, [on])
  return <canvas ref={cv} data-gfx="" aria-hidden className="absolute inset-0 w-full h-full pointer-events-none" style={style} />
}
