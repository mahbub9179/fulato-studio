import { useRef, useState } from 'react'
import { Eye, Highlighter, Plus, SquareSplitVertical } from 'lucide-react'
import { CurveEditor, Section, Seg, Slider } from '../ui'
import { KIND, defaults } from '../gfx/nodes'
import type { Qual } from '../gfx/graph'
import { setList, setVal, valueOf } from './edit'
import { hsvOf } from './frame'
import { pref } from './menu/prefs'
import { ParamRow, fmtOf } from './NodeInspector'
import { Disc, FlatCurve, Jog, Kf, PickBtn, RangeStrip, ResetBtn, Scrub, clamp, dragging, fromWheel, toWheel } from './parts'
import { getView, setView, useView } from './view'
import type { Work } from './work'

const D = defaults('corr'), Q = Object.fromEntries(KIND.corr.p.map((q) => [q.k, q]))
export const isOff = (w: Work, ks: string[]) => ks.every((k) => JSON.stringify(w.node?.p[k] ?? D[k]) === JSON.stringify(D[k]) && !Object.keys(w.node?.kf || {}).some((x) => x.split('.')[0] === k))
export const reset = (w: Work, ks: string[]) => { const n = w.node; if (!n) return; w.now({ p: Object.fromEntries(Object.entries(n.p).filter(([k]) => !ks.includes(k))), kf: n.kf && Object.fromEntries(Object.entries(n.kf).filter(([k]) => !ks.includes(k.split('.')[0]))) }) }
const get = (w: Work, k: string) => (w.node ? valueOf(w.node, k, w.local) : (() => { const [a, i] = k.split('.'); return i ? D[a][+i] : D[a] })()) as number
const list = (w: Work, k: string) => [0, 1, 2, 3].map((i) => get(w, `${k}.${i}`))
const set = (w: Work, k: string, v: number) => w.live(setVal(w.node!, k, v, w.local, w.fps))
const Num = ({ w, k, label, wide, mul = 1, dp = 2 }: { w: Work; k: string; label?: string; wide?: boolean; mul?: number; dp?: number }) => <Scrub label={label || Q[k].l} value={get(w, k)} min={Q[k].min} max={Q[k].max} step={Q[k].step} mul={mul} dp={dp} wide={wide} onLive={(v) => set(w, k, v)} onDone={w.ed.done} />
const Sl = ({ w, k, label }: { w: Work; k: string; label?: string }) => <Slider label={label || Q[k].l} value={get(w, k)} min={Q[k].min ?? 0} max={Q[k].max ?? 1} step={Q[k].step || 0.01} def={D[k]} center={(Q[k].min ?? 0) < 0 && D[k] === 0} mul={1} fmt={fmtOf(Q[k])} onChange={(v) => set(w, k, v)} onCommit={w.ed.done} kf={<Kf w={w} keys={[k]} />} />
/** A knob of a control panel, 0 to 1: the middle is the value a new node has. */
export function knob(w: Work, k: string, v: number) {
  const key = { lift: 'lift.3', gam: 'gamma.3', gain: 'gain.3', off: 'off.3' }[k] || k, q = Q[key.split('.')[0]], lo = q.min ?? -1, hi = q.max ?? 1, d = key.includes('.') ? 0 : (q.d as number)
  w.live(setVal(w.node!, key, +(v < 0.5 ? lo + (d - lo) * v * 2 : d + (hi - d) * (v * 2 - 1)).toFixed(4), w.local, w.fps))
}
const COL = ['#e5746c', '#62bf7b', '#6d8cf0', '#cfcfcf']

/** One color wheel with its brightness dial and numbers. */
function WheelBox({ w, k, name, scale = 0.5, note }: { w: Work; k: string; name: string; scale?: number; note?: React.ReactNode }) {
  const v = list(w, k), [x, y] = toWheel(v.slice(0, 3)).map((q) => q / scale), put = (l: number[]) => w.live(setList(w.node!, k, l.map((q) => +clamp(q, -1, 1).toFixed(4)), w.local, w.fps)), mean = (v[0] + v[1] + v[2]) / 3
  return <div className="st-wheel"><div className="st-wheel-h"><b>{name}</b><Kf w={w} keys={[0, 1, 2, 3].map((i) => `${k}.${i}`)} /><ResetBtn label={name} off={isOff(w, [k])} onClick={() => reset(w, [k])} /></div>
    <Disc label={name} x={clamp(x, -1, 1)} y={clamp(y, -1, 1)} onLive={(a, b) => put([...fromWheel(a * scale, b * scale).map((q) => q + mean), v[3]])} onDone={w.ed.done} />
    <Jog label={`${name} brightness`} value={v[3]} min={-1} max={1} onLive={(q) => put([v[0], v[1], v[2], q])} onDone={w.ed.done} />
    <div className="st-nums">{[3, 0, 1, 2].map((i) => <Scrub key={i} label={'RGBY'[i]} col={COL[i]} value={v[i]} step={0.005} onLive={(q) => put(v.map((o, j) => (j === i ? q : o)))} onDone={w.ed.done} />)}</div>{note}</div>
}
function BarBox({ w, k, name, n = 4, min = -1, max = 1, base = 0 }: { w: Work; k: string; name: string; n?: number; min?: number; max?: number; base?: number }) {
  const v = [0, 1, 2, 3].slice(0, n).map((i) => get(w, `${k}.${i}`)), order = n === 4 ? [3, 0, 1, 2] : [0, 1, 2]
  return <div className="st-wheel"><div className="st-wheel-h"><b>{name}</b><Kf w={w} keys={order.map((i) => `${k}.${i}`)} /><ResetBtn label={name} off={isOff(w, [k])} onClick={() => reset(w, [k])} /></div>
    <div className="st-bars">{order.map((i) => { const u = (v[i] - min) / (max - min), z = (base - min) / (max - min); return <div key={i} className="st-vb" role="slider" tabIndex={0} aria-label={`${name} ${['red', 'green', 'blue', 'brightness'][i]}`} aria-valuenow={v[i]} style={{ ['--c' as any]: COL[i] }}
      onDoubleClick={() => w.now(setVal(w.node!, `${k}.${i}`, D[k][i], w.local, w.fps))} onKeyDown={(e) => { const d = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0; if (d) { e.preventDefault(); set(w, `${k}.${i}`, clamp(v[i] + d * 0.01, min, max)) } }} onKeyUp={() => w.ed.done()}
      onPointerDown={(e) => { e.preventDefault(); const y0 = e.clientY, v0 = v[i], h = e.currentTarget.clientHeight; dragging((m) => set(w, `${k}.${i}`, +clamp(v0 + ((y0 - m.clientY) / h) * (max - min) * (m.shiftKey ? 0.2 : 1), min, max).toFixed(4)), () => w.ed.done()) }}>
      <i style={{ bottom: `${Math.min(u, z) * 100}%`, height: `${Math.abs(u - z) * 100}%` }} /><b style={{ bottom: `${u * 100}%` }} /></div> })}</div>
    <div className="st-nums">{order.map((i) => <Scrub key={i} label={'RGBY'[i]} col={COL[i]} value={v[i]} min={min} max={max} step={0.005} onLive={(q) => set(w, `${k}.${i}`, q)} onDone={w.ed.done} />)}</div></div>
}
export function Primaries({ w, auto }: { w: Work; auto: () => void }) {
  const [m, setM] = useState<'w' | 'b' | 'l'>(() => ({ bars: 'b', log: 'l' } as const)[pref<string>('wheels') as 'bars'] || 'w'), l = m === 'l' ? [['ls', 'Shadow'], ['lm', 'Midtone'], ['lh', 'Highlight'], ['off', 'Offset']] : [['lift', 'Lift'], ['gamma', 'Gamma'], ['gain', 'Gain'], ['off', 'Offset']]
  return <div className="st-pal"><div className="st-line"><Seg label="Kind of controls" value={m} set={setM} items={[['w', 'Wheels'], ['b', 'Bars'], ['l', 'Log']]} />
    <Num w={w} k="temp" wide /><Num w={w} k="tint" wide /><Num w={w} k="con" wide /><Num w={w} k="piv" wide dp={3} /><Num w={w} k="md" wide />{m === 'l' && <><Num w={w} k="llo" wide dp={3} /><Num w={w} k="lhi" wide dp={3} /></>}
    <button className="hud-btn" title="Set black, white and balance from the picture" onClick={auto}>Auto color</button><button className="nle-icon" title="White balance: click something white or grey in the picture" aria-label="White balance picker" onClick={() => setView({ tool: 'pick', picked: (c) => { const L = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; w.now({ p: { ...w.node!.p, gain: c.map((x) => +clamp(((L / Math.max(0.02, x)) - 1) * 0.8, -1, 1).toFixed(4)).concat(get(w, 'gain.3')) } }); setView({ tool: '' }) } })}><Eye size={14} /></button></div>
    <div className="st-wheels">{l.map(([k, n]) => (m === 'b' ? <BarBox key={k} w={w} k={k} name={n} /> : <WheelBox key={k} w={w} k={k} name={n} scale={k === 'off' ? 0.3 : 0.5} />))}</div>
    <div className="st-line"><Num w={w} k="exp" wide /><Num w={w} k="cb" wide /><Num w={w} k="sh" wide /><Num w={w} k="hl" wide /><Num w={w} k="sat" wide /><Num w={w} k="hue" wide dp={0} /></div></div>
}
const ZN = ['Black', 'Dark', 'Shadow', 'Light', 'Highlight', 'Specular']
export function Hdr({ w }: { w: Work }) {
  return <div className="st-pal"><div className="st-wheels is-six">{ZN.map((n, i) => <WheelBox key={n} w={w} k={`z${i}`} name={n} note={<div className="st-nums is-two">{['Range', 'Falloff'].map((l, j) => <Scrub key={l} label={l} value={get(w, `zr${i}.${j}`)} min={0} max={1} step={0.005} onLive={(v) => set(w, `zr${i}.${j}`, v)} onDone={w.ed.done} />)}</div>} />)}</div></div>
}
export function Mixer({ w }: { w: Work }) {
  return <div className="st-pal"><div className="st-line">{['mono', 'keepl'].map((k) => { const on = !!w.node?.p[k]; return <button key={k} className="nle-chip" aria-pressed={on} onClick={() => w.now({ p: { ...w.node!.p, [k]: !on } })}>{Q[k].l}</button> })}</div>
    <div className="st-wheels is-three">{[['mr', 'Red output'], ['mg', 'Green output'], ['mb', 'Blue output']].map(([k, n]) => <BarBox key={k} w={w} k={k} name={n} n={3} min={-2} max={2} />)}</div></div>
}
const HUES = 'linear-gradient(90deg,#d54a4a,#cfc04a,#4fc05a,#49bfc3,#4a5bd0,#c24ac0,#d54a4a)', GR = 'linear-gradient(90deg,#0b0b0b,#e8e8e8)', SA = 'linear-gradient(90deg,#777,#d5434b)'
const CV: [string, string, string, boolean, string][] = [['m', 'Custom', '', false, ''], ['hh', 'Hue vs hue', 'Turns one color into another', true, HUES], ['hs', 'Hue vs saturation', 'Makes one color stronger or paler', true, HUES], ['hl', 'Hue vs light', 'Makes one color brighter or darker', true, HUES], ['ls', 'Light vs saturation', 'Color strength by brightness', false, GR], ['ss', 'Saturation vs saturation', 'Color strength by how colorful it is', false, SA], ['sl', 'Saturation vs light', 'Brightness by how colorful it is', false, SA]]
export function Curves({ w }: { w: Work }) {
  const [k, setK] = useState('m'), [ch, setCh] = useState<'m' | 'r' | 'g' | 'b'>('m'), v = useView(), cv = w.node?.p.cv || {}, put = (key: string, pts: any, now = false) => { const c = { ...cv }; if (pts) c[key] = pts; else delete c[key]; (now ? w.now : w.live)({ p: { ...w.node!.p, cv: Object.keys(c).length ? c : undefined } }) }
  const it = CV.find((x) => x[0] === k)!, picking = v.tool === 'pick' && v.param === 'curve'
  const pick = () => setView(picking ? { tool: '' } : { tool: 'pick', param: 'curve', picked: (c) => { const [h, s, l] = hsvOf(c); if (it[3]) { const H = h * 360; put(k, [...((cv[k] as number[][]) || []), [(H + 330) % 360, 0], [H, 0.35], [(H + 30) % 360, 0]].sort((a, b) => a[0] - b[0]).filter((q, i, a) => !i || q[0] - a[i - 1][0] > 1.5), true) } else { const X = k === 'ls' ? l : s; put(k, [[0, 0], [clamp(X, 0.03, 0.97), 0.35], [1, 0]], true) } setView({ tool: '' }) } })
  return <div className="st-pal st-curves"><div className="st-vtabs" role="tablist" aria-label="Curves">{CV.map(([id, n]) => <button key={id} role="tab" aria-selected={k === id} onClick={() => setK(id)}>{n}{(id === 'm' ? ['m', 'r', 'g', 'b'] : [id]).some((q) => cv[q]) && <i />}</button>)}</div>
    {k === 'm' ? <><div className="st-cvbox"><CurveEditor points={cv[ch]} color={{ m: '#ddd', r: COL[0], g: COL[1], b: COL[2] }[ch]} onChange={(p) => put(ch, p)} onCommit={w.ed.done} /></div>
      <div className="st-cvside"><Seg label="Channel" value={ch} set={setCh} items={[['m', 'All'], ['r', 'Red'], ['g', 'Green'], ['b', 'Blue']]} /><button className="hud-btn justify-center" disabled={!cv[ch]} onClick={() => put(ch, undefined, true)}>Straighten</button>
        <div className="st-sub">Soft clip</div>{['Low', 'High', 'Low soft', 'High soft'].map((l, i) => <Slider key={l} label={l} value={get(w, `clip.${i}`)} def={D.clip[i]} min={Q.clip.min ?? 0} max={Q.clip.max ?? 1} mul={1} fmt={(x) => x.toFixed(2)} onChange={(x) => set(w, `clip.${i}`, x)} onCommit={w.ed.done} />)}</div></>
      : <div className="st-flatbox"><div className="st-line"><span className="flex-1">{it[2]}. Click the line to add a point, drag it out to remove it.</span><PickBtn on={picking} title="Take the color from the picture" onClick={pick} /><ResetBtn label={it[1]} off={!cv[k]} onClick={() => put(k, undefined, true)} /></div><FlatCurve key={k} label={it[1]} hue={it[3]} bg={it[4]} pts={cv[k]} onLive={(p) => put(k, p)} onDone={w.ed.done} /></div>}</div>
}
/** The color web: every point is a color; drag it and the colors around it move along. */
export function Warper({ w }: { w: Work }) {
  const [r, setR] = useState(1.2), [sel, setSel] = useState(-1), wp: number[][] = w.node?.p.wp || [], S = 300, R = S / 2 - 12, at = (i: number) => wp[i] || [0, 0, 0]
  const xy = (h: number, s: number): [number, number] => [S / 2 + Math.cos(h * 2 * Math.PI) * s * R, S / 2 + Math.sin(h * 2 * Math.PI) * s * R], pos = (i: number) => { const s = Math.floor(i / 12), h = i % 12, o = at(i); return xy(h / 12 + o[0], clamp(s / 5 + o[1], 0, 1)) }
  const put = (f: (i: number, k: number) => number[], c: number) => { const next = Array.from({ length: 72 }, (_, i) => { const dh = Math.min(Math.abs((i % 12) - (c % 12)), 12 - Math.abs((i % 12) - (c % 12))), ds = Math.floor(i / 12) - Math.floor(c / 12), d = Math.hypot(dh, ds), k = i === c ? 1 : r <= 0.01 ? 0 : Math.max(0, 1 - d / (r + 0.35)); return k && i >= 12 ? f(i, k).map((x) => +x.toFixed(4)) : at(i) }); w.live({ p: { ...w.node!.p, wp: next } }) }
  const grab = (e: React.PointerEvent<SVGCircleElement>, c: number) => {
    e.preventDefault(); setSel(c); const b = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect(), base = Array.from({ length: 72 }, (_, i) => at(i)), h0 = (c % 12) / 12, s0 = Math.floor(c / 12) / 5
    dragging((m) => { const X = ((m.clientX - b.left) / b.width) * S - S / 2, Y = ((m.clientY - b.top) / b.height) * S - S / 2; let dh = Math.atan2(Y, X) / (2 * Math.PI) - h0; dh -= Math.round(dh); const ds = clamp(Math.hypot(X, Y) / R, 0, 1) - s0, D0 = [clamp(dh, -0.45, 0.45) - base[c][0], ds - base[c][1]]
      put((i, k) => [base[i][0] + D0[0] * k, base[i][1] + D0[1] * k, base[i][2]], c) }, () => w.ed.done())
  }
  const ln = (l: number[], close = false) => l.map((i, j) => (j ? 'L' : 'M') + pos(i).map((q) => q.toFixed(1)).join(',')).join('') + (close ? 'Z' : '')
  return <div className="st-pal st-warp"><div className="st-web"><div className="st-web-bg" /><svg viewBox={`0 0 ${S} ${S}`} aria-label="Color web">{[1, 2, 3, 4, 5].map((s) => <path key={'r' + s} d={ln(Array.from({ length: 12 }, (_, h) => s * 12 + h), true)} />)}{Array.from({ length: 12 }, (_, h) => <path key={'h' + h} d={`M${S / 2},${S / 2}` + ln(Array.from({ length: 6 }, (_, s) => s * 12 + h)).replace('M', 'L')} />)}
    {Array.from({ length: 72 }, (_, i) => { if (i < 12) return null; const [x, y] = pos(i), mv = at(i).some((q) => Math.abs(q) > 0.002); return <circle key={i} cx={x} cy={y} r={i === sel ? 5.5 : 4} className={i === sel ? 'is-on' : mv ? 'is-mv' : ''} onPointerDown={(e) => grab(e, i)} onDoubleClick={() => { w.now({ p: { ...w.node!.p, wp: Array.from({ length: 72 }, (_, j) => (j === i ? [0, 0, 0] : at(j))) } }) }} /> })}</svg></div>
    <div className="st-cvside"><p className="st-desc">The direction is the color, the distance from the middle is its strength. Drag a point; double-click puts it back.</p><Slider label="Reach" value={r} def={1.2} min={0} max={4} step={0.1} mul={1} fmt={(v) => v.toFixed(1)} onChange={setR} onCommit={() => {}} />
      <Slider label="Light" value={sel < 0 ? 0 : at(sel)[2]} disabled={sel < 0} def={0} min={-0.5} max={0.5} center onChange={(v) => { const d = v - at(sel)[2]; put((i, k) => [at(i)[0], at(i)[1], at(i)[2] + d * k], sel) }} onCommit={w.ed.done} />
      <PickRow label="Find a color of the picture" on={(c) => { const [h, s] = hsvOf(c); setSel(clamp(Math.round(s * 5), 1, 5) * 12 + (Math.round(h * 12) % 12)) }} /><button className="hud-btn justify-center" disabled={!wp.length} onClick={() => reset(w, ['wp'])}>Reset the web</button></div></div>
}
function PickRow({ label, on }: { label: string; on: (c: [number, number, number]) => void }) { const v = useView(), a = v.tool === 'pick' && v.param === label; return <button className="hud-btn justify-center" aria-pressed={a} onClick={() => setView(a ? { tool: '' } : { tool: 'pick', param: label, picked: (c) => { on(c); setView({ tool: '' }) } })}>{label}</button> }
const SL: [string, string][] = [['Skin', '#d99a78'], ['Red', '#d84c4c'], ['Yellow', '#d6bf45'], ['Green', '#4db560'], ['Cyan', '#45b6bd'], ['Blue', '#4a63d8'], ['Magenta', '#c14fbb']]
export function Slices({ w }: { w: Work }) {
  return <div className="st-pal"><div className="st-line"><Num w={w} k="sden" wide /><Num w={w} k="ssat" wide /><span className="flex-1" /><button className="hud-btn" disabled={isOff(w, ['s0', 's1', 's2', 's3', 's4', 's5', 's6', 'sden', 'ssat'])} onClick={() => reset(w, ['s0', 's1', 's2', 's3', 's4', 's5', 's6', 'sden', 'ssat'])}>Reset all</button></div>
    <div className="st-slices">{SL.map(([n, c], i) => <div key={n} className="st-slice" style={{ ['--c' as any]: c }}><div className="st-wheel-h"><i /><b>{n}</b><ResetBtn label={n} off={isOff(w, [`s${i}`])} onClick={() => reset(w, [`s${i}`])} /></div>
      {['Hue', 'Saturation', 'Density'].map((l, j) => <Slider key={l} label={l} value={get(w, `s${i}.${j}`)} def={0} center min={-1} max={1} onChange={(v) => set(w, `s${i}.${j}`, v)} onCommit={w.ed.done} />)}</div>)}</div></div>
}
const Q0: Qual = { m: 'hsl', h: [0, 1, 0.03], s: [0, 1, 0.05], l: [0, 1, 0.05] }
export function Qualifier({ w }: { w: Work }) {
  const v = useView(), q = w.node?.q, x = q || Q0, on = v.tool === 'pick' && v.param === 'qual', put = (c: Partial<Qual>, now = false) => (now ? w.now : w.live)({ q: { ...x, ...c } }), full: [number, number, number] = [0, 1, 0.05]
  const pick = () => setView(on ? { tool: '' } : { tool: 'pick', param: 'qual', picked: (c, how) => {
    const cur = (w.ed.p(), LQ.current.q || Q0), [h, s, l] = [hsvOf(c)[0], hsvOf(c)[1], 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]], W = LQ.current.w
    if (cur.m === '3d') { const pts = how === 'set' ? [] : cur.pts || []; return W.now({ q: { ...cur, pts: how === 'sub' ? pts.filter((p) => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) > (cur.tol ?? 0.12)) : [...pts, c.map((z) => +z.toFixed(4)) as any].slice(-12) } }) }
    const box = (z: number, d: number, old?: number[]): [number, number, number] => how === 'set' || !old ? [clamp(z - d, 0, 1), clamp(z + d, 0, 1), d * 0.6] : how === 'add' ? [Math.min(old[0], z - d * 0.4), Math.max(old[1], z + d * 0.4), old[2]] : Math.abs(z - old[0]) < Math.abs(z - old[1]) ? [Math.min(old[1] - 0.01, z + d * 0.3), old[1], old[2]] : [old[0], Math.max(old[0] + 0.01, z - d * 0.3), old[2]]
    if (cur.m === 'rgb') return W.now({ q: { ...cur, r: box(c[0], 0.12, cur.r), g: box(c[1], 0.12, cur.g), b: box(c[2], 0.12, cur.b) } })
    if (cur.m === 'lum') return W.now({ q: { ...cur, l: box(l, 0.1, cur.l) } })
    let hh: [number, number, number] = [h - 0.045, h + 0.045, 0.03]; const o = cur.h; if (how !== 'set' && o && o[1] - o[0] < 0.99) { const mid = (o[0] + o[1]) / 2, k = h - Math.round(h - mid); hh = how === 'add' ? [Math.min(o[0], k - 0.01), Math.max(o[1], k + 0.01), o[2]] : k < mid ? [Math.min(mid, k + 0.01), o[1], o[2]] : [o[0], Math.max(mid, k - 0.01), o[2]] }
    W.now({ q: { ...cur, h: hh, s: box(s, 0.22, how === 'set' ? undefined : cur.s), l: box(l, 0.25, how === 'set' ? undefined : cur.l) } })
  } })
  const LQ = useLatestQ(w, q)
  const strip = (k: 'h' | 's' | 'l' | 'r' | 'g' | 'b', l: string, bg: string) => <div className="st-row" key={k}><span className="!w-[72px]">{l}</span><RangeStrip label={l} wrap={k === 'h'} v={(x[k] as number[]) || full} bg={bg} onLive={(r) => put({ [k]: r })} onDone={w.ed.done} /><ResetBtn label={l} off={!x[k] || (x[k]![0] === 0 && x[k]![1] === 1)} onClick={() => put({ [k]: k === 'h' ? [0, 1, 0.03] : full }, true)} /></div>
  const s = (k: 'blur' | 'lo' | 'hi' | 'grow' | 'tol' | 'soft', l: string, min: number, max: number, def: number) => <Slider key={k} label={l} value={(x[k] as number) ?? def} def={def} min={min} max={max} center={min < 0} step={0.005} mul={k === 'blur' ? 1 : 100} onChange={(y) => put({ [k]: y })} onCommit={w.ed.done} />
  return <div className="st-pal st-two"><div className="space-y-2"><div className="st-line"><Seg label="How colors are chosen" value={x.m} set={(m) => put({ m }, true)} items={[['hsl', 'HSL'], ['rgb', 'RGB'], ['lum', 'Light'], ['3d', '3D']]} /><PickBtn on={on} title="Click a color in the picture. Shift adds, Alt takes away." onClick={pick} /><button className="nle-chip" aria-pressed={!!x.inv} onClick={() => put({ inv: !x.inv || undefined }, true)}>Invert</button><span className="flex-1" />
    <button role="switch" aria-checked={!!q && !q.off} aria-label="Qualifier on" className="nle-switch" onClick={() => (q ? put({ off: !q.off || undefined }, true) : w.now({ q: Q0 }))}><span /></button><ResetBtn label="qualifier" off={!q} onClick={() => w.now({ q: undefined })} /></div>
    {x.m === 'hsl' && <>{strip('h', 'Hue', HUES)}{strip('s', 'Saturation', SA)}{strip('l', 'Light', GR)}</>}{x.m === 'lum' && strip('l', 'Light', GR)}{x.m === 'rgb' && <>{strip('r', 'Red', 'linear-gradient(90deg,#000,#e33)')}{strip('g', 'Green', 'linear-gradient(90deg,#000,#3c5)')}{strip('b', 'Blue', 'linear-gradient(90deg,#000,#46f)')}</>}
    {x.m === '3d' && <><div className="st-line">{(x.pts || []).map((c, i) => <button key={i} className="st-chipc" title="Remove this color" style={{ background: `rgb(${c.map((z) => Math.round(z * 255)).join(',')})` }} onClick={() => put({ pts: x.pts!.filter((_, j) => j !== i) }, true)} />)}{!x.pts?.length && <span>Use the picker and click the colors you want.</span>}</div>{s('tol', 'Reach', 0.01, 0.6, 0.12)}{s('soft', 'Softness', 0.01, 0.6, 0.1)}</>}</div>
    <div className="space-y-2"><div className="st-sub">Clean the key</div>{s('lo', 'Clean black', 0, 0.9, 0)}{s('hi', 'Clean white', 0, 0.9, 0)}{s('blur', 'Blur', 0, 100, 0)}{s('grow', 'Shrink / grow', -1, 1, 0)}<ViewModes /></div></div>
}
function useLatestQ(w: Work, q?: Qual) { const r = useRef({ w, q }); r.current = { w, q }; return r }
/** Shows the chosen part: normal, highlighted or as a black and white key. */
export function ViewModes() {
  const v = useView(), m = v.node?.m || 'out', set = (x: 'out' | 'key' | 'high') => v.node && setView({ node: { ...v.node, m: m === x ? 'out' : x } })
  return <div className="flex gap-1"><button data-high className="nle-chip" aria-pressed={m === 'high'} title="Show only the chosen part in color (Shift+H)" onClick={() => set('high')}><Highlighter size={12} />Highlight</button><button className="nle-chip" aria-pressed={m === 'key'} title="Show the key in black and white" onClick={() => set('key')}><SquareSplitVertical size={12} />Black / white</button></div>
}
/** A palette made of one kind of node, added when it is first used. */
export function KindPal({ w, k, note, add }: { w: Work; k: string; note: string; add: (k: string) => void }) {
  const kind = KIND[k], n = w.node?.k === k ? w.node : undefined, other = !n && w.g.n.find((x) => x.k === k), gs = [...new Set(kind.p.map((q) => q.g || ''))]
  if (!n) return <div className="st-none"><b>{kind.name}</b><span>{note}</span>{other ? <button className="hud-btn" onClick={() => w.setSel([other.id])}>Open its node</button> : <button className="hud-btn" disabled={!w.pic} onClick={() => add(k)}><Plus size={13} />Add to this clip</button>}</div>
  return <div className="st-pal st-cols3">{gs.map((g) => <Section key={g} title={g || kind.name} onReset={() => w.now({ p: Object.fromEntries(Object.entries(n.p).filter(([a]) => !kind.p.some((q) => q.k === a && (q.g || '') === g))) })}>{kind.p.filter((q) => !q.hide && (q.g || '') === g).map((q) => <ParamRow key={q.k} w={w} q={q} />)}</Section>)}</div>
}
export function BlurPal({ w }: { w: Work }) {
  const v = get(w, 'rad')
  return <div className="st-pal st-two"><div className="space-y-2"><Sl w={w} k="rad" label={v < 0 ? 'Sharpen' : 'Blur'} /><p className="st-desc">Right blurs, left sharpens. With a window or qualifier only that part changes.</p></div><div className="space-y-2"><Sl w={w} k="mist" label="Mist" /><p className="st-desc">A soft glow over sharp detail, like a mist filter on the lens.</p></div></div>
}
export { Highlighter }
