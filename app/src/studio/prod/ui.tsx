/** Small parts the Production windows share. */
import './prod.css'
import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { mediaUrl } from '../../api'
import { clipOpts, starts, tfOf } from '../../Editor'
import type { Clip, Media, Project } from '../host'
import { still } from '../frame'
import { tr } from '../menu/i18n'
import { Btn } from '../menu/Win'

export type P = { E: any; arg?: any; close: () => void }
export const thumb = (id: string) => mediaUrl(`/api/video/studio/media/${id}/thumb`)
export const Num = ({ v, set, min, max, step = 1, label, u, off }: { v: number; set: (n: number) => void; min: number; max: number; step?: number; label: string; u?: string; off?: boolean }) => <span className="fm-num"><input type="number" disabled={off} onFocus={(e) => e.target.select()} aria-label={tr(label)} value={Number.isFinite(v) ? v : ''} min={min} max={max} step={step} onChange={(e) => set(e.target.value === '' ? NaN : +e.target.value)} />{u && <i>{tr(u)}</i>}</span>
export const Sel = ({ v, l, set, label, off }: { v: string | number; l: readonly (readonly [string | number, string])[]; set: (v: string) => void; label: string; off?: boolean }) => <select aria-label={tr(label)} disabled={off} value={v} onChange={(e) => set(e.target.value)}>{l.map(([k, n]) => <option key={k} value={k}>{tr(n)}</option>)}</select>
/** A text that is saved when the field is left or Enter is pressed, so one edit is one step of the history. */
export function Text({ v = '', set, label, ph, max = 200, long, type = 'text', list }: { v?: string; set: (v: string) => void; label: string; ph?: string; max?: number; long?: boolean; type?: string; list?: string }) {
  const [x, setX] = useState(v), was = useRef(v); if (was.current !== v) { was.current = v; if (x !== v) setX(v) }
  const last = useRef({ x, v, set }); last.current = { x, v, set }; const done = () => { const l = last.current; if (l.x !== l.v) l.set(l.x) }
  useEffect(() => () => { const l = last.current; if (l.x !== l.v) l.set(l.x) }, [])  // the window was closed while the field was still open
  return long ? <textarea dir="auto" rows={3} maxLength={max} aria-label={tr(label)} placeholder={ph && tr(ph)} value={x} onChange={(e) => setX(e.target.value)} onBlur={done} />
    : <input type={type} dir="auto" list={list} maxLength={max} aria-label={tr(label)} placeholder={ph && tr(ph)} value={x} onChange={(e) => setX(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') done() }} />
}
/** Tabs of a window. Where they do not fit in one row, as on a phone, one menu takes their place. */
export function Tabs({ v, l, set, label }: { v: string; l: readonly (readonly [string, string, number?])[]; set: (v: string) => void; label: string }) {
  const box = useRef<HTMLDivElement>(null), [tight, setTight] = useState(false)
  useEffect(() => { const e = box.current; if (!e) return; const see = () => setTight(e.scrollWidth > e.clientWidth + 2), o = new ResizeObserver(see); o.observe(e); see(); return () => o.disconnect() }, [l.length])
  return <>{tight && <select className="pr-tabsel" aria-label={tr(label)} value={v} onChange={(e) => set(e.target.value)}>{l.map(([k, n, c]) => <option key={k} value={k}>{tr(n)}{c ? ` (${c})` : ''}</option>)}</select>}
    <div ref={box} className={tight ? 'pr-tabs is-tight' : 'pr-tabs'} role="tablist" aria-label={tr(label)} aria-hidden={tight || undefined}>{l.map(([k, n, c]) => <button key={k} type="button" role="tab" aria-selected={v === k} tabIndex={tight ? -1 : undefined} onClick={() => set(k)}>{tr(n)}{!!c && <i>{c}</i>}</button>)}</div></>
}
export const Side = ({ v, l, set, label }: { v: string; l: readonly (readonly [string, string])[]; set: (v: string) => void; label: string }) => <nav className="fm-side" aria-label={tr(label)}>{l.map(([k, n]) => <button key={k} type="button" aria-current={v === k || undefined} onClick={() => set(k)}>{tr(n)}</button>)}</nav>
/** The running job of a window, in its foot. */
export const Going = ({ job, stop }: { job: any; stop: () => void }) => <div className="pr-going" role="status"><div><i style={{ transform: `scaleX(${Math.max(0.02, (job.pct || 0) / 100)})` }} /></div><span>{job.step || tr('Working…')}</span><b>{Math.round(job.pct || 0)}%</b><Btn l="Stop" on={stop} /></div>
export const Drop = ({ on, l }: { on: () => void; l: string }) => <button type="button" className="nle-icon" title={tr(l)} aria-label={tr(l)} onClick={on}><X size={14} /></button>
export const Empty = ({ children }: { children: React.ReactNode }) => <p className="pr-empty">{children}</p>

/** The picture of a clip at a moment of its file, with its grade, as a canvas image. */
const kept = new Map<string, HTMLCanvasElement>()
export async function frameOf(p: Project, media: Record<string, Media>, c: Clip, end: 'in' | 'out', w = 480): Promise<HTMLCanvasElement | null> {
  const i = p.clips.findIndex((x) => x.id === c.id), st = starts(p)[i] || 0, fps = p.fps || 30, m = media[c.media]; if (!m || m.kind === 'audio') return null
  const at = end === 'in' ? c.in : Math.max(c.in, c.out - c.speed / fps), key = [c.media, at.toFixed(3), w, p.w, p.h, c.fit, c.fx, c.fy, JSON.stringify([c.look, c.gfx, c.lut])].join('|'), had = kept.get(key); if (had) return had
  const r = await still(c.media, m.kind, at, clipOpts(p, media, c, st, end === 'in' ? st : st + (c.out - c.in) / c.speed - 1 / fps, false), w, p.w / p.h); if (r) { kept.set(key, r); if (kept.size > 80) kept.delete(kept.keys().next().value!) } return r
}
/** How the clip sits in the frame, for a still that is shown with CSS. */
export function poseOf(c: Clip): React.CSSProperties { const t = tfOf(c); return { transform: `translate(${t.x * 100}%, ${t.y * 100}%) rotate(${t.r}deg) scale(${t.s * (t.fh ? -1 : 1)}, ${t.s * (t.fv ? -1 : 1)})` } }
export function Frame({ p, media, c, end, w = 480, className = '', style }: { p: Project; media: Record<string, Media>; c: Clip; end: 'in' | 'out'; w?: number; className?: string; style?: React.CSSProperties }) {
  const box = useRef<HTMLCanvasElement>(null), [ok, setOk] = useState<boolean | null>(null)
  useEffect(() => { let on = true; void frameOf(p, media, c, end, w).then((r) => { if (!on) return; setOk(!!r); const b = box.current; if (r && b) { b.width = r.width; b.height = r.height; b.getContext('2d')!.drawImage(r, 0, 0) } }); return () => { on = false } }, [c.id, c.in, c.out, c.media, end, w]) // eslint-disable-line react-hooks/exhaustive-deps
  return <canvas ref={box} className={className} data-ready={ok === null ? undefined : ok} style={{ ...poseOf(c), ...style }} role="img" aria-label={media[c.media]?.name || ''} />
}
/** How much two pictures look the same: 1 is identical. Brightness is taken out, so a light change does not hide a repeated frame. */
export function alike(a: HTMLCanvasElement, b: HTMLCanvasElement): number {
  const g = (c: HTMLCanvasElement) => { const q = document.createElement('canvas'); q.width = 32; q.height = 18; const x = q.getContext('2d', { willReadFrequently: true })!; x.drawImage(c, 0, 0, 32, 18); const d = x.getImageData(0, 0, 32, 18).data, o: number[] = []; for (let i = 0; i < d.length; i += 4) o.push(d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11); const m = o.reduce((s, v) => s + v, 0) / o.length; return o.map((v) => v - m) }
  const x = g(a), y = g(b); let s = 0, p = 0, q = 0; x.forEach((v, i) => { s += v * y[i]; p += v * v; q += y[i] * y[i] }); return p < 60 || q < 60 ? 0 : s / Math.sqrt(p * q)
}
