/** Work that goes on without anyone: every shape at once, a film for each row of a table, folders that are watched, and what happens after an export. */
import './kit.css'
import { useEffect, useMemo, useRef, useState } from 'react'
import { api, toast } from '../../api'
import { starts, total, uid } from '../../Editor'
import { fit, fresh, jobsOf, type Job, shapeOf, SHAPES, sizeOf } from '../deliver/jobs'
import { doQueue, useQueue } from '../deliver/queue'
import type { Clip, Media, Project } from '../host'
import { tr } from '../menu/i18n'
import { FolderPick } from '../menu/Settings'
import { Btn, Check, Pick, Row, Win } from '../menu/Win'
import { Drop, Empty, Sel, Text, thumb, type P } from '../prod/ui'
import { filled, fileNamed, holes, type Fill } from './bulk'
import { type Lut, LutChoices } from '../lutpics'
import { ask, pickText, table } from './data'
import { filmAt } from './ui'
import { useKept } from './store'

/** The settings of the Deliver page for this film, or the standard ones. */
const jobNow = (p: Project): Job => { const c = (p as any).dlv?.cur; return fit({ ...fresh(p), ...(c || {}), on: true }) }
async function send(E: any, jobs: Partial<Job>[], go: boolean, close?: () => void) {
  await E.saveNow(); const had = new Set<string>(((await api<any>(`/api/video/studio/projects/${E.pid}/rq`).catch(() => ({ queue: [] }))).queue as any[]).map((x) => x.id))
  for (let i = 0; i < jobs.length; i += 100) if (!(await doQueue(E.pid, 'add', { jobs: jobs.slice(i, i + 100) }))) return
  if (go) { const ids = ((await api<any>(`/api/video/studio/projects/${E.pid}/rq`)).queue as any[]).filter((x) => !had.has(x.id)).map((x) => x.id); if (!(await doQueue(E.pid, 'start', { ids }))) return }
  toast(`${jobs.length} ${tr(jobs.length === 1 ? 'job added to the Render Queue' : 'jobs added to the Render Queue')}`); close?.()
}

// ── every shape at once ──
const USE: Record<string, string> = { '16:9': 'YouTube', '9:16': 'Reels, Shorts, TikTok', '1:1': 'Feed', '4:5': 'Instagram' }
function Shape({ E, k, on, set, t }: { E: any; k: string; on: boolean; set: () => void; t: number }) {
  const box = useRef<HTMLCanvasElement>(null), [a, b] = k.split(':').map(Number), p = E.p as Project
  useEffect(() => { let ok = true; const w = Math.round((a / Math.max(a, b)) * 300); void filmAt({ ...p, w: a * 120, h: b * 120 } as Project, E.media, t, w).then((c) => { const g = box.current; if (!ok || !g) return; g.width = c.width; g.height = c.height; g.getContext('2d')!.drawImage(c, 0, 0) }); return () => { ok = false } }, [p.clips, t, a, b])
  return <button type="button" role="checkbox" aria-checked={on} onClick={set}><span><canvas ref={box} style={{ aspectRatio: `${a} / ${b}` }} /></span><b>{k}</b><small>{tr(USE[k] || '')}</small></button>
}
export function ShapesWin({ E, close }: P) {
  const p = E.p as Project, base = jobNow(p), own = shapeOf(...sizeOf(p, base)), [on, setOn] = useKept<string[]>('shapes', SHAPES.map(([k]) => k)), [busy, setBusy] = useState(false), t = E.tRef.current
  const jobs = useMemo(() => { const l = jobsOf(p, E.media, { ...base, shapes: on }, total(p)); return on.includes(own) || !own ? l : l.slice(jobsOf(p, E.media, { ...base, shapes: [] }, total(p)).length) }, [p, on])
  return <Win title="Every Shape at Once" size="is-l" close={close} foot={<><span className="pr-sum">{tr('Quality, sound and folder come from the Deliver page.')}</span><Btn l="Add to Queue" off={!jobs.length || busy} on={() => { setBusy(true); void send(E, jobs, false, close).finally(() => setBusy(false)) }} /><Btn l={`${tr('Render')} ${jobs.length} ${tr(jobs.length === 1 ? 'file' : 'files')}`} main off={!jobs.length || busy} on={() => { setBusy(true); void send(E, jobs, true, close).finally(() => setBusy(false)) }} /></>}>
    <p className="fm-p">{tr('One film, drawn again for each shape. A clip keeps the part of its picture that Position and Reframe chose.')}</p>
    <div className="kt-shapes">{SHAPES.map(([k]) => <Shape key={k} E={E} k={k} t={t} on={on.includes(k)} set={() => setOn(on.includes(k) ? on.filter((x) => x !== k) : [...on, k])} />)}</div>
  </Win>
}

// ── a film for each row ──
const src: Record<string, string> = {}  // the table stays while the editor is open
export function BulkWin({ E, close }: P) {
  const p = E.p as Project, media = E.media as Record<string, Media>, [text, setT] = useState(src[E.pid] || ''), [conf, setConf] = useKept<Record<string, any>>('bulk', {}), my = conf[E.pid] || {}, set = (c: any) => setConf({ [E.pid]: { ...my, ...c } }), [at, setAt] = useState(0), [busy, setBusy] = useState(false)
  const setText = (v: string) => { src[E.pid] = v; setT(v); setAt(0) }, { cols, rows, bad } = useMemo(() => { try { return { ...table(text), bad: '' } } catch (e: any) { return { cols: [] as string[], rows: [] as string[][], bad: String(e.message) } } }, [text])
  const names = holes(p), low = (s: string) => s.toLowerCase().replace(/[\s_-]+/g, ''), colOf = (n: string): number => { const m = my.map?.[n]; return m !== undefined ? cols.indexOf(m) : cols.findIndex((c) => low(c) === low(n)) }
  const pics = [...p.clips.map((c, i) => ({ id: c.id, media: c.media, at: starts(p)[i] })), ...p.overlays.map((o) => ({ id: o.id, media: o.media, at: o.start }))].filter((x) => media[x.media] && media[x.media].kind !== 'audio').slice(0, 40)
  const rowOf = (r: string[]): Fill & { miss: string[] } => { const miss: string[] = [], swap: Record<string, string> = {}, fill = Object.fromEntries(names.map((n) => [n, colOf(n) >= 0 ? r[colOf(n)] || '' : `{{${n}}}`])); for (const x of pics) { const c = cols.indexOf(my.pics?.[x.id] || ''), cell = c >= 0 ? r[c] || '' : ''; if (!cell) continue; const id = fileNamed(media, cell); if (id) swap[x.id] = id; else miss.push(cell) } return { fill, swap, miss } }
  const all = useMemo(() => rows.map(rowOf), [rows, p, my.map, my.pics, media]), lost = [...new Set(all.flatMap((r) => r.miss))], open = names.filter((n) => colOf(n) < 0), changes = names.length - open.length + pics.filter((x) => my.pics?.[x.id]).length, off: Record<number, boolean> = my.off || {}
  const pattern = my.name || (cols[0] ? `{{${cols[0]}}}` : ''), nameOf = (i: number) => `${pattern.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_: string, k: string) => rows[i][cols.findIndex((c) => low(c) === low(k))] || '').replace(/[<>:"/\\|?*]+/g, ' ').trim().slice(0, 80) || p.name} ${String(i + 1).padStart(rows.length > 99 ? 3 : 2, '0')}`
  const take = rows.map((_, i) => i).filter((i) => !off[i]).slice(0, 200)
  const go = async (start: boolean) => { setBusy(true); const base = jobNow(p), l = take.flatMap((i) => jobsOf(p, media, { ...base, name: nameOf(i) }, total(p)).map((j) => ({ ...j, fill: all[i].fill, swap: all[i].swap }) as any)); await send(E, l, start, close); setBusy(false) }
  const put = (c: string) => { const q = E.pRef.current as Project, id = uid(), n = q.texts.filter((x) => /\{\{/.test(x.text)).length; E.commit({ ...q, texts: [...q.texts, { id, text: `{{${c}}}`, start: 0, dur: Math.max(1, total(q) || 5), x: 0.5, y: Math.min(0.9, 0.3 + n * 0.14), size: 84, color: '#ffffff', bg: '', font: 'sans', anim: 'none', stroke: false } as any] }) }
  const bring = async () => { const f = await pickText('.csv,.tsv,.json,.txt'); if (f) setText(f.text) }
  return <Win title="Films from a Table" size="is-xl" close={close} foot={<><span className="pr-sum">{!rows.length ? '' : lost.length ? `${tr('Not in the Media Pool')}: ${lost.slice(0, 3).join(', ')}${lost.length > 3 ? ` +${lost.length - 3}` : ''}` : !changes ? tr('Nothing in the film changes yet. Add a column to it.') : rows.length > 200 ? tr('The first 200 chosen rows are used.') : ''}</span>
    <Btn l="Put This Row in the Film" off={!rows[at] || !changes} on={() => { E.commit(filled(p, all[at], media)); toast(tr('The row is in the film. Undo brings the template back.')); close() }} /><Btn l="Add to Queue" off={!take.length || !changes || busy} on={() => void go(false)} /><Btn l={`${tr('Render')} ${take.length} ${tr(take.length === 1 ? 'film' : 'films')}`} main off={!take.length || !changes || busy} on={() => void go(true)} /></>}>
    <div className="kt-two is-bulk"><div>
      <div className="kt-bulk-h"><Btn l="Open CSV or JSON..." main={!rows.length} on={() => void bring()} />{!!rows.length && <Btn l="Clear" on={() => setText('')} />}<span>{rows.length ? `${rows.length} ${tr(rows.length === 1 ? 'row' : 'rows')}, ${cols.length} ${tr('columns')}` : tr('or paste a table below')}</span></div>
      {!rows.length ? <textarea aria-label={tr('Table')} spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} placeholder={'name,price,photo\nBlue mug,$12,mug.jpg\nRed cup,$9,cup.jpg'} /> : <div className="kt-grid scroll-thin"><table><thead><tr><th /><th>#</th>{cols.map((c) => <th key={c}>{c}</th>)}</tr></thead><tbody>{rows.slice(0, 300).map((r, i) => <tr key={i} aria-selected={i === at} onClick={() => setAt(i)}><td><input type="checkbox" aria-label={`${tr('Use row')} ${i + 1}`} checked={!off[i]} onClick={(e) => e.stopPropagation()} onChange={(e) => { const n = { ...off }; if (e.target.checked) delete n[i]; else n[i] = true; set({ off: n }) }} /></td><td>{i + 1}</td>{cols.map((_, k) => <td key={k} data-bad={all[i].miss.includes(r[k]) || undefined}>{r[k]}</td>)}</tr>)}</tbody></table></div>}
      {bad && <p className="kt-bad">{tr(bad)}</p>}</div>
      <div className="is-form">
        <h4 className="pr-h">{tr('Words that change')}</h4>
        {names.length ? names.map((n) => <Row key={n} l={`{{${n}}}`}><Sel label={n} v={colOf(n) < 0 ? '' : cols[colOf(n)]} l={[['', 'Choose a column'], ...cols.map((c) => [c, c] as [string, string])]} set={(v) => set({ map: { ...my.map, [n]: v } })} /></Row>) : <p className="fm-p">{tr('Write a column name between double braces in any text, like {{price}}, or press a column to add it.')}</p>}
        {!!cols.length && <div className="kt-chips">{cols.filter((c) => !names.some((n) => low(n) === low(c))).map((c) => <button key={c} type="button" title={tr('Adds a text with this column')} onClick={() => put(c)}>+ {c}</button>)}</div>}
        <h4 className="pr-h">{tr('Pictures that change')}</h4>
        <div className="kt-bpics">{pics.map((x) => <div key={x.id}><img src={thumb(x.media)} alt="" /><span title={media[x.media].name}>{media[x.media].name}</span><Sel label={`${tr('Column for')} ${media[x.media].name}`} v={my.pics?.[x.id] || ''} l={[['', 'Stays the same'], ...cols.map((c) => [c, c] as [string, string])]} set={(v) => set({ pics: { ...my.pics, [x.id]: v || undefined } })} /></div>)}</div>
        <Row l="File name" note={rows[at] ? nameOf(at) : undefined}><Text label="File name" v={pattern} max={90} set={(v) => set({ name: v })} /></Row>
      </div></div>
  </Win>
}

// ── folders that are watched ──
type W1 = { id?: string; dir: string; on: boolean; project: string; sub: boolean; place: boolean; proxy: boolean; words: boolean; sync: boolean; lut: string; since?: number; got?: { name: string; at: number; bad?: string }[]; bad?: string }
export function WatchWin({ E, close }: P) {
  const [l, setL] = useState<W1[] | null>(null), [pick, setPick] = useState(false), [luts, setLuts] = useState<Lut[]>([])
  useEffect(() => { let on = true; const look = () => void ask<{ l: W1[] }>('watch').then((r) => on && r && setL(r.l)); look(); const i = setInterval(look, 4000); void api<any>('/api/video/studio/luts').then((r) => on && setLuts(r.luts || [])).catch(() => {}); return () => { on = false; clearInterval(i) } }, [])
  const save = async (n: W1[]) => { const r = await ask<{ l: W1[] }>('watchset', { l: n }); if (r) { setL(r.l); E.watching() } }, one = (i: number, c: Partial<W1>) => void save(l!.map((x, k) => (k === i ? { ...x, ...c } : x)))
  return <Win title="Watch Folders" size="is-l" close={close} foot={<><span className="pr-sum">{tr('Folders are watched while Fulato Studio runs.')}</span><Btn l="Done" main on={close} /></>}>
    {l && !l.length && !pick && <Empty>{tr('Choose a folder, such as the one your camera card or phone copies to. New files are added by themselves and prepared while you work.')}</Empty>}
    {l?.map((w, i) => <section key={w.id} className="kt-watch" data-off={!w.on || undefined}><header><Check l="" v={w.on} set={(on) => one(i, { on })} /><b title={w.dir}>{w.dir}</b><Drop l="Stop watching this folder" on={() => void save(l.filter((_, k) => k !== i))} /></header>
      <div className="kt-ticks"><Check l="Folders inside it too" v={w.sub} set={(sub) => one(i, { sub })} /><Check l="Make proxies" v={w.proxy} set={(proxy) => one(i, { proxy })} /><Check l="Write down what is said" v={w.words} set={(words) => one(i, { words })} /><Check l="Match recorder sound to cameras" v={w.sync} set={(sync) => one(i, { sync })} /><Check l="Put new files on the timeline" v={w.place} set={(place) => one(i, { place })} /></div>
      <Row l="LUT for new clips"><select aria-label={tr('LUT for new clips')} value={w.lut} onChange={(e) => one(i, { lut: e.target.value })}><option value="">{tr('None')}</option><LutChoices l={luts} /></select></Row><Row l="For"><Pick label="For" v={w.project ? 1 : 0} l={[[0, 'Whatever is open'], [1, w.project && w.project !== E.pid ? 'Another project' : 'This project']]} set={(v) => one(i, { project: v ? E.pid : '' })} /></Row>
      {w.bad ? <p className="kt-bad">{tr(w.bad)}</p> : !!w.got?.length && <p className="kt-got">{w.got.slice(-4).reverse().map((g) => <span key={g.name + g.at} data-bad={g.bad ? true : undefined} title={g.bad}>{g.name}<small>{new Date(g.at * 1000).toLocaleTimeString([], { timeStyle: 'short' })}</small></span>)}</p>}</section>)}
    {pick ? <div className="dv-pick"><FolderPick at="" close={() => setPick(false)} done={(dir) => { setPick(false); void save([...(l || []), { dir, on: true, project: '', sub: false, place: false, proxy: true, words: false, sync: false, lut: '' }]) }} /></div> : l && l.length < 10 && <div className="kt-foot"><Btn l="Add a Folder..." main={!l.length} on={() => setPick(true)} /></div>}
  </Win>
}
type New = { media: any; name: string; dir: string; project: string; place: boolean; lut: string; pair?: { video: string; audio: string; off: number } }
/** New files of watched folders: into the pool, and onto the timeline when that was asked for. */
function arrive(E: any, l: New[]) {
  const mine = l.filter((x) => !x.project || x.project === E.pid); if (!mine.length) return
  const add = Object.fromEntries(mine.map(({ media: { id, ...m } }) => [id, m])); E.setMedia((o: any) => ({ ...o, ...add })); const media = { ...E.media, ...add } as Record<string, Media>
  const lay = mine.filter((x) => x.place); let q = E.pRef.current as Project
  for (const x of lay) {
    const id = x.media.id, m = media[id], snd = x.pair && media[x.pair.audio] ? x.pair : null
    if (m.kind !== 'audio') { const c = { id: uid(), media: id, in: 0, out: m.kind === 'image' ? 3 : m.duration, speed: 1, volume: 1, fit: 'cover', ...(x.lut ? { lut: { id: x.lut, amount: 1 } } : {}) } as any as Clip; q = { ...q, clips: [...q.clips, c] } }
    if (snd) {
      const i = q.clips.findIndex((c) => c.media === snd.video), a = media[snd.audio]; if (i < 0) continue
      const k = q.clips[i], at = snd.off + k.in, from = Math.max(0, at), end = Math.min(a.duration, at + k.out - k.in); if (end - from < 0.1) continue
      q = { ...q, clips: q.clips.map((c, n) => (n === i ? { ...c, volume: 0 } : c)), audio: [...q.audio, { id: uid(), media: snd.audio, start: +(starts(q)[i] + Math.max(0, -at)).toFixed(3), in: +from.toFixed(3), out: +end.toFixed(3), volume: 1 } as any] }
    } else if (m.kind === 'audio') q = { ...q, audio: [...q.audio, { id: uid(), media: id, start: +total(q).toFixed(3), in: 0, out: m.duration, volume: 1 } as any] }
  }
  if (lay.length) E.commit(q); toast(`${mine.length === 1 ? mine[0].name : `${mine.length} ${tr('new files')}`} · ${mine[0].dir}`)
}

// ── after an export ──
type After = { open?: boolean; copy?: string; up?: string; hook?: string; power?: string }
const HOOK = /^https?:\/\//
export function AfterWin({ E, close }: P) {
  const [a, setA] = useState<After | null>(null), [snd, setSnd] = useKept('donesound', false), [pick, setPick] = useState(false), [cloud, setCloud] = useState<boolean | null>(null), [test, setTest] = useState(''), [busy, setBusy] = useState(false)
  useEffect(() => { void ask<{ after: After }>('after').then((r) => setA(r?.after || {})); void ask<{ l: any[] }>('adapters').then((r) => setCloud(!!r?.l.find((x) => x.id === 'cloud')?.ready)) }, [])
  if (!a) return <Win title="After an Export" close={close}><Empty>{tr('Loading…')}</Empty></Win>
  const set = (c: After) => { setA({ ...a, ...c }); setTest('') }, save = async () => { setBusy(true); const r = await ask('afterset', a); setBusy(false); if (r) { toast(tr('Saved')); close() } }
  const send1 = async () => { setTest(tr('Sending…')); const r = await ask('hooktest', { url: a.hook }); setTest(r ? tr('It arrived.') : tr('It did not arrive.')) }, kind = /api\.telegram\.org/.test(a.hook || '') ? 'Telegram' : /discord(app)?\.com/.test(a.hook || '') ? 'Discord' : /hooks\.slack\.com/.test(a.hook || '') ? 'Slack' : ''
  return <Win title="After an Export" size="is-l" close={close} foot={<><span className="flex-1" /><Btn l="Cancel" on={close} /><Btn l="Save" main off={busy} on={() => void save()} /></>}>
    <div className="kt-ticks"><Check l="Play a sound when the queue is finished" v={snd} set={(v) => { setSnd(v); if (v) chime() }} /><Check l="Show the file in its folder" v={!!a.open} set={(open) => set({ open })} /></div>
    <Row l="Copy the file to"><span className="kt-line"><Text label="Copy the file to" ph="No copy" max={400} v={a.copy || ''} set={(copy) => set({ copy })} /><Btn l="Browse" on={() => setPick(!pick)} /></span></Row>{pick && <div className="dv-pick"><FolderPick at={a.copy || ''} close={() => setPick(false)} done={(copy) => { set({ copy }); setPick(false) }} /></div>}
    <Row l="Upload to" note="Google Drive, S3, FTP and others, through rclone. Write its name and a folder, as in drive:Exports."><span className="kt-line"><Text label="Upload to" ph="drive:Exports" max={300} v={a.up || ''} set={(up) => set({ up })} />{cloud === false ? <Btn l="Connect..." on={() => E.ask('links', 'cloud')} /> : cloud && <em className="kt-ready">{tr('Ready')}</em>}</span></Row>
    <Row l="Send a message to" note={kind ? undefined : 'A Discord or Slack webhook, a Telegram bot address that ends in sendMessage?chat_id=…, or any address of your own.'}><span className="kt-line"><input type="text" dir="ltr" spellCheck={false} aria-label={tr('Send a message to')} placeholder="https://" maxLength={500} value={a.hook || ''} onChange={(e) => set({ hook: e.target.value.trim() })} /><Btn l="Test" off={!HOOK.test(a.hook || '')} on={() => void send1()} /></span>{(kind || test) && <small>{[kind, test].filter(Boolean).join(': ')}</small>}</Row>
    <Row l="When all is done" note={a.power ? 'Once only, a minute after the last export. You can stop it in that minute.' : undefined}><Pick label="When all is done" v={a.power || ''} l={[['', 'Stay on'], ['sleep', 'Sleep'], ['off', 'Shut Down']]} set={(power) => set({ power })} /></Row>
  </Win>
}
/** Two soft tones. */
export function chime() { try { const c = new AudioContext(), g = c.createGain(); g.connect(c.destination); [660, 990].forEach((f, i) => { const o = c.createOscillator(), t = c.currentTime + i * 0.16, e = c.createGain(); o.frequency.value = f; e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(0.16, t + 0.02); e.gain.exponentialRampToValueAtTime(0.0008, t + 0.7); o.connect(e); e.connect(g); o.start(t); o.stop(t + 0.75) }); setTimeout(() => void c.close(), 1400) } catch { /* no sound device */ } }

/** Lives as long as the editor: hears when the queue ends, brings in new files, and shows the minute before the PC goes to sleep. */
export function AutoEar({ E, watch }: { E: any; watch: number }) {
  const q = useQueue(E.pid), was = useRef(false), [snd] = useKept('donesound', false), [pw, setPw] = useState<{ what: string; end: number } | null>(null), [, tick] = useState(0), e = useRef(E); e.current = E
  const power = async () => { const r = await ask<{ power: { what: string; secs: number } | null }>('after').catch(() => null); setPw(r?.power ? { what: r.power.what, end: Date.now() + r.power.secs * 1000 } : null) }
  useEffect(() => { if (was.current && !q.busy) { if (snd && q.l.some((j) => j.st === 'done' || j.st === 'failed')) chime(); setTimeout(() => void power(), 1200) } was.current = q.busy }, [q.busy])  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!pw) return; const i = setInterval(() => { tick((x) => x + 1); if (Date.now() > pw.end + 3000) setPw(null) }, 500); return () => clearInterval(i) }, [pw])
  useEffect(() => { let on = true, i: any; void api('/api/video/studio/kit/watch', { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } }).then((r: any) => { if (!on || !r.l?.some((w: W1) => w.on)) return; const go = async () => { try { const n = await api<{ l: New[] }>('/api/video/studio/kit/watchnew', { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } }); if (on && n.l.length) arrive(e.current, n.l) } catch { /* the engine is away for a moment */ } if (on) i = setTimeout(go, 4000) }; void go() }).catch(() => {}); return () => { on = false; clearTimeout(i) } }, [watch, E.pid])
  if (!pw) return null; const left = Math.max(0, Math.ceil((pw.end - Date.now()) / 1000))
  return <div className="nle kt-macbar is-power" role="alert"><b>{tr(pw.what === 'off' ? 'The PC shuts down in' : 'The PC goes to sleep in')} {left} s</b><button type="button" className="fm-btn is-main" onClick={() => { void ask('powerstop'); setPw(null) }}>{tr('Keep It On')}</button></div>
}
