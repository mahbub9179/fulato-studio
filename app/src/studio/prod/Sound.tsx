/** Dialogue and turnover helpers: room tone, checkerboard, sync pops, and the bars and phrases of a music track. */
import { useState } from 'react'
import { post, toast } from '../../api'
import { clipLen, starts, uid } from '../../Editor'
import type { Media, Project } from '../host'
import { tr } from '../menu/i18n'
import { Btn, Check, Pick, Row, Win } from '../menu/Win'
import { oops, PROD, prodOf, roleOf, tcOf } from './data'
import { black, isBlack, lengthOf, named, nextRow, noPops, popMedia, pops } from './make'
import { apart } from './split'
import { Empty, Num, Sel, Tabs, type P } from './ui'

type Aud = Project['audio'][number]
/** Sound that was recorded with somebody speaking: a clip's own sound, or a track that says so. An unknown file is not touched. */
const spoken = (p: Project, media: Record<string, Media>) => { const own = new Set(p.clips.filter((c) => c.lk).map((c) => c.lk + c.media)); return (a: Aud) => (!!a.lk && own.has(a.lk + a.media)) || prodOf(p).roles?.[`A${a.row || 0}`] === 'dx' || (/voice|dialog|dub|adr|speech|narrat|interview/i.test(`${media[a.media]?.name} ${(p.mix?.s as any)?.[`A${a.row || 0}`]?.name || ''}`) && roleOf(p, media, `A${a.row || 0}`) === 'dx') }
/** Where nobody speaks: the parts of the film without sound from a recording. */
export function quiet(p: Project, media: Record<string, Media>, least = 0.08): [number, number][] {
  const st = starts(p), end = lengthOf(p), on: [number, number][] = []; p.clips.forEach((c, i) => { if (!c.off && c.volume > 0 && media[c.media]?.has_audio) on.push([st[i], st[i] + clipLen(c)]) })
  const say = spoken(p, media); p.audio.forEach((a) => { if (!a.off && a.volume > 0 && say(a)) on.push([a.start, a.start + a.out - a.in]) })
  const out: [number, number][] = []; let t = 0; for (const [a, b] of on.sort((x, y) => x[0] - y[0])) { if (a - t > least) out.push([t, a]); t = Math.max(t, b) } if (end - t > least) out.push([t, end]); return out
}
/** Spoken sound on two tracks in turns, so the end of one clip can fade under the start of the next. */
export function checker(p: Project, media: Record<string, Media>, frames: number, byFile: boolean): { p: Project; n: number; left: number } {
  let q = p, left = 0; p.clips.forEach((c, i) => { if (media[c.media]?.has_audio && c.volume > 0) { const r = apart(q, media, i); if (typeof r === 'string') left++; else q = r } })
  const is = spoken(q, media), say = new Set(q.audio.filter((a) => media[a.media] && is(a)).map((a) => a.id))
  const l = q.audio.filter((a) => say.has(a.id)).sort((a, b) => a.start - b.start), rest = q.audio.filter((a) => !say.has(a.id)), row = nextRow({ ...q, audio: rest } as Project), fps = p.fps || 30, d = frames / fps, files = [...new Set(l.map((a) => a.media))], ends = [-1, -1, -1]
  const put = l.map((a, i): Aud => {
    const pre = Math.min(d, a.in, a.start), post0 = Math.min(d, Math.max(0, (media[a.media].duration || a.out) - a.out)), s = a.start - pre, e = a.start + a.out - a.in + post0; let k = byFile ? files.indexOf(a.media) % 2 : i % 2
    if (s < ends[k] - 0.001 && s >= ends[1 - k] - 0.001) k = 1 - k; else if (s < ends[k] - 0.001 && a.start < ends[k] - d * 2 - 0.001) k = 2; const cut = Math.min(pre, Math.max(0, ends[k] - s)), x = s + cut; ends[k] = Math.max(ends[k], e)
    return { ...a, start: +x.toFixed(4), in: +(a.in - pre + cut).toFixed(4), out: +(a.out + post0).toFixed(4), row: row + k, fadeIn: Math.max(0.02, pre - cut), fadeOut: Math.max(0.02, post0) }
  })
  let out = named(named({ ...q, audio: [...rest, ...put] }, row, 'Dialogue A', 'dx'), row + 1, 'Dialogue B', 'dx'); if (ends[2] > 0) out = named(out, row + 2, 'Dialogue C', 'dx')
  return { p: put.length ? out : p, n: put.length, left }
}
export function SoundWin({ E, arg, close }: P) {
  const p = E.p as Project, media = E.media as Record<string, Media>, fps = p.fps || 30, [tab, setTab] = useState<string>(arg || 'tone'), [busy, setBusy] = useState(false)
  const work = async (f: () => Promise<void>) => { setBusy(true); try { await f() } catch (e) { oops(e) } finally { setBusy(false) } }
  // ── room tone ──
  const rec = [...new Set([...p.clips.map((c) => c.media), ...p.audio.map((a) => a.media)])].filter((m) => media[m] && (media[m].kind === 'audio' || media[m].has_audio) && !/^(room tone|2-pop)/i.test(media[m].name)), under = p.clips.find((c, i) => { const s = starts(p)[i]; return E.tRef.current >= s && E.tRef.current < s + clipLen(c) })?.media
  const [src, setSrc] = useState(under && rec.includes(under) ? under : rec[0] || ''), [where, setWhere] = useState<'gap' | 'all'>('gap'), [db, setDb] = useState(0), gaps = quiet(p, media), free = gaps.reduce((s, [a, b]) => s + b - a, 0), len = lengthOf(p)
  const tone = () => work(async () => {
    const parts: [number, number][] = where === 'all' ? [[0, len]] : gaps, long = Math.max(...parts.map(([a, b]) => b - a)), secs = Math.min(600, Math.ceil(Math.max(5, long + 0.5))), r = await post(PROD + 'tone', { kind: 'room', media: src, secs }), { id, ...m } = r.media; E.addMedia({ id, ...m })
    const q = E.pRef.current as Project, row = nextRow(q), out: Aud[] = [], F = 0.06; let k = 0
    for (const [a, b] of parts) for (let t = Math.max(0, a - F); t < b - 0.05; t += secs - F * 2) { const n = Math.min(secs, Math.min(len, b + F) - t), room = secs - n, i = room > 0.2 ? (k++ * 1.37) % room : 0; out.push({ id: uid(), media: id, start: +t.toFixed(4), in: +i.toFixed(3), out: +(i + n).toFixed(3), volume: +Math.min(2, 10 ** (db / 20)).toFixed(3), fadeIn: F, fadeOut: F, row }); if (n < secs - 0.01) break }
    E.commit(named({ ...q, audio: [...q.audio, ...out] }, row, 'Room tone', 'fx')); toast(`${tr('Room tone')}: ${out.length}`); close()
  })
  // ── checkerboard ──
  const [fr, setFr] = useState(Math.round(fps / 6)), [by, setBy] = useState<'turn' | 'file'>('turn'), board = () => { const r = checker(E.pRef.current, media, fr, by === 'file'); if (!r.n) return toast(tr('There is no dialogue on the timeline.'), false); E.commit(r.p); toast(`${r.n} ${tr('pieces on two tracks')}${r.left ? `. ${r.left} ${tr('clips with a changed speed were left as they are')}` : ''}`, !r.left); close() }
  // ── pops ──
  const has = isBlack(media, p.clips[0]), [lead, setLead] = useState(has ? Math.max(3, Math.round(clipLen(p.clips[0]))) : 8), [tail, setTail] = useState(true)
  const pop = () => work(async () => { const [bl, bm] = await black(E), id = await popMedia(E); E.commit(pops(E.pRef.current, { ...E.media, [bl]: bm, [id]: { name: '2-pop', kind: 'audio', duration: 0.5 } }, bl, id, lead, tail), undefined, false, true); E.seek(0); toast(tr('Leader and pops are in place')) })
  // ── music ──
  const mus = p.audio.filter((a) => a.out - a.in > 5).sort((a, b) => b.out - b.in - (a.out - a.in)), [mu, setMu] = useState(mus[0]?.id || ''), [meter, setMeter] = useState(4), [bars, setBars] = useState(8), [what, setWhat] = useState<string[]>(['bar', 'phrase']), [got, setGot] = useState<{ id: string; bpm: number; beats: number[]; down: number; phrase: number } | null>(null), [off, setOff] = useState(0)
  const it = p.audio.find((a) => a.id === mu), listen = () => work(async () => { if (!it) return; setGot({ id: it.media, ...(await post(PROD + 'beats', { media: it.media, meter, bars })) } as any); setOff(0) })
  const grid = got && it && got.id === it.media ? got.beats.map((t, i) => ({ t: it.start + t - it.in, n: i - got.down - off })).filter((x) => x.t >= it.start - 0.001 && x.t <= it.start + it.out - it.in) : [], first = grid.find((x) => x.n >= 0 && x.n % meter === 0)
  const kindOf = (n: number) => { const b = Math.floor(n / meter); return n % meter ? 'beat' : ((b - (got?.phrase || 0)) % bars + bars) % bars === 0 ? 'phrase' : 'bar' }, NOTE = 'From the music'
  const marks = grid.filter((x) => x.n >= 0).map((x) => ({ ...x, k: kindOf(x.n) })).filter((x) => what.includes(x.k) || (x.k === 'phrase' && (what.includes('bar') || what.includes('beat'))) || (x.k === 'bar' && what.includes('beat')))
  const mark = () => { const q = E.pRef.current as Project, own = (q.marks || []).filter((m) => m.note !== NOTE), room = 500 - own.length; let ph = 0; const l = marks.slice(0, room).map((x) => ({ id: uid(), t: +x.t.toFixed(4), name: x.k === 'phrase' ? `Phrase ${++ph}` : x.k === 'bar' ? `Bar ${Math.floor(x.n / meter) + 1}` : `Beat ${(x.n % meter) + 1}`, color: x.k === 'phrase' ? '#a855f7' : x.k === 'bar' ? '#3b82f6' : '#64748b', note: NOTE })); E.commit({ ...q, marks: [...own, ...l].sort((a, b) => a.t - b.t) }); toast(`${l.length} ${tr('markers added')}${marks.length > room ? `. ${tr('A timeline holds 500 markers; the rest was left out.')}` : ''}`, marks.length <= room); close() }
  const flip = (k: string) => setWhat((l) => (l.includes(k) ? l.filter((x) => x !== k) : [...l, k]))
  const foot = tab === 'tone' ? <Btn l={busy ? 'Listening…' : 'Lay Room Tone'} main off={busy || !src || !p.clips.length || (where === 'gap' && !gaps.length)} on={() => void tone()} /> : tab === 'check' ? <Btn l="Checkerboard" main off={!p.clips.length} on={board} />
    : tab === 'pop' ? <>{has && <Btn l="Take Them Away" on={() => { E.commit(noPops(E.pRef.current, media), undefined, false, true); toast(tr('Leader and pops are gone')) }} />}<Btn l={busy ? 'Working…' : has ? 'Make Again' : 'Add Leader and Pops'} main off={busy || !p.clips.length} on={() => void pop()} /></>
    : <>{(p.marks || []).some((m) => m.note === NOTE) && <Btn l="Take Them Away" on={() => E.commit({ ...E.pRef.current, marks: E.pRef.current.marks.filter((m: any) => m.note !== NOTE) })} />}<Btn l={busy ? 'Listening…' : got?.id === it?.media && got ? 'Listen Again' : 'Find the Beat'} main={!grid.length} off={busy || !it} on={() => void listen()} />{grid.length > 0 && <Btn l="Add Markers" main off={!marks.length} on={mark} />}</>
  return <Win title="Dialogue and Music Tools" close={close} foot={foot}>
    <Tabs label="Part" v={tab} set={setTab} l={[['tone', 'Room Tone'], ['check', 'Checkerboard'], ['pop', '2-Pop'], ['bars', 'Bars and Phrases']]} />
    {tab === 'tone' && (!rec.length ? <Empty>{tr('Put a clip or sound that was recorded in the room on the timeline first.')}</Empty> : <>
      <p className="fm-p">{tr('The calmest second of a recording is made into a long, even piece of room sound, so silence between lines does not fall into a hole.')}</p>
      <Row l="Take it from"><Sel label="Take it from" v={src} set={setSrc} l={rec.map((m) => [m, media[m].name] as [string, string])} /></Row>
      <Row l="Lay it" note={where === 'gap' ? undefined : 'Under everything, from the first frame to the last.'}><Pick label="Lay it" v={where} set={setWhere} l={[['gap', 'Only in the gaps'], ['all', 'Under the whole film']]} />{where === 'gap' && <small>{gaps.length ? `${tr('Gaps without recorded sound')}: ${gaps.length} (${free.toFixed(1)} s)` : tr('There is no gap: recorded sound runs through the whole film.')}</small>}</Row>
      <Row l="Level"><Num label="Level" v={db} set={(v) => setDb(Math.max(-24, Math.min(6, v)))} min={-24} max={6} u="dB" /></Row></>)}
    {tab === 'check' && <><p className="fm-p">{tr('The sound of every clip with speech goes to two tracks in turns. Each piece gets a little more sound at both ends, so voices and rooms fade into each other without a click.')}</p>
      <Row l="Change track"><Pick label="Change track" v={by} set={setBy} l={[['turn', 'At every cut'], ['file', 'For every camera or file']]} /></Row>
      <Row l="Extra sound at both ends" note="Only where the recording goes on."><Num label="Extra sound at both ends" v={fr} set={(v) => setFr(Math.max(0, Math.min(fps, Math.round(v))))} min={0} max={fps} u={tr('frames')} /></Row></>}
    {tab === 'pop' && <><p className="fm-p">{tr('One frame of a 1 kHz tone exactly two seconds before the first picture lets every studio line up sound and film. Export with the leader when you hand the film over.')}</p>
      <Row l="Black in front of the film"><Pick label="Black in front of the film" v={lead} set={(v) => setLead(+v)} l={[[3, '3 s'], [5, '5 s'], [8, '8 s'], [10, '10 s']]} /></Row><Row l=""><Check v={tail} set={setTail} l="Tail pop: another one two seconds after the last picture" /></Row>
      {has && <p className="fm-p">{tr('The film starts at')} {tcOf(p, clipLen(p.clips[0]))}.</p>}</>}
    {tab === 'bars' && (!mus.length ? <Empty>{tr('Add music to the timeline first.')}</Empty> : <>
      <Row l="Music"><Sel label="Music" v={mu} set={setMu} l={mus.map((a) => [a.id, media[a.media]?.name || ''] as [string, string])} /></Row>
      <Row l="Beats in a bar"><Pick label="Beats in a bar" v={meter} set={(v) => { setMeter(+v); setGot(null) }} l={[[3, '3'], [4, '4'], [6, '6']]} /></Row><Row l="Bars in a phrase"><Pick label="Bars in a phrase" v={bars} set={(v) => { setBars(+v); setGot(null) }} l={[[4, '4'], [8, '8'], [16, '16']]} /></Row>
      <Row l="Mark"><div className="fm-checks"><Check v={what.includes('phrase')} set={() => flip('phrase')} l="Phrases" /><Check v={what.includes('bar')} set={() => flip('bar')} l="Bars" /><Check v={what.includes('beat')} set={() => flip('beat')} l="Every beat" /></div></Row>
      {got && it && got.id === it.media && <><Row l="First bar starts" note="If the count feels wrong, move it by one beat."><Btn l="−1" on={() => setOff(off - 1)} /><b className="text-[12.5px] tabular-nums px-1">{first ? tcOf(p, first.t) : '–'}</b><Btn l="+1" on={() => setOff(off + 1)} /><Btn l="Listen" off={!first} on={() => E.playSpan(first!.t, first!.t + 6)} /></Row>
        <p className="fm-p">{Math.round(got.bpm)} BPM, {marks.length} {tr('markers')}</p></>}</>)}
  </Win>
}
