import { useRef } from 'react'
import { clipLen, starts } from '../../Editor'
import { mediaUrl } from '../../api'
import type { Host, Project } from '../host'
import { tr } from '../menu/i18n'
import { ioOf } from '../menu/ops'
import { frames, partOf, type Job } from './jobs'

const STEPS = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800]
/** The whole film on one line, with the part that is exported in blue. Its ends set In and Out. */
export function MiniTimeline({ h, j, set }: { h: Host; j: Job; set: (c: Partial<Job>) => void }) {
  const { p, dur } = h, now = useRef<Project | null>(null), box = useRef<HTMLDivElement>(null), d = Math.max(dur, 0.1), fps = p.fps || 30, pc = (t: number) => `${Math.max(0, Math.min(100, (t / d) * 100))}%`, st = starts(p), [a, b] = partOf(p, j, dur), step = STEPS.find((s) => d / s <= 8) || 3600
  const at = (x: number) => { const r = box.current!.getBoundingClientRect(); return Math.round(Math.max(0, Math.min(1, (x - r.left) / r.width)) * dur * fps) / fps }
  const pull = (e: React.PointerEvent, f: (t: number) => void, end?: () => void) => { e.preventDefault(); e.stopPropagation(); f(at(e.clientX)); const mv = (x: PointerEvent) => f(at(x.clientX)), up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); end?.() }; addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up) }
  const io = (i: 0 | 1, t: number) => { const c = (now.current || h.pRef.current) as any, r = ioOf(c) || [0, dur], n = [...r] as [number, number]; n[i] = i ? Math.max(t, r[0] + 0.2) : Math.min(t, r[1] - 0.2); now.current = { ...c, io: n.map((x) => +x.toFixed(3)) }; h.setP(now.current) }
  const keep = (was: Project) => { const n = now.current; now.current = null; if (n) h.commit(n, was) }  // the last step may not be drawn yet, so it is taken from here
  const grip = (i: 0 | 1) => <i className="dv-grip" role="slider" tabIndex={0} aria-label={tr(i ? 'Mark Out' : 'Mark In')} aria-valuemin={0} aria-valuemax={+dur.toFixed(2)} aria-valuenow={+(i ? b : a).toFixed(2)} aria-valuetext={frames(i ? b : a, fps)} title={tr(i ? 'Drag to where the export ends' : 'Drag to where the export starts')} style={{ left: pc(i ? b : a) }}
    onPointerDown={(e) => { const was = h.pRef.current!; if (j.whole) set({ whole: false }); pull(e, (t) => io(i, t), () => keep(was)) }}
    onKeyDown={(e) => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); e.stopPropagation(); const was = h.pRef.current!; if (j.whole) set({ whole: false }); io(i, (i ? b : a) + (e.key === 'ArrowLeft' ? -1 : 1) / fps); keep(was) }} />
  return <div className="dv-tl" aria-label={tr('Render timeline')}><div ref={box} onPointerDown={(e) => { if (e.button === 0) pull(e, h.seek) }}>
    <div className="dv-ruler">{Array.from({ length: Math.floor(d / step) + 1 }, (_, i) => i * step).filter((t) => t < d * 0.96).map((t) => <span key={t} className="tc" style={{ left: pc(t) }}>{frames(t, fps)}</span>)}{(p.marks || []).map((m: any) => <i key={m.id} title={m.name} style={{ left: pc(m.t), background: m.color }} />)}</div>
    <div className="dv-rng"><i style={{ left: pc(a), width: `calc(${pc(b)} - ${pc(a)})` }} />{grip(0)}{grip(1)}</div>
    <div className="dv-ov">{[...p.texts.map((x: any) => [x.id, x.start, x.end ?? x.start + (x.dur || 0), 't'] as const), ...p.overlays.map((x: any) => [x.id, x.start, x.end ?? x.start + (x.dur || 0), 'o'] as const)].map(([id, x, y, k]) => <i key={id} data-k={k} style={{ left: pc(x), width: `calc(${pc(Math.min(y, d))} - ${pc(x)})` }} />)}</div>
    <div className="dv-clips">{p.clips.map((c, i) => <i key={c.id} style={{ left: pc(st[i]), width: `calc(${pc(st[i] + clipLen(c))} - ${pc(st[i])})`, backgroundImage: h.media[c.media]?.kind === 'audio' ? undefined : `url("${mediaUrl(`/api/video/studio/media/${c.media}/thumb`)}")` }} />)}</div>
    <div className="dv-snd">{p.audio.map((x) => <i key={x.id} style={{ left: pc(x.start), width: `calc(${pc(Math.min(d, x.start + x.out - x.in))} - ${pc(x.start)})` }} />)}</div>
    {b - a < dur - 0.01 && <><u style={{ left: 0, width: pc(a) }} /><u style={{ left: pc(b), right: 0 }} /></>}
    <b className="dv-head" style={{ left: pc(h.t) }} /></div></div>
}
