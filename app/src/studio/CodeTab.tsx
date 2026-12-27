/** The code of the scenes in this film, beside the picture: files, colors, mistakes with their line. What is typed shows in the viewer at once. */
import { ChevronRight, FilePlus2, FileCode2, FileImage, FileText, FolderClosed, ListChecks, Loader2, Pencil, Plus, Trash2 } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { api, post, toast } from '../api'
import { ask } from '../ConfirmDialog'
import { colorize, langOf } from './colorize'
import { Finds, noteScene, scenesReady, useCodeGoal, useFlush, useScenes, type Found } from './scenes'

const CODE = /\.(html?|css|m?js|jsx|tsx?|json|svg|txt|md|glsl|wgsl|csv)$/i, NAME = /^(?:[A-Za-z0-9_-][A-Za-z0-9_.-]*\/){0,5}[A-Za-z0-9_-][A-Za-z0-9_.-]*$/
const says = (e: any) => String(e?.message || e)

export default function CodeTab({ pid, w, h, at }: { pid: string; w: number; h: number; at: number }) {
  const scenes = useScenes(), goal = useCodeGoal(), [sid, setSid] = useState(goal?.scene || ''), [busy, setBusy] = useState(false)
  useEffect(() => { if (goal) setSid(goal.scene) }, [goal])
  const cur = scenes.find((x) => x.scene === sid) || scenes[0]
  const make = async (react: boolean) => {
    setBusy(true)
    try { const r = await post('/api/scenes', { name: 'New scene', see_through: true, aspect: w / h > 1.4 ? '16:9' : w / h > 0.9 ? '1:1' : w / h > 0.7 ? '4:5' : '9:16', files: react ? { 'scene.tsx': tsx(w, h) } : { 'index.html': page(w, h) } }); await post(`/api/scenes/${r.scene}/place`, { project: pid, start: +at.toFixed(3) }); setSid(r.scene); toast('The scene is on the timeline.') } catch (e) { toast(says(e), false) } finally { setBusy(false) }
  }
  const add = <div className="cd-new"><button className="btn" disabled={busy} onClick={() => void make(false)}>{busy ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}New page</button><button className="btn" disabled={busy} onClick={() => void make(true)}><Plus size={14} />New React scene</button></div>
  if (!cur) return <div className="cd"><h2>Code</h2><p className="ca-note">A scene is a part of the film made from code: a title, a chart, a whole animation. Start one here, or ask your AI app to write one.</p>{add}</div>
  return <div className="cd"><div className="cd-h"><select className="field" aria-label="Scene" value={cur.scene} onChange={(e) => setSid(e.target.value)}>{scenes.map((x) => <option key={x.scene} value={x.scene}>{x.name}</option>)}</select>{add}</div>
    <Files key={cur.scene} sid={cur.scene} rev={cur.rev} bad={cur.bad} busy={cur.busy} goal={goal?.scene === cur.scene ? goal : undefined} /></div>
}

function Files({ sid, rev, bad, busy, goal }: { sid: string; rev: number; bad: string; busy: boolean; goal?: { file?: string; line?: number; n: number } }) {
  const [files, setFiles] = useState<string[]>([]), [path, setPath] = useState(''), [text, setText] = useState(''), [err, setErr] = useState(''), [quick, setQuick] = useState<Found[]>([]), [full, setFull] = useState<Found[] | null>(null), [looking, setLooking] = useState(false)
  const [naming, setNaming] = useState<'' | 'new' | 'move'>(''), [shut, setShut] = useState<Record<string, boolean>>({ assets: true }), kept = useRef(''), typed = useRef(''), now = useRef(''), timer = useRef(0), pad = useRef<Pad>(null), want = useRef(0)
  const list = async () => { const r = await api(`/api/scenes/${sid}`), l = Object.keys(r.files).filter((f) => !f.startsWith('assets/lib/') && !(f === 'scene.js' && 'scene.tsx' in r.files)); setFiles(l.includes('index.html') ? l : ['index.html', ...l]); return { l, page: r['index.html'] as string } }
  const read = async (f: string, page?: string) => (f === 'index.html' ? page ?? (await api(`/api/scenes/${sid}`))['index.html'] : (await api(`/api/scenes/${sid}?path=${encodeURIComponent(f)}`)).text) as string
  const show = (f: string, t: string) => { now.current = f; kept.current = typed.current = t; setPath(f); setText(t); setErr('') }
  const save = async () => { clearTimeout(timer.current); const t = typed.current, f = now.current; if (!f || t === kept.current) return true; try { await post(`/api/scenes/${sid}`, { files: { [f]: t }, quick: true }); noteScene(sid); if (now.current === f) kept.current = t; setErr(''); return true } catch (e) { setErr(says(e)); return false } }
  useFlush(async () => { await save() })
  const open = async (f: string, line = 0) => {
    if (f !== now.current) { if (!(await save()) && !(await ask({ title: 'Leave this file?', text: 'It has a mistake and its last changes are not saved.', yes: 'Leave' }))) return; try { const t = await read(f); show(f, t) } catch (e) { return toast(says(e), false) } }
    want.current = line; pad.current?.go(line)
  }
  useEffect(() => { let on = true; list().then(async ({ l, page }) => { const f = goal?.file || (l.includes('scene.tsx') ? 'scene.tsx' : 'index.html'), t = await read(f, page); if (on) { show(f, t); want.current = goal?.line || 0 } }).catch((e) => on && setErr(says(e))); return () => { on = false } }, [])  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (goal?.file && now.current) void open(goal.file, goal.line) }, [goal?.n])  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (want.current) { pad.current?.go(want.current); want.current = 0 } }, [path, text])
  useEffect(() => { // somebody else changed it: an AI app, a field, another editor
    api<{ found: Found[] }>(`/api/scenes/${sid}/lint?quick=1`).then((r) => setQuick(r.found)).catch(() => {})
    if (rev && now.current) { const f = now.current; void list().catch(() => {}); read(f).then((t) => { if (now.current === f && typed.current === kept.current && t !== kept.current) show(f, t) }).catch(() => {}) }
  }, [rev])  // eslint-disable-line react-hooks/exhaustive-deps
  const type = (t: string) => { typed.current = t; setText(t); setFull(null); clearTimeout(timer.current); timer.current = window.setTimeout(() => void save(), 250) }
  const put = async (body: object, then?: string) => { try { await post(`/api/scenes/${sid}`, { ...body, quick: true }); noteScene(sid); await list(); if (then) { now.current = ''; await open(then) } setNaming(''); return true } catch (e) { toast(says(e), false); return false } }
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
  const said = err || bad
  return <>
    <div className="cd-tree"><div className="cd-th"><b>Files</b><span role="status">{busy ? <><Loader2 size={12} className="animate-spin" />Updating the clip</> : ''}</span>
        <button className="nle-icon" title="New file" aria-label="New file" onClick={() => setNaming('new')}><FilePlus2 size={14} /></button><button className="nle-icon" title="Rename this file" aria-label="Rename this file" disabled={main || !path} onClick={() => setNaming('move')}><Pencil size={13} /></button><button className="nle-icon" title="Delete this file" aria-label="Delete this file" disabled={main || !path} onClick={() => void drop()}><Trash2 size={13} /></button></div>
      {naming && <input autoFocus className="field" aria-label={naming === 'new' ? 'Name of the new file' : 'New name'} placeholder="components/Title.tsx" defaultValue={naming === 'move' ? path : ''} onBlur={() => setNaming('')} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') void named(e.currentTarget.value); if (e.key === 'Escape') setNaming('') }} />}
      <ul>{groups.map(([d, l]) => <li key={d}>{d && <button className="cd-f is-dir" aria-expanded={!shut[d]} onClick={() => setShut({ ...shut, [d]: !shut[d] })}><ChevronRight size={12} /><FolderClosed size={13} /><span>{d}</span><small>{l.length}</small></button>}
        {!(d && shut[d]) && <ul>{l.map((f) => { const n = f.slice(d ? d.length + 1 : 0), Ic = CODE.test(f) ? (/\.(txt|md|csv)$/i.test(f) ? FileText : FileCode2) : FileImage; return <li key={f}><button className="cd-f" style={d ? { paddingLeft: 26 } : undefined} aria-current={f === path || undefined} title={CODE.test(f) ? f : `Write ${f} at the cursor`} onClick={() => (CODE.test(f) ? void open(f) : pad.current?.write(f))}><Ic size={13} /><span>{n}</span></button></li> })}</ul>}</li>)}</ul></div>
    <Pad ref={pad} file={path} text={text} set={type} save={() => void save()} marks={marks} />
    {said && <p className="ca-note is-bad" role="alert">{said}</p>}
    <div className="cd-foot"><button className="btn" disabled={looking} onClick={() => void check()}>{looking ? <Loader2 size={14} className="animate-spin" /> : <ListChecks size={14} />}Check the scene</button>{full && !full.length && <span role="status">No mistakes were found.</span>}</div>
    {found.length > 0 && <Finds l={found} go={(f) => void open(f.file || 'index.html', f.line || 1)} />}
  </>
}

type Pad = { go: (line: number) => void; write: (s: string) => void }
const LH = 19
/** A text field with the same text in colors behind it. Both are as large as the code, so they never drift apart. */
function Pad({ ref, file, text, set, save, marks }: { ref: React.Ref<Pad>; file: string; text: string; set: (t: string) => void; save: () => void; marks: Map<number, string> }) {
  const area = useRef<HTMLTextAreaElement>(null), box = useRef<HTMLDivElement>(null), leave = useRef(false), [hot, setHot] = useState(0), lang = langOf(file), n = useMemo(() => text.split('\n').length, [text]), html = useMemo(() => colorize(text, lang) + '\n', [text, lang])
  const write = (s: string) => { const e = area.current; if (e) { e.focus({ preventScroll: true }); document.execCommand('insertText', false, s) } }  // keeps the field's own undo
  const api_: Pad = { write, go: (line) => { const e = area.current, b = box.current; if (!e || !b || !line) return; const l = e.value.split('\n'), a = l.slice(0, line - 1).join('\n').length + (line > 1 ? 1 : 0); e.focus({ preventScroll: true }); e.setSelectionRange(a, a); setHot(line); b.scrollTo({ top: Math.max(0, (line - 5) * LH), left: 0 }) } }
  useLayoutEffect(() => { if (typeof ref === 'function') { ref(api_); return () => { ref(null) } } if (ref) (ref as React.RefObject<Pad | null>).current = api_ })
  useEffect(() => { setHot(0); box.current?.scrollTo(0, 0) }, [file])
  const key = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    e.stopPropagation(); const t = e.currentTarget, v = t.value, a = t.selectionStart, b = t.selectionEnd
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); return save() }
    if (e.key === 'Escape') { leave.current = true; return }
    if (e.key === 'Tab' && !leave.current && !e.ctrlKey && !e.altKey) {
      e.preventDefault(); const from = v.lastIndexOf('\n', a - 1) + 1
      if (a === b && !e.shiftKey) return write('  ')
      const part = v.slice(from, b), next = part.split('\n').map((x) => (e.shiftKey ? x.replace(/^ {1,2}|^\t/, '') : x && '  ' + x)).join('\n'); if (next === part) return
      t.setSelectionRange(from, b); document.execCommand('insertText', false, next); t.setSelectionRange(a === b ? Math.max(from, a - (part.length - next.length)) : from, a === b ? Math.max(from, a - (part.length - next.length)) : from + next.length); return
    }
    if (e.key === 'Enter' && a === b && !e.nativeEvent.isComposing && !e.ctrlKey) { const line = v.slice(v.lastIndexOf('\n', a - 1) + 1, a), pad = line.match(/^[ \t]*/)![0], more = /[{([>]\s*$/.test(line) && !/\/>\s*$|<\/[^>]+>\s*$|=>\s*$/.test(line); if (pad || more) { e.preventDefault(); write('\n' + pad + (more ? '  ' : '')) } }
    leave.current = false
  }
  return <div className="cd-pad" ref={box} style={{ '--lh': `${LH}px` } as React.CSSProperties}><div className="cd-in">
    <div className="cd-no" aria-hidden>{Array.from({ length: n }, (_, i) => <span key={i} data-k={marks.get(i + 1)} data-hot={hot === i + 1 || undefined}>{i + 1}</span>)}</div>
    <div className="cd-text">{hot > 0 && hot <= n && <i className="cd-hot" style={{ top: (hot - 1) * LH + 10 }} />}<pre aria-hidden dangerouslySetInnerHTML={{ __html: html }} /><textarea ref={area} wrap="off" spellCheck={false} autoCapitalize="off" autoCorrect="off" aria-label={file ? `Code of ${file}` : 'Code'} title="" value={text} onKeyDown={key} onChange={(e) => { setHot(0); set(e.target.value) }} /></div>
  </div></div>
}

const page = (w: number, h: number) => `<!doctype html>
<html lang="en"><head><meta charset="UTF-8">
<script src="assets/lib/motion.js"></script>
<style>
  html, body { margin: 0; overflow: hidden }
  h1 { position: absolute; left: 8%; right: 8%; top: 40%; margin: 0; font: 900 ${Math.round(Math.min(w, h) / 9)}px Inter; color: #fff; text-shadow: 0 4px 24px #0008 }
</style></head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="4" data-width="${w}" data-height="${h}" data-fps="30">
  <h1 id="title">Your title</h1>
</div>
<script>
  window.__timelines = window.__timelines || {}
  const tl = motion.timeline({ paused: true })
  tl.fromTo('#title', { y: 80, opacity: 0 }, { y: 0, opacity: 1, duration: 0.6, ease: 'power3.out' }, 0.2)
  tl.to('#title', { x: 60, duration: 3, ease: 'none' }, 0.8)
  window.__timelines['main'] = tl
</script>
</body></html>
`
const tsx = (w: number, h: number) => `import { AbsoluteFill, spring, useCurrentFrame, useVideoConfig } from "fulato"

export default function Scene() {
  const frame = useCurrentFrame(), { fps } = useVideoConfig()
  const s = spring({ frame, fps })
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center" }}>
      <h1 style={{ margin: 0, color: "#fff", fontSize: ${Math.round(Math.min(w, h) / 9)}, transform: \`scale(\${s})\`, textShadow: "0 4px 24px #0008" }}>Your title</h1>
    </AbsoluteFill>
  )
}
`
