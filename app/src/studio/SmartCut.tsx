import { useEffect, useMemo, useRef, useState } from 'react'
import { spoken } from './langs'
import { createPortal } from 'react-dom'
import { Captions, Check, ChevronDown, Clapperboard, Loader2, Play, Users, X } from 'lucide-react'
import { api, mediaUrl, post, toast } from '../api'
import { fmt, goTo } from '../Editor'
import { Slider } from '../ui'
import * as cuts from './cuts'
import type { Host, Project } from './host'

const url = (id: string) => mediaUrl(`/api/video/studio/media/${id}/file`), thumb = (id: string) => mediaUrl(`/api/video/studio/media/${id}/thumb`)
const fail = (e: any) => { const m = String(e?.message || e); toast(/not found/i.test(m) ? 'Close Fulato Studio and open it again to use this tool.' : m, false) }
type Take = { media: string; in: number; out: number; fit: number; said: string }
type Line = { text: string; takes: Take[]; use: number }

/** A rough cut from a written script: every line is looked for in what is said in the files. */
export function ScriptCut({ h, close: shut }: { h: Host; close: () => void }) {
  const files = useMemo(() => { const q = new Set(h.p.clips.map((c) => c.media)); return Object.entries(h.media).filter(([, m]) => m.kind === 'video' && m.has_audio).sort((a, b) => +q.has(b[0]) - +q.has(a[0])) }, [h.media])
  const [text, setText] = useState(''), [pick, setPick] = useState<string[]>(() => { const q = h.p.clips.map((c) => c.media), l = files.map((x) => x[0]), mine = l.filter((x) => q.includes(x)); return mine.length || l.length > 8 ? mine : l }), [lang, setLang] = useState('auto'), [job, setJob] = useState<any>(null), [lines, setLines] = useState<Line[] | null>(null), [ear, setEar] = useState(-1)
  const box = useRef<HTMLDivElement>(null), vid = useRef<HTMLVideoElement>(null), timer = useRef<any>(0), run = job?.status === 'running'
  const close = () => { if (run) void post('/api/video/studio/library/stop', {}).catch(() => {}); shut() }
  useEffect(() => { box.current?.focus(); return () => clearTimeout(timer.current) }, [])
  const poll = () => { api<any>('/api/video/studio/library/job').then((r) => { const j = r.job || {}; setJob(j); if (j.status === 'running') timer.current = setTimeout(poll, 800); else if (j.status === 'error') toast(j.error, false); else if (j.status === 'done' && j.kind === 'script') setLines(j.result.lines.map((l: any) => ({ ...l, use: l.takes.length ? 0 : -1 }))) }).catch(fail) }
  const go = async () => { try { const r = await post('/api/video/studio/smart/script', { files: pick, text, lang }); setJob(r.job); poll() } catch (e) { fail(e) } }
  const listen = (i: number) => { const x = lines![i], k = x.takes[x.use], v = vid.current; if (!k || !v) return; if (ear === i) { v.pause(); setEar(-1); return } setEar(i); if (!v.src.includes(k.media)) v.src = url(k.media); const start = () => { v.currentTime = k.in; void v.play().catch(() => setEar(-1)) }; if (v.readyState > 0) start(); else v.onloadedmetadata = start }
  const got = lines?.filter((l) => l.use >= 0) || []
  const build = () => { const list = got.map((l) => { const k = l.takes[l.use]; return cuts.newClip(k.media, k.in, k.out) }); if (!list.length) return; h.commit({ ...h.pRef.current!, clips: [...h.pRef.current!.clips, ...list] }); toast(`${list.length} clip${list.length > 1 ? 's' : ''} added in the order of the script`); close() }
  return createPortal(<div className="nle sc-back" onPointerDown={(e) => e.target === e.currentTarget && close()}><div ref={box} className="sc-dlg" role="dialog" aria-modal="true" aria-label="Script cut" tabIndex={-1} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') close() }}>
    <header><Captions size={16} /><b>Script cut</b><span className="flex-1" /><button className="nle-icon" aria-label="Close" onClick={close}><X size={16} /></button></header>
    {!lines ? <div className="sc-two"><div className="sc-col"><label className="sc-l" htmlFor="sc-text">Script</label><textarea id="sc-text" spellCheck className="field flex-1 w-full" dir="auto" value={text} disabled={run} placeholder={'One line for each thing that is said.\n(Notes in brackets) and names like HOST: are left out.'} onChange={(e) => setText(e.target.value)} /></div>
      <div className="sc-col is-side"><span className="sc-l">Look in</span><div className="sc-files scroll-thin">{files.map(([id, m]) => <label key={id}><input type="checkbox" disabled={run} checked={pick.includes(id)} onChange={() => setPick(pick.includes(id) ? pick.filter((x) => x !== id) : [...pick, id])} /><img src={thumb(id)} alt="" loading="lazy" /><span>{m.name}</span><i className="tc">{fmt(m.duration)}</i></label>)}{!files.length && <p className="st-desc">Import videos with speech first.</p>}</div>
        <label className="sc-lang"><span>Spoken language</span><select className="field" value={lang} disabled={run} onChange={(e) => setLang(e.target.value)}>{spoken('Found by itself').map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label></div></div>
      : <div className="sc-lines scroll-thin">{lines.map((l, i) => { const k = l.takes[l.use]; return <div key={i} className={`sc-line ${k ? '' : 'is-none'}`}><button className="nle-icon" aria-label={ear === i ? 'Stop' : 'Listen to this take'} disabled={!k} onClick={() => listen(i)}>{ear === i ? <X size={14} /> : <Play size={14} />}</button>
        <div className="flex-1 min-w-0"><p dir="auto">{l.text}</p>{k ? <small dir="auto">{k.said}</small> : <small>{l.takes.length ? 'Left out' : 'Nobody says this in the chosen files'}</small>}</div>
        {l.takes.length > 0 && <label className="sc-take"><select className="field" aria-label="Take" value={l.use} onChange={(e) => { setEar(-1); vid.current?.pause(); setLines(lines.map((x, j) => (j === i ? { ...x, use: +e.target.value } : x))) }}>{l.takes.map((t, j) => <option key={j} value={j}>{`${h.media[t.media]?.name || 'File'} ${fmt(t.in)} · ${Math.round(t.fit * 100)}%`}</option>)}<option value={-1}>Leave out</option></select></label>}</div> })}</div>}
    <video ref={vid} className={ear >= 0 ? 'sc-vid' : 'hidden'} playsInline onTimeUpdate={(e) => { const l = lines?.[ear], k = l?.takes[l.use]; if (k && e.currentTarget.currentTime >= k.out) { e.currentTarget.pause(); setEar(-1) } }} />
    <footer>{run ? <><div className="sc-bar"><i style={{ width: `${Math.max(3, job.pct || 0)}%` }} /></div><span className="st-desc flex-1 truncate">{job.step}</span><button className="hud-btn" onClick={() => void post('/api/video/studio/library/stop', {}).catch(fail)}>Stop</button></>
      : lines ? <><span className="st-desc flex-1">{got.length} of {lines.length} lines found · {fmt(got.reduce((s, l) => s + l.takes[l.use].out - l.takes[l.use].in, 0))}</span><button className="hud-btn" onClick={() => { vid.current?.pause(); setEar(-1); setLines(null) }}>Back</button><button className="btn btn-primary !h-9" disabled={!got.length} onClick={build}><Check size={15} />Build the cut</button></>
        : <><span className="st-desc flex-1">Speech is turned into words on this PC. The first time takes a while for long files.</span><button className="btn btn-primary !h-9" disabled={!text.trim() || !pick.length} onClick={() => void go()}>Find the lines</button></>}</footer></div></div>, document.body)
}

/** Every angle of the multicam clip at once: click one to cut to it, or let the cuts follow the speaker. */
export function Angles({ h, close }: { h: Host; close: () => void }) {
  const { i, st, c } = cuts.at(h.p, h.t), mc = c?.mc, [auto, setAuto] = useState(false), [least, setLeast] = useState(2), [wide, setWide] = useState(-1), [every, setEvery] = useState(12), [snd, setSnd] = useState(-1), [busy, setBusy] = useState(false), refs = useRef<(HTMLVideoElement | null)[]>([])
  const local = c ? c.in + (h.t - st) * c.speed : 0, base = mc ? local + mc.angles[mc.a].off : 0, own = (k: number) => base - (mc?.angles[k].off || 0)
  useEffect(() => { refs.current.forEach((v, k) => { if (!v || !mc) return; const x = own(k), ok = x >= 0 && x < (h.media[mc.angles[k].media]?.duration || 0); v.style.visibility = ok ? '' : 'hidden'; if (!ok) { v.pause(); return } if (h.playing) { if (v.paused) void v.play().catch(() => {}); if (Math.abs(v.currentTime - x) > 0.25) v.currentTime = x } else { v.pause(); goTo(v, x) } }) })
  if (!c || !mc) return <div className="ct-angles"><div className="st-none"><Clapperboard size={20} /><b>No multicam clip here</b><span>Make one in Media, Multicam, then put the playhead on it.</span><button className="hud-btn" onClick={close}>Close</button></div></div>
  const n = mc.angles.length, cols = Math.ceil(Math.sqrt(n)), put = (r: Project | string) => { if (typeof r === 'string') toast(r, false); else h.commit(r) }
  const go = async () => {
    // all parts of this multicam that follow each other are switched as one
    const same = (x: any) => x?.mc && JSON.stringify(x.mc.angles) === JSON.stringify(mc.angles) && x.speed === 1, q = h.pRef.current!; let a = i, b = i
    if (!same(c)) return toast('Set the clip back to normal speed first.', false)
    const join = (x: any, y: any) => Math.abs(x.out + x.mc.angles[x.mc.a].off - y.in - y.mc.angles[y.mc.a].off) < 0.06
    while (a > 0 && same(q.clips[a - 1]) && join(q.clips[a - 1], q.clips[a])) a--; while (b < q.clips.length - 1 && same(q.clips[b + 1]) && join(q.clips[b], q.clips[b + 1])) b++
    const A = q.clips[a], B = q.clips[b], s = A.in + A.mc!.angles[A.mc!.a].off, e = B.out + B.mc!.angles[B.mc!.a].off
    setBusy(true)
    try {
      const r = await post('/api/video/studio/smart/switch', { angles: mc.angles, start: s, end: e, least, wide: wide < 0 ? null : wide, every: wide < 0 ? 0 : every })
      const out = cuts.byPlan(h.pRef.current!, h.media, a, b, r.cuts, snd); put(out); if (typeof out !== 'string') { toast(`${r.cuts.length} shots, by ${r.by}`); setAuto(false) }
    } catch (x) { fail(x) } finally { setBusy(false) }
  }
  return <div className="ct-angles"><div className="ct-grid" style={{ gridTemplateColumns: `repeat(${cols},minmax(0,1fr))`, gridTemplateRows: `repeat(${Math.ceil(n / cols)},minmax(0,1fr))` }}>{mc.angles.map((a, k) => <button key={k} aria-pressed={k === mc.a} title={`Cut to ${h.media[a.media]?.name || 'this angle'}`} onClick={() => k !== mc.a && put(cuts.angle(h.pRef.current!, h.media, i, h.tRef.current - st, k))}>
    <video ref={(v) => { refs.current[k] = v }} src={url(a.media)} muted playsInline preload="auto" /><span><b>{k + 1}</b>{h.media[a.media]?.name || 'Missing file'}</span></button>)}</div>
    <div className="ct-tl"><button className="hud-btn" aria-expanded={auto} onClick={() => setAuto(!auto)}><Users size={13} />Follow the speaker<ChevronDown size={12} className={auto ? 'rotate-180' : ''} /></button><span className="flex-1 st-desc truncate">Click an angle to cut to it, also while playing.</span><button className="nle-icon" aria-label="Close the angles" onClick={close}><X size={15} /></button></div>
    {auto && <div className="ct-auto"><Slider label="Shortest shot" value={least} def={2} min={0.5} max={10} step={0.5} mul={1} fmt={(v) => `${v.toFixed(1)} s`} onChange={setLeast} onCommit={() => {}} />
      <label className="st-row"><span>Shot of everyone</span><select className="field flex-1 min-w-0" value={wide} onChange={(e) => setWide(+e.target.value)}><option value={-1}>None</option>{mc.angles.map((a, k) => <option key={k} value={k}>{k + 1} · {h.media[a.media]?.name}</option>)}</select></label>
      {wide >= 0 && <Slider label="Show it every" value={every} def={12} min={4} max={60} step={1} mul={1} fmt={(v) => `${v.toFixed(0)} s`} onChange={setEvery} onCommit={() => {}} />}
      <label className="st-row"><span>Sound</span><select className="field flex-1 min-w-0" value={snd} onChange={(e) => setSnd(+e.target.value)}><option value={-1}>Of the angle that shows</option>{mc.angles.map((a, k) => h.media[a.media]?.has_audio && <option key={k} value={k}>Always {k + 1} · {h.media[a.media]?.name}</option>)}</select></label>
      <button className="btn btn-primary !h-9 w-full justify-center" disabled={busy} onClick={() => void go()}>{busy ? <><Loader2 size={14} className="animate-spin" />Listening and watching…</> : 'Switch by itself'}</button></div>}</div>
}
