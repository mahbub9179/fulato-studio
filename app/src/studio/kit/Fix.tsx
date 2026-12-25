/** Media that needs help: uneven frames, clocks that drift apart, loops, small moving pictures, damaged or lost files, storage, and how fast this PC renders. */
import './kit.css'
import { useEffect, useMemo, useState } from 'react'
import { api, post, toast } from '../../api'
import { starts, uid, type Aud } from '../../Editor'
import { fit, fresh } from '../deliver/jobs'
import type { Clip, Media, Project } from '../host'
import { tr } from '../menu/i18n'
import { Btn, Check, Pick, Row, Win } from '../menu/Win'
import { hms } from '../prod/data'
import { freeRow } from '../prod/split'
import { Empty, Going, Num, Sel, Tabs, Text, type P } from '../prod/ui'
import { ask, kit, oops, under, useKit } from './data'
import { useKept } from './store'

export const bytes = (n: number) => (n < 1e6 ? `${Math.max(n ? 1 : 0, Math.round(n / 1e3))} KB` : n < 1e9 ? `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB` : `${(n / 1e9).toFixed(2)} GB`)
/** One file in place of another everywhere it is used, clips inside clips and camera angles too. */
export function swapMedia(p: Project, map: Record<string, string>): Project {
  const f = (x: any): any => ({ ...x, ...(map[x.media] ? { media: map[x.media] } : {}), ...(x.sub ? { sub: x.sub.map(f) } : {}), ...(x.subx ? { subx: { ...x.subx, ...(x.subx.audio ? { audio: x.subx.audio.map(f) } : {}), ...(x.subx.overlays ? { overlays: x.subx.overlays.map(f) } : {}) } } : {}), ...(x.mc?.angles ? { mc: { ...x.mc, angles: x.mc.angles.map((a: any) => (map[a.media] ? { ...a, media: map[a.media] } : a)) } } : {}) })
  return { ...p, clips: p.clips.map(f), audio: p.audio.map(f), overlays: p.overlays.map(f), ...((p as any).groups ? { groups: (p as any).groups.map((g: any) => ({ ...g, ...(g.clips ? { clips: g.clips.map(f) } : {}) })) } : {}) } as Project
}
type M = Record<string, Media>
const pool = (media: M, ok: (m: Media) => boolean): [string, string][] => Object.entries(media).filter(([, m]) => !m.lost && ok(m)).reverse().map(([k, m]) => [k, `${m.name} (${hms(m.duration)})`])
const picked = (E: any): Clip | undefined => (E.sel?.kind === 'clip' ? E.p.clips.find((c: Clip) => c.id === E.sel.id) : undefined)
const chosen = (E: any): string => { const l = [picked(E)?.media, E.sel?.kind === 'audio' && E.p.audio.find((a: Aud) => a.id === E.sel.id)?.media, under(E.p, E.tRef.current).c?.media]; return l.find(Boolean) || '' }

// ── uneven frames, clocks, loops ──
type Even = { id: string; name: string; vfr: boolean; fps: number; min: number; max: number; odd: number; to: number }
const usedIn = (p: Project): Set<string> => { const s = new Set<string>(), f = (x: any): void => { s.add(x.media); x.sub?.forEach(f); x.subx?.audio?.forEach(f); x.subx?.overlays?.forEach(f); x.mc?.angles?.forEach(f) }; [...p.clips, ...p.audio, ...p.overlays].forEach(f); return s }
function Uneven({ E }: { E: any }) {
  const [every, setEvery] = useState(false), media = E.media as M, [l, setL] = useState<Even[] | null>(null), [fps, setFps] = useState('0'), [off, setOff] = useState<string[]>([])
  const look = async () => { setL(null); const u = usedIn(E.pRef.current), ids = Object.entries(media).filter(([k, m]) => (every || u.has(k)) && m.kind === 'video' && !m.lost).map(([k]) => k), out: Even[] = []; for (let i = 0; i < ids.length; i += 20) { const r = await ask<{ l: Even[] }>('vfr', { ids: ids.slice(i, i + 20) }); if (!r) break; out.push(...r.l) } setL(out.sort((a, b) => +b.vfr - +a.vfr)) }
  const J = useKit((r) => { if (!r.swap) return; const map: Record<string, string> = {}; for (const [k, m] of Object.entries<any>(r.swap)) { E.addMedia(m); map[k] = m.id } setTimeout(() => { E.commit(swapMedia(E.pRef.current, map)); toast(`${tr('Even now')}: ${Object.keys(map).length}`); setTimeout(() => void look(), 400) }, 60) })
  useEffect(() => { void look() }, [every]) // eslint-disable-line react-hooks/exhaustive-deps
  const bad = (l || []).filter((x) => x.vfr), go = bad.filter((x) => !off.includes(x.id))
  return <><p className="fm-p">{tr('Phones and screen recorders write frames at uneven moments. Picture and sound then drift apart in long films. An even copy is made and used in this film; the original stays as it is.')}</p>
    {!l ? <p className="pr-sum" role="status">{tr('Looking at every video')}…</p> : !l.length ? <Empty>{tr('There are no videos in this film yet.')}</Empty> : <div className="kt-list is-long">{l.map((x) => <div key={x.id}>{x.vfr ? <input type="checkbox" aria-label={x.name} checked={!off.includes(x.id)} onChange={(e) => setOff(e.target.checked ? off.filter((y) => y !== x.id) : [...off, x.id])} /> : <i className="is-ok" />}<span className="flex-1 truncate" title={x.name}>{x.name}</span><small className={x.vfr ? 'is-bad' : ''}>{x.vfr ? `${tr('Uneven')}: ${x.min}–${x.max} fps, ${x.odd}%` : `${tr('Even')}, ${+x.fps.toFixed(2)} fps`}</small></div>)}</div>}
    <Check v={every} set={setEvery} l="Also videos that are not in this film" />
    <Row l="New frame rate"><Sel label="New frame rate" v={fps} l={[['0', 'Nearest to each file'], ...[24, 25, 30, 50, 60].map((f) => [String(f), `${f} fps`] as [string, string])]} set={setFps} /></Row>
    <div className="kt-foot">{J.job ? <Going {...J as any} /> : <><span className="pr-sum">{l && (bad.length ? `${tr('Uneven files')}: ${bad.length}` : l.length ? tr('Every video is even.') : '')}</span><Btn l="Look Again" on={() => void look()} /><Btn l="Make Even" main off={!go.length} on={() => void J.start('cfr', { ids: go.map((x) => x.id), fps: +fps })} /></>}</div></>
}
type Dr = { offset: number; ppm: number; late: number; secs: number; points: [number, number][] }
function Clock({ E }: { E: any }) {
  const media = E.media as M, has = pool(media, (m) => m.kind === 'audio' || !!m.has_audio), [a, setA] = useState(() => (has.some(([k]) => k === chosen(E)) ? chosen(E) : has.find(([k]) => media[k].kind === 'video')?.[0] || '')), [b, setB] = useState(''), [r, setR] = useState<Dr | null>(null), [busy, setBusy] = useState(false), [mute, setMute] = useState(true), [bad, setBad] = useState('')
  const see = async () => { setBusy(true); setR(null); setBad(''); try { setR(await kit<Dr>('drift', { a, b })) } catch (e: any) { setBad(String(e?.message || e)) } finally { setBusy(false) } }
  const place = (id: string, m: Media, k: number) => { let p = E.pRef.current as Project, n = 0; const at = r!.offset / k, st = starts(p); p.clips.forEach((c, i) => { if (c.media !== a || Math.abs(c.speed - 1) > 0.001) return; const lead = Math.max(0, -(c.in + at)), from = c.in + at + lead, out = Math.min(m.duration, c.out + at); if (out - from < 0.1) return; const s = st[i] + lead, e = s + out - from, row = freeRow(p.audio, s, e), lk = c.lk || uid(); p = { ...p, audio: [...p.audio, { id: uid(), media: id, start: +s.toFixed(4), in: +from.toFixed(4), out: +out.toFixed(4), volume: 1, lk, row } as any as Aud], clips: p.clips.map((x) => (x.id === c.id ? { ...x, lk, ...(mute ? { volume: 0 } : {}) } : x)) }; n++ }); if (n) E.commit(p); toast(n ? `${tr('In step with the camera')}: ${n}` : tr('The corrected recording is in the Media Pool.')) }
  const J = useKit((q) => { if (!q.media) return; const { id, ...m } = q.media; E.addMedia(q.media); const k = 1 + r!.ppm / 1e6; setTimeout(() => place(id, m, k), 60) })
  const top = r ? Math.max(0.02, ...r.points.map((x) => Math.abs(x[1]))) : 1, small = r && Math.abs(r.late) < 0.02
  return <><p className="fm-p">{tr('A camera and a sound recorder each count time on their own clock. Over an hour they can end up a word apart. The sound of both is compared along the whole length, and the recorder is stretched by a hair until both clocks agree.')}</p>
    <Row l="Camera"><Sel label="Camera" v={a} l={[['', 'Choose'], ...has]} set={setA} /></Row><Row l="Recorder"><Sel label="Recorder" v={b} l={[['', 'Choose'], ...has.filter(([k]) => k !== a)]} set={setB} /></Row>
    {bad && <p className="fm-p is-bad" role="alert">{tr(bad)}</p>}
    {r && <><svg className="kt-drift" viewBox="0 0 600 120" role="img" aria-label={tr('Drift over time')}><path d="M0 60H600" /><polyline points={r.points.map(([t, o]) => `${(t / r.secs) * 596 + 2},${60 - (o / top) * 50}`).join(' ')} />{r.points.map(([t, o]) => <circle key={t} cx={(t / r.secs) * 596 + 2} cy={60 - (o / top) * 50} r="3.5" />)}</svg>
      <dl className="kt-facts"><div><dt>{tr('Recorder starts')}</dt><dd>{Math.abs(r.offset).toFixed(3)} s {tr(r.offset > 0 ? 'before the camera' : 'after the camera')}</dd></div><div><dt>{tr('Clock')}</dt><dd>{r.ppm > 0 ? '+' : ''}{r.ppm} ppm</dd></div><div><dt>{tr('Drift at the end')}</dt><dd>{(r.late * 1000).toFixed(0)} ms {tr('after')} {hms(r.secs)}</dd></div></dl>
      {small && <p className="pr-sum">{tr('The clocks agree well. Placing the recording is enough.')}</p>}<Check v={mute} set={setMute} l="Switch off the sound of the camera clips" /></>}
    <div className="kt-foot">{J.job ? <Going {...J as any} /> : <><span className="pr-sum" role="status">{busy ? `${tr('Comparing the sound')}…` : ''}</span><Btn l="Compare" main={!r} off={!a || !b || busy} on={() => void see()} />{r && (small ? <Btn l="Place It" main on={() => place(b, media[b], 1)} /> : <Btn l="Correct and Place It" main on={() => void J.start('undrift', { media: b, ppm: r.ppm })} />)}</>}</div></>
}
function Loop({ E }: { E: any }) {
  const media = E.media as M, p = E.p as Project, c = picked(E) || under(p, E.tRef.current).c, m = c && media[c.media], len = c ? c.out - c.in : 0, [over, setOver] = useState(1), [n, setN] = useState(2), ok = !!m && m.kind !== 'image'
  const J = useKit((q) => { if (!q.media || !c) return; const { id, ...x } = q.media; E.addMedia(q.media); setTimeout(() => { const cur = E.pRef.current as Project, i = cur.clips.findIndex((y) => y.id === c.id); if (i < 0) return; const { trans, ...rest } = cur.clips[i] as any, l = Array.from({ length: n }, (_, k) => ({ ...rest, ...(k === 0 && trans ? { trans } : {}), id: k ? uid() : c.id, media: id, in: 0, out: x.duration, speed: 1, ramp: undefined })); E.commit({ ...cur, clips: [...cur.clips.slice(0, i), ...l, ...cur.clips.slice(i + 1)] }); toast(tr('The clip loops without a seam now.')) }, 60) })
  return !ok ? <Empty>{tr('Put the playhead on a video clip, or select one. Its end is blended into its own beginning.')}</Empty> : <><p className="fm-p">{tr('The end of the clip melts into its own beginning, so it can repeat forever. The loop is shorter than the clip by the length of the blend.')}</p>
    <Row l="Clip"><b className="truncate">{m!.name}, {hms(len)}</b></Row><Row l="Blend"><Num label="Blend" v={over} min={0.1} max={+Math.max(0.1, len / 2 - 0.1).toFixed(1)} step={0.1} set={setOver} u="s" /></Row><Row l="Repeat"><Num label="Repeat" v={n} min={1} max={50} set={(v) => setN(Math.round(v))} u="×" /></Row>
    <div className="kt-foot">{J.job ? <Going {...J as any} /> : <><span className="pr-sum">{tr('New length')}: {hms(Math.max(0, len - over) * n)}</span><Btn l="Make the Loop" main off={len < 0.5} on={() => void J.start('loop', { media: c!.media, a: c!.in, b: c!.out, over })} /></>}</div></>
}
export function FixWin({ E, arg, close }: P) {
  const [tab, setTab] = useState<string>(arg || 'even')
  return <Win title="Repair Recordings" size="is-l" close={close}><Tabs label="Repair Recordings" v={tab} set={setTab} l={[['even', 'Uneven frames'], ['clock', 'Clock drift'], ['loop', 'Seamless loop']]} /><div className="kt-pane">{tab === 'even' ? <Uneven E={E} /> : tab === 'clock' ? <Clock E={E} /> : <Loop E={E} />}</div></Win>
}
/** A new video with uneven frames is noticed by itself, and can be made even with one click. */
export function EvenNote({ E }: { E: any }) {
  const media = E.media as M, [seen] = useState(() => new Set(Object.keys(media))), [first] = useState(() => ({ t: Date.now() })), [bad, setBad] = useState<Even[]>([]), [auto] = useKept('evenask', { on: true })
  useEffect(() => { const l = Object.keys(media).filter((k) => !seen.has(k)); l.forEach((k) => seen.add(k)); const ids = l.filter((k) => media[k].kind === 'video' && !media[k].lost && ((media[k] as any).added || 0) * 1000 > first.t - 5000); if (!auto.on || !ids.length) return; void kit<{ l: Even[] }>('vfr', { ids }).then((r) => { const b = r.l.filter((x) => x.vfr); if (b.length) setBad((o) => [...o, ...b]) }).catch(() => {}) }, [media]) // eslint-disable-line react-hooks/exhaustive-deps
  const J = useKit((r) => { if (!r.swap) return; const map: Record<string, string> = {}; for (const [k, m] of Object.entries<any>(r.swap)) { E.addMedia(m); seen.add(m.id); map[k] = m.id } setBad([]); setTimeout(() => { E.commit(swapMedia(E.pRef.current, map)); toast(`${tr('Even now')}: ${Object.keys(map).length}`) }, 60) })
  if (!bad.length) return null
  return <aside className="kt-note" role="status"><b>{tr('Uneven frame times')}</b><p>{bad.length === 1 ? bad[0].name : `${bad.length} ${tr('new videos')}`}: {tr('the sound can drift in a long film.')}</p>{J.job ? <Going {...J as any} /> : <div><Btn l="Not Now" on={() => setBad([])} /><Btn l="Make Even" main on={() => void J.start('cfr', { ids: bad.map((x) => x.id), fps: 0 })} /></div>}</aside>
}

// ── GIF and WebP ──
export function SmallWin({ E, arg, close }: P) {
  const p = E.p as Project, media = E.media as M, [o, set] = useKept('small', { kind: 'gif', fps: 15, w: 480, colors: 128, dither: 'sierra2_4a', q: 75, loop: 0, mb: 0 }), jobs = (((p as any).rq || []) as any[]).filter((q) => q.st === 'done' && q.out && /\.(mp4|mov|mkv|webm)$/i.test(q.out)).reverse(), sel = picked(E), vids = pool(media, (m) => m.kind === 'video')
  const list: [string, string][] = [...(sel && media[sel.media]?.kind === 'video' ? [['sel', 'The selected clip'] as [string, string]] : []), ...jobs.map((q) => [`j:${q.id}`, `${tr('Export')}: ${String(q.out).split(/[\\/]/).pop()}`] as [string, string]), ...vids.map(([k, n]) => [`m:${k}`, n] as [string, string])], [src, setSrc] = useState<string>(arg || list[0]?.[0] || ''), [a, setA] = useState(0), [b, setB] = useState(0), [name, setName] = useState(''), [got, setGot] = useState<any>(null), gif = o.kind === 'gif'
  const J = useKit((r) => { if (r.out) { setGot(r); if (!r.ok) toast(tr('It could not be made that small. Choose a shorter part.'), false) } })
  const go = () => { setGot(null); const body = src === 'sel' && sel ? { media: sel.media, a: sel.in + a, b: b ? sel.in + b : sel.out } : src.startsWith('j:') ? { project: p.id, job: src.slice(2), a, b } : { media: src.slice(2), a, b }; void J.start('small', { ...o, ...body, name: name.trim() || p.name }) }
  return <Win title="GIF and Animated WebP" close={close} foot={J.job ? <Going {...J as any} /> : <><span className="pr-sum" role="status">{got ? `${got.mb} MB, ${got.w} px, ${got.fps} fps${gif ? `, ${got.colors} ${tr('colors')}` : ''}` : ''}</span>{got && <Btn l="Show in Folder" on={() => void ask('show', { path: got.out })} />}<Btn l="Make the File" main off={!src} on={go} /></>}>
    {!list.length ? <Empty>{tr('Add a video or export the film first.')}</Empty> : <>
      <Row l="From"><Sel label="From" v={src} l={list} set={setSrc} /></Row><Row l="Part"><span className="kt-slot"><Num label="Start" v={a} min={0} max={36000} step={0.1} set={setA} u="s" /><span>–</span><Num label="End, 0 is the whole length" v={b} min={0} max={36000} step={0.1} set={setB} u="s" /></span></Row>
      <Row l="Format"><Pick label="Format" v={o.kind} l={[['gif', 'GIF'], ['webp', 'WebP']]} set={(v) => set({ kind: v })} /></Row><Row l="Width"><Num label="Width" v={o.w} min={64} max={1920} step={16} set={(v) => set({ w: v })} u="px" /></Row>
      <Row l="Frame rate" note="Fewer frames are the quickest way to a smaller file."><Num label="Frame rate" v={o.fps} min={2} max={50} set={(v) => set({ fps: v })} u="fps" /></Row>
      {gif ? <><Row l="Colors"><Num label="Colors" v={o.colors} min={4} max={256} step={4} set={(v) => set({ colors: v })} /></Row><Row l="Dithering"><Sel label="Dithering" v={o.dither} l={[['sierra2_4a', 'Soft'], ['floyd_steinberg', 'Fine grain'], ['bayer', 'Pattern, smaller file'], ['none', 'None, flat colors']]} set={(v) => set({ dither: v })} /></Row></> : <Row l="Quality"><Num label="Quality" v={o.q} min={1} max={100} set={(v) => set({ q: v })} /></Row>}
      <Row l="Repeat" note="0 repeats forever."><Num label="Repeat" v={o.loop} min={0} max={100} set={(v) => set({ loop: Math.round(v) })} u="×" /></Row><Row l="Largest size" note="0 is no limit. When the file is larger, colors, frames and width go down until it fits."><Num label="Largest size" v={o.mb} min={0} max={200} step={0.5} set={(v) => set({ mb: v })} u="MB" /></Row><Row l="Name"><Text label="Name" v={name} ph={p.name} max={80} set={setName} /></Row></>}
  </Win>
}

// ── files, storage, lost ones ──
type File1 = { id: string; name: string; kind: string; size: number; state: string; say: string }
const STATE: Record<string, string> = { ok: 'Good', gone: 'Missing', bad: 'Cannot be opened', changed: 'Changed', hurt: 'Damaged' }
function Whole({ E }: { E: any }) {
  const [deep, setDeep] = useState(false), [r, setR] = useState<{ l: File1[]; size: number } | null>(null), [broken, setBroken] = useState<{ id: string; name: string; at: number; n: number }[]>([]), J = useKit((q) => { if (q.l) setR(q) })
  const load = () => void ask<any>('broken').then((x) => x && setBroken(x.l)); useEffect(load, [])
  const bad = r?.l.filter((x) => x.state !== 'ok') || []
  return <>{!!broken.length && <><h4 className="pr-h">{tr('Projects that cannot be opened')}</h4><div className="kt-list">{broken.map((x) => <div key={x.id}><i className="is-no" /><span className="flex-1 truncate">{x.name || x.id}</span><small>{x.n ? `${tr('Last good version')}: ${new Date(x.at * 1000).toLocaleString()}` : tr('No earlier version is left.')}</small><Btn l="Bring It Back" off={!x.n} on={() => void ask('mend', { id: x.id }).then((q) => { if (q) { toast(tr('The project is back. Find it on the first page.')); load() } })} /></div>)}</div></>}
    <p className="fm-p">{tr('Every file this film uses is opened, and the last seconds of each one are read. The full check reads every file from start to end, which takes longer.')}</p><Check v={deep} set={setDeep} l="Full check" />
    {r && (r.l.length ? <div className="kt-list is-long">{[...bad, ...r.l.filter((x) => x.state === 'ok')].map((x) => <div key={x.id}><i className={x.state === 'ok' ? 'is-ok' : 'is-no'} /><span className="flex-1 truncate" title={x.name}>{x.name}</span>{x.say && <small title={x.say} className="truncate">{tr(x.say)}</small>}<small className={x.state === 'ok' ? '' : 'is-bad'}>{tr(STATE[x.state] || x.state)}</small><time>{x.size ? bytes(x.size) : ''}</time></div>)}</div> : <Empty>{tr('This film uses no files yet.')}</Empty>)}
    <div className="kt-foot">{J.job ? <Going {...J as any} /> : <><span className="pr-sum" role="status">{r ? bad.length ? `${tr('Files with a problem')}: ${bad.length}` : `${tr('Every file is good')} (${bytes(r.size)})` : ''}</span><Btn l="Earlier Versions..." on={() => E.ask('history')} /><Btn l="Check the Files" main on={() => void J.start('check', { project: E.pid, deep })} /></>}</div></>
}
type Use = { edit: number; cache: number; made: number; originals: number; export: number }
const PART: [keyof Use, string, string][] = [['originals', 'Your files', '#5b8def'], ['made', 'Made by the editor', '#49b08a'], ['cache', 'Cache', '#e0a13c'], ['export', 'Latest export', '#b07ae0'], ['edit', 'Edit and history', '#9aa3b2']]
function Space({ E }: { E: any }) {
  const [d, setD] = useState<{ projects: Record<string, Use>; cache: number; proxies: number } | null>(null), [names, setNames] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false), load = () => { api<any>('/api/video/studio/storage').then(setD).catch(oops); api<any>('/api/video/studio/projects').then((r) => setNames(Object.fromEntries(r.projects.map((x: any) => [x.id, x.name])))).catch(oops) }; useEffect(load, [])
  const rows = Object.entries(d?.projects || {}).filter(([k]) => names[k]).map(([k, u]) => ({ k, u, n: PART.reduce((s, [q]) => s + (u[q] || 0), 0) })).sort((a, b) => +(b.k === E.pid) - +(a.k === E.pid) || b.n - a.n), most = Math.max(1, ...rows.map((x) => x.n))
  const clear = async (pid: string) => { setBusy(true); try { const r = await post('/api/video/studio/storage/clear', { project: pid, proxies: false }); toast(`${tr('Freed')}: ${bytes(r.freed)}`); load() } catch (e) { oops(e) } finally { setBusy(false) } }
  return !d ? <p className="pr-sum" role="status">{tr('Counting')}…</p> : <><ul className="kt-key">{PART.map(([k, l, c]) => <li key={k}><i style={{ background: c }} />{tr(l)}</li>)}</ul>
    <div className="kt-disk">{rows.map(({ k, u, n }) => <div key={k}><header><b className="truncate">{names[k]}</b>{k === E.pid && <small>{tr('Open now')}</small>}<span>{bytes(n)}</span><Btn l="Clear Cache" off={busy || !u.cache} on={() => void clear(k)} /></header><em style={{ width: `${Math.max(2, (n / most) * 100)}%` }} role="img" aria-label={PART.map(([q, l]) => `${tr(l)} ${bytes(u[q] || 0)}`).join(', ')}>{PART.map(([q, l, c]) => (u[q] ? <i key={q} title={`${tr(l)}: ${bytes(u[q])}`} style={{ flexGrow: u[q], background: c }} /> : null))}</em></div>)}</div>
    <div className="kt-foot"><span className="pr-sum">{tr('Clearing never touches your own files, your edits or your exports.')} {tr('Proxies')}: {bytes(d.proxies)}</span><Btn l={`${tr('Clear All Cache')} (${bytes(d.cache)})`} main off={busy || !d.cache} on={() => void clear('')} /></div></>
}
function Lost({ E }: { E: any }) {
  const media = E.media as M, mine = usedIn(E.p), lost = Object.entries(media).filter(([, m]) => m.lost).sort((a, b) => +mine.has(b[0]) - +mine.has(a[0])), [folder, setFolder] = useKept('findin', { f: '' }), [r, setR] = useState<any>(null), [take, setTake] = useState<Record<string, string>>({}), J = useKit((q) => { if (q.l && 'all' in q) { setR(q); const had = new Set<string>(), t: Record<string, string> = {}; for (const x of [...q.l].sort((a: any, b: any) => +mine.has(b.id) - +mine.has(a.id) || (b.found[0]?.sure || 0) - (a.found[0]?.sure || 0))) { const f = x.found.find((y: any) => y.sure >= 70 && !had.has(y.path)); if (f) { had.add(f.path); t[x.id] = f.path } } setTake(t) } })  // one found file is offered for one missing file; more is the user's choice
  const use = async () => { const q = await ask<{ n: number }>('relink', { pairs: take }); if (q) { toast(`${tr('Connected again')}: ${q.n}`); setR(null); setTake({}); const m = await api<any>('/api/video/studio/media').catch(oops); if (m) for (const id of Object.keys(take)) if (m.media[id]) E.addMedia({ id, ...m.media[id] }) } }
  return <><p className="fm-p">{tr('Files that were moved or renamed are found by what is inside them: their length, picture size and name are compared. Every match says how sure it is.')}</p><Row l="Look in"><Text label="Look in" ph="D:\Footage" max={400} v={folder.f} set={(f) => setFolder({ f })} /></Row>
    {!lost.length && !r ? <Empty>{tr('No file is missing.')}</Empty> : <div className="kt-list is-long">{(r ? [...r.l].sort((a: any, b: any) => +!!b.found.length - +!!a.found.length || +mine.has(b.id) - +mine.has(a.id)) : lost.map(([id, m]) => ({ id, name: m.name, found: null }))).map((x: any) => <div key={x.id}><span className="flex-1 truncate" title={x.name}>{x.name}</span>{x.found === null ? <small className="is-bad">{tr('Missing')}</small> : x.found.length ? <select aria-label={`${tr('Match for')} ${x.name}`} value={take[x.id] || ''} onChange={(e) => setTake(({ [x.id]: _, ...o }) => (e.target.value ? { ...o, [x.id]: e.target.value } : o))}><option value="">{tr('Leave it')}</option>{x.found.map((f: any) => <option key={f.path} value={f.path} title={f.path}>{f.sure}% {f.name}</option>)}</select> : <small>{tr('Nothing like it')}</small>}</div>)}</div>}
    {r && !r.all && <p className="pr-sum">{tr('The folder is very large; only a part of it was searched. Choose a smaller folder.')}</p>}
    <div className="kt-foot">{J.job ? <Going {...J as any} /> : <><span className="flex-1" /><Btn l="Search" main={!Object.keys(take).length} off={!lost.length || !folder.f.trim()} on={() => void J.start('fuzzy', { folder: folder.f })} />{r && <Btn l="Connect" main off={!Object.keys(take).length} on={() => void use()} />}</>}</div></>
}
export function FilesWin({ E, arg, close }: P) {
  const lost = useMemo(() => Object.values(E.media as M).filter((m) => m.lost).length, [E.media]), [tab, setTab] = useState<string>(arg || 'whole')
  return <Win title="Files and Storage" size="is-l" close={close}><Tabs label="Files and Storage" v={tab} set={setTab} l={[['whole', 'Check'], ['space', 'Storage'], ['lost', 'Missing files', lost]]} /><div className="kt-pane">{tab === 'whole' ? <Whole E={E} /> : tab === 'space' ? <Space E={E} /> : <Lost E={E} />}</div></Win>
}

// ── speed of this PC ──
type B1 = { codec: string; enc: string; name: string; size: string; fps: number; x: number }
const COD: Record<string, string> = { h264: 'H.264', h265: 'H.265', av1: 'AV1' }
export function BenchWin({ E, close }: P) {
  const [r, setR] = useState<{ l?: B1[]; at?: number; pc?: any } | null>(null), J = useKit((q) => { if (q.pc) setR(q) }); useEffect(() => { void ask<any>('benchlast').then((q) => setR(q)) }, [])
  const l = (r?.l || []).filter((x) => x.fps > 0), top = Math.max(1, ...l.map((x) => x.fps)), best = (cod: string, size: string) => l.filter((x) => x.codec === cod && x.size === size).sort((a, b) => b.fps - a.fps)[0], fast = best('h264', '1080p 30'), four = best('h265', '4K 30')
  const use = (x: B1) => { const p = E.pRef.current as any; E.commit({ ...p, dlv: { ...(p.dlv || {}), cur: fit({ ...fresh(p), ...(p.dlv?.cur || {}), codec: x.codec, enc: x.enc } as any) } }); toast(`${tr('Exports of this film use')} ${COD[x.codec]}, ${x.name}`) }
  return <Win title="Render Speed of This PC" size="is-l" close={close} foot={J.job ? <Going {...J as any} /> : <><span className="pr-sum">{r?.at ? `${tr('Measured')}: ${new Date(r.at * 1000).toLocaleString()}` : ''}</span><Btn l={l.length ? 'Measure Again' : 'Measure'} main={!l.length} on={() => void J.start('bench', {})} /></>}>
    {!l.length ? <Empty>{tr('Every encoder of this PC makes the same short film in HD and 4K. It takes about a minute, and the fastest one is recommended.')}</Empty> : <>
      {r?.pc && <p className="fm-p">{[r.pc.gpu, r.pc.cpu, `${r.pc.cores} ${tr('cores')}`, `${r.pc.ram} GB`].filter(Boolean).join(' · ')}</p>}
      <div className="kt-best2">{fast && <div><b>{tr('For the web and phones')}</b><span>H.264, {fast.name}</span><small>{Math.round(fast.fps)} fps, {fast.x}× {tr('real time')}</small><Btn l="Use for This Film" main on={() => use(fast)} /></div>}{four && <div><b>{tr('For 4K and small files')}</b><span>H.265, {four.name}</span><small>{Math.round(four.fps)} fps, {four.x}× {tr('real time')}</small><Btn l="Use for This Film" on={() => use(four)} /></div>}</div>
      <table className="kt-bench"><thead><tr><th>{tr('Format')}</th><th>{tr('Made by')}</th><th>{tr('Picture')}</th><th>{tr('Speed')}</th></tr></thead><tbody>{[...(r?.l || [])].sort((a, b) => a.size.localeCompare(b.size) || b.fps - a.fps).map((x) => <tr key={x.codec + x.enc + x.size}><td>{COD[x.codec]}</td><td>{x.name}</td><td>{x.size}</td><td>{x.fps ? <><em><i style={{ width: `${(x.fps / top) * 100}%` }} /></em>{Math.round(x.fps)} fps</> : tr('Does not work here')}</td></tr>)}</tbody></table></>}
  </Win>
}
