import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, Brush, Crosshair, Eraser, FunctionSquare, Move, Plus, SprayCan, Stamp, Trash2, Undo2, Droplets } from 'lucide-react'
import { Section, Seg, Slider } from '../ui'
import { api } from '../api'
import { KIND, defaults, type Param } from '../gfx/nodes'
import { BLENDS } from '../gfx/nodes'
import { expr, posed, type GNode, type Mod } from '../gfx/graph'
import { bindings } from '../gfx/custom'
import { kfKeys, label, nodeName, setList, setVal, valueOf } from './edit'
import { Kf, PickBtn, Pop, ResetBtn, Scrub, clamp } from './parts'
import { hexOf } from './frame'
import { emit } from './menu/bus'
import { FontPick } from './FontPick'
import { getView, setView, useView } from './view'
import { WindowList } from './Windows'
import type { Work } from './work'
import { SceneObjects } from './SceneObjects'
import { CameraTrack, FaceTrack } from './Track3'

const MODS: [Mod['m'], string, string][] = [['shake', 'Shake', 'Quick random jitter'], ['perturb', 'Drift', 'Slow smooth wandering'], ['wave', 'Wave', 'Up and down in a steady rhythm'], ['bounce', 'Bounce', 'Bounces and calms down'], ['audio', 'Sound', 'Follows how loud the film is'], ['expr', 'Expression', 'A formula you write']]
/** The small ƒ button: lets a number move by itself. */
function ModBtn({ w, k, span }: { w: Work; k: string; span: number }) {
  const [at, setAt] = useState<DOMRect | null>(null), n = w.node!, m = n.mod?.[k]
  const put = (x?: Mod, now = true) => { const mod = { ...(n.mod || {}) }; if (x) mod[k] = x; else delete mod[k]; (now ? w.now : w.live)({ mod: Object.keys(mod).length ? mod : undefined }) }
  let bad = ''; if (m?.m === 'expr') { try { expr(m.x || 'value', { t: 0, time: 0, dur: 1, frame: 0, fps: 30, value: 0, v: 0, audio: 0 }) } catch (e) { bad = String((e as Error).message) } }
  return <><button className="nle-kf" aria-pressed={!!m} title={m ? `Moves by itself: ${MODS.find((x) => x[0] === m.m)?.[1]}` : 'Make it move by itself (shake, wave, sound, formula)'} onClick={(e) => setAt(at ? null : e.currentTarget.getBoundingClientRect())}><FunctionSquare size={11} /></button>
    {at && <Pop at={at} close={() => setAt(null)}>
      <div className="st-pop-t">{label(n, k)}</div>
      <div className="grid grid-cols-3 gap-1">{MODS.map(([id, l, d]) => <button key={id} className="nle-chip !px-1" title={d} aria-pressed={m?.m === id} onClick={() => put(m?.m === id ? undefined : { m: id, a: m?.a ?? +(span * 0.15).toFixed(3), f: m?.f ?? 1, ...(id === 'expr' ? { x: m?.x || 'value + 0.1 * sin(t * 3)' } : {}) })}>{l}</button>)}</div>
      {m && m.m !== 'expr' && <Slider label="Amount" value={m.a ?? 0.1} def={+(span * 0.15).toFixed(3)} min={-span} max={span} step={span / 200} center mul={1} fmt={(v) => v.toFixed(span > 10 ? 0 : 2)} onChange={(a) => put({ ...m, a }, false)} onCommit={w.ed.done} />}
      {m && ['shake', 'perturb', 'wave', 'bounce'].includes(m.m) && <Slider label="Speed" value={m.f ?? 1} def={1} min={0.05} max={10} step={0.05} mul={1} fmt={(v) => `${v.toFixed(2)}×`} onChange={(f) => put({ ...m, f }, false)} onCommit={w.ed.done} />}
      {m && ['wave', 'bounce'].includes(m.m) && <Slider label={m.m === 'wave' ? 'Offset' : 'Calms down'} value={m.ph ?? 0} def={0} min={0} max={m.m === 'wave' ? 1 : 5} step={0.01} mul={1} fmt={(v) => v.toFixed(2)} onChange={(ph) => put({ ...m, ph }, false)} onCommit={w.ed.done} />}
      {m?.m === 'expr' && <><textarea className="field w-full !text-[12px] font-mono" rows={3} spellCheck={false} aria-label="Expression" value={m.x || ''} onChange={(e) => put({ ...m, x: e.target.value.slice(0, 400) }, false)} onBlur={w.ed.done} />
        <p className={bad ? 'text-rose-300' : ''}>{bad || 'Words: value, t, dur, frame, audio. Functions: sin cos abs min max clamp mix random noise saw tri step.'}</p></>}
      {m && <button className="hud-btn w-full justify-center" onClick={() => put()}>Stop moving</button>}
    </Pop>}</>
}
export const fmtOf = (q: { u?: string; step?: number; max?: number; min?: number }) => (v: number) => q.u === '' || q.u === undefined ? (Math.abs((q.max ?? 1) - (q.min ?? 0)) > 20 ? String(Math.round(v)) : v.toFixed(2)) : `${(q.step || 0.01) < 1 ? v.toFixed(2) : Math.round(v)}${q.u}`

/** One setting of the chosen node, as the right kind of control. */
export function ParamRow({ w, q, name }: { w: Work; q: Param; name?: string }) {
  const n = w.node!, view = useView(), asks = n.k === 'glsl' ? bindings((n.p.src || []).join('\n')).l : [], own = asks.find((x) => x.k === q.k)?.name, t = w.local, val = (k: string) => valueOf(n, k, t), one = (k: string, v: any, now = false) => (now ? w.now : w.live)(setVal(n, k, v, t, w.fps)), l = name || own || q.l
  const keys = kfKeys(n, q.k), base = defaults(n.k)[q.k], onPic = view.tool === 'point' && view.param === q.k && view.node?.id === n.id
  if (asks.length && !own && q.k !== 'src') return null  // a slider this code does not ask for
  if (q.t === 'n' || q.t === 'a') {
    const min = q.min ?? 0, max = q.max ?? 1
    return <Slider label={l} value={val(q.k)} min={min} max={max} step={q.step || 0.01} def={q.d} center={min < 0 && q.d === 0} mul={1} fmt={fmtOf(q)} onChange={(v) => one(q.k, v)} onCommit={w.ed.done} kf={<><Kf w={w} keys={keys} /><ModBtn w={w} k={q.k} span={max - min} /></>} />
  }
  if (q.t === 'c') {
    const raw = n.p[q.k] ?? q.d, h = typeof raw === 'string' ? raw : hexOf(raw)
    return <div className="st-row"><span>{l}</span><label className="st-col"><input type="color" aria-label={l} value={h} onChange={(e) => w.live({ p: { ...n.p, [q.k]: e.target.value } })} onBlur={w.ed.done} /><i style={{ background: h }} /></label>
      <input className="field !w-[78px] tc" aria-label={`${l} code`} key={h} defaultValue={h} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} onBlur={(e) => { const v = e.target.value.trim(); if (/^#?[0-9a-f]{6}$/i.test(v)) w.now({ p: { ...n.p, [q.k]: '#' + v.replace('#', '') } }) }} />
      <PickBtn on={view.tool === 'pick' && view.param === q.k} title="Take a color from the picture" onClick={() => setView(view.tool === 'pick' ? { tool: '' } : { tool: 'pick', param: q.k, picked: (c) => { w.now({ p: { ...n.p, [q.k]: hexOf(c) } }); setView({ tool: '' }) } })} />
      <ResetBtn label={l} off={h === q.d} onClick={() => w.now({ p: { ...n.p, [q.k]: q.d } })} /></div>
  }
  if (q.t === 'p') return <div className="st-row"><span>{l}</span>{[0, 1].map((i) => <Scrub key={i} label={'XY'[i]} value={val(`${q.k}.${i}`)} min={q.min} max={q.max} step={0.002} mul={i ? w.p.h : w.p.w} dp={0} onLive={(v) => one(`${q.k}.${i}`, v)} onDone={w.ed.done} />)}
    <button className="nle-icon" aria-pressed={onPic} title="Move it on the picture" onClick={() => setView(onPic ? { tool: '' } : { tool: 'point', param: q.k })}><Crosshair size={14} /></button><Kf w={w} keys={keys} /><ResetBtn label={l} off={q.d.every((d: number, i: number) => val(`${q.k}.${i}`) === d)} onClick={() => w.now(setList(n, q.k, q.d, t, w.fps))} /></div>
  if (q.t === 's' && q.free) return <label className="st-row"><span>{l}</span><FontPick className="field flex-1 min-w-0" label={l} v={n.p[q.k] ?? q.d} set={(v) => w.now({ p: { ...n.p, [q.k]: v } })} /></label>
  if (q.t === 's') return <label className="st-row"><span>{l}</span><select className="field flex-1 min-w-0" value={n.p[q.k] ?? q.d} onChange={(e) => w.now({ p: { ...n.p, [q.k]: e.target.value } })}>{q.o!.map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select></label>
  if (q.t === 'b') { const on = n.p[q.k] ?? q.d; return <div className="st-row"><span className="flex-1">{l}</span><button role="switch" aria-checked={on} aria-label={l} className="nle-switch" onClick={() => w.now({ p: { ...n.p, [q.k]: !on } })}><span /></button></div> }
  if (q.t === 't') return <div className="space-y-1"><span className="text-[12px]">{l}</span><textarea className="field w-full" rows={3} spellCheck value={n.p[q.k] ?? q.d} onChange={(e) => w.live({ p: { ...n.p, [q.k]: e.target.value } })} onBlur={w.ed.done} /></div>
  if (q.t === 'm') return <label className="st-row"><span>{l}</span><select className="field flex-1 min-w-0" value={n.p[q.k] || ''} onChange={(e) => w.now({ p: { ...n.p, [q.k]: e.target.value } })}><option value="">Choose…</option>{Object.entries(w.media).filter(([, m]) => m.kind !== 'audio').map(([id, m]) => <option key={id} value={id}>{m.name}</option>)}</select></label>
  if (q.t === 'v') return <div className="st-row"><span>{l}</span>{(base as number[]).map((_, i) => <Scrub key={i} label={(q.n === 2 ? 'AB' : 'RGBY')[i]} value={val(`${q.k}.${i}`)} min={q.min} max={q.max} onLive={(v) => one(`${q.k}.${i}`, v)} onDone={w.ed.done} />)}</div>
  if (q.k === 'pts') return <Points w={w} />
  if (q.k === 'po') return <Poses w={w} />
  if (q.k === 'src' && n.k === 'glsl') return <button className="hud-btn w-full justify-center" onClick={() => emit('open', ['shader', { t: w.target, n: n.id }])}>Edit the code...</button>
  if (q.k === 'st') return <Paint w={w} />
  if (q.k === 'ob') return <SceneObjects w={w} />
  if (q.k === 'trk') return <FaceTrack w={w} />
  if (q.k === 'cam') return <CameraTrack w={w} />
  if (q.k === 'id') return <LutPick w={w} />
  if (q.k === 'd' && n.k === 'show') return <button className="hud-btn w-full justify-center" onClick={() => emit('open', ['graphic', { t: w.target, n: n.id }])}>Edit the content...</button>
  return null
}
function Points({ w }: { w: Work }) {
  const n = w.node!, pts: number[][] = n.p.pts || [], on = useView().tool === 'pts', warp = n.k === 'warpg'
  return <div className="st-box"><div className="flex items-center gap-2"><button className="hud-btn flex-1 justify-center" aria-pressed={on} onClick={() => setView({ tool: on ? '' : 'pts' })}><Move size={13} />{on ? 'Done' : n.k === 'poly' ? 'Draw on the picture' : warp ? 'Drag points on the picture' : 'Click spots on the picture'}</button>
    <button className="nle-icon" title="Remove the last point" disabled={!pts.length} onClick={() => w.now({ p: { ...n.p, pts: pts.slice(0, -1) } })}><Undo2 size={14} /></button><button className="nle-icon" title="Remove all points" disabled={!pts.length} onClick={() => w.now({ p: { ...n.p, pts: [] } })}><Trash2 size={14} /></button></div>
    <p>{pts.length} point{pts.length === 1 ? '' : 's'}. {n.k === 'poly' ? 'Click to add corners, drag to move, double-click a corner to remove it.' : warp ? 'Click to pin a place, then drag it. Pins you leave in place hold the picture still.' : 'Click each spot. Drag to move, double-click to remove.'}</p></div>
}
/** The poses of the pins: each one keeps where every pin is at its moment. */
function Poses({ w }: { w: Work }) {
  const n = w.node!, po = ((n.p.po || []) as { t: number; q: number[][] }[]), pts = n.p.pts || [], here = po.findIndex((x) => Math.abs(x.t - w.local) < 0.5 / w.fps), set = (l: typeof po) => w.now({ p: { ...n.p, po: l } })
  const keep = () => { const at = +w.local.toFixed(3); set([...po.filter((x) => Math.abs(x.t - at) > 0.5 / w.fps), { t: at, q: posed(n.p, w.local).map((q) => [+q[0].toFixed(4), +q[1].toFixed(4)]) }].sort((a, b) => a.t - b.t)) }
  return <div className="st-box"><button className="hud-btn w-full justify-center" disabled={!pts.length || here >= 0} onClick={keep}>{here >= 0 ? `Pose ${here + 1} is here` : 'Keep a pose here'}</button>
    {po.length > 0 && <div className="flex flex-wrap gap-1">{po.map((x, i) => <span key={x.t} className="inline-flex"><button className="nle-chip tc" aria-pressed={i === here} title="Go to this pose" onClick={() => w.seek(w.start + x.t)}>{x.t.toFixed(2)} s</button><button className="nle-icon" title="Remove this pose" aria-label={`Remove pose ${i + 1}`} onClick={() => set(po.filter((_, k) => k !== i))}><Trash2 size={12} /></button></span>)}</div>}
    <p>{!pts.length ? 'Pin the picture first.' : po.length ? 'Go to another moment and drag the pins: a new pose is kept by itself.' : 'Keep a pose, go on in time, then drag the pins.'}</p></div>
}
const BRUSH: [NonNullable<ReturnType<typeof getView>['brush']>['m'], string, React.ReactNode][] = [['paint', 'Paint', <Brush size={13} key="p" />], ['clone', 'Clone', <Stamp size={13} key="c" />], ['blur', 'Blur', <Droplets size={13} key="b" />], ['erase', 'Cut out', <Eraser size={13} key="e" />], ['restore', 'Restore', <SprayCan size={13} key="r" />]]
const BR0 = { m: 'paint' as const, s: 0.05, c: '#ffffff', op: 1, soft: 0.4, str: 0.5, whole: true }
function Paint({ w }: { w: Work }) {
  const n = w.node!, v = useView(), b = v.brush || BR0, st: any[] = n.p.st || [], on = v.tool === 'paint', set = (x: Partial<typeof b>) => setView({ brush: { ...b, ...x } })
  return <div className="st-box space-y-2"><button className="hud-btn w-full justify-center" aria-pressed={on} onClick={() => setView({ tool: on ? '' : 'paint', brush: b })}><Brush size={13} />{on ? 'Stop painting' : 'Paint on the picture'}</button>
    <div className="grid grid-cols-5 gap-1">{BRUSH.map(([k, l, ic]) => <button key={k} className="st-tile" aria-pressed={b.m === k} onClick={() => set({ m: k, dx: undefined })}>{ic}{l}</button>)}</div>
    {b.m === 'clone' && <p>{b.dx === undefined ? 'Alt+click the place to copy from, then paint.' : 'Copying from the place you chose. Alt+click to choose another.'}</p>}
    <Slider label="Size" value={b.s} def={0.05} min={0.004} max={0.5} step={0.002} onChange={(s) => set({ s })} onCommit={() => {}} /><Slider label="Softness" value={b.soft} def={0.4} min={0} max={1} onChange={(soft) => set({ soft })} onCommit={() => {}} /><Slider label="Opacity" value={b.op} def={1} min={0.02} max={1} onChange={(op) => set({ op })} onCommit={() => {}} />
    {b.m === 'blur' && <Slider label="Blur" value={b.str} def={0.5} min={0.05} max={1} onChange={(str) => set({ str })} onCommit={() => {}} />}
    {b.m === 'paint' && <div className="st-row"><span>Color</span><label className="st-col"><input type="color" aria-label="Brush color" value={b.c} onChange={(e) => set({ c: e.target.value })} /><i style={{ background: b.c }} /></label></div>}
    <Seg label="Pen pressure changes" value={(b as any).pr || 'size'} set={(x) => set({ pr: x } as any)} items={[['size', 'Size'], ['soft', 'Softness'], ['off', 'Nothing']]} />
    <Seg label="How long a stroke stays" value={b.whole ? 'all' : 'one'} set={(x) => set({ whole: x === 'all' })} items={[['all', 'Whole clip'], ['one', 'This frame only']]} />
    <div className="flex items-center gap-1"><span className="flex-1">{st.length} stroke{st.length === 1 ? '' : 's'}</span><button className="nle-icon" title="Remove the last stroke" disabled={!st.length} onClick={() => w.now({ p: { ...n.p, st: st.slice(0, -1) } })}><Undo2 size={14} /></button><button className="nle-icon" title="Remove every stroke" disabled={!st.length} onClick={() => w.now({ p: { ...n.p, st: [] } })}><Trash2 size={14} /></button></div>
    {st.length > 0 && <Slider label="Draw itself" value={st[st.length - 1].wr || 0} def={0} min={0} max={10} step={0.1} mul={1} fmt={(x) => `${x.toFixed(1)} s`} onChange={(wr) => w.live({ p: { ...n.p, st: st.map((q, i) => (i === st.length - 1 ? { ...q, wr: wr || undefined, a: q.a ?? 0 } : q)) } })} onCommit={w.ed.done} hint="How long the last stroke takes to appear" />}</div>
}
function LutPick({ w }: { w: Work }) {
  const [list, setListL] = useState<{ id: string; name: string }[]>([]); const n = w.node!
  useEffect(() => { api('/api/video/studio/luts').then((r: any) => setListL(r.luts || [])).catch(() => {}) }, [])
  return <label className="st-row"><span>LUT</span><select className="field flex-1 min-w-0" value={n.p.id || ''} onChange={(e) => w.now({ p: { ...n.p, id: e.target.value } })}><option value="">Choose…</option>{list.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
}
/** The chosen node: its name, every setting, where it works and how it mixes. */
export function NodeInspector({ w, openColor }: { w: Work; openColor?: () => void }) {
  const n = w.node, k = n && KIND[n.k]
  useEffect(() => { const v = getView(); if (v.tool && v.node?.id !== n?.id) setView({ tool: '' }) }, [n?.id])
  if (!n || !k) return <div className="st-none"><Crosshair size={20} /><b>No node chosen</b><span>Choose a node in the graph, or add an effect from the library.</span></div>
  const shown = k.p.filter((q) => !q.hide), groups = [...new Set(shown.map((q) => q.g || ''))], hasMod = !!n.kf || !!n.mod
  return <div className="space-y-2.5" key={n.id}>
    <div className="st-head"><input aria-label="Node name" key={n.id + (n.name || '')} defaultValue={nodeName(n)} maxLength={40} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} onBlur={(e) => { const v = e.target.value.trim(); if (v !== nodeName(n)) w.now({ name: v && v !== k.name ? v : undefined }) }} />
      <button role="switch" aria-checked={!n.off} aria-label="Node on" title={n.off ? 'Turn on' : 'Turn off'} className="nle-switch" onClick={() => w.now({ off: !n.off || undefined })}><span /></button></div>
    <p className="st-desc">{k.desc}</p>
    {n.k === 'corr' && openColor && <button className="hud-btn w-full justify-center" onClick={openColor}>Open its wheels and curves on the Color page</button>}
    {groups.map((g) => <Section key={g} title={g || 'Settings'} onReset={() => w.now({ p: Object.fromEntries(Object.entries(n.p).filter(([a]) => !shown.some((q) => q.k === a && (q.g || '') === g))), ...(hasMod ? { kf: undefined, mod: undefined } : {}) })}>{shown.filter((q) => (q.g || '') === g).map((q) => <ParamRow key={q.k} w={w} q={q} />)}{!shown.length && <p className="st-desc">This node has no settings.</p>}</Section>)}
    {(k.ins ?? 1) > 0 && <Section title="Where it works" open={!!(n.win?.length || n.q || n.kinv)}><KeyBox w={w} /></Section>}
    <Section title="Mix" open={(n.mix ?? 1) < 1 || !!n.blend}><MixBox w={w} /></Section>
  </div>
}
export function MixBox({ w }: { w: Work }) {
  const n = w.node!
  return <><Slider label="Mix" value={valueOf(n, 'mix', w.local)} def={1} min={0} max={1} unit="%" onChange={(v) => w.live(setVal(n, 'mix', v, w.local, w.fps))} onCommit={w.ed.done} kf={<><Kf w={w} keys={['mix']} /><ModBtn w={w} k="mix" span={1} /></>} />
    <label className="st-row"><span>Blend mode</span><select className="field flex-1" value={n.blend || 'normal'} onChange={(e) => w.now({ blend: e.target.value === 'normal' ? undefined : e.target.value })}>{BLENDS.map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select></label></>
}
export function KeyBox({ w }: { w: Work }) {
  const n = w.node!
  return <><WindowList w={w} />
    <div className="st-row"><span className="flex-1">Turn the area around</span><button role="switch" aria-checked={!!n.kinv} aria-label="Turn the area around" className="nle-switch" onClick={() => w.now({ kinv: !n.kinv || undefined })}><span /></button></div>
    <Slider label="Key gain" value={valueOf(n, 'kg', w.local)} def={1} min={0} max={4} step={0.01} mul={1} fmt={(v) => v.toFixed(2)} onChange={(v) => w.live(setVal(n, 'kg', v, w.local, w.fps))} onCommit={w.ed.done} kf={<Kf w={w} keys={['kg']} />} />
    <Slider label="Key offset" value={valueOf(n, 'ko', w.local)} def={0} min={-1} max={1} center onChange={(v) => w.live(setVal(n, 'ko', v, w.local, w.fps))} onCommit={w.ed.done} kf={<Kf w={w} keys={['ko']} />} /></>
}
export const moveIn = <T,>(l: T[], i: number, d: number) => { const j = clamp(i + d, 0, l.length - 1), c = [...l]; const [x] = c.splice(i, 1); c.splice(j, 0, x); return c }
export { ArrowDown, ArrowUp, Plus }
export type { GNode }
