import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Camera, Download, FilePlus2, FileUp, Images, Layers, Loader2, Trash2 } from 'lucide-react'
import { api, isStandaloneConn, toast, useStore } from '../api'
import { clipLen, clipOpts, starts } from '../Editor'
import { Slider } from '../ui'
import { emptyGraph, freshIds, type Graph } from '../gfx/graph'
import { addNode, getG, pasteInto, setG } from './edit'
import { LutGrid, type Lut } from './lutpics'
import { ask } from '../ConfirmDialog'
import { useBus } from './menu/bus'
import { loadLive, shoot, still } from './frame'
import { dropShelf, shelf, shelfUrl, toShelf, type ShelfItem } from './shelf'
import { setView, useView } from './view'
import type { Host } from './host'
import type { Work } from './work'

export const freshCopy = (g: Graph): Graph => freshIds(JSON.parse(JSON.stringify(g))) as Graph
/** The versions of a clip with the open one brought up to date. */
export const keepVers = (c: any): { id: string; name: string; look?: any; gfx?: Graph }[] => { const vs = c.vers || [], cur = c.ver || vs[0]?.id; return vs.length ? vs.map((v: any) => (v.id === cur ? { ...v, look: c.look, gfx: c.gfx } : v)) : [{ id: Math.random().toString(16).slice(2, 10), name: 'Version 1', look: c.look, gfx: c.gfx }] }
type Still = { img: string; look?: any; gfx?: Graph }
const cache = new Map<string, Still>()
/** Stills with their grade: grab, compare, and use on another clip. */
export function Stills({ w }: { w: Work }) {
  const [l, setL] = useState<ShelfItem[] | null>(null), [q, setQ] = useState(''), [busy, setBusy] = useState(false), [cur, setCur] = useState(''), [, tick] = useState(0), v = useView()
  useEffect(() => { shelf('still').then(async (x) => { setL(x); for (const i of x) if (!cache.has(i.id)) { try { cache.set(i.id, await (await fetch(shelfUrl('still', i.id))).json()); tick((n) => n + 1) } catch { /* skip */ } } }).catch((e) => { setL([]); toast(e.message, false) }) }, [])
  const grab = async () => {
    const o = w.optsOf(); if (!o) return; setBusy(true)
    try { const c = await shoot(w.pic, o, 960, w.aspect); if (!c) throw new Error('Stop on a picture first.'); const d: Still = { img: c.toDataURL('image/jpeg', 0.86), look: w.clip?.look, gfx: w.clip?.gfx }, it = await toShelf('still', new Blob([JSON.stringify(d)]), `Still ${(l?.length || 0) + 1}.json`); cache.set(it.id, d); setL((x) => [it, ...(x || [])]); setCur(it.id) } catch (e: any) { toast(e.message, false) } setBusy(false)
  }
  const use = (d: Still, how: 'all' | 'add') => {
    const c = w.clip; if (!c) return; const p = w.ed.p(), g = d.gfx ? freshIds(JSON.parse(JSON.stringify(d.gfx))) as Graph : undefined
    if (how === 'all') return w.ed.now({ ...p, clips: p.clips.map((x) => (x.id === c.id ? { ...x, look: d.look, gfx: g } : x)) })
    if (!g) return toast('This still has no nodes to add.', false); const base = getG(p, w.target), last = base.l.find((e) => e.b === 'out')?.a; let out = base, at = last === 'in' ? undefined : last
    for (const n of g.n) { const r = pasteInto(out, { n: [n], l: [] }, at); out = r[0]; at = r[1][0] } w.ed.now(setG(p, w.target, out))
  }
  useBus({ stills: async (m: string) => {
    if (m === 'still') return void grab()
    try {
      const id = cur || (l || (await shelf('still')))[0]?.id; if (!id) return toast('Grab a still first.', false)
      if (!cache.has(id)) cache.set(id, await (await fetch(shelfUrl('still', id))).json()); setCur(id)
      if (m === 'apply') use(cache.get(id)!, 'all'); else setView({ wipe: { url: cache.get(id)!.img, m: 'v', at: 0.5 } })
    } catch (e: any) { toast(e.message, false) }
  } })
  const shown = (l || []).filter((x) => x.name.toLowerCase().includes(q.toLowerCase())), d = cache.get(cur)
  return <><div className="st-bar"><button className="hud-btn" disabled={busy || !w.pic} onClick={grab} title="Keep this picture with its grade">{busy ? <Loader2 size={13} className="animate-spin" /> : <Camera size={13} />}Grab still</button><input className="field flex-1 min-w-0" placeholder="Search" aria-label="Search stills" value={q} onChange={(e) => setQ(e.target.value)} /></div>
    {d && <div className="st-bar"><button className="nle-chip" aria-pressed={!!v.wipe && v.wipe.url === d.img} onClick={() => setView({ wipe: v.wipe?.url === d.img ? null : { url: d.img, m: 'v', at: 0.5 } })}>Compare</button><button className="nle-chip" onClick={() => use(d, 'all')}>Use grade</button><button className="nle-chip" onClick={() => use(d, 'add')}>Add its nodes</button><span className="flex-1" /><button className="nle-icon" title="Delete this still" aria-label="Delete this still" onClick={async () => { try { await dropShelf('still', cur); setL((x) => x!.filter((i) => i.id !== cur)); if (v.wipe?.url === d.img) setView({ wipe: null }) } catch (e: any) { toast(e.message, false) } }}><Trash2 size={13} /></button></div>}
    <div className="st-grid2">{shown.map((x) => <button key={x.id} aria-pressed={cur === x.id} onClick={() => setCur(x.id)} onDoubleClick={() => cache.get(x.id) && use(cache.get(x.id)!, 'all')} title={`${x.name}. Double-click to use its grade.`}>{cache.get(x.id) ? <img src={cache.get(x.id)!.img} alt="" /> : <i />}<span>{x.name}</span></button>)}</div>
    {l && !shown.length && <div className="st-none"><Images size={20} /><b>No stills yet</b><span>Grab one to compare shots or to use its grade on another clip.</span></div>}</>
}
export const saveFile = (b: Blob, name: string) => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000) }
export async function addLutFile(f: File): Promise<{ id: string; name: string }> {
  const c = useStore.getState().conn as any; if (isStandaloneConn(c)) return (await (await import('../phoneStudioApi')).addLut(f)).lut
  const r = await fetch(`${c.base}/api/video/studio/luts`, { method: 'POST', body: f, headers: { 'X-Token': c.token, 'X-Session': localStorage.getItem('session') || '', 'X-Filename': encodeURIComponent(f.name) } }), j = await r.json(); if (!r.ok) throw new Error(j.error || 'That LUT could not be added.'); return j.lut
}
/** LUTs: import, use as a node, and make one from the clip's nodes. */
export function Luts({ w }: { w: Work }) {
  const [l, setL] = useState<Lut[]>([]), [size, setSize] = useState(33), load = () => api('/api/video/studio/luts').then((r: any) => setL(r.luts || [])).catch(() => {})
  useEffect(() => { void load() }, [])
  const make = async (keep: boolean) => {
    const L = await loadLive(), o = w.optsOf(); if (!o?.steps.length) return toast('This clip has no nodes to turn into a LUT.', false)
    const t = L.lutTable(o.steps, size, { t: w.local, dur: w.dur, fps: w.fps, share: w.p.gshare, lut: L.cubeOf, flat: true }); if (!t) return toast('The LUT could not be made on this device.', false)
    const k = t.length / size ** 3; let s = `TITLE "${w.p.name.replace(/"/g, '')}"\nLUT_3D_SIZE ${size}\n`; for (let i = 0; i < t.length; i += k) s += `${t[i].toFixed(6)} ${t[i + 1].toFixed(6)} ${t[i + 2].toFixed(6)}\n`
    const f = new File([s], `${w.p.name || 'Grade'}.cube`); if (!keep) return saveFile(f, f.name); try { await addLutFile(f); await load(); toast('Saved to your LUTs') } catch (e: any) { toast(e.message, false) }
  }
  useBus({ lutbox: (keep: boolean) => void make(keep), luts: () => void load() })
  return <><div className="st-bar"><label className="hud-btn cursor-pointer"><FileUp size={13} />Import .cube<input type="file" accept=".cube" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) try { await addLutFile(f); await load() } catch (x: any) { toast(x.message, false) } }} /></label></div>
    <LutGrid l={l} now={w.node?.k === 'lut' ? String(w.node.p.id || '') : ''} picture={async () => { const o = w.optsOf(), n = w.node?.k === 'lut' ? w.node.id : ''; return o && w.pic ? shoot(w.pic, { ...o, steps: n ? o.steps.map((s) => ({ ...s, g: { ...s.g, n: s.g.n.map((x) => (x.id === n ? { ...x, off: true } : x)) } })) : o.steps }, 256, w.aspect) : null }}
      pick={(x) => { if (w.node?.k === 'lut') return w.now({ p: { ...w.node.p, id: x.id } }); const [g, id] = addNode(w.g, 'lut', w.sel.at(-1), { id: x.id }); w.ed.now(setG(w.ed.p(), w.target, g)); w.setSel([id]) }}
      drop={async (x) => { if (await ask({ title: `Delete the LUT "${x.name}"?`, text: 'Clips that use it lose its colors.', yes: 'Delete', danger: true })) api(`/api/video/studio/luts/${x.id}`, { method: 'DELETE' }).then(load).catch((e: any) => toast(e.message, false)) }} />
    <div className="st-sub px-2">Make a LUT from this clip</div><div className="st-bar"><select className="field" aria-label="LUT size" value={size} onChange={(e) => setSize(+e.target.value)}><option value={17}>17 points</option><option value={33}>33 points</option><option value={65}>65 points</option></select><button className="hud-btn" onClick={() => make(true)}><FilePlus2 size={13} />Keep</button><button className="hud-btn" onClick={() => make(false)}><Download size={13} />File</button></div>
    <p className="st-desc px-2">A LUT holds only color: windows, blur and other effects that need the picture around them are left out.</p></>
}
/** A small picture of a clip with its grade. */
export function Shot({ h, id, wide = 150 }: { h: Host; id: string; wide?: number }) {
  const box = useRef<HTMLCanvasElement>(null), { p, media } = h, i = p.clips.findIndex((c) => c.id === id), c = p.clips[i], m = c && media[c.media], key = JSON.stringify([c?.look, c?.lut, c?.gfx, c?.grp, c?.in, c?.fit, c?.fx, c?.fy, p.gtl, p.gshare, p.groups, p.w / p.h])
  useEffect(() => {
    if (!c || !m || m.kind === 'audio') return; let on = true
    const io = new IntersectionObserver(([e]) => { if (!e.isIntersecting) return; io.disconnect(); setTimeout(async () => { if (!on) return; const at = Math.min(clipLen(c) / 2, 1.5), s = starts(p)[i], one = () => still(c.media, m.kind, c.in + at * c.speed, clipOpts(p, media, c, s, s + at, false), wide * 2, p.w / p.h); let r = await one(); if (!r && on) { await new Promise((ok) => setTimeout(ok, 1500)); if (on) r = await one() }  // a busy computer: once more
      if (on && r && box.current) { box.current.width = r.width; box.current.height = r.height; box.current.getContext('2d')!.drawImage(r, 0, 0) } }, 350) })
    if (box.current) io.observe(box.current); return () => { on = false; io.disconnect() }
  }, [key])
  return <canvas ref={box} className="st-shot" style={{ aspectRatio: `${p.w}/${p.h}` }} />
}
/** Every clip of the film side by side. */
export function LightBox({ h, w, close }: { h: Host; w: Work; close: () => void }) {
  const [size, setSize] = useState(230), [f, setF] = useState('all'), st = starts(h.p)
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && close(); addEventListener('keydown', k); return () => removeEventListener('keydown', k) }, [])
  const l = h.p.clips.filter((c) => f === 'all' || (f === 'done') === !!(c.gfx?.n.length || c.look))
  return <div className="st-light" role="dialog" aria-label="LightBox"><div className="st-bar"><b>LightBox</b><select className="field" aria-label="Show" value={f} onChange={(e) => setF(e.target.value)}><option value="all">All clips</option><option value="done">Graded</option><option value="todo">Not graded yet</option></select><span className="flex-1" /><div className="w-[200px]"><Slider label="Size" value={size} def={230} min={120} max={480} step={10} mul={1} fmt={(v) => `${v}`} onChange={setSize} onCommit={() => {}} /></div><button className="hud-btn" onClick={close}>Close</button></div>
    <div className="st-lightin" style={{ gridTemplateColumns: `repeat(auto-fill,minmax(${size}px,1fr))` }}>{l.map((c) => { const i = h.p.clips.indexOf(c); return <button key={c.id} aria-pressed={w.clip?.id === c.id} onClick={() => h.seek(st[i] + Math.min(clipLen(c) / 2, 1.5))} onDoubleClick={close}><Shot h={h} id={c.id} wide={size} /><span>{String(i + 1).padStart(2, '0')} · {h.media[c.media]?.name}</span></button> })}</div></div>
}
/** Saved versions of one clip's grade, and the group it belongs to. */
export function Versions({ w }: { w: Work }) {
  const c = w.clip; if (!c) return null
  const vs = c.vers || [], cur = c.ver || vs[0]?.id, put = (x: any) => { const p = w.ed.p(); w.ed.now({ ...p, clips: p.clips.map((y) => (y.id === c.id ? { ...y, ...x } : y)) }) }, rid = () => Math.random().toString(16).slice(2, 10), keep = () => keepVers(c) as typeof vs
  const gs = w.p.groups || [], g = gs.find((x) => x.id === c.grp)
  return <div className="p-2 space-y-2"><div className="st-sub">Versions of this clip</div>{vs.map((v) => <div key={v.id} className={`st-item ${v.id === cur ? 'is-on' : ''}`}><button className="flex-1 text-left truncate" onClick={() => v.id !== cur && put({ vers: keep(), ver: v.id, look: v.look, gfx: v.gfx })}>{v.name}</button><button className="nle-icon" disabled={v.id === cur} aria-label="Delete this version" title="Delete this version" onClick={() => put({ vers: vs.filter((x) => x.id !== v.id) })}><Trash2 size={13} /></button></div>)}
    <button className="hud-btn w-full justify-center" disabled={vs.length > 19} onClick={() => { const k = keep(), id = rid(); put({ vers: [...k, { id, name: `Version ${k.length + 1}`, look: c.look, gfx: c.gfx }], ver: id }) }}><Layers size={13} />New version from this grade</button>
    <div className="st-sub">Group</div><select className="field w-full" aria-label="Group of this clip" value={c.grp || ''} onChange={(e) => { const p = w.ed.p(); if (e.target.value === '+') { const id = rid(); w.ed.now({ ...p, groups: [...gs, { id, name: `Group ${gs.length + 1}` }], clips: p.clips.map((y) => (y.id === c.id ? { ...y, grp: id } : y)) }) } else put({ grp: e.target.value || undefined }) }}><option value="">Not in a group</option>{gs.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}<option value="+">New group…</option></select>
    {g && <><input className="field w-full" aria-label="Group name" key={g.id} defaultValue={g.name} onBlur={(e) => { const p = w.ed.p(), name = e.target.value.trim(); if (name && name !== g.name) w.ed.now({ ...p, groups: gs.map((x) => (x.id === g.id ? { ...x, name } : x)) }) }} /><p className="st-desc">{w.p.clips.filter((x) => x.grp === g.id).length} clips. Nodes set to “Before” or “After” above the node tree work on all of them.</p></>}</div>
}
/** A still over part of the viewer, with a line to drag. */
export function Wipe({ box }: { w: Work; box: React.RefObject<HTMLElement | null> }) {
  const v = useView().wipe, me = useRef<HTMLDivElement>(null), [r, setR] = useState<number[] | null>(null)
  useLayoutEffect(() => { if (!v) return; const s = box.current?.querySelector('[data-stage]')?.getBoundingClientRect(), o = me.current?.parentElement?.getBoundingClientRect(); if (s && o) { const n = [s.left - o.left, s.top - o.top, s.width, s.height]; setR((k) => (k && k.every((x, i) => Math.abs(x - n[i]) < 0.5) ? k : n)) } })
  if (!v) return null
  const a = v.at * 100, clip = v.m === 'v' ? `inset(0 ${100 - a}% 0 0)` : v.m === 'h' ? `inset(0 0 ${100 - a}% 0)` : v.m === 'd' ? `polygon(0 0,${a * 2}% 0,0 ${a * 2}%)` : undefined
  return <div ref={me} className="st-wipe" style={r ? { left: r[0], top: r[1], width: r[2], height: r[3] } : { opacity: 0 }}
    onPointerDown={(e) => { const s = e.currentTarget.getBoundingClientRect(), mv = (m: { clientX: number; clientY: number }) => { const x = (m.clientX - s.left) / s.width, y = (m.clientY - s.top) / s.height; setView({ wipe: { ...v, at: Math.max(0, Math.min(1, v.m === 'h' ? y : v.m === 'd' ? (x + y) / 2 : x)) } }) }; mv(e); const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up) }; addEventListener('pointermove', mv); addEventListener('pointerup', up) }}>
    <img src={v.url} alt="Still" draggable={false} style={{ clipPath: clip, opacity: v.m === 'mix' ? v.at : 1 }} />{v.m === 'v' && <i style={{ left: `${a}%`, top: 0, bottom: 0, width: 1 }} />}{v.m === 'h' && <i style={{ top: `${a}%`, left: 0, right: 0, height: 1 }} />}
    <div className="st-wipe-b" onPointerDown={(e) => e.stopPropagation()}>{([['v', 'Side'], ['h', 'Up / down'], ['d', 'Corner'], ['mix', 'Mix']] as const).map(([k, l]) => <button key={k} aria-pressed={v.m === k} onClick={() => setView({ wipe: { ...v, m: k } })}>{l}</button>)}<button onClick={() => setView({ wipe: null })}>Close</button></div></div>
}
export { emptyGraph }
