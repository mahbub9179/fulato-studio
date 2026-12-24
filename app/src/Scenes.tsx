import { ArrowLeft, Check, Code2, Eye, Film, Loader2, Plus, Search, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api, mediaUrl, post, toast } from './api'
import { ask } from './ConfirmDialog'

type Scene = { id: string; name: string; w: number; h: number; seconds: number; see_through?: boolean; media?: string; by?: string }
type Block = { name: string; title: string; kind: string; about: string; size?: string; seconds?: number }
export type Value = { id: string; type: string; label?: string; value: any; min?: number; max?: number; step?: number; options?: ({ value: string; label?: string } | string)[] }
type Open = { scene: string; name: string; size: string; seconds: number; see_through: boolean; files: Record<string, number>; 'index.html': string; blocks: Record<string, Value[]>; own: Value[] }
type Note = { what: string; where?: string; fix?: string }
const GROUPS = ['titles', 'names', 'captions', 'charts and maps', 'phones and social', 'overlays', 'transitions', 'backgrounds', '3D', 'pictures', 'hand drawn', 'logos', 'code', 'reveals', 'movement']
export const nice = (s: string) => s.replace(/[-_]/g, ' ').replace(/^./, (c) => c.toUpperCase())

/** Videos made from code: ready blocks with values to fill in, or a page written by hand or by an AI app. */
export default function Scenes() {
  const [list, setList] = useState<Scene[] | null>(null), [q, setQ] = useState(''), [found, setFound] = useState<Block[]>([]), [err, setErr] = useState(''), [busy, setBusy] = useState(''), [shape, setShape] = useState('16:9'), [id, setId] = useState('')
  const load = () => api<{ scenes: Scene[] }>('/api/scenes').then((r) => setList(r.scenes)).catch((e) => setErr(String(e.message || e)))
  useEffect(() => { if (!id) void load() }, [id])
  useEffect(() => {
    let on = true
    const t = setTimeout(() => api<{ found?: Block[] }>(`/api/scenes/blocks?search=${encodeURIComponent(q.trim() || 'titles')}`).then((r) => { if (on) { setFound(r.found || []); setErr('') } }).catch((e) => on && setErr(String(e.message || e))), q ? 250 : 0)
    return () => { on = false; clearTimeout(t) }
  }, [q])
  const make = async (b: Block | null) => {
    setBusy(b?.name || 'new')
    try { const r = await post('/api/scenes', b ? { name: b.title, blocks: [b.name], aspect: shape } : { name: 'New scene', files: { 'index.html': BLANK } }); setId(r.scene) } catch (e: any) { toast(String(e.message || e), false) } finally { setBusy('') }
  }
  if (id) return <SceneView id={id} onBack={() => setId('')} />
  return <div className="ca sc">
    <div className="ca-top"><div><h1>Scenes</h1><p>Animated pictures made from code: titles, charts, maps, phone screens, 3D. Take a ready block and fill in your words, or ask your AI app to write one.</p></div>
      <button className="btn" disabled={!!busy} onClick={() => make(null)}>{busy === 'new' ? <Loader2 size={15} className="animate-spin" /> : <Code2 size={15} />}Write one by hand</button></div>
    {list && list.length > 0 && <section><h2>Your scenes</h2><ul className="sc-mine">{list.map((s) => <li key={s.id}><button onClick={() => setId(s.id)}>
      <span className="sc-pic">{s.media ? <img src={mediaUrl(`/api/video/studio/media/${s.media}/thumb`)} alt="" loading="lazy" /> : <Code2 size={22} />}</span><b>{s.name}</b><small>{s.seconds} s, {s.w}×{s.h}{s.see_through ? ', see-through' : ''}</small></button></li>)}</ul></section>}
    <section><h2>Ready blocks</h2>
      <div className="sc-row"><div className="sc-find"><Search size={16} /><input className="field" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the blocks: chart, map, phone, title…" aria-label="Search blocks" /></div><label className="sc-shape">Shape<select className="field" value={shape} onChange={(e) => setShape(e.target.value)} title="For blocks that fit any shape">{['16:9', '9:16', '1:1', '4:5'].map((x) => <option key={x}>{x}</option>)}</select></label></div>
      <div className="sc-tags">{GROUPS.map((g) => <button key={g} className="ca-mini" aria-pressed={q === g} onClick={() => setQ(q === g ? '' : g)}>{nice(g)}</button>)}</div>
      {err ? <p className="ca-note is-bad" role="alert">{err}</p> : <ul className="sc-blocks">{found.map((b) => <li key={b.name}><div><b>{b.title}</b><p>{b.about}</p><small>{[b.size === 'any' ? 'Fits any shape' : b.size?.replace('x', '×'), b.seconds && `${Math.round(b.seconds * 10) / 10} s`].filter(Boolean).join(', ')}</small></div>
        <button className="ca-mini" disabled={!!busy} onClick={() => make(b)}>{busy === b.name ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />}Use</button></li>)}
        {!found.length && <li className="ca-empty">Nothing found. Try another word.</li>}</ul>}
      <p className="ca-sub sc-from">Every block is made for the studio, fits any shape, and works without the internet.</p></section>
  </div>
}

function SceneView({ id, onBack }: { id: string; onBack: () => void }) {
  const [s, setS] = useState<Open | null>(null), [vals, setVals] = useState<Record<string, Record<string, any>>>({}), [path, setPath] = useState('index.html'), [code, setCode] = useState(''), [was, setWas] = useState('')
  const [pics, setPics] = useState<{ at: number; src: string }[]>([]), [notes, setNotes] = useState<{ errors?: Note[]; warnings?: Note[] }>({}), [busy, setBusy] = useState(''), [err, setErr] = useState(''), [media, setMedia] = useState(''), [name, setName] = useState('')
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const load = async (at?: string) => {
    const r = await api<Open>(`/api/scenes/${id}`), p = at && at in r.files ? at : 'scene.tsx' in r.files ? 'scene.tsx' : 'index.html'
    const text = p === 'index.html' ? r['index.html'] : (await api(`/api/scenes/${id}?path=${encodeURIComponent(p)}`)).text
    setS(r); setName(r.name); setCode(text); setWas(text); setPath(p); setVals({})
  }
  const look = async () => { setBusy('look'); try { const r = await post(`/api/scenes/${id}/look`, {}); if (alive.current) setPics(r.frames) } catch (e: any) { toast(String(e.message || e), false) } finally { if (alive.current) setBusy('') } }
  useEffect(() => { load().then(look).catch((e) => setErr(String(e.message || e))) }, [id])
  const changed = Object.keys(vals).length > 0 || code !== was || (s && name.trim() && name !== s.name)
  const save = async () => {
    setBusy('save')
    try {
      const own = vals.__own, rest = Object.fromEntries(Object.entries(vals).filter(([k]) => k !== '__own'))
      if (code !== was || name !== s!.name) setNotes(await post(`/api/scenes/${id}`, { name, ...(code !== was ? { files: { [path]: code } } : {}) }))
      if (Object.keys(rest).length) setNotes(await post(`/api/scenes/${id}`, { values: rest }))
      if (own) setNotes(await post(`/api/scenes/${id}`, { values: own }))
      setMedia(''); await load(path); await look()
      return true
    } catch (e: any) { toast(String(e.message || e), false); return false } finally { if (alive.current) setBusy('') }
  }
  const open = async (p: string) => {
    if (code !== was && !(await ask({ title: 'Leave this file?', text: 'Your changes in it are not saved.', yes: 'Leave' }))) return
    try { const r = await api(`/api/scenes/${id}?path=${encodeURIComponent(p)}`); setPath(p); setCode(r.text); setWas(r.text) } catch (e: any) { toast(String(e.message || e), false) }
  }
  const render = async () => {
    if (changed && !(await save())) return
    setBusy('render')
    try { const r = await post(`/api/scenes/${id}/render`, {}); if (alive.current) setMedia(r.media); toast('It is in Media now. Open a project and drag it onto the timeline.') } catch (e: any) { toast(String(e.message || e), false) } finally { if (alive.current) setBusy('') }
  }
  const drop = async () => { if (await ask({ title: 'Delete this scene?', text: 'Its code is deleted. Videos already made from it stay in Media.', yes: 'Delete', danger: true })) { try { await api(`/api/scenes/${id}`, { method: 'DELETE' }); onBack() } catch (e: any) { toast(String(e.message || e), false) } } }
  if (err) return <div className="ca"><p className="ca-note is-bad" role="alert">{err}</p><button className="btn" onClick={onBack}>Back to Scenes</button></div>
  if (!s) return <div className="ca"><p className="ca-note">Loading…</p></div>
  const forms: [string, Value[]][] = [...Object.entries(s.blocks), ...(s.own.length ? [['__own', s.own] as [string, Value[]]] : [])]
  const files = Object.keys(s.files).filter((f) => /\.(html|css|m?js|[jt]sx|ts|json|svg|txt|glsl|wgsl|csv)$/.test(f) && !f.endsWith('.levels.js') && !(f === 'scene.js' && 'scene.tsx' in s.files))
  return <div className="ca sc">
    <div className="ca-top"><div className="sc-name"><button className="ca-mini" onClick={onBack}><ArrowLeft size={14} />Scenes</button><input className="field" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} aria-label="Name" /><small>{s.seconds} s, {s.size.replace('x', '×')}</small></div>
      <div className="sc-acts"><button className="ca-mini is-w" onClick={drop} disabled={!!busy}><Trash2 size={13} />Delete</button>
        <button className="btn" disabled={!!busy || !changed} onClick={save}>{busy === 'save' ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}Save</button>
        <button className="btn btn-primary" disabled={!!busy} onClick={render}>{busy === 'render' ? <Loader2 size={15} className="animate-spin" /> : <Film size={15} />}{busy === 'render' ? 'Making the video…' : 'Add to Media'}</button></div></div>
    {media ? <video className="sc-play" src={mediaUrl(`/api/video/studio/media/${media}/file`)} controls autoPlay muted loop playsInline />
      : <div className="sc-frames" aria-busy={busy === 'look'}>{(pics.length ? pics : [{ at: -1, src: '' }, { at: -2, src: '' }, { at: -3, src: '' }]).map((p) => <figure key={p.at} style={{ aspectRatio: s.size.replace('x', '/') }}>{p.src ? <><img src={p.src} alt={`The scene at ${p.at} seconds`} /><figcaption>{p.at} s</figcaption></> : busy === 'look' && <Loader2 size={20} className="animate-spin" />}</figure>)}</div>}
    {[...(notes.errors || []), ...(notes.warnings || [])].length > 0 && <ul className="sc-notes">{(notes.errors || []).map((n, i) => <li key={`e${i}`} className="is-bad"><b>{n.what}</b>{n.fix && <p>{n.fix}</p>}</li>)}{(notes.warnings || []).map((n, i) => <li key={`w${i}`}><b>{n.what}</b>{n.fix && <p>{n.fix}</p>}</li>)}</ul>}
    <div className="ca-cols">
      <section><h2>What it says</h2>{forms.length ? forms.map(([b, vs]) => <div className="sc-form" key={b}>{forms.length > 1 && <h3>{b === '__own' ? 'This scene' : nice(b)}</h3>}{vs.map((v) => <Field key={v.id} v={v} now={vals[b]?.[v.id] ?? v.value} set={(x) => setVals((o) => ({ ...o, [b]: { ...o[b], [v.id]: x } }))} />)}</div>)
        : <p className="ca-sub">This scene has no fields to fill in. Change its code, or ask your AI app: “Change my scene {s.name} …”.</p>}</section>
      <section><h2>Code</h2><div className="sc-files">{['index.html', ...files.filter((f) => f !== 'index.html')].slice(0, 30).map((f) => <button key={f} className="ca-mini" aria-pressed={path === f} onClick={() => f !== path && open(f)}>{f}</button>)}</div>
        <textarea className="sc-code" value={code} spellCheck={false} onChange={(e) => setCode(e.target.value)} aria-label={`Code of ${path}`} />
        <button className="ca-mini" disabled={!!busy || !!changed} onClick={() => { setMedia(''); void look() }}><Eye size={13} />Look again</button></section>
    </div>
  </div>
}

export function Field({ v, now, set }: { v: Value; now: any; set: (x: any) => void }) {
  const label = v.label || nice(v.id), long = v.type === 'string' && (String(now ?? '').includes('\n') || String(now ?? '').length > 60)
  if (v.type === 'boolean') return <label className="ca-switch"><input type="checkbox" checked={!!now} onChange={(e) => set(e.target.checked)} />{label}</label>
  return <label className="sc-field"><span>{label}</span>
    {v.type === 'enum' ? <select className="field" value={String(now ?? '')} onChange={(e) => set(e.target.value)}>{(v.options || []).map((o) => typeof o === 'string' ? <option key={o}>{o}</option> : <option key={o.value} value={o.value}>{o.label || o.value}</option>)}</select>
      : v.type === 'color' ? <span className="sc-color"><input type="color" value={/^#[0-9a-f]{6}$/i.test(String(now)) ? now : '#888888'} onChange={(e) => set(e.target.value)} /><input className="field" value={String(now ?? '')} onChange={(e) => set(e.target.value)} /></span>
        : v.type === 'number' ? <input className="field" type="number" value={now ?? ''} min={v.min} max={v.max} step={v.step ?? 'any'} onChange={(e) => e.target.value !== '' && set(Number(e.target.value))} />
          : long ? <textarea className="field" rows={Math.min(9, String(now).split('\n').length + 1)} value={String(now ?? '')} onChange={(e) => set(e.target.value)} /> : <input className="field" value={String(now ?? '')} onChange={(e) => set(e.target.value)} />}</label>
}

const BLANK = `<!doctype html>
<html lang="en"><head><meta charset="UTF-8">
<script src="assets/lib/motion.js"></script>
<style>
  html, body { margin: 0; overflow: hidden }
  #bg { position: absolute; inset: 0; background: #0f1115 }
  h1 { position: absolute; left: 8%; top: 40%; margin: 0; font: 900 120px Inter; color: #fff }
</style></head>
<body>
<div id="root" data-composition-id="main" data-start="0" data-duration="4" data-width="1920" data-height="1080" data-fps="30">
  <div id="bg"></div>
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
