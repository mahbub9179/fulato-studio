import { useEffect, useRef, useState } from 'react'
import type { LiveOpts } from '../gfx/live'
import { DRAW, getFrame, idOf, keepFrame } from './menu/frames'
import { tr } from './menu/i18n'
import { flat, ready } from './viewer'

let mod: typeof import('../gfx/live') | null = null
const load = () => import('../gfx/live').then((m) => (mod = m))
/** The clip's picture drawn by the node engine. It rests while nothing changes, and lowers its size while playing if the graphics card can't keep up.
 *  `need` stays until the asked picture was really drawn, however long the film, the engine or a hidden window took. Without WebGL 2 the
 *  picture is painted plain, with `css` for the look. */
export function GfxCanvas({ src, opts, on, style, css = '' }: { src: () => HTMLVideoElement | HTMLImageElement | null; opts: LiveOpts; on: boolean; style?: React.CSSProperties; css?: string }) {
  const cv = useRef<HTMLCanvasElement>(null), L = useRef({ src, opts, until: 0, need: true, css }), [plain, setPlain] = useState(false)
  L.current.src = src; L.current.opts = opts; L.current.css = css; L.current.until = performance.now() + 500; L.current.need = true
  useEffect(() => {
    if (!on) return
    let raf = 0, live = true, last = 0, slow = 0, scale = 1, seen = 0, from: Element | null = null, said = false, none = false
    const again = () => { L.current.until = performance.now() + 500; L.current.need = true }
    const loop = (now: number) => {
      if (!live) return
      raf = requestAnimationFrame(loop)
      const { opts: o, src: s, until } = L.current, el = s(), c = cv.current
      if (el !== from) { from?.removeEventListener('seeked', again); from?.removeEventListener('loadeddata', again); from?.removeEventListener('load', again); from = el; for (const k of ['seeked', 'loadeddata', 'load']) el?.addEventListener(k, again) }
      if (!(mod || none) || !el || !c || (now > until && !L.current.need && !o.playing && !mod?.poked())) { last = now; return }
      if (!ready(el) || !c.clientWidth) return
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
      const still = !(el instanceof HTMLVideoElement && el.seeking)
      if (had) { const g = c.getContext('2d')!; g.clearRect(0, 0, w, h); g.drawImage(had, 0, 0); if (still) L.current.need = false; return }
      let ok = false
      try { ok = !!mod?.drawLive(c, el, o) } catch (e) { if (!said) { said = true; console.warn('Effects:', e) } }
      if (ok) { if (mod!.whole && still) { L.current.need = false; if (key && o.playing) keepFrame(key, o.id!, c) } }
      else if (flat(c, el, o, L.current.css) && still) L.current.need = false
      setPlain(!ok)
    }
    if (mod) raf = requestAnimationFrame(loop); else load().catch(() => { none = true }).then(() => { if (live) raf = requestAnimationFrame(loop) })
    return () => { live = false; cancelAnimationFrame(raf); for (const k of ['seeked', 'loadeddata', 'load']) from?.removeEventListener(k, again) }
  }, [on])
  return <><canvas ref={cv} data-gfx={plain ? 'flat' : ''} aria-hidden className="absolute inset-0 w-full h-full pointer-events-none" style={style} />
    {plain && on && <span data-plain="" className="absolute left-2 bottom-2 z-[5] rounded bg-black/70 px-1.5 py-0.5 text-[11px] text-white pointer-events-none">{tr('Shown without node effects: this browser can\'t use the graphics card now. The export has them.')}</span>}</>
}
