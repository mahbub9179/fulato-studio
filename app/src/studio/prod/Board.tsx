/** The storyboard: a film planned scene by scene, and the timeline that is built from it. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, CopyPlus, Film, Plus, Trash2 } from 'lucide-react'
import { toast } from '../../api'
import { uid } from '../../Editor'
import type { Media, Project } from '../host'
import { ask, kit } from '../kit/data'
import { tr } from '../menu/i18n'
import { Btn, Check, Pick, Win } from '../menu/Win'
import { hms, oops, prodOf, withProd, type Board, type Scene } from './data'
import { Going, Num, Sel, Text, thumb, type P } from './ui'

const MOVES = [['auto', 'Automatic move'], ['none', 'Still'], ['zoom-in', 'Push in'], ['zoom-out', 'Pull back'], ['pan-left', 'Pan left'], ['pan-right', 'Pan right']] as const
type Info = { moods: [string, string][]; voices: [string, string][]; own: { id: string; name: string; who: string }[] }

export function BoardWin({ E, close }: P) {
  const p = E.p as Project, b = prodOf(p).board, l = b?.scenes || [], [from, setFrom] = useState<'topic' | 'script'>('topic'), [topic, setTopic] = useState(''), [script, setScript] = useState(''), [secs, setSecs] = useState(45), [busy, setBusy] = useState(false)
  const [info, setInfo] = useState<Info | null>(null), [job, setJob] = useState<any>(null), timer = useRef<any>(0), live = useRef(true), [asked, setAsked] = useState(false)
  const used = p.clips.length + p.texts.length + p.audio.length + p.overlays.length > 0, long = l.reduce((s, x) => s + (x.secs || 0), 0)
  const pics = useMemo(() => Object.entries(E.media as Record<string, Media>).filter(([, m]) => m.kind !== 'audio').map(([k, m]) => [k, m.name] as [string, string]), [E.media])
  const save = (c: Partial<Board>) => { const q = E.pRef.current as Project; E.commit(withProd(q, { board: { ...(prodOf(q).board as Board), ...c } })) }
  const now = () => prodOf(E.pRef.current).board?.scenes || [], one = (id: string, c: Partial<Scene>) => save({ scenes: now().map((x) => (x.id === id ? { ...x, ...c } : x)) })
  const move = (i: number, d: number) => { const n = [...now()], [x] = n.splice(i, 1); n.splice(i + d, 0, x); save({ scenes: n }) }
  const blank = (): Scene => ({ id: uid(), secs: 5, find: '', head: '', say: '', move: 'auto' })
  const add = (i: number, x: Scene) => { const n = [...now()]; n.splice(i, 0, x); save({ scenes: n }) }

  const put = async (r: any) => {
    const q = E.pRef.current as Project, { media, secs: _s, notes, credits, ...tl } = r; media.forEach((m: any) => E.addMedia(m))
    const full = q.clips.length + q.texts.length + q.audio.length + q.overlays.length > 0
    if (full) await E.makeTl(`${q.name} storyboard`.slice(0, 40), { ...tl, marks: [], io: null, cover: null }); else E.commit({ ...q, ...tl })
    toast([tr(full ? 'The storyboard is a new timeline now. The other one is still there.' : 'The storyboard is on the timeline.'), ...notes, ...(credits.length ? [`${tr('Name these makers in the description of the film:')} ${credits.join('; ')}`] : [])].join(' ')); close()
  }
  const poll = () => void kit('boardstate').then((r) => {
    if (!live.current) return; const j = r.job; if (j.status === 'running') { setJob(j); timer.current = setTimeout(poll, 500); return }
    setJob(null); if (j.status === 'error') toast(j.error, false); else if (j.status === 'done') void put(j.result).catch(oops)
  }).catch((e) => { setJob(null); oops(e) })
  useEffect(() => { live.current = true; void ask<Info>('boardinfo').then((r) => { if (r && live.current) setInfo(r) }); poll(); return () => { live.current = false; clearTimeout(timer.current) } }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const plan = async () => { setBusy(true); const r = await ask<Board>('boardplan', from === 'topic' ? { topic, secs } : { script }); setBusy(false); if (r) E.commit(withProd(E.pRef.current, { board: r })) }
  const build = async () => { try { setJob({ status: 'running', pct: 0, step: tr('Starting') }); const q = E.pRef.current as Project; await kit('boardbuild', { board: prodOf(q).board, w: q.w, h: q.h, fps: q.fps || 30 }); poll() } catch (e) { setJob(null); oops(e) } }
  const own = info?.own || [], voices = [...(info?.voices || [['auto', '…']]), ...own.map((x) => [x.id, `${x.name} (${x.who})`] as [string, string])] as [string, string][]
  if (b?.voice && !voices.some((x) => x[0] === b.voice)) voices.push([b.voice, tr('A voice that is not connected now')])
  const ready = from === 'topic' ? topic.trim() : script.trim()

  if (!b) return <Win title="Storyboard" close={close} size="is-l" foot={job ? <Going job={job} stop={() => void kit('boardstop')} /> : <><Btn l="Start Empty" on={() => E.commit(withProd(E.pRef.current, { board: { topic: '', mood: 'lofi', voice: 'auto', captions: true, music: true, pictures: 'mine', scenes: [blank(), blank(), blank()] } }))} /><Btn l={busy ? 'Working…' : 'Make the Storyboard'} main off={!ready || busy} on={() => void plan()} /></>}>
    <div className="pr-bar"><Pick label="Start from" v={from} set={setFrom} l={[['topic', 'A topic'], ['script', 'A script']]} />{from === 'topic' && <Num label="Length in seconds" v={secs} set={setSecs} min={10} max={600} u="s" />}</div>
    {from === 'topic' ? <><input type="text" data-first dir="auto" maxLength={200} aria-label={tr('Topic')} placeholder={tr('How to repair a bicycle tire')} value={topic} onChange={(e) => setTopic(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && ready && !busy) void plan() }} />
      <p className="fm-p">{tr('You get the shape of a short film: a start, the points, an end. Each scene says what to write there. A connected AI app can write all of it: ask it to plan the film.')}</p></>
      : <><textarea dir="auto" rows={12} aria-label={tr('Script')} placeholder={tr('Paste the words that will be spoken. A line with # in front starts a scene and names it.')} value={script} onChange={(e) => setScript(e.target.value)} />
        <p className="fm-p">{tr('The text is cut between its sentences. Nothing is added and nothing is left out.')}</p></>}
  </Win>

  return <Win title="Storyboard" close={close} size="is-xl" sub={`${l.length} ${tr(l.length === 1 ? 'scene' : 'scenes')} · ${hms(long)}`} foot={job ? <Going job={job} stop={() => void kit('boardstop')} /> : <><span className="fm-p !m-0 flex-1">{tr(used ? 'It becomes a new timeline. The one you have now stays.' : 'Voice, pictures, headlines and music are laid out for you. All of it can be edited after.')}</span><Btn l="Build Timeline from Storyboard" main off={!l.some((x) => x.say || x.head || x.find || x.media)} why="Fill in a scene first." on={() => void build()} /></>}>
    <div className="pr-bar">
      <Sel label="Music" v={b.music ? b.mood : 'none'} set={(v) => save(v === 'none' ? { music: false } : { music: true, mood: v })} l={[...(info?.moods || [[b.mood, '…'] as [string, string]]).map(([k, n]) => [k, `${tr('Music')}: ${tr(n)}`] as [string, string]), ['none', 'No music']]} />
      <Sel label="Voice" v={b.voice} set={(v) => save({ voice: v })} l={voices} />
      <Sel label="Pictures" v={b.pictures} set={(v) => save({ pictures: v as Board['pictures'] })} l={[['mine', 'Pictures: only my files'], ['free', 'Pictures: also free libraries online']]} />
      <Check l="Captions" v={b.captions} set={(v) => save({ captions: v })} /><span className="flex-1" />
      {asked ? <><span className="text-[12px]">{tr('Throw this storyboard away?')}</span><Btn l="Keep It" on={() => setAsked(false)} /><Btn l="Start Over" on={() => { setAsked(false); E.commit(withProd(E.pRef.current, { board: undefined })) }} /></> : <Btn l="Start Over..." on={() => setAsked(true)} />}
    </div>
    {own.some((x) => x.id === b.voice) && <p className="fm-p">{tr('This voice belongs to your own account. The service sees the spoken words and counts them on your plan.')}</p>}
    <ol className="pr-bd">{l.map((x, i) => <li key={x.id}>
      <div className="pr-bd-p">{x.media && E.media[x.media] ? <img src={thumb(x.media)} alt="" /> : <Film size={20} aria-hidden />}<b>{i + 1}</b></div>
      <div className="pr-bd-t"><Text label={`${tr('Headline of scene')} ${i + 1}`} ph="Headline" max={90} v={x.head} set={(v) => one(x.id, { head: v })} />
        <Text long label={`${tr('Spoken words of scene')} ${i + 1}`} ph={x.note || 'Spoken words'} max={1500} v={x.say} set={(v) => one(x.id, { say: v })} /></div>
      <div className="pr-bd-o"><Sel label={`${tr('Picture of scene')} ${i + 1}`} v={x.media || ''} set={(v) => one(x.id, { media: v || undefined })} l={[['', 'Find it by these words:'], ...(x.media && !E.media[x.media] ? [[x.media, 'A file that is not here'] as [string, string]] : []), ...pics]} />
        {!x.media && <Text label={`${tr('Search words of scene')} ${i + 1}`} ph="Words for the picture" max={80} v={x.find} set={(v) => one(x.id, { find: v })} />}
        <div><Num label={`${tr('Seconds of scene')} ${i + 1}`} v={x.secs} set={(n) => { if (Number.isFinite(n)) one(x.id, { secs: Math.min(120, Math.max(1, n)) }) }} min={1} max={120} step={0.5} u="s" /><Sel label={`${tr('Camera move of scene')} ${i + 1}`} v={x.move} set={(v) => one(x.id, { move: v })} l={MOVES} /></div></div>
      <div className="pr-bd-a">{([[ArrowUp, 'Move up', () => move(i, -1), i === 0], [ArrowDown, 'Move down', () => move(i, 1), i === l.length - 1], [CopyPlus, 'Make a copy', () => add(i + 1, { ...x, id: uid() }), l.length >= 60], [Trash2, 'Delete the scene', () => save({ scenes: now().filter((y) => y.id !== x.id) }), false]] as const).map(([I, n, on, off]) => <button key={n} type="button" className="nle-icon" disabled={off} title={tr(n)} aria-label={`${tr(n)} ${i + 1}`} onClick={on}><I size={14} /></button>)}</div>
    </li>)}</ol>
    {l.length < 60 && <button type="button" className="pr-bd-n" onClick={() => add(l.length, blank())}><Plus size={14} />{tr('Add a Scene')}</button>}
  </Win>
}
