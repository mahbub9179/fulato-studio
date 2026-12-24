import { Check, Copy, Loader2, MessageSquareText, RotateCcw, ThumbsUp, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api, post, toast } from '../api'
import { onLive } from './together'

type Note = { id: string; t: number; text: string; done?: boolean; reply?: string; ids?: string[] }
type State = { notes: Note[]; approved: boolean; ask?: boolean }
const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`
const ASK = 'Read my notes in Fulato Studio and do them.'

/** Notes for the AI: stop the film where something is wrong, write it down, and see it ticked off. The final OK is given here too. */
export default function Review({ pid, t, ids, seek }: { pid: string; t: number; ids: string[]; seek: (t: number) => void }) {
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
        <button className="rv-t" title="Go there" onClick={() => seek(n.t)}>{clock(n.t)}</button><div><p>{n.text}</p>{n.reply && <p className="rv-re">{n.done && <Check size={13} />}{n.reply}</p>}</div>
        <span><button className="rv-x" disabled={busy} aria-label={n.done ? 'Open it again' : 'Mark as done'} title={n.done ? 'Open it again' : 'Mark as done'} onClick={() => send(`/note/${n.id}`, { done: !n.done })}>{n.done ? <RotateCcw size={14} /> : <Check size={15} />}</button>
          <button className="rv-x" disabled={busy} aria-label="Delete note" title="Delete note" onClick={() => send(`/note/${n.id}`, { delete: true })}><Trash2 size={14} /></button></span></li>)}</ul>
        : <p className="rv-none">Stop the film where something is wrong and write it here. The AI app that works on this video reads it with the time, and answers next to it.</p>}
      {todo > 0 && <button className="rv-ask" onClick={() => navigator.clipboard.writeText(ASK).then(() => toast('Copied. Paste it to your AI app.'), () => toast(ASK))}><Copy size={13} />Copy “{ASK}”</button>}
      <footer><button className={`btn ${s.approved ? 'is-ok' : ''}`} disabled={busy || (!s.approved && todo > 0)} onClick={() => send('/approve', { on: !s.approved })}><ThumbsUp size={15} />{s.approved ? 'Approved' : 'Approve this version'}</button>
        <small>{s.approved ? 'Any change to the film takes the approval back.' : todo ? 'Open notes come first.' : s.ask ? 'The AI waits for this before the final export.' : 'Tells the AI that this is the final version.'}</small></footer>
    </section>}
  </div>
}
