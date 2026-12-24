/** Script and paper edit, story templates, cutdowns and format blueprints. */
import { useMemo, useRef, useState } from 'react'
import { spoken } from '../langs'
import { MessageSquareText, Play, Square } from 'lucide-react'
import { api, mediaUrl, post, toast } from '../../api'
import { goTo, total, uid } from '../../Editor'
import type { Project } from '../host'
import { newClip } from '../cuts'
import { useLib } from '../lib'
import { pickFile } from '../menu/Host'
import { tr } from '../menu/i18n'
import { Btn, Check, Pick, Row, Win } from '../menu/Win'
import { cutdown, GENRES, hms, oops, PRINTS, prodOf, reelParts, TAGS, template, withProd, type Line, type Print, type Tpl } from './data'
import { Empty, Going, Num, Sel, Tabs, Text, type P } from './ui'

/** Reads a shooting script (Fountain or plain text), a transcript with names, or subtitles. */
export function readScript(text: string): Line[] {
  const out: Line[] = [], l = text.replace(/\r/g, '').split('\n'); let who = ''
  if (/-->/.test(text)) return text.replace(/\r/g, '').split(/\n\s*\n/).map((b) => b.split('\n').filter((x) => x.trim() && !/-->|^\d+$|^WEBVTT/.test(x.trim())).join(' ').replace(/<[^>]+>/g, '').trim()).filter(Boolean).map((t) => ({ id: uid(), k: 'line', text: t.slice(0, 1000) }))
  for (const raw of l) {
    const s = raw.trim(); if (!s) { who = ''; continue }
    if (/^(INT|EXT|EST|I\/E|INT\.?\/EXT)[. ]/i.test(s) || /^(SCENE|\u09a6\u09c3\u09b6\u09cd\u09af)\s*[\d\u09e6-\u09ef]+/i.test(s) || /^\.[^.]/.test(s) || /^#+\s/.test(s)) { out.push({ id: uid(), k: 'scene', text: s.replace(/^(\.|#+\s*)/, '').slice(0, 300) }); who = ''; continue }
    if (/^(FADE (IN|OUT)|CUT TO|DISSOLVE TO|SMASH CUT|TITLE:|CREDIT:|AUTHOR:)/i.test(s) || /^\(.*\)$/.test(s)) continue
    const said = s.match(/^([^\s:][^:]{0,28}):\s+(.+)$/); if (said) { out.push({ id: uid(), k: 'line', who: said[1].trim(), text: said[2].trim().slice(0, 1000) }); who = ''; continue }
    if (s.length < 34 && s === s.toUpperCase() && /[A-Z]{2}/.test(s) && !/[.!?]$/.test(s)) { who = s.replace(/\s*\((V\.?O\.?|O\.?S\.?|CONT'?D)\)/gi, '').replace(/^@/, ''); continue }
    const t = s.replace(/\([^)]*\)/g, '').trim(), last = out[out.length - 1]; if (!t) continue
    if (who && last?.k === 'line' && last.who === who && !/[.!?।]$/.test(last.text)) last.text = `${last.text} ${t}`.slice(0, 1000); else out.push({ id: uid(), k: 'line', ...(who ? { who } : {}), text: t.slice(0, 1000) })
  }
  return out.slice(0, 3000)
}
export function ScriptWin({ E, close }: P) {
  const p = E.p as Project, l = prodOf(p).script || [], [paste, setPaste] = useState(''), [open, setOpen] = useState(''), [show, setShow] = useState('all'), [job, setJob] = useState<any>(null), [ear, setEar] = useState(''), vid = useRef<HTMLVideoElement>(null), timer = useRef<any>(0)
  const files = useMemo(() => Object.entries(E.media as Record<string, any>).filter(([, m]) => m.kind !== 'image' && (m.kind === 'audio' || m.has_audio)), [E.media]), [lang, setLang] = useState('auto')
  const save = (n: Line[]) => E.commit(withProd(E.pRef.current, { script: n })), one = (id: string, c: Partial<Line>) => save((prodOf(E.pRef.current).script || []).map((x) => (x.id === id ? { ...x, ...c } : x)))
  const lines = l.filter((x) => x.k === 'line'), take = (x: Line) => (x.takes?.length && x.use !== -1 ? x.takes[x.use || 0] : null), got = lines.filter(take), sel = got.filter((x) => x.pick), use = sel.length ? sel : got
  const load = async () => { const [f] = await pickFile('.txt,.fountain,.srt,.vtt,.md'); if (f) add(await f.text()) }
  const add = (t: string) => { const n = readScript(t); if (!n.length) return toast(tr('No lines were found in this text.'), false); save(n); setPaste('') }
  const poll = () => api<any>('/api/video/studio/library/job').then((r) => { const j = r.job || {}; if (j.status === 'running') { setJob(j); timer.current = setTimeout(poll, 700); return } setJob(null); if (j.status === 'error') return toast(j.error, false); if (j.status !== 'done' || j.kind !== 'script') return
    const had = prodOf(E.pRef.current).script || [], txt = new Map<string, any>(j.result.lines.map((x: any) => [x.text, x])); let n = 0; const out = had.map((x) => { const q = x.k === 'line' && txt.get(x.text); if (!q) return x; if (q.takes.length) n++; return { ...x, takes: q.takes.slice(0, 6), use: q.takes.length ? 0 : -1 } })
    save(out); toast(`${n} of ${lines.length} lines were found in the clips`) }).catch((e) => { setJob(null); oops(e) })
  const find = async () => { const q = [...new Set([...p.clips.map((c) => c.media), ...files.map((x) => x[0])])].filter((k) => E.media[k] && E.media[k].kind === 'video' && E.media[k].has_audio).slice(0, 40); if (!q.length) return toast(tr('Add videos with speech to the Media Pool first.'), false); try { const r = await post('/api/video/studio/smart/script', { files: q, text: lines.map((x) => x.text).join('\n'), lang }); setJob(r.job); void poll() } catch (e) { oops(e) } }
  const listen = (x: Line) => { const k = take(x), v = vid.current; if (!k || !v) return; if (ear === x.id) { v.pause(); return setEar('') } setEar(x.id); v.dataset.out = String(k.out); const go = () => { goTo(v, k.in); void v.play().catch(() => setEar('')) }; if (!v.src.includes(k.media)) { v.src = mediaUrl(`/api/video/studio/media/${k.media}/file`); v.onloadedmetadata = go } else go() }
  const build = async (fresh: boolean) => {
    const clips = use.map((x) => { const k = take(x)!; return newClip(k.media, k.in, k.out, p, E.media[k.media]) }); if (!clips.length) return
    try { if (fresh) { await E.makeTl(`${p.name} paper edit`.slice(0, 40), { clips, texts: [], audio: [], overlays: [], adjust: [], marks: [], io: null }); return } const q = E.pRef.current as Project; E.commit({ ...q, clips: [...q.clips, ...clips] }); toast(`${clips.length} clips added in the order of the script`); close() } catch (e) { oops(e) }
  }
  const secs = use.reduce((s, x) => { const k = take(x)!; return s + k.out - k.in }, 0), view = l.filter((x) => show === 'all' || x.k === 'scene' || (show === 'pick' ? x.pick : show === 'none' ? !take(x) : !!x.note || !!x.tag)); let scene = 0
  return <Win title="Script and Paper Edit" close={close} size="is-xl" sub={l.length ? `${lines.length} ${tr('lines')}` : ''} foot={job ? <Going job={job} stop={() => void post('/api/video/studio/library/stop', {}).catch(oops)} /> : l.length ? <><span className="fm-p !m-0 flex-1">{got.length ? `${use.length} ${tr(sel.length ? 'chosen lines' : 'lines found')} · ${hms(secs)}` : tr('Find the lines first: Fulato Studio listens to the clips on this PC.')}</span><Btn l="Find Lines in the Clips" main={!got.length} on={() => void find()} /><Btn l="Add to This Timeline" off={!use.length} on={() => void build(false)} /><Btn l="New Timeline" main={!!got.length} off={!use.length} on={() => void build(true)} /></> : <><Btn l="Open a File..." on={() => void load()} /><Btn l="Use This Text" main off={!paste.trim()} on={() => add(paste)} /></>}>
    <video ref={vid} hidden playsInline onTimeUpdate={(e) => { if (e.currentTarget.currentTime >= +(e.currentTarget.dataset.out || 1e9)) { e.currentTarget.pause(); setEar('') } }} />
    {!l.length ? <><p className="fm-p">{tr('Paste a shooting script, a transcript or subtitles. Scene headings (INT., EXT., SCENE 1), names and lines are told apart by themselves.')}</p><textarea dir="auto" rows={15} data-first aria-label={tr('Script')} placeholder={'INT. KITCHEN - MORNING\n\nMARA\nWe have to leave today.\n\nTOM: Not without the letters.'} value={paste} onChange={(e) => setPaste(e.target.value)} /></>
      : <><div className="pr-bar"><Pick tight label="Show" v={show} set={setShow} l={[['all', 'All'], ['pick', 'Selects'], ['none', 'Not found'], ['note', 'With notes']]} /><span className="flex-1" /><Sel label="Spoken language" v={lang} set={setLang} l={spoken('Language: automatic')} /><Btn l="Replace..." on={() => void load()} /><Btn l="Remove the script" on={() => save([])} /></div>
        <div className="pr-script">{view.map((x) => { const k = take(x); if (x.k === 'scene') scene++
          return <div key={x.id} className={`pr-ln ${x.k === 'scene' ? 'is-scene' : ''}`} data-pick={!!x.pick}>{x.k === 'scene' ? <span>{scene}</span> : <input type="checkbox" checked={!!x.pick} aria-label={tr('Use this line')} title={tr('Use this line')} onChange={(e) => one(x.id, { pick: e.target.checked || undefined })} />}
            <div className="min-w-0"><p dir="auto">{x.who && <small>{x.who}</small>}{x.text}</p>{k && <span className="is-said" dir="auto">{E.media[k.media]?.name} {hms(k.in)}: {k.said}</span>}</div>
            <div className="pr-ln-r">{x.k === 'line' && !!x.takes?.length && <><Sel label="Take" v={x.use ?? 0} set={(v) => one(x.id, { use: +v })} l={[...x.takes.map((t, i) => [i, `${i + 1}. ${Math.round(t.fit * 100)}% ${E.media[t.media]?.name || ''}`.slice(0, 34)] as [number, string]), [-1, 'Leave out']]} /><button type="button" className="nle-icon" disabled={!k} title={tr(ear === x.id ? 'Stop' : 'Listen')} aria-label={tr(ear === x.id ? 'Stop' : 'Listen')} onClick={() => listen(x)}>{ear === x.id ? <Square size={13} /> : <Play size={14} />}</button></>}
              <button type="button" className="nle-icon" aria-pressed={!!(x.note || x.tag)} aria-expanded={open === x.id} title={tr('Notes of the script supervisor')} aria-label={tr('Notes of the script supervisor')} onClick={() => setOpen(open === x.id ? '' : x.id)}><MessageSquareText size={14} /></button></div>
            {(open === x.id || x.note || x.tag) && <div className="pr-ln-n"><Sel label="Tag" v={x.tag || ''} set={(v) => one(x.id, { tag: v || undefined })} l={[['', 'No tag'], ...TAGS.map((t) => [t, t] as [string, string])]} /><Text label="Note" ph="Continuity, other wording, preferred take" max={400} v={x.note} set={(v) => one(x.id, { note: v.trim() || undefined })} /></div>}</div> })}
          {!view.length && <Empty>{tr('No line fits this filter.')}</Empty>}</div></>}
  </Win>
}

const Arc = ({ t }: { t: Tpl }) => <span className="pr-arc" aria-hidden>{t.beats.map(([a, , c], i) => <i key={i} style={{ background: c, flex: ((t.beats[i + 1]?.[0] ?? 1) - a) * 100 }} />)}</span>
export function StoryWin({ E, arg, close }: P) {
  const p = E.p as Project, [tab, setTab] = useState<string>(arg || 'print'), list: Tpl[] = tab === 'print' ? PRINTS : GENRES, [id, setId] = useState(''), t = list.find((x) => x.id === id) || list[0], [mins, setMins] = useState<number | null>(null), secs = mins === null ? t.secs : mins, [grid, setGrid] = useState(false), [bpm, setBpm] = useState(120), [setup, setSetup] = useState(true), [cuts, setCuts] = useState<number[]>([30, 15, 6]), [busy, setBusy] = useState(''), d = total(p), lib = useLib(), [fill, setFill] = useState(true), parts = useMemo(() => (t.id === 'reel' && !p.clips.length ? reelParts(E.media, secs, t.pace) : []), [t.id, p.clips.length, secs, E.media, lib])
  const pick = (x: string) => { setId(x); setMins(null) }, len = secs >= 120
  const go = () => {
    let n = template(E.pRef.current, t, secs, grid && bpm >= 40 ? bpm : 0); const q = t as Print
    if (tab === 'print') {
      const s: any = { ...((n as any).mix?.s || {}) }, roles = { ...prodOf(n).roles }; q.tracks.forEach(([name, role], i) => { s[`A${i}`] = { ...s[`A${i}`], name }; roles[`A${i}`] = role }); n = withProd({ ...n, mix: { ...(n.mix as any), s } } as Project, { roles })
      if (parts.length && fill) n = { ...n, clips: parts.map(([k, a, b]) => newClip(k, a, b, n, E.media[k])) }
      if (setup) { E.pRef.current = n; E.commit(n); E.setPs({ res: q.res, fps: q.fps }); toast(`${tr(t.name)}: ${tr('the project is set up. Undo brings it back.')}`); close(); if (t.id === 'pdocu') E.ask('paper'); return }
    }
    E.commit(n); toast(`${t.beats.length} ${tr('sections were marked on the timeline')}`); close()
  }
  const make = async () => { try { const from = E.pRef.current as Project; for (const s of cuts) { setBusy(`${s}s`); await E.makeTl(`${from.name} ${s}s`.slice(-40), cutdown(from, s, E.media), true) } toast(`${cuts.length} ${tr('cutdowns made. Switch between them with the timeline list in the menu bar.')}`); E.reload(); close() } catch (e) { oops(e); setBusy('') } }
  return <Win title="Formats and Story Templates" close={close} size="is-l" foot={tab === 'cut' ? <Btn l={busy ? 'Working…' : 'Make Cutdowns'} main off={!!busy || !cuts.length || !p.clips.length} on={() => void make()} /> : <><Btn l="Cancel" on={close} /><Btn l={tab === 'print' ? 'Set Up This Format' : 'Mark the Timeline'} main off={!(secs >= 3)} on={go} /></>}>
    <Tabs label="Kind" v={tab} set={(v) => { setTab(v); setId(''); setMins(null) }} l={[['print', 'Formats'], ['genre', 'Genres'], ['cut', 'Cutdowns']]} />
    {tab === 'cut' ? <><p className="fm-p">{tr('Each one becomes its own timeline beside this one. The weakest clips go first (rating, pick and flag decide), the rest are trimmed around their middle, and music fades at the end.')}</p>
      {!p.clips.length ? <Empty>{tr('Add a clip to the timeline first.')}</Empty> : <><div className="fm-checks">{[60, 30, 15, 6].map((s) => <Check key={s} l={`${s} ${tr('seconds')}`} v={cuts.includes(s)} set={(v) => setCuts(v ? [...cuts, s].sort((a, b) => b - a) : cuts.filter((x) => x !== s))} />)}</div><p className="fm-p mt-3">{tr('This timeline is')} {hms(d)} {tr('long.')}{busy && ` ${tr('Making')} ${busy}`}</p></>}</>
      : <><div className="pr-cards" role="radiogroup" aria-label={tr('Template')}>{list.map((x) => <button key={x.id} type="button" role="radio" aria-checked={x.id === t.id} onClick={() => pick(x.id)}><Arc t={x} /><b>{tr(x.name)}</b><small>{tr(x.note)}</small></button>)}</div>
        <h4 className="pr-h">{tr(t.name)}<small>{tr('Average shot')}: {t.pace} s</small></h4>
        <Row l="Target length"><Num label="Target length" v={len ? +(secs / 60).toFixed(1) : secs} set={(v) => setMins(len ? v * 60 : v)} min={len ? 1 : 3} max={600} step={len ? 1 : 1} u={len ? 'minutes' : 'seconds'} />{d > 0 && <Btn l="Length of this timeline" on={() => setMins(+d.toFixed(2))} />}</Row>
        <Row l="Beat grid"><Check l="A marker on every bar" v={grid} set={setGrid} />{grid && <Num label="Beats per minute" v={bpm} set={setBpm} min={40} max={240} u="BPM" />}</Row>
        {tab === 'print' && <Row l="Project"><Check l={`${tr('Also set the shape and frame rate')}: ${(t as Print).res?.replace('x', ' x ')}, ${(t as Print).fps} fps`} v={setup} set={setSetup} /></Row>}
        {t.id === 'reel' && <Row l="Clips">{p.clips.length ? <span className="pr-dim">{tr('This timeline already has clips: only the sections are marked.')}</span> : parts.length ? <Check l={`${tr('Fill it with the picked and best rated clips')}: ${parts.length}, ${hms(parts.reduce((x, [, a, b]) => x + b - a, 0))}`} v={fill} set={setFill} /> : <span className="pr-dim">{tr('Pick clips or give them 4 stars on the Media page, and they are put in here by themselves.')}</span>}</Row>}
        <div className="pr-beats">{t.beats.map(([a, n, c]) => <div key={a + n}><i style={{ background: c }} /><span>{tr(n)}</span><time>{hms(a * secs)}</time></div>)}</div></>}
  </Win>
}
