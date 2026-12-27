/** Many videos from one: a table, where every column fills a word, a color or a picture of a scene and every row becomes a video. */
import { AlertCircle, Check, Download, Eye, FileUp, Loader2, Plus, Square, Table2, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { api, mediaUrl, post, toast } from '../api'
import { ask } from '../ConfirmDialog'
import type { Media, Project } from '../edit/model'
import type { Value } from '../Field'
import { fit, fresh } from './deliver/jobs'
import { holes } from './kit/bulk'
import { pickText, table } from './kit/data'
import { scenesReady, useScenes } from './scenes'
import { onLive } from './together'

type Fld = Value & { group: string; kind?: string }
type Col = { n: string; to: string }
type Table = { cols: Col[]; rows: string[][]; off: number[] }
type Row = { name: string; st: 'waiting' | 'running' | 'done' | 'failed' | 'stopped'; media?: string; file?: string; why?: string }
type Job = { status: 'running' | 'done' | 'stopped'; rows: Row[]; stopping?: boolean; queued?: number; why?: string }
export type VarsProps = { pid: string; p: Project; media: Record<string, Media>; setMedia: (f: (m: Record<string, Media>) => Record<string, Media>) => void; save: () => Promise<void>; show: (tab: 'media' | 'renders') => void }

const MOST = 200, says = (e: any) => String(e?.message || e), low = (s: unknown) => String(s ?? '').toLowerCase().replace(/[\s_-]+/g, '')
const short = (s: unknown) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > 26 ? t.slice(0, 25) + '…' : t }
/** Which field a column fills, going by its name. */
const guess = (n: string, fs: Fld[]): string => { const k = low(n); return !k ? '' : ['name', 'file', 'filename'].includes(k) ? '@name' : ['seconds', 'length', 'duration'].includes(k) ? 'seconds' : fs.find((f) => [f.label, f.value, f.id, f.id.split('|').pop()].some((v) => low(v) === k))?.id || '' }
const kept = (sid: string): Table | null => { try { const v = JSON.parse(localStorage.getItem('fulato.table.' + sid) || ''); return Array.isArray(v?.cols) && Array.isArray(v?.rows) ? { off: [], ...v } : null } catch { return null } }
const csv = (t: Table) => '\ufeff' + [t.cols.map((c) => c.n), ...t.rows].map((r) => r.map((c) => (/[",\n\r;\t]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\r\n')

export default function Variables(props: VarsProps) {
  const scenes = useScenes(), [sid, setSid] = useState(''), cur = scenes.find((x) => x.scene === sid) || scenes[0]
  if (!cur) return <div className="cd"><h2>Variables</h2><p className="ca-note">Make many videos from one: a table with a row for each video fills the words, colors and pictures of a scene. This film has no scene yet. Add one from Motion, start one in Code, or ask your AI app to write one.</p></div>
  return <div className="cd vr"><div className="cd-h"><select className="field" aria-label="Scene" value={cur.scene} onChange={(e) => setSid(e.target.value)}>{scenes.map((x) => <option key={x.scene} value={x.scene}>{x.name}</option>)}</select></div><Sheet key={cur.scene} {...props} sid={cur.scene} rev={cur.rev} /></div>
}

function Sheet({ sid, rev, pid, p, media, setMedia, save, show }: VarsProps & { sid: string; rev: number }) {
  const [fs, setFs] = useState<Fld[] | null>(null), [t, setT] = useState<Table | null>(() => kept(sid)), [at, setAt] = useState(0), [whole, setWhole] = useState(false), [job, setJob] = useState<Job | null>(null), [busy, setBusy] = useState(false)
  const [pic, setPic] = useState<{ row: number; src: string } | null>(null), [looking, setLooking] = useState(false), done = useRef(0), box = useRef<HTMLDivElement>(null)
  useEffect(() => { let on = true; api<{ fields: Fld[] }>(`/api/scenes/${sid}/fields`).then((r) => on && setFs(r.fields)).catch((e) => toast(says(e), false)); return () => { on = false } }, [sid, rev])
  useEffect(() => { try { if (t) localStorage.setItem('fulato.table.' + sid, JSON.stringify(t)); else localStorage.removeItem('fulato.table.' + sid) } catch { /* it stays while the editor is open */ } }, [t, sid])
  const heard = (j: Job | null) => {
    setJob(j); const n = j?.rows.filter((r) => r.media).length || 0
    if (n > done.current) void api<{ media: Record<string, Media> }>('/api/video/studio/media').then((r) => setMedia((o) => ({ ...o, ...Object.fromEntries(j!.rows.filter((x) => x.media && r.media[x.media]).map((x) => [x.media!, r.media[x.media!]])) }))).catch(() => {})
    done.current = n
  }
  useEffect(() => { const load = () => void api<{ job: Job | null }>(`/api/scenes/${sid}/films`).then((r) => heard(r.job)).catch(() => {}); load(); return onLive((m: any) => { if (m.type === 'studio_films' && m.scene === sid) heard(m.job); if (m.type === 'studio_hello') load() }) }, [sid])  // eslint-disable-line react-hooks/exhaustive-deps
  const names = useMemo(() => holes(p).map(low), [p.texts, p.clips, p.overlays])
  const groups = useMemo(() => { const g = new Map<string, Fld[]>(); for (const f of fs || []) g.set(f.group, [...(g.get(f.group) || []), f]); return [...g] }, [fs]), known = (id: string) => (fs || []).find((f) => f.id === id)
  if (!fs) return <p className="ly-wait ca-note" role="status"><Loader2 size={13} className="animate-spin" />Reading the scene</p>
  const set = (f: (t: Table) => Table) => { setT((x) => x && f(x)); setPic(null) }
  const begin = () => { const l = [...fs.filter((f) => f.group === 'Values'), ...fs.filter((f) => f.group === 'Words'), ...fs.filter((f) => f.group !== 'Values' && f.group !== 'Words')].slice(0, 4); setT({ cols: [{ n: 'Name', to: '@name' }, ...l.map((f) => ({ n: f.label || f.id, to: f.id }))], rows: [1, 2].map((i) => [`Video ${i}`, ...l.map((f) => String(f.value ?? ''))]), off: [] }) }
  const open = async () => {
    const f = await pickText('.csv,.tsv,.json,.txt'); if (!f) return
    try { const r = table(f.text); if (!r.rows.length) return toast('This file has no rows.', false); if (r.rows.length > MOST) toast(`The first ${MOST} rows are taken.`, false); setT({ cols: r.cols.map((n) => ({ n, to: guess(n, fs) })), rows: r.rows.slice(0, MOST).map((x) => r.cols.map((_, i) => x[i] || '')), off: [] }); setAt(0); setPic(null) } catch (e) { toast(says(e), false) }
  }
  const keep = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv(t!)], { type: 'text/csv' })); a.download = 'videos.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000) }
  if (!t) return <><p className="ca-note">Every row of a table becomes a video of its own: other words, colors or pictures in the same scene.</p><div className="cd-new"><button className="btn btn-primary" onClick={() => void open()}><FileUp size={14} />Open CSV or JSON</button><button className="btn" onClick={begin}><Table2 size={14} />Start a table</button></div><Made job={job} sid={sid} media={media} show={show} setJob={setJob} /></>

  const used = t.cols.filter((c) => c.to && c.to !== '@name'), lost = t.cols.filter((c) => c.to && c.to[0] !== '@' && c.to !== 'seconds' && !known(c.to)), files = new Set(Object.values(media).map((m) => low(m.name)))
  const wrong = (c: Col, v: string): string => { const f = known(c.to); if (!v || !c.to || c.to === '@name') return ''; if (c.to === 'seconds' || f?.type === 'number') return Number.isFinite(Number(v.replace(',', '.'))) ? '' : 'This has to be a number.'; if (f?.type === 'color') return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v.trim()) ? '' : 'A color looks like #1a2b3c.'; if (f?.type === 'media') return media[v] || files.has(low(v)) ? '' : 'There is no file with this name in Media.'; return '' }
  const put = (r: string[]) => Object.fromEntries(t.cols.map((c, i) => [c.to, r[i]] as const).filter(([k, v]) => k && k !== '@name' && (k === 'seconds' || known(k)) && v !== '' && v !== undefined))
  const nameOf = (r: string[], i: number) => { const k = t.cols.findIndex((c) => c.to === '@name'); return (k >= 0 && r[k]?.trim()) || r.find((v) => v.trim())?.slice(0, 40) || String(i + 1) }
  const take = t.rows.map((r, i) => [r, i] as const).filter(([r, i]) => !t.off.includes(i) && Object.keys(put(r)).length), bad = take.filter(([r]) => t.cols.some((c, k) => wrong(c, r[k]))).length, running = job?.status === 'running'
  const make = async () => {
    setBusy(true)
    try {
      await scenesReady(); if (whole) await save()
      const cur = (p as any).dlv?.cur, base = whole ? fit({ ...fresh(p as any), ...(cur || {}), on: true }) : undefined
      const r: { job: Job } = await post(`/api/scenes/${sid}/films`, { rows: take.map(([r, i]) => ({ name: nameOf(r, i), put: put(r), fill: Object.fromEntries(t.cols.map((c, k) => [c.n, r[k] || ''])) })), ...(whole ? { whole: { project: pid, job: base } } : {}) })
      done.current = 0; heard(r.job); box.current?.scrollIntoView({ block: 'nearest' })
    } catch (e) { toast(says(e), false) } finally { setBusy(false) }
  }
  const see = async () => { const r = t.rows[at], v = put(r); if (!Object.keys(v).length) return toast('This row changes nothing yet. Say above a column what it fills.', false); setLooking(true); try { await scenesReady(); setPic({ row: at, src: (await post(`/api/scenes/${sid}/films/look`, { put: v })).src }) } catch (e) { toast(says(e), false) } finally { setLooking(false) } }
  const options = (c?: Col) => <><option value="">{c && names.includes(low(c.n)) ? `{{${c.n}}} in the titles` : 'Not used'}</option><option value="@name">Name of the video</option><option value="seconds">Length in seconds</option>{groups.map(([g, l]) => <optgroup key={g} label={g}>{l.map((f) => <option key={f.id} value={f.id}>{f.label}{f.type === 'string' || g !== 'Values' ? `: ${short(f.value)}` : ''}</option>)}</optgroup>)}</>
  const cell = (r: number, c: number, v: string) => set((x) => ({ ...x, rows: x.rows.map((y, i) => (i === r ? y.map((z, k) => (k === c ? v : z)) : y)) }))
  return <>
    <div className="cd-new"><button className="btn" onClick={() => void open()}><FileUp size={14} />Open CSV or JSON</button><button className="btn" onClick={keep}><Download size={14} />Save table</button>
      <button className="nle-icon" aria-label="Clear the table" title="Clear the table" onClick={async () => { if (await ask({ title: 'Clear this table?', text: 'The videos that were made from it stay.', yes: 'Clear', danger: true })) { setT(null); setPic(null) } }}><Trash2 size={14} /></button></div>
    {!!lost.length && <p className="vr-bad" role="alert"><AlertCircle size={13} />{lost.map((c) => c.n).join(', ')}: the scene has changed. Choose again what {lost.length > 1 ? 'they fill' : 'it fills'}.</p>}
    <div className="vr-t scroll-thin"><table><thead><tr><th><input type="checkbox" aria-label="Use every row" checked={!t.off.length} onChange={(e) => set((x) => ({ ...x, off: e.target.checked ? [] : x.rows.map((_, i) => i) }))} /></th>
      {t.cols.map((c, i) => <th key={i}><span><input aria-label={`Name of column ${i + 1}`} value={c.n} onChange={(e) => set((x) => ({ ...x, cols: x.cols.map((y, k) => (k === i ? { ...y, n: e.target.value } : y)) }))} /><button className="nle-icon" aria-label={`Remove the column ${c.n}`} title="Remove this column" onClick={() => set((x) => ({ ...x, cols: x.cols.filter((_, k) => k !== i), rows: x.rows.map((r) => r.filter((_, k) => k !== i)) }))}><X size={12} /></button></span>
        <select aria-label={`What ${c.n} fills`} data-on={!!c.to || undefined} value={c.to} onChange={(e) => set((x) => ({ ...x, cols: x.cols.map((y, k) => (k === i ? { ...y, to: e.target.value } : y.to && y.to === e.target.value ? { ...y, to: '' } : y)) }))}>{options(c)}{lost.includes(c) && <option value={c.to}>Choose again</option>}</select></th>)}
      <th className="vr-more"><select aria-label="Add a column" value="" onChange={(e) => { const k = e.target.value, f = known(k), v = String(f?.value ?? ''); if (k) set((x) => ({ ...x, cols: [...x.cols, { n: k === '@name' ? 'Name' : k === 'seconds' ? 'Seconds' : f?.label || k, to: k }], rows: x.rows.map((r) => [...r, v]) })) }}><option value="">Add a column</option><option value="@name">Name of the video</option><option value="seconds">Length in seconds</option>{groups.map(([g, l]) => <optgroup key={g} label={g}>{l.filter((f) => !t.cols.some((c) => c.to === f.id)).map((f) => <option key={f.id} value={f.id}>{f.label}: {short(f.value)}</option>)}</optgroup>)}</select></th></tr></thead>
      <tbody>{t.rows.map((r, i) => <tr key={i} data-on={i === at || undefined} data-off={t.off.includes(i) || undefined} onFocus={() => { if (i !== at) { setAt(i); setPic(null) } }}><td><input type="checkbox" aria-label={`Use row ${i + 1}`} checked={!t.off.includes(i)} onChange={(e) => set((x) => ({ ...x, off: e.target.checked ? x.off.filter((k) => k !== i) : [...x.off, i] }))} /></td>
        {t.cols.map((c, k) => { const f = known(c.to), no = wrong(c, r[k] || ''); return <td key={k} data-bad={no ? true : undefined} title={no || undefined}><span>{f?.type === 'color' && <input type="color" aria-label={`${c.n}, row ${i + 1}, color`} value={/^#[0-9a-f]{6}$/i.test(r[k] || '') ? r[k] : '#888888'} onChange={(e) => cell(i, k, e.target.value)} />}<input aria-label={`${c.n}, row ${i + 1}`} aria-invalid={no ? true : undefined} list={f?.type === 'media' ? 'vr-files' : undefined} placeholder={c.to && c.to !== '@name' ? 'stays' : ''} value={r[k] || ''} onChange={(e) => cell(i, k, e.target.value)} /></span></td> })}
        <td><button className="nle-icon" aria-label={`Remove row ${i + 1}`} title="Remove this row" onClick={() => { set((x) => ({ ...x, rows: x.rows.filter((_, k) => k !== i), off: x.off.filter((k) => k !== i).map((k) => (k > i ? k - 1 : k)) })); setAt(0) }}><X size={12} /></button></td></tr>)}</tbody></table>
      {t.cols.some((c) => known(c.to)?.type === 'media') && <datalist id="vr-files">{[...new Set(Object.values(media).map((m) => m.name))].slice(0, 500).map((n) => <option key={n} value={n} />)}</datalist>}</div>
    <div className="cd-new"><button className="btn" disabled={t.rows.length >= MOST} onClick={() => set((x) => ({ ...x, rows: [...x.rows, x.rows.length ? x.rows[x.rows.length - 1].map((v, k) => (x.cols[k].to === '@name' ? `Video ${x.rows.length + 1}` : v)) : x.cols.map(() => '')] }))}><Plus size={14} />Add a row</button>
      <button className="btn" disabled={!t.rows[at] || looking} onClick={() => void see()}>{looking ? <Loader2 size={14} className="animate-spin" /> : <Eye size={14} />}Look at row {at + 1}</button></div>
    {pic && <figure className="vr-pic"><img src={pic.src} alt={`The scene with the values of row ${pic.row + 1}`} /></figure>}
    <div className="vr-go" ref={box}><div role="radiogroup" aria-label="What is made" className="vr-seg"><button className="nle-seg" role="radio" aria-checked={!whole} aria-pressed={!whole} onClick={() => setWhole(false)}>Only the scene</button><button className="nle-seg" role="radio" aria-checked={whole} aria-pressed={whole} onClick={() => setWhole(true)}>The whole film</button></div>
      <p className="ca-note">{whole ? 'The film on the timeline is exported once for each row, with that row\'s scene in it.' : 'Each row becomes a video in Media.'}{bad ? ` ${bad} ${bad === 1 ? 'row has' : 'rows have'} a value that does not fit; it is marked in red.` : !used.length ? ' Choose above a column what it fills.' : ''}</p>
      <button className="btn btn-primary" disabled={!take.length || !!bad || busy || running} onClick={() => void make()}>{busy ? <Loader2 size={14} className="animate-spin" /> : null}Make {take.length} {take.length === 1 ? 'video' : 'videos'}</button></div>
    <Made job={job} sid={sid} media={media} show={show} setJob={setJob} />
  </>
}

function Made({ job, sid, media, show, setJob }: { job: Job | null; sid: string; media: Record<string, Media>; show: VarsProps['show']; setJob: (j: Job | null) => void }) {
  if (!job) return null
  const n = job.rows.filter((r) => r.st === 'done').length, all = job.rows.length, on = job.status === 'running', ended = job.rows.filter((r) => r.st !== 'waiting' && r.st !== 'running').length, failed = job.rows.filter((r) => r.st === 'failed').length
  return <section className="vr-made" aria-label="Videos from the table"><header><b role="status">{on ? `Making ${Math.min(all, ended + 1)} of ${all}` : `${n} of ${all} made`}</b>
    {on ? <button className="btn" disabled={job.stopping} onClick={() => void api<{ job: Job }>(`/api/scenes/${sid}/films`, { method: 'DELETE' }).then((r) => setJob(r.job)).catch((e) => toast(says(e), false))}><Square size={12} />{job.stopping ? 'Stops after this one' : 'Stop'}</button>
      : job.queued ? <button className="btn" onClick={() => show('renders')}>See the exports</button> : n > 0 && <button className="btn" onClick={() => show('media')}>See them in Media</button>}</header>
    {on && <div className="vr-bar" role="progressbar" aria-valuemin={0} aria-valuemax={all} aria-valuenow={ended}><i style={{ transform: `scaleX(${ended / all})` }} /></div>}
    {job.why && <p className="vr-bad" role="alert"><AlertCircle size={13} />{job.why}</p>}
    {!on && !!failed && <p className="ca-note">{failed} {failed === 1 ? 'row was' : 'rows were'} left out. The reason is beside {failed === 1 ? 'it' : 'them'}.</p>}
    <ul>{job.rows.map((r, i) => <li key={i} data-st={r.st}>{r.media && media[r.media] ? <img src={mediaUrl(`/api/video/studio/media/${r.media}/thumb`)} alt="" loading="lazy" /> : <span className="vr-st">{r.st === 'running' ? <Loader2 size={13} className="animate-spin" /> : r.st === 'failed' ? <AlertCircle size={13} /> : r.st === 'done' ? <Check size={13} /> : null}</span>}<div><b>{r.name}</b>{r.why && <small>{r.why}</small>}{r.st === 'waiting' && <small>Waiting</small>}{r.st === 'stopped' && <small>Not made</small>}</div></li>)}</ul>
  </section>
}
