import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { askName } from './menu/ask'
import { Bookmark, ChevronRight, Diamond, Focus, GitBranch, Layers, Link2, Maximize, Minus, Plus, Search, SquareDashed, Workflow } from 'lucide-react'
import { connect, insertAfter, type GNode, type Graph } from '../gfx/graph'
import { CATS, KIND, KINDS } from '../gfx/nodes'
import { useBus } from './menu/bus'
import { addBranch, addNode, addOutside, addSplitter, breakCompound, cutNodes, cutOut, full, getG, label, makeCompound, nodeName, pasteInto, patchNode, setG, tidy, type Ed, type Target } from './edit'
import { toast } from '../api'

export const CAT_COL: Record<string, string> = { color: '#c98a3c', light: '#d9b23c', film: '#a07a58', blur: '#4f9bb8', style: '#b0649c', glitch: '#c05a5a', warp: '#5d9f6b', key: '#4aa58f', fix: '#c07f86', shape: '#7a8ad0', make: '#8a6cc9', build: '#7d8796' }
const W = 104, H = 62, colOf = (n: GNode) => n.col || CAT_COL[KIND[n.k]?.cat] || '#7d8796'
const inY = (n: GNode | undefined, i: number) => { const c = Math.max(1, KIND[n?.k || '']?.ins ?? 1); return c < 2 ? H / 2 : 12 + (i * (H - 24)) / (Math.min(c, 8) - 1) }
type Menu = { x: number; y: number; from?: string; node?: string; at?: [number, number] }
let board: Graph | null = null

export type GraphProps = {
  ed: Ed; target: Target; setTarget: (t: Target) => void; sel: string[]; setSel: (ids: string[]) => void
  /** color page: + adds a color node; effects page: + opens the list of tools */
  color?: boolean; thumbs?: (ids: string[], put: (id: string, c: HTMLCanvasElement) => void) => void; tools?: React.ReactNode; mobile?: boolean
}
/** The node tree: drag to move, pull from a round output to an input to connect, wheel to zoom, drag the empty space to pan. */
export function NodeGraph({ ed, target, setTarget, sel, setSel, color, thumbs, tools, mobile }: GraphProps) {
  const p = ed.p(), g = getG(p, target), box = useRef<HTMLDivElement>(null)
  const [v, setV] = useState({ x: 20, y: 30, k: 0.9 }), vr = useRef(v); vr.current = v
  const [wire, setWire] = useState<{ a?: string; b?: string; i?: number; x: number; y: number } | null>(null)
  const [band, setBand] = useState<number[] | null>(null)
  const [menu, setMenu] = useState<Menu | null>(null)
  const [add, setAdd] = useState<Menu | null>(null)
  const [find, setFind] = useState('')
  const by = useMemo(() => new Map(g.n.map((n) => [n.id, n])), [g])
  const right = Math.max(140, ...g.n.map((n) => n.x + W)) + 60, midY = 60
  const outP = (id: string) => (id === 'in' ? [36, midY + H / 2] : [(by.get(id)?.x || 0) + W, (by.get(id)?.y || 0) + H / 2])
  const inP = (id: string, i: number) => (id === 'out' ? [right, midY + H / 2] : i === 9 ? [(by.get(id)?.x || 0) + W / 2, (by.get(id)?.y || 0) + H] : [by.get(id)?.x || 0, (by.get(id)?.y || 0) + inY(by.get(id), i)])
  const now = (x: Graph) => ed.now(setG(ed.p(), target, x)), cur = () => getG(ed.p(), target)
  const key = target.s + target.id + (target.path || []).join('/')

  const fit = useCallback((ids?: string[]) => {
    const el = box.current; if (!el) return
    const l = getG(ed.p(), target).n.filter((n) => !ids?.length || ids.includes(n.id)), R = Math.max(140, ...l.map((n) => n.x + W)) + 96
    const x0 = ids?.length ? Math.min(...l.map((n) => n.x)) - 30 : 0, y0 = Math.min(midY, ...l.map((n) => n.y)) - 26, y1 = Math.max(midY + H, ...l.map((n) => n.y + H)) + 30
    const k = Math.min(1.1, Math.max(0.25, Math.min(el.clientWidth / (R - x0), el.clientHeight / (y1 - y0))))
    setV({ k, x: (el.clientWidth - (R - x0) * k) / 2 - x0 * k, y: (el.clientHeight - (y1 - y0) * k) / 2 - y0 * k })
  }, [key])
  useLayoutEffect(() => { fit() }, [key])
  useBus({ graph: () => requestAnimationFrame(() => fit()) })
  useEffect(() => { const el = box.current!; const ro = new ResizeObserver(() => fit()); ro.observe(el); return () => ro.disconnect() }, [fit])
  useEffect(() => {
    const el = box.current!
    const wheel = (e: WheelEvent) => {
      e.preventDefault(); const r = el.getBoundingClientRect(), o = vr.current
      if (e.shiftKey) return setV({ ...o, x: o.x - e.deltaY })
      const k = Math.min(2.5, Math.max(0.2, o.k * Math.exp(-e.deltaY * 0.0014))), mx = e.clientX - r.left, my = e.clientY - r.top
      setV({ k, x: mx - ((mx - o.x) * k) / o.k, y: my - ((my - o.y) * k) / o.k })
    }
    el.addEventListener('wheel', wheel, { passive: false }); return () => el.removeEventListener('wheel', wheel)
  }, [])
  const at = (e: { clientX: number; clientY: number }) => { const r = box.current!.getBoundingClientRect(), o = vr.current; return [(e.clientX - r.left - o.x) / o.k, (e.clientY - r.top - o.y) / o.k] as [number, number] }
  const drag = (mv: (e: PointerEvent) => void, up?: (e: PointerEvent) => void) => {
    const end = (e: PointerEvent) => { removeEventListener('pointermove', mv); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); up?.(e) }
    addEventListener('pointermove', mv); addEventListener('pointerup', end); addEventListener('pointercancel', end)
  }
  const back = (e: React.PointerEvent) => {
    if (e.target !== e.currentTarget && !(e.target as Element).closest('[data-back]')) return
    setMenu(null); setAdd(null); box.current?.focus()
    const x0 = e.clientX, y0 = e.clientY, o = vr.current, a = at(e)
    if (e.button === 2) return
    if (e.shiftKey || e.ctrlKey) {
      drag((m) => { const b = at(m); setBand([Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]) }, (m) => {
        const b = at(m), q = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]; setBand(null)
        setSel(cur().n.filter((n) => n.x < q[2] && n.x + W > q[0] && n.y < q[3] && n.y + H > q[1]).map((n) => n.id))
      }); return
    }
    let moved = false
    drag((m) => { moved ||= Math.hypot(m.clientX - x0, m.clientY - y0) > 3; setV({ ...o, x: o.x + m.clientX - x0, y: o.y + m.clientY - y0 }) }, () => { if (!moved) setSel([]) })
  }
  const grab = (e: React.PointerEvent, n: GNode) => {
    e.stopPropagation(); setMenu(null); setAdd(null); box.current?.focus()
    if (e.button === 2) { if (!sel.includes(n.id)) setSel([n.id]); return }
    const ids = e.ctrlKey || e.shiftKey ? (sel.includes(n.id) ? sel.filter((x) => x !== n.id) : [...sel, n.id]) : sel.includes(n.id) ? sel : [n.id]
    setSel(ids); if (!ids.includes(n.id)) return
    const x0 = e.clientX, y0 = e.clientY, g0 = cur(), k = vr.current.k; let moved = false
    drag((m) => {
      const dx = (m.clientX - x0) / k, dy = (m.clientY - y0) / k; moved ||= Math.hypot(dx, dy) > 3; if (!moved) return
      ed.live(setG(ed.p(), target, { ...cur(), n: cur().n.map((q) => { const o = ids.includes(q.id) && g0.n.find((z) => z.id === q.id); return o ? { ...q, x: Math.round((o.x + dx) / 5) * 5, y: Math.round((o.y + dy) / 5) * 5 } : q }) }))
    }, (m) => {
      if (!moved) { if (ids.length > 1 && !e.ctrlKey && !e.shiftKey) setSel([n.id]); return }
      // dropped on a line: the node goes into it
      const c = at(m), free = ids.length === 1 && !cur().l.some((l) => l.a === n.id || l.b === n.id) && KIND[n.k]?.ins !== 0
      const hit = free && cur().l.find((l) => { const [ax, ay] = outP(l.a), [bx, by2] = inP(l.b, l.i); return l.i !== 9 && c[0] > ax && c[0] < bx && Math.abs(ay + ((by2 - ay) * (c[0] - ax)) / Math.max(1, bx - ax) - c[1]) < 26 })
      if (hit) { const q = cur(); ed.live(setG(ed.p(), target, { ...q, l: [...q.l.filter((l) => l !== hit), { a: hit.a, b: n.id, i: 0 }, { a: n.id, b: hit.b, i: hit.i }] })) }
      ed.done()
    })
  }
  const pull = (e: React.PointerEvent, a: string) => {
    e.stopPropagation(); e.preventDefault(); const [x, y] = at(e); setWire({ a, x, y })
    drag((m) => { const [x, y] = at(m); setWire({ a, x, y }) }, (m) => {
      setWire(null)
      const el = document.elementFromPoint(m.clientX, m.clientY)?.closest<HTMLElement>('[data-in]')
      if (el) { const [b, i] = el.dataset.in!.split(':'); const q = connect(cur(), a, b, +i); if (q === cur()) return; now(q); return }
      const nd = document.elementFromPoint(m.clientX, m.clientY)?.closest<HTMLElement>('[data-node]')
      if (nd && nd.dataset.node !== a) {  // let go on a node: its first free input
        const b = nd.dataset.node!, c = Math.max(1, KIND[by.get(b)?.k || '']?.ins ?? 1), used = cur().l.filter((l) => l.b === b).map((l) => l.i), i = [...Array(c).keys()].find((q) => !used.includes(q)) ?? 0
        return now(connect(cur(), a, b, i))
      }
      const r = box.current!.getBoundingClientRect()
      if (m.clientX > r.left && m.clientX < r.right && m.clientY > r.top && m.clientY < r.bottom) setAdd({ x: m.clientX, y: m.clientY, from: a, at: at(m) })
    })
  }
  const pick = (e: React.PointerEvent, b: string, i: number) => {  // pull a line off an input
    const l = cur().l.find((x) => x.b === b && x.i === i); if (!l) return
    e.stopPropagation(); e.preventDefault()
    drag((m) => { const [x, y] = at(m); setWire({ a: l.a, b, i, x, y }) }, (m) => {
      setWire(null); const el = document.elementFromPoint(m.clientX, m.clientY)?.closest<HTMLElement>('[data-in]'), rest = { ...cur(), l: cur().l.filter((x) => !(x.b === b && x.i === i)) }
      if (el) { const [b2, i2] = el.dataset.in!.split(':'); if (b2 === b && +i2 === i) return; now(connect(rest, l.a, b2, +i2)) } else now(rest)
    })
  }
  const put = (k: string, m?: Menu | null) => {
    const g0 = cur(); let r: [Graph, string]
    if (m?.from && m.at) { const q = { id: '', k, x: 0, y: 0, p: {} }; const [t] = addNode({ n: [], l: [{ a: 'in', b: 'out', i: 0 }] }, k, 'in', { asMask: true }); const nn = { ...t.n.find((x) => x.k === k)!, p: {}, x: m.at[0], y: m.at[1] - H / 2 }; void q; r = [{ ...g0, n: [...g0.n, nn], l: [...g0.l, ...(KIND[k].ins === 0 ? [] : [{ a: m.from, b: nn.id, i: 0 }])] }, nn.id] }
    else r = addNode(g0, k, sel[sel.length - 1])
    now(r[0]); setSel([r[1]]); setAdd(null)
  }
  const act = (r: [Graph, string] | null, fail = '') => { if (!r) return toast(fail, false); now(r[0]); setSel([r[1]]) }
  const last = sel[sel.length - 1]
  const share = (id: string) => {
    const n = by.get(id)!, s = 's' + id
    if (n.sh) { const f = full(ed.p(), n); return now({ ...cur(), n: cur().n.map((x) => (x.id === id ? { ...f, sh: undefined } : x)) }) }
    const { id: _i, x: _x, y: _y, sh: _s, ...rest } = n; void _i; void _x; void _y; void _s
    const q = ed.p(); ed.now(setG({ ...q, gshare: { ...(q.gshare || {}), [s]: { ...rest, name: nodeName(n) } } }, target, { ...cur(), n: cur().n.map((x) => (x.id === id ? { ...x, sh: s } : x)) })); toast('Shared. Add it to other clips from the + list; a change there changes it everywhere.')
  }
  const shared = Object.entries(p.gshare || {})
  const keyDown = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input,textarea,select')) return
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey; let hit = true
    if ((k === 'delete' || k === 'backspace') && sel.length) { now(cutNodes(cur(), sel)); setSel([]) }
    else if (mod && k === 'c' && sel.length) { board = cutOut(cur(), sel); toast(`${sel.length} node${sel.length > 1 ? 's' : ''} copied`) }
    else if (mod && k === 'v' && board) { const [q, ids] = pasteInto(cur(), board, last); now(q); setSel(ids) }
    else if (mod && k === 'a') setSel(g.n.map((n) => n.id))
    else if (mod && k === 'd' && sel.length) { const [q, ids] = pasteInto(cur(), cutOut(cur(), sel), last); now(q); setSel(ids) }
    else if (mod && k === 'g' && sel.length) act(makeCompound(cur(), sel), 'These nodes have several ways in or out. Choose nodes in one line.')
    else if (e.altKey && k === 's') act(addNode(cur(), 'corr', last))
    else if (e.altKey && k === 'p') act(addBranch(cur(), 'par', last))
    else if (e.altKey && k === 'l') act(addBranch(cur(), 'lay', last))
    else if (e.altKey && k === 'o' && last) act(addOutside(cur(), last))
    else if (!mod && k === 'd' && sel.length) { const off = sel.some((i) => !by.get(i)?.off); let q = ed.p(); for (const i of sel) q = patchNode(q, target, i, { off }); ed.now(q) }
    else if (!mod && k === 'f') fit(sel)
    else if (!mod && k === 'tab') { const r = box.current!.getBoundingClientRect(); setAdd({ x: r.left + r.width / 2 - 130, y: r.top + 30 }) }
    else hit = false
    if (hit) { e.preventDefault(); e.stopPropagation(); e.nativeEvent.stopImmediatePropagation() }
  }

  // small pictures on the nodes: drawn again a moment after a change
  const pics = useRef(new Map<string, HTMLCanvasElement>()), thumbsR = useRef(thumbs); thumbsR.current = thumbs
  const stamp = JSON.stringify([g, target])
  useEffect(() => {
    if (!thumbsR.current) return
    const h = setTimeout(() => thumbsR.current?.(g.n.slice(0, 24).map((n) => n.id), (id, c) => { const o = pics.current.get(id); if (o) { o.width = c.width; o.height = c.height; o.getContext('2d')!.drawImage(c, 0, 0) } }), 450)
    return () => clearTimeout(h)
  }, [stamp])

  const crumbs = target.path || []
  const line = (a: number[], b: number[], side?: boolean) => { const d = Math.max(24, Math.abs(b[0] - a[0]) * 0.45); return side ? `M${a}C${a[0] + d},${a[1]} ${b[0]},${b[1] + d} ${b}` : `M${a}C${a[0] + d},${a[1]} ${b[0] - d},${b[1]} ${b}` }
  return (
    <div className="ng" onKeyDown={keyDown}>
      <div className="ng-bar">
        {tools}
        {crumbs.length > 0 && <span className="ng-crumbs"><button onClick={() => { setTarget({ ...target, path: [] }); setSel([]) }}>Graph</button>{crumbs.map((c, i) => <span key={c}><ChevronRight size={11} /><button onClick={() => { setTarget({ ...target, path: crumbs.slice(0, i + 1) }); setSel([]) }}>{nodeName(getG(p, { ...target, path: crumbs.slice(0, i) }).n.find((n) => n.id === c) || { id: '', k: 'comp', x: 0, y: 0, p: {} })}</button></span>)}</span>}
        <span className="flex-1" />
        {g.n.length > 6 && !mobile && <label className="ng-find"><Search size={12} /><input placeholder="Find a node" value={find} onChange={(e) => { setFind(e.target.value); const q = e.target.value.trim().toLowerCase(), h = q ? g.n.filter((n) => nodeName(n).toLowerCase().includes(q)) : []; if (h.length) { setSel(h.map((n) => n.id)); fit(h.map((n) => n.id)) } }} /></label>}
        {g.n.some((n) => n.bm) && <select className="ng-bm" aria-label="Bookmarks" value="" onChange={(e) => { setSel([e.target.value]); fit([e.target.value]) }}><option value="">Bookmarks</option>{g.n.filter((n) => n.bm).map((n) => <option key={n.id} value={n.id}>{nodeName(n)}</option>)}</select>}
        {color && <><button className="nle-icon" title="Add a color node after this one (Alt+S)" onClick={() => act(addNode(cur(), 'corr', last))}><SquareDashed size={14} /></button>
          <button className="nle-icon" title="Add a parallel node (Alt+P)" onClick={() => act(addBranch(cur(), 'par', last))}><GitBranch size={14} /></button>
          <button className="nle-icon" title="Add a layer node (Alt+L)" onClick={() => act(addBranch(cur(), 'lay', last))}><Layers size={14} /></button></>}
        <button className="nle-icon" title="Add any tool (Tab)" aria-label="Add a tool" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setAdd(add ? null : { x: Math.min(innerWidth - 290, r.left - 130), y: r.bottom + 4 }) }}><Plus size={15} /></button>
        <button className="nle-icon" title="Tidy up" onClick={() => { now(tidy(cur())); requestAnimationFrame(() => fit()) }}><Workflow size={14} /></button>
        <button className="nle-icon" title="Show everything" onClick={() => fit()}><Maximize size={14} /></button>
        {mobile && <><button className="nle-icon" aria-label="Smaller" onClick={() => setV({ ...v, k: Math.max(0.2, v.k / 1.25) })}><Minus size={14} /></button><button className="nle-icon" aria-label="Bigger" onClick={() => setV({ ...v, k: Math.min(2.5, v.k * 1.25) })}><Plus size={14} /></button></>}
      </div>
      <div ref={box} className="ng-view" tabIndex={0} aria-label="Node graph" onPointerDown={back} onContextMenu={(e) => { e.preventDefault(); const n = (e.target as Element).closest<HTMLElement>('[data-node]')?.dataset.node; setMenu({ x: e.clientX, y: e.clientY, node: n }) }}
        onDoubleClick={(e) => { if ((e.target as Element).closest('[data-node]')) return; setAdd({ x: Math.min(innerWidth - 290, e.clientX), y: e.clientY, at: at(e) }) }}
        onDragOver={(e) => { if (e.dataTransfer.types.includes('fulato/kind')) e.preventDefault() }}
        onDrop={(e) => { const k = e.dataTransfer.getData('fulato/kind'); if (k) { e.preventDefault(); put(k) } }}
        style={{ backgroundSize: `${20 * v.k}px ${20 * v.k}px`, backgroundPosition: `${v.x}px ${v.y}px` }}>
        <div className="ng-world" data-back="" style={{ transform: `translate(${v.x}px,${v.y}px) scale(${v.k})` }}>
          <svg className="ng-lines" width="1" height="1" data-back="">
            {g.l.map((e) => { const off = wire?.b === e.b && wire?.i === e.i; if (off) return null
              const d = line(outP(e.a), inP(e.b, e.i), e.i === 9), on = sel.includes(e.a) || sel.includes(e.b)
              return <g key={e.b + e.i}><path d={d} className={`ng-line ${e.i === 9 ? 'is-key' : ''} ${on ? 'is-on' : ''}`} /><path d={d} className="ng-hit" onClick={(ev) => { ev.stopPropagation(); const r = ev; if (r.altKey) now({ ...cur(), l: cur().l.filter((x) => !(x.b === e.b && x.i === e.i)) }) }}><title>Alt+click to cut this link</title></path></g> })}
            {wire && <path d={line(outP(wire.a!), [wire.x, wire.y])} className="ng-line is-on" />}
          </svg>
          <div className="ng-end" style={{ left: 0, top: midY + H / 2 - 13 }} title="The picture before the nodes"><span>In</span><i className="ng-out" onPointerDown={(e) => pull(e, 'in')} /></div>
          <div className="ng-end is-out" data-in="out:0" style={{ left: right, top: midY + H / 2 - 13 }} title="The result"><i className="ng-in" data-in="out:0" onPointerDown={(e) => pick(e, 'out', 0)} /><span>Out</span></div>
          {g.n.map((n) => <NodeBox key={n.id} n={n.sh ? full(p, n) : n} on={sel.includes(n.id)} main={last === n.id} thumb={!!thumbs} pic={(c) => { if (c) pics.current.set(n.id, c); else pics.current.delete(n.id) }} grab={grab} pull={pull} pick={pick} open={() => { if (n.k === 'comp') { setTarget({ ...target, path: [...crumbs, n.id] }); setSel([]) } }} />)}
          {band && <div className="ng-band" style={{ left: band[0], top: band[1], width: band[2] - band[0], height: band[3] - band[1] }} />}
        </div>
        {!g.n.length && <div className="ng-empty">{color ? 'Move any color control and a node appears here, or press + to add one.' : 'Pick an effect on the left, or press + to add a node.'}</div>}
      </div>
      {add && <AddMenu at={add} close={() => setAdd(null)} pick={(k) => put(k, add)} extra={[
        ['Parallel node', () => act(addBranch(cur(), 'par', last))], ['Layer node', () => act(addBranch(cur(), 'lay', last))],
        ...(last ? [['Outside node', () => act(addOutside(cur(), last))] as [string, () => void]] : []), ['RGB splitter and combiner', () => act(addSplitter(cur(), last))],
        ...shared.map(([s, x]) => [`Shared: ${x.name || KIND[x.k || '']?.name}`, () => { const n: GNode = { id: 'n' + Math.random().toString(36).slice(2, 8), k: x.k!, x: 0, y: 0, p: {}, sh: s }; act([insertAfter(cur(), n, last), n.id]) }] as [string, () => void])]} />}
      {menu && <NodeMenu m={menu} close={() => setMenu(null)} items={(() => {
        const n = menu.node ? by.get(menu.node) : undefined, ids = n && !sel.includes(n.id) ? [n.id] : sel
        const each = (f: (x: GNode) => Partial<GNode>) => { let q = ed.p(); for (const i of ids) q = patchNode(q, target, i, f); ed.now(q) }
        if (!n) return [['Add a tool…', () => setAdd({ x: Math.min(innerWidth - 290, menu.x), y: menu.y })], ['Paste', () => { if (board) { const [q, i] = pasteInto(cur(), board, last); now(q); setSel(i) } }, !board], ['Select all', () => setSel(g.n.map((x) => x.id))], ['Tidy up', () => now(tidy(cur()))], ['Show everything', () => fit()], ['Clear the graph', () => { now({ n: [], l: [{ a: 'in', b: 'out', i: 0 }] }); setSel([]) }, !g.n.length]]
        return [[n.off ? 'Turn on' : 'Turn off', () => each(() => ({ off: !n.off })), false, 'D'], ['Rename…', async () => { const x = await askName('Name of this node', nodeName(n), { empty: true }); if (x !== null) each(() => ({ name: (x || '').slice(0, 40) || undefined })) }], ['Reset settings', () => each(() => ({ p: {}, kf: undefined, mod: undefined }))], '-',
          ['Copy', () => { board = cutOut(cur(), ids) }, false, 'Ctrl+C'], ['Duplicate', () => { const [q, i] = pasteInto(cur(), cutOut(cur(), ids), n.id); now(q); setSel(i) }, false, 'Ctrl+D'], ['Delete', () => { now(cutNodes(cur(), ids)); setSel([]) }, false, 'Del'], '-',
          ['Add outside node', () => act(addOutside(cur(), n.id)), false, 'Alt+O'], ['Make compound node', () => act(makeCompound(cur(), ids), 'These nodes have several ways in or out. Choose nodes in one line.'), false, 'Ctrl+G'], ...(n.k === 'comp' ? [['Open compound', () => { setTarget({ ...target, path: [...crumbs, n.id] }); setSel([]) }], ['Break compound apart', () => { now(breakCompound(cur(), n.id)); setSel([]) }]] : []),
          [n.sh ? 'Make it its own again' : 'Share with other clips', () => share(n.id)], ['Save as my effect…', () => saveMine(ids.length > 1 ? cutOut(cur(), ids) : { n: [full(ed.p(), n)], l: [] }, nodeName(n))], '-',
          [n.bm ? 'Remove bookmark' : 'Bookmark', () => each(() => ({ bm: !n.bm }))], { cols: (c: string) => each(() => ({ col: c || undefined })) }] as any
      })()} />}
    </div>
  )
}
const NodeBox = memo(function NodeBox({ n, on, main, thumb, pic, grab, pull, pick, open }: { n: GNode; on: boolean; main: boolean; thumb: boolean; pic: (c: HTMLCanvasElement | null) => void; grab: (e: React.PointerEvent, n: GNode) => void; pull: (e: React.PointerEvent, a: string) => void; pick: (e: React.PointerEvent, b: string, i: number) => void; open: () => void }) {
  const k = KIND[n.k], ins = k?.ins ?? 1, c = colOf(n)
  const marks = [n.kf && 'k', (n.win?.length || n.q) && 'm', n.mod && 'f', n.sh && 's'].filter(Boolean)
  return <div data-node={n.id} className={`ng-node ${on ? 'is-on' : ''} ${main ? 'is-main' : ''} ${n.off ? 'is-off' : ''}`} style={{ left: n.x, top: n.y, width: W, height: H, ['--c' as any]: c }} onPointerDown={(e) => grab(e, n)} onDoubleClick={(e) => { e.stopPropagation(); open() }} title={k?.desc}>
    <div className="ng-pic">{thumb && <canvas ref={pic} width={96} height={54} />}{!thumb && <span style={{ background: c }} />}</div>
    <div className="ng-name"><i style={{ background: c }} /><span>{nodeName(n)}</span>{n.bm && <Bookmark size={9} />}{n.sh && <Link2 size={9} />}{marks.includes('k') && <Diamond size={8} fill="currentColor" />}{marks.includes('m') && <Focus size={9} />}</div>
    {Array.from({ length: Math.min(ins, 8) }, (_, i) => <i key={i} className="ng-in" data-in={`${n.id}:${i}`} style={{ top: inY(n, i) }} title={k?.ports?.[i] || (ins > 1 ? `Input ${i + 1}` : 'Picture in')} onPointerDown={(e) => pick(e, n.id, i)} />)}
    <i className="ng-key" data-in={`${n.id}:9`} title="Key in: link a mask, a shape or another node's key" onPointerDown={(e) => pick(e, n.id, 9)} />
    <i className="ng-out" title="Pull to another node" onPointerDown={(e) => pull(e, n.id)} />
  </div>
})

/** Every tool, by typing or by group. */
export function AddMenu({ at, close, pick, extra = [] }: { at: { x: number; y: number }; close: () => void; pick: (k: string) => void; extra?: [string, () => void][] }) {
  const [q, setQ] = useState(''), ref = useRef<HTMLDivElement>(null), [i, setI] = useState(0)
  useEffect(() => { const f = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close() }; const h = setTimeout(() => addEventListener('pointerdown', f)); return () => { clearTimeout(h); removeEventListener('pointerdown', f) } }, [])
  const s = q.trim().toLowerCase(), list = KINDS.filter((k) => !['comp'].includes(k.id) && (!s || (k.name + ' ' + (k.words || '') + ' ' + k.desc).toLowerCase().includes(s))).sort((a, b) => +b.name.toLowerCase().startsWith(s) - +a.name.toLowerCase().startsWith(s))
  const ex = extra.filter(([l]) => !s || l.toLowerCase().includes(s))
  return <div ref={ref} className="ng-add" style={{ left: Math.max(6, Math.min(innerWidth - 286, at.x)), top: Math.max(6, Math.min(innerHeight - 380, at.y)) }} onPointerDown={(e) => e.stopPropagation()}>
    <input autoFocus placeholder="Type a tool name" value={q} onChange={(e) => { setQ(e.target.value); setI(0) }} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') close(); if (e.key === 'ArrowDown') { e.preventDefault(); setI((x) => Math.min(list.length - 1, x + 1)) } if (e.key === 'ArrowUp') { e.preventDefault(); setI((x) => Math.max(0, x - 1)) } if (e.key === 'Enter' && list[i]) pick(list[i].id) }} />
    <div className="ng-addl scroll-thin">
      {s ? list.map((k, j) => <button key={k.id} className={j === i ? 'is-on' : ''} onClick={() => pick(k.id)} title={k.desc}><i style={{ background: CAT_COL[k.cat] }} />{k.name}</button>)
        : CATS.map(([c, l]) => <div key={c}><h6>{l}</h6>{KINDS.filter((k) => k.cat === c && k.id !== 'comp').map((k) => <button key={k.id} onClick={() => pick(k.id)} title={k.desc}><i style={{ background: CAT_COL[c] }} />{k.name}</button>)}</div>)}
      {ex.length > 0 && <div><h6>Structure</h6>{ex.map(([l, f]) => <button key={l} onClick={() => { f(); close() }}><i style={{ background: CAT_COL.build }} />{l}</button>)}</div>}
      {s && !list.length && !ex.length && <p>No tool with that name.</p>}
    </div>
  </div>
}
const COLS = ['', '#d05c5c', '#d0853c', '#d6bd45', '#5aa86a', '#4a9fb8', '#6472d8', '#a765c4', '#c8c8c8']
type MI = [string, () => void, boolean?, string?] | '-' | { cols: (c: string) => void }
export function NodeMenu({ m, items, close }: { m: { x: number; y: number }; items: MI[]; close: () => void }) {
  const ref = useRef<HTMLDivElement>(null), [pos, setPos] = useState([m.x, m.y])
  useLayoutEffect(() => { const r = ref.current!.getBoundingClientRect(); setPos([Math.min(m.x, innerWidth - r.width - 6), Math.max(6, Math.min(m.y, innerHeight - r.height - 6))]) }, [])
  useEffect(() => { const f = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close() }; const k = (e: KeyboardEvent) => e.key === 'Escape' && close(); addEventListener('pointerdown', f, true); addEventListener('keydown', k); return () => { removeEventListener('pointerdown', f, true); removeEventListener('keydown', k) } }, [])
  return <div ref={ref} role="menu" className="nle-ctx" style={{ left: pos[0], top: pos[1] }}>{items.map((x, i) => x === '-' ? <hr key={i} /> : 'cols' in x ? <div key={i} className="ng-cols">{COLS.map((c) => <button key={c} aria-label={c ? `Color ${c}` : 'No color'} style={{ background: c || 'transparent' }} onClick={() => { x.cols(c); close() }} />)}</div>
    : <button key={i} role="menuitem" disabled={x[2]} onClick={() => { close(); x[1]() }}>{x[0]}{x[3] && <kbd>{x[3]}</kbd>}</button>)}</div>
}
// ── my own effects (macros), kept in this browser ──
/** `tr`: a transition of this many seconds, put over a cut. */
export type Mine = { name: string; g: Graph; tr?: number }
export const mine = (): Mine[] => { try { return JSON.parse(localStorage.getItem('studio.myfx') || '[]') } catch { return [] } }
export const keepMine = (l: Mine[]) => { localStorage.setItem('studio.myfx', JSON.stringify(l)); dispatchEvent(new Event('studio-myfx')) }
export async function saveMine(g: Graph, name = 'My effect') {
  const x = await askName('Name of your effect', name); if (!x) return
  keepMine([{ name: x, g }, ...mine().filter((m) => m.name !== x)].slice(0, 80)); toast(`Saved. “${x}” is under My effects.`)
}
export { label }
