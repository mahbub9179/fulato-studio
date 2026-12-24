/** Two pictures at a cut: shot types, eye line, jump cuts, crossing the line. */
import { useEffect, useRef, useState } from 'react'

import { clipLen, starts, tfOf, TF0 } from '../../Editor'
import type { Clip, Media, Project } from '../host'
import { trim } from '../cuts'
import { useLib, tagAll, SHOT_SIZES } from '../lib'
import { tr } from '../menu/i18n'
import { Btn, Pick, Win } from '../menu/Win'
import { prodOf, SHOTS, tcf, withProd } from './data'
import { alike, Empty, Frame, frameOf, Sel, type P } from './ui'

export type CutNote = { i: number; at: number; k: 'jump' | 'angle' | 'eye' | 'flash' | 'prop'; note: string }
const GROUP: Record<string, number> = { 'Extreme wide': 0, Aerial: 0, Wide: 1, 'Two-shot': 2, 'Over the shoulder': 2, Medium: 2, 'Medium close-up': 3, 'Close-up': 4, 'Extreme close-up': 5, Detail: 5, Insert: 5 }
const eyeOf = (p: Project, i: number) => { const e = prodOf(p).eye || {}, a = p.clips[i - 1] && e[p.clips[i - 1].id]?.o, b = p.clips[i] && e[p.clips[i].id]?.i; return { a, b, far: a && b ? Math.hypot(a[0] - b[0], (a[1] - b[1]) * (p.h / p.w)) : null } }
/** What a careful assistant would point at in the cut before clip i. */
export async function lookAt(p: Project, media: Record<string, Media>, meta: Record<string, any>, i: number): Promise<CutNote[]> {
  const A = p.clips[i - 1], B = p.clips[i], out: CutNote[] = [], at = starts(p)[i], fps = p.fps || 30; if (!A || !B) return out
  const same = A.media === B.media, straight = same && Math.abs(A.out - B.in) < 1.5 / fps && A.speed === B.speed, x = meta[A.media] || {}, y = meta[B.media] || {}, tr0 = (B.trans as any)?.kind && (B.trans as any).kind !== 'none'
  if (clipLen(B) < 2.5 / fps) out.push({ i, at, k: 'flash', note: `This clip is only ${Math.max(1, Math.round(clipLen(B) * fps))} frames long.` })
  if (straight || tr0) return out
  const a = await frameOf(p, media, A, 'out', 320), b = await frameOf(p, media, B, 'in', 320), like = a && b ? alike(a, b) : 0, s = Math.abs(tfOf(A).s / Math.max(0.05, tfOf(B).s))
  if (same && like > 0.8 && s > 0.8 && s < 1.25) out.push({ i, at, k: 'jump', note: 'Jump cut: the same shot goes on a little later.' })
  else if (!same && like > 0.86) out.push({ i, at, k: 'angle', note: 'Both pictures are nearly the same. The 30 degree rule asks for a clearly different angle or size.' })
  else if (!same && x.scene && x.scene === y.scene && x.size && x.size === y.size && GROUP[x.size] !== undefined && x.shot && x.shot === y.shot) out.push({ i, at, k: 'angle', note: `The same set-up and the same shot type twice: ${x.size}.` })
  const e = eyeOf(p, i); if (e.far !== null && e.far > 0.3) out.push({ i, at, k: 'eye', note: `The eye has to jump ${Math.round(e.far * 100)}% of the picture width.` })
  if (x.scene && x.scene === y.scene) for (const [k, n] of [['prop', 'Props'], ['ward', 'Wardrobe'], ['light', 'Light']] as const) if (x[k] && y[k] && x[k].trim().toLowerCase() !== y[k].trim().toLowerCase()) out.push({ i, at, k: 'prop', note: `${n}: "${x[k]}" and then "${y[k]}".` })
  return out
}
export function EditPoint({ E, arg, close }: P) {
  const p = E.p as Project, media = E.media as Record<string, Media>, { meta } = useLib(), n = p.clips.length, [i, setI] = useState<number>(() => { if (typeof arg === 'number') return Math.max(1, Math.min(n - 1, arg)); const st = starts(p), t = E.tRef.current; let b = 1; for (let k = 1; k < n; k++) if (Math.abs(st[k] - t) < Math.abs(st[b] - t)) b = k; return b })
  const [view, setView] = useState<'two' | 'mix' | 'diff'>('two'), [mix, setMix] = useState(50), [flip, setFlip] = useState(false), [all, setAll] = useState<CutNote[] | null>(null), [run, setRun] = useState(0), [here, setHere] = useState<CutNote[]>([]), alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const A = p.clips[i - 1] as Clip | undefined, B = p.clips[i] as Clip | undefined, key = [A?.id, A?.out, B?.id, B?.in, B?.tf?.fh, JSON.stringify(prodOf(p).eye?.[A?.id || '']), JSON.stringify(prodOf(p).eye?.[B?.id || '']), meta[A?.media || '']?.size, meta[B?.media || '']?.size].join('|')
  useEffect(() => { let on = true; void lookAt(p, media, meta, i).then((l) => { if (on) setHere(l) }); return () => { on = false } }, [key])
  if (n < 2 || !A || !B) return <Win title="Compare the Cut" close={close}><Empty>{tr('A cut needs two clips next to each other.')}</Empty></Win>
  const go = (k: number) => { const q = Math.max(1, Math.min(n - 1, k)); setI(q); E.seek(starts(p)[q]) }, fps = p.fps || 30, eye = eyeOf(p, i), flipped = flip !== !!B.tf?.fh
  const setEye = (c: Clip, side: 'i' | 'o', v: [number, number] | undefined) => { const q = E.pRef.current as Project, e = { ...(prodOf(q).eye || {}) }; e[c.id] = { ...e[c.id], [side]: v }; if (!e[c.id].i && !e[c.id].o) delete e[c.id]; E.commit(withProd(q, { eye: e })) }
  const point = (c: Clip, side: 'i' | 'o') => (e: React.MouseEvent) => { const b = e.currentTarget.getBoundingClientRect(); setEye(c, side, [+((e.clientX - b.left) / b.width).toFixed(4), +((e.clientY - b.top) / b.height).toFixed(4)]) }
  const step = (side: 'a' | 'b' | 'roll', d: number) => E.commit(trim(E.pRef.current, media, i, side, d / fps)), ratio = { aspectRatio: `${p.w} / ${p.h}` }, tall = p.h > p.w, dot = (v?: [number, number], from = false) => v && <i className={from ? 'is-from' : ''} style={{ left: `${v[0] * 100}%`, top: `${v[1] * 100}%` }} />
  const scan = async () => { const out: CutNote[] = []; for (let k = 1; k < n; k++) { if (!alive.current) return; setRun(k); out.push(...await lookAt(p, media, meta, k)) } if (alive.current) { setRun(0); setAll(out) } }
  const kind = (c: Clip) => <Sel label="Shot type" v={meta[c.media]?.size || ''} set={(size) => tagAll([c.media], { size })} l={[['', 'Shot type'], ...SHOT_SIZES.map((s) => [s, `${s} (${SHOTS.find(([q]) => q === s)?.[1]})`] as [string, string])]} />
  return <Win title="Compare the Cut" close={close} size="is-xl" sub={`${i} / ${n - 1}`} foot={<><Btn l="Previous Cut" off={i < 2} on={() => go(i - 1)} /><Btn l="Next Cut" off={i > n - 2} on={() => go(i + 1)} /><span className="flex-1" /><Btn l={run ? `${tr('Looking')} ${run} / ${n - 1}` : 'Check Every Cut'} main off={!!run} on={() => void scan()} /></>}>
    <div className="pr-bar"><Pick tight label="View" v={view} set={setView} l={[['two', 'Side by side'], ['mix', 'Onion skin'], ['diff', 'Difference']]} />{view === 'mix' && <input type="range" className="w-36" min={0} max={100} value={mix} aria-label={tr('Mix')} onChange={(e) => setMix(+e.target.value)} />}<label className="fm-check"><input type="checkbox" checked={flip} onChange={(e) => setFlip(e.target.checked)} /><span>{tr('Try the next shot mirrored')}</span></label>{flip && <Btn l="Keep It Mirrored" on={() => { const q = E.pRef.current as Project; E.commit({ ...q, clips: q.clips.map((c) => (c.id === B.id ? { ...c, tf: { ...TF0, ...c.tf, fh: !c.tf?.fh } } : c)) }); setFlip(false) }} />}</div>
    <div className="pr-cut" data-one={view !== 'two'} style={{ ['--on' as any]: mix / 100, ...(view === 'two' ? { maxWidth: tall ? 520 : undefined } : { maxWidth: tall ? 260 : 700 }), marginInline: 'auto' }}>
      <div className="pr-pic" style={ratio} onClick={point(A, 'o')}><Frame p={p} media={media} c={A} end="out" w={720} />{view !== 'two' && <Frame p={p} media={media} c={{ ...B, tf: { ...TF0, ...B.tf, fh: flipped } }} end="in" w={720} className={view === 'mix' ? 'is-ghost' : ''} style={view === 'diff' ? { mixBlendMode: 'difference' } : undefined} />}<span>{tr(view === 'two' ? 'Last frame' : 'Last and first frame')}</span>{dot(eye.a, true)}{view !== 'two' && dot(eye.b)}</div>
      {view === 'two' && <div className="pr-pic" style={ratio} onClick={point(B, 'i')}><Frame p={p} media={media} c={{ ...B, tf: { ...TF0, ...B.tf, fh: flipped } }} end="in" w={720} /><span>{tr('First frame')}</span>{dot(eye.a, true)}{dot(eye.b)}</div>}
    </div>
    <div className="pr-facts"><span>{tr('Cut at')} <b>{tcf(starts(p)[i], fps)}</b></span><span className="is-name">{media[A.media]?.name}</span><span className="is-name">{media[B.media]?.name}</span>{eye.far !== null ? <span>{tr('The eye moves')} <b>{Math.round(eye.far * 100)}%</b></span> : <span>{tr('Click where people look in each picture to measure the eye line.')}</span>}{(eye.a || eye.b) && <button type="button" className="pr-link" onClick={() => { setEye(A, 'o', undefined); setEye(B, 'i', undefined) }}>{tr('Remove the points')}</button>}</div>
    <div className="pr-bar mt-3">{kind(A)}{kind(B)}<span className="flex-1" />{([['a', 'End of the first'], ['roll', 'Both'], ['b', 'Start of the next']] as const).map(([k, l]) => <span key={k} className="flex items-center gap-1"><Btn l="−1" on={() => step(k, -1)} /><small>{tr(l)}</small><Btn l="+1" on={() => step(k, 1)} /></span>)}</div>
    {here.length > 0 && <Found l={here} go={() => {}} fps={fps} />}
    {all && <><h4 className="pr-h">{tr('Every cut')}<small>{all.length ? `${all.length} ${tr('to look at')}` : tr('nothing stands out')}</small></h4><Found l={all} go={go} fps={fps} /></>}
  </Win>
}
const NAME = { jump: 'Jump cut', angle: 'Too much alike', eye: 'Eye line', flash: 'Flash frame', prop: 'Continuity' }
const Found = ({ l, go, fps }: { l: CutNote[]; go: (i: number) => void; fps: number }) => <div className="pr-find">{l.map((x, k) => <button key={k} type="button" onClick={() => go(x.i)}><i data-k={x.k === 'flash' ? 'bad' : ''} /><time>{tcf(x.at, fps)}</time><b>{tr(NAME[x.k])}</b><span>{x.note}</span></button>)}</div>
