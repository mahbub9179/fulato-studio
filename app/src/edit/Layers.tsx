/** Everything the film is made of in one list: the tracks with their texts, overlays, clips and sounds, and what lies inside a scene. */
import { AudioLines, Box, ChevronRight, Code2, Eye, EyeOff, Film, Group, Image as ImageIcon, Loader2, Radio, Search, SlidersHorizontal, Square, Type, Volume2, VolumeX, Shapes, type LucideIcon } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { api, post, toast } from '../api'
import { openCode, setMark, useSceneOf } from '../studio/scenes'
import { clipLen, FLAGS0, fmt, rowCount, rowFlags, rowOf, setRowFlags, type Flags, type Lane, type Media, type Project, type Sel } from './model'
import { starts } from './times'

type Kind = NonNullable<Sel>['kind']
type Row = { id: string; kind: Kind; name: string; from: number; to: number; media?: string; in: number; speed: number; off: boolean; ic: LucideIcon }
type Track = { key: string; lane: Lane; row: number; name: string; rows: Row[]; hide: boolean }
export type SceneLayer = { id: string; kind: string; name: string; from: number; to: number; at: number; box?: number[]; off: boolean; sure: boolean; file?: string; line?: number; says?: { text: string; at: number; from: number; to: number }[]; layers?: SceneLayer[] }
type Tree = { scene: string; count: number; layers: SceneLayer[] }

const IC: Record<string, LucideIcon> = { text: Type, picture: ImageIcon, video: Film, sound: AudioLines, group: Group, shape: Square, drawing: Shapes, canvas: Box, page: Code2 }
const SAID: Record<string, string> = { text: 'Text', picture: 'Picture', video: 'Video', sound: 'Sound', group: 'Group', shape: 'Shape', drawing: 'Drawing', canvas: 'Canvas', page: 'Page' }
const LANE: Record<Lane, string> = { T: 'Text', O: 'Overlay', V: 'Video', A: 'Audio' }

/** The tracks from the top of the picture down, as the timeline shows them. */
export function tracksOf(p: Project, media: Record<string, Media>): Track[] {
  const flags: Flags = { ...FLAGS0, ...(p.tracks || {}) }, out: Track[] = [], st = starts(p), name = (id: string) => media[id]?.name || 'Missing file'
  const add = (lane: Lane, row: number, rows: Row[]) => { const f = rowFlags(flags, lane, row); if (rows.length) out.push({ key: lane + (row + 1), lane, row, name: f.name || `${LANE[lane]} ${row + 1}`, rows: rows.sort((a, b) => a.from - b.from), hide: lane === 'A' ? f.mute : f.hide }) }
  for (let r = rowCount(p, 'T') - 1; r >= 0; r--) add('T', r, p.texts.filter((x) => rowOf(x) === r).map((x) => ({ id: x.id, kind: 'text', name: x.text.replace(/\s+/g, ' ').trim() || 'Empty text', from: x.start, to: x.start + x.dur, in: 0, speed: 1, off: !!x.off, ic: Type })))
  for (let r = rowCount(p, 'O') - 1; r >= 0; r--) add('O', r, [
    ...(p.overlays || []).filter((x) => rowOf(x) === r).map((x): Row => ({ id: x.id, kind: 'overlay', name: name(x.media), from: x.start, to: x.start + x.dur, media: x.media, in: x.in, speed: 1, off: !!x.off, ic: media[x.media]?.kind === 'image' ? ImageIcon : Film })),
    ...(p.adjust || []).filter((x) => rowOf(x) === r).map((x): Row => ({ id: x.id, kind: 'adjust', name: x.gfx?.n.find((n) => n.k === 'show')?.name || 'Adjustment', from: x.start, to: x.start + x.dur, in: 0, speed: 1, off: !!x.off, ic: SlidersHorizontal }))])
  add('V', 0, p.clips.map((c, i): Row => ({ id: c.id, kind: 'clip', name: c.media ? name(c.media) : 'Gap', from: st[i], to: st[i] + clipLen(c), media: c.media || undefined, in: c.in, speed: c.speed, off: !!c.off, ic: media[c.media]?.kind === 'image' ? ImageIcon : Film })).filter((x) => x.media))
  for (let r = 0; r < rowCount(p, 'A'); r++) add('A', r, p.audio.filter((x) => rowOf(x) === r).map((x) => ({ id: x.id, kind: 'audio', name: name(x.media), from: x.start, to: x.start + x.out - x.in, media: x.media, in: x.in, speed: 1, off: !!x.off, ic: AudioLines })))
  return out
}
const FIELD: Record<string, 'texts' | 'overlays' | 'clips' | 'audio' | 'adjust'> = { text: 'texts', overlay: 'overlays', clip: 'clips', audio: 'audio', adjust: 'adjust' }

export function LayersPane({ p, media, sel, setSel, at, seek, commit }: { p: Project; media: Record<string, Media>; sel: Sel; setSel: (s: Sel) => void; at: number; seek: (t: number) => void; commit: (p: Project) => void }) {
  const [q, setQ] = useState(''), [now, setNow] = useState(false), [open, setOpen] = useState<Record<string, boolean>>({}), box = useRef<HTMLDivElement>(null)
  const tracks = useMemo(() => tracksOf(p, media), [p, media]), count = tracks.reduce((n, t) => n + t.rows.length, 0), w = q.trim().toLowerCase()
  useEffect(() => () => setMark(null), [])
  useEffect(() => { if (!sel) return; const h = setTimeout(() => box.current?.querySelector(`[data-layer="${CSS.escape(sel.id)}"]`)?.scrollIntoView({ block: 'nearest' }), 60); return () => clearTimeout(h) }, [sel?.id])
  const pick = (r: Row) => { setMark(null); setSel({ kind: r.kind, id: r.id }); if (at < r.from || at >= r.to) seek(r.from + Math.min(0.05, (r.to - r.from) / 2)) }
  const flip = (r: Row) => commit({ ...p, [FIELD[r.kind]]: ((p as any)[FIELD[r.kind]] as any[]).map((x) => (x.id === r.id ? { ...x, off: !r.off } : x)) })
  const flipTrack = (t: Track) => commit({ ...p, tracks: setRowFlags({ ...FLAGS0, ...(p.tracks || {}) }, t.lane, t.row, t.lane === 'A' ? { mute: !t.hide } : { hide: !t.hide }) })
  return <div className="ly" ref={box}>
    <div className="ly-top"><div className="ly-h"><b>Layers</b><span>{count}</span><button className="nle-icon" aria-pressed={now} aria-label="Only what is on screen now" title="Only what is on screen now" onClick={() => setNow(!now)}><Radio size={15} /></button></div>
      <label className="nle-search"><Search size={13} /><input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.stopPropagation()} placeholder="Find a layer" aria-label="Find a layer" /></label></div>
    {!count && <p className="ca-note">Nothing is on the timeline yet.</p>}
    {tracks.map((t) => {
      const rows = t.rows.filter((r) => (!w || r.name.toLowerCase().includes(w)) && (!now || (at >= r.from && at < r.to)))
      if (!rows.length) return null
      const up = !!w || now || (open[t.key] ?? (t.rows.length <= 40 || t.rows.some((r) => r.id === sel?.id))), Eyes = t.lane === 'A' ? (t.hide ? VolumeX : Volume2) : t.hide ? EyeOff : Eye, said = t.lane === 'A' ? (t.hide ? 'Unmute' : 'Mute') : t.hide ? 'Show' : 'Hide'
      return <section key={t.key} data-lane={t.lane} data-off={t.hide || undefined}>
        <div className="ly-t"><button className="ly-tn" aria-expanded={up} onClick={() => setOpen({ ...open, [t.key]: !up })}><ChevronRight size={13} />{t.name}<span>{rows.length}</span></button>
          <button className="nle-icon" aria-label={`${said} ${t.name}`} title={`${said} ${t.name}`} aria-pressed={t.hide} onClick={() => flipTrack(t)}><Eyes size={14} /></button></div>
        {up && <ul>{rows.map((r) => <Item key={r.id} r={r} on={sel?.id === r.id && sel.kind !== 'trans'} at={at} pick={() => pick(r)} flip={() => flip(r)} seek={seek} />)}</ul>}
      </section>
    })}
  </div>
}

function Item({ r, on, at, pick, flip, seek }: { r: Row; on: boolean; at: number; pick: () => void; flip: () => void; seek: (t: number) => void }) {
  const sc = useSceneOf(r.kind === 'clip' || r.kind === 'overlay' ? r.media : undefined), [up, setUp] = useState(false), Ic = sc ? Code2 : r.ic, live = at >= r.from && at < r.to
  return <li>
    <div className="ly-r" data-layer={r.id} data-on={on || undefined} data-off={r.off || undefined} data-live={undefined} data-now={live || undefined}>
      {sc ? <button className="ly-x" aria-expanded={up} aria-label={up ? `Close ${r.name}` : `What is inside ${r.name}`} title="What is inside" onClick={() => setUp(!up)}><ChevronRight size={13} /></button> : <i className="ly-x" />}
      <button className="ly-n" aria-current={on || undefined} onClick={pick} title={`${sc?.name || r.name}\n${fmt(r.from)} to ${fmt(r.to)}`}><Ic size={14} /><span dir="auto">{sc?.name || r.name}</span><small>{fmt(r.from)}</small></button>
      <button className="nle-icon ly-e" aria-pressed={r.off} aria-label={r.off ? `Show ${r.name}` : `Hide ${r.name}`} title={r.off ? 'Show' : 'Hide'} onClick={flip}>{r.off ? <EyeOff size={14} /> : <Eye size={14} />}</button>
    </div>
    {sc && up && <Inside sid={sc.scene} mid={r.media!} here={(t) => seek(Math.max(r.from, Math.min(r.to - 0.02, r.from + (t - r.in) / r.speed)))} now={live ? r.in + (at - r.from) * r.speed : -1} pick={pick} />}
  </li>
}

/** The layers of one scene. */
function Inside({ sid, mid, here, now, pick }: { sid: string; mid: string; here: (t: number) => void; now: number; pick: () => void }) {
  const sc = useSceneOf(mid), rev = sc?.rev || 0, [d, setD] = useState<Tree | null>(null), [err, setErr] = useState(''), [cur, setCur] = useState('')
  useEffect(() => {
    let on = true
    const h = setTimeout(() => api<Tree>(`/api/scenes/${sid}/layers`).then((r) => { if (on) { setD(r); setErr('') } }).catch((e) => on && setErr(String(e.message || e))), rev ? 700 : 0)
    return () => { on = false; clearTimeout(h) }
  }, [sid, rev])
  const go = (x: SceneLayer, key: string, t = x.at) => { pick(); setCur(key); if (now < x.from || now > x.to || t !== x.at) here(t); setMark(x.box ? { scene: sid, box: x.box, layer: x } : null) }
  const flip = async (x: SceneLayer) => { const off = !x.off, put = (l: SceneLayer[]): SceneLayer[] => l.map((y) => (y.id === x.id ? { ...y, off } : y.layers ? { ...y, layers: put(y.layers) } : y)); setD((o) => o && { ...o, layers: put(o.layers) }); try { await post(`/api/scenes/${sid}/layers`, { layer: x.id, off }) } catch (e: any) { setD((o) => o && { ...o, layers: put(o.layers).map((y) => y) }); toast(String(e.message || e), false) } }
  if (err) return <p className="ca-note is-bad" role="alert">{err}</p>
  if (!d) return <p className="ca-note ly-wait" role="status"><Loader2 size={13} className="animate-spin" /> Reading the scene…</p>
  if (!d.layers.length) return <p className="ca-note ly-wait">This scene draws its picture in one piece.</p>
  return <Tree l={d.layers} c={{ cur, go, flip, now, sid }} deep={1} />
}
type C = { cur: string; go: (x: SceneLayer, key: string, t?: number) => void; flip: (x: SceneLayer) => void; now: number; sid: string }
const first = (x: SceneLayer): string => x.name || (x.layers || []).map(first).find(Boolean) || ''
function Tree({ l, c, deep }: { l: SceneLayer[]; c: C; deep: number }) { return <ul className="ly-in">{l.map((x) => <Leaf key={x.id} x={x} c={c} deep={deep} />)}</ul> }
function Leaf({ x, c, deep }: { x: SceneLayer; c: C; deep: number }) {
  const [up, setUp] = useState(deep < 2 && (x.layers?.length || 0) > 0), Ic = IC[x.kind] || Box, more = !!(x.layers?.length || x.says?.length), kind = SAID[x.kind] || 'Layer', name = x.name || (x.kind === 'group' && first(x) ? `${kind}: ${first(x)}` : kind)
  return <li>
    <div className="ly-r" data-on={c.cur === x.id || undefined} data-off={x.off || undefined} data-now={(c.now >= x.from && c.now <= x.to) || undefined} style={{ paddingLeft: deep * 12 }}>
      {more ? <button className="ly-x" aria-expanded={up} aria-label={up ? `Close ${name}` : `Open ${name}`} onClick={() => setUp(!up)}><ChevronRight size={13} /></button> : <i className="ly-x" />}
      <button className="ly-n" aria-current={c.cur === x.id || undefined} onClick={() => c.go(x, x.id)} title={`${kind}: ${name}\n${fmt(x.from)} to ${fmt(x.to)} in the scene`}><Ic size={13} /><span dir="auto">{name}</span>{x.says ? <small>{x.says.length}</small> : null}</button>
      {x.file && <button className="nle-icon ly-c" aria-label={`Code of ${name}`} title={`${x.file}, line ${x.line}`} onClick={() => openCode(c.sid, x.file, x.line)}><Code2 size={13} /></button>}
      {x.sure && x.kind !== 'sound' ? <button className="nle-icon ly-e" aria-pressed={x.off} aria-label={x.off ? `Show ${name}` : `Hide ${name}`} title={x.off ? 'Show' : 'Hide'} onClick={() => c.flip(x)}>{x.off ? <EyeOff size={13} /> : <Eye size={13} />}</button> : <i className="ly-e" />}
    </div>
    {up && x.says && <ul className="ly-in">{x.says.map((s, i) => <li key={i}><div className="ly-r" data-on={c.cur === `${x.id} ${i}` || undefined} data-now={(c.now >= s.from && c.now <= s.to) || undefined} style={{ paddingLeft: (deep + 1) * 12 }}><i className="ly-x" /><button className="ly-n" onClick={() => c.go(x, `${x.id} ${i}`, s.at)}><Type size={12} /><span dir="auto">{s.text}</span><small>{fmt(s.from)}</small></button></div></li>)}</ul>}
    {up && x.layers && <Tree l={x.layers} c={c} deep={deep + 1} />}
  </li>
}
