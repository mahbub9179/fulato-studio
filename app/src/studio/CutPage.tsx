import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowDownToLine, Captions, Grid2x2, ArrowLeft, ArrowRight, ArrowRightToLine, Columns2, FastForward, Film, Layers2, Loader2, Pause, Play, Replace, Scan, SlidersVertical, SquareStack, Timer, X, ZoomIn } from 'lucide-react'
import { mediaUrl, post, toast } from '../api'
import { clipGeo, clipLen, clipOpts, fmt, goTo, starts, tc } from '../Editor'
import { Slider } from '../ui'
import * as cuts from './cuts'
import { still } from './frame'
import { clamp, dragging } from './parts'
import type { Host, Media, Project } from './host'
import { Angles, ScriptCut } from './SmartCut'
import { getView, putTab, setView, useTab, useView } from './view'
import { useBus } from './menu/bus'

type Tape = { mid: string; m: Media; a: number; len: number }
const url = (id: string) => mediaUrl(`/api/video/studio/media/${id}/file`), thumb = (id: string) => mediaUrl(`/api/video/studio/media/${id}/thumb`)
const synced = new Map<string, Promise<{ media: string; off: number; sure: number }[]>>()
const hue = (s: string) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h }
export default function CutPage({ h }: { h: Host }) {
  const { p, media, t } = h, [tape, setTape] = useState(false), [tp, setTp] = useState(0), [run, setRun] = useState(false), [mark, setMark] = useState<{ mid: string; a?: number; b?: number }>({ mid: '' })
  const [ab, setAb] = useState(false), [bin0, setBin0] = useTab<string>('cut.bin', ''), bin = bin0 === '1', setBin = (v: boolean) => setBin0(v ? '1' : ''), [bore, setBore] = useState(false), [long, setLong] = useState(8), [short, setShort] = useState(0.5), [fast, setFast] = useState(false), [order, setOrder] = useState<'name' | 'len'>('name')
  const [ang, setAng] = useState(false), [scr, setScr] = useState(false), want = useView().want
  useEffect(() => { if (!getView().want) return; if (want === 'script') setScr(true); else if (want === 'angles') { setAng(true); setTape(false); setAb(false) } setView({ want: undefined }) }, [want])
  const all = useMemo<Tape[]>(() => { let a = 0; const l = Object.entries(media).filter(([, m]) => m.kind !== 'audio'); l.sort((x, y) => (order === 'name' ? x[1].name.localeCompare(y[1].name, undefined, { numeric: true }) : x[1].duration - y[1].duration)); return l.map(([mid, m]) => { const len = m.kind === 'image' ? 3 : m.duration, o = { mid, m, a, len }; a += len; return o }) }, [media, order])
  const whole = all.length ? all[all.length - 1].a + all[all.length - 1].len : 0, cur = all.find((x) => tp >= x.a && tp < x.a + x.len) || all[0], mine = mark.mid === cur?.mid ? mark : { mid: cur?.mid || '' }, a = mine.a ?? 0, b = mine.b ?? cur?.len ?? 0
  const vid = useRef<HTMLVideoElement>(null), local = cur ? tp - cur.a : 0
  useEffect(() => { const v = vid.current; if (v && !run) goTo(v, local) }, [local, run, cur?.mid, tape])
  useEffect(() => { if (!run || !cur) return; const v = vid.current; if (cur.m.kind === 'video' && v) { v.currentTime = local; void v.play().catch(() => setRun(false)) } let f = 0, last = performance.now(), im = local; const go = () => { const now = performance.now(); im = cur.m.kind === 'video' && v ? v.currentTime : im + (now - last) / 1000; last = now; const x = cur.a + im; if (im >= cur.len - 0.05) { if (x >= whole - 0.1) return setRun(false); setTp(cur.a + cur.len + 0.001) } else { setTp(x); f = requestAnimationFrame(go) } }; f = requestAnimationFrame(go); return () => { cancelAnimationFrame(f); v?.pause() } }, [run, cur?.mid])
  // I and O mark the part of the source; they only listen while the tape is open
  useEffect(() => { if (!tape || !cur) return; const f = (e: KeyboardEvent) => { if (/INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName) || e.ctrlKey || e.altKey) return; const k = e.key.toLowerCase(), v = +local.toFixed(3); if (k === 'i') setMark({ mid: cur.mid, a: v, b: (mine.b ?? 1e9) > v + 0.1 ? mine.b : undefined }); else if (k === 'o') setMark({ mid: cur.mid, b: v, a: (mine.a ?? -1) < v - 0.1 ? mine.a : undefined }); else if (k === ' ') setRun((x) => !x); else return; e.preventDefault(); e.stopImmediatePropagation() }; addEventListener('keydown', f, true); return () => removeEventListener('keydown', f, true) }, [tape, cur?.mid, local, mark])
  const apply = (r: Project | string, sel?: string) => { if (typeof r === 'string') return toast(r, false); h.commit(r); if (sel) h.setSel({ kind: 'clip', id: sel }) }
  const src = () => { if (!cur) { toast('Add a video or picture first.', false); return null } return cur }
  const clip = () => { const s = src(); return s && cuts.newClip(s.mid, s.m.kind === 'image' ? 0 : a, s.m.kind === 'image' ? 3 : b) }
  const now = () => h.tRef.current, q = () => h.pRef.current!
  const face = async (): Promise<[number, number] | undefined> => { const x = cuts.at(q(), now()); if (!x.c || media[x.c.media]?.kind !== 'video') return; const m = media[x.c.media], s = x.c.in + (now() - x.st) * x.c.speed; try { const r = await post('/api/video/studio/track', { media: x.c.media, from: s, to: Math.min(m.duration, s + 0.4), face: true }); const z = r.pts?.[0]; return z && clipGeo(x.c, m, p.w, p.h).toFrame(z[1], z[2], now() - x.st) } catch { return undefined } }
  const close = async () => { h.setBusy('Finding the face…'); const f = await face(); h.setBusy(''); const r = cuts.closeUp(q(), now(), 5, 1.5, f); apply(r); if (typeof r !== 'string') toast(f ? 'Close up on the face' : 'Close up on the middle: no face was found') }
  /** Where other videos line up with `ref` by their sound; `mid` is always one of them. */
  const offsets = (ref: string, mid = '') => { const key = ref + ' ' + mid; if (!synced.has(key)) { const fit = all.filter((x) => x.m.kind === 'video' && x.m.has_audio && x.len >= 1.2 && x.mid !== ref), ids = [ref, ...(mid ? fit.filter((x) => x.mid === mid) : fit.slice(-8)).map((x) => x.mid)]; const r = ids.length < 2 ? Promise.resolve([]) : post('/api/video/studio/multicam', { media: ids }).then((z) => z.angles as any[]); synced.set(key, r); r.catch(() => synced.delete(key)) } return synced.get(key)! }
  /** The source goes over the picture at the place where its sound fits. */
  const overSync = async (mid = src()?.mid) => {
    const x = cuts.at(q(), now()); if (!mid) return; if (!x.c || !media[x.c.media]?.has_audio) return toast('Put the playhead on a clip with sound first.', false); if (mid === x.c.media) return toast('Choose a different source than the clip at the playhead.', false)
    h.setBusy('Lining up by sound…')
    try { const o = (await offsets(x.c.media, mid)).find((y) => y.media === mid); if (!o) return toast('This source has no sound to line up with.', false); if (o.sure < 0.05) return toast('The sounds do not match, so there is no common place.', false)
      const len = clipLen(x.c), st = x.c.in - o.off, m = media[mid], from = Math.max(0, (now() - x.st) + (st < 0 ? Math.max(0, -st - (now() - x.st)) : 0)), s0 = st + from, dur = Math.min(len - from, m.duration - s0); if (dur < 0.2) return toast('This source did not run at that moment.', false)
      h.commit({ ...q(), overlays: [...q().overlays, cuts.topOvl(mid, x.st + from, dur, s0)] }); toast('Placed on top, in sync') } catch (e) { toast((e as Error).message, false) } finally { h.setBusy('') }
  }
  const near = cuts.nearest(p, t), flags = bore ? cuts.boring(p, long, short) : [], bar = useRef<HTMLDivElement>(null), st = starts(p), dur = Math.max(h.dur, 0.1)
  // fast review: every clip takes about four seconds
  const under = cuts.at(p, t).i
  useEffect(() => { if (fast && h.playing) h.rate(cuts.reviewRate(clipLen(p.clips[under] || p.clips[0]))) }, [fast, under, h.playing && fast])
  useEffect(() => { if (!h.playing) setFast(false) }, [h.playing])
  useEffect(() => { putTab('cut.fast', fast ? '1' : ''); return () => putTab('cut.fast', '') }, [fast])
  const review = () => { if (fast) { setFast(false); return h.play() } if (!p.clips.length) return toast('Add a clip to the timeline first.', false); setFast(true); h.rate(cuts.reviewRate(clipLen(p.clips[under] || p.clips[0]))) }
  useBus({ cut: (m: string) => { if (m === 'fast') review() } })
  const B = (Ic: any, l: string, d: string, on: () => void, off = false, act?: boolean) => <button key={l} className="ct-b" title={d} aria-pressed={act} disabled={off} onClick={on}><Ic size={16} strokeWidth={1.7} /><span>{l}</span></button>
  const none = !cur, has = p.clips.length > 0
  const strip = <div className="ct"><div className="ct-bar" role="toolbar" aria-label="Cut tools">
    {B(Film, 'Source tape', 'Look through every file as one long tape. I and O mark the part you want', () => { setTape(!tape); setRun(false) }, none, tape)}<span className="nle-sep" />
    {B(ArrowDownToLine, 'Insert', 'Insert the source at the cut nearest to the playhead', () => { const c = clip(); if (c) apply(cuts.smartInsert(q(), c, now()), c.id) }, none)}{B(ArrowRightToLine, 'Append', 'Add the source after the last clip', () => { const c = clip(); if (c) apply(cuts.append(q(), c), c.id) }, none)}
    {B(Replace, 'Ripple overwrite', 'Replace the clip at the playhead; everything after it moves along', () => { const c = clip(); if (c) apply(cuts.rippleOver(q(), c, now()), c.id) }, none || !has)}{B(ZoomIn, 'Close up', 'Five seconds closer on the face at the playhead', () => void close(), !has || !!h.busy)}
    {B(Layers2, 'Place on top', 'Put the source over the picture at the playhead', () => { const s = src(); if (s) h.commit(cuts.onTop(q(), s.mid, a, s.m.kind === 'image' ? 3 : b, now())) }, none || !has)}{B(SquareStack, 'Source overwrite', 'Put the source on top exactly where its sound matches', () => void overSync(), none || !has || !!h.busy)}<span className="nle-sep" />
    {B(ArrowLeft, 'Swap back', 'Change places with the clip before', () => apply(cuts.swap(q(), h.sel?.kind === 'clip' ? h.sel.id : p.clips[under]?.id, -1)), !has)}{B(ArrowRight, 'Swap on', 'Change places with the clip after', () => apply(cuts.swap(q(), h.sel?.kind === 'clip' ? h.sel.id : p.clips[under]?.id, 1)), !has)}<span className="nle-sep" />
    {B(Columns2, 'Trim editor', 'Both sides of the nearest cut, side by side', () => { setAb(!ab); setTape(false) }, p.clips.length < 2, ab)}{B(Scan, 'Sync bin', 'What the other cameras saw at this moment', () => setBin(!bin), !has, bin)}{B(Timer, 'Boring detector', 'Marks shots that are too long and cuts that are too fast', () => setBore(!bore), !has, bore)}{B(FastForward, 'Fast review', 'Play the film quickly: long shots run faster', review, !has, fast)}{B(SlidersVertical, 'Audio level', 'The mixer beside the timeline', () => h.setMixer?.(!h.mixer), false, h.mixer)}
      <span className="nle-sep" />{B(Captions, 'Script cut', 'A rough cut from a written script', () => setScr(true), none)}{B(Grid2x2, 'Angles', 'Every angle of the multicam clip at once; can follow the speaker', () => { setAng(!ang); setTape(false); setAb(false) }, !p.clips.some((c) => c.mc), ang)}
    </div>
    {bore && <div className="ct-bore"><Slider label="Too long" value={long} def={8} min={2} max={60} step={0.5} mul={1} unit=" s" fmt={(v) => v.toFixed(1)} onChange={setLong} onCommit={() => {}} /><Slider label="Too short" value={short} def={0.5} min={0.1} max={2} step={0.05} mul={1} unit=" s" fmt={(v) => v.toFixed(2)} onChange={setShort} onCommit={() => {}} /><span>{flags.filter((f) => f.k === 'long').length} long, {flags.filter((f) => f.k === 'short').length} short</span><button className="hud-btn" disabled={!flags.length} onClick={() => { const n = flags.find((f) => f.a > now() + 0.05) || flags[0]; h.seek(n.a); h.setSel({ kind: 'clip', id: p.clips[n.i].id }) }}>Next</button></div>}
    {bin && <SyncBin h={h} offsets={offsets} place={overSync} />}
    <div className="ct-mini" ref={bar} role="slider" aria-label="Whole film" aria-valuemin={0} aria-valuemax={+dur.toFixed(1)} aria-valuenow={+t.toFixed(1)} tabIndex={0} onPointerDown={(e) => { const go = (m: { clientX: number }) => { const r = bar.current!.getBoundingClientRect(); h.seek(clamp((m.clientX - r.left) / r.width, 0, 1) * dur) }; go(e); dragging(go) }}>
      {p.overlays.map((o) => <i key={o.id} className="ct-o" style={{ left: `${(o.start / dur) * 100}%`, width: `${(o.dur / dur) * 100}%` }} />)}
      {p.clips.map((c, i) => <i key={c.id} className={`ct-c ${h.sel?.id === c.id ? 'is-on' : ''}`} style={{ left: `${(st[i] / dur) * 100}%`, width: `${(clipLen(c) / dur) * 100}%`, background: `hsl(${hue(c.media)} 32% 34%)` }} />)}
      {p.audio.map((x) => <i key={x.id} className="ct-a" style={{ left: `${(x.start / dur) * 100}%`, width: `${((x.out - x.in) / dur) * 100}%` }} />)}
      {flags.map((f) => <i key={'f' + f.i} className={`ct-f is-${f.k}`} title={f.k === 'long' ? 'This shot is long' : 'This cut is fast'} style={{ left: `${(f.a / dur) * 100}%`, width: `${((f.b - f.a) / dur) * 100}%` }} />)}
      {has && <b className="ct-n" title="Insert goes here" style={{ left: `${(near.t / dur) * 100}%` }} />}<b className="ct-p" style={{ left: `${(t / dur) * 100}%` }} /></div></div>
  const over = tape && cur ? <div className="ct-tape"><div className="ct-view">{cur.m.kind === 'image' ? <img src={url(cur.mid)} alt="" /> : <video ref={vid} key={cur.mid} src={url(cur.mid)} playsInline preload="auto" />}<span className="ct-tag">{cur.m.name}</span><button className="nle-icon ct-x" aria-label="Close the source tape" title="Close" onClick={() => { setTape(false); setRun(false) }}><X size={15} /></button></div>
    <div className="ct-tl"><button className="nle-icon" aria-label={run ? 'Pause' : 'Play'} onClick={() => setRun(!run)}>{run ? <Pause size={15} /> : <Play size={15} />}</button><span className="tc">{tc(local)}</span>
      <div className="ct-reel" onPointerDown={(e) => { const el = e.currentTarget, go = (m: { clientX: number }) => { const r = el.getBoundingClientRect(); setTp(clamp((m.clientX - r.left) / r.width, 0, 0.9999) * whole) }; setRun(false); go(e); dragging(go) }}>{all.map((x) => <i key={x.mid} title={x.m.name} className={x === cur ? 'is-on' : ''} style={{ left: `${(x.a / whole) * 100}%`, width: `${(x.len / whole) * 100}%`, backgroundImage: `url("${thumb(x.mid)}")` }} />)}{(mine.a !== undefined || mine.b !== undefined) && <i className="ct-io" style={{ left: `${((cur.a + a) / whole) * 100}%`, width: `${((b - a) / whole) * 100}%` }} />}<b className="ct-p" style={{ left: `${(tp / whole) * 100}%` }} /></div>
      <span className="tc">{fmt(a)} – {fmt(b)}</span><button className="nle-chip" title="Start of the part (I)" onClick={() => setMark({ ...mine, a: +local.toFixed(3) })}>In</button><button className="nle-chip" title="End of the part (O)" onClick={() => setMark({ ...mine, b: +local.toFixed(3) })}>Out</button><button className="nle-chip" title="Order of the tape" onClick={() => setOrder(order === 'name' ? 'len' : 'name')}>{order === 'name' ? 'By name' : 'By length'}</button></div></div>
    : ang ? <Angles h={h} close={() => setAng(false)} /> : ab ? <TrimAB h={h} near={near} close={() => setAb(false)} /> : null
  return <>{h.slots.X && createPortal(strip, h.slots.X)}{h.slots.O && over && createPortal(over, h.slots.O)}{scr && <ScriptCut h={h} close={() => setScr(false)} />}</>
}
/** The last picture of one clip beside the first of the next. */
function TrimAB({ h, near, close }: { h: Host; near: { i: number; t: number }; close: () => void }) {
  const { p, media } = h, i = clamp(near.i, 1, p.clips.length - 1), A = p.clips[i - 1], B = p.clips[i], cA = useRef<HTMLCanvasElement>(null), cB = useRef<HTMLCanvasElement>(null), fps = p.fps || 30, live = useRef(i); live.current = i
  useEffect(() => { let on = true; const st = starts(p), put = async (c: typeof A, k: number, end: boolean, el: HTMLCanvasElement | null) => { const m = media[c.media]; if (!m || !el) return; const l = end ? Math.max(0, clipLen(c) - 1 / fps) : 0, r = await still(c.media, m.kind, c.in + l * c.speed, clipOpts(p, media, c, st[k], st[k] + l, false), 640, p.w / p.h); if (on && r) { el.width = r.width; el.height = r.height; el.getContext('2d')!.drawImage(r, 0, 0) } }; void put(A, i - 1, true, cA.current); void put(B, i, false, cB.current); return () => { on = false } }, [A?.id, B?.id, A?.out, B?.in, p.w, p.h])
  const move = (side: 'a' | 'b' | 'roll', n: number) => { const q = h.pRef.current!, next = cuts.trim(q, media, i, side, n / fps), len = (x: Project) => x.clips.map((c) => c.in + ',' + c.out).join(); if (len(q) === len(next)) toast('There is no more footage on that side.', false); else h.commit(next) }
  const drag = (e: React.PointerEvent, side: 'a' | 'b' | 'roll') => { const before = h.pRef.current!; let next = before; dragging((m) => { next = cuts.trim(before, media, i, side, Math.round((m.clientX - e.clientX) / 4) / fps); h.setP(next) }, () => next !== before && h.commit(next, before)) }
  const row = (side: 'a' | 'b' | 'roll', l: string, d: string) => <div className="ct-row"><span title={d}>{l}</span>{[-5, -1, 1, 5].map((n) => <button key={n} className="nle-chip" onClick={() => move(side, n)}>{n > 0 ? `+${n}` : n}</button>)}</div>
  return <div className="ct-tape"><div className="ct-ab"><div onPointerDown={(e) => drag(e, 'a')}><canvas ref={cA} /><span className="ct-tag">{media[A.media]?.name} · ends {tc(A.out)}</span></div><b title="Drag to move the cut" onPointerDown={(e) => drag(e, 'roll')} /><div onPointerDown={(e) => drag(e, 'b')}><canvas ref={cB} /><span className="ct-tag">{media[B.media]?.name} · starts {tc(B.in)}</span></div><button className="nle-icon ct-x" aria-label="Close the trim editor" onClick={close}><X size={15} /></button></div>
    <div className="ct-tl justify-center">{row('a', 'Out', 'Where the first clip ends')}{row('roll', 'Roll', 'Moves the cut; the film keeps its length')}{row('b', 'In', 'Where the next clip starts')}</div></div>
}
/** The same moment in the other files, found by sound. */
function SyncBin({ h, offsets, place }: { h: Host; offsets: (ref: string) => Promise<{ media: string; off: number; sure: number }[]>; place: (mid: string) => void }) {
  const { p, media, t } = h, x = cuts.at(p, t), ref = x.c?.media || '', [l, setL] = useState<{ media: string; off: number; sure: number }[] | null | string>(null), s = x.c ? x.c.in + (t - x.st) * x.c.speed : 0
  useEffect(() => { if (!ref) return; let on = true; setL(null); if (!media[ref]?.has_audio) { setL('The clip at the playhead has no sound to compare.'); return } offsets(ref).then((r) => on && setL(r)).catch((e) => on && setL((e as Error).message)); return () => { on = false } }, [ref])
  if (!x.c) return <div className="ct-bin"><span>Put the playhead on a clip.</span></div>
  if (typeof l === 'string') return <div className="ct-bin"><span>{l}</span></div>
  if (!l) return <div className="ct-bin"><Loader2 size={14} className="animate-spin" /><span>Comparing the sound of your files…</span></div>
  const ok = l.filter((o) => o.media !== ref && o.sure >= 0.05 && s - o.off >= 0 && s - o.off < (media[o.media]?.duration || 0))
  return <div className="ct-bin">{ok.map((o) => <Angle key={o.media} m={media[o.media]} id={o.media} at={s - o.off} moving={h.playing} on={() => place(o.media)} />)}{!ok.length && <span>No other file ran at this moment.</span>}</div>
}
function Angle({ m, id, at, moving, on }: { m: Media; id: string; at: number; moving: boolean; on: () => void }) {
  const v = useRef<HTMLVideoElement>(null)
  useEffect(() => { const e = v.current; if (e && (!moving || Math.abs(e.currentTime - at) > 0.4)) goTo(e, at) }, [at, moving])
  return <button onClick={on} title={`Place ${m.name} on top, in sync`}><video ref={v} src={url(id)} muted playsInline preload="auto" /><span>{m.name}</span></button>
}
