import { useState } from 'react'
import { Circle, Eye, EyeOff, Loader2, PenTool, Pentagon, ScanSearch, Square, SunMedium, Trash2 } from 'lucide-react'
import { Slider } from '../ui'
import { post, toast } from '../api'
import { pathAt, type Win } from '../gfx/graph'
import { setVal, valueOf } from './edit'
import { Kf } from './parts'
import { setView, useView } from './view'
import type { Work } from './work'
import { seenAt } from '../edit/model'

const KINDS: [Win['t'], string, React.ReactNode][] = [['rect', 'Rectangle', <Square size={14} key="r" />], ['circle', 'Circle', <Circle size={14} key="c" />], ['poly', 'Polygon', <Pentagon size={14} key="p" />], ['curve', 'Curve', <PenTool size={14} key="v" />], ['grad', 'Gradient', <SunMedium size={14} key="g" />]]
export const newWin = (t: Win['t']): Win => ({ t, x: 0.5, y: 0.5, w: t === 'poly' || t === 'curve' ? 1 : 0.6, h: t === 'poly' || t === 'curve' ? 1 : 0.6, r: 0, soft: t === 'grad' ? 0.2 : 0.06, ...(t === 'poly' || t === 'curve' ? { pts: [] } : {}) })
/** Power windows of the chosen node: which part of the picture it changes. */
export function WindowList({ w }: { w: Work }) {
  const n = w.node!, v = useView(), l = n.win || [], cur = Math.min(v.win ?? 0, l.length - 1), x = l[cur], on = v.tool === 'win'
  const put = (win: Win[]) => w.now({ win: win.length ? win : undefined }), ch = (c: Partial<Win>) => put(l.map((q, i) => (i === cur ? { ...q, ...c } : q)))
  const num = (k: 'soft' | 'in' | 'o' | 'r' | 'w' | 'h', label: string, min: number, max: number, def: number, u = '%') => <Slider key={k} label={label} value={valueOf(n, `w${cur}.${k}`, w.local) || (x[k] === undefined ? def : 0)} def={def} min={min} max={max} step={k === 'r' ? 1 : 0.005} mul={k === 'r' ? 1 : 100} unit={u} onChange={(q) => w.live(setVal(n, `w${cur}.${k}`, q, w.local, w.fps))} onCommit={w.ed.done} kf={<Kf w={w} keys={[`w${cur}.${k}`]} />} />
  return <div className="space-y-2">
    <div className="grid grid-cols-5 gap-1">{KINDS.map(([t, name, ic]) => <button key={t} className="st-tile" title={`Add a ${name.toLowerCase()} window`} onClick={() => { put([...l, newWin(t)]); setView({ tool: 'win', win: l.length }) }}>{ic}{name}</button>)}</div>
    {l.map((q, i) => <div key={i} className={`st-item ${i === cur ? 'is-on' : ''}`} onClick={() => setView({ win: i, tool: 'win' })}>
      {KINDS.find((k) => k[0] === q.t)![2]}<span className="flex-1">{KINDS.find((k) => k[0] === q.t)![1]} {i + 1}{q.path ? ' · tracked' : ''}</span>
      {i > 0 && <select className="field !w-[88px]" aria-label="How it joins the others" value={q.op || 'add'} onClick={(e) => e.stopPropagation()} onChange={(e) => put(l.map((y, j) => (j === i ? { ...y, op: e.target.value as any } : y)))}><option value="add">Add</option><option value="sub">Take away</option><option value="and">Only inside</option></select>}
      <button className="nle-icon" title={q.off ? 'Turn on' : 'Turn off'} onClick={(e) => { e.stopPropagation(); put(l.map((y, j) => (j === i ? { ...y, off: !y.off || undefined } : y))) }}>{q.off ? <EyeOff size={13} /> : <Eye size={13} />}</button>
      <button className="nle-icon" title="Delete this window" onClick={(e) => { e.stopPropagation(); const kf = Object.fromEntries(Object.entries(n.kf || {}).filter(([k]) => !k.startsWith(`w${i}.`)).map(([k, z]) => { const m = /^w(\d+)\.(.+)$/.exec(k); return [m && +m[1] > i ? `w${+m[1] - 1}.${m[2]}` : k, z] })); w.now({ win: l.length > 1 ? l.filter((_, j) => j !== i) : undefined, kf: Object.keys(kf).length ? kf : undefined }); setView({ win: Math.max(0, i - 1), tool: l.length > 1 ? 'win' : '' }) }}><Trash2 size={13} /></button></div>)}
    {x && <><div className="flex gap-1"><button className="hud-btn flex-1 justify-center" aria-pressed={on} onClick={() => setView({ tool: on ? '' : 'win' })}>{on ? 'Hide handles' : 'Show handles'}</button><button className="hud-btn flex-1 justify-center" aria-pressed={!!x.inv} onClick={() => ch({ inv: !x.inv || undefined })}>Outside instead</button></div>
      {num('soft', 'Softness', 0, 1, 0.08)}{x.t !== 'grad' && num('in', 'Inside softness', 0, 0.5, 0)}{num('o', 'Opacity', 0, 1, 1)}{num('r', 'Turn', -180, 180, 0, '°')}{(x.t === 'rect' || x.t === 'circle') && <>{num('w', 'Width', 0.01, 3, 0.6)}{num('h', 'Height', 0.01, 3, 0.6)}</>}</>}
  </div>
}
/** Follows whatever is inside a window through the clip: place, size and turn. */
export function Tracker({ w }: { w: Work }) {
  const n = w.node!, v = useView(), l = n.win || [], cur = Math.min(v.win ?? 0, l.length - 1), x = l[cur], [busy, setBusy] = useState(''), [use, setUse] = useState({ pan: true, zoom: true, turn: true }), [smooth, setSmooth] = useState(0.3)
  if (!x) return <p className="st-desc">Add a window first (Window tab), put it on the thing to follow, then track it.</p>
  const c = w.clip, path = x.path
  const go = async (dir: 1 | -1 | 0) => {
    if (!c || w.media[c.media]?.kind !== 'video') return toast('Tracking works on video clips.', false)
    const at = c.in + w.local * c.speed, [dx, dy, sc] = pathAt(path, w.local), W = valueOf(n, `w${cur}.w`, w.local) * sc, H = valueOf(n, `w${cur}.h`, w.local) * sc
    // a drawn window keeps its points around its centre, in shares of the picture's height
    const ar = w.p.w / w.p.h, px = x.pts?.length ? x.pts : null, xs = px?.map((q) => (q[0] * W) / ar) || [], ys = px?.map((q) => q[1] * H) || []
    const cx = valueOf(n, `w${cur}.x`, w.local) + dx + (px ? (Math.min(...xs) + Math.max(...xs)) / 2 : 0), cy = valueOf(n, `w${cur}.y`, w.local) + dy + (px ? (Math.min(...ys) + Math.max(...ys)) / 2 : 0)
    const bw = px ? Math.max(...xs) - Math.min(...xs) : W / ar, bh = px ? Math.max(...ys) - Math.min(...ys) : H
    const steps: [number, number][] = dir === 1 ? [[at, c.out]] : dir === -1 ? [[at, c.in]] : [[at, c.in], [at, c.out]]
    setBusy(dir === 0 ? 'both ways' : dir > 0 ? 'forward' : 'backward')
    try {
      let got: number[][] = path ? path.map((q) => [...q]) : []
      for (const [a, b] of steps) {
        const r = await post('/api/video/studio/track_shape', { media: c.media, t0: a, t1: b, box: toMedia(w, [cx, cy, bw, bh]) })
        const [bx, by, bs, br] = pathAt(path, w.local)
        const pts = (r.path as number[][]).map(([t, x1, y1, s1, r1]) => { const k = toFrame(w, [x1, y1], t); return [+((t - c.in) / c.speed).toFixed(3), use.pan ? bx + k[0] : bx, use.pan ? by + k[1] : by, use.zoom ? bs * s1 : bs, use.turn ? br + r1 : br] })
        const lo = Math.min(...pts.map((q) => q[0])), hi = Math.max(...pts.map((q) => q[0]))
        got = [...got.filter((q) => q[0] < lo - 1e-3 || q[0] > hi + 1e-3), ...pts].sort((p, q) => p[0] - q[0])
        if (r.lost) toast(`Lost it at ${r.lost.toFixed(1)} s of the source. Move the window there and go on.`, false)
      }
      const k = Math.round(smooth * 8), sm = k ? got.map((q, i) => { const part = got.slice(Math.max(0, i - k), i + k + 1); return [q[0], ...[1, 2, 3, 4].map((j) => +(part.reduce((s, z) => s + z[j], 0) / part.length).toFixed(5))] }) : got
      w.now({ win: l.map((q, i) => (i === cur ? { ...q, path: sm as Win['path'] } : q)) })
    } catch (e: any) { toast(e.message || String(e), false) } finally { setBusy('') }
  }
  const line = (j: number, z: number) => path!.map((q, i) => `${i ? 'L' : 'M'}${(q[0] / Math.max(0.1, w.dur)) * 300},${40 - (q[j] - (j === 3 ? 1 : 0)) * z}`).join('')
  return <div className="space-y-2"><div className="flex gap-1">{([[-1, 'Backward'], [0, 'Both ways'], [1, 'Forward']] as [1 | -1 | 0, string][]).map(([d, t]) => <button key={d} className="hud-btn flex-1 justify-center" disabled={!!busy} onClick={() => go(d)}>{busy && ((d === 0) === (busy === 'both ways')) && ((d === 1) === (busy === 'forward')) ? <Loader2 size={13} className="animate-spin" /> : <ScanSearch size={13} />}{t}</button>)}</div>
    <div className="flex gap-1">{([['pan', 'Place'], ['zoom', 'Size'], ['turn', 'Turn']] as ['pan' | 'zoom' | 'turn', string][]).map(([k, t]) => <button key={k} className="nle-chip flex-1" aria-pressed={use[k]} onClick={() => setUse({ ...use, [k]: !use[k] })}>{t}</button>)}</div>
    <Slider label="Smoothing" value={smooth} def={0.3} min={0} max={1} onChange={setSmooth} onCommit={() => {}} />
    {path ? <><svg className="st-graph" viewBox="0 0 300 80" preserveAspectRatio="none" aria-label="Track graph"><line x1={0} x2={300} y1={40} y2={40} className="st-grid" />{([[1, 60, '#e87070'], [2, 60, '#6fd08c'], [3, 40, '#d6bd45'], [4, 0.6, '#8f9bff']] as [number, number, string][]).map(([j, z, c]) => <path key={j} d={line(j, z)} stroke={c} fill="none" vectorEffect="non-scaling-stroke" />)}<line x1={(w.local / w.dur) * 300} x2={(w.local / w.dur) * 300} y1={0} y2={80} stroke="#fff" vectorEffect="non-scaling-stroke" /></svg>
      <div className="flex gap-1"><button className="hud-btn flex-1 justify-center" onClick={() => w.now({ win: l.map((q, i) => (i === cur ? { ...q, path: path.filter((z) => z[0] <= w.local) } : q)) })}>Clear after here</button><button className="hud-btn flex-1 justify-center" onClick={() => w.now({ win: l.map((q, i) => (i === cur ? { ...q, path: undefined } : q)) })}>Clear track</button></div>
      <p className="st-desc">Red and green: place. Yellow: size. Blue: turn.</p></> : <p className="st-desc">Put window {cur + 1} on the thing to follow, then press Forward. The window keeps up with its place, size and turn.</p>}</div>
}
/** From shares of the frame to shares of the source video (the clip may be cropped to fill), and back for a movement. */
function cover(w: Work, local = w.local) { const c = w.clip!; if (c.fit === 'fill') return { sw: 1, sh: 1, ox: 0, oy: 0 }; const m = w.media[c.media], ar = w.p.w / w.p.h, mr = (m.w || 16) / (m.h || 9), k = c.fit === 'contain' ? Math.min(ar / mr, 1) : Math.max(ar / mr, 1); const sw = (mr * k) / ar, sh = k; return { sw, sh, ox: (1 - sw) * seenAt(c, local).fx, oy: (1 - sh) * seenAt(c, local).fy } }
const toMedia = (w: Work, [x, y, bw, bh]: number[]) => { const q = cover(w); return [(x - q.ox) / q.sw - bw / q.sw / 2, (y - q.oy) / q.sh - bh / q.sh / 2, bw / q.sw, bh / q.sh] }
const toFrame = (w: Work, [dx, dy]: number[], t: number) => { const q = cover(w), z = cover(w, (t - w.clip!.in) / w.clip!.speed); return [dx * q.sw + z.ox - q.ox, dy * q.sh + z.oy - q.oy] }
