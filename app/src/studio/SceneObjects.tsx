import { useEffect, useState } from 'react'
import { Box, Circle, Cone, Copy, Cylinder, Eye, EyeOff, FileBox, Image, Loader2, Torus, Trash2, Type, Upload } from 'lucide-react'
import type { Obj3 } from '../gfx/scene3d'
import { gid } from '../gfx/graph'
import { Section, Seg, Slider } from '../ui'
import { toast } from '../api'
import { dropShelf, shelf, toShelf, type ShelfItem } from './shelf'
import { setView } from './view'
import type { Work } from './work'

const T3: [Obj3['t'], string, React.ReactNode][] = [['plane', 'Picture', <Image size={14} key="p" />], ['box', 'Box', <Box size={14} key="b" />], ['ball', 'Ball', <Circle size={14} key="c" />], ['tube', 'Tube', <Cylinder size={14} key="t" />], ['cone', 'Cone', <Cone size={14} key="o" />], ['ring', 'Ring', <Torus size={14} key="r" />], ['text', '3D text', <Type size={14} key="x" />], ['model', 'Model', <FileBox size={14} key="m" />]]
/** The things inside a 3D scene node. */
export function SceneObjects({ w }: { w: Work }) {
  const n = w.node!, list: Obj3[] = n.p.ob?.length ? n.p.ob : [{ id: 'a', t: 'plane', m: 'pic', ro: 0.9 }], [cur, setCur0] = useState(list[0].id), setCur = (id: string) => { setCur0(id); setView({ obj: id }) }, o = list.find((x) => x.id === cur) || list[0], [models, setModels] = useState<ShelfItem[]>([]), [busy, setBusy] = useState(false)
  useEffect(() => { if (list.some((x) => x.t === 'model')) shelf('model').then(setModels).catch(() => {}) }, [list.some((x) => x.t === 'model')])
  useEffect(() => { setView({ obj: o.id }) }, [o.id])
  const put = (ob: Obj3[], now = true) => (now ? w.now : w.live)({ p: { ...n.p, ob } }), ch = (c: Partial<Obj3>, now = false) => put(list.map((x) => (x.id === o.id ? { ...x, ...c } : x)), now)
  const sl = (k: keyof Obj3, label: string, min: number, max: number, def = 0, step = 0.01, u = '') => <Slider key={k} label={label} value={(o[k] as number) ?? def} def={def} min={min} max={max} step={step} mul={1} center={min < 0 && !def} fmt={(v) => `${v.toFixed(step < 0.5 ? 2 : 0)}${u}`} onChange={(v) => ch({ [k]: v })} onCommit={w.ed.done} />
  const upload = async (f?: File) => { if (!f) return; setBusy(true); try { const it = await toShelf('model', f, f.name); setModels((l) => [it, ...l]); ch({ file: it.id, ext: it.ext }, true); toast(`“${it.name}” added`) } catch (e: any) { toast(e.message || String(e), false) } setBusy(false) }
  return <div className="space-y-2">
    <div className="grid grid-cols-4 gap-1">{T3.map(([t, l, ic]) => <button key={t} className="st-tile" title={`Add: ${l}`} onClick={() => { const id = gid(); put([...list, { id, t, m: t === 'plane' ? 'pic' : t === 'model' ? undefined : 'col', c: t === 'text' ? '#ffffff' : '#ffbe5c', s: 1, ...(t === 'text' ? { tx: 'Text' } : {}) }]); setCur(id) }}>{ic}{l}</button>)}</div>
    {list.map((x) => <div key={x.id} className={`st-item ${x.id === o.id ? 'is-on' : ''}`} onClick={() => setCur(x.id)}>{T3.find((k) => k[0] === x.t)?.[2]}<span className="flex-1">{x.t === 'text' ? x.tx : T3.find((k) => k[0] === x.t)?.[1]}</span>
      <button className="nle-icon" title={x.off ? 'Show' : 'Hide'} onClick={(e) => { e.stopPropagation(); put(list.map((y) => (y.id === x.id ? { ...y, off: !y.off || undefined } : y))) }}>{x.off ? <EyeOff size={13} /> : <Eye size={13} />}</button>
      <button className="nle-icon" title="Duplicate" onClick={(e) => { e.stopPropagation(); const id = gid(); put([...list, { ...x, id, x: (x.x || 0) + 0.6 }]); setCur(id) }}><Copy size={13} /></button>
      <button className="nle-icon" title="Delete" disabled={list.length < 2} onClick={(e) => { e.stopPropagation(); put(list.filter((y) => y.id !== x.id)) }}><Trash2 size={13} /></button></div>)}
    {o.t === 'text' && <><textarea className="field w-full" rows={2} aria-label="3D text" value={o.tx || ''} onChange={(e) => ch({ tx: e.target.value.slice(0, 200) })} onBlur={w.ed.done} />{sl('dp', 'Thickness', 0, 1, 0.15)}</>}
    {o.t === 'model' && <div className="flex gap-1"><select className="field flex-1 min-w-0" aria-label="3D model" value={o.file || ''} onChange={(e) => { const m = models.find((x) => x.id === e.target.value); ch({ file: m?.id, ext: m?.ext }, true) }}><option value="">Choose a model…</option>{models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
      <label className="hud-btn cursor-pointer" title="Import GLB, FBX, OBJ, STL, PLY or USD">{busy ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}Import<input type="file" className="hidden" accept=".glb,.fbx,.obj,.stl,.ply,.usdz,.usda,.usdc,.usd" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = '' }} /></label>
      {o.file && <button className="nle-icon" title="Delete this model from my models" onClick={async () => { await dropShelf('model', o.file!).catch(() => {}); setModels((l) => l.filter((m) => m.id !== o.file)); ch({ file: undefined }, true) }}><Trash2 size={13} /></button>}</div>}
    <Section title="Place and size">{sl('x', 'Sideways', -6, 6)}{sl('y', 'Up and down', -6, 6)}{sl('z', 'Near and far', -10, 6)}{sl('s', 'Size', 0.02, 6, 1)}{sl('rx', 'Tilt', -180, 180, 0, 1, '°')}{sl('ry', 'Turn', -180, 180, 0, 1, '°')}{sl('rz', 'Roll', -180, 180, 0, 1, '°')}{sl('sp', 'Turns by itself', -360, 360, 0, 1, '°/s')}{o.t !== 'text' && o.t !== 'model' && o.t !== 'plane' && <>{sl('n', 'Copies', 1, 30, 1, 1)}{(o.n || 1) > 1 && sl('gap', 'Gap', 0.1, 5, 1.2)}</>}</Section>
    <Section title="Material">
      {o.t !== 'text' && <Seg label="Covered with" value={o.m || (o.t === 'model' ? 'own' : 'pic')} set={(m) => ch({ m: m === 'own' ? undefined : (m as Obj3['m']) }, true)} items={[...(o.t === 'model' ? [['own', 'Its own']] : []), ['pic', 'Picture'], ['pic2', 'Picture 2'], ['col', 'Color']] as [string, string][]} />}
      {(o.m === 'col' || o.t === 'text') && <div className="st-row"><span>Color</span><label className="st-col"><input type="color" aria-label="Color" value={o.c || '#ffffff'} onChange={(e) => ch({ c: e.target.value })} onBlur={w.ed.done} /><i style={{ background: o.c || '#ffffff' }} /></label></div>}
      {sl('ro', 'Roughness', 0, 1, 0.55)}{sl('me', 'Metal', 0, 1)}{sl('em', 'Glows', 0, 3)}{sl('op', 'Opacity', 0, 1, 1)}</Section>
  </div>
}
