import { useLayoutEffect, useRef, useState } from 'react'
import type { Project } from '../host'
import { useView } from '../view'

/** The picture in the shape it is exported in: cut to fill, with bars, cut without resizing, or stretched. The tree stays the same, so the videos keep playing when the shape changes. */
export function Frame({ on, p, children }: { on: boolean; p: Project; children: (p: Project, tight: boolean) => React.ReactNode }) {
  const o = useView().out, box = useRef<HTMLDivElement>(null), [s, setS] = useState({ w: 0, h: 0 }), v = on && o && Math.abs(o.w / o.h - p.w / p.h) > 0.004 ? o : null
  useLayoutEffect(() => { const el = box.current!, r = new ResizeObserver(() => setS({ w: el.clientWidth, h: el.clientHeight })); r.observe(el); return () => r.disconnect() }, [])
  let fr: React.CSSProperties = {}, inn: React.CSSProperties = {}, q = p
  if (v) {
    const k = Math.min((s.w - 28) / v.w, (s.h - 28) / v.h), W = Math.max(1, v.w * k), H = Math.max(1, v.h * k), r = p.w / p.h, c: React.CSSProperties = { position: 'absolute', left: '50%', top: '50%', flex: 'none' }
    fr = { position: 'absolute', left: (s.w - W) / 2, top: (s.h - H) / 2, width: W, height: H, overflow: 'hidden', background: '#000', flex: 'none' }
    if (v.scale === 'center') inn = { ...c, width: p.w * k, height: p.h * k, transform: 'translate(-50%, -50%)' }
    else if (v.scale === 'fit' || v.scale === 'stretch') { const w = W / H > r ? H * r : W, g = w / r; inn = { ...c, width: w, height: g, transform: `translate(-50%, -50%)${v.scale === 'stretch' ? ` scale(${W / w}, ${H / g})` : ''}` } }
    else { q = { ...p, w: Math.round((1080 * Math.max(1, v.w / v.h)) / 2) * 2, h: Math.round((1080 * Math.max(1, v.h / v.w)) / 2) * 2 }; inn = { ...c, width: W, height: H, transform: 'translate(-50%, -50%)' } }
  }
  return <div ref={box} className="relative flex-1 min-w-0 min-h-0 flex" data-out={v ? `${v.w}x${v.h}` : undefined} style={v ? { background: 'rgba(0,0,0,.34)', pointerEvents: 'none' } : undefined}><div className="flex-1 min-w-0 min-h-0 flex" style={fr}><div className="flex-1 min-w-0 min-h-0 flex" style={inn}>{children(q, !!v)}</div></div></div>
}
