/** Beside the code: search in all files, the versions from before, what the scene says while it runs, and the way to any place. */
import { ChevronRight, History, Loader2, RotateCcw, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { api, post, toast } from '../../api'
import { ask } from '../../ConfirmDialog'
import { clearLogs, noteScene, showLive, useLogs } from '../scenes'
import type { Mark } from './know'

const says = (e: any) => String(e?.message || e)
type Hit = { file: string; line: number; col: number; len: number; text: string; in: number }

export function SearchAll({ sid, first, open, save }: { sid: string; first: string; open: (f: string, line: number, col?: number, len?: number) => void; save: () => Promise<boolean> }) {
  const [q, setQ] = useState(first), [to, setTo] = useState(''), [how, setHow] = useState({ case: false, word: false, regex: false }), [l, setL] = useState<Hit[] | null>(null), [err, setErr] = useState(''), [n, setN] = useState(0), field = useRef<HTMLInputElement>(null)
  useEffect(() => { field.current?.select() }, [])
  useEffect(() => {
    if (!q) { setL(null); setErr(''); return }
    let on = true
    const h = setTimeout(async () => { await save(); try { const r = await api<{ found: Hit[] }>(`/api/scenes/${sid}/code?search=${encodeURIComponent(q)}&regex=${+how.regex}&case=${+how.case}&word=${+how.word}`); if (on) { setL(r.found); setErr('') } } catch (e) { if (on) { setL(null); setErr(says(e)) } } }, 200)
    return () => { on = false; clearTimeout(h) }
  }, [q, how, n, sid])  // eslint-disable-line react-hooks/exhaustive-deps
  const all = async () => {
    const files = new Set(l!.map((x) => x.file)).size
    if (!(await ask({ title: `Replace ${l!.length} ${l!.length === 1 ? 'place' : 'places'} in ${files} ${files === 1 ? 'file' : 'files'}?`, text: 'The code from before is kept under Versions.', yes: 'Replace' }))) return
    try { const r = await post(`/api/scenes/${sid}/code`, { search: q, new: to, ...how }); noteScene(sid); toast(`${r.count} replaced.`); setN(n + 1) } catch (e) { toast(says(e), false) }
  }
  const flag = (k: keyof typeof how, s: string, t: string) => <button type="button" className="cd-flag" aria-pressed={how[k]} title={t} aria-label={t} onClick={() => setHow({ ...how, [k]: !how[k] })}>{s}</button>
  return <div className="cd-side" role="search"><div className="cd-row"><input ref={field} autoFocus className="field" placeholder="Search in all files" aria-label="Search in all files" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />{flag('case', 'Aa', 'Same capital letters')}{flag('word', 'ab', 'Whole words')}{flag('regex', '.*', 'Search pattern (regular expression)')}</div>
    <div className="cd-row"><input className="field" placeholder="Replace with" aria-label="Replace with" value={to} onChange={(e) => setTo(e.target.value)} onKeyDown={(e) => e.stopPropagation()} /><button className="btn" disabled={!l?.length || l.length >= 300} onClick={() => void all()}>Replace all</button></div>
    {err ? <p className="ca-note is-bad" role="alert">{err}</p> : l && <p className="ca-note" role="status">{l.length ? `${l.length >= 300 ? 'More than 300 places. Search for something longer.' : `${l.length} ${l.length === 1 ? 'place' : 'places'}`}` : 'Not found.'}</p>}
    {l && <ul className="cd-hits scroll-thin">{l.map((x, i) => <li key={i}><button onClick={() => open(x.file, x.line, x.col, x.len)}>{(!i || l[i - 1].file !== x.file) && <b>{x.file}</b>}<small>{x.line}</small><code>{x.text.slice(0, x.in).trimStart()}<mark>{x.text.slice(x.in, x.in + x.len)}</mark>{x.text.slice(x.in + x.len)}</code></button></li>)}</ul>}</div>
}

type Version = { id: string; at: number; who: string; files: string[]; more: number; less: number }
const when = (s: number) => { const d = new Date(s * 1000), t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); return d.toDateString() === new Date().toDateString() ? t : `${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${t}` }
export function Versions({ sid, rev, done }: { sid: string; rev: number; done: () => void }) {
  const [l, setL] = useState<Version[] | null>(null), [cur, setCur] = useState(''), [diff, setDiff] = useState(''), [busy, setBusy] = useState(false)
  useEffect(() => { let on = true; api<{ versions: Version[] }>(`/api/scenes/${sid}/versions`).then((r) => { if (on) { setL(r.versions); setCur((c) => (r.versions.some((x) => x.id === c) ? c : r.versions[0]?.id || '')) } }).catch((e) => toast(says(e), false)); return () => { on = false } }, [sid, rev])
  useEffect(() => { if (!cur) return setDiff(''); let on = true; api<{ diff: string }>(`/api/scenes/${sid}/versions?compare=${cur}`).then((r) => on && setDiff(r.diff)).catch(() => {}); return () => { on = false } }, [cur, l])  // eslint-disable-line react-hooks/exhaustive-deps
  const back = async () => { setBusy(true); try { await post(`/api/scenes/${sid}/versions`, { id: cur }); noteScene(sid); toast('The code is as it was then. The code from just now is kept as a version too.'); done() } catch (e) { toast(says(e), false) } finally { setBusy(false) } }
  if (!l) return <p className="ca-note"><Loader2 size={14} className="animate-spin" /></p>
  if (!l.length) return <p className="ca-note">Nothing has been changed yet. From the first change on, the code from before is kept here.</p>
  return <div className="cd-side cd-vers"><ul className="cd-vl scroll-thin" aria-label="Versions">{l.map((x) => <li key={x.id}><button aria-current={x.id === cur || undefined} onClick={() => setCur(x.id)}><History size={13} /><span>Before a change by {x.who === 'You' ? 'you' : x.who}</span><small>{when(x.at)}</small><small><i>+{x.more}</i> <s>−{x.less}</s></small></button></li>)}</ul>
    <div className="cd-row"><span className="ca-note">From then to now</span><button className="btn" disabled={busy || !cur} onClick={() => void back()}>{busy ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />}Bring this version back</button></div>
    <pre className="cd-diff scroll-thin" tabIndex={0} aria-label="What is different now">{diff ? diff.split('\n').map((s, i) => <span key={i} data-k={/^(---|\+\+\+) /.test(s) ? 'file' : s[0] === '+' ? 'more' : s[0] === '-' ? 'less' : s.startsWith('@@') ? 'place' : undefined}>{s || ' '}{'\n'}</span>) : 'No difference.'}</pre></div>
}

export function Console({ sid, go }: { sid: string; go: (file: string, line: number) => void }) {
  const l = useLogs(sid), [open, setOpen] = useState(false), bad = l.filter((x) => x.kind === 'error').length, end = useRef<HTMLUListElement>(null)
  useEffect(() => { if (open) showLive(sid) }, [open, sid])
  useEffect(() => { if (open) end.current?.scrollTo(0, 1e6) }, [l, open])
  return <div className="cd-con"><div className="cd-row"><button className="cd-f is-dir" aria-expanded={open} onClick={() => setOpen(!open)}><ChevronRight size={12} /><span>Console</span>{l.length > 0 && <small data-bad={bad || undefined}>{bad ? `${bad} ${bad === 1 ? 'mistake' : 'mistakes'}` : l.length}</small>}</button>{open && l.length > 0 && <button className="nle-icon" title="Clear" aria-label="Clear the console" onClick={() => clearLogs(sid)}><Trash2 size={13} /></button>}</div>
    {open && (l.length ? <ul ref={end} className="scroll-thin" role="log">{l.map((x, i) => <li key={i} data-k={x.kind}><button disabled={!x.file || !x.line} onClick={() => go(x.file!, x.line!)}><small>{x.t.toFixed(2)}</small><code>{x.text}</code>{x.times > 1 && <b>{x.times}</b>}</button></li>)}</ul> : <p className="ca-note">What the scene writes with console.log, and its mistakes, stand here while the viewer draws it.</p>)}</div>
}

export type Command = { name: string; keys?: string; run: () => void }
/** One field for everything: a file by its name, a part of this file with @, a line with a colon, a command with >. */
export function Goto({ first, files, marks, commands, open, line, shut }: { first: string; files: string[]; marks: Mark[]; commands: Command[]; open: (f: string) => void; line: (n: number) => void; shut: () => void }) {
  const [q, setQ] = useState(first), [i, setI] = useState(0), field = useRef<HTMLInputElement>(null)
  useEffect(() => { const e = field.current; e?.focus(); e?.setSelectionRange(9, 9) }, [])
  const l = useMemo(() => {
    const w = q.replace(/^[@>:]/, '').trim().toLowerCase(), has = (s: string) => w.split(/\s+/).every((x) => s.toLowerCase().includes(x))
    if (q[0] === ':') { const n = parseInt(w, 10); return n > 0 ? [{ name: `Line ${n}`, note: '', deep: 0, run: () => line(n) }] : [] }
    if (q[0] === '@') return marks.filter((x) => has(x.name)).map((x) => ({ name: x.name, note: String(x.line), deep: w ? 0 : x.deep, run: () => line(x.line) }))
    const c = commands.filter((x) => has(x.name)).map((x) => ({ name: x.name, note: x.keys || '', deep: 0, run: x.run }))
    return q[0] === '>' ? c : [...files.filter(has).map((f) => ({ name: f, note: 'File', deep: 0, run: () => open(f) })), ...c]
  }, [q, files, marks, commands])  // eslint-disable-line react-hooks/exhaustive-deps
  const at = Math.min(i, l.length - 1), go = (x?: { run: () => void }) => { if (x) { shut(); setTimeout(x.run) } }
  return <div className="cd-goto" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) shut() }}><input ref={field} className="field" role="combobox" aria-expanded aria-controls="cd-goto-l" aria-label="Go to a file, a part or a command" placeholder="File, @part, :line or >command" value={q} onChange={(e) => { setQ(e.target.value); setI(0) }}
    onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') shut(); if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setI((at + (e.key === 'ArrowDown' ? 1 : l.length - 1)) % (l.length || 1)) } if (e.key === 'Enter') { e.preventDefault(); go(l[at]) } }} />
    <ul id="cd-goto-l" role="listbox" className="scroll-thin">{l.slice(0, 300).map((x, k) => <li key={k} role="option" aria-selected={k === at} ref={k === at ? (e) => e?.scrollIntoView({ block: 'nearest' }) : undefined} onMouseDown={(e) => { e.preventDefault(); go(x) }}><span style={x.deep ? { paddingLeft: 14 } : undefined}>{x.name}</span><small>{x.note}</small></li>)}{!l.length && <li className="ca-note">Nothing fits.</li>}</ul></div>
}
