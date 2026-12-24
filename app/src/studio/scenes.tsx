import { Code2, ListChecks, Loader2, RefreshCw } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { api, post, toast } from '../api'
import { Field, type Value } from '../Scenes'
import { onLive } from './together'

type Info = { scene: string; name: string; seconds: number; see: boolean; newest: boolean; stale: boolean }
type Live = { rev: number; url: string; w: number; h: number; seconds: number; see: boolean }
type Fld = Value & { group: string; uses?: number; kind?: string }
type Found = { level: 'error' | 'warning' | 'note'; rule: string; what: string; fix?: string; file?: string; line?: number; at?: number }
type Fields = { scene: string; name: string; seconds: number; size: string; react: boolean; fields: Fld[] }

/** What the open editor knows about its scenes. One picture of it for all parts of the page. */
let S: { of: Record<string, Info>; live: Record<string, Live>; bad: Record<string, string>; busy: Record<string, boolean> } = { of: {}, live: {}, bad: {}, busy: {} }
const ears = new Set<() => void>(), set = (x: Partial<typeof S>) => { S = { ...S, ...x }; ears.forEach((f) => f()) }
const hear = (f: () => void) => { ears.add(f); return () => { ears.delete(f) } }
const useAll = () => useSyncExternalStore(hear, () => S)
export const sceneOf = (mid?: string): Info | undefined => (mid ? S.of[mid] : undefined)
export const useSceneOf = (mid?: string) => { const s = useAll(); return mid ? s.of[mid] : undefined }
/** The code can be shown live only on the computer the studio runs on: the page has an address of its own there. */
const here = () => ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)

let film = '', waits: Record<string, number> = {}, runs: Record<string, Promise<void>> = {}
const drop = (o: Record<string, any>, k: string) => { const n = { ...o }; delete n[k]; return n }
/** The new file of a scene takes the place of the old one, once the change rests. */
const settle = (sid: string): Promise<void> => {
  clearTimeout(waits[sid]); delete waits[sid]; dirty.delete(sid)
  const pid = film, rev = S.live[sid]?.rev
  return (runs[sid] = (runs[sid] || Promise.resolve()).then(async () => {
    set({ busy: { ...S.busy, [sid]: true } })
    try {
      await post(`/api/scenes/${sid}/fresh`, { project: pid })
      setTimeout(() => { if (S.live[sid]?.rev === rev) set({ live: drop(S.live, sid) }) }, 1400)  // the new video has been loaded behind it by then
    } catch (e: any) { set({ bad: { ...S.bad, [sid]: String(e.message || e) } }) } finally { set({ busy: drop(S.busy, sid) }) }
  }))
}
/** Before an export: every change of a scene is in its clip. */
export const scenesReady = async () => {
  await Promise.all([...flush].map((f) => f()))  // what was typed a moment ago is written first
  const l = new Set([...Object.keys(waits), ...Object.keys(S.busy), ...dirty])
  await Promise.all([...l].map(settle)); await Promise.all(Object.values(runs))
  return l.size > 0  // the project on the server has new files in it
}
const flush = new Set<() => Promise<void>>(), dirty = new Set<string>()  // dirty: scenes changed here, whose clips have not followed yet
/** Something here may still be waiting to be written: `write` does it now. */
const useFlush = (write: () => Promise<void>) => { const w = useRef(write); w.current = write; useEffect(() => { const f = () => w.current(); flush.add(f); return () => { flush.delete(f) } }, []) }

type Item = { id: string; media: string; in: number; out?: number | string; dur?: number }  // out: the end of a clip, or how an overlay leaves
/** Keeps the scenes of this project and their clips together. */
export function useSceneLinks(pid: string, p: { clips: Item[]; overlays?: Item[] } | null, lens: (mid: string) => number) {
  const key = p ? [...new Set([...p.clips, ...(p.overlays || [])].map((x) => x.media).filter(Boolean))].sort().join(',') : ''
  useEffect(() => { film = pid; return () => { Object.values(waits).forEach(clearTimeout); waits = {}; runs = {}; set({ of: {}, live: {}, bad: {}, busy: {} }) } }, [pid])
  useEffect(() => {
    if (!key) return
    let on = true
    const tell = () => { for (const x of new Set(Object.values(S.of).filter((y) => y.newest).map((y) => y.scene))) if (here()) void post(`/api/scenes/${x}/watch`, {}).catch(() => {}) }
    const ask = () => api<{ media: Record<string, Info> }>(`/api/scenes/for?media=${key}`).then((r) => { if (on) { set({ of: { ...S.of, ...r.media } }); tell() } }).catch(() => {})
    void ask()
    const beat = setInterval(tell, 60000)
    const off = onLive((m: any) => {
      if (m.type !== 'studio_scene') return
      if (m.media) return set({ of: { ...S.of, [m.media]: { ...S.of[m.was], newest: true, stale: false } } })  // its new file is about to take the old one's place
      if (m.bad) return set({ bad: { ...S.bad, [m.scene]: m.bad } })
      if (!Object.values(S.of).some((x) => x.scene === m.scene && x.newest)) return
      set({ live: { ...S.live, [m.scene]: m }, bad: drop(S.bad, m.scene) }); clearTimeout(waits[m.scene]); waits[m.scene] = window.setTimeout(() => void settle(m.scene), 1500)
    })
    return () => { on = false; clearInterval(beat); off() }
  }, [key])
  // a clip pulled longer than its file: the scene itself becomes longer
  useEffect(() => {
    if (!p) return
    const h = setTimeout(() => {
      for (const x of [...p.clips, ...(p.overlays || [])]) {
        const i = S.of[x.media], end = typeof x.out === 'number' ? x.out : x.in + (x.dur || 0)
        if (i?.newest && end > lens(x.media) + 0.05 && Math.abs(end - (S.live[i.scene]?.seconds ?? i.seconds)) > 0.05) void changeScene(i.scene, { seconds: +end.toFixed(2) }, {}).catch((e) => toast(String(e.message || e), false))
      }
    }, 500)
    return () => clearTimeout(h)
  }, [p])
}
const changeScene = (sid: string, put: Record<string, any>, was: Record<string, any>) => post(`/api/scenes/${sid}/fields`, { put, was }).then((r) => { dirty.add(sid); return r as Fields })

/** The scene as its code draws it now, over the clip's older file. Hides what lies beside it (connect.css). */
export function LiveScene({ mid, at, fit = 'cover', on }: { mid?: string; at: number; fit?: string; on: boolean }) {
  const s = useAll(), i = mid ? s.of[mid] : undefined, l = i ? s.live[i.scene] : undefined, [up, setUp] = useState<Live | null>(null), box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { const e = box.current?.parentElement; if (e && up && l) e.dataset.live = ''; return () => { if (e) delete e.dataset.live } }, [up, !!l])
  useEffect(() => { if (!l) setUp(null) }, [!l])
  if (!l || !on) return null
  return <div ref={box} aria-hidden className="absolute inset-0 overflow-hidden pointer-events-none">{(up && up.url !== l.url ? [up, l] : [l]).map((x) => <Page key={x.url} x={x} at={at} fit={fit} shown={x.url === up?.url} ready={() => setUp(x)} />)}</div>
}
function Page({ x, at, fit, shown, ready }: { x: Live; at: number; fit: string; shown: boolean; ready: () => void }) {
  const f = useRef<HTMLIFrameElement>(null), [b, setB] = useState([0, 0]), ok = useRef(ready), now = useRef(at); ok.current = ready; now.current = at
  useLayoutEffect(() => { const e = f.current!.parentElement!, o = new ResizeObserver(() => setB([e.clientWidth, e.clientHeight])); o.observe(e); return () => o.disconnect() }, [])
  const say = () => f.current?.contentWindow?.postMessage({ t: now.current }, new URL(x.url).origin)
  useEffect(() => {
    const h = (e: MessageEvent) => { if (e.source !== f.current?.contentWindow || !e.data?.fulato) return; if (e.data.fulato === 'ready') { say(); ok.current() } }
    addEventListener('message', h); return () => removeEventListener('message', h)
  }, [])
  useEffect(say, [at])
  const k = (fit === 'contain' ? Math.min : Math.max)(b[0] / x.w, b[1] / x.h)
  return <iframe ref={f} title="Scene" src={x.url} tabIndex={-1} sandbox="allow-scripts allow-same-origin" style={{ position: 'absolute', border: 0, width: x.w, height: x.h, left: (b[0] - x.w * k) / 2, top: (b[1] - x.h * k) / 2, transform: `scale(${k || 0.001})`, transformOrigin: '0 0', opacity: shown ? 1 : 0, colorScheme: 'normal' }} />
}

/** The words, colors, length and pictures of a scene, beside its clip. */
export function SceneFields({ mid, pid, media }: { mid: string; pid: string; media: Record<string, { name: string; kind: string }> }) {
  const s = useAll(), i = s.of[mid], sid = i?.scene || '', rev = s.live[sid]?.rev
  const [d, setD] = useState<Fields | null>(null), [mine, setMine] = useState<Record<string, any>>({}), [err, setErr] = useState(''), [code, setCode] = useState<{ file: string; line: number; n: number } | boolean>(false), [found, setFound] = useState<Found[] | null>(null), [looking, setLooking] = useState(false)
  const q = useRef<Record<string, any>>({}), timer = useRef(0), run = useRef<Promise<void> | null>(null), last = useRef<Fields | null>(null)
  const take = (r: Fields) => { last.current = r; setD(r) }
  const load = () => api<Fields>(`/api/scenes/${sid}/fields`).then((r) => { if (!run.current && !Object.keys(q.current).length) { take(r); setMine({}) } }).catch((e) => setErr(String(e.message || e)))
  useEffect(() => { if (sid) { setD(null); setMine({}); void load() } }, [sid])
  useEffect(() => { if (sid && rev) { void load(); setFound(null) } }, [rev])
  const check = async () => { setLooking(true); try { await scenesReady(); setFound((await api<{ found: Found[] }>(`/api/scenes/${sid}/lint`)).found) } catch (e: any) { setErr(String(e.message || e)) } finally { setLooking(false) } }
  const send = (): Promise<void> => run.current || (Object.keys(q.current).length ? (run.current = sending()) : Promise.resolve())
  const sending = async () => {
    const put = q.current; q.current = {}
    const was = Object.fromEntries(Object.keys(put).map((k) => [k, last.current?.fields.find((x) => x.id === k)?.value]).filter(([, v]) => v !== undefined))
    try { take(await changeScene(sid, put, was)); setErr(''); setMine((o) => Object.fromEntries(Object.entries(o).filter(([k]) => k in q.current))) } catch (e: any) { setErr(String(e.message || e)); setMine({}) } finally { run.current = null }
    if (Object.keys(q.current).length) await send(); else void load()
  }
  useFlush(async () => { clearTimeout(timer.current); await send() })
  const change = (k: string, v: any, wait = 150) => { setMine((o) => ({ ...o, [k]: v })); q.current[k] = v; clearTimeout(timer.current); timer.current = window.setTimeout(() => void send(), wait) }
  if (!i) return null
  if (!i.newest) return <p className="ca-note">This clip shows an earlier version of “{i.name}”. <button className="ca-mini" onClick={() => post(`/api/scenes/${sid}/place`, { project: pid }).then(() => toast('The clip shows the newest version now.')).catch((e) => toast(String(e.message || e), false))}>Show the newest</button></p>
  const groups = [...new Set((d?.fields || []).map((x) => x.group))], bad = s.bad[sid] || err
  return <div className="sc-link">
    <div className="sc-link-h"><b>{i.name}</b><span role="status">{s.busy[sid] ? <><Loader2 size={13} className="animate-spin" />Updating the clip</> : s.live[sid] ? 'Live' : i.stale ? <button className="ca-mini" onClick={() => void settle(sid)}><RefreshCw size={13} />Update the clip</button> : ''}</span></div>
    {bad && <p className="ca-note is-bad" role="alert">{bad}</p>}
    {!d ? <p className="ca-note"><Loader2 size={14} className="animate-spin" /> Reading the scene…</p> : <>
      <Field v={{ id: 'seconds', type: 'number', label: 'Length in seconds', value: d.seconds, min: 0.3, max: 3600, step: 0.1 }} now={mine.seconds ?? d.seconds} set={(v) => change('seconds', v, 600)} />
      {groups.map((g) => <fieldset key={g}><legend>{g}</legend>{d.fields.filter((x) => x.group === g).map((x) => x.type === 'media'
        ? <label className="sc-field" key={x.id}><span>{x.kind === 'image' ? 'Picture' : x.kind === 'video' ? 'Video' : 'Sound'}</span><select className="field" value="" onChange={(e) => change(x.id, e.target.value, 0)}><option value="">{x.label}</option>{Object.entries(media).filter(([, m]) => m.kind === x.kind).map(([id, m]) => <option key={id} value={id}>{m.name}</option>)}</select></label>
        : <Field key={x.id} v={x.uses && x.uses > 1 ? { ...x, label: `${x.label} (${x.uses} places)` } : x} now={mine[x.id] ?? x.value} set={(v) => change(x.id, v)} />)}</fieldset>)}
      <div className="sc-acts"><button className="btn" aria-expanded={!!code} onClick={() => setCode(!code)}><Code2 size={15} />{code ? 'Close the code' : 'Edit the code'}</button>
        <button className="btn" disabled={looking} onClick={() => void check()}>{looking ? <Loader2 size={15} className="animate-spin" /> : <ListChecks size={15} />}Check the scene</button></div>
      {found && (found.length ? <Finds l={found} go={(f) => setCode({ file: f.file || 'index.html', line: f.line || 1, n: Date.now() })} /> : <p className="ca-note" role="status">No mistakes were found.</p>)}
      {code && <Code sid={sid} rev={rev} react={d.react} to={typeof code === 'object' ? code : undefined} />}</>}
  </div>
}

/** The code itself. What is typed shows in the viewer at once; a line that is wrong leaves the last good picture. */
function Finds({ l, go }: { l: Found[]; go: (f: Found) => void }) {
  return <ul className="sc-finds">{l.map((f, i) => <li key={i}><button type="button" onClick={() => go(f)}><b data-k={f.level}>{f.level === 'error' ? 'Error' : f.level === 'warning' ? 'Look at' : 'Note'}</b><code>{f.file}{f.line ? `:${f.line}` : ''}</code><span>{f.what}</span>{f.fix && <small>{f.fix}</small>}</button></li>)}</ul>
}
function Code({ sid, rev, react, to }: { sid: string; rev?: number; react: boolean; to?: { file: string; line: number; n: number } }) {
  const area = useRef<HTMLTextAreaElement>(null), [quick, setQuick] = useState<Found[]>([]), goal = useRef<{ file: string; line: number } | null>(null)
  const [files, setFiles] = useState<string[]>([]), [path, setPath] = useState(react ? 'scene.tsx' : 'index.html'), [text, setText] = useState(''), [err, setErr] = useState(''), kept = useRef(''), timer = useRef(0), typed = useRef('')
  const load = async () => {
    const r = await api(`/api/scenes/${sid}`); setFiles(Object.keys(r.files).filter((f) => /\.(html|tsx?|jsx|css|js|json|svg)$/.test(f) && !f.startsWith('assets/lib/') && f !== 'scene.js'))
    const t = path === 'index.html' ? r['index.html'] : (await api(`/api/scenes/${sid}?path=${encodeURIComponent(path)}`)).text
    if (typed.current === kept.current) { kept.current = typed.current = t; setText(t) }
  }
  useEffect(() => { api<{ found: Found[] }>(`/api/scenes/${sid}/lint?quick=1`).then((r) => setQuick(r.found)).catch(() => {}) }, [sid, rev])
  const jump = () => {
    const g = goal.current, e = area.current; if (!g || !e || g.file !== path || !e.value) return
    goal.current = null; const l = e.value.split('\n'), a = l.slice(0, g.line - 1).join('\n').length + (g.line > 1 ? 1 : 0)
    e.focus(); e.setSelectionRange(a, a + (l[g.line - 1] || '').length); e.scrollTop = Math.max(0, (g.line - 6) * (e.scrollHeight / Math.max(1, l.length))); e.scrollIntoView({ block: 'nearest' })
  }
  const goTo = async (f: string, line: number) => { goal.current = { file: f, line }; if (f !== path) { clearTimeout(timer.current); await save(); setPath(f) } else jump() }
  useEffect(() => { if (to) void goTo(to.file, to.line) }, [to?.n])
  useEffect(jump, [text])
  useEffect(() => { typed.current = kept.current = ''; void load().catch((e) => setErr(String(e.message || e))) }, [path])
  useEffect(() => { if (rev) void load().catch(() => {}) }, [rev])
  const save = async () => { const t = typed.current; if (t === kept.current) return setErr(''); try { await post(`/api/scenes/${sid}`, { files: { [path]: t }, quick: true }); dirty.add(sid); kept.current = t; setErr('') } catch (e: any) { setErr(String(e.message || e)) } }
  useFlush(async () => { clearTimeout(timer.current); await save() })
  return <div className="sc-code"><select className="field" value={path} aria-label="File" onChange={async (e) => { const n = e.target.value; clearTimeout(timer.current); await save(); setPath(n) }}>{files.map((f) => <option key={f}>{f}</option>)}</select>
    <textarea ref={area} wrap="off" className="field" spellCheck={false} rows={18} aria-label={`Code of ${path}`} value={text} onKeyDown={(e) => e.stopPropagation()} onChange={(e) => { setText(e.target.value); typed.current = e.target.value; clearTimeout(timer.current); timer.current = window.setTimeout(() => void save(), 350) }} />
    {err && <p className="ca-note is-bad" role="alert">{err}</p>}
    {quick.length > 0 && <Finds l={quick} go={(f) => void goTo(f.file || 'index.html', f.line || 1)} />}</div>
}
