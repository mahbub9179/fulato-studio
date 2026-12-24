/** The parts of the Effects page's library that are not single nodes: ready templates, groups by purpose, the project's files, and the second viewer. */
import { useEffect, useRef, useState } from 'react'
import { AudioLines, Eye, Film, Image as Pic, X } from 'lucide-react'
import { mediaUrl } from '../api'
import { KIND } from '../gfx/nodes'
import { addNode, nodeName } from './edit'
import { shoot } from './frame'
import type { Graph } from '../gfx/graph'
import type { Host } from './host'
import type { Work } from './work'

/** One step of a template: a node, its settings, and `on` when it works on the node before it alone (a glow on a title, not on the film). */
type Step = [k: string, p?: Record<string, any>, on?: boolean]
export const TEMPLATES: { n: string; g: string; d: string; s: Step[] }[] = [
  { n: 'Glowing title', g: 'Titles', d: 'A large title that shines', s: [['text', { tx: 'YOUR TITLE', fn: 'bold', s: 0.16, ls: 0.06 }], ['glow', { th: 0.2, r: 60, g: 1.1, tint: '#ffbe5c' }, true]] },
  { n: 'Lower third', g: 'Titles', d: 'A name at the lower left with a soft shadow', s: [['text', { tx: 'Name', s: 0.07, c: [0.2, 0.84] }], ['shadow', { d: 0.012, r: 14 }, true]] },
  { n: 'Outline title', g: 'Titles', d: 'Heavy letters with a dark line around them', s: [['text', { tx: 'YOUR TITLE', fn: 'bold', s: 0.18, col: '#ffd34d' }], ['stroke', { w: 10, c: '#101116' }, true], ['shadow', { d: 0.02, r: 20 }, true]] },
  { n: 'Glitch title', g: 'Titles', d: 'A title that breaks up like a bad signal', s: [['text', { tx: 'YOUR TITLE', fn: 'bold', s: 0.17 }], ['digi', {}, true], ['chroma', { d: 0.02 }, true]] },
  { n: 'Cinema look', g: 'Looks', d: 'Teal and orange, grain and darker edges', s: [['teal', { amt: 0.55 }], ['diffu'], ['grainp', { amt: 0.25 }], ['vig', { amt: 0.45 }]] },
  { n: 'Old film', g: 'Looks', d: 'Print colors, dust, scratches and flicker', s: [['film'], ['dirt', { d: 0.6, sc: 0.5 }], ['vig', { amt: 0.7 }]] },
  { n: 'Home video tape', g: 'Looks', d: 'Bent lines, bleeding color and a curved screen', s: [['analog'], ['chroma', { d: 0.008 }], ['scan', { d: 0.25 }]] },
  { n: 'Dream', g: 'Looks', d: 'Soft, bright and a little pink', s: [['glow', { th: 0.35, r: 110, g: 0.6 }], ['split', { sc: '#7a4f8f', hc: '#ffd6b8', amt: 0.35 }]] },
  { n: 'Night vision', g: 'Looks', d: 'Green, noisy and round', s: [['duo'], ['grainp', { amt: 0.7 }], ['vig', { amt: 1, s: 0.4 }]] },
  { n: 'Comic book', g: 'Looks', d: 'Flat colors, dark lines and printing dots', s: [['toon'], ['dots']] },
  { n: 'Snowfall', g: 'Weather', d: 'Snow with a cold tint', s: [['split', { sc: '#3f6f9f', hc: '#dfefff', amt: 0.4 }], ['parts', { m: 'snow', n: 500 }]] },
  { n: 'Rainy day', g: 'Weather', d: 'Rain, gray light and wet edges', s: [['split', { sc: '#35506b', hc: '#b9c6d2', amt: 0.5 }], ['parts', { m: 'rain', n: 900 }], ['vig', { amt: 0.5 }]] },
  { n: 'Embers', g: 'Weather', d: 'Glowing sparks that float up', s: [['parts', { m: 'fire', n: 260, add: true, col: '#ffb347', c2: '#ff3d00' }], ['glow', { th: 0.5, r: 50, tint: '#ff9a3d' }, true]] },
  { n: 'Green screen', g: 'Compositing', d: 'Takes the screen away and cleans the edge', s: [['ckey'], ['matte'], ['spill']] },
  { n: 'Sticker', g: 'Compositing', d: 'A white line and a shadow around a cut-out', s: [['stroke', { w: 12 }], ['shadow']] },
  { n: 'Picture on a screen', g: 'Compositing', d: 'Four corners to place on a phone, a TV or a wall', s: [['pin', { a: [0.25, 0.2], b: [0.78, 0.26], c: [0.76, 0.8], d: [0.24, 0.74] }]] },
]
export function build(g: Graph, s: Step[], after?: string): [Graph, string[]] {
  const ids: string[] = []; let main = after, own = ''
  for (const [k, p, on] of s) {
    if (!KIND[k]) continue
    const [q, id] = addNode(g, k, on ? own : main, p); g = q; ids.push(id); own = id
    if (!on) { const m = g.l.find((e) => e.a === id && g.n.find((n) => n.id === e.b)?.k === 'merge')?.b; main = m || id }
  }
  return [g, ids]
}
/** Groups by purpose, beside the groups by kind: some hold one node with different settings. */
export type Entry = { id: string; k: string; name: string; desc: string; p?: Record<string, any> }
const of = (k: string, p?: Record<string, any>, name?: string, desc?: string): Entry => ({ id: k + (name || ''), k, name: name || KIND[k]?.name, desc: desc || KIND[k]?.desc, p })
export const GROUPS: Record<string, () => Entry[]> = {
  part: () => [...([['snow', 'Snow', 'Flakes that drift down'], ['rain', 'Rain', 'Fast thin drops'], ['spark', 'Sparks', 'A shower of sparks'], ['conf', 'Confetti', 'Paper pieces that turn'], ['dust', 'Dust in light', 'Slow specks in the air'], ['bub', 'Bubbles', 'Round and rising'], ['smoke', 'Smoke', 'Soft clouds'], ['star', 'Star field', 'Flying through space'], ['fire', 'Embers', 'Glowing pieces from a fire']] as const).map(([m, n, d]) => of('parts', { m }, n, d))],
  three: () => [of('scene'), of('pin'), of('relight'), of('fog'), of('pano'), of('polar')],
  trk: () => [of('pin', undefined, 'Planar tracker', 'Four corners that stick to a screen, a sign or a wall: choose the node, then Track in the Inspector.'), of('patch', undefined, 'Patch replacer', 'Covers a spot that moves with the picture.'), of('face'), of('rect', undefined, 'Tracked rectangle', 'A window that follows something; Track is in the Inspector.'), of('ell', undefined, 'Tracked ellipse', 'A round window that follows something; Track is in the Inspector.'), of('text', undefined, 'Tracked text', 'Text that sticks to something in the picture.')],
}
/** The project's files as nodes. */
export function Pool({ h, q, add }: { h: Host; q: string; add: (id: string) => void }) {
  const l = Object.entries(h.media).filter(([, m]) => m.kind !== 'audio' && (!q || m.name.toLowerCase().includes(q))).sort((a, b) => a[1].name.localeCompare(b[1].name, undefined, { numeric: true }))
  if (!l.length) return <div className="st-none"><Film size={20} /><b>{q ? 'Nothing found' : 'No videos or pictures yet'}</b><span>{q ? 'Try another word.' : 'Bring files in on the Media page.'}</span></div>
  return <div className="fx-pool">{l.map(([id, m]) => <button key={id} title={`Add ${m.name} as a node`} onClick={() => add(id)}><span><img src={mediaUrl(`/api/video/studio/media/${id}/thumb`)} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.visibility = 'hidden' }} />{m.kind === 'image' ? <Pic size={12} /> : m.has_audio ? <AudioLines size={12} /> : <Film size={12} />}</span><em>{m.name}</em></button>)}</div>
}
/** Viewer 1: what comes out of the chosen node, beside the finished picture. */
export function Viewer1({ h, w }: { h: Host; w: Work }) {
  const box = useRef<HTMLDivElement>(null), [key, setKey] = useState(false), [none, setNone] = useState(true), busy = useRef(false), again = useRef(false), last = useRef<() => void>(() => {}), n = w.node
  last.current = () => {
    if (busy.current) { again.current = true; return }
    const el = box.current, o = w.pic ? w.optsOf() : null; if (!el || !o || !n) return setNone(true)
    busy.current = true; const r = el.getBoundingClientRect(), W = Math.min(r.width, r.height * w.aspect) * Math.min(2, devicePixelRatio || 1)
    void shoot(w.pic, o, Math.max(160, Math.min(1280, W)), w.aspect, { view: { id: n.id, m: key ? 'key' : 'out' } }).catch(() => null).then((c) => { busy.current = false; if (c && box.current) { c.className = 'v1-c'; box.current.replaceChildren(c); setNone(false) } if (again.current) { again.current = false; last.current() } })
  }
  // after every change, and a few times a second while the film plays
  useEffect(() => { if (h.playing) return; const t = setTimeout(() => last.current(), 60); return () => clearTimeout(t) }, [h.p, h.t, h.playing, n?.id, key, w.pic, h.media])
  useEffect(() => { if (h.playing) { const t = setInterval(() => last.current(), 160); return () => clearInterval(t) } const t = setTimeout(() => last.current(), 700); return () => clearTimeout(t) }, [h.playing])
  useEffect(() => { const r = new ResizeObserver(() => last.current()); r.observe(box.current!); return () => r.disconnect() }, [])
  return <><header className="v1-h"><span><b>Viewer 1</b>{n && <small className="truncate">{nodeName(n)}</small>}</span><button className="nle-icon" aria-pressed={key} title="Show the matte: white is kept, black is see-through" aria-label="Show the matte" onClick={() => setKey(!key)}><Eye size={14} /></button><button className="nle-icon" title="Close Viewer 1" aria-label="Close Viewer 1" onClick={() => h.setDual?.(false)}><X size={14} /></button></header>
    <div className="v1-b"><div ref={box} />{(none || !n) && <p>{w.pic ? 'Choose a node to see what comes out of it.' : 'Add a clip to the timeline first.'}</p>}</div></>
}
