/** Keyframes on the timeline: under an item, a row for each thing that moves, with diamonds to drag. The same values stand in the inspector. */
import { ChevronLeft, ChevronRight, Diamond, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { kfAt, type KPt } from '../gfx/graph'
import { clipLen, EASES, tfOf, type KF, type KP, type Project, type Sel } from './model'
import { starts } from './times'

export const KEY_H = 24
type Kind = 'clip' | 'text' | 'overlay'
export type KeyItem = { kind: Kind; id: string; start: number; len: number; kf: KF; base: (k: KP) => number }
const REST: Record<string, number> = { s: 1, x: 0, y: 0, r: 0, op: 1, fx: 0.5, fy: 0.5 }
const ROWS: [string, KP[]][] = [['Position', ['x', 'y']], ['Scale', ['s']], ['Rotation', ['r']], ['Opacity', ['op']], ['Framing', ['fx', 'fy']]]
/** What each value is called, how far it goes and how it is written. */
const VAL: Record<string, [string, number, number, number, (v: number, p: Project) => string]> = {
  s: ['Scale', 0.1, 4, 0.01, (v) => `${Math.round(v * 100)}%`], x: ['Move X', -1, 1, 0.001, (v, p) => `${Math.round(v * p.w)}`], y: ['Move Y', -1, 1, 0.001, (v, p) => `${Math.round(v * p.h)}`],
  r: ['Rotate', -180, 180, 1, (v) => `${Math.round(v)}°`], op: ['Fade', 0, 1, 0.01, (v) => `${Math.round(v * 100)}%`],
}

/** The item with this id, if it can have keyframes. */
export function keyItem(p: Project, id: string): KeyItem | null {
  const i = p.clips.findIndex((c) => c.id === id)
  if (i >= 0) { const c = p.clips[i]; return c.media ? { kind: 'clip', id, start: starts(p)[i], len: clipLen(c), kf: c.kf || {}, base: (k) => (k === 'fx' || k === 'fy' ? c[k] ?? 0.5 : (tfOf(c)[k] as number)) } : null }
  const t = p.texts.find((x) => x.id === id), o = t || (p.overlays || []).find((x) => x.id === id)
  return o ? { kind: t ? 'text' : 'overlay', id, start: o.start, len: o.dur, kf: o.kf || {}, base: (k) => REST[k] } : null
}
/** The project with other keyframes on that item. A value whose last keyframe went stays as it was. */
export function putKf(p: Project, it: KeyItem, kf: KF, gone?: [KP, number][]): Project {
  const full = Object.fromEntries(Object.entries(kf).filter(([, l]) => l?.length)) as KF, next = Object.keys(full).length ? full : undefined
  if (it.kind === 'text') return { ...p, texts: p.texts.map((x) => (x.id === it.id ? { ...x, kf: next } : x)) }
  if (it.kind === 'overlay') return { ...p, overlays: (p.overlays || []).map((x) => (x.id === it.id ? { ...x, kf: next } : x)) }
  const left = (gone || []).filter(([k]) => !full[k])
  return { ...p, clips: p.clips.map((c) => (c.id === it.id ? { ...c, kf: next, ...Object.fromEntries(left.filter(([k]) => k === 'fx' || k === 'fy')), ...(left.some(([k]) => k !== 'fx' && k !== 'fy') ? { tf: { ...tfOf(c), ...Object.fromEntries(left.filter(([k]) => k !== 'fx' && k !== 'fy')) } } : {}) } : c)) }
}
const near = (a: number, b: number, fps: number) => Math.abs(a - b) < 0.6 / fps
const rowsOf = (it: KeyItem) => ROWS.filter(([n, ks]) => n !== 'Framing' || ks.some((k) => it.kf[k]?.length))
export const keysHeight = (it: KeyItem | null) => (it ? rowsOf(it).length * KEY_H + 4 : 0)
/** Every moment of a row at which one of its values has a keyframe. */
const timesOf = (it: KeyItem, ks: KP[], fps: number) => { const o: number[] = []; for (const t of ks.flatMap((k) => (it.kf[k] || []).map((q) => q[0])).sort((a, b) => a - b)) if (!o.length || !near(o[o.length - 1], t, fps)) o.push(t); return o }
/** A keyframe at this moment for every value of the row, or none there any more. */
function flip(p: Project, it: KeyItem, ks: KP[], at: number): Project {
  const fps = p.fps || 30, t = +at.toFixed(3), on = ks.some((k) => (it.kf[k] || []).some((q) => near(q[0], t, fps))), kf: KF = { ...it.kf }, gone: [KP, number][] = []
  for (const k of ks) {
    const l = kf[k] || [], v = kfAt(l, t, it.base(k))
    if (on) { kf[k] = l.filter((q) => !near(q[0], t, fps)); if (l.length) gone.push([k, v]) } else kf[k] = [...l, [t, +v.toFixed(4)] as KPt].sort((a, b) => a[0] - b[0])
  }
  return putKf(p, it, kf, gone)
}
const inside = (it: KeyItem, t: number) => Math.max(0, Math.min(it.len, t - it.start))

/** The button on an item that opens its rows. */
export function KeyBtn({ it, open, on, show }: { it: KeyItem; open: boolean; on: () => void; show: boolean }) {
  const has = Object.keys(it.kf).length > 0
  if (!has && !show && !open) return null
  return <button type="button" className="kr-b" data-has={has || undefined} aria-expanded={open} aria-label={open ? 'Close the keyframes' : 'Keyframes'} title={open ? 'Close the keyframes' : has ? 'Keyframes: open their rows' : 'Keyframes: let it move, grow, turn or fade over time'}
    onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); on() }}><Diamond size={11} fill={has ? 'currentColor' : 'none'} /></button>
}
type Q = { p: Project; it: KeyItem; t: number; seek: (t: number) => void; commit: (p: Project, before?: Project) => void; locked: boolean }
export function KeyHeads({ p, it, t, seek, commit, locked }: Q) {
  const fps = p.fps || 30, local = inside(it, t)
  return <div className="kr-h" style={{ height: rowsOf(it).length * KEY_H, marginTop: 4 }}>{rowsOf(it).map(([name, ks]) => {
    const ts = timesOf(it, ks, fps), on = ts.some((q) => near(q, local, fps)), back = [...ts].reverse().find((q) => q < local - 0.6 / fps), next = ts.find((q) => q > local + 0.6 / fps)
    return <div key={name} style={{ height: KEY_H }}><span data-has={!!ts.length || undefined}>{name}</span>
      <button className="nle-icon" disabled={back === undefined} aria-label={`${name}: keyframe before`} title="Keyframe before" onClick={() => seek(it.start + back!)}><ChevronLeft size={12} /></button>
      <button className="nle-icon" disabled={locked} aria-pressed={on} aria-label={`${name}: ${on ? 'remove the keyframe at the playhead' : 'keyframe at the playhead'}`} title={on ? 'Remove the keyframe at the playhead' : 'Keyframe at the playhead'} onClick={() => commit(flip(p, it, ks, local))}><Diamond size={11} fill={on ? 'currentColor' : 'none'} /></button>
      <button className="nle-icon" disabled={next === undefined} aria-label={`${name}: keyframe after`} title="Keyframe after" onClick={() => seek(it.start + next!)}><ChevronRight size={12} /></button></div>
  })}</div>
}
const PLAIN = ['line', 'in', 'out', 'inout', 'back', 'hold']
type Menu = { x: number; y: number; ks: KP[]; at: number }
export function KeyLanes({ p, it, t, zoom, seek, setP, commit, locked, snap }: Q & { zoom: number; snap: boolean; setP: (p: Project) => void }) {
  const fps = p.fps || 30, [menu, setMenu] = useState<Menu | null>(null), [cur, setCur] = useState(''), local = t - it.start
  const drop = (ks: KP[], at: number) => { setMenu(null); setCur(''); commit(flip(p, it, ks, at)) }
  const grab = (e: React.PointerEvent, ks: KP[], ts: number[], i: number) => {
    e.stopPropagation()
    if (e.button === 2) return
    const ox = e.clientX, at = ts[i], a = i ? ts[i - 1] + 1 / fps : 0, b = i < ts.length - 1 ? ts[i + 1] - 1 / fps : it.len; let last = p
    const mv = (v: PointerEvent) => {
      if (locked || (last === p && Math.abs(v.clientX - ox) < 3)) return
      let n = Math.round((at + (v.clientX - ox) / zoom) * fps) / fps
      if (snap && Math.abs(n - local) * zoom < 6) n = local
      n = +Math.max(a, Math.min(b, n)).toFixed(3)
      last = putKf(p, it, { ...it.kf, ...Object.fromEntries(ks.filter((k) => it.kf[k]).map((k) => [k, it.kf[k]!.map((q) => (near(q[0], at, fps) ? [n, ...q.slice(1)] as KPt : q))])) }); setCur(ks[0] + i); setP(last)
    }
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); if (last !== p) commit(last, p); else seek(it.start + at) }
    addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up)
  }
  const easeAt = (ks: KP[], at: number) => it.kf[ks.find((k) => it.kf[k]?.some((q) => near(q[0], at, fps)))!]?.find((q) => near(q[0], at, fps))?.slice(2) || []
  const ease = (m: Menu, c: number[] | null) => { setMenu(null); commit(putKf(p, it, { ...it.kf, ...Object.fromEntries(m.ks.filter((k) => it.kf[k]).map((k) => [k, it.kf[k]!.map((q) => (near(q[0], m.at, fps) ? [q[0], q[1], ...(c || [])] as KPt : q))])) })) }
  const ask = (el: HTMLElement, ks: KP[], at: number) => { const r = el.getBoundingClientRect(); setMenu({ x: r.left, y: r.top, ks, at }) }
  return <div className="kr-l" style={{ height: rowsOf(it).length * KEY_H, marginTop: 4 }}>{rowsOf(it).map(([name, ks]) => {
    const ts = timesOf(it, ks, fps)
    return <div key={name} className="kr-r" data-lane="1" style={{ height: KEY_H }}>
      <i className="kr-s" style={{ left: 8 + it.start * zoom, width: Math.max(4, it.len * zoom) }} title={locked ? undefined : 'Double-click for a keyframe here'} onDoubleClick={(e) => { if (locked) return; const r = e.currentTarget.getBoundingClientRect(), at = Math.round(((e.clientX - r.left) / zoom) * fps) / fps; if (!ts.some((q) => near(q, at, fps))) commit(flip(p, it, ks, Math.min(it.len, at))) }} />
      {ts.slice(1).map((b, i) => <u key={b} className="kr-m" data-hold={easeAt(ks, ts[i])[0] === -1 || undefined} style={{ left: 8 + (it.start + ts[i]) * zoom, width: (b - ts[i]) * zoom }} />)}
      {ts.map((q, i) => { const id = ks[0] + i, e4 = easeAt(ks, q); return <button key={i} type="button" className="kr-d" data-on={cur === id || undefined} data-now={near(q, local, fps) || undefined} data-ease={e4.length > 1 || undefined} style={{ left: 8 + (it.start + q) * zoom }}
        aria-label={`${name}, keyframe at ${q.toFixed(2)} seconds`} title={`${name} at ${q.toFixed(2)} s\n${locked ? 'This track is locked' : 'Drag to move. Right-click for how it moves on. Delete takes it away'}`}
        onFocus={() => setCur(id)} onPointerDown={(e) => grab(e, ks, ts, i)} onDoubleClick={(e) => { e.stopPropagation(); if (!locked) ask(e.currentTarget, ks, q) }} onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); if (!locked) ask(e.currentTarget, ks, q) }}
        onKeyDown={(e) => {
          if (!['Delete', 'Backspace', 'Enter', ' ', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return
          e.preventDefault(); e.stopPropagation(); if (locked) return
          if (e.key === 'Delete' || e.key === 'Backspace') return drop(ks, q)
          if (e.key === 'Enter' || e.key === ' ') return ask(e.currentTarget, ks, q)
          const n = +(q + (e.key === 'ArrowLeft' ? -1 : 1) / fps).toFixed(3); if (n < (i ? ts[i - 1] + 0.9 / fps : 0) || n > (i < ts.length - 1 ? ts[i + 1] - 0.9 / fps : it.len)) return
          commit(putKf(p, it, { ...it.kf, ...Object.fromEntries(ks.filter((k) => it.kf[k]).map((k) => [k, it.kf[k]!.map((z) => (near(z[0], q, fps) ? [n, ...z.slice(1)] as KPt : z))])) }))
        }}><Diamond size={13} fill="currentColor" /></button> })}
    </div>
  })}{menu && <EaseMenu m={menu} now={easeAt(menu.ks, menu.at)} close={() => setMenu(null)} pick={(c) => ease(menu, c)} drop={() => drop(menu.ks, menu.at)} />}</div>
}
function EaseMenu({ m, now, close, pick, drop }: { m: Menu; now: number[]; close: () => void; pick: (c: number[] | null) => void; drop: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { box.current?.querySelector('button')?.focus(); const f = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) close() }; addEventListener('pointerdown', f, true); return () => removeEventListener('pointerdown', f, true) }, [])  // eslint-disable-line react-hooks/exhaustive-deps
  const h = 34 + PLAIN.length * 28 + 34
  return <div ref={box} role="menu" aria-label="How it moves on from here" className="kr-menu" style={{ left: Math.max(8, Math.min(m.x, innerWidth - 178)), top: Math.max(8, Math.min(m.y + 20, innerHeight - h - 8)) }} onPointerDown={(e) => e.stopPropagation()}
    onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') close(); if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const l = [...box.current!.querySelectorAll('button')], i = l.indexOf(document.activeElement as HTMLButtonElement); l[(i + (e.key === 'ArrowDown' ? 1 : l.length - 1)) % l.length].focus() } }}>
    <b>From here on</b>
    {EASES.filter(([k]) => PLAIN.includes(k)).map(([k, l, c]) => { const on = (c || []).join() === now.join(); return <button key={k} role="menuitemradio" aria-checked={on} onClick={() => pick(c)}>{l}</button> })}
    <button role="menuitem" className="is-bad" onClick={drop}><Trash2 size={13} />Delete keyframe</button>
  </div>
}

/** Move, size, turn and fade over time for a text or an overlay, in the inspector: changing a value sets it, with its diamond on it moves between keyframes. */
export function KeyMoves({ p, sel, t, upd, done, Slider }: { p: Project; sel: Sel; t: number; upd: (kf: KF | undefined, now?: boolean) => void; done: () => void; Slider: (q: any) => React.ReactNode }) {
  const it = sel ? keyItem(p, sel.id) : null
  if (!it) return null
  const fps = p.fps || 30, at = +inside(it, t).toFixed(3)
  const clean = (kf: KF) => { const l = Object.entries(kf).filter(([, v]) => v?.length); return l.length ? (Object.fromEntries(l) as KF) : undefined }
  const set = (k: KP, v: number) => { const l = it.kf[k] || [], i = l.findIndex((q) => near(q[0], at, fps)); upd({ ...it.kf, [k]: i >= 0 ? l.map((q, j) => (j === i ? [q[0], v, ...q.slice(2)] as KPt : q)) : [...l, [at, v] as KPt].sort((a, b) => a[0] - b[0]) }) }
  return <>{(['x', 'y', 's', 'r', 'op'] as KP[]).map((k) => {
    const [l, lo, hi, step, say] = VAL[k], pts = it.kf[k], v = kfAt(pts, at, REST[k]), on = !!pts?.some((q) => near(q[0], at, fps))
    return <Slider key={k} label={l} value={v} min={lo} max={hi} step={step} def={REST[k]} center={lo < 0} fmt={(n: number) => say(n, p)} onChange={(n: number) => set(k, n)} onCommit={done}
      kf={<button className="nle-kf" aria-pressed={on} aria-label={`${l}: ${on ? 'remove the keyframe at the playhead' : 'keyframe at the playhead'}`} title={on ? 'Remove the keyframe at the playhead' : 'Keyframe at the playhead'} onClick={() => upd(clean({ ...it.kf, [k]: on ? pts!.filter((q) => !near(q[0], at, fps)) : [...(pts || []), [at, +v.toFixed(4)] as KPt].sort((a, b) => a[0] - b[0]) }), true)}><Diamond size={13} fill={on ? 'currentColor' : 'none'} className={pts && !on ? 'text-amber-300' : ''} /></button>} />
  })}</>
}
