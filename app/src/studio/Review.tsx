import { Check, Copy, FileUp, FileVideo, Link2, Loader2, MessageSquareText, RotateCcw, Send, ThumbsUp, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api, post, toast } from '../api'
import { onLive } from './together'

type Note = { id: string; t: number; text: string; done?: boolean; reply?: string; ids?: string[]; by?: string }
type Way = { id: string; ends: number; old: boolean; urls: string[] }
type State = { notes: Note[]; approved: boolean; ask?: boolean; by?: string }
const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`
const ASK = 'Read my notes in Fulato Studio and do them.'

/** The draft for somebody else: a file that plays anywhere, or a link to this computer. Their notes and OK land in the same list. */
function Share({ pid, seen, save }: { pid: string; seen: (s: State) => void; save?: () => Promise<unknown> }) {
  const [ways, setWays] = useState<Way[]>([]), [open, setOpen] = useState(false), [job, setJob] = useState<{ status: string; pct: number; error?: string; result?: { file?: string } } | null>(null), pick = useRef<HTMLInputElement>(null), timer = useRef(0)
  const load = () => api<{ links: Way[] }>(`/api/review/${pid}/links`).then((r) => setWays(r.links)).catch(() => {})
  useEffect(() => { if (open) void load(); return () => clearTimeout(timer.current) }, [open, pid])
  const watch = async () => {
    const j = (await api<any>('/api/video/studio/library/job').catch(() => ({}))).job
    if (j?.status === 'running') { setJob(j); timer.current = window.setTimeout(watch, 500); return }
    setJob(null); if (j?.status === 'error') toast(j.error, false); else if (j?.result?.file) toast(`Saved: ${j.result.file}`); else void load()
  }
  const make = async (as: string) => { try { setJob({ status: 'running', pct: 0 }); await save?.(); await post(`/api/review/${pid}/send`, { as }); void watch() } catch (e: any) { setJob(null); toast(String(e.message || e), false) } }
  const read = async (f?: File) => { if (!f) return; try { const r = await (post as (p: string, b: unknown) => Promise<any>)(`/api/review/${pid}/answer`, JSON.parse(await f.text())); seen(r); toast(`${r.added} ${r.added === 1 ? 'note' : 'notes'} from ${r.by}${r.ok ? r.older ? '. They approved an earlier version.' : '. Approved.' : ''}`) } catch (e: any) { toast(e instanceof SyntaxError ? 'This is not an answer file.' : String(e.message || e), false) } }
  return <div className="rv-share"><button type="button" className="rv-more" aria-expanded={open} onClick={() => setOpen(!open)}><Send size={14} />Show it to somebody</button>
    {open && <><p className="rv-none">They play the draft in their browser, write notes at a time and approve. Nothing is uploaded.</p>
      <div className="sc-acts"><button type="button" className="btn" disabled={!!job} onClick={() => void make('file')}><FileVideo size={15} />Make a file</button><button type="button" className="btn" disabled={!!job} onClick={() => void make('link')}><Link2 size={15} />Make a link</button>
        <button type="button" className="btn" onClick={() => pick.current?.click()}><FileUp size={15} />Read an answer</button><input ref={pick} type="file" accept=".json,application/json" hidden onChange={(e) => { void read(e.target.files?.[0]); e.target.value = '' }} /></div>
      {job && <p className="rv-none" role="status"><Loader2 size={13} className="animate-spin" /> Making the draft, {Math.round(job.pct)} %</p>}
      {ways.map((w) => <div key={w.id} className="rv-way">{w.urls.map((u) => <button key={u} type="button" title={u} onClick={() => navigator.clipboard.writeText(u).then(() => toast('Link copied.'), () => toast(u))}><Copy size={13} />{u.includes('localhost') ? 'This computer' : `Your network (${new URL(u).hostname})`}</button>)}
        <small>Until {new Date(w.ends * 1000).toLocaleDateString()}{w.old ? ', shows an earlier version' : ''}</small><button type="button" className="rv-x" aria-label="End this link" title="End this link" onClick={() => void post(`/api/review/${pid}/links/${w.id}/end`, {}).then(load)}><X size={14} /></button></div>)}
      {ways.length > 0 && ways.every((w) => w.urls.length < 2) && <p className="rv-none">The link opens on this computer only. For other devices in your network, turn on “Other devices” under Connect AI.</p>}</>}
  </div>
}

/** Notes for the AI: stop the film where something is wrong, write it down, and see it ticked off. The final OK is given here too. */
export default function Review({ pid, t, ids, seek, save }: { pid: string; t: number; ids: string[]; seek: (t: number) => void; save?: () => Promise<unknown> }) {
  const [s, setS] = useState<State>({ notes: [], approved: false }), [open, setOpen] = useState(false), [text, setText] = useState(''), [busy, setBusy] = useState(false), [at, setAt] = useState<number | null>(null)
  const box = useRef<HTMLDivElement>(null), field = useRef<HTMLTextAreaElement>(null), chosen = ids.join()
  const load = () => api<State>(`/api/review/${pid}`).then(setS).catch(() => {})
  useEffect(() => { void load(); return onLive((m) => { if (m.project === pid && (m.type === 'studio_notes' || m.type === 'studio_edit')) void load() }) }, [pid])
  useEffect(() => { const id = setTimeout(() => { void post(`/api/eye/${pid}`, { t, ids }).catch(() => {}) }, 900); return () => clearTimeout(id) }, [pid, t, chosen])  // so “this one” means something to the AI
  useEffect(() => {
    if (!open) return
    void load(); field.current?.focus()
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }
    window.addEventListener('keydown', esc, true); return () => window.removeEventListener('keydown', esc, true)
  }, [open])
  const send = async (path: string, body: object) => { setBusy(true); try { const r = await (post as (p: string, b: unknown) => Promise<State>)(`/api/review/${pid}${path}`, body); setS((o) => ({ ...o, ...r })); return true } catch (e: any) { toast(String(e.message || e), false); return false } finally { setBusy(false) } }
  const when = at ?? t, add = async () => { if (text.trim() && await send('', { t: when, text, ids })) { setText(''); setAt(null); field.current?.focus() } }
  const todo = s.notes.filter((n) => !n.done).length
  return <div className="rv" ref={box}>
    <button className={`hud-btn rv-btn ${s.approved ? 'is-ok' : ''}`} aria-expanded={open} title="Notes for the AI" onClick={() => setOpen(!open)}><MessageSquareText size={15} /><span>Notes</span>{todo > 0 && <i>{todo}</i>}</button>
    {open && <section className="rv-box" aria-label="Notes for the AI">
      <header><b>Notes for the AI</b><button className="rv-x" aria-label="Close" onClick={() => setOpen(false)}><X size={16} /></button></header>
      <form onSubmit={(e) => { e.preventDefault(); void add() }}>
        <textarea ref={field} className="field" rows={3} maxLength={2000} value={text} placeholder="What should change here?" aria-label="Your note" onChange={(e) => { if (at === null && e.target.value) setAt(t); if (!e.target.value) setAt(null); setText(e.target.value) }}
          onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') setOpen(false); if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void add() } }} />
        <div><small>{ids.length ? `About the ${ids.length === 1 ? 'chosen item' : `${ids.length} chosen items`}` : 'Choose an item first to point at it'}</small>
          <button className="btn btn-primary" disabled={busy || !text.trim()}>{busy && <Loader2 size={14} className="animate-spin" />}Add at {clock(when)}</button></div>
      </form>
      {s.notes.length > 0 ? <ul>{s.notes.map((n) => <li key={n.id} className={n.done ? 'is-done' : ''}>
        <button className="rv-t" title="Go there" onClick={() => seek(n.t)}>{clock(n.t)}</button><div><p>{n.text}</p>{n.by && <small>{n.by}</small>}{n.reply && <p className="rv-re">{n.done && <Check size={13} />}{n.reply}</p>}</div>
        <span><button className="rv-x" disabled={busy} aria-label={n.done ? 'Open it again' : 'Mark as done'} title={n.done ? 'Open it again' : 'Mark as done'} onClick={() => send(`/note/${n.id}`, { done: !n.done })}>{n.done ? <RotateCcw size={14} /> : <Check size={15} />}</button>
          <button className="rv-x" disabled={busy} aria-label="Delete note" title="Delete note" onClick={() => send(`/note/${n.id}`, { delete: true })}><Trash2 size={14} /></button></span></li>)}</ul>
        : <p className="rv-none">Stop the film where something is wrong and write it here. The AI app that works on this video reads it with the time, and answers next to it.</p>}
      {todo > 0 && <button className="rv-ask" onClick={() => navigator.clipboard.writeText(ASK).then(() => toast('Copied. Paste it to your AI app.'), () => toast(ASK))}><Copy size={13} />Copy “{ASK}”</button>}
      <Share pid={pid} save={save} seen={(r) => setS((o) => ({ ...o, ...r }))} />
      <footer><button className={`btn ${s.approved ? 'is-ok' : ''}`} disabled={busy || (!s.approved && todo > 0)} onClick={() => send('/approve', { on: !s.approved })}><ThumbsUp size={15} />{s.approved ? 'Approved' : 'Approve this version'}</button>
        <small>{s.approved ? `${s.by ? `By ${s.by}. ` : ''}Any change to the film takes the approval back.` : todo ? 'Open notes come first.' : s.ask ? 'The AI waits for this before the final export.' : 'Tells the AI that this is the final version.'}</small></footer>
    </section>}
  </div>
}
