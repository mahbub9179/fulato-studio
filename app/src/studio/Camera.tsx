/** Camera moves for the chosen clip: aim at a point, push in, stay, come back. The studio writes them as keyframes of the clip. */
import { useState } from 'react'
import { Video } from 'lucide-react'
import { api } from '../api'
import type { KPt } from '../gfx/graph'
import { CAM_EASES } from './ease'
import { clamp, dragging, useLatest } from './parts'
import { tr } from './menu/i18n'
import './camera.css'

type KF = Record<string, KPt[] | undefined>
type Move = { duration: number; from_scale?: number; to_scale: number; x: number; y: number; hold: number; return_duration: number; ease: string }
const START: Move = { duration: 0.5, to_scale: 1.25, x: 0.5, y: 0.5, hold: 1, return_duration: 0.4, ease: 'expo.out' }
const READY: [string, string, Partial<Move>][] = [['Punch in', 'Fast onto the point, stays a second, comes back', START], ['Hard cut in', 'Closer from one frame to the next', { duration: 0, to_scale: 1.2, hold: 1.5, return_duration: 0 }],
  ['Bounce', 'Swings a little past and settles', { duration: 0.45, to_scale: 1.3, hold: 0.8, return_duration: 0.4, ease: 'back.out' }], ['Slow push', 'Drifts closer until the clip ends', { duration: 99, to_scale: 1.12, hold: 0, return_duration: 0, ease: 'linear' }],
  ['Pull out', 'Starts close and opens up', { duration: 1.2, from_scale: 1.35, to_scale: 1, hold: 0, return_duration: 0, ease: 'cubic' }]]

export function CameraMoves({ clip, len, local, ratio, pic, set, say }: { clip: { kf?: any; tf?: any; in: number }; len: number; local: number; ratio: number; pic: string; set: (kf: KF) => void; say: (t: string) => void }) {
  const [m, setM] = useState<Move>(START), [busy, setBusy] = useState(false), cb = useLatest({ m, set })
  const put = (c: Partial<Move>) => setM((v) => ({ ...v, ...c }))
  const has = !!(clip.kf?.s || clip.kf?.x || clip.kf?.y)
  const add = async () => {
    setBusy(true)
    const at = Math.min(local, Math.max(0, len - 0.1)), room = len - at, d = Math.min(m.duration, Math.max(0.1, room - m.return_duration))
    try { cb.current.set((await api<{ kf: KF }>('/api/video/studio/camera', { method: 'POST', body: JSON.stringify({ kf: clip.kf || {}, tf: clip.tf || {}, length: len, at, move: { ...m, duration: m.duration > room ? d : m.duration } }) })).kf) } catch (e: any) { say(e.message) }
    setBusy(false)
  }
  const aim = (e: React.PointerEvent<HTMLDivElement>) => {
    const b = e.currentTarget.getBoundingClientRect(), to = (q: { clientX: number; clientY: number }) => put({ x: +clamp((q.clientX - b.left) / b.width, 0, 1).toFixed(3), y: +clamp((q.clientY - b.top) / b.height, 0, 1).toFixed(3) })
    e.preventDefault(); to(e); dragging(to)
  }
  const num = (l: string, k: 'duration' | 'hold' | 'return_duration', max: number) => <label className="cm-n"><span>{tr(l)}</span><input type="number" className="field" min={0} max={max} step={0.1} value={m[k]} onChange={(e) => put({ [k]: clamp(+e.target.value || 0, 0, max) })} /><i>s</i></label>
  const size = (l: string, k: 'from_scale' | 'to_scale') => <label className="cm-n"><span>{tr(l)}</span><input type="number" className="field" min={10} max={400} step={5} placeholder={k === 'from_scale' ? tr('as it is') : ''} value={m[k] === undefined ? '' : Math.round(m[k]! * 100)} onChange={(e) => put({ [k]: e.target.value === '' && k === 'from_scale' ? undefined : clamp(+e.target.value / 100 || 1, 0.1, 4) })} /><i>%</i></label>
  const w = 1 / m.to_scale
  return <div className="cm">
    <div className="cm-ready">{READY.map(([n, t, v]) => <button type="button" key={n} className="nle-chip" title={tr(t)} aria-pressed={(Object.keys(v) as (keyof Move)[]).every((k) => m[k] === v[k])} onClick={() => setM({ ...START, from_scale: undefined, ...v, x: m.x, y: m.y })}>{tr(n)}</button>)}</div>
    <div className="cm-aim" style={{ aspectRatio: String(ratio), backgroundImage: `url("${pic}")`, maxWidth: ratio < 1 ? 150 : undefined }} role="slider" tabIndex={0} aria-label={tr('Where the camera goes')} aria-valuetext={`${Math.round(m.x * 100)}, ${Math.round(m.y * 100)}`} aria-valuenow={Math.round(m.x * 100)} onPointerDown={aim}
      onKeyDown={(e) => { const s = e.shiftKey ? 0.1 : 0.02, d: Record<string, [number, number]> = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }; if (d[e.key]) { e.preventDefault(); e.stopPropagation(); put({ x: +clamp(m.x + d[e.key][0], 0, 1).toFixed(3), y: +clamp(m.y + d[e.key][1], 0, 1).toFixed(3) }) } }}>
      {m.to_scale > 1 && <span className="cm-see" style={{ width: `${w * 100}%`, height: `${w * 100}%`, left: `${m.x * (1 - w) * 100}%`, top: `${m.y * (1 - w) * 100}%` }} />}
      <b style={{ left: `${m.x * 100}%`, top: `${m.y * 100}%` }} /></div>
    <div className="cm-grid">{size('Size from', 'from_scale')}{size('Size to', 'to_scale')}{num('Way there', 'duration', 3600)}{num('Stay', 'hold', 3600)}{num('Way back', 'return_duration', 3600)}
      <label className="cm-n"><span>{tr('Movement')}</span><select className="field" value={m.ease} onChange={(e) => put({ ease: e.target.value })}>{CAM_EASES.map(([k, n]) => <option key={k} value={k}>{tr(n)}</option>)}</select></label></div>
    <div className="cm-do"><button type="button" className="hud-btn" disabled={busy} onClick={add}><Video size={13} />{tr('Add at the playhead')}</button>
      <button type="button" className="hud-btn" disabled={!has} title={tr('Takes the size and position keyframes off this clip')} onClick={() => { const k = { ...clip.kf }; delete k.s; delete k.x; delete k.y; set(k) }}>{tr('Take off')}</button></div>
  </div>
}
