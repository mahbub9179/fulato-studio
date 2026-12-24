/** Small controls shared by the studio pages. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Diamond, Pipette, RotateCcw } from 'lucide-react'
import { NumIn } from '../ui'
import { bake } from '../gfx/curve'
import type { Pt } from '../grade'
import { kfState, toggleKf } from './edit'
import { pref } from './menu/prefs'
import type { Work } from './work'

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
export function useLatest<T>(v: T) { const r = useRef(v); r.current = v; return r }
export function dragging(mv: (e: PointerEvent) => void, up?: (e: PointerEvent) => void) {
  const end = (e: PointerEvent) => { removeEventListener('pointermove', mv); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); up?.(e) }
  addEventListener('pointermove', mv); addEventListener('pointerup', end); addEventListener('pointercancel', end)
}
/** Diamond button: a keyframe at the playhead for one or several settings of the chosen node. */
export function Kf({ w, keys }: { w: Work; keys: string[] }) {
  if (!w.node) return null
  const s = kfState(w.node, keys, w.local, w.fps)
  return <button className="nle-kf" aria-pressed={s === 'here'} title={s === 'here' ? 'Remove the keyframe at the playhead' : 'Add a keyframe at the playhead'} onClick={() => w.now(toggleKf(w.node!, keys, w.local, w.fps))}>
    <Diamond size={11} fill={s === 'here' ? 'currentColor' : 'none'} className={s === 'has' ? 'text-amber-300' : ''} /></button>
}
/** Number that scrubs: drag left and right, click to type. */
export function Scrub({ label, value, onLive, onDone, min = -1, max = 1, step = 0.01, mul = 1, dp = 2, col, wide }: { label: string; value: number; onLive: (v: number) => void; onDone: () => void; min?: number; max?: number; step?: number; mul?: number; dp?: number; col?: string; wide?: boolean }) {
  const cb = useLatest({ onLive, onDone })
  return <label className={`st-scrub ${wide ? 'is-wide' : ''}`} style={{ ['--k' as any]: col || 'transparent' }}>
    <span onPointerDown={(e) => { e.preventDefault(); const x0 = e.clientX, v0 = value; let mv = false; dragging((m) => { if (Math.abs(m.clientX - x0) > 1) mv = true; if (mv) cb.current.onLive(clamp(Math.round((v0 + (m.clientX - x0) * step * (m.shiftKey ? 0.1 : 1)) / (step / 10)) * (step / 10), min, max)) }, () => { if (mv) cb.current.onDone() }) }}>{label}</span>
    <NumIn label={label} value={value * mul} shown={(value * mul).toFixed(dp)} onSet={(n) => { onLive(clamp(n / mul, min, max)); setTimeout(() => cb.current.onDone()) }} /></label>
}
/** A ruled strip you drag like a dial; double-click resets. */
export function Jog({ value, onLive, onDone, min, max, label, rate = 0.0022, def = 0 }: { value: number; onLive: (v: number) => void; onDone: () => void; min: number; max: number; label: string; rate?: number; def?: number }) {
  const cb = useLatest({ onLive, onDone })
  return <div className="st-jog" role="slider" tabIndex={0} aria-label={label} aria-valuenow={+value.toFixed(3)} aria-valuemin={min} aria-valuemax={max} title={`${label}: drag, double-click to reset`}
    style={{ backgroundPositionX: `${(value / rate) % 7}px` }} onDoubleClick={() => { onLive(def); setTimeout(() => cb.current.onDone()) }}
    onKeyDown={(e) => { const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0; if (d) { e.preventDefault(); onLive(clamp(value + d * rate * (e.shiftKey ? 1 : 5), min, max)) } }} onKeyUp={() => cb.current.onDone()}
    onPointerDown={(e) => { e.preventDefault(); const x0 = e.clientX, v0 = value, feel = (pref<number>('ring') || 100) / 100; let mv = false; dragging((m) => { if (m.clientX !== x0) mv = true; if (mv) cb.current.onLive(clamp(v0 + (m.clientX - x0) * rate * feel * (m.shiftKey ? 0.15 : 1), min, max)) }, () => mv && cb.current.onDone()) }} />
}
const TH = [0, 120, 240].map((d) => (d * Math.PI) / 180)
/** [r,g,b] offsets as a place on the wheel, and back. Hue 0 is at the right and turns clockwise, as the ring shows. */
export const toWheel = (v: number[]): [number, number] => [(2 / 3) * TH.reduce((s, a, i) => s + v[i] * Math.cos(a), 0), (2 / 3) * TH.reduce((s, a, i) => s + v[i] * Math.sin(a), 0)]
export const fromWheel = (x: number, y: number) => TH.map((a) => x * Math.cos(a) + y * Math.sin(a))
/** Color wheel: drag anywhere on it, the point moves slowly for fine work (Ctrl = jump to the pointer). */
export function Disc({ x, y, onLive, onDone, label, size }: { x: number; y: number; onLive: (x: number, y: number) => void; onDone: () => void; label: string; size?: number }) {
  const cb = useLatest({ onLive, onDone }), ref = useRef<HTMLDivElement>(null)
  const lim = (a: number, b: number) => { const r = Math.hypot(a, b), k = r > 1 ? 1 / r : 1; cb.current.onLive(a * k, b * k) }
  return <div ref={ref} className="st-disc" role="slider" tabIndex={0} aria-label={`${label} color wheel`} aria-valuetext={`${Math.round(Math.hypot(x, y) * 100)}%`} style={size ? { width: size } : undefined} title="Drag to tint, double-click to reset. Ctrl+drag jumps to the pointer."
    onDoubleClick={() => { onLive(0, 0); setTimeout(() => cb.current.onDone()) }}
    onKeyDown={(e) => { const s = e.shiftKey ? 0.005 : 0.02, d = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key]; if (d) { e.preventDefault(); lim(x + d[0], y + d[1]) } }} onKeyUp={() => cb.current.onDone()}
    onPointerDown={(e) => {
      e.preventDefault(); const r = ref.current!.getBoundingClientRect(), R = r.width / 2 - 8, x0 = e.clientX, y0 = e.clientY; let mv = false
      const feel = (pref<number>('wheel') || 100) / 100, jump = (m: { clientX: number; clientY: number }) => lim((m.clientX - r.left - r.width / 2) / R, (m.clientY - r.top - r.height / 2) / R)
      if (e.ctrlKey) { mv = true; jump(e) }
      dragging((m) => { if (Math.hypot(m.clientX - x0, m.clientY - y0) > 1) mv = true; if (!mv) return; if (m.ctrlKey) return jump(m); const k = ((m.shiftKey ? 0.12 : 0.45) * feel) / R; lim(x + (m.clientX - x0) * k, y + (m.clientY - y0) * k) }, () => mv && cb.current.onDone())
    }}>
    <i className="st-disc-x" /><i className="st-disc-y" /><b style={{ left: `calc(50% + ${x} * (50% - 8px))`, top: `calc(50% + ${y} * (50% - 8px))` }} />
  </div>
}
/** A picker button for colors in the picture. */
export const PickBtn = ({ on, onClick, title }: { on: boolean; onClick: () => void; title: string }) => <button className="nle-icon" aria-pressed={on} title={title} aria-label={title} onClick={onClick}><Pipette size={14} /></button>
export const ResetBtn = ({ onClick, label, off }: { onClick: () => void; label: string; off?: boolean }) => <button className="nle-icon st-reset" disabled={off} title={`Reset ${label}`} aria-label={`Reset ${label}`} onClick={onClick}><RotateCcw size={12} /></button>

/** A flat curve over hue (0..360, closes in a circle) or over 0..1; up and down is -1..1. */
export function FlatCurve({ pts, onLive, onDone, hue, bg, label }: { pts?: Pt[]; onLive: (p: Pt[] | undefined) => void; onDone: () => void; hue?: boolean; bg: string; label: string }) {
  const ref = useRef<SVGSVGElement>(null), cb = useLatest({ onLive, onDone }), W = 360, H = 140, top = hue ? 360 : 1
  const list = [...(pts || [])].sort((a, b) => a[0] - b[0])
  const tab = !list.length ? null : hue ? (list.length < 3 ? null : bake([...list.slice(-2).map(([x, y]) => [x - 360, y] as Pt), ...list, ...list.slice(0, 2).map(([x, y]) => [x + 360, y] as Pt)], 181, (i) => i * 2, -1, 1)) : list.length < 2 ? null : bake(list, 181, (i) => i / 180, -1, 1)
  const pos = (e: { clientX: number; clientY: number }): Pt => { const r = ref.current!.getBoundingClientRect(); return [clamp((e.clientX - r.left) / r.width, 0, 1) * top, clamp(1 - ((e.clientY - r.top) / r.height) * 2, -1, 1)] }
  const grab = (i: number, e: React.PointerEvent, base: Pt[]) => {
    e.stopPropagation(); e.preventDefault(); let cur = base, moved = false
    dragging((m) => {
      moved = true; const [x, y] = pos(m), r = ref.current!.getBoundingClientRect(), out = m.clientY < r.top - 28 || m.clientY > r.bottom + 28
      const lo = i ? base[i - 1][0] + top / 200 : 0, hi = i < base.length - 1 ? base[i + 1][0] - top / 200 : top
      cur = out ? base.filter((_, j) => j !== i) : base.map((q, j) => (j === i ? [clamp(m.shiftKey ? base[i][0] : x, lo, hi), Math.abs(y) < 0.02 ? 0 : y] as Pt : q))
      cb.current.onLive(cur.length > 2 || (!hue && cur.length > 1) ? cur : undefined)
    }, () => (moved || base !== list) && cb.current.onDone())
  }
  const add = (e: React.PointerEvent) => {
    const [x] = pos(e), y = tab ? tab[Math.round((x / top) * 180)] : 0
    // a first point on the hue circle brings two neighbours that hold the other colors still
    const next0 = list.length ? list : (hue ? [[(x + 320) % 360, 0], [(x + 40) % 360, 0]] : [[0, 0], [1, 0]]) as Pt[]
    if (next0.some((q) => Math.abs(q[0] - x) < top / 90)) return
    const next = [...next0, [x, y] as Pt].sort((a, b) => a[0] - b[0]); onLive(next); grab(next.findIndex((q) => q[0] === x), e, next)
  }
  return <svg ref={ref} className="st-flat" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ background: bg }} onPointerDown={add} role="img" aria-label={`${label}: click to add a point, drag it up or down, drag it out to remove it`}>
    {[1, 2, 3, 4, 5, 6, 7].map((i) => <line key={i} x1={(i * W) / 8} x2={(i * W) / 8} y1={0} y2={H} className="st-grid" />)}<line x1={0} x2={W} y1={H / 2} y2={H / 2} className="st-mid" />
    <path d={tab ? Array.from(tab, (v, i) => `${i ? 'L' : 'M'}${(i / 180) * W},${(1 - v) * H / 2}`).join('') : `M0,${H / 2}L${W},${H / 2}`} className="st-line" vectorEffect="non-scaling-stroke" />
    {list.map(([x, y], i) => <ellipse key={i} cx={(x / top) * W} cy={(1 - y) * H / 2} rx={5} ry={5} className="st-dot" vectorEffect="non-scaling-stroke" onPointerDown={(e) => grab(i, e, list)} onDoubleClick={(e) => { e.stopPropagation(); const n = list.filter((_, j) => j !== i); onLive(n.length > 2 || (!hue && n.length > 1) ? n : undefined); setTimeout(() => cb.current.onDone()) }} />)}
  </svg>
}
/** A color strip with a chosen range and soft edges: [low, high, softness]. Hue ranges may wrap around. */
export function RangeStrip({ v, onLive, onDone, bg, wrap, label }: { v: number[]; onLive: (v: [number, number, number]) => void; onDone: () => void; bg: string; wrap?: boolean; label: string }) {
  const ref = useRef<HTMLDivElement>(null), cb = useLatest({ onLive, onDone }), [lo, hi, s] = v, m1 = (x: number) => ((x % 1) + 1) % 1
  const go = (e: React.PointerEvent, k: 'lo' | 'hi' | 'mv' | 'soft') => {
    e.preventDefault(); e.stopPropagation(); const r = ref.current!.getBoundingClientRect(), x0 = e.clientX
    dragging((m) => { const d = (m.clientX - x0) / r.width
      if (k === 'soft') return cb.current.onLive([lo, hi, clamp(s + d, 0, 0.5)])
      if (k === 'mv') return cb.current.onLive(wrap ? [m1(lo + d), m1(lo + d) + (hi - lo), s] : [clamp(lo + d, 0, 1 - (hi - lo)), clamp(lo + d, 0, 1 - (hi - lo)) + hi - lo, s])
      cb.current.onLive(k === 'lo' ? [clamp(lo + d, wrap ? hi - 1 : 0, hi - 0.002), hi, s] : [lo, clamp(hi + d, lo + 0.002, wrap ? lo + 1 : 1), s]) }, () => cb.current.onDone())
  }
  const bars = wrap && hi > 1 ? [[lo, 1], [0, hi - 1]] : wrap && lo < 0 ? [[lo + 1, 1], [0, hi]] : [[lo, hi]]
  const pc = (x: number) => `${(wrap ? (x === 1 ? 1 : m1(x)) : x) * 100}%`
  return <div ref={ref} className="st-range" aria-label={label} role="group"><div style={{ background: bg }} />
    {bars.map(([a, b], i) => <span key={i} className="st-range-on" style={{ left: `${a * 100}%`, width: `${(b - a) * 100}%`, boxShadow: `0 0 0 ${Math.round(s * 60)}px rgba(255,255,255,.14)` }} onPointerDown={(e) => go(e, 'mv')} />)}
    <i style={{ left: pc(lo) }} title="Low end" onPointerDown={(e) => go(e, 'lo')} /><i style={{ left: pc(hi) }} title="High end" onPointerDown={(e) => go(e, 'hi')} />
    <b style={{ left: pc(wrap ? hi + s : Math.min(1, hi + s)) }} title="Softness" onPointerDown={(e) => go(e, 'soft')} /></div>
}
/** A panel that opens under a button and closes on a click outside. */
export function Pop({ at, close, children, w = 260 }: { at: DOMRect; close: () => void; children: React.ReactNode; w?: number }) {
  const ref = useRef<HTMLDivElement>(null), [pos, setPos] = useState({ left: at.left, top: at.bottom + 4 })
  useLayoutEffect(() => { const h = ref.current!.offsetHeight; setPos({ left: clamp(at.left, 6, innerWidth - w - 6), top: at.bottom + 4 + h > innerHeight - 6 ? Math.max(6, at.top - h - 4) : at.bottom + 4 }) }, [])
  useEffect(() => { const f = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close() }, k = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }; const h = setTimeout(() => { addEventListener('pointerdown', f, true); addEventListener('keydown', k) }); return () => { clearTimeout(h); removeEventListener('pointerdown', f, true); removeEventListener('keydown', k) } }, [])
  return <div ref={ref} className="st-pop" style={{ ...pos, width: w }}>{children}</div>
}
