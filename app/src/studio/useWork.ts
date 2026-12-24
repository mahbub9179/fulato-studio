import { useEffect, useMemo, useRef, useState } from 'react'
import { clipLen, clipOpts, ovlOpts, starts, total } from '../Editor'
import type { GNode } from '../gfx/graph'
import { full, getG, patchNode, type Ed, type Target } from './edit'
import { getView, setView } from './view'
import type { Host } from './host'
import type { Work } from './work'

/** The graph being worked on: of the clip under the playhead (or the chosen overlay or adjustment layer), its group, or the whole film. */
export function useWork(h: Host): Work & { scope: string; setScope: (s: 'own' | 'pre' | 'post' | 'tl') => void } {
  const { p, t } = h, [scope, setScope] = useState<'own' | 'pre' | 'post' | 'tl'>('own'), [path, setPath] = useState<{ k: string; l: string[] }>({ k: '', l: [] }), [picked, setPicked] = useState<{ k: string; ids: string[] }>({ k: '', ids: [] })
  const st = starts(p), i = p.clips.findIndex((c, j) => t >= st[j] - 1e-4 && t < st[j] + clipLen(c) - 1e-4), ci = i < 0 && p.clips.length ? (t >= st[st.length - 1] ? p.clips.length - 1 : 0) : i, clip = p.clips[ci], cs = st[ci] || 0
  const ovl = h.sel?.kind === 'overlay' ? p.overlays.find((o) => o.id === h.sel!.id) : undefined, adj = h.sel?.kind === 'adjust' ? p.adjust?.find((o) => o.id === h.sel!.id) : undefined
  const sc = (scope === 'pre' || scope === 'post') && !clip?.grp ? 'own' : scope
  const root: Target = sc === 'tl' ? { s: 'tl', id: '' } : sc !== 'own' ? { s: sc, id: clip!.grp! } : ovl ? { s: 'ovl', id: ovl.id } : adj ? { s: 'adj', id: adj.id } : { s: 'clip', id: clip?.id || '' }
  const rk = root.s + root.id, target: Target = path.k === rk && path.l.length ? { ...root, path: path.l } : root, key = rk + (target.path || []).join('/'), g = getG(p, target)
  const ids = picked.k === key ? picked.ids.filter((x) => g.n.some((n) => n.id === x)) : [], last = g.l.find((e) => e.b === 'out')?.a, sel = picked.k === key ? ids : last && last !== 'in' && g.n.some((n) => n.id === last) ? [last] : []
  const raw = sel.length ? g.n.find((n) => n.id === sel[sel.length - 1]) : undefined, node = raw && full(p, raw)
  const start = ovl && sc === 'own' ? ovl.start : adj && sc === 'own' ? adj.start : sc === 'tl' ? 0 : cs, dur = ovl && sc === 'own' ? ovl.dur : adj && sc === 'own' ? adj.dur : sc === 'tl' ? total(p) : clip ? clipLen(clip) : 1
  const before = useRef<any>(null), H = useRef(h); H.current = h
  const ed: Ed = useMemo(() => ({
    p: () => H.current.pRef.current!,
    live: (q) => { before.current ||= H.current.pRef.current; H.current.pRef.current = q; H.current.setP(q) },
    done: () => { const b = before.current; if (!b) return; before.current = null; const q = H.current.pRef.current!; if (q !== b) H.current.commit(q, b) },
    now: (q) => { const b = before.current || H.current.pRef.current; before.current = null; H.current.pRef.current = q; H.current.commit(q, b) },
  }), [])
  const pic = ovl && sc === 'own' ? ovl.id : clip?.id || ''
  useEffect(() => { const v = getView().node; if (node && pic) { if (v?.id !== node.id || v.pic !== pic || JSON.stringify(v.target) !== JSON.stringify(target)) setView({ node: { pic, id: node.id, m: v?.m || 'out', target } }) } else if (v) setView({ node: undefined, tool: '' }) }, [node?.id, pic, key])
  useEffect(() => () => setView({ node: undefined, tool: '', wipe: null }), [])
  const optsOf = () => { const q = H.current; const P = q.pRef.current!; if (ovl && sc === 'own') { const o = P.overlays.find((x) => x.id === ovl.id); return o ? ovlOpts(P, q.media, o, q.tRef.current, false) : null } const c = P.clips.find((x) => x.id === clip?.id); return c ? clipOpts(P, q.media, c, cs, q.tRef.current, false) : null }
  const m = ovl && h.media[ovl.media]
  return {
    ed, p, media: h.media, setMedia: h.setMedia as any, t, local: Math.max(0, Math.min(dur, t - start)), dur, fps: (p as any).fps || 30, target,
    setTarget: (x) => { setScope(x.s === 'pre' || x.s === 'post' || x.s === 'tl' ? x.s : 'own'); setPath({ k: x.s + x.id, l: x.path || [] }) },
    g, sel, setSel: (l) => setPicked({ k: key, ids: l }), node,
    live: (c: Partial<GNode>) => { if (node) ed.live(patchNode(ed.p(), target, node.id, c)) }, now: (c: Partial<GNode>) => { if (node) ed.now(patchNode(ed.p(), target, node.id, c)) },
    pic, clip, start, optsOf, aspect: ovl && sc === 'own' && m ? (m.w || 16) / (m.h || 9) : p.w / p.h, seek: h.seek, playing: h.playing, setSelItem: h.setSel, selItem: h.sel, mob: h.mob,
    scope: sc, setScope: (s) => { setScope(s); setPath({ k: '', l: [] }) },
  }
}
