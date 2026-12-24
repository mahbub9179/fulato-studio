/** Small parts the creator windows share. */
import './kit.css'
import { useEffect, useRef, useState } from 'react'
import { clipOpts, tfOf } from '../../Editor'
import type { Media, Project } from '../host'
import { still } from '../frame'
import { tr } from '../menu/i18n'
import { under } from './data'

/** The film at a moment as one canvas: the clip of the main track with its grade, its place and the background around it. */
export async function filmAt(p: Project, media: Record<string, Media>, t: number, w: number, raw = false): Promise<HTMLCanvasElement> {
  const h = Math.max(2, Math.round((w * p.h) / p.w)), out = document.createElement('canvas'); out.width = w; out.height = h; const g = out.getContext('2d')!; g.fillStyle = /^#/.test(p.bg || '') ? p.bg : '#000'; g.fillRect(0, 0, w, h)
  const { c, st } = under(p, t), m = c && media[c.media]; if (!c || !m || m.kind === 'audio') return out
  const at = m.kind === 'image' ? 0 : Math.min(c.out - 0.02, c.in + Math.max(0, t - st) * c.speed), r = await still(c.media, m.kind, at, clipOpts(p, media, c, st, t, false), w, p.w / p.h, raw); if (!r) return out
  const f = tfOf(c); g.save(); g.translate(w / 2 + f.x * w, h / 2 + f.y * h); g.rotate((f.r * Math.PI) / 180); g.scale(f.s * (f.fh ? -1 : 1), f.s * (f.fv ? -1 : 1)); g.drawImage(r, -w / 2, -h / 2, w, h); g.restore(); return out
}
export function useFilm(p: Project, media: Record<string, Media>, t: number, w: number, on = true) {
  const [c, set] = useState<HTMLCanvasElement | null>(null); useEffect(() => { let ok = on; if (on) void filmAt(p, media, t, w).then((r) => ok && set(r)); return () => { ok = false } }, [t, w, on, p.clips]); return c
}
export const Slide = ({ v, set, min = 0, max = 1, step = 0.01, label, say, off }: { v: number; set: (n: number) => void; min?: number; max?: number; step?: number; label: string; say?: (v: number) => string; off?: boolean }) => <span className="kt-slide"><input type="range" disabled={off} aria-label={tr(label)} aria-valuetext={say?.(v)} min={min} max={max} step={step} value={v} onChange={(e) => set(+e.target.value)} /><output>{say ? say(v) : max <= 2 ? `${Math.round(v * 100)}%` : v}</output></span>
export const Hue = ({ v, set, label }: { v: string; set: (v: string) => void; label: string }) => <label className="kt-hue"><input type="color" aria-label={tr(label)} value={/^#[0-9a-f]{6}$/i.test(v) ? v : '#000000'} onChange={(e) => set(e.target.value)} /><span>{tr(label)}</span></label>
/** A picture that moves: draws again on every frame while it plays. */
export function Stage({ p, draw, dur, down, move, up, className = '', cursor, t0 = 0, idle, label }: { p: { w: number; h: number }; draw: (g: CanvasRenderingContext2D, w: number, h: number, t: number) => void; dur: number; down?: (x: number, y: number, e: React.PointerEvent) => void; move?: (x: number, y: number, e: React.PointerEvent) => void; up?: (x: number, y: number, e: React.PointerEvent) => void; className?: string; cursor?: string; t0?: number; idle?: boolean; label: string }) {
  const box = useRef<HTMLCanvasElement>(null), [play, setPlay] = useState(!idle && !matchMedia('(prefers-reduced-motion: reduce)').matches), at = useRef(t0), bar = useRef<HTMLInputElement>(null), out = useRef<HTMLOutputElement>(null), last = useRef({ draw, dur, play }); last.current = { draw, dur, play }
  const w = p.w >= p.h ? 720 : Math.round((720 * p.w) / p.h), h = Math.max(2, Math.round((w * p.h) / p.w)), hold = useRef(false)
  useEffect(() => { let id = 0, was = performance.now(); const tick = (n: number) => { const l = last.current; if (l.play && !hold.current) { at.current += Math.min(0.1, (n - was) / 1000); if (at.current > l.dur) at.current = 0 } was = n; const g = box.current?.getContext('2d'); if (g) { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, w, h); l.draw(g, w, h, Math.min(at.current, l.dur)) } if (bar.current) bar.current.value = String(at.current); if (out.current) out.current.value = at.current.toFixed(1) + ' s'; id = requestAnimationFrame(tick) }; id = requestAnimationFrame(tick); return () => cancelAnimationFrame(id) }, [w, h])
  const xy = (e: React.PointerEvent): [number, number] => { const r = box.current!.getBoundingClientRect(); return [Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))] }
  return <div className={`kt-stage ${className}`}><div className="kt-pic" style={{ aspectRatio: `${p.w} / ${p.h}`, ...(p.h > p.w ? { width: `min(100%, calc(46vh * ${p.w / p.h}))` } : {}) }}><canvas ref={box} width={w} height={h} role="img" aria-label={tr(label)} style={{ cursor }} onPointerDown={(e) => { if (!down || e.button) return; e.currentTarget.setPointerCapture(e.pointerId); hold.current = true; down(...xy(e), e) }} onPointerMove={(e) => { if (hold.current) move?.(...xy(e), e) }} onPointerUp={(e) => { if (hold.current) { hold.current = false; up?.(...xy(e), e) } }} onPointerCancel={() => { hold.current = false }} /></div>
    <div className="kt-bar"><button type="button" className="fm-btn" onClick={() => setPlay(!play)}>{tr(play ? 'Pause' : 'Play')}</button><input ref={bar} type="range" aria-label={tr('Time')} min={0} max={dur} step={0.01} defaultValue={t0} onChange={(e) => { setPlay(false); at.current = +e.target.value }} /><output ref={out} /></div></div>
}
