import { Code2, ListChecks, Loader2, RefreshCw } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { api, post, toast } from '../api'
import { Field, type Value } from '../Field'
import type { SceneLayer } from '../edit/Layers'
import { onLive } from './together'

type Info = { scene: string; name: string; seconds: number; w?: number; h?: number; see: boolean; newest: boolean; stale: boolean; blank?: boolean }
type Live = { rev: number; url: string; w: number; h: number; seconds: number; see: boolean }
type Fld = Value & { group: string; uses?: number; kind?: string }
export type Found = { level: 'error' | 'warning' | 'note'; rule: string; what: string; fix?: string; file?: string; line?: number; at?: number }
/** What the page of a scene said while it was drawn. */
export type Log = { kind: string; text: string; t: number; file?: string; line?: number; times: number }
type Fields = { scene: string; name: string; seconds: number; size: string; react: boolean; fields: Fld[] }

/** What the open editor knows about its scenes. One picture of it for all parts of the page. */
let S: { of: Record<string, Info>; live: Record<string, Live>; bad: Record<string, string>; busy: Record<string, boolean>
  /** how often each scene changed, the layer shown with a frame around it, and the file the Code tab should open */
  revs: Record<string, number>; logs: Record<string, Log[]>; mark: { scene: string; box: number[]; layer?: SceneLayer } | null; goal: { scene: string; file?: string; line?: number; n: number } | null } = { of: {}, live: {}, bad: {}, busy: {}, revs: {}, logs: {}, mark: null, goal: null }
const ears = new Set<() => void>(), set = (x: Partial<typeof S>) => { S = { ...S, ...x }; ears.forEach((f) => f()) }
const hear = (f: () => void) => { ears.add(f); return () => { ears.delete(f) } }
const useAll = () => useSyncExternalStore(hear, () => S)
export const sceneOf = (mid?: string): Info | undefined => (mid ? S.of[mid] : undefined)
export const useSceneOf = (mid?: string) => { const s = useAll(), i = mid ? s.of[mid] : undefined; return i && { ...i, rev: s.revs[i.scene] || 0 } }
export const useMark = () => useAll().mark
/** The layer that is held in the viewer. While one is, its scene is drawn from its code, and the page of it says where the layer is. */
export const setMark = (mark: typeof S.mark) => {
  const was = S.mark?.scene
  if (S.mark === mark) return
  set({ mark })
  if (was && was !== mark?.scene && S.live[was] && !waits[was] && !S.busy[was] && !Object.values(S.of).some((x) => x.scene === was && x.blank)) set({ live: drop(S.live, was) })
  if (mark?.layer && !S.live[mark.scene] && here()) void post(`/api/scenes/${mark.scene}/watch`, { show: true }).catch(() => {})
}
/** The pages of scenes that are drawn in the viewer now. */
const frames = new Map<string, { win: Window; origin: string; url: string }>()
export const framesOf = (sid: string) => frames.get(sid)
/** Asks the page of a scene something; opens it when it is not there. */
export async function asked<T>(sid: string, q: object, what: string): Promise<T | null> {
  if (!here()) return null
  if (!frames.has(sid)) {
    if (!S.live[sid]) await post(`/api/scenes/${sid}/watch`, { show: true })
    for (let i = 0; i < 100 && !frames.has(sid); i++) await new Promise((r) => setTimeout(r, 50))
  }
  const f = frames.get(sid); if (!f) return null
  return new Promise((ok) => { const end = (v: T | null) => { clearTimeout(h); removeEventListener('message', on); ok(v) }, h = setTimeout(() => end(null), 3000), on = (e: MessageEvent) => { if (e.source === f.win && e.data?.fulato === what) end(e.data) }; addEventListener('message', on); f.win.postMessage(q, f.origin) })
}
export const useLogs = (sid: string) => useAll().logs[sid] || NOLOGS
const NOLOGS: Log[] = []
export const clearLogs = (sid: string) => set({ logs: drop(S.logs, sid) })
const hears = (sid: string, x: any) => { const l = S.logs[sid] || [], y = l.at(-1), n: Log = { kind: String(x.kind), text: String(x.text), t: +x.t || 0, file: x.file, line: x.line, times: 1 }; set({ logs: { ...S.logs, [sid]: y && y.text === n.text && y.kind === n.kind ? [...l.slice(0, -1), { ...y, t: n.t, times: y.times + 1 }] : [...l, n].slice(-200) } }) }
/** Draws the scene from its code now, so that its console says something. */
export const showLive = (sid: string) => { if (here()) void post(`/api/scenes/${sid}/watch`, { show: true }).catch(() => {}) }
export const useCodeGoal = () => useAll().goal
/** Shows a file of a scene in the Code tab. */
export const openCode = (scene: string, file?: string, line?: number) => { set({ goal: { scene, file, line, n: Date.now() } }); window.dispatchEvent(new CustomEvent('fulato-code')) }
/** The scenes in the open film, each once, in its newest state. */
export const useScenes = () => { const s = useAll(), m = new Map<string, { scene: string; name: string; rev: number; bad: string; busy: boolean; old: boolean }>(); for (const i of Object.values(s.of)) if (i.newest || !m.has(i.scene)) m.set(i.scene, { scene: i.scene, name: i.name, rev: s.revs[i.scene] || 0, bad: s.bad[i.scene] || '', busy: !!s.busy[i.scene], old: i.stale && !s.live[i.scene] }); return [...m.values()] }
const bump = (sid: string) => ({ ...S.revs, [sid]: (S.revs[sid] || 0) + 1 })
/** The code of a scene was changed here. */
export const noteScene = (sid: string) => { dirty.add(sid); if (!here()) set({ revs: bump(sid) }) }
/** The code can be shown live only on the computer the studio runs on: the page has an address of its own there. */
export const here = () => ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)

let film = '', waits: Record<string, number> = {}, runs: Record<string, Promise<void>> = {}
const drop = (o: Record<string, any>, k: string) => { const n = { ...o }; delete n[k]; return n }
/** The new file of a scene takes the place of the old one, once the change rests. */
export const settle = (sid: string): Promise<void> => {
  clearTimeout(waits[sid]); delete waits[sid]; dirty.delete(sid)
  const pid = film, rev = S.live[sid]?.rev
  return (runs[sid] = (runs[sid] || Promise.resolve()).then(async () => {
    set({ busy: { ...S.busy, [sid]: true } })
    try {
      await post(`/api/scenes/${sid}/fresh`, { project: pid })
      setTimeout(() => { if (S.live[sid]?.rev === rev && S.mark?.scene !== sid) set({ live: drop(S.live, sid) }) }, 1400)  // the new video has been loaded behind it by then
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
export const useFlush = (write: () => Promise<void>) => { const w = useRef(write); w.current = write; useEffect(() => { const f = () => w.current(); flush.add(f); return () => { flush.delete(f) } }, []) }

type Item = { id: string; media: string; in: number; out?: number | string; dur?: number }  // out: the end of a clip, or how an overlay leaves
/** Keeps the scenes of this project and their clips together. */
export function useSceneLinks(pid: string, p: { clips: Item[]; overlays?: Item[] } | null, lens: (mid: string) => number) {
  const key = p ? [...new Set([...p.clips, ...(p.overlays || [])].map((x) => x.media).filter(Boolean))].sort().join(',') : ''
  useEffect(() => { film = pid; return () => { Object.values(waits).forEach(clearTimeout); waits = {}; runs = {}; set({ of: {}, live: {}, bad: {}, busy: {}, revs: {}, logs: {}, mark: null, goal: null }) } }, [pid])
  useEffect(() => {
    if (!key) return
    let on = true
    const tell = () => { for (const x of new Set(Object.values(S.of).filter((y) => y.newest).map((y) => y.scene))) if (here()) void post(`/api/scenes/${x}/watch`, Object.values(S.of).some((y) => y.scene === x && y.blank) && !S.live[x] ? { show: true } : {}).catch(() => {}) }
    const ask = () => api<{ media: Record<string, Info> }>(`/api/scenes/for?media=${key}`).then((r) => { if (on) { set({ of: { ...S.of, ...r.media } }); tell() } }).catch(() => {})
    void ask()
    const beat = setInterval(tell, 60000)
    const off = onLive((m: any) => {
      if (m.type !== 'studio_scene') return
      if (m.media) return set({ of: { ...S.of, [m.media]: { ...S.of[m.was], newest: true, stale: false, blank: false } } })  // its new file is about to take the old one's place
      if (m.bad) return set({ bad: { ...S.bad, [m.scene]: m.bad } })
      if (!Object.values(S.of).some((x) => x.scene === m.scene && x.newest)) return
      if (m.shown && !Object.values(S.of).some((x) => x.scene === m.scene && x.blank)) { set({ live: { ...S.live, [m.scene]: m } }); setTimeout(() => { if (S.live[m.scene] === m && S.mark?.scene !== m.scene && !waits[m.scene]) set({ live: drop(S.live, m.scene) }) }, 8000); return }  // only to look into it: nothing has changed
      set({ live: { ...S.live, [m.scene]: m }, revs: bump(m.scene), bad: drop(S.bad, m.scene), logs: drop(S.logs, m.scene) }); clearTimeout(waits[m.scene]); waits[m.scene] = window.setTimeout(() => void settle(m.scene), 1500)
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
export function LiveScene(q: { mid?: string; at: number; fit?: string; on: boolean; over?: boolean }) { return <><Drawn {...q} /><Spot {...q} /></> }
/** Unseen: tells where the picture of the scene lies in the viewer, turned and scaled as it may be (Grip.tsx). */
function Spot({ mid, fit = 'cover', on, over }: { mid?: string; fit?: string; on: boolean; over?: boolean }) {
  const s = useAll(), i = mid ? s.of[mid] : undefined, m = on && !!i?.newest, box = useRef<HTMLDivElement>(null), [b, setB] = useState([0, 0])
  useLayoutEffect(() => { const e = box.current; if (!e) return; const o = new ResizeObserver(() => setB([e.clientWidth, e.clientHeight])); o.observe(e); return () => o.disconnect() }, [m])
  if (!m) return null
  const W = i!.w || b[0] || 1, H = i!.h || b[1] || 1, k = (fit === 'contain' ? Math.min : Math.max)(b[0] / W, b[1] / H)
  return <div ref={box} aria-hidden className="absolute inset-0 pointer-events-none"><svg data-spot={i!.scene} data-over={over ? 1 : undefined} viewBox={`0 0 ${W} ${H}`} style={{ position: 'absolute', left: (b[0] - W * k) / 2, top: (b[1] - H * k) / 2, width: W * k || 1, height: H * k || 1, maxWidth: 'none' }} /></div>
}
function Drawn({ mid, at, fit = 'cover', on }: { mid?: string; at: number; fit?: string; on: boolean }) {
  const s = useAll(), i = mid ? s.of[mid] : undefined, l = i ? s.live[i.scene] : undefined, [up, setUp] = useState<Live | null>(null), box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { const e = box.current?.parentElement; if (e && up && l) e.dataset.live = ''; return () => { if (e) delete e.dataset.live } }, [up, !!l])
  useEffect(() => { if (!l) setUp(null) }, [!l])
  if (!l || !on) return null
  return <div ref={box} aria-hidden className="absolute inset-0 overflow-hidden pointer-events-none">{(up && up.url !== l.url ? [up, l] : [l]).map((x) => <Page key={x.url} x={x} at={at} fit={fit} shown={x.url === up?.url} log={(x) => hears(i!.scene, x)} ready={(win) => { frames.set(i!.scene, { win, origin: new URL(x.url).origin, url: x.url }); setUp(x); set({}) }} gone={() => { if (frames.get(i!.scene)?.url === x.url) { frames.delete(i!.scene); set({}) } }} />)}</div>
}
function Page({ x, at, fit, shown, ready, gone, log }: { x: Live; at: number; fit: string; shown: boolean; ready: (w: Window) => void; gone: () => void; log: (x: any) => void }) {
  const f = useRef<HTMLIFrameElement>(null), [b, setB] = useState([0, 0]), ok = useRef(ready), told = useRef(log), off = useRef(gone), now = useRef(at); ok.current = ready; told.current = log; off.current = gone; now.current = at
  useLayoutEffect(() => { const e = f.current!.parentElement!, o = new ResizeObserver(() => setB([e.clientWidth, e.clientHeight])); o.observe(e); return () => o.disconnect() }, [])
  const say = () => f.current?.contentWindow?.postMessage({ t: now.current }, new URL(x.url).origin)
  useEffect(() => {
    const h = (e: MessageEvent) => { if (e.source !== f.current?.contentWindow || !e.data?.fulato) return; if (e.data.fulato === 'log') told.current(e.data); if (e.data.fulato === 'ready') { say(); ok.current(f.current!.contentWindow!) } }
    addEventListener('message', h); return () => { removeEventListener('message', h); off.current() }
  }, [])
  useEffect(say, [at])
  const k = (fit === 'contain' ? Math.min : Math.max)(b[0] / x.w, b[1] / x.h)
  return <iframe ref={f} title="Scene" src={x.url} tabIndex={-1} sandbox="allow-scripts allow-same-origin" style={{ position: 'absolute', border: 0, width: x.w, height: x.h, left: (b[0] - x.w * k) / 2, top: (b[1] - x.h * k) / 2, transform: `scale(${k || 0.001})`, transformOrigin: '0 0', opacity: shown ? 1 : 0, colorScheme: 'normal' }} />
}

/** The words, colors, length and pictures of a scene, beside its clip. */
export function SceneFields({ mid, pid, media }: { mid: string; pid: string; media: Record<string, { name: string; kind: string }> }) {
  const s = useAll(), i = s.of[mid], sid = i?.scene || '', rev = s.live[sid]?.rev
  const [d, setD] = useState<Fields | null>(null), [mine, setMine] = useState<Record<string, any>>({}), [err, setErr] = useState(''), [found, setFound] = useState<Found[] | null>(null), [looking, setLooking] = useState(false)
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
      <div className="sc-acts"><button className="btn" onClick={() => openCode(sid)}><Code2 size={15} />Edit the code</button>
        <button className="btn" disabled={looking} onClick={() => void check()}>{looking ? <Loader2 size={15} className="animate-spin" /> : <ListChecks size={15} />}Check the scene</button></div>
      {found && (found.length ? <Finds l={found} go={(f) => openCode(sid, f.file || 'index.html', f.line || 1)} /> : <p className="ca-note" role="status">No mistakes were found.</p>)}</>}
  </div>
}

export function Finds({ l, go }: { l: Found[]; go: (f: Found) => void }) {
  return <ul className="sc-finds">{l.map((f, i) => <li key={i}><button type="button" onClick={() => go(f)}><b data-k={f.level}>{f.level === 'error' ? 'Error' : f.level === 'warning' ? 'Look at' : 'Note'}</b><code>{f.file}{f.line ? `:${f.line}` : ''}</code><span>{f.what}</span>{f.fix && <small>{f.fix}</small>}</button></li>)}</ul>
}
