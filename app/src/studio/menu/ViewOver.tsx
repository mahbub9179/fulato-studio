/** What the View menu draws on the viewer: safe areas, rulers, burnt-in data, the transform / crop / dynamic zoom handles and the color under the pointer. It fills the picture and is never exported. */
import { useEffect, useRef, useState } from 'react'
import { aspectOf, clipLen, clipOpts, starts, tc, tfOf } from '../../Editor'
import type { Clip, Media, Project } from '../host'
import { kfAt, type KPt } from '../../gfx/graph'
import { colorAt, hexOf, shoot } from '../frame'
import { useView } from '../view'
import { tr } from './i18n'
import { prodOf, withProd } from '../prod/data'
import { Frame } from '../prod/ui'
import type { Vw } from './menus'

type K = 's' | 'x' | 'y' | 'r'
const r4 = (v: number) => +v.toFixed(4)
/** Sets a value of the clip's transform now: on its keyframes when it has some, otherwise on the clip itself. */
function setTf(c: Clip, local: number, v: Partial<Record<K, number>>): Clip {
  const kf: any = { ...(c.kf || {}) }, tf: any = { ...tfOf(c) }
  for (const k of Object.keys(v) as K[]) {
    const l = (kf[k] || []) as KPt[]; if (!l.length) { tf[k] = r4(v[k]!); continue }
    const i = l.findIndex(([q]) => Math.abs(q - local) < 0.02); kf[k] = i >= 0 ? l.map((q, j) => (j === i ? [q[0], r4(v[k]!), ...q.slice(2)] : q)) : [...l, [+local.toFixed(3), r4(v[k]!)]].sort((a: any, b: any) => a[0] - b[0])
  }
  return { ...c, tf, kf: Object.keys(kf).length ? kf : undefined }
}
type P = { p: Project; media: Record<string, Media>; t: number; playing: boolean; sel: any; vw: Vw; W: number; H: number; setP: (p: Project) => void; commit: (p: Project, before?: Project) => void }
export default function ViewOver({ p, media, t, playing, sel, vw, W, H, setP, commit }: P) {
  const st = starts(p), i = p.clips.findIndex((c, k) => t >= st[k] - 0.001 && t < st[k] + clipLen(c)), c = i >= 0 ? p.clips[i] : null, as = aspectOf(p), local = c ? t - st[i] : 0, tool = !!useView().tool  // a picker, window or brush takes the picture then
  const mine = !!c && vw.over && !playing && sel?.kind === 'clip' && sel.id === c.id && media[c.media]?.kind !== 'audio'
  return <>
    {(vw.title || vw.action || vw.app) && <div className="fv-safe" aria-hidden>
      {vw.action && <i className="is-action" />}{vw.title && <i className="is-title" />}
      {vw.app && as === '9:16' && <><span className="is-app" style={{ inset: '80% 0 0 0' }}>{tr('Caption and app button area')}</span><span className="is-app" style={{ inset: '42% 0 20% 85%' }} /></>}
      {vw.app && as !== '9:16' && <span className="is-app" style={{ inset: '88% 0 0 0' }}>{tr('Player controls area')}</span>}
    </div>}
    {vw.rulers && <Rulers p={p} W={W} H={H} />}
    {!!(p as any).burn?.length && vw.burn && <Data p={p} media={media} t={t} H={Math.min(W, H)} c={c} />}
    {vw.shadow && c && <div className="fv-shadow" aria-hidden><i style={{ width: `${(local / Math.max(0.01, clipLen(c))) * 100}%` }} /><span>{tc(local)}</span></div>}
    {mine && !tool && (vw.mode === 'zoom' ? <Zoom p={p} c={c!} W={W} H={H} setP={setP} commit={commit} /> : <Box key={vw.mode} p={p} c={c!} m={media[c!.media]} local={local} W={W} H={H} crop={vw.mode === 'crop'} setP={setP} commit={commit} />)}
    {vw.onion && c && i > 0 && !playing && <Onion p={p} media={media} c={p.clips[i - 1]} />}
    {vw.eye && c && !playing && <Eye p={p} i={i} W={W} H={H} setP={setP} commit={commit} />}
    {vw.rgb && c && <Rgb p={p} media={media} c={c} start={st[i]} t={t} W={W} H={H} />}
  </>
}

/** Follows the pointer until it is let go. The last project is saved as one step. */
function drag(e: React.PointerEvent, p: Project, setP: P['setP'], commit: P['commit'], f: (dx: number, dy: number, e: PointerEvent) => Project) {
  e.stopPropagation(); e.preventDefault(); if (e.button) return
  const ox = e.clientX, oy = e.clientY, el = (e.currentTarget as HTMLElement).ownerDocument.defaultView || window; let last = p
  const mv = (v: PointerEvent) => { last = f(v.clientX - ox, v.clientY - oy, v); setP(last) }
  const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); if (last !== p) commit(last, p) }
  el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up)
}
const CORNERS = [['nw', 0, 0], ['ne', 1, 0], ['se', 1, 1], ['sw', 0, 1]] as const, SIDES = [['n', 0.5, 0], ['e', 1, 0.5], ['s', 0.5, 1], ['w', 0, 0.5]] as const
const near = (v: number, to: number, d: number) => (Math.abs(v - to) < d ? to : v)

/** Move, size, turn and crop the clip right on the picture. */
function Box({ p, c, m, local, W, H, crop, setP, commit }: { p: Project; c: Clip; m?: Media; local: number; W: number; H: number; crop: boolean; setP: P['setP']; commit: P['commit'] }) {
  const box = useRef<HTMLDivElement>(null), tf = tfOf(c), k = c.kf || {}, s = kfAt(k.s, local, tf.s), x = kfAt(k.x, local, tf.x), y = kfAt(k.y, local, tf.y), r = kfAt(k.r, local, tf.r), cr = tf.crop, z = 1 / Math.max(0.05, Math.abs(s))
  // where the picture is inside the frame, before the transform
  const fit = c.fit === 'contain' && m?.w ? Math.min(W / m.w, H / m.h) : 0, w = fit ? (m!.w * fit) / W : 1, h = fit ? (m!.h * fit) / H : 1, L = fit ? (1 - w) * (c.fx ?? 0.5) : 0, T = fit ? (1 - h) * (c.fy ?? 0.5) : 0
  const rect = crop ? { left: cr.l, top: cr.t, width: 1 - cr.l - cr.r, height: 1 - cr.t - cr.b } : { left: L, top: T, width: w, height: h }
  const put = (f: (y: Clip) => Clip) => ({ ...p, clips: p.clips.map((q) => (q.id === c.id ? f(q) : q)) })
  const mid = () => { const b = box.current!.offsetParent!.getBoundingClientRect(); return [b.left + b.width / 2 + x * W, b.top + b.height / 2 + y * H] }
  const move = (e: React.PointerEvent) => crop ? drag(e, p, setP, commit, (dx, dy) => {  // the crop window slides over the picture
    const a = (r * Math.PI) / 180, u = (dx * Math.cos(a) + dy * Math.sin(a)) / W / s * (tf.fh ? -1 : 1), v = (dy * Math.cos(a) - dx * Math.sin(a)) / H / s * (tf.fv ? -1 : 1), qx = Math.max(-cr.l, Math.min(cr.r, u)), qy = Math.max(-cr.t, Math.min(cr.b, v))
    return put((q) => ({ ...q, tf: { ...tfOf(q), crop: { l: r4(cr.l + qx), r: r4(cr.r - qx), t: r4(cr.t + qy), b: r4(cr.b - qy) } } }))
  }) : drag(e, p, setP, commit, (dx, dy, v) => {
    let nx = x + dx / W, ny = y + dy / H; if (v.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) ny = y; else nx = x }
    if (!v.ctrlKey && !v.metaKey) { nx = near(nx, 0, 6 / W); ny = near(ny, 0, 6 / H) }
    return put((q) => setTf(q, local, { x: Math.max(-2, Math.min(2, nx)), y: Math.max(-2, Math.min(2, ny)) }))
  })
  const size = (e: React.PointerEvent) => { const [cx, cy] = mid(), d0 = Math.max(4, Math.hypot(e.clientX - cx, e.clientY - cy)); drag(e, p, setP, commit, (_x, _y, v) => put((q) => setTf(q, local, { s: Math.max(0.05, Math.min(10, near((s * Math.hypot(v.clientX - cx, v.clientY - cy)) / d0, 1, 0.02))) }))) }
  const turn = (e: React.PointerEvent) => { const [cx, cy] = mid(), a0 = Math.atan2(e.clientY - cy, e.clientX - cx); drag(e, p, setP, commit, (_x, _y, v) => { let a = r + ((Math.atan2(v.clientY - cy, v.clientX - cx) - a0) * 180) / Math.PI; a = v.shiftKey ? Math.round(a / 15) * 15 : near(near(a, 0, 1.5), Math.round(a / 90) * 90, 1.5); a = ((((a + 180) % 360) + 360) % 360) - 180; return put((q) => setTf(q, local, { r: a })) }) }
  const side = (e: React.PointerEvent, n: string) => drag(e, p, setP, commit, (dx, dy) => {
    const a = (r * Math.PI) / 180, u = ((dx * Math.cos(a) + dy * Math.sin(a)) / W / s) * (tf.fh ? -1 : 1), v = ((dy * Math.cos(a) - dx * Math.sin(a)) / H / s) * (tf.fv ? -1 : 1), o = { ...cr }, top = (z: number) => Math.max(0, Math.min(0.45, z))
    if (n.includes('w')) o.l = r4(top(cr.l + u)); if (n.includes('e')) o.r = r4(top(cr.r - u)); if (n.includes('n')) o.t = r4(top(cr.t + v)); if (n.includes('s')) o.b = r4(top(cr.b - v))
    return put((q) => ({ ...q, tf: { ...tfOf(q), crop: o } }))
  })
  const keys = (e: React.KeyboardEvent) => {
    const d = e.shiftKey ? 10 : 1, [dx, dy] = ({ ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] } as Record<string, number[]>)[e.key] || [0, 0]; if (!dx && !dy) return
    e.preventDefault(); e.stopPropagation(); if (!crop) commit(put((q) => setTf(q, local, { x: x + dx / p.w, y: y + dy / p.h })))
  }
  return <div className="fv-tf" style={{ transform: `translate(${x * 100}%, ${y * 100}%) rotate(${r}deg) scale(${s * (tf.fh ? -1 : 1)}, ${s * (tf.fv ? -1 : 1)})` }}>
    <div ref={box} tabIndex={0} role="group" aria-label={tr(crop ? 'Crop the clip' : 'Move, size and turn the clip')} className={crop ? 'fv-box is-crop' : 'fv-box'} style={{ left: `${rect.left * 100}%`, top: `${rect.top * 100}%`, width: `${rect.width * 100}%`, height: `${rect.height * 100}%`, ['--z' as any]: z }} onPointerDown={move} onKeyDown={keys}>
      {CORNERS.map(([n, a, b]) => <i key={n} data-h={n} style={{ left: `${a * 100}%`, top: `${b * 100}%`, cursor: `${n}-resize` }} onPointerDown={crop ? (e) => side(e, n) : size} />)}
      {crop ? SIDES.map(([n, a, b]) => <i key={n} data-h={n} className="is-side" style={{ left: `${a * 100}%`, top: `${b * 100}%`, cursor: n === 'n' || n === 's' ? 'ns-resize' : 'ew-resize' }} onPointerDown={(e) => side(e, n)} />)
        : <i data-h="turn" className="is-turn" title={tr('Turn (Shift: steps of 15 degrees)')} onPointerDown={turn} />}
    </div>
  </div>
}

/** Dynamic zoom: the picture moves from the green frame to the red one. Saved as ordinary keyframes at the first and last moment. */
function Zoom({ p, c, W, H, setP, commit }: { p: Project; c: Clip; W: number; H: number; setP: P['setP']; commit: P['commit'] }) {
  const len = clipLen(c), tf = tfOf(c), k = c.kf || {}, end = Math.max(0.05, len - 0.02)
  type R = { f: number; x: number; y: number }
  const at = (l: number): R => { const s = Math.max(1, kfAt(k.s, l, tf.s)); return { f: 1 / s, x: 0.5 - kfAt(k.x, l, tf.x) / s, y: 0.5 - kfAt(k.y, l, tf.y) / s } }
  const a = at(0), b = at(end), on = !!k.s?.length || !!k.x?.length
  const make = (q: Project, x: R, y: R): Project => { const kf = (f: (r: R) => number) => [[0, r4(f(x)), 0.42, 0, 0.58, 1], [+end.toFixed(3), r4(f(y))]] as any; return { ...q, clips: q.clips.map((o) => (o.id === c.id ? { ...o, kf: { ...(o.kf || {}), s: kf((r) => 1 / r.f), x: kf((r) => -(r.x - 0.5) / r.f), y: kf((r) => -(r.y - 0.5) / r.f) } } : o)) } }
  const hold = (r: R): R => { const f = Math.max(0.1, Math.min(1, r.f)); return { f, x: Math.max(f / 2, Math.min(1 - f / 2, r.x)), y: Math.max(f / 2, Math.min(1 - f / 2, r.y)) } }
  const start = on ? a : { f: 1, x: 0.5, y: 0.5 }, stop = on ? b : { f: 0.8, x: 0.5, y: 0.5 }
  const go = (e: React.PointerEvent, first: boolean, corner?: readonly [string, number, number]) => { const was = first ? start : stop; drag(e, p, setP, commit, (dx, dy) => { const n = hold(corner ? { ...was, f: was.f + ((corner[1] ? dx : -dx) / W + (corner[2] ? dy : -dy) / H) } : { ...was, x: was.x + dx / W, y: was.y + dy / H }); return make(p, first ? n : start, first ? stop : n) }) }
  const Frame = ({ r, first }: { r: R; first: boolean }) => <div className={`fv-zoom ${first ? 'is-start' : 'is-end'}`} style={{ left: `${(r.x - r.f / 2) * 100}%`, top: `${(r.y - r.f / 2) * 100}%`, width: `${r.f * 100}%`, height: `${r.f * 100}%` }}><b onPointerDown={(e) => go(e, first)}>{tr(first ? 'Start' : 'End')}</b>{CORNERS.map((q) => <i key={q[0]} style={{ left: `${q[1] * 100}%`, top: `${q[2] * 100}%`, cursor: `${q[0]}-resize` }} onPointerDown={(e) => go(e, first, q)} />)}</div>
  return <><Frame r={start} first /><Frame r={stop} first={false} />
    <div className="fv-bar" onPointerDown={(e) => e.stopPropagation()}><button onClick={() => commit(make(p, stop, start))}>{tr('Swap')}</button><button disabled={!on} onClick={() => commit({ ...p, clips: p.clips.map((o) => { if (o.id !== c.id) return o; const n: any = { ...(o.kf || {}) }; delete n.s; delete n.x; delete n.y; return { ...o, kf: Object.keys(n).length ? n : undefined, tf: { ...tfOf(o), s: 1, x: 0, y: 0 } } }) })}>{tr('Remove')}</button></div></>
}

function Rulers({ p, W, H }: { p: Project; W: number; H: number }) {
  const step = (px: number, full: number) => { const raw = (70 / px) * full; return [10, 20, 50, 100, 200, 250, 500, 1000].find((v) => v >= raw) || 2000 }, a = step(W, p.w), b = step(H, p.h)
  return <div className="fv-rulers" aria-hidden><div className="is-top">{Array.from({ length: Math.ceil(p.w / a) }, (_, k) => <span key={k} style={{ left: `${((k * a) / p.w) * 100}%` }}>{k * a}</span>)}</div><div className="is-left">{Array.from({ length: Math.ceil(p.h / b) }, (_, k) => k > 0 && <span key={k} style={{ top: `${((k * b) / p.h) * 100}%` }}>{k * b}</span>)}</div></div>
}
/** The same texts in the same places as studio_deliver.burn writes them. */
function Data({ p, media, t, H, c }: { p: Project; media: Record<string, Media>; t: number; H: number; c: Clip | null }) {
  const l = (p as any).burn as { k: string; at: string; t?: string }[], text = (b: { k: string; t?: string }) => (b.k === 'tc' ? tc(t) : b.k === 'clip' ? (c && media[c.media]?.name) || '' : b.k === 'name' ? p.name : b.k === 'date' ? new Date().toLocaleDateString('en-CA') : b.t || '')
  return <div className="fv-data" aria-hidden style={{ fontSize: H * 0.026 }}>{['tl', 'tc', 'tr', 'bl', 'bc', 'br'].map((at) => { const m = l.filter((b) => b.at === at && text(b)); return m.length ? <div key={at} data-at={at}>{m.map((b) => <span key={b.k}>{text(b)}</span>)}</div> : null })}</div>
}
function Rgb({ p, media, c, start, t, W, H }: { p: Project; media: Record<string, Media>; c: Clip; start: number; t: number; W: number; H: number }) {
  const cv = useRef<{ key: string; c: HTMLCanvasElement | null }>({ key: '', c: null }), [at, setAt] = useState<{ x: number; y: number; c: [number, number, number] } | null>(null), ref = useRef<HTMLDivElement>(null), last = useRef<[number, number] | null>(null)
  const key = `${c.id}|${t.toFixed(3)}`, look = useRef<() => Promise<void>>(async () => {})
  look.current = async () => {
    const q = last.current; if (!q) return
    if (cv.current.key !== key || !cv.current.c) { cv.current = { key, c: await shoot(c.id, clipOpts(p, media, c, start, t, false), 640, W / H).catch(() => null) } }
    if (cv.current.c) setAt({ x: q[0], y: q[1], c: colorAt(cv.current.c, q[0], q[1], 1) })
  }
  useEffect(() => { cv.current.key = ''; void look.current() }, [p, t])
  useEffect(() => {
    const el = ref.current!.parentElement!, mv = (e: PointerEvent) => { const b = el.getBoundingClientRect(); last.current = [Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)), Math.max(0, Math.min(1, (e.clientY - b.top) / b.height))]; void look.current() }, out = () => { last.current = null; setAt(null) }
    el.addEventListener('pointermove', mv); el.addEventListener('pointerleave', out); return () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerleave', out) }
  }, [])
  return <div ref={ref} className="fv-rgb" style={at ? { left: `${at.x * 100}%`, top: `${at.y * 100}%` } : { visibility: 'hidden' }} data-side={at && at.x > 0.7 ? 'l' : 'r'} data-up={at && at.y > 0.8 ? '1' : undefined}>{at && <span><i style={{ background: hexOf(at.c) }} />R {Math.round(at.c[0] * 255)} G {Math.round(at.c[1] * 255)} B {Math.round(at.c[2] * 255)}<small>{hexOf(at.c)}</small></span>}</div>
}
/** The last frame of the clip before, half seen over this one. */
function Onion({ p, media, c }: { p: Project; media: Record<string, Media>; c: Clip }) {
  const [on, setOn] = useState(() => +(localStorage.getItem('nle.onion') || 45))
  return <><div className="fv-onion" aria-hidden><Frame p={p} media={media} c={c} end="out" w={960} style={{ opacity: on / 100 }} /></div>
    <div className="fv-bar" title={tr('Last frame of the clip before')} onPointerDown={(e) => e.stopPropagation()}><input type="range" min={5} max={95} value={on} aria-label={tr('Onion skin')} onChange={(e) => { setOn(+e.target.value); localStorage.setItem('nle.onion', e.target.value) }} /></div></>
}
/** Where people look at the start and the end of a clip. The blue mark is where the clip before left the eye. */
function Eye({ p, i, W, H, setP, commit }: { p: Project; i: number; W: number; H: number; setP: P['setP']; commit: P['commit'] }) {
  const c = p.clips[i], all = prodOf(p).eye || {}, me = all[c.id] || {}, was = i > 0 ? all[p.clips[i - 1].id]?.o : undefined, a = me.i || [0.5, 0.42], b = me.o || a
  const put = (k: 'i' | 'o', x: number, y: number) => withProd(p, { eye: { ...all, [c.id]: { i: a as [number, number], o: b as [number, number], [k]: [r4(Math.max(0, Math.min(1, x))), r4(Math.max(0, Math.min(1, y)))] } } })
  const Dot = ({ k, v, l }: { k: 'i' | 'o'; v: number[]; l: string }) => <><i style={{ left: `${v[0] * 100}%`, top: `${v[1] * 100}%`, opacity: me[k] ? 1 : 0.5 }} /><button type="button" title={tr(l)} aria-label={tr(l)} style={{ left: `${v[0] * 100}%`, top: `${v[1] * 100}%` }} onPointerDown={(e) => drag(e, p, setP, commit, (dx, dy) => put(k, v[0] + dx / W, v[1] + dy / H))} onKeyDown={(e) => { const s = e.shiftKey ? 0.05 : 0.01, d = ({ ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] } as Record<string, number[]>)[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); commit(put(k, v[0] + d[0], v[1] + d[1])) } }} /></>
  return <div className="fv-eye"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>{[...(was ? [[was, a, '#7dd3fc']] : []), [a, b, '#ffd166']].map(([q, z, col]: any, k) => <line key={k} x1={q[0] * 100} y1={q[1] * 100} x2={z[0] * 100} y2={z[1] * 100} stroke={col} strokeWidth="1.5" strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />)}</svg>
    {was && <i className="is-from" style={{ left: `${was[0] * 100}%`, top: `${was[1] * 100}%` }} />}<Dot k="i" v={a} l="Where people look when the clip starts" /><Dot k="o" v={b} l="Where people look when the clip ends" /></div>
}
