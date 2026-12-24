/** The small windows that the menus open. Big ones (settings, Quick Export) have their own files. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { spoken } from '../langs'
import { Check as Tick, Copy, Plus, Search, Trash2 } from 'lucide-react'
import { api, post, toast } from '../../api'
import { MARK_COLORS, rowFlags, setRowFlags, tc, total, TRANS, uid } from '../../Editor'
import { APP_VERSION, updateDo, updateState, waitForStart, type UpdateState } from '../../updater'
import type { Project } from '../host'
import { all, find, lenOf, stepName } from './ops'
import { flat, type Menu } from './MenuBar'
import { pref, setPrefs, layouts, saveLayouts } from './prefs'
import { tr } from './i18n'
import Kit, { KITS } from '../kit'
import Prod, { PRODS } from '../prod'
import { Preferences, ProjectSettings } from './Settings'
import { Btn, Check, Pick, Row, Win } from './Win'
import { QuickExport } from '../deliver/QuickExport'

export type Ask = { k: string; arg?: any }
type P = { E: any; arg?: any; close: () => void }
const ASPECTS: [string, string][] = [['16:9', '16:9'], ['9:16', '9:16'], ['1:1', '1:1'], ['4:5', '4:5']]
const err = (e: any) => toast(String(e?.message || e), false)
const Num = ({ v, set, min, max, step = 1, label, u }: { v: number; set: (n: number) => void; min: number; max: number; step?: number; label: string; u?: string }) => <span className="fm-num"><input type="number" onFocus={(e) => e.target.select()} aria-label={tr(label)} value={Number.isFinite(v) ? v : ''} min={min} max={max} step={step} onChange={(e) => set(e.target.value === '' ? NaN : +e.target.value)} />{u && <i>{tr(u)}</i>}</span>

function About({ close }: P) {
  return <Win title="About Fulato Studio" close={close} size="is-s" foot={<Btn l="Close" main on={close} />}>
    <div className="fm-about"><b>Fulato Studio</b><span>{tr('Version')} {APP_VERSION}</span><p>{tr('A free video editor that works on your own PC. No account, no watermark, no upload.')}</p><p>{tr('Free Edition, MIT license.')}</p></div></Win>
}
function Update({ close }: P) {
  const [r, setR] = useState<UpdateState | null>(null), [bad, setBad] = useState(''), [now, setNow] = useState('')
  const go = (p: Promise<UpdateState>) => p.then((x) => { setR(x); setBad('') }).catch((e) => setBad(String(e?.message || e)))
  const look = () => { setR(null); void go(updateDo('look')) }
  useEffect(() => { look(); const t = setInterval(() => { void updateState().then((x) => setR((o) => (o ? x : o && x))).catch(() => {}) }, 2000); return () => clearInterval(t) }, [])
  const put = async (what: 'install' | 'back') => {
    if (!r) return
    try { await updateDo(what); setNow(tr('The studio starts again. This page comes back by itself, in a few minutes at most.')); const v = await waitForStart(r.version); if (v === r.version) { setNow(''); void go(updateState()); toast(tr('The version stayed the same. The reason is in this window.'), false) } else location.reload() } catch (e) { setNow(''); setBad(String((e as Error)?.message || e)) }
  }
  const say = bad ? bad : now ? now : !r ? tr('Looking for a new version…') : r.step ? `${tr(r.step)}, ${r.pct} %` : r.ready ? `${tr('Version')} ${r.ready} ${tr('is loaded and checked. It goes in by itself when nobody works with the studio, or now.')}`
    : r.error ? r.error : r.new ? `${tr('A new version is there:')} ${r.new}.` : `${tr('You have the newest version:')} ${r.version}.`
  return <Win title="Check for Updates" close={close} size="is-s" foot={now ? undefined : <>{r?.back && <Btn l={`${tr('Back to')} ${r.back}`} on={() => void put('back')} />}<Btn l="Check again" off={!r} on={look} />{r?.ready ? <Btn l="Install now" main on={() => void put('install')} /> : <Btn l="Close" main on={close} />}</>}>
    <p className="fm-p" role="status">{say}</p>
    {r?.skipped && !now && <p className="fm-p">{tr('Version')} {r.skipped.version} {tr('was not kept.')} {r.skipped.why}</p>}
    {r?.notes && !now && <pre className="up-notes">{r.notes}</pre>}
    {r && !now && <label className="cr-check"><input type="checkbox" checked={r.auto} onChange={(e) => void go(updateDo('auto', e.target.checked))} />{tr('Install new versions by themselves')}</label>}
    <p className="fm-p up-small">{tr('Projects, settings and media stay as they are. The version before is kept, so you can go back.')}</p></Win>
}
/** New project, new timeline, save as: all three make a project. */
function New({ E, arg, close }: P) {
  const p = E.p as Project, kind = arg?.kind || 'project', tl = kind === 'timeline', as = kind === 'as', [name, setName] = useState(tl ? E.nextTimeline() : as ? `${p.name} copy`.slice(0, 40) : ''), [aspect, setAspect] = useState(E.aspect in Object.fromEntries(ASPECTS) ? E.aspect : '16:9'), [empty, setEmpty] = useState(true), [busy, setBusy] = useState(false)
  const go = async () => { if (busy) return; setBusy(true); try { await E.make({ kind, name: name.trim(), aspect, empty }) ; close() } catch (e) { err(e); setBusy(false) } }
  return <Win title={tl ? 'Create New Timeline' : as ? 'Save Project As' : 'New Project'} close={close} size="is-s" onEnter={() => void go()} foot={<><Btn l="Cancel" on={close} /><Btn l={busy ? 'Working…' : as ? 'Save' : 'Create'} main off={busy || (as && !name.trim())} on={() => void go()} /></>}>
    <Row l={tl ? 'Timeline name' : 'Project name'}><input type="text" maxLength={40} aria-label={tr('Name')} value={name} placeholder={tr('Next free name')} onChange={(e) => setName(e.target.value)} /></Row>
    {!as && <Row l="Shape"><Pick label="Shape" v={aspect} set={setAspect} l={ASPECTS} /></Row>}
    {tl && <Row l="Contents"><Check v={empty} set={setEmpty} l="Empty timeline" />{!empty && <small>{tr('Starts with everything that is on this timeline now.')}</small>}</Row>}</Win>
}
const Sure = ({ title, text, yes, on, close }: { title: string; text: string; yes: string; on: () => void; close: () => void }) => <Win title={title} close={close} size="is-s" foot={<><Btn l="Cancel" on={close} /><Btn l={yes} main first on={() => { close(); on() }} /></>}><p className="fm-p">{tr(text)}</p></Win>

function Speed({ E, close }: P) {
  const l = all(E.p).filter((i) => E.chosen(true).has(i.x.id) && i.kind === 'clip'), one = l[0], [sp, setSp] = useState(Math.round((one?.x.speed || 1) * 100)), [keep, setKeep] = useState(false), ok = sp >= 25 && sp <= 400
  const go = () => { if (!ok || !l.length) return; E.speed(new Set(l.map((i) => i.x.id)), sp / 100, keep); close() }
  return <Win title="Change Clip Speed" close={close} size="is-s" onEnter={go} foot={<><Btn l="Cancel" on={close} /><Btn l="Change" main off={!ok} on={go} /></>}>
    <Row l="Speed"><Num label="Speed" v={sp} set={setSp} min={25} max={400} u="%" />{!ok && <small className="is-bad">{tr('From 25% to 400%.')}</small>}</Row>
    <Row l="Quick values"><Pick tight label="Quick values" v={sp} set={setSp} l={[[25, '25%'], [50, '50%'], [100, '100%'], [150, '150%'], [200, '200%'], [400, '400%']]} /></Row>
    <Row l="Length"><Check v={keep} set={setKeep} l="Keep the length on the timeline" /><small>{keep ? tr('The clip shows more or less of its file.') : one && ok ? `${tr('New length')}: ${tc((one.end - one.start) * one.x.speed / (sp / 100))}` : ''}</small></Row></Win>
}
function Duration({ E, close }: P) {
  const i = E.pickAny(), [v, setV] = useState(i ? tc(lenOf(i.kind, i.x)) : ''), s = E.secs(v), go = () => { if (!i || !s) return; const r = E.setLen(i.x.id, s); if (typeof r === 'string') return toast(r, false); close() }
  return <Win title="Change Clip Duration" close={close} size="is-s" onEnter={go} foot={<><Btn l="Cancel" on={close} /><Btn l="Change" main off={!s} on={go} /></>}><Row l="Duration" note="Hours:minutes:seconds:frames, or seconds like 2.5"><input type="text" className="is-tc" aria-label={tr('Duration')} value={v} onChange={(e) => setV(e.target.value)} /></Row></Win>
}
/** A new shape for the film; every clip is moved so its subject stays in the picture. */
function Reframe({ E, close }: P) {
  const SH: [string, number, number, string][] = [['9:16', 1080, 1920, 'TikTok, Reels, Shorts'], ['1:1', 1080, 1080, 'Square post'], ['4:5', 1080, 1350, 'Feed post'], ['16:9', 1920, 1080, 'YouTube, TV']], [k, setK] = useState(E.aspect === '9:16' ? '1:1' : '9:16'), n = E.p.clips.length
  const go = () => { const s = SH.find((x) => x[0] === k)!; close(); E.commit({ ...E.pRef.current, w: s[1], h: s[2] }); setTimeout(() => void E.saveNow().then(() => E.runAi('reframe', {})).catch(err), 60) }
  return <Win title="Smart Reframe" close={close} size="is-s" onEnter={() => n && go()} foot={<><Btn l="Cancel" on={close} /><Btn l="Reframe" main off={!n} on={go} /></>}>
    <div className="fm-shapes" role="radiogroup" aria-label={tr('Shape')}>{SH.map(([s, w, h, l]) => <button key={s} type="button" role="radio" aria-checked={k === s} onClick={() => setK(s)}><i style={{ width: 34 * Math.min(1, w / h), height: 34 * Math.min(1, h / w) }} /><b>{s}</b><small>{tr(l)}</small></button>)}</div>
    <p className="fm-p">{tr(n ? 'The AI on this PC looks at every clip and keeps the person or subject in the picture. Undo brings the old shape back.' : 'Add a clip to the timeline first.')}</p></Win>
}
function GoTime({ E, close }: P) {
  const [v, setV] = useState(tc(E.tRef.current)), s = E.secs(v), go = () => { if (s === null) return; E.seek(s); close() }
  return <Win title="Go to Timecode" close={close} size="is-s" onEnter={go} foot={<><Btn l="Cancel" on={close} /><Btn l="Go" main off={s === null} on={go} /></>}><Row l="Timecode" note="Hours:minutes:seconds:frames, or seconds like 2.5"><input type="text" className="is-tc" aria-label={tr('Timecode')} value={v} onChange={(e) => setV(e.target.value)} /></Row></Win>
}
function Marker({ E, arg, close }: P) {
  const p = E.p as Project, m0 = (p.marks || []).find((m) => m.id === arg), [m, setM] = useState<any>(m0 || {}), [at, setAt] = useState(tc(m0?.t || 0)), [len, setLen] = useState(m0?.dur ? tc(m0.dur) : '')
  if (!m0) return null
  const go = () => { const t = E.secs(at), d = len.trim() ? E.secs(len) : 0; if (t === null || d === null) return toast('Write times like 00:00:05:00, or seconds like 2.5.', false); E.commit({ ...E.pRef.current, marks: (E.pRef.current.marks || []).map((x: any) => (x.id === m.id ? { ...m, name: m.name.trim() || m0.name, t: Math.min(t, total(p)), dur: d || undefined } : x)).sort((a: any, b: any) => a.t - b.t) }); close() }
  return <Win title="Marker" close={close} size="is-s" onEnter={go} foot={<><Btn l="Delete Marker" on={() => { E.commit({ ...E.pRef.current, marks: E.pRef.current.marks.filter((x: any) => x.id !== m.id) }); close() }} /><span className="flex-1" /><Btn l="Cancel" on={close} /><Btn l="Save" main on={go} /></>}>
    <Row l="Name"><input type="text" maxLength={60} aria-label={tr('Name')} value={m.name} onChange={(e) => setM({ ...m, name: e.target.value })} /></Row>
    <Row l="Color"><div className="fm-dots">{MARK_COLORS.map(([c, n]) => <button key={c} type="button" aria-label={n} title={n} aria-pressed={m.color === c} style={{ background: c }} onClick={() => setM({ ...m, color: c })} />)}</div></Row>
    <Row l="Time"><input type="text" className="is-tc" aria-label={tr('Time')} value={at} onChange={(e) => setAt(e.target.value)} /></Row><Row l="Duration"><input type="text" className="is-tc" aria-label={tr('Duration')} placeholder="00:00:00:00" value={len} onChange={(e) => setLen(e.target.value)} /></Row>
    <Row l="Note" wide><textarea rows={3} maxLength={300} aria-label={tr('Note')} value={m.note || ''} onChange={(e) => setM({ ...m, note: e.target.value })} /></Row></Win>
}
function Attributes({ E, close }: P) {
  const names = E.attrGroups as string[], [on, setOn] = useState<Set<string>>(new Set(names)), [every, setEvery] = useState(false), n = E.chosen(true).size
  const go = () => { E.pasteLook([...on], every); close() }
  return <Win title="Paste Attributes" close={close} size="is-s" onEnter={go} foot={<><Btn l={on.size === names.length ? 'Choose none' : 'Choose all'} on={() => setOn(new Set(on.size === names.length ? [] : names))} /><span className="flex-1" /><Btn l="Cancel" on={close} /><Btn l="Apply" main off={!on.size || (!n && !every)} on={go} /></>}>
    <div className="fm-checks">{names.map((g) => <Check key={g} l={g} v={on.has(g)} set={(v) => { const s = new Set(on); if (v) s.add(g); else s.delete(g); setOn(s) }} />)}</div>
    <Row l="Apply to"><Pick label="Apply to" v={every ? 'all' : 'sel'} set={(k) => setEvery(k === 'all')} l={[['sel', 'Selected clips'], ['all', 'Every clip']]} />{!n && !every && <small className="is-bad">{tr('Select the clips to change first.')}</small>}</Row></Win>
}
function Norm({ E, close }: P) {
  const { std, lufs, tp } = E.set, [to, setTo] = useState<number>(lufs ?? -14), [peak, setPeak] = useState<number>(tp ?? -1), [who, setWho] = useState(E.heard() ? 'sel' : 'all')
  const go = () => { close(); void E.normalize(who, to, peak) }
  return <Win title="Normalize Audio Levels" close={close} size="is-s" onEnter={go} foot={<><Btn l="Cancel" on={close} /><Btn l="Normalize" main off={!Number.isFinite(to) || !Number.isFinite(peak)} on={go} /></>}>
    <Row l="Clips"><Pick label="Clips" v={who} set={setWho} l={[...(E.heard() ? [['sel', 'Selected']] as [string, string][] : []), ['all', 'Every clip and sound']]} /></Row>
    <Row l="Target loudness" note={`${tr('From Project Settings')}: ${std}`}><Num label="Target loudness" v={to} set={setTo} min={-40} max={-5} step={0.5} u="LUFS" /></Row><Row l="Highest peak"><Num label="Highest peak" v={peak} set={setPeak} min={-9} max={0} step={0.1} u="dBTP" /></Row></Win>
}
function Fades({ E, close }: P) {
  const [a, setA] = useState(0.2), [b, setB] = useState(0.2), [who, setWho] = useState('all'), ok = a >= 0 && b >= 0 && a <= 10 && b <= 10, go = () => { if (!ok) return; if (E.fades(who, a, b)) close() }
  return <Win title="Batch Fade Settings" close={close} size="is-s" onEnter={go} foot={<><Btn l="Remove fades" on={() => { if (E.fades(who, 0, 0)) close() }} /><span className="flex-1" /><Btn l="Cancel" on={close} /><Btn l="Apply" main off={!ok} on={go} /></>}>
    <Row l="Apply to"><Pick label="Apply to" v={who} set={setWho} l={[['all', 'Everything'], ['clips', 'Video sound'], ['audio', 'Audio tracks'], ...(E.chosen().size ? [['sel', 'Selected']] as [string, string][] : [])]} /></Row>
    <Row l="Fade in"><Num label="Fade in" v={a} set={setA} min={0} max={10} step={0.1} u="s" /></Row><Row l="Fade out"><Num label="Fade out" v={b} set={setB} min={0} max={10} step={0.1} u="s" /></Row></Win>
}
function Subs({ E, close }: P) {
  const s = E.set, [chars, setChars] = useState<number>(s.subchars), [lines, setLines] = useState<number>(s.sublines), [lang, setLang] = useState<string>(s.trlang), [src, setSrc] = useState(''), have = E.p.texts.some((x: any) => x.cap)
  const go = () => { close(); E.setPs({ subchars: chars, sublines: lines, trlang: lang }); E.runAi('captions', { style: 'plain', lang: lang === 'auto' ? '' : lang, limits: true, ...(src ? { source: src } : {}) }) }
  return <Win title="Create Subtitles from Audio" close={close} size="is-s" onEnter={go} foot={<><Btn l="Subtitle style…" on={() => { close(); E.ask('pset', 'subs') }} /><span className="flex-1" /><Btn l="Cancel" on={close} /><Btn l="Create" main off={!(chars >= 12)} on={go} /></>}>
    <Row l="Language"><select aria-label={tr('Language')} value={lang} onChange={(e) => setLang(e.target.value)}>{spoken('Detect').map(([k, l]) => <option key={k} value={k}>{tr(l)}</option>)}</select></Row>
    <Row l="Listen to"><select aria-label={tr('Listen to')} value={src} onChange={(e) => setSrc(e.target.value)}>{[['', 'Automatic'], ['video', 'Video sound'], ['tracks', 'Audio tracks'], ['all', 'Everything']].map(([k, l]) => <option key={k} value={k}>{tr(l)}</option>)}</select></Row>
    <Row l="Characters per line"><Num label="Characters per line" v={chars} set={setChars} min={12} max={80} /></Row><Row l="Lines"><Pick label="Lines" v={lines} set={setLines} l={[[1, 'Single'], [2, 'Double']]} /></Row>
    {have && <p className="fm-p">{tr('The subtitles that are there now are replaced.')}</p>}</Win>
}
function Bounce({ E, close }: P) {
  const keys = E.soundTracks() as [string, string][], [k, setK] = useState('main'), [mute, setMute] = useState(false), [part, setPart] = useState('all'), io = E.io(), go = () => { close(); void E.bounce(k, part === 'io' && io ? io : null, mute) }
  return <Win title="Bounce Mix to Track" close={close} size="is-s" onEnter={go} foot={<><Btn l="Cancel" on={close} /><Btn l="Bounce" main on={go} /></>}>
    <Row l="Source"><select aria-label={tr('Source')} value={k} onChange={(e) => setK(e.target.value)}><option value="main">{tr('Main mix')}</option>{keys.map(([a, l]) => <option key={a} value={a}>{l}</option>)}</select></Row>
    {io && <Row l="Range"><Pick label="Range" v={part} set={setPart} l={[['all', 'Whole timeline'], ['io', 'In to Out']]} /></Row>}
    <Row l="After it"><Check v={mute} set={setMute} l="Mute the tracks it was made from" /><small>{tr('The new sound goes on its own track, with every effect and fader in it.')}</small></Row></Win>
}
function Burn({ E, close }: P) {
  const PL: [string, string][] = [['tl', 'Top left'], ['tc', 'Top'], ['tr', 'Top right'], ['bl', 'Bottom left'], ['bc', 'Bottom'], ['br', 'Bottom right']], KS: [string, string][] = [['tc', 'Timecode'], ['clip', 'Clip name'], ['name', 'Project name'], ['date', 'Date'], ['text', 'Custom text']]
  const l = (E.p.burn || []) as any[], put = (n: any[]) => E.commit({ ...E.pRef.current, burn: n })
  return <Win title="Data Burn-In" close={close} size="is-s" foot={<Btn l="Done" main on={close} />}><p className="fm-p">{tr('Shown over the viewer only. To write it into the exported picture, press “Same as the viewer” under Data Burn-In in the File tab of the Deliver page.')}</p>
    <div className="fm-burn">{KS.map(([k, n]) => { const x = l.find((y) => y.k === k); return <div key={k}><Check l={n} v={!!x} set={(v) => put(v ? [...l, { k, at: k === 'tc' ? 'bc' : k === 'clip' ? 'bl' : k === 'name' ? 'tl' : k === 'date' ? 'tr' : 'tc', ...(k === 'text' ? { t: 'DRAFT' } : {}) }] : l.filter((y) => y.k !== k))} />
      <select aria-label={`${tr(n)}: ${tr('Position')}`} disabled={!x} value={x?.at || 'bc'} onChange={(e) => put(l.map((y) => (y.k === k ? { ...y, at: e.target.value } : y)))}>{PL.map(([a, b]) => <option key={a} value={a}>{tr(b)}</option>)}</select>
      {k === 'text' && x && <input type="text" maxLength={80} aria-label={tr(n)} defaultValue={x.t} onBlur={(e) => put(l.map((y) => (y.k === k ? { ...y, t: e.target.value } : y)))} />}</div> })}</div></Win>
}
function Tracks({ E, close }: P) {
  const p = E.p as Project, F = E.flags, rows = E.trackRows() as [string, number, string][], set = (l: any, r: number, x: any) => E.setFlags(setRowFlags(E.flags, l, r, x))
  const T = ({ l, r, k, n }: { l: string; r: number; k: 'lock' | 'mute' | 'hide'; n: string }) => { const f: any = rowFlags(F, l as any, r), no = (k === 'mute' && l === 'T') || (k === 'hide' && l === 'A'); return <td>{no ? <span className="fm-no">–</span> : <button type="button" className="fm-tog" aria-pressed={!!f[k]} aria-label={`${tr(n)}: ${l}${r + 1}`} onClick={() => set(l, r, { [k]: !f[k] })}>{tr(f[k] ? 'On' : 'Off')}</button>}</td> }
  return <Win title="Track Management" close={close} foot={<><Btn l="Remove Empty Tracks" on={() => E.cleanTracks()} /><span className="flex-1" /><Btn l="Done" main on={close} /></>}>
    <table className="fm-table"><thead><tr>{['Track', 'Name', 'Color', 'Lock', 'Mute', 'Hide', 'Items'].map((x) => <th key={x}>{tr(x)}</th>)}</tr></thead><tbody>{rows.map(([l, r, n]) => { const f: any = rowFlags(F, l as any, r); return <tr key={l + r}><td>{l}{r + 1} <small>{tr(n)}</small></td>
      <td><input type="text" maxLength={24} key={f.name} defaultValue={f.name} placeholder={`${l}${r + 1}`} aria-label={`${tr('Name')} ${l}${r + 1}`} onBlur={(e) => e.target.value.trim() !== (f.name || '') && set(l, r, { name: e.target.value.trim() })} /></td>
      <td><input type="color" aria-label={`${tr('Color')} ${l}${r + 1}`} value={/^#[0-9a-f]{6}$/i.test(f.color || '') ? f.color : '#5b6070'} onChange={(e) => set(l, r, { color: e.target.value })} /></td>
      <T l={l} r={r} k="lock" n="Lock" /><T l={l} r={r} k="mute" n="Mute" /><T l={l} r={r} k="hide" n="Hide" /><td>{l === 'V' ? p.clips.length : all(p).filter((i) => ({ text: 'T', overlay: 'O', adjust: 'O', clip: 'V', audio: 'A' }[i.kind]) === l && i.row === r).length}</td></tr> })}</tbody></table>
    <p className="fm-p">{tr('A new track appears by itself when you drag an item below or above the last one.')}</p></Win>
}
function Buses({ E, arg, close }: P) {
  const p = E.p as Project, mix = p.mix || {}, buses = mix.b || [], [tab, setTab] = useState(arg || 'format'), put = (m: any) => E.commit({ ...E.pRef.current, mix: { ...E.pRef.current.mix, ...m } }), rows = E.soundTracks() as [string, string][], strips = (mix.s || {}) as any, one = (k: string, x: any) => put({ s: { ...strips, [k]: { ...strips[k], ...x } } })
  const add = () => { const id = ['B1', 'B2', 'B3', 'B4', 'B5', 'B6'].find((x) => !buses.some((b: any) => b.id === x)); if (!id) return toast('The mixer holds up to six buses.', false); put({ b: [...buses, { id, name: 'Bus ' + id[1] }] }) }
  const drop = (id: string) => { const s = Object.fromEntries(Object.entries(strips).filter(([k]) => k !== id).map(([k, x]: any) => { const snd = { ...x.snd }; delete snd[id]; return [k, { ...x, out: x.out === id ? undefined : x.out, snd: Object.keys(snd).length ? snd : undefined }] })); put({ s, b: buses.filter((b: any) => b.id !== id) }) }
  return <Win title="Buses" close={close} foot={<Btn l="Done" main on={close} />} side={<nav className="fm-side" aria-label={tr('Buses')}>{[['format', 'Bus Format'], ['assign', 'Bus Assign'], ['link', 'Link Group']].map(([k, l]) => <button key={k} aria-current={tab === k ? 'page' : undefined} onClick={() => setTab(k)}>{tr(l)}</button>)}</nav>}>
    {tab === 'format' ? <><table className="fm-table"><thead><tr>{['Bus', 'Name', 'Tracks going in', ''].map((x, i) => <th key={i}>{x && tr(x)}</th>)}</tr></thead><tbody><tr><td>{tr('Main')}</td><td>{tr('Main mix')}</td><td>{rows.filter(([k]) => !strips[k]?.out).length}</td><td /></tr>{buses.map((b: any) => <tr key={b.id}><td>{b.id}</td><td><input type="text" maxLength={24} aria-label={`${tr('Name')} ${b.id}`} defaultValue={b.name} onBlur={(e) => put({ b: buses.map((x: any) => (x.id === b.id ? { ...x, name: e.target.value.trim() || b.name } : x)) })} /></td><td>{rows.filter(([k]) => strips[k]?.out === b.id).length}</td><td><button type="button" className="nle-icon" aria-label={`${tr('Delete')} ${b.name}`} title={tr('Delete')} onClick={() => drop(b.id)}><Trash2 size={14} /></button></td></tr>)}</tbody></table><button type="button" className="fm-btn" onClick={add}><Plus size={14} />{tr('Add Bus')}</button></>
      : tab === 'assign' ? <table className="fm-table"><thead><tr><th>{tr('Track')}</th><th>{tr('Goes to')}</th>{buses.map((b: any) => <th key={b.id}>{tr('Copy to')} {b.name}</th>)}</tr></thead><tbody>{rows.map(([k, l]) => <tr key={k}><td>{l}</td><td><select aria-label={`${tr('Goes to')}: ${l}`} value={strips[k]?.out || ''} onChange={(e) => one(k, { out: e.target.value || undefined })}><option value="">{tr('Main')}</option>{buses.map((b: any) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></td>
        {buses.map((b: any) => <td key={b.id}><Check l="" v={strips[k]?.snd?.[b.id] !== undefined} set={(v) => { const snd = { ...strips[k]?.snd }; if (v) snd[b.id] = 0; else delete snd[b.id]; one(k, { snd: Object.keys(snd).length ? snd : undefined }) }} /></td>)}</tr>)}</tbody></table>
        : <><p className="fm-p">{tr('Tracks with the same group move their faders, mute and solo together in the mixer.')}</p><table className="fm-table"><thead><tr><th>{tr('Track')}</th><th>{tr('Group')}</th></tr></thead><tbody>{rows.map(([k, l]) => <tr key={k}><td>{l}</td><td><Pick label={l} v={strips[k]?.lg || 0} set={(v) => one(k, { lg: v || undefined })} l={[[0, 'None'], [1, 'A'], [2, 'B'], [3, 'C'], [4, 'D']]} /></td></tr>)}</tbody></table></>}</Win>
}
function Layout({ E, close }: P) {
  const l = layouts(), [n, setN] = useState(`Layout ${l.length + 1}`), go = () => { const name = n.trim(); if (!name) return; void saveLayouts([...l.filter((x) => x.name !== name), { name, v: E.layoutNow() }]); toast('Layout saved'); close() }
  return <Win title="Save Layout as Preset" close={close} size="is-s" onEnter={go} foot={<><Btn l="Cancel" on={close} /><Btn l="Save" main off={!n.trim()} on={go} /></>}><Row l="Name"><input type="text" maxLength={40} aria-label={tr('Name')} value={n} onChange={(e) => setN(e.target.value)} /></Row></Win>
}
/** Every command with its place and its key: the manual, and a search over it. */
function Manual({ E, arg, close }: P) {
  const [q, setQ] = useState(''), rows = useMemo(() => flat(E.menus() as Menu[]).filter((r) => !r.item.raw), []), s = q.trim().toLowerCase(), hit = rows.filter((r) => !s || [...r.path, r.item.l].some((x) => x.toLowerCase().includes(s) || tr(x).toLowerCase().includes(s))), by = new Map<string, typeof rows>(); for (const r of hit) by.set(r.path[0], [...(by.get(r.path[0]) || []), r])
  return <Win title={arg === 'search' ? 'Search Every Command' : 'Reference Manual'} close={close} size="is-l"><label className="fm-search"><Search size={15} /><input type="text" aria-label={tr('Search')} placeholder={tr('Search every command')} value={q} onChange={(e) => setQ(e.target.value)} /><small>{hit.length}</small></label>
    <div className="fm-man">{[...by].map(([m, l]) => <section key={m}><h4>{tr(m)}</h4>{l.map((r, i) => <button key={i} type="button" aria-disabled={r.item.off || undefined} title={r.item.off ? tr(r.item.why || '') : undefined} onClick={() => { if (r.item.off) return toast(tr(r.item.why || 'This needs something to be selected first.'), false); close(); setTimeout(() => r.item.run?.(), 30) }}><span>{[...r.path.slice(1), r.item.l].map(tr).join('  ›  ')}</span>{r.item.id && <kbd>{E.keyOf(r.item.id)}</kbd>}</button>)}</section>)}{!hit.length && <p className="fm-p">{tr('Nothing found.')}</p>}</div></Win>
}
function Manager({ E, close }: P) {
  const [l, setL] = useState<any[] | null>(null), [q, setQ] = useState(''), s = q.trim().toLowerCase(), load = () => api<any>('/api/video/studio/projects').then((r) => setL(r.projects)).catch((e) => { err(e); setL([]) })
  useEffect(() => { void load() }, [])
  const list = (l || []).filter((x) => !s || x.name.toLowerCase().includes(s))
  return <Win title="Project Manager" close={close} size="is-l" foot={<><Btn l="New Project" on={() => { close(); E.ask('new', { kind: 'project' }) }} /><span className="flex-1" /><Btn l="Close" main on={close} /></>}><label className="fm-search"><Search size={15} /><input type="text" aria-label={tr('Search projects')} placeholder={tr('Search projects')} value={q} onChange={(e) => setQ(e.target.value)} />{l && <small>{list.length}</small>}</label>
    {!l ? <p className="fm-p">{tr('Loading…')}</p> : <div className="fm-pm">{list.map((x) => <div key={x.id} aria-current={x.id === E.pid || undefined}><button type="button" onClick={() => { close(); if (x.id !== E.pid) void E.open(x.id) }}><b>{x.name}</b><small>{x.w} × {x.h} · {x.fps || 30} fps · {tc(x.duration ?? x.dur ?? 0).slice(0, 8)}{x.id === E.pid ? ` · ${tr('Open now')}` : ''}</small></button>
      <button type="button" className="nle-icon" title={tr('Duplicate')} aria-label={`${tr('Duplicate')} ${x.name}`} onClick={() => E.clone(x.id).then(load).catch(err)}><Copy size={14} /></button><button type="button" className="nle-icon" disabled={x.id === E.pid} title={tr('Move to the trash (kept 30 days)')} aria-label={`${tr('Move to the trash')} ${x.name}`} onClick={() => post(`/api/video/studio/projects/${x.id}/trash`, {}).then(() => { toast(`"${x.name}" is in the trash for 30 days`); void load() }).catch(err)}><Trash2 size={14} /></button></div>)}{!list.length && <p className="fm-p">{tr('Nothing found.')}</p>}</div>}</Win>
}
/** Text commands: every menu line, every shortcut action, and a few with a value. */
/** What was typed and answered, and the line to type in: the same in the window and in the panel that floats. */
export function ConsoleBody({ E, arg, bar }: { E: any; arg?: any; bar?: (clear: () => void) => React.ReactNode }) {
  const [v, setV] = useState(''), [log, setLog] = useState<[string, string][]>(() => E.log), end = useRef<HTMLDivElement>(null), at = useRef(-1), say = (k: string, t: string) => { E.log.push([k, t]); if (E.log.length > 200) E.log.shift(); setLog([...E.log]) }
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [log])
  const go = async (x: string) => { const c = x.trim(); if (!c) return; say('in', c); setV(''); at.current = -1; say('out', await E.command(c)) }
  useEffect(() => { if (arg) void (async () => { for (const c of arg as string[]) { say('in', c); const r = await E.command(c); say('out', r); if (/^Error/.test(r)) break; await new Promise((ok) => setTimeout(ok, 60)) } })() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const past = log.filter((x) => x[0] === 'in').map((x) => x[1]).reverse()
  return <><div className="fm-log" role="log">{!log.length && <p>{tr('Type help to see every command.')}</p>}{log.map(([k, t], i) => <pre key={i} data-k={k}>{k === 'in' ? '> ' : ''}{t}</pre>)}<div ref={end} /></div>
    <input type="text" className="fm-cmd" spellCheck={false} aria-label={tr('Command')} placeholder="split" value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void go(v) } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); at.current = Math.max(-1, Math.min(past.length - 1, at.current + (e.key === 'ArrowUp' ? 1 : -1))); setV(past[at.current] || '') } }} />{bar?.(() => { E.log.length = 0; setLog([]) })}</>
}
function Console({ E, arg, close }: P) {
  const n = useRef<() => void>(() => {})
  return <Win title="Console" close={close} foot={<><Btn l="Clear" on={() => n.current()} /><span className="flex-1" /><Btn l="Close" on={close} /></>}><ConsoleBody E={E} arg={arg} bar={(clear) => { n.current = clear; return null }} /></Win>
}
export const transitionNames = () => TRANS.filter(([k]) => k !== 'none')
export { uid }

const MAP: Record<string, (x: P) => React.ReactNode> = { pset: ProjectSettings, prefs: Preferences, about: About, update: Update, new: New, speed: Speed, clipDur: Duration, reframe: Reframe, goTime: GoTime, marker: Marker, attrs: Attributes, norm: Norm, fades: Fades, subs: Subs, bounce: Bounce, burn: Burn, tracks: Tracks, buses: Buses, layout: Layout, manual: Manual, pm: Manager, console: Console, quick: QuickExport }
export default function Dialogs({ d, E, close }: { d: Ask; E: any; close: () => void }) {
  if (d.k === 'revert') return <Sure title="Revert to Last Saved" text="Every change since you opened this project is taken back. Undo brings the changes again." yes="Revert" on={E.revert} close={close} />
  if (d.k === 'inplace') { const c = E.pickClip(); return <Sure title="Render in Place" text="The clip is rendered with its effects into a new video and put in the same place. Decompose in Place brings the original back." yes="Render" on={() => c && E.compound(c, 1)} close={close} /> }
  if (d.k === 'dropcache') return <Sure title="Delete Render Cache" text="Kept frames and proxies of this project are deleted. They are made again when they are needed; your videos are not touched." yes="Delete" on={E.dropCache} close={close} />
  if (KITS.includes(d.k)) return <Kit key={d.k + JSON.stringify(d.arg ?? '')} k={d.k} E={E} arg={d.arg} close={close} />
  if (PRODS.includes(d.k)) return <Prod key={d.k + String(d.arg ?? '')} k={d.k} E={E} arg={d.arg} close={close} />
  const C = MAP[d.k]; return C ? <C key={d.k + String(d.arg?.kind || '')} E={E} arg={d.arg} close={close} /> : null
}
export const itemOf = find
