import { useEffect, useMemo, useRef, useState } from 'react'
import { Aperture, Blend, Camera, Circle, CircleDot, Crosshair, Droplet, Film, Grid2x2, Hexagon, KeyRound, LayoutGrid, Move, PieChart, Pipette, SlidersVertical, Sparkles, Spline, Sun, SwatchBook } from 'lucide-react'
import { clipLen, clipOpts, starts } from '../Editor'
import { toast } from '../api'
import type { GNode } from '../gfx/graph'
import { autoCurves } from './auto'
import { addBranch, addNode, addOutside, fresh, patchNode, setG, tidy } from './edit'
import { curvesTo, levels, shoot, still } from './frame'
import { LightBox, Luts, Shot, Stills, Versions, freshCopy, keepVers } from './Gallery'
import { Looks } from './LookShelf'
import { emit, useBus } from './menu/bus'
import { useTab } from './view'
import { NodeGraph } from './NodeGraph'
import { KeyBox, MixBox, NodeInspector } from './NodeInspector'
import { usePrefs } from './menu/prefs'
import { BlurPal, Curves, Hdr, KindPal, Mixer, Primaries, Qualifier, Slices, ViewModes, Warper, knob } from './Palettes'
import { Parts } from './Pages'
import { ScopeWall } from './Scopes'
import { Tracker, WindowList } from './Windows'
import type { Host } from './host'
import type { useWork } from './useWork'
import type { Work } from './work'

type W = ReturnType<typeof useWork>
const A: [string, string, React.ReactNode][] = [['wheels', 'Primaries', <CircleDot size={16} />], ['hdr', 'HDR zones', <Sun size={16} />], ['mix', 'RGB mixer', <SlidersVertical size={16} />], ['slice', 'Color slices', <PieChart size={16} />], ['nr', 'Noise reduction', <Sparkles size={16} />], ['cst', 'Camera and color space', <Camera size={16} />], ['film', 'Film look', <Film size={16} />]]
const B: [string, string, React.ReactNode][] = [['curves', 'Curves', <Spline size={16} />], ['warp', 'Color warper', <Hexagon size={16} />], ['qual', 'Qualifier', <Pipette size={16} />], ['win', 'Windows', <Circle size={16} />], ['track', 'Tracker', <Crosshair size={16} />], ['blur', 'Blur and sharpen', <Droplet size={16} />], ['key', 'Key', <KeyRound size={16} />], ['size', 'Sizing', <Move size={16} />], ['depth', 'Focus', <Aperture size={16} />], ['node', 'Node settings', <Blend size={16} />]]
const stay = (k: string, d: string) => { try { return localStorage.getItem('studio.' + k) || d } catch { return d } }
/** A color tool works on the chosen color node, and makes one when there is none. With `own` every tool gets a node of its name (Preferences > Color). */
export function colorWork(w: Work, own = ''): Work {
  const mine = !own || !w.node || w.node.name === own || (!w.node.name && !Object.keys(w.node.p).length && !w.node.win?.length && !w.node.q)
  if (w.node?.k === 'corr' && mine) return own && !w.node.name ? { ...w, live: (c) => w.live({ ...c, name: own }), now: (c) => w.now({ ...c, name: own }) } : w
  let id = ''; const n: GNode = { ...fresh('corr'), id: 'new' }
  const go = (c: Partial<GNode>, now: boolean) => { if (!w.pic && w.target.s !== 'tl') return; let p = w.ed.p(); if (!id) { const [g, i] = addNode(w.g, 'corr', w.sel.at(-1)); id = i; p = setG(p, w.target, own ? { ...g, n: g.n.map((x) => (x.id === i ? { ...x, name: own } : x)) } : g); w.setSel([i]) } p = patchNode(p, w.target, id, c); (now ? w.ed.now : w.ed.live)(p) }
  return { ...w, node: n, live: (c) => go(c, false), now: (c) => go(c, true) }
}
export default function ColorPage({ h, w }: { h: Host; w: W }) {
  const [a, setA] = useState(() => stay('palA', 'wheels')), [b, setB] = useTab<string>('palB', stay('palB', 'curves')), [side, setSide] = useTab<string>('color', 'stills'), [light, setLight] = useState(false), [mobPal, setMobPal] = useState('wheels')
  const c = colorWork(w), own = usePrefs().newnode === 'new', cw = (k: string) => (own ? colorWork(w, [...A, ...B].find((x) => x[0] === k)![1]) : c), knobs = useRef<any>(0), st = starts(h.p), menu = useRef<HTMLDivElement>(null)
  const open = (k: string) => { if (A.some((x) => x[0] === k)) { setA(k); localStorage.setItem('studio.palA', k) } else { setB(k); localStorage.setItem('studio.palB', k) } setMobPal(k) }
  const newNode = (k: string, p: any = {}, name?: string) => { const [g, id] = addNode(w.g, k, w.sel.at(-1) || w.g.n.at(-1)?.id, p); w.ed.now(setG(w.ed.p(), w.target, name ? { ...g, n: g.n.map((n) => (n.id === id ? { ...n, name } : n)) } : g)); w.setSel([id]) }
  const named = (n: string) => w.g.n.find((x) => x.name === n)
  const pic = async (skip?: string) => { const o = w.optsOf(); return o ? shoot(w.pic, skip ? { ...o, steps: o.steps.map((s) => ({ ...s, g: { ...s.g, n: s.g.n.map((n) => (n.id === skip ? { ...n, off: true } : n)) } })) } : o, 320, w.aspect) : null }
  const curveNode = (cv: any, name: string) => { const old = named(name); if (!old) return newNode('corr', { cv }, name); w.ed.now(setG(w.ed.p(), w.target, { ...w.g, n: w.g.n.map((n) => (n.id === old.id ? { ...n, p: { ...n.p, cv } } : n)) })); w.setSel([old.id]) }
  const auto = async () => {
    const q = await pic(named('Auto')?.id); if (!q) return toast('Stop on a picture first.', false)
    curveNode(autoCurves(q), 'Auto')
  }
  const match = async (id: string) => {
    const i = h.p.clips.findIndex((x) => x.id === id), r = h.p.clips[i], m = h.media[r.media], at = Math.min(clipLen(r) / 2, 1.5), Q = [0.01, 0.1, 0.3, 0.5, 0.7, 0.9, 0.99]
    const ref = await still(r.media, m.kind, r.in + at * r.speed, clipOpts(h.p, h.media, r, st[i], st[i] + at, false), 320, h.p.w / h.p.h), q = await pic(named('Shot match')?.id); if (!ref || !q) return toast('One of the pictures could not be read.', false)
    curveNode(curvesTo(levels(q, Q), levels(ref, Q)), 'Shot match'); toast('Matched to the other shot')
  }
  /** What the Color menu asks for. */
  const put = (id: string, x: any) => { const p = w.ed.p(); w.ed.now({ ...p, clips: p.clips.map((c) => (c.id === id ? { ...c, ...x } : c)) }) }, copy = (g: any) => (g ? freshCopy(g) : undefined)
  const setGraph = (r: [any, string] | null) => { if (!r?.[1]) return toast('Choose a node first.', false); w.ed.now(setG(w.ed.p(), w.target, r[0])); w.setSel([r[1]]) }
  const MEM = 'fulato.memories', mems = (): Record<string, any> => { try { return JSON.parse(localStorage.getItem(MEM) || '{}') } catch { return {} } }
  const last = () => { const id = w.g.l.find((e) => e.b === 'out')?.a; return id && id !== 'in' ? id : undefined }
  useBus({ color: (m: { do: string; k?: any }) => {
    const clip = w.clip, cs = h.p.clips, i = cs.findIndex((x) => x.id === clip?.id), s = w.sel.at(-1)
    if (m.do === 'side') return setSide(m.k); if (m.do === 'light') return setLight(true); if (m.do === 'open') return open(m.k)
    if (m.do === 'still' || m.do === 'apply' || m.do === 'wipe') { setSide('stills'); emit('stills', m.do); return }
    if (m.do === 'lutkeep' || m.do === 'lutfile') { setSide('luts'); emit('lutbox', m.do === 'lutkeep'); return }
    if (!clip && w.target.s !== 'tl') return toast('Add a clip to the timeline first.', false)
    if (m.do === 'auto') return void auto()
    if (m.do === 'knob') { knob(own ? cw('wheels') : c, m.k[0], m.k[1]); clearTimeout(knobs.current); knobs.current = setTimeout(() => w.ed.done(), 350); return }
    if (m.do === 'match') return i < 1 ? toast('There is no clip before this one.', false) : void match(cs[i - 1].id)
    if (m.do === 'tidy') { w.ed.now(setG(w.ed.p(), w.target, tidy(w.g))); emit('graph', 'fit'); return }
    if (m.do === 'node') {
      if (m.k === 'par' || m.k === 'lay') return setGraph(addBranch(w.g, m.k, s))
      if (m.k === 'out') return setGraph(s ? addOutside(w.g, s) : null)
      if (m.k === 'off') { if (!w.sel.length) return toast('Choose a node first.', false); const off = w.g.n.some((n) => w.sel.includes(n.id) && !n.off); return w.ed.now(setG(w.ed.p(), w.target, { ...w.g, n: w.g.n.map((n) => (w.sel.includes(n.id) ? { ...n, off: off || undefined } : n)) })) }
      return setGraph(addNode(w.g, 'corr', m.k === 'end' ? last() : s || last()))
    }
    if (m.do === 'reset') {
      const bare = (n: GNode): GNode => ({ id: n.id, k: n.k, x: n.x, y: n.y, ...(n.name ? { name: n.name } : {}), ...(n.sub ? { sub: { ...n.sub, n: n.sub.n.map(bare) } } : {}), p: n.k === 'corr' ? {} : n.p })
      if (m.k === 'node') return s ? w.ed.now(setG(w.ed.p(), w.target, { ...w.g, n: w.g.n.map((n) => (n.id === s ? bare({ ...n, p: {} }) : n)) })) : toast('Choose a node first.', false)
      let p = setG(w.ed.p(), w.target, m.k === 'all' ? { n: [], l: [{ a: 'in', b: 'out', i: 0 }] } : { ...w.g, n: w.g.n.map(bare) })
      if (w.target.s === 'clip' && clip) p = { ...p, clips: p.clips.map((c) => (c.id === clip.id ? { ...c, look: undefined } : c)) }
      return w.ed.now(p)
    }
    if (!clip) return
    if (m.do === 'prior') { const r = cs[i - m.k]; return r ? put(clip.id, { look: r.look, gfx: copy(r.gfx) }) : toast('There is no clip that far before this one.', false) }
    if (m.do === 'every') { const p = w.ed.p(); w.ed.now({ ...p, clips: p.clips.map((c) => (c.id === clip.id ? c : { ...c, look: clip.look, gfx: copy(clip.gfx) })) }); return toast(`This grade is on ${cs.length} clips now`) }
    if (m.do === 'memsave') { const all = mems(); all[m.k] = { look: clip.look, gfx: clip.gfx }; try { localStorage.setItem(MEM, JSON.stringify(all)); toast(`Saved in memory ${m.k}`) } catch { toast('This grade is too large for a memory. Save it as a still instead.', false) } return }
    if (m.do === 'mem') { const v = mems()[m.k]; return v ? put(clip.id, { look: v.look, gfx: copy(v.gfx) }) : toast(`Memory ${m.k} is empty.`, false) }
    if (m.do === 'ver') {
      const vs = keepVers(clip), cur = clip.ver && vs.some((v) => v.id === clip.ver) ? clip.ver : vs[0].id
      if (m.k === 'new') { const id = Math.random().toString(16).slice(2, 10); if (vs.length > 19) return toast('A clip can have 20 versions.', false); put(clip.id, { vers: [...vs, { id, name: `Version ${vs.length + 1}`, look: clip.look, gfx: clip.gfx }], ver: id }); return toast(`Version ${vs.length + 1} added`) }
      const at = vs.findIndex((v) => v.id === cur), v = typeof m.k === 'number' ? vs[(at + m.k + vs.length) % vs.length] : vs.find((x) => x.id === m.k); if (v && v.id !== cur) { put(clip.id, { vers: vs, ver: v.id, look: v.look, gfx: v.gfx }); toast(v.name) }
    }
  } })
  const pal = (k: string) => ({
    wheels: <Primaries w={cw('wheels')} auto={auto} />, hdr: <Hdr w={cw('hdr')} />, mix: <Mixer w={cw('mix')} />, slice: <Slices w={cw('slice')} />, curves: <Curves w={cw('curves')} />, warp: <Warper w={cw('warp')} />, qual: <Qualifier w={c} />,
    win: <div className="st-pal st-one"><WindowList w={c} /><ViewModes /></div>, track: <div className="st-pal st-one"><Tracker w={c} /></div>, blur: <BlurPal w={c} />, key: <div className="st-pal st-one"><KeyBox w={c} /><MixBox w={c} /><ViewModes /></div>,
    nr: <KindPal w={w} k="dnoise" add={newNode} note="Smooths grain and color noise, and keeps edges sharp." />, cst: <KindPal w={w} k="cst" add={newNode} note="Turns log or wide-gamut camera pictures into normal video, or the other way round." />, film: <KindPal w={w} k="film" add={newNode} note="Print curve, halation, bloom, grain, gate weave and flicker in one node." />,
    size: <KindPal w={w} k="xform" add={newNode} note="Pan, tilt, zoom, turn, pitch and yaw inside the grade." />, depth: <KindPal w={w} k="focus" add={newNode} note="Blurs around the place you keep sharp, like a wide-open lens." />, node: <div className="st-pal st-one"><NodeInspector w={w} /></div>,
  } as Record<string, React.ReactNode>)[k]
  useEffect(() => { const f = (e: KeyboardEvent) => { const el = e.target as HTMLElement; if (/INPUT|TEXTAREA|SELECT/.test(el.tagName)) return; if (e.shiftKey && e.key.toLowerCase() === 'h') { e.preventDefault(); document.querySelector<HTMLButtonElement>('[data-high]')?.click() } }; addEventListener('keydown', f); return () => removeEventListener('keydown', f) }, [])
  const thumbs = (ids: string[], put: (id: string, q: HTMLCanvasElement) => void) => { if (h.playing || !w.pic || w.target.path?.length) return; void (async () => { for (const id of ids) { const o = w.optsOf(); if (!o) return; const q = await shoot(w.pic, o, 176, w.aspect, { view: { id, m: 'out' } }).catch(() => null); if (q) put(id, q) } })() }
  const stamp = useMemo(() => ({}), [h.p]), scopes: [string, string][] = [['own', 'Clip'], ...(w.clip?.grp ? [['pre', 'Before'], ['post', 'After']] as [string, string][] : []), ['tl', 'Film']]
  const btn = ([k, n, ic]: [string, string, React.ReactNode], on: boolean) => <button key={k} title={n} aria-label={n} aria-pressed={on} onClick={() => open(k)}>{ic}</button>, title = (k: string) => [...A, ...B].find((x) => x[0] === k)![1]
  const left = <div className="st-panel"><div className="st-tabs" role="tablist">{[['stills', 'Gallery'], ['looks', 'Looks'], ['luts', 'LUTs'], ['vers', 'Color Grades']].map(([k, l]) => <button key={k} role="tab" aria-selected={side === k} onClick={() => setSide(k)}>{l}</button>)}<span className="flex-1" /><button className="nle-icon" title="LightBox: every clip side by side" aria-label="LightBox" onClick={() => setLight(true)}><LayoutGrid size={14} /></button></div><div className="st-scroll">{side === 'stills' ? <Stills w={w} /> : side === 'looks' ? <Looks h={h} w={w} /> : side === 'luts' ? <Luts w={w} /> : <Versions w={w} />}</div></div>
  const right = <div className="st-panel"><NodeGraph ed={w.ed} target={w.target} setTarget={w.setTarget} sel={w.sel} setSel={w.setSel} color thumbs={thumbs} mobile={h.mob} tools={<div className="nle-segs" role="radiogroup" aria-label="What the nodes work on">{scopes.map(([k, l]) => <button key={k} role="radio" aria-checked={w.scope === k} aria-pressed={w.scope === k} className="nle-chip" onClick={() => w.setScope(k as any)}>{l}</button>)}</div>} /></div>
  const strip = <div className="st-strip" ref={menu}>{h.p.clips.map((x, i) => <div key={x.id} className={`st-clip ${w.clip?.id === x.id ? 'is-on' : ''}`}><button onClick={() => { h.setSel({ kind: 'clip', id: x.id }); h.seek(st[i] + Math.min(clipLen(x) / 2, 1.5)) }} title={h.media[x.media]?.name}><span><b className={x.gfx?.n.length || x.look || x.lut?.id ? 'is-graded' : ''}>{String(i + 1).padStart(2, '0')}</b>{x.grp && <em>{h.p.groups?.find((g) => g.id === x.grp)?.name}</em>}</span><Shot h={h} id={x.id} wide={120} /></button>{w.clip && w.clip.id !== x.id && <button className="st-match" title="Make the current shot look like this one" onClick={() => match(x.id)}><SwatchBook size={12} />Match</button>}</div>)}{!h.p.clips.length && <span className="st-desc p-3">Add a clip to the timeline first.</span>}</div>
  const bottom = h.mob ? <div className="st-col">{strip}<div className="st-icons is-scroll">{[...A, ...B].map((x) => btn(x, mobPal === x[0]))}</div><div className="st-ph"><b>{title(mobPal)}</b></div><div className="st-palbox">{pal(mobPal)}</div></div>
    : <div className="st-col">{strip}<div className="st-icons"><div>{A.map((x) => btn(x, a === x[0]))}</div><div>{B.map((x) => btn(x, b === x[0]))}</div><div><button title="LightBox" aria-label="LightBox" onClick={() => setLight(true)}><Grid2x2 size={16} /></button></div></div>
      <div className="st-three"><div><div className="st-ph"><b>{title(a)}</b><span>{w.node?.k === 'corr' ? '' : 'A new color node is made when you change something'}</span></div><div className="st-palbox">{pal(a)}</div></div><div><div className="st-ph"><b>{title(b)}</b></div><div className="st-palbox">{pal(b)}</div></div><ScopeWall box={h.stage} t={h.t} playing={h.playing} stamp={stamp} /></div></div>
  return <><Parts h={h} left={left} right={right} bottom={bottom} names={['Gallery', 'Nodes', 'Grade']} />{light && <LightBox h={h} w={w} close={() => setLight(false)} />}</>
}
