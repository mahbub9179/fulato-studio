import { useEffect, useState } from 'react'
import { AudioLines, CircleAlert, CircleCheck, CircleSlash, ExternalLink, Film, FolderOpen, Pencil, Play, RotateCcw, X } from 'lucide-react'
import { mediaUrl, toast } from '../../api'
import type { Host } from '../host'
import { tr } from '../menu/i18n'
import { SITES } from '../menu/Settings'
import { pref } from '../menu/prefs'
import { bytes, codecName, coverOf, fpsOf, frames, hms, sizeOf } from './jobs'
import { Load } from '../Load'
import { doQueue, nameOf, type RJob, useQueue } from './queue'
import { HealthBox } from './Health'

const WORD: Record<RJob['st'], string> = { ready: 'Ready', waiting: 'Waiting in Queue', running: 'Rendering...', done: 'Completed', failed: 'Failed', cancelled: 'Stopped' }
/** What is known of a running job, worked out from its start time and the part that is done. */
export const stats = (j: RJob, now: number) => { const el = Math.max(0, now - (j.t0 || now)), pct = j.pct || 0; return { el, left: j.rate && j.frames ? ((j.frames - (j.frame || 0)) / j.rate) * 1.08 : pct > 8 ? (el / pct) * (100 - pct) : null, speed: j.rate || null } }

function Card({ h, j, n, edit, editing, drag }: { h: Host; j: RJob; n: number; edit: (j: RJob) => void; editing: boolean; drag: any }) {
  const q = useQueue(h.pid), [, tick] = useState(0), on = j.st === 'running', s = j.s, at = s.part?.[0] ?? 0, pic = s.on ? coverOf(h.p, h.media, at) : '', [w, k] = sizeOf(h.p, s), go = (what: string, b: any = { ids: [j.id] }) => void doQueue(h.pid, what, b)
  useEffect(() => { if (!on) return; const i = setInterval(() => tick((x) => x + 1), 500); return () => clearInterval(i) }, [on])
  const x = on ? stats(j, Date.now() / 1000 + q.skew) : null, site = SITES.find((y) => y.id === s.site), up = j.st === 'done' && site && s.meta?.upload && (pref<any>('acc') || {})[site.id]
  const send = () => { const m = s.meta, text = [m.title, m.description || m.caption].filter(Boolean).join('\n\n'); if (text) void navigator.clipboard?.writeText(text).then(() => toast(tr('The text is copied. Paste it on the upload page.'))).catch(() => {}); window.open(site!.url, '_blank', 'noopener'); go('reveal', { id: j.id }) }
  return <article className="dv-job" data-s={j.st} data-now={editing || undefined} data-job={j.id} tabIndex={0} aria-label={`${tr('Job')} ${n}, ${nameOf(j)}, ${tr(WORD[j.st])}`} {...drag}>
    <header><b>{tr('Job')} {n}</b>
      {j.st === 'ready' && <button type="button" className="nle-icon" title={tr('Render only this job')} aria-label={tr('Render only this job')} onClick={() => go('start')}><Play size={12} /></button>}
      {!on && <button type="button" className="nle-icon" aria-pressed={editing} title={tr('Change this job')} aria-label={tr('Change this job')} onClick={() => edit(j)}><Pencil size={12} /></button>}
      <button type="button" className="nle-icon" title={tr(on ? 'Stop' : 'Remove from the queue')} aria-label={tr(on ? 'Stop' : 'Remove from the queue')} onClick={() => go(on ? 'stop' : 'remove')}><X size={13} /></button></header>
    <div className="dv-job-b"><span className="dv-pic" data-tall={(s.on && k > w) || undefined}>{pic ? <img src={mediaUrl(`/api/video/studio/media/${pic}/thumb`)} alt="" draggable={false} /> : s.on ? <Film size={18} /> : <AudioLines size={20} />}</span>
      <div><b title={j.out || s.name}>{nameOf(j)}</b>
        {j.st === 'done' ? <em className="is-ok"><CircleCheck size={13} />{tr('Completed')}</em> : j.st === 'failed' ? <em className="is-bad"><CircleAlert size={13} />{tr('Failed')}</em> : j.st === 'cancelled' ? <em><CircleSlash size={12} />{tr('Stopped')}</em> : <em>{tr(WORD[j.st])}{on ? ` ${Math.floor(j.pct || 0)}%` : ''}</em>}
        {!on && j.st !== 'done' && <small>{codecName(s)}{s.on ? `, ${w} x ${k}, ${fpsOf(h.p, s)} fps` : ''}{s.part ? <><br /><span className="tc">{frames(s.part[0], fpsOf(h.p, s))} – {frames(s.part[1], fpsOf(h.p, s))}</span></> : ''}</small>}
        {j.st === 'done' && <small>{j.t0 && j.t1 ? `${tr('Rendered in')} ${hms(j.t1 - j.t0)}` : ''}{j.size ? `, ${bytes(j.size)}` : ''}{j.by ? <><br />{`${tr('Encoder')}: ${j.by}`}</> : ''}{s.aon && (j.loud?.i ?? -99) > -70 && <><br /><span className="tc" title={tr('Loudness and true peak')}>{j.loud!.i!.toFixed(1)} LUFS, {(j.loud!.tp ?? 0).toFixed(1)} dBTP</span></>}</small>}
        {j.st === 'done' && <button type="button" className="dv-link" onClick={() => go('reveal', { id: j.id })}><FolderOpen size={13} />{tr('Open Location')}</button>}
        {j.st === 'done' && j.health && <HealthBox x={j.health} go={(t) => h.seek(t)} />}
        {up && <button type="button" className="dv-link" onClick={send}><ExternalLink size={13} />{tr('Upload to')} {site!.name}</button>}
        {(j.st === 'failed' || j.st === 'cancelled') && <button type="button" className="dv-link" onClick={() => go('start')}><RotateCcw size={12} />{tr('Retry')}</button>}</div></div>
    {on && <><div className="dv-prog" role="progressbar" aria-valuenow={Math.round(j.pct || 0)} aria-valuemin={0} aria-valuemax={100}><i style={{ transform: `scaleX(${(j.pct || 0) / 100})` }} /></div>
      <dl><dt>{tr('Step')}</dt><dd>{tr(j.step || 'Getting ready')}</dd><dt>{tr('Speed')}</dt><dd>{s.on && x!.speed ? `${x!.speed < 10 ? x!.speed.toFixed(1) : Math.round(x!.speed)} fps` : '–'}</dd><dt>{tr('Time remaining')}</dt><dd>{x!.left === null ? '–' : hms(x!.left)}</dd><dt>{tr('Elapsed')}</dt><dd>{hms(x!.el)}</dd></dl><Load use={j.use} /></>}
    {j.st === 'failed' && j.err && <p className="is-bad">{j.err}</p>}{j.note && <p>{j.note}</p>}
  </article>
}

export function RenderQueue({ h, edit, editing }: { h: Host; edit: (j: RJob) => void; editing: string }) {
  const q = useQueue(h.pid), [from, setFrom] = useState(''), [over, setOver] = useState(''), old = q.l.filter((j) => j.st === 'done'), left = q.l.filter((j) => j.st === 'ready' || j.st === 'failed' || j.st === 'cancelled')
  const put = (id: string, to: number) => { const ids = q.l.map((x) => x.id).filter((x) => x !== id); ids.splice(Math.max(0, to), 0, id); void doQueue(h.pid, 'order', { ids }) }
  return <div className="st-panel dv"><div className="st-ph"><b>{tr('Render Queue')}</b>{!!q.l.length && <span>{q.l.length}</span>}<span className="flex-1" />{!!old.length && <button type="button" className="dv-text" onClick={() => void doQueue(h.pid, 'remove', { ids: old.map((j) => j.id) })}>{tr('Clear completed')}</button>}</div>
    <div className="st-scroll dv-q">{!q.l.length && <div className="st-none"><Film size={20} /><b>{tr('The queue is empty')}</b><span>{tr('Choose the settings on the left and add a job. You can keep editing while it renders.')}</span></div>}
      {q.l.map((j, i) => <Card key={j.id} h={h} j={j} n={i + 1} edit={edit} editing={editing === j.id} drag={{ draggable: true, 'data-over': over === j.id || undefined, onDragStart: (e: React.DragEvent) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', j.s.name); setFrom(j.id) }, onDragEnd: () => { setFrom(''); setOver('') }, onDragOver: (e: React.DragEvent) => { if (from) { e.preventDefault(); if (over !== j.id) setOver(j.id) } }, onDrop: (e: React.DragEvent) => { e.preventDefault(); if (from && from !== j.id) put(from, i); setFrom(''); setOver('') },
        onKeyDown: (e: React.KeyboardEvent) => { if (e.target !== e.currentTarget) return; if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); e.stopPropagation(); put(j.id, i + (e.key === 'ArrowUp' ? -1 : 1)) } else if (e.key === 'Delete' && j.st !== 'running') { e.preventDefault(); e.stopPropagation(); void doQueue(h.pid, 'remove', { ids: [j.id] }) } } }} />)}</div>
    <div className="dv-foot"><small>{q.busy ? '' : left.length ? `${left.length} ${tr(left.length === 1 ? 'job to render' : 'jobs to render')}` : ''}</small>{q.busy ? <button type="button" className="dv-main" onClick={() => void doQueue(h.pid, 'stop').then((ok) => ok && toast(tr('Rendering stopped')))}>{tr('Stop')}</button>
      : <button type="button" className="dv-main" disabled={!left.length} onClick={() => void h.saveNow().then(() => doQueue(h.pid, 'start')).then((ok) => ok && toast(tr('Rendering started')))}>{tr('Render All')}</button>}</div></div>
}
