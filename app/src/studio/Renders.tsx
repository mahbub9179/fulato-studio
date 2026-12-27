/** Every export that was made: watch it, find its file, use it in a film, make it once more. */
import { AlertCircle, AudioLines, Clapperboard, FilePlus2, FolderOpen, Images, Loader2, Play, RotateCcw, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { api, mediaUrl, post, toast } from '../api'
import { ask } from '../ConfirmDialog'
import type { Media } from '../edit/model'
import { bytes, hms } from './deliver/jobs'
import { onLive } from './together'

type R = { id: string; project: string; title: string; name: string; status: 'done' | 'failed'; out: string; at: number; took: number; there: boolean; again: boolean; why?: string; size?: number; secs?: number; w?: number; h?: number; fps?: number; kind?: string; count?: number }
const says = (e: any) => String(e?.message || e)
const day = (t: number) => { const d = new Date(t * 1000), n = new Date(), k = Math.round((new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 864e5); return k === 0 ? 'Today' : k === 1 ? 'Yesterday' : d.toLocaleDateString([], { day: 'numeric', month: 'long', year: d.getFullYear() === n.getFullYear() ? undefined : 'numeric' }) }

export default function Renders({ pid, setMedia, save }: { pid: string; setMedia: (f: (m: Record<string, Media>) => Record<string, Media>) => void; save: () => Promise<void> }) {
  const [l, setL] = useState<R[] | null>(null), [bin, setBin] = useState(true), [all, setAll] = useState(false), [see, setSee] = useState<R | null>(null), [busy, setBusy] = useState(''), [most, setMost] = useState(60)
  const load = () => void api<{ renders: R[]; bin: boolean }>(`/api/video/studio/renders${all ? '' : `?project=${pid}`}`).then((r) => { setL(r.renders); setBin(r.bin) }).catch((e) => { setL([]); toast(says(e), false) })
  useEffect(() => { setL(null); load(); const f = () => load(); addEventListener('focus', f); const off = onLive((m: any) => { if (m.type === 'studio_renders' || m.type === 'studio_hello') load() }); return () => { removeEventListener('focus', f); off() } }, [pid, all])  // eslint-disable-line react-hooks/exhaustive-deps
  const days = useMemo(() => { const g = new Map<string, R[]>(); for (const x of (l || []).slice(0, most)) { const d = day(x.at); g.set(d, [...(g.get(d) || []), x]) } return [...g] }, [l, most])
  const run = async (x: R, what: string, f: () => Promise<unknown>) => { setBusy(x.id + what); try { await f() } catch (e) { toast(says(e), false); load() } finally { setBusy('') } }
  const use = (x: R) => run(x, 'media', async () => { const { id, ...m } = (await post('/api/video/studio/renders/media', { id: x.id })).media; setMedia((o) => ({ ...o, [id]: m })); toast('It is in Media now') })
  const again = (x: R) => run(x, 'again', async () => { await save(); await post('/api/video/studio/renders/again', { id: x.id }); toast('The export has started') })
  const drop = async (x: R) => {
    if (await ask({ title: 'Take it off this list?', text: x.there ? 'The video file stays where it is.' : 'Only the entry in this list goes.', yes: 'Take off' })) void run(x, 'drop', async () => { await post('/api/video/studio/renders/remove', { ids: [x.id] }); load() })
  }
  const erase = async (x: R) => {
    if (await ask({ title: `Delete ${x.name}?`, text: bin ? 'The video file goes to the Recycle Bin.' : 'The video file is deleted. This can\'t be undone.', yes: 'Delete the file', danger: true })) void run(x, 'erase', async () => { await post('/api/video/studio/renders/remove', { ids: [x.id], files: true }); setSee(null); load() })
  }
  return <div className="cd rd"><div className="cd-h"><h2>Renders</h2><div role="radiogroup" aria-label="Which exports" className="vr-seg"><button className="nle-seg" role="radio" aria-checked={!all} aria-pressed={!all} onClick={() => setAll(false)}>This film</button><button className="nle-seg" role="radio" aria-checked={all} aria-pressed={all} onClick={() => setAll(true)}>All films</button></div></div>
    {!l ? <p className="ly-wait ca-note" role="status"><Loader2 size={13} className="animate-spin" />Reading the list</p> : !l.length ? <p className="ca-note">{all ? 'Nothing has been exported yet.' : 'This film has not been exported yet.'} Every export is listed here, with its file.</p>
      : days.map(([d, x]) => <section key={d}><h3>{d}</h3><ul>{x.map((r) => <Item key={r.id} r={r} all={all} busy={busy} see={() => setSee(r)} use={() => void use(r)} again={() => void again(r)} drop={() => void drop(r)} erase={() => void erase(r)} find={() => void run(r, 'find', () => post('/api/video/studio/renders/reveal', { id: r.id }))} />)}</ul></section>)}
    {!!l && l.length > most && <button className="btn" onClick={() => setMost(most + 100)}>Show more</button>}
    {see && <Watch r={see} close={() => setSee(null)} />}</div>
}

function Item({ r, all, busy, see, use, again, drop, erase, find }: { r: R; all: boolean; busy: string; see: () => void; use: () => void; again: () => void; drop: () => void; erase: () => void; find: () => void }) {
  const [blank, setBlank] = useState(false), ok = r.status === 'done', on = (k: string) => busy === r.id + k, clock = new Date(r.at * 1000).toLocaleTimeString([], { timeStyle: 'short' }), play = ok && r.there && (r.kind === 'video' || r.kind === 'sound')
  const facts = [r.secs ? hms(r.secs).replace(/^00:/, '') : r.count ? `${r.count} pictures` : '', r.w && r.h ? `${r.w} x ${r.h}` : '', r.size ? bytes(r.size) : ''].filter(Boolean).join(', ')
  const ic = r.kind === 'sound' ? <AudioLines size={18} /> : r.kind === 'pictures' ? <Images size={18} /> : ok ? <Clapperboard size={18} /> : <AlertCircle size={18} />
  return <li data-bad={!ok || undefined} data-gone={(ok && !r.there) || undefined}>
    <button className="rd-pic" disabled={!play} aria-label={`Watch ${r.name}`} onClick={see}>{ok && r.there && r.kind !== 'sound' && !blank ? <img src={mediaUrl(`/api/video/studio/renders/${r.id}/thumb`)} alt="" loading="lazy" onError={() => setBlank(true)} /> : ic}{play && <i><Play size={14} fill="currentColor" /></i>}</button>
    <div><b title={r.out}>{r.name}</b>{all && <small>{r.title}</small>}{ok ? <small>{facts}</small> : <small className="rd-why">{r.why}</small>}<small>{clock}{ok && r.took >= 1 ? `, made in ${hms(r.took).replace(/^00:/, '')}` : ''}{ok && !r.there ? '. The file was moved or deleted' : ''}</small>
      <div className="rd-do">{ok && r.there && <><button className="nle-icon" aria-label="Show in folder" title="Show in folder" onClick={find}><FolderOpen size={14} /></button>{r.kind !== 'pictures' && <button className="nle-icon" disabled={on('media')} aria-label="Use it in a film" title="Use it in a film: adds it to Media" onClick={use}>{on('media') ? <Loader2 size={14} className="animate-spin" /> : <FilePlus2 size={14} />}</button>}</>}
        {r.again && <button className="nle-icon" disabled={on('again')} aria-label="Export again" title="Export again, with the film as it is now" onClick={again}>{on('again') ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />}</button>}
        <button className="nle-icon" aria-label="Take off this list" title="Take off this list" onClick={drop}><X size={14} /></button>{ok && r.there && r.kind !== 'pictures' && <button className="nle-icon" aria-label="Delete the file" title="Delete the file" onClick={erase}><Trash2 size={14} /></button>}</div></div>
  </li>
}

function Watch({ r, close }: { r: R; close: () => void }) {
  const d = useRef<HTMLDialogElement>(null), src = mediaUrl(`/api/video/studio/renders/${r.id}/file`)
  useEffect(() => { d.current?.showModal() }, [])
  return <dialog ref={d} className="rd-see" aria-label={r.name} onClose={close} onClick={(e) => { if (e.target === d.current) d.current?.close() }} onKeyDown={(e) => e.stopPropagation()}><header><b>{r.name}</b><button className="nle-icon" aria-label="Close" onClick={() => d.current?.close()}><X size={16} /></button></header>
    {r.kind === 'sound' ? <audio src={src} controls autoPlay /> : <video src={src} controls autoPlay playsInline />}</dialog>
}
