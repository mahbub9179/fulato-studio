import { useLayoutEffect, useRef, useState } from 'react'
import { pathAt, posed, smoothPts, type GNode, type Win } from '../gfx/graph'
import type { Media, Project } from '../Editor'
import { full, getG, patchNode, setList, setVal, valueOf, type Ed, type Target } from './edit'
import { getView, setView, useView } from './view'
import { colorAt, picEl, shoot } from './frame'
import type { LiveOpts } from '../gfx/live'
import { dragging } from './parts'
import { camAt, project } from '../gfx/cam'

type M = { a: number; b: number; c: number; d: number; e: number; f: number }
/** Handles drawn over the viewer: windows, points, brush strokes and the color picker. An unseen <svg data-pic> inside the clip tells where the picture is, turned and scaled as it may be. */
export function OnPic({ p, t, dur, ed, optsOf, box, base }: { p: Project; media: Record<string, Media>; t: number; dur: number; ed: Ed; optsOf: () => LiveOpts | null; box: React.RefObject<HTMLElement | null>; base?: { pic: string; target: Target } }) {
  const v = useView(), svg = useRef<SVGSVGElement>(null), [m, setM] = useState<M | null>(null), [cursor, setCursor] = useState<[number, number] | null>(null), [drop, setDrop] = useState<string>('')
  const fps = (p as any).fps || 30, nv = v.node || (v.tool === 'pick' && base?.pic ? { pic: base.pic, id: '', m: 'out' as const, target: base.target } : undefined), g = nv ? getG(p, nv.target) : null, raw = g?.n.find((x) => x.id === nv!.id), n = (raw && full(p, raw)) as GNode  // the color picker also works before there is any node
  useLayoutEffect(() => {
    if (!v.tool || !nv) return setM(null)
    const pic = box.current?.querySelector<SVGSVGElement>(`svg[data-pic="${nv.pic}"]`), me = svg.current; if (!pic || !me) return setM(null)
    const q = pic.getScreenCTM(), o = me.getBoundingClientRect(), r = pic.clientWidth || 1, h = pic.clientHeight || 1; if (!q) return setM(null)
    const x = { a: q.a * r, b: q.b * r, c: q.c * h, d: q.d * h, e: q.e - o.left, f: q.f - o.top }
    setM((k) => (k && (Object.keys(x) as (keyof M)[]).every((i) => Math.abs(k[i] - x[i]) < 0.01) ? k : x))
  })
  if (!v.tool || !nv || (!n && v.tool !== 'pick')) return null
  const S = (x: number, y: number): [number, number] => (m ? [m.a * x + m.c * y + m.e, m.b * x + m.d * y + m.f] : [0, 0])
  const P = (e: { clientX: number; clientY: number }): [number, number] => { if (!m) return [0, 0]; const o = svg.current!.getBoundingClientRect(), X = e.clientX - o.left - m.e, Y = e.clientY - o.top - m.f, k = m.a * m.d - m.b * m.c || 1; return [(m.d * X - m.c * Y) / k, (-m.b * X + m.a * Y) / k] }
  const ar = m ? Math.hypot(m.a, m.b) / Math.max(1, Math.hypot(m.c, m.d)) : p.w / p.h, tall = m ? Math.hypot(m.c, m.d) : 1
  const put = (c: Partial<GNode>) => ed.live(patchNode(ed.p(), nv.target, nv.id, c)), cur = () => full(ed.p(), getG(ed.p(), nv.target).n.find((x) => x.id === nv.id)!)
  const poly = (l: number[][], close = true) => l.map((q, i) => (i ? 'L' : 'M') + S(q[0], q[1]).map((z) => z.toFixed(1)).join(',')).join('') + (close ? 'Z' : '')
  const drag = (e: React.PointerEvent, f: (at: [number, number], from: [number, number], m: PointerEvent) => void) => { e.stopPropagation(); e.preventDefault(); const a = P(e); let mv = false; dragging((x) => { mv = true; f(P(x), a, x) }, () => mv && ed.done()) }
  const dot = (key: string, q: [number, number], f: (at: [number, number], from: [number, number], m: PointerEvent) => void, cls = '', dbl?: () => void) => { const [x, y] = S(...q); return <circle key={key} cx={x} cy={y} r={5.5} className={`op-dot ${cls}`} onPointerDown={(e) => drag(e, f)} onDoubleClick={(e) => { e.stopPropagation(); dbl?.() }} /> }
  let body: React.ReactNode = null, down: ((e: React.PointerEvent) => void) | undefined, hint = ''

  if (v.tool === 'win' && n.win?.length) {
    const draw = (w: Win, i: number, on: boolean) => {
      const val = (k: string) => valueOf(n, `w${i}.${k}`, t) as number, [dx, dy, sc, rot] = pathAt(w.path, t), X = val('x') + dx, Y = val('y') + dy, W = val('w') * sc, H = val('h') * sc, R = ((val('r') + rot) * Math.PI) / 180, soft = val('soft') || 0
      // window units (picture heights, unturned) to shares of the frame, and back
      const O = (a: number, b: number): [number, number] => [X + (a * Math.cos(R) - b * Math.sin(R)) / ar, Y + a * Math.sin(R) + b * Math.cos(R)]
      const I = ([x, y]: [number, number]): [number, number] => { const a = (x - X) * ar, b = y - Y; return [a * Math.cos(R) + b * Math.sin(R), -a * Math.sin(R) + b * Math.cos(R)] }
      const ring = (k: number) => w.t === 'circle' ? Array.from({ length: 48 }, (_, j) => O((W / 2 + k) * Math.cos(j * 0.1309), (H / 2 + k) * Math.sin(j * 0.1309))) : [O(-W / 2 - k, -H / 2 - k), O(W / 2 + k, -H / 2 - k), O(W / 2 + k, H / 2 + k), O(-W / 2 - k, H / 2 + k)]
      const setK = (o: Record<string, number>) => { let q = cur(); for (const [k, x] of Object.entries(o)) q = { ...q, ...setVal(q, `w${i}.${k}`, x, t, fps) }; put({ win: q.win, kf: q.kf }) }
      const setPts = (pts: number[][]) => put({ win: cur().win!.map((q, j) => (j === i ? { ...q, pts: pts as [number, number][] } : q)) })
      const move = (e: React.PointerEvent) => { setView({ win: i }); const x0 = val('x'), y0 = val('y'); drag(e, (a, b) => setK({ x: x0 + a[0] - b[0], y: y0 + a[1] - b[1] })) }
      const turn = dot('r', O(0, (w.t === 'poly' || w.t === 'curve' ? Math.max(0.1, ...(w.pts || []).map((q) => -q[1] * H)) : w.t === 'grad' ? 0.18 : H / 2) * -1 - 0.07), (a, _b, x) => { let d = (Math.atan2(a[1] - Y, (a[0] - X) * ar) * 180) / Math.PI + 90 - rot; if (x.shiftKey) d = Math.round(d / 15) * 15; setK({ r: ((d + 540) % 360) - 180 }) }, 'is-turn')
      if (w.t === 'grad') { const a = O(-3, 0), b = O(3, 0), c = O(-3, soft), d = O(3, soft), c2 = O(-3, -soft), d2 = O(3, -soft); return <g key={i} className={on ? 'op-on' : 'op-off'}><path d={poly([a, b], false)} className="op-line" /><path d={poly([c, d], false)} className="op-soft" /><path d={poly([c2, d2], false)} className="op-soft" />{on && <>{turn}{dot('c', [X, Y], (q, f) => setK({ x: val('x') + q[0] - f[0], y: val('y') + q[1] - f[1] }), 'is-mid')}{dot('s', O(0, soft), (q) => setK({ soft: Math.max(0.002, Math.min(1, Math.abs(I(q)[1]))) }), 'is-soft')}</>}</g> }
      if (w.t === 'poly' || w.t === 'curve') {
        const pts = w.pts || [], at = pts.map((q) => O(q[0] * W, q[1] * H)), line = (w.t === 'curve' ? smoothPts(pts as [number, number][]) : pts).map((q) => O(q[0] * W, q[1] * H))
        return <g key={i} className={on ? 'op-on' : 'op-off'}>{at.length > 1 && <path d={poly(line, at.length > 2)} className="op-line is-fill" onPointerDown={at.length > 2 ? move : undefined} />}
          {on && at.length > 2 && turn}{on && at.map((q, j) => dot('p' + j, q, (a) => { const z = I(a); setPts((cur().win![i].pts || []).map((o, k) => (k === j ? [z[0] / W, z[1] / H] : o))) }, '', () => { setPts(pts.filter((_, k) => k !== j)); ed.done() }))}
          {on && at.length > 2 && at.map((q, j) => { const z = at[(j + 1) % at.length], a = S((q[0] + z[0]) / 2, (q[1] + z[1]) / 2); return <circle key={'m' + j} cx={a[0]} cy={a[1]} r={3.5} className="op-add" onPointerDown={(e) => { const k = I([(q[0] + z[0]) / 2, (q[1] + z[1]) / 2]), next = [...pts.slice(0, j + 1), [k[0] / W, k[1] / H], ...pts.slice(j + 1)]; setPts(next); drag(e, (a2) => { const y = I(a2); setPts(next.map((o, u) => (u === j + 1 ? [y[0] / W, y[1] / H] : o))) }) }} /> })}</g>
      }
      const side = (k: string, a: number, b: number) => dot(k, O((a * W) / 2, (b * H) / 2), (q, _f, x) => { const z = I(q), o: Record<string, number> = {}; if (a) o.w = Math.max(0.01, (Math.abs(z[0]) * 2) / sc); if (b) o.h = Math.max(0.01, (Math.abs(z[1]) * 2) / sc); if (a && b && !x.shiftKey) { const f = Math.max((o.w * sc) / W, (o.h * sc) / H); o.w = (W * f) / sc; o.h = (H * f) / sc } setK(o) })
      return <g key={i} className={on ? 'op-on' : 'op-off'}><path d={poly(ring(0))} className="op-line is-fill" onPointerDown={move} />{soft > 0.004 && <path d={poly(ring(soft))} className="op-soft" />}
        {on && <>{turn}{[[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [1, 0], [0, 1], [-1, 0]].map(([a, b]) => side(`${a}${b}`, a, b))}{dot('s', O(W / 2 + soft, 0), (q) => setK({ soft: Math.max(0, Math.min(1, Math.abs(I(q)[0]) - W / 2)) }), 'is-soft')}</>}</g>
    }
    const i = Math.min(v.win ?? 0, n.win.length - 1), w = n.win[i]
    body = n.win.map((x, j) => (x.off ? null : draw(x, j, j === i)))
    if ((w.t === 'poly' || w.t === 'curve') && (w.pts?.length || 0) < 3) { hint = 'Click around the area to draw it'; down = (e) => { const a = P(e), W = valueOf(n, `w${i}.w`, t), H = valueOf(n, `w${i}.h`, t); put({ win: cur().win!.map((q, j) => (j === i ? { ...q, pts: [...(q.pts || []), [((a[0] - q.x) * ar) / W, (a[1] - q.y) / H]] } : q)) }); ed.done() } }
    else if (w.t === 'poly' || w.t === 'curve') down = (e) => { if (!e.ctrlKey) return; const a = P(e), W = valueOf(n, `w${i}.w`, t), H = valueOf(n, `w${i}.h`, t); put({ win: cur().win!.map((q, j) => (j === i ? { ...q, pts: [...(q.pts || []), [((a[0] - q.x) * ar) / W, (a[1] - q.y) / H]] } : q)) }); ed.done() }
  } else if (v.tool === 'point' && v.param) {
    const k = v.param, x = valueOf(n, `${k}.0`, t), y = valueOf(n, `${k}.1`, t), [a, b] = S(x, y)
    body = <g className="op-on"><path d={`M${a - 14},${b}H${a + 14}M${a},${b - 14}V${b + 14}`} className="op-line" />{dot('pt', [x, y], (q) => { const o = cur(); put(setList(o, k, q, t, fps)) }, 'is-mid')}</g>
    down = (e) => { const q = P(e); put(setList(cur(), k, q, t, fps)); ed.done() }
  } else if (v.tool === 'pts') {
    const warp = n.k === 'warpg', pts: number[][] = warp ? posed(n.p, t) : n.p.pts || []
    /** Pins with poses: dragging one changes the pose of this moment, or makes one. */
    const set = (l: number[][]) => {
      const p0 = cur().p, po = (p0.po || []) as { t: number; q: number[][] }[]; if (!warp || !po.length) return put({ p: { ...p0, pts: l } })
      const old = p0.pts || [], base = l.map((q, i) => { const o = old[l.length < old.length ? old.findIndex((x: number[]) => (x[2] ?? x[0]) === q[2] && (x[3] ?? x[1]) === q[3]) : i]; return o || [q[2], q[3], q[2], q[3]] }), keep = l.length < old.length ? old.map((x: number[], i: number) => [x, i] as const).filter(([x]: any) => l.some((q) => q[2] === (x[2] ?? x[0]) && q[3] === (x[3] ?? x[1]))).map(([, i]: any) => i as number) : null
      const l2 = po.map((x) => ({ ...x, q: keep ? keep.map((i: number) => x.q[i] || [old[i][0], old[i][1]]) : x.q })), at = +t.toFixed(3), q = l.map((x) => [+x[0].toFixed(4), +x[1].toFixed(4)])
      put({ p: { ...p0, pts: base, po: keep ? l2 : [...l2.filter((x) => Math.abs(x.t - at) > 0.5 / fps), { t: at, q }].sort((a, b) => a.t - b.t).slice(0, 200) } })
    }
    const line = n.k === 'poly' ? (n.p.cv ? smoothPts(pts as [number, number][]) : pts) : []
    body = <g className="op-on">{line.length > 1 && <path d={poly(line, pts.length > 2)} className="op-line is-fill" />}{warp && pts.map((q, i) => { const a = S(q[0], q[1]), b = S(q[2] ?? q[0], q[3] ?? q[1]); return <line key={'l' + i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} className="op-soft" /> })}
      {pts.map((q, i) => dot('q' + i, [q[0], q[1]], (a) => set((warp ? posed(cur().p, t) : cur().p.pts || []).map((o: number[], j: number) => (j === i ? (warp ? [a[0], a[1], o[2] ?? o[0], o[3] ?? o[1]] : a) : o))), '', () => { set(pts.filter((_, j) => j !== i)); ed.done() }))}</g>
    down = (e) => { if (pts.length >= (n.k === 'poly' ? 64 : 16)) return; const a = P(e), next = [...pts, warp ? [a[0], a[1], a[0], a[1]] : a]; set(next); if (warp) drag(e, (b) => set(next.map((o, j) => (j === next.length - 1 ? [b[0], b[1], o[2], o[3]] : o)))); else ed.done() }
    hint = pts.length ? '' : 'Click on the picture'
  } else if (v.tool === 'anchor') {
    const c = camAt(n.p.cam, t), dots: number[][] = n.p.dots || [], fov = valueOf(n, 'fov', t), on = c ? dots.flatMap((d) => { const q = project(c, fov, ar, d); return q && q[0] > 0 && q[0] < 1 && q[1] > 0 && q[1] < 1 ? [{ d, q }] : [] }) : []
    body = <g>{on.map(({ d, q }, i) => { const a = S(q[0], q[1]); return <circle key={i} cx={a[0]} cy={a[1]} r={5} className="op-dot3" onPointerDown={(e) => { e.stopPropagation(); put({ p: { ...cur().p, ob: (cur().p.ob || []).map((o: any) => (o.id === v.obj ? { ...o, x: d[0], y: d[1], z: d[2] } : o)) } }); ed.done() }} /> })}</g>
    hint = 'Click a point: the chosen object goes there'
  } else if (v.tool === 'paint' && v.brush) {
    const b = v.brush, c = cursor && S(...cursor)
    body = <>{c && <circle cx={c[0]} cy={c[1]} r={Math.max(1.5, (b.s * tall) / 2)} className="op-brush" />}{c && b.m === 'clone' && b.dx !== undefined && (() => { const q = S(cursor![0] + b.dx!, cursor![1] + b.dy!); return <path d={`M${q[0] - 7},${q[1]}H${q[0] + 7}M${q[0]},${q[1] - 7}V${q[1] + 7}`} className="op-line" /> })()}</>
    down = (e) => {
      const a = P(e)
      if (b.m === 'clone' && (e.altKey || (b.dx === undefined && !cloneFrom))) { setView({ brush: { ...b, dx: undefined } }); cloneFrom = a; return }
      let q = b; if (b.m === 'clone' && cloneFrom) { q = { ...b, dx: cloneFrom[0] - a[0], dy: cloneFrom[1] - a[1] }; cloneFrom = null; setView({ brush: q }) }
      const pen = e.pointerType === 'pen' && q.pr !== 'off', prs = (x: any) => (pen ? [+Math.max(0.02, Math.min(1, x.pressure * 1.25)).toFixed(2)] : []), pts: number[][] = [[...a.map((z) => +z.toFixed(4)), ...prs(e)]], base = cur().p.st || [], st = { ...(pen ? { pr: q.pr || 'size' } : {}), m: q.m, s: +q.s.toFixed(4), op: q.op, soft: q.soft, ...(q.m === 'paint' ? { c: q.c } : {}), ...(q.m === 'blur' ? { str: q.str } : {}), ...(q.m === 'clone' ? { dx: q.dx, dy: q.dy } : {}), ...(q.whole ? {} : { a: +t.toFixed(3), b: +(t + 1 / fps).toFixed(3) }) }
      const show = () => put({ p: { ...cur().p, st: [...base, { ...st, pts: [...pts] }] } }); show()
      dragging((x) => { const z = P(x), l = pts[pts.length - 1]; setCursor(z); if (Math.hypot(z[0] - l[0], z[1] - l[1]) < 0.003 || pts.length > 1500) return; pts.push([...z.map((u) => +u.toFixed(4)), ...prs(x)]); show() }, () => ed.done())
    }
    hint = b.m === 'clone' && b.dx === undefined ? (cloneFrom ? 'Now paint where it should appear' : 'Click the place to copy from') : ''
  } else if (v.tool === 'pick') {
    const c = cursor && S(...cursor)
    const read = async (q: [number, number]) => { const o = optsOf(), e = g!.l.find((l) => l.b === (n?.id || 'out') && l.i === 0)?.a; if (!o) return null; const cv = await shoot(nv.pic, e && e !== 'in' ? o : { ...o, steps: [] }, 480, ar, e && e !== 'in' ? { view: { id: e, m: 'out' } } : {}); return cv && colorAt(cv, Math.max(0, Math.min(1, q[0])), Math.max(0, Math.min(1, q[1]))) }
    body = c && <g><circle cx={c[0]} cy={c[1]} r={13} fill="none" stroke={drop || '#fff'} strokeWidth={5} /><circle cx={c[0]} cy={c[1]} r={16} className="op-brush" /></g>
    down = (e) => { const add = e.shiftKey ? 'add' : e.altKey ? 'sub' : 'set', q = P(e), ex = getView().picked; void read(q).then((k) => { if (k) { setDrop(`rgb(${k.map((z) => Math.round(z * 255)).join(',')})`); ex?.(k, add, q) } }) }
  }
  return <svg ref={svg} className="op" style={{ cursor: v.tool === 'paint' ? 'none' : v.tool === 'pick' || down ? 'crosshair' : 'default', pointerEvents: 'all' }} onPointerDown={(e) => { e.stopPropagation(); if (e.button === 0) down?.(e) }} onPointerMove={(e) => (v.tool === 'paint' || v.tool === 'pick') && setCursor(P(e))} onPointerLeave={() => setCursor(null)} data-dur={dur}>
    {m && body}{hint && <text x="50%" y={22} textAnchor="middle" className="op-hint">{hint}</text>}</svg>
}
let cloneFrom: [number, number] | null = null
export const hasPic = (id: string) => !!picEl(id)
