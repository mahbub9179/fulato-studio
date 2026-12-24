/** Fulato Studio editor design system: shared controls used by every panel (see the `.fx-*` rules in styles.css). */
import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Eye, EyeOff, MoreHorizontal, RotateCcw } from 'lucide-react'
import { curveTable, type Pt } from './grade'

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const snap = (v: number, step: number) => Math.round(v / step) * step
/** Latest props for window listeners that outlive the render they were made in (drags). */
function useLatest<T>(v: T) { const r = useRef(v); r.current = v; return r }

// ── Slider ──
export type SliderProps = {
  label: string; value: number; min: number; max: number; step?: number; def?: number
  onChange: (v: number) => void; onCommit: () => void
  track?: string; center?: boolean; fmt?: (v: number) => string; unit?: string; mul?: number
  kf?: React.ReactNode; disabled?: boolean; hint?: string
}
/** Lightroom-style slider: drag the label to scrub (Shift fine, Alt coarse), arrows step, double-click resets. */
export function Slider({ label, value, min, max, step = 0.01, def = 0, onChange, onCommit, track, center, fmt, unit = '', mul = 100, kf, disabled, hint }: SliderProps) {
  const bar = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState(false)
  const cb = useLatest({ onChange, onCommit })
  const show = fmt ? fmt(value) : `${value * mul > 0 && center ? '+' : ''}${+(value * mul).toFixed(Math.abs(step * mul) < 1 ? 1 : 0)}${unit}`
  const changed = Math.abs(value - def) > step / 2
  const pct = ((value - min) / (max - min)) * 100, zero = ((clamp(def, min, max) - min) / (max - min)) * 100
  const set = (v: number) => cb.current.onChange(clamp(snap(v, step), min, max))
  const reset = () => { onChange(def); onCommit() }
  const fromX = (x: number) => { const r = bar.current!.getBoundingClientRect(); return min + clamp((x - r.left) / r.width, 0, 1) * (max - min) }
  const onTrack = (e: React.PointerEvent) => {
    if (disabled || e.button !== 0) return
    e.preventDefault(); setDrag(true); set(fromX(e.clientX))
    const mv = (ev: PointerEvent) => set(fromX(ev.clientX))
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); setDrag(false); cb.current.onCommit() }
    addEventListener('pointermove', mv); addEventListener('pointerup', up)
  }
  const onScrub = (e: React.PointerEvent) => {
    if (disabled || e.button !== 0) return
    e.preventDefault(); const x0 = e.clientX, v0 = value; let moved = false
    const mv = (ev: PointerEvent) => {
      const k = ev.shiftKey ? 0.1 : ev.altKey ? 4 : 1
      if (Math.abs(ev.clientX - x0) > 2) { moved = true; setDrag(true) }
      set(v0 + ((ev.clientX - x0) / 220) * (max - min) * k)
    }
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); setDrag(false); if (moved) cb.current.onCommit() }
    addEventListener('pointermove', mv); addEventListener('pointerup', up)
  }
  const onKey = (e: React.KeyboardEvent) => {
    const k = e.shiftKey ? 0.1 : e.altKey ? 10 : 1
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); set(value + step * k) }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); set(value - step * k) }
    else if (e.key === 'Home') set(min); else if (e.key === 'End') set(max); else return
  }
  const fill = center ? { left: `${Math.min(pct, zero)}%`, width: `${Math.abs(pct - zero)}%` } : { left: 0, width: `${pct}%` }
  return (
    <div className={`fx-slider ${disabled ? 'is-off' : ''}`} title={hint}>
      <div className="fx-slider-row">
        <span className="fx-slider-label" onPointerDown={onScrub} onDoubleClick={reset} title={`${hint ? hint + '. ' : ''}Drag to adjust, double-click to reset`}>
          {label}{changed && <button className="fx-dot" aria-label={`Reset ${label}`} onClick={(e) => { e.stopPropagation(); reset() }} />}
        </span>
        <NumIn value={value * mul} shown={show} dim={!changed} disabled={disabled} label={label}
          onSet={(n) => { onChange(clamp(n / mul, min, max)); requestAnimationFrame(() => cb.current.onCommit()) }} />
        {kf}
      </div>
      <div ref={bar} className="fx-track" role="slider" tabIndex={disabled ? -1 : 0} aria-label={label} aria-valuemin={min * mul} aria-valuemax={max * mul} aria-valuenow={+(value * mul).toFixed(2)}
        aria-valuetext={show} onPointerDown={onTrack} onDoubleClick={reset} onKeyDown={onKey} onKeyUp={(e) => ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key) && cb.current.onCommit()}>
        <div className="fx-rail" style={track ? { background: track } : undefined}>
          {!track && <div className="fx-fill" style={fill} />}
        </div>
        <div className="fx-ticks" aria-hidden>{[0, 25, 50, 75, 100].map((t) => <i key={t} style={{ left: `${t}%` }} className={center && t === 50 ? 'is-mid' : ''} />)}</div>
        <div className="fx-thumb" style={{ left: `${pct}%` }}>{drag && <span className="fx-tip">{show}</span>}</div>
      </div>
    </div>
  )
}

/** Editable number: shows formatted text, edits as a plain number. */
export function NumIn({ value, shown, onSet, dim, disabled, label }: { value: number; shown: string; onSet: (n: number) => void; dim?: boolean; disabled?: boolean; label: string }) {
  const [edit, setEdit] = useState<string | null>(null)
  return <input className={`fx-num ${dim ? 'is-dim' : ''}`} aria-label={`${label} value`} disabled={disabled} value={edit ?? shown} style={shown.length > 5 ? { minWidth: `calc(${Math.min(shown.length, 12)}ch + 13px)` } : undefined}
    onFocus={(e) => { setEdit(String(+value.toFixed(2))); requestAnimationFrame(() => e.target.select()) }}
    onChange={(e) => setEdit(e.target.value)}
    onBlur={() => { const n = parseFloat(edit ?? ''); if (Number.isFinite(n) && Math.abs(n - value) > 1e-6) onSet(n); setEdit(null) }}
    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setEdit(null); (e.target as HTMLInputElement).blur() } }} />
}

// ── Section ──
export function Section({ title, children, open: open0 = true, on, onToggle, onReset, menu, badge, icon }: {
  title: string; children: React.ReactNode; open?: boolean; on?: boolean; onToggle?: () => void; onReset?: () => void
  menu?: [string, () => void, boolean?][]; badge?: React.ReactNode; icon?: React.ReactNode
}) {
  const [open, setOpen] = useState(open0)
  const [m, setM] = useState(false)
  return (
    <section className={`fx-sec ${on === false ? 'is-bypassed' : ''}`}>
      <header className="fx-sec-head">
        <button className="fx-sec-title" aria-expanded={open} onClick={() => setOpen(!open)}>
          <ChevronDown size={14} className={`fx-chev ${open ? '' : '-rotate-90'}`} />{icon}<span>{title}</span>{badge}
        </button>
        {onToggle && <button className="fx-ico" aria-pressed={on} onClick={onToggle} title={on ? `Turn ${title} off to compare` : `Turn ${title} back on`}>{on ? <Eye size={14} /> : <EyeOff size={14} />}</button>}
        {onReset && <button className="fx-ico" onClick={onReset} title={`Reset ${title}`}><RotateCcw size={13} /></button>}
        {menu && <div className="relative">
          <button className="fx-ico" aria-haspopup="menu" aria-expanded={m} onClick={() => setM(!m)} title="More"><MoreHorizontal size={14} /></button>
          {m && <Menu items={menu} close={() => setM(false)} />}
        </div>}
      </header>
      {open && <div className="fx-sec-body">{children}</div>}
    </section>
  )
}
export function Menu({ items, close }: { items: [string, () => void, boolean?][]; close: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const off = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close() }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && close()
    addEventListener('pointerdown', off); addEventListener('keydown', esc)
    return () => { removeEventListener('pointerdown', off); removeEventListener('keydown', esc) }
  }, [])
  return <div ref={ref} role="menu" className="fx-menu">{items.map(([l, f, dis]) => (
    <button key={l} role="menuitem" disabled={dis} onClick={() => { f(); close() }}>{l}</button>))}</div>
}

// ── Tabs / segmented ──
export function IconTabs<T extends string>({ items, value, set, dots }: { items: [T, string, React.ReactNode][]; value: T; set: (t: T) => void; dots?: Partial<Record<T, boolean>> }) {
  return <div role="tablist" className="fx-itabs">{items.map(([k, l, ic]) => (
    <button key={k} role="tab" aria-selected={value === k} onClick={() => set(k)} title={l}>{ic}<span>{l}</span>{dots?.[k] && <i className="fx-tabdot" aria-label="has edits" />}</button>))}</div>
}
export function Seg<T extends string>({ items, value, set, label }: { items: [T, React.ReactNode][]; value: T; set: (t: T) => void; label: string }) {
  return <div role="radiogroup" aria-label={label} className="fx-seg">{items.map(([k, l]) => (
    <button key={k} role="radio" aria-checked={value === k} onClick={() => set(k)}>{l}</button>))}</div>
}

// ── Colour wheel ──
export const HUE_TRACK = 'linear-gradient(90deg,#f33,#f93,#ff3,#3f3,#3ff,#33f,#f3f,#f33)'
const hsl = (h: number, s = 100, l = 50) => `hsl(${h} ${s}% ${l}%)`
export function Wheel({ hue, amount, size = 150, onChange, onCommit, label }: { hue: number; amount: number; size?: number; onChange: (h: number, a: number) => void; onCommit: () => void; label: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const cb = useLatest({ onChange, onCommit })
  const R = size / 2 - 6
  const at = (x: number, y: number) => {
    const r = ref.current!.getBoundingClientRect(), dx = x - (r.left + r.width / 2), dy = y - (r.top + r.height / 2)
    return [((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360, clamp(Math.hypot(dx, dy) / R, 0, 1)] as const
  }
  const down = (e: React.PointerEvent) => {
    e.preventDefault(); const fine = { h0: hue, a0: amount, x0: e.clientX, y0: e.clientY }
    if (!e.shiftKey) cb.current.onChange(...at(e.clientX, e.clientY))
    const mv = (ev: PointerEvent) => {
      if (ev.shiftKey) cb.current.onChange((fine.h0 + (ev.clientX - fine.x0) * 0.15 + 360) % 360, clamp(fine.a0 - ((ev.clientY - fine.y0) * 0.15) / R, 0, 1))
      else cb.current.onChange(...at(ev.clientX, ev.clientY))
    }
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); cb.current.onCommit() }
    addEventListener('pointermove', mv); addEventListener('pointerup', up)
  }
  const rad = (hue * Math.PI) / 180, hx = Math.cos(rad) * amount * R, hy = Math.sin(rad) * amount * R
  return (
    <div className="fx-wheel" style={{ width: size, height: size }}>
      <div ref={ref} className="fx-wheel-disc" role="slider" tabIndex={0} aria-label={`${label} colour wheel`} aria-valuetext={`hue ${Math.round(hue)}°, amount ${Math.round(amount * 100)}`}
        onPointerDown={down} onDoubleClick={() => { onChange(hue, 0); onCommit() }}
        onKeyDown={(e) => {
          const s = e.shiftKey ? 1 : 5
          if (e.key === 'ArrowLeft') onChange((hue - s + 360) % 360, amount); else if (e.key === 'ArrowRight') onChange((hue + s) % 360, amount)
          else if (e.key === 'ArrowUp') onChange(hue, clamp(amount + s / 100, 0, 1)); else if (e.key === 'ArrowDown') onChange(hue, clamp(amount - s / 100, 0, 1)); else return
          e.preventDefault()
        }} onKeyUp={onCommit}
        style={{ inset: 6 }} title="Drag to tint (Shift for fine), double-click the wheel to reset">
        {amount > 0.01 && <div className="fx-wheel-ring" style={{ width: amount * R * 2, height: amount * R * 2 }} />}
        <div className="fx-wheel-mark" style={{ transform: `translate(-50%,-50%) translate(${Math.cos(rad) * (R + 0.5)}px,${Math.sin(rad) * (R + 0.5)}px)`, background: hsl(hue) }} />
        <div className="fx-wheel-handle" style={{ transform: `translate(-50%,-50%) translate(${hx}px,${hy}px)`, background: amount > 0.02 ? hsl(hue, 100, 100 - amount * 45) : '#fff' }} />
      </div>
    </div>
  )
}
export const hueColor = hsl

// ── Point curve ──
export function CurveEditor({ points, color, onChange, onCommit, size = 232 }: { points: Pt[] | undefined; color: string; onChange: (p: Pt[]) => void; onCommit: () => void; size?: number }) {
  const ref = useRef<SVGSVGElement>(null)
  const cb = useLatest({ onChange, onCommit })
  const pts: Pt[] = points && points.length >= 2 ? [...points].sort((a, b) => a[0] - b[0]) : [[0, 0], [1, 1]]
  const tab = curveTable(pts)
  const path = Array.from(tab, (y, i) => `${i ? 'L' : 'M'}${((i / (tab.length - 1)) * size).toFixed(1)},${((1 - y) * size).toFixed(1)}`).join('')
  const pos = (e: { clientX: number; clientY: number }) => { const r = ref.current!.getBoundingClientRect(); return [clamp((e.clientX - r.left) / r.width, 0, 1), clamp(1 - (e.clientY - r.top) / r.height, 0, 1)] as Pt }
  const grab = (i: number, e: React.PointerEvent, base: Pt[] = pts) => {
    e.stopPropagation(); e.preventDefault()
    let cur = base.map((p) => [...p] as Pt), gone = false
    const mv = (ev: PointerEvent) => {
      const [x, y] = pos(ev), end = i === 0 || i === cur.length - 1
      const lo = end ? (i === 0 ? 0 : 1) : cur[i - 1][0] + 0.01, hi = end ? lo : cur[i + 1][0] - 0.01
      // dragging a middle point far outside the box deletes it
      const r = ref.current!.getBoundingClientRect(); gone = !end && (ev.clientY < r.top - 30 || ev.clientY > r.bottom + 30)
      cur = cur.map((p, j) => (j === i ? [end ? lo : clamp(x, lo, hi), y] as Pt : p))
      cb.current.onChange(gone ? cur.filter((_, j) => j !== i) : cur)
    }
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); cb.current.onCommit() }
    addEventListener('pointermove', mv); addEventListener('pointerup', up)
  }
  const add = (e: React.PointerEvent) => {
    if (pts.length >= 16) return
    const [x] = pos(e); if (x <= 0.01 || x >= 0.99) return
    const y = tab[Math.round(x * (tab.length - 1))], next = [...pts, [x, y] as Pt].sort((a, b) => a[0] - b[0])
    onChange(next); grab(next.findIndex((p) => p[0] === x), e, next)
  }
  return (
    <svg ref={ref} className="fx-curve" viewBox={`0 0 ${size} ${size}`} width="100%" style={{ aspectRatio: '1' }} onPointerDown={add} role="img" aria-label="Tone curve: click to add a point, drag a point to bend, drag it out of the box or double-click to remove">
      {[0.25, 0.5, 0.75].map((g) => <g key={g} className="fx-curve-grid"><line x1={g * size} x2={g * size} y1={0} y2={size} /><line y1={g * size} y2={g * size} x1={0} x2={size} /></g>)}
      <line className="fx-curve-diag" x1={0} y1={size} x2={size} y2={0} />
      <path d={path} fill="none" stroke={color} strokeWidth={2} />
      {pts.map(([x, y], i) => <circle key={i} cx={x * size} cy={(1 - y) * size} r={5.5} className="fx-curve-pt" style={{ stroke: color }}
        onPointerDown={(e) => grab(i, e)} onDoubleClick={(e) => { e.stopPropagation(); if (i && i < pts.length - 1) { onChange(pts.filter((_, j) => j !== i)); onCommit() } }} />)}
    </svg>
  )
}

export function Empty({ icon, title, note, children }: { icon: React.ReactNode; title: string; note?: string; children?: React.ReactNode }) {
  return <div className="fx-empty">{icon}<div className="fx-empty-t">{title}</div>{note && <div className="fx-empty-n">{note}</div>}{children}</div>
}
export function Progress({ title, pct, note }: { title: string; pct?: number; note?: string }) {
  return <div className="fx-progress" role="status"><div className="flex justify-between gap-2"><span>{title}</span>{pct != null && <span className="tc">{Math.round(pct)}%</span>}</div>
    <div className="fx-progress-bar"><i style={{ width: pct == null ? '35%' : `${pct}%` }} className={pct == null ? 'is-busy' : ''} /></div>{note && <div className="fx-empty-n">{note}</div>}</div>
}
