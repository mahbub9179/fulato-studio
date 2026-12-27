/** The code of the film, beside the picture: the files of every scene, and the whole timeline as one file. What is typed shows in the viewer at once. */
import { ChevronRight, FilePlus2, FileCode2, FileImage, FileText, FolderClosed, FolderOpen, History, Keyboard, ListChecks, Loader2, Maximize2, Minimize2, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { api, post, toast } from '../api'
import { ask } from '../ConfirmDialog'
import type { Project, Sel } from '../edit/model'
import { starts } from '../edit/times'
import { outline } from './code/know'
import { Pad, type History as Past } from './code/Pad'
import { Console, Goto, SearchAll, Versions, type Command } from './code/Side'
import { page, tsx } from './code/start'
import { Finds, here, noteScene, scenesReady, settle, useCodeGoal, useFlush, useScenes, type Found } from './scenes'

const CODE = /\.(html?|css|m?js|jsx|tsx?|json|svg|txt|md|glsl|wgsl|csv)$/i, NAME = /^(?:[A-Za-z0-9_-][A-Za-z0-9_.-]*\/){0,5}[A-Za-z0-9_-][A-Za-z0-9_.-]*$/, FILM = 'film'
const says = (e: any) => String(e?.message || e), MAC = /Mac|iPhone|iPad/.test(navigator.platform), k = (s: string) => (MAC ? s.replace('Ctrl', '⌘').replace('Alt', '⌥').replace('Shift', '⇧') : s)
const KEYS: [string, string][] = [['Ctrl+S', 'Save'], ['Ctrl+Space', 'Suggest'], ['Tab', 'Take a suggestion, or go to the next place in it'], ['Ctrl+P', 'Go to a file, a part or a command'], ['Ctrl+F', 'Find in this file'], ['Ctrl+H', 'Replace in this file'], ['Ctrl+Shift+F', 'Search in all files'], ['Ctrl+D', 'Choose the word, then the next one like it'], ['Ctrl+/', 'Comment on or off'], ['Alt+Up, Alt+Down', 'Move the line'], ['Shift+Alt+Down', 'Copy the line below'], ['Ctrl+Shift+K', 'Delete the line'], ['Shift+Alt+F', 'Tidy up the indents'], ['Ctrl+Z, Ctrl+Y', 'Undo, redo'], ['Esc, then Tab', 'Leave the field']]
type Where = { file?: string; line: number; to: number; selected: string }
type Q = { pid: string; p: Project; commit: (p: Project) => void; sel: Sel; setSel: (s: Sel) => void; seek: (t: number) => void; at: number }

export default function CodeTab(q: Q) {
  const { pid, p: { w, h }, at } = q
  const scenes = useScenes(), goal = useCodeGoal(), [sid, setSid] = useState(goal?.scene || ''), [busy, setBusy] = useState(false), [big, setBig] = useState(() => localStorage.getItem('fulato-code-big') === '1'), root = useRef<HTMLDivElement>(null)
  useEffect(() => { if (goal) setSid(goal.scene) }, [goal])
  useEffect(() => { const e = root.current?.closest<HTMLElement>('.cd-aside'); if (!e) return; e.dataset.big = big ? '1' : ''; return () => { delete e.dataset.big } }, [big])
  const cur = sid === FILM ? undefined : scenes.find((x) => x.scene === sid) || scenes[0]
  // an AI app that is asked about “this” knows which lines are meant
  const eye = useRef(0), tell = (x: (Where & { scene?: string }) | null) => { clearTimeout(eye.current); eye.current = window.setTimeout(() => void post(`/api/eye/${pid}`, { code: x && { scene: x.scene, file: x.file, line: x.line, ...(x.selected ? { to_line: x.to, selected: x.selected.slice(0, 2000) } : {}) } }).catch(() => {}), x ? 700 : 0) }
  useEffect(() => () => tell(null), [])  // eslint-disable-line react-hooks/exhaustive-deps
  const make = async (react: boolean) => {
    setBusy(true)
    try { const r = await post('/api/scenes', { name: 'New scene', see_through: true, aspect: w / h > 1.4 ? '16:9' : w / h > 0.9 ? '1:1' : w / h > 0.7 ? '4:5' : '9:16', files: react ? { 'scene.tsx': tsx(w, h) } : { 'index.html': page(w, h) } }); await post(`/api/scenes/${r.scene}/place`, { project: pid, start: +at.toFixed(3) }); setSid(r.scene); toast('The scene is on the timeline.') } catch (e) { toast(says(e), false) } finally { setBusy(false) }
  }
  const add = <div className="cd-new"><button className="btn" disabled={busy} onClick={() => void make(false)}>{busy ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}New page</button><button className="btn" disabled={busy} onClick={() => void make(true)}><Plus size={14} />New React scene</button></div>
  const wide = <button className="nle-icon cd-big" aria-pressed={big} title={big ? 'Smaller' : 'More room for the code'} aria-label={big ? 'Smaller' : 'More room for the code'} onClick={() => { localStorage.setItem('fulato-code-big', big ? '0' : '1'); setBig(!big) }}>{big ? <Minimize2 size={15} /> : <Maximize2 size={15} />}</button>
  return <div className="cd" ref={root}><div className="cd-h"><select className="field" aria-label="Scene" value={cur?.scene || FILM} onChange={(e) => setSid(e.target.value)}><option value={FILM}>The whole film</option>{scenes.length > 0 && <optgroup label="Scenes">{scenes.map((x) => <option key={x.scene} value={x.scene}>{x.name}</option>)}</optgroup>}</select>{add}{wide}</div>
    {cur ? <Files key={cur.scene} sid={cur.scene} rev={cur.rev} bad={cur.bad} busy={cur.busy} old={cur.old} goal={goal?.scene === cur.scene ? goal : undefined} tell={(x) => tell({ ...x, scene: cur.scene })} /> : <Film {...q} tell={(x) => tell({ ...x, file: 'film.json' })} />}</div>
}

/** The timeline as one file: clips, texts, overlays, sounds, tracks. It is put into the film when the person says so, as one step that Undo takes back. */
function Film({ pid, p, commit, sel, setSel, seek, tell }: Q & { tell: (x: Where) => void }) {
  const [text, setText] = useState(''), [err, setErr] = useState(''), [said, setSaid] = useState<string[]>([]), [busy, setBusy] = useState(false), kept = useRef(''), typed = useRef(''), hist = useRef<Past>(new Map()), pad = useRef<Pad>(null), spot = useRef(0), chose = useRef(''), [go, setGo] = useState<string | null>(null)
  const dirty = text !== kept.current, cut = useRef(p); cut.current = p
  const show = (t: string) => { kept.current = typed.current = t; setText(t) }
  useEffect(() => { // the film was changed elsewhere: by hand, by undo, by an AI app
    let on = true
    const h = setTimeout(() => void post(`/api/video/studio/projects/${pid}/code`, { cut: p }).then((r) => { if (on && typed.current === kept.current) show(r.text) }).catch((e) => on && setErr(says(e))), text ? 250 : 0)
    return () => { on = false; clearTimeout(h) }
  }, [p, pid])  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { // what is chosen on the timeline stands in the middle of the code
    if (!sel || !text || dirty || chose.current === sel.id) return
    const i = text.split('\n').findIndex((s) => s.includes(`"id": "${sel.id}"`)); if (i >= 0 && !document.activeElement?.closest('.cd')) { chose.current = sel.id; pad.current?.go(i + 1); (document.activeElement as HTMLElement)?.blur() }
  }, [sel?.id, text])  // eslint-disable-line react-hooks/exhaustive-deps
  const put = async () => {
    if (typed.current === kept.current) return; const t = typed.current; setBusy(true)
    try { const r = await post(`/api/video/studio/projects/${pid}/code`, { cut: cut.current, text: t }); setErr(''); setSaid(r.said); if (typed.current === t) show(r.text); commit({ ...cut.current, ...r.cut }); toast(r.ids.length === 1 ? 'One item was changed.' : `The film was changed (${r.ids.length} items).`) } catch (e) { setErr(says(e)); setSaid([]) } finally { setBusy(false) }
  }
  const at = (): { kind: NonNullable<Sel>['kind']; id: string; t: number } | null => { // the item the caret is in
    let id = '', list = ''; for (const s of text.slice(0, text.indexOf('\n', spot.current) < 0 ? undefined : text.indexOf('\n', spot.current)).split('\n')) { const g = s.match(/^ {2}"(\w+)"/); if (g) { list = g[1]; id = '' } if (/^ {4}\{/.test(s)) id = s.match(/"id": "([^"]+)"/)?.[1] || ''; else if (/^ {6}"id"/.test(s)) id = s.match(/"id": "([^"]+)"/)?.[1] || '' }
    const kind = ({ clips: 'clip', texts: 'text', overlays: 'overlay', audio: 'audio', adjust: 'adjust' } as const)[list as 'clips']; if (!id || !kind) return null
    const i = p.clips.findIndex((x) => x.id === id), x: any = [...p.texts, ...(p.overlays || []), ...p.audio, ...(p.adjust || [])].find((y) => y.id === id); return i >= 0 ? { kind, id, t: starts(p)[i] } : x ? { kind, id, t: x.start } : null
  }
  const find = () => { const x = at(); if (!x) return toast('Put the cursor into an item first.', false); chose.current = x.id; setSel({ kind: x.kind, id: x.id }); seek(x.t + 0.05) }
  const line = +(err.match(/^Line (\d+)/)?.[1] || 0), marks = useMemo(() => new Map(line ? [[line, 'error']] : []), [line]), parts = useMemo(() => (go === null ? [] : outline(text, 'film.json')), [go, text])
  const keys = (e: React.KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') { e.preventDefault(); e.stopPropagation(); setGo('@') } }
  return <div className="cd-main" onKeyDownCapture={keys}><div className="cd-work">
    <div className="cd-tools"><b>film.json</b><span className="cd-gap" /><button className="nle-icon" title={k('Find (Ctrl+F)')} aria-label="Find" onClick={() => pad.current?.run('find')}><Search size={14} /></button><Help /></div>
    {go !== null && <Goto first={go} files={[]} marks={parts} commands={[]} open={() => {}} line={(n) => pad.current?.go(n)} shut={() => setGo(null)} />}
    <Pad ref={pad} file="film.json" text={text} set={(t) => { typed.current = t; setText(t); setErr('') }} save={() => void put()} marks={marks} hist={hist.current} onAt={(x) => { spot.current = x.at; tell(x) }} tall />
    {err && <p className="ca-note is-bad" role="alert">{err}{line > 0 && <button className="ca-mini" onClick={() => pad.current?.go(line)}>Go there</button>}</p>}
    {said.length > 0 && <ul className="cd-said">{said.map((x, i) => <li key={i}>{x}</li>)}</ul>}
    <div className="cd-foot"><button className="btn btn-primary" disabled={!dirty || busy} onClick={() => void put()}>{busy && <Loader2 size={14} className="animate-spin" />}Put into the film</button><button className="btn" disabled={!dirty} onClick={() => { setErr(''); show(kept.current) }}>Discard</button><button className="btn" onClick={find}>Show on the timeline</button></div>
  </div></div>
}

function Help() {
  const [open, setOpen] = useState(false)
  return <div className="cd-help" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }} onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false) }}><button className="nle-icon" title="Keyboard shortcuts" aria-label="Keyboard shortcuts" aria-expanded={open} onClick={() => setOpen(!open)}><Keyboard size={15} /></button>
    {open && <dl tabIndex={-1}>{KEYS.map(([a, b]) => <div key={a}><dt>{b}</dt><dd>{k(a)}</dd></div>)}</dl>}</div>
}

function Files({ sid, rev, bad, busy, old, goal, tell }: { sid: string; rev: number; bad: string; busy: boolean; old: boolean; goal?: { file?: string; line?: number; n: number }; tell: (x: Where) => void }) {
  const [files, setFiles] = useState<string[]>([]), [path, setPath] = useState(''), [text, setText] = useState(''), [err, setErr] = useState(''), [quick, setQuick] = useState<Found[]>([]), [full, setFull] = useState<Found[] | null>(null), [looking, setLooking] = useState(false)
  const [naming, setNaming] = useState<'' | 'new' | 'move'>(''), [shut, setShut] = useState<Record<string, boolean>>({ assets: true }), kept = useRef(''), typed = useRef(''), now = useRef(''), timer = useRef(0), pad = useRef<Pad>(null), want = useRef<[number, number, number]>([0, 0, 0]), hist = useRef<Past>(new Map())
  const [tabs, setTabs] = useState<string[]>([]), [side, setSide] = useState<'' | 'search' | 'versions'>(''), [go, setGo] = useState<string | null>(null), word = useRef('')
  const list = async () => { const r = await api(`/api/scenes/${sid}`), l = Object.keys(r.files).filter((f) => !f.startsWith('assets/lib/') && !(f === 'scene.js' && 'scene.tsx' in r.files)); setFiles(l.includes('index.html') ? l : ['index.html', ...l]); return { l, page: r['index.html'] as string } }
  const read = async (f: string, page?: string) => (f === 'index.html' ? page ?? (await api(`/api/scenes/${sid}`))['index.html'] : (await api(`/api/scenes/${sid}?path=${encodeURIComponent(f)}`)).text) as string
  const show = (f: string, t: string) => { now.current = f; kept.current = typed.current = t; setPath(f); setText(t); setErr(''); setTabs((l) => (l.includes(f) ? l : [...l, f].slice(-8))) }
  const save = async () => { clearTimeout(timer.current); const t = typed.current, f = now.current; if (!f || t === kept.current) return true; try { await post(`/api/scenes/${sid}`, { files: { [f]: t }, quick: true }); noteScene(sid); if (now.current === f) kept.current = t; setErr(''); return true } catch (e) { setErr(says(e)); return false } }
  useFlush(async () => { await save() })
  const open = async (f: string, line = 0, col = 0, len = 0) => {
    if (side === 'versions') setSide('')
    if (f !== now.current) { if (!(await save()) && !(await ask({ title: 'Leave this file?', text: 'It has a mistake and its last changes are not saved.', yes: 'Leave' }))) return; try { const t = await read(f); show(f, t) } catch (e) { return toast(says(e), false) } }
    want.current = [line, col, len]; pad.current?.go(line, col, len)
  }
  useEffect(() => { let on = true; list().then(async ({ l, page }) => { const f = goal?.file || (l.includes('scene.tsx') ? 'scene.tsx' : 'index.html'), t = await read(f, page); if (on) { show(f, t); want.current = [goal?.line || 0, 0, 0] } }).catch((e) => on && setErr(says(e))); return () => { on = false } }, [])  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (goal?.file && now.current) void open(goal.file, goal.line) }, [goal?.n])  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (want.current[0]) { pad.current?.go(...want.current); want.current = [0, 0, 0] } }, [path, text])
  useEffect(() => { // somebody else changed it: an AI app, a field, another editor
    api<{ found: Found[] }>(`/api/scenes/${sid}/lint?quick=1`).then((r) => setQuick(r.found)).catch(() => {})
    if (rev && now.current) { const f = now.current; void list().catch(() => {}); read(f).then((t) => { if (now.current === f && typed.current === kept.current && t !== kept.current) show(f, t) }).catch(() => {}) }
  }, [rev])  // eslint-disable-line react-hooks/exhaustive-deps
  const type = (t: string) => { typed.current = t; setText(t); setFull(null); clearTimeout(timer.current); timer.current = window.setTimeout(() => void save(), 250) }
  const put = async (body: object, then?: string) => { try { await post(`/api/scenes/${sid}`, { ...body, quick: true }); noteScene(sid); const { l } = await list(); setTabs((x) => x.filter((y) => l.includes(y) || y === 'index.html')); if (then) { now.current = ''; await open(then) } setNaming(''); return true } catch (e) { toast(says(e), false); return false } }
  const named = async (v: string) => {
    const f = v.trim().replace(/^\.?\//, ''); if (!f || naming === 'move' && f === path) return setNaming('')
    if (!NAME.test(f) || !CODE.test(f)) return toast('Use letters, digits, - and _ with an ending such as .tsx, .css or .js.', false)
    if (files.includes(f)) return toast('There is a file with this name.', false)
    if (!(await save())) return
    if (naming === 'new') await put({ files: { [f]: '' } }, f); else await put({ files: { [f]: typed.current }, remove: [path] }, f)
  }
  const drop = async () => { if (await ask({ title: `Delete ${path}?`, text: 'The file is taken out of this scene. This can\'t be undone.', yes: 'Delete', danger: true })) { clearTimeout(timer.current); typed.current = kept.current; await put({ remove: [path] }, files.includes('scene.tsx') ? 'scene.tsx' : 'index.html') } }
  const check = async () => { if (!(await save())) return; setLooking(true); try { await scenesReady(); setFull((await api<{ found: Found[] }>(`/api/scenes/${sid}/lint`)).found) } catch (e) { setErr(says(e)) } finally { setLooking(false) } }
  const main = path === 'index.html' || path === 'scene.tsx', found = full || quick, marks = useMemo(() => new Map(found.filter((f) => (f.file || 'index.html') === path && f.line).map((f) => [f.line!, f.level])), [found, path])
  const groups = useMemo(() => { const g = new Map<string, string[]>(); for (const f of [...files].sort((a, b) => +a.includes('/') - +b.includes('/') || a.localeCompare(b))) { const d = f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : ''; g.set(d, [...(g.get(d) || []), f]) } return [...g] }, [files])
  const said = err || bad, code = files.filter((f) => CODE.test(f))
  const closeTab = (f: string) => { const l = tabs.filter((x) => x !== f); setTabs(l); if (f === path) { const to = l.at(-1) || (files.includes('scene.tsx') ? 'scene.tsx' : 'index.html'); void open(to) } }
  const all = async () => { await save(); setSide('search') }
  const commands: Command[] = [{ name: 'Save', keys: 'Ctrl+S', run: () => void save() }, { name: 'Find in this file', keys: 'Ctrl+F', run: () => pad.current?.run('find') }, { name: 'Replace in this file', keys: 'Ctrl+H', run: () => pad.current?.run('replace') }, { name: 'Search in all files', keys: 'Ctrl+Shift+F', run: () => void all() }, { name: 'Go to a part of this file', keys: 'Ctrl+Shift+O', run: () => setGo('@') }, { name: 'Tidy up the indents', keys: 'Shift+Alt+F', run: () => pad.current?.run('tidy') }, { name: 'Comment on or off', keys: 'Ctrl+/', run: () => pad.current?.run('comment') }, { name: 'Earlier versions', run: () => void save().then(() => setSide('versions')) }, { name: 'New file', run: () => setNaming('new') }, { name: 'Check the scene', run: () => void check() }].map((x) => ({ ...x, keys: x.keys && k(x.keys) }))
  const keys = (e: React.KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return
    const c = e.key.toLowerCase(), does = c === 'p' ? () => setGo(e.shiftKey ? '>' : '') : e.shiftKey && c === 'o' ? () => setGo('@') : e.shiftKey && c === 'f' ? () => void all() : null
    if (does) { e.preventDefault(); e.stopPropagation(); does() }
  }
  const parts = useMemo(() => (go === null ? [] : outline(text, path)), [go, text, path])
  return <div className="cd-main" onKeyDownCapture={keys}>
    <div className="cd-tree"><div className="cd-th"><b>Files</b><span role="status">{busy ? <><Loader2 size={12} className="animate-spin" />Updating the clip</> : old ? <button className="ca-mini" title="The clip on the timeline is older than this code" onClick={() => void settle(sid)}>Update the clip</button> : ''}</span>
        <button className="nle-icon" title="New file" aria-label="New file" onClick={() => setNaming('new')}><FilePlus2 size={14} /></button><button className="nle-icon" title="Rename this file" aria-label="Rename this file" disabled={main || !path} onClick={() => setNaming('move')}><Pencil size={13} /></button><button className="nle-icon" title="Delete this file" aria-label="Delete this file" disabled={main || !path} onClick={() => void drop()}><Trash2 size={13} /></button></div>
      {naming && <input autoFocus className="field" aria-label={naming === 'new' ? 'Name of the new file' : 'New name'} placeholder="components/Title.tsx" defaultValue={naming === 'move' ? path : ''} onBlur={() => setNaming('')} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') void named(e.currentTarget.value); if (e.key === 'Escape') setNaming('') }} />}
      <ul>{groups.map(([d, l]) => <li key={d}>{d && <button className="cd-f is-dir" aria-expanded={!shut[d]} onClick={() => setShut({ ...shut, [d]: !shut[d] })}><ChevronRight size={12} /><FolderClosed size={13} /><span>{d}</span><small>{l.length}</small></button>}
        {!(d && shut[d]) && <ul>{l.map((f) => { const n = f.slice(d ? d.length + 1 : 0), Ic = CODE.test(f) ? (/\.(txt|md|csv)$/i.test(f) ? FileText : FileCode2) : FileImage; return <li key={f}><button className="cd-f" style={d ? { paddingLeft: 26 } : undefined} aria-current={f === path || undefined} title={CODE.test(f) ? f : `Write ${f} at the cursor`} onClick={() => (CODE.test(f) ? void open(f) : pad.current?.write(f))}><Ic size={13} /><span>{n}</span></button></li> })}</ul>}</li>)}</ul></div>
    <div className="cd-work">
    <div className="cd-tools"><div className="cd-tabs scroll-thin" role="tablist" aria-label="Open files">{tabs.map((f) => <span key={f} data-on={f === path || undefined}><button role="tab" aria-selected={f === path} title={f} onClick={() => void open(f)}>{f.split('/').at(-1)}</button>{tabs.length > 1 && <button className="cd-x" aria-label={`Close ${f}`} onClick={() => closeTab(f)}><X size={12} /></button>}</span>)}</div>
      <button className="nle-icon" aria-pressed={side === 'search'} title={k('Search in all files (Ctrl+Shift+F)')} aria-label="Search in all files" onClick={() => (side === 'search' ? setSide('') : void all())}><Search size={14} /></button><button className="nle-icon" aria-pressed={side === 'versions'} title="Earlier versions" aria-label="Earlier versions" onClick={() => (side === 'versions' ? setSide('') : void save().then(() => setSide('versions')))}><History size={14} /></button>{here() && <button className="nle-icon" title="Open the folder, to use another editor" aria-label="Open the folder" onClick={() => void post(`/api/scenes/${sid}/reveal`, {}).catch((e) => toast(says(e), false))}><FolderOpen size={14} /></button>}<Help /></div>
    {go !== null && <Goto first={go} files={code} marks={parts} commands={commands} open={(f) => void open(f)} line={(n) => pad.current?.go(n)} shut={() => setGo(null)} />}
    {side === 'search' && <SearchAll sid={sid} first={word.current} save={save} open={(f, l, c, n) => void open(f, l, c, n)} />}
    {side === 'versions' ? <Versions sid={sid} rev={rev} done={() => setSide('')} /> : <Pad ref={pad} file={path} text={text} set={type} save={() => void save()} marks={marks} files={files} hist={hist.current} onAt={(x) => { word.current = x.selected && !x.selected.includes('\n') ? x.selected : ''; tell({ ...x, file: path }) }} />}
    {said && <p className="ca-note is-bad" role="alert">{said}</p>}
    <div className="cd-foot"><button className="btn" disabled={looking} onClick={() => void check()}>{looking ? <Loader2 size={14} className="animate-spin" /> : <ListChecks size={14} />}Check the scene</button>{full && !full.length && <span role="status">No mistakes were found.</span>}</div>
    {found.length > 0 && <Finds l={found} go={(f) => void open(f.file || 'index.html', f.line || 1)} />}
    <Console sid={sid} go={(f, l) => { if (files.includes(f)) void open(f, l) }} /></div>
  </div>
}
