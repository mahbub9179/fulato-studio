/** J, L, hard and smash cuts; two scenes in turns; a montage. */
import { useState } from 'react'
import { toast } from '../../api'
import { clipLen, starts, total } from '../../Editor'
import type { Clip, Media, Project } from '../host'
import { tr } from '../menu/i18n'
import { Btn, Check, Pick, Row, Win } from '../menu/Win'
import { hms, tcOf } from './data'
import { montage, smash, splitEdit, splitOf, weave } from './split'
import { Empty, Num, Sel, type P } from './ui'

const KINDS = [['hard', 'Hard Cut'], ['j', 'J-Cut'], ['l', 'L-Cut'], ['smash', 'Smash Cut']] as const
const SAY = { hard: 'Picture and sound change on the same frame.', j: 'The sound of the next clip is heard before its picture.', l: 'The sound of the first clip runs on under the next picture.', smash: 'Nothing blends: transitions, fades and entry animations at this cut are taken away.' }
export function SplitWin({ E, arg, close }: P) {
  const p = E.p as Project, media = E.media as Record<string, Media>, n = p.clips.length, fps = p.fps || 30
  const [i, setI] = useState(() => { const st = starts(p), t = E.tRef.current; let b = 1; for (let k = 1; k < n; k++) if (Math.abs(st[k] - t) < Math.abs(st[b] - t)) b = k; return b }), now = n > 1 ? splitOf(p, i) : 0
  const [k, setK] = useState<string>(arg || (now < 0 ? 'j' : now > 0 ? 'l' : 'l')), [f, setF] = useState(Math.round(Math.abs(now) * fps) || Math.round(fps / 2)), [all, setAll] = useState(false)
  if (n < 2) return <Win title="Split Edit" close={close}><Empty>{tr('A cut needs two clips next to each other.')}</Empty></Win>
  const at = starts(p)[i], go = (d: number) => { const q = Math.max(1, Math.min(n - 1, i + d)); setI(q); E.seek(starts(p)[q]) }, play = () => E.playSpan(at - 2, at + 2)
  const run = () => {
    const d = k === 'j' ? -f / fps : k === 'l' ? f / fps : 0; let q = E.pRef.current as Project, done = 0, why = '', got = d
    for (const x of all ? q.clips.map((_, z) => z).slice(1) : [i]) { if (k === 'smash') { q = smash(q, x); done++; if (!splitOf(q, x)) continue } else if (k === 'hard' && !splitOf(q, x)) { done++; continue } const r = splitEdit(q, media, x, d); if (typeof r === 'string') why = r; else { q = r.p; got = r.d; if (k !== 'smash') done++ } }
    if (q !== E.pRef.current) E.commit(q); if (!done) return toast(tr(why), false)
    toast(all ? `${done} / ${n - 1} ${tr('cuts changed')}` : Math.abs(got - d) > 0.6 / fps ? `${tr('The clip has no more material: moved by')} ${Math.round(Math.abs(got) * fps)} ${tr('frames')}` : tr(KINDS.find(([x]) => x === k)![1]), !(all && why)); setTimeout(() => E.seek(all ? E.tRef.current : at), 30)
  }
  const A = p.clips[i - 1], B = p.clips[i], w = (v: number) => `${50 + Math.max(-38, Math.min(38, v * 24))}%`, d = k === 'j' ? -f / fps : k === 'l' ? f / fps : 0
  return <Win title="Split Edit" close={close} sub={`${i} / ${n - 1}`} onEnter={run} foot={<><Btn l="Previous Cut" off={i < 2} on={() => go(-1)} /><Btn l="Next Cut" off={i > n - 2} on={() => go(1)} /><span className="flex-1" /><Btn l="Play Around" on={play} /><Btn l="Apply" main on={run} /></>}>
    <div className="pr-split" aria-hidden><span>{tr('Picture')}</span><div><i style={{ left: 0, width: '50%' }}>{media[A.media]?.name}</i><i style={{ left: '50%', right: 0 }} data-b>{media[B.media]?.name}</i></div><span>{tr('Sound')}</span><div><i style={{ left: 0, width: w(d) }} /><i style={{ left: w(d), right: 0 }} data-b /></div></div>
    <Row l="Kind of cut" note={SAY[k as 'j']}><Pick label="Kind of cut" v={k} set={setK} l={KINDS} /></Row>
    {(k === 'j' || k === 'l') && <Row l="Sound earlier or later by"><Num label="Frames" v={f} set={(v) => setF(Math.max(1, Math.min(fps * 10, Math.round(v))))} min={1} max={fps * 10} u={tr('frames')} /><small>{(f / fps).toFixed(2)} s</small></Row>}
    <Row l=""><Check v={all} set={setAll} l="At every cut of the timeline" /></Row>
    <p className="fm-p">{tr('Cut at')} {tcOf(p, at)}{now ? `, ${tr(now < 0 ? 'the sound is early by' : 'the sound is late by')} ${Math.round(Math.abs(now) * fps)} ${tr('frames')}` : ''}. {tr('The sound of both clips moves to tracks of its own and stays linked with the picture.')}</p>
  </Win>
}
export function WeaveWin({ E, arg, close }: P) {
  const p = E.p as Project, media = E.media as Record<string, Media>, l = p.clips, ids = E.ids as Set<string>, picked = l.map((c, i) => (ids.has(c.id) ? i : -1)).filter((i) => i >= 0)
  const [k, setK] = useState<string>(arg || 'cross'), [a, setA] = useState(picked.length > 1 ? picked[0] : 0), [z, setZ] = useState(picked.length > 1 ? picked[picked.length - 1] : l.length - 1), [m, setM] = useState(() => { const x = picked.length > 1 ? picked[0] : 0, y = picked.length > 1 ? picked[picked.length - 1] : l.length - 1; return Math.max(x + 1, Math.ceil((x + y + 1) / 2)) }), [each, setEach] = useState(arg === 'montage' ? 1 : 3), [fast, setFast] = useState(true)
  if (l.length < 2) return <Win title="Cross-Cut and Montage" close={close}><Empty>{tr('Put at least two clips on the timeline first.')}</Empty></Win>
  const opt = (f: number, t: number) => l.map((c, i) => [i, `${i + 1}  ${media[c.media]?.name || ''}`] as [number, string]).filter(([i]) => i >= f && i <= t), mid = Math.min(z, Math.max(a + 1, m)), part = l.slice(a, z + 1)
  const out: Clip[] = k === 'cross' ? weave(l.slice(a, mid), l.slice(mid, z + 1), each, fast) : montage(part, each), secs = out.reduce((s, c) => s + clipLen(c), 0)
  const run = () => { const q = E.pRef.current as Project; E.commit({ ...q, clips: [...q.clips.slice(0, a), ...out, ...q.clips.slice(z + 1)] }); E.seek(starts(q)[a]); toast(`${out.length} ${tr('clips')}, ${hms(secs)}`); close() }
  return <Win title="Cross-Cut and Montage" close={close} onEnter={run} foot={<><span className="flex-1 text-[12px] opacity-70">{out.length} {tr('clips')}, {hms(secs)}</span><Btn l="Cancel" on={close} /><Btn l={k === 'cross' ? 'Cross-Cut' : 'Make Montage'} main off={!out.length || (k === 'cross' && a >= z)} on={run} /></>}>
    <Row l="Make" note={k === 'cross' ? 'Two scenes that happen at the same time are shown in turns.' : 'Every clip gives a short piece from its middle.'}><Pick label="Make" v={k} set={(v) => { setK(v); setEach(v === 'cross' ? 3 : 1) }} l={[['cross', 'Cross-Cut'], ['montage', 'Montage']]} /></Row>
    <Row l={k === 'cross' ? 'First scene starts at' : 'From'}><Sel label="From" v={a} set={(v) => { setA(+v); if (+v >= z) setZ(l.length - 1) }} l={opt(0, l.length - 2)} /></Row>
    {k === 'cross' && <Row l="Second scene starts at"><Sel label="Second scene starts at" v={mid} set={(v) => setM(+v)} l={opt(a + 1, z)} /></Row>}
    <Row l="To"><Sel label="To" v={z} set={(v) => setZ(+v)} l={opt(a + 1, l.length - 1)} /></Row>
    <Row l={k === 'cross' ? 'Seconds in each scene' : 'Seconds of each clip'}><Num label="Seconds" v={each} set={(v) => setEach(Math.max(0.2, Math.min(60, v)))} min={0.2} max={60} step={0.1} u="s" /></Row>
    {k === 'cross' && <Row l=""><Check v={fast} set={setFast} l="Turns get shorter towards the end" /></Row>}
    <p className="fm-p">{tr(k === 'cross' ? 'Nothing is lost: both scenes keep their full length.' : 'Afterwards "Cut to the beat" in Smart Tools can move the cuts onto your music.')} {total(p) > 0 && (p.texts.length || p.audio.length) ? tr('Texts and sounds stay where they are.') : ''}</p>
  </Win>
}
