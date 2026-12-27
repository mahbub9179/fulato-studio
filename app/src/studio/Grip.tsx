/** A layer inside a scene, held in the viewer: drag it, pull a corner, turn it. What was done is written into the page of the scene. */
import { Code2, RotateCcw, Undo2 } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { api, post, toast } from '../api'
import type { SceneLayer } from '../edit/Layers'
import { asked, framesOf, noteScene, openCode, setMark, useMark } from './scenes'

type Put = { x: number; y: number; scale: number; rotate: number; inline?: boolean }
type Told = { fulato: string; path: string; box?: number[]; was?: Put; now?: Put; why?: string }
type M = { a: number; b: number; c: number; d: number; e: number; f: number }
const past: { scene: string; layer: string; was: Put }[] = []
const spotOf = (scene: string, root: ParentNode = document) => root.querySelector<SVGSVGElement>(`svg[data-spot="${scene}"]`)
const flat = (l: SceneLayer[]): SceneLayer[] => l.flatMap((x) => [...flat(x.layers || []), x])  // what lies inside comes before the group around it

/** Double-click in the viewer: the layer of the topmost scene that lies there. */
export async function pickLayer(stage: HTMLElement, X: number, Y: number): Promise<boolean> {
  const spots = [...stage.querySelectorAll<SVGSVGElement>('svg[data-spot]')].reverse().sort((a, b) => +(b.dataset.over || 0) - +(a.dataset.over || 0))
  for (const s of spots) {
    const m = s.getScreenCTM(), sid = s.dataset.spot!, W = s.viewBox.baseVal.width, H = s.viewBox.baseVal.height
    if (!m) continue
    const q = new DOMPoint(X, Y).matrixTransform(m.inverse())
    if (q.x < 0 || q.y < 0 || q.x > W || q.y > H) continue
    try {
      const l = flat((await api<{ layers: SceneLayer[] }>(`/api/scenes/${sid}/layers`)).layers).filter((x) => !x.off && x.kind !== 'sound'), own = (x: SceneLayer) => x.id.replace(/@\d+$/, '')
      const got = await asked<{ path: string; t: number }>(sid, { hit: [q.x, q.y], among: [...new Set(l.map(own))] }, 'hit'), same = l.filter((y) => own(y) === got?.path), x = same.find((y) => got!.t >= y.from - 0.02 && got!.t < y.to) || same[0]
      if (x) { setMark({ scene: sid, box: x.box || [0, 0, 0, 0], layer: x }); if (!x.sure) toast('This one comes and goes with its code, so it is moved there. Open the code to move it.', false); return true }
    } catch (e: any) { toast(String(e.message || e), false); return false }
  }
  return false
}

export function Grip({ stage }: { stage: React.RefObject<HTMLElement | null> }) {
  const mark = useMark(), svg = useRef<SVGSVGElement>(null), hold = useRef<SVGPathElement>(null), sid = mark?.scene || '', x = mark?.layer, free = !!x?.sure && x.kind !== 'sound', url = framesOf(sid)?.url || ''
  const [box, setBox] = useState<number[] | null>(null), [m, setM] = useState<M | null>(null), [line, setLine] = useState<[boolean, boolean]>([false, false]), [busy, setBusy] = useState(false), still = useRef<((v: Told) => void) | null>(null)
  useEffect(() => { setBox(null) }, [sid, x?.id])
  useEffect(() => {  // the page of the scene says where the layer is, at every moment
    if (!url || !x || !free) return
    const f = framesOf(sid)!, h = (e: MessageEvent) => {
      const v = e.data as Told; if (e.source !== f.win || v?.path !== x.id) return
      if (v.fulato === 'box') setBox(v.box || null)
      if (v.fulato === 'no') { still.current = null; toast('This one gets its place from its own code. Open the code to move it.', false) }
      if (v.fulato === 'put') { still.current?.(v); still.current = null }
    }
    addEventListener('message', h); f.win.postMessage({ sel: x.id }, f.origin)
    return () => { removeEventListener('message', h); f.win.postMessage({ sel: '' }, f.origin) }
  }, [url, sid, x?.id, free])
  useEffect(() => { if (!sid) return; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setMark(null) }; addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [sid])
  const place = (now = false) => {
    const s = sid && stage.current ? spotOf(sid, stage.current) : null, q = s?.getScreenCTM(), o = svg.current?.getBoundingClientRect()
    if (!q || !o) { if (m) setM(null); return }
    const n = { a: q.a, b: q.b, c: q.c, d: q.d, e: q.e - o.left, f: q.f - o.top }
    if (!m || (Object.keys(n) as (keyof M)[]).some((i) => Math.abs(m[i] - n[i]) > 0.01)) { if (now) flushSync(() => setM(n)); else setM(n) }
  }, follow = useRef(place)
  useLayoutEffect(() => { follow.current = place; place() })
  useEffect(() => {  // the picture can move without anything here being drawn anew, such as when a panel beside it gets wider
    if (!x) return
    let h = requestAnimationFrame(function on() { follow.current(true); h = requestAnimationFrame(on) })
    return () => cancelAnimationFrame(h)
  }, [x?.id, sid])
  const of = Object.assign({ w: 1, h: 1 }, stageSize(sid, stage.current))
  if (!mark) return null
  const b = box || (mark.box[2] ? [mark.box[0] * of.w, mark.box[1] * of.h, mark.box[2] * of.w, mark.box[3] * of.h] : null)
  const S = (X: number, Y: number): [number, number] => (m ? [m.a * X + m.c * Y + m.e, m.b * X + m.d * Y + m.f] : [0, 0])
  const P = (e: { clientX: number; clientY: number }): [number, number] => { if (!m) return [0, 0]; const o = svg.current!.getBoundingClientRect(), X = e.clientX - o.left - m.e, Y = e.clientY - o.top - m.f, k = m.a * m.d - m.b * m.c || 1; return [(m.d * X - m.c * Y) / k, (-m.b * X + m.a * Y) / k] }
  const tell = (v: object) => { const f = framesOf(sid); f?.win.postMessage({ path: x?.id, ...v }, f.origin) }
  const write = async (put: Put | null, was?: Put, at?: number[]) => {
    setBusy(true)
    try {
      await post(`/api/scenes/${sid}/layers`, { layer: x!.id, move: put, ...(at ? { box: [at[0] / of.w, at[1] / of.h, at[2] / of.w, at[3] / of.h] } : {}) })
      if (was) past.push({ scene: sid, layer: x!.id, was })
      noteScene(sid)
    } catch (e: any) { tell({ grab: 1 }); tell({ move: [0, 0, 1, 0] }); toast(String(e.message || e), false) } finally { setBusy(false) }
  }
  const done = () => { still.current = (v) => { const a = v.was!, n = v.now!; if (a.x !== n.x || a.y !== n.y || a.scale !== n.scale || a.rotate !== n.rotate) void write(n, a, v.box) }; tell({ drop: 1 }) }
  const drag = (e: React.PointerEvent, how: 'move' | 'size' | 'turn') => {
    e.stopPropagation(); e.preventDefault(); hold.current?.focus()
    if (e.button || !free || !b || !framesOf(sid)) return
    const from = P(e), c = [b[0] + b[2] / 2, b[1] + b[3] / 2], far = Math.max(1, Math.hypot(from[0] - c[0], from[1] - c[1])), a0 = Math.atan2(from[1] - c[1], from[0] - c[0]), near = 6 / Math.max(0.01, Math.hypot(m!.a, m!.b)); let on = false
    const mv = (v: PointerEvent) => {
      const q = P(v); if (!on && Math.hypot(v.clientX - e.clientX, v.clientY - e.clientY) < 3) return
      if (!on) { on = true; tell({ grab: 1 }) }
      if (how === 'move') {
        let dx = q[0] - from[0], dy = q[1] - from[1]
        if (v.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0 }
        const sx = !v.ctrlKey && Math.abs(c[0] + dx - of.w / 2) < near, sy = !v.ctrlKey && Math.abs(c[1] + dy - of.h / 2) < near
        if (sx) dx = of.w / 2 - c[0]
        if (sy) dy = of.h / 2 - c[1]
        setLine([sx, sy]); tell({ move: [dx, dy, 1, 0] })
      } else if (how === 'size') tell({ move: [0, 0, Math.max(0.05, Math.hypot(q[0] - c[0], q[1] - c[1]) / far), 0] })
      else { let r = ((Math.atan2(q[1] - c[1], q[0] - c[0]) - a0) * 180) / Math.PI; r = ((r + 540) % 360) - 180; if (v.shiftKey) r = Math.round(r / 15) * 15; tell({ move: [0, 0, 1, r] }) }
    }
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); setLine([false, false]); if (on) done() }
    addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up)
  }
  const back = () => { const i = past.map((q) => q.scene + q.layer).lastIndexOf(sid + x?.id); if (i >= 0) void write(past.splice(i, 1)[0].was) }
  const key = (e: React.KeyboardEvent) => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], z = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z'
    if (e.key === 'Escape') return
    if (!d && !(z && canBack)) return
    e.preventDefault(); e.stopPropagation()
    if (z) return back()
    if (!free || busy) return
    const n = e.shiftKey ? 10 : 1; tell({ grab: 1 }); tell({ move: [d![0] * n, d![1] * n, 1, 0] }); done()
  }
  const canBack = past.some((q) => q.scene === sid && q.layer === x?.id), k4 = b && [S(b[0], b[1]), S(b[0] + b[2], b[1]), S(b[0] + b[2], b[1] + b[3]), S(b[0], b[1] + b[3])]
  const ready = free && !!framesOf(sid) && !!box, mid = k4 && [(k4[0][0] + k4[1][0]) / 2, (k4[0][1] + k4[1][1]) / 2], up = k4 && (() => { const v = [k4[0][0] - k4[3][0], k4[0][1] - k4[3][1]], n = Math.hypot(v[0], v[1]) || 1; return [mid![0] + (v[0] / n) * 24, mid![1] + (v[1] / n) * 24] })()
  const low = k4 ? Math.max(...k4.map((q) => q[1])) : 0, cx = k4 ? k4.reduce((n, q) => n + q[0], 0) / 4 : 0, path = k4?.map((q, i) => (i ? 'L' : 'M') + q.map((z) => z.toFixed(1)).join(',')).join('') + 'Z'
  const wide = svg.current?.clientWidth || 0, tall = svg.current?.clientHeight || 0
  return <><svg ref={svg} className="gr" data-grip={ready || undefined}>
    {m && line[0] && <line className="gr-g" x1={S(of.w / 2, 0)[0]} y1={S(of.w / 2, 0)[1]} x2={S(of.w / 2, of.h)[0]} y2={S(of.w / 2, of.h)[1]} />}
    {m && line[1] && <line className="gr-g" x1={S(0, of.h / 2)[0]} y1={S(0, of.h / 2)[1]} x2={S(of.w, of.h / 2)[0]} y2={S(of.w, of.h / 2)[1]} />}
    {m && k4 && <path ref={hold} d={path} className="gr-b" data-free={ready || undefined} tabIndex={ready ? 0 : -1} role="group" aria-label={`${x?.name || 'Layer'}: arrow keys move it`} onPointerDown={(e) => drag(e, 'move')} onKeyDown={key} />}
    {m && ready && k4 && up && <><line className="gr-s" x1={mid![0]} y1={mid![1]} x2={up[0]} y2={up[1]} /><circle className="gr-t" cx={up[0]} cy={up[1]} r={6} onPointerDown={(e) => drag(e, 'turn')}><title>Turn. With Shift in steps of 15°</title></circle>
      {k4.map((q, i) => <rect key={i} className="gr-c" data-i={i % 2} x={q[0] - 5} y={q[1] - 5} width={10} height={10} rx={2} onPointerDown={(e) => drag(e, 'size')}><title>Size</title></rect>)}</>}
  </svg>
    {m && k4 && (ready || (!!x && !x.sure && !!x.file)) && <div className="gr-bar" style={{ left: Math.max(70, Math.min(wide - 70, cx)), top: Math.min(tall - 34, low + 12) }} onPointerDown={(e) => e.stopPropagation()}>
      {ready && <><button className="nle-icon" disabled={!canBack || busy} aria-label="Take the last move back" title="Take the last move back (Ctrl+Z)" onClick={back}><Undo2 size={14} /></button>
      <button className="nle-icon" disabled={busy} aria-label="Back to its own place" title="Back to its own place" onClick={() => { still.current = (v) => void write(null, v.was, undefined); tell({ grab: 1 }); tell({ drop: 1 }) }}><RotateCcw size={14} /></button></>}
      {x?.file && <button className="nle-icon" aria-label="Its code" title="Its code" onClick={() => openCode(sid, x.file, x.line)}><Code2 size={14} /></button>}
    </div>}</>
}
const stageSize = (sid: string, root: HTMLElement | null) => { const s = sid && root ? spotOf(sid, root)?.viewBox.baseVal : null; return s ? { w: s.width, h: s.height } : {} }
