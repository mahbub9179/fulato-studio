/** The timeline: tracks, clips, trimming, markers and the playhead. */
import { isGap, placeAt } from '../studio/kit/lock'
import { STOCK_DND } from '../studio/kit/store'
import {
  Flag, Copy, Music, Plus, Scissors, Trash2, Type, Layers, Captions, X, Lock, Unlock, Volume2, VolumeX, Eye, EyeOff, Smile, SlidersHorizontal, Film,
  ChevronRight, Crosshair,
} from 'lucide-react'
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { toast } from '../api'
import { sceneOf } from '../studio/scenes'
import { trim as trimCut } from '../studio/cuts'
import { emit } from '../studio/menu/bus'
import { VW0, type Vw } from '../studio/menu/menus'
import {
  type Clip, type KF, type Ovl, type Txt, type Aud, type Media, type Project, type Mark, MARK_COLORS, chapters, type Sel, type Adj, type Cuttable,
  headBy, startBy, TRANS, clipLen, tc, type ToolKind, type Lane, type Flags, type RowLane, MAX_ROWS, rowOf, rowFlags, setRowFlags, rowCount, byRow,
  MEDIA_DND, thumb,
} from './model'
import { say, live } from './files'
import { overlapOf, starts, total } from './times'
import { Waveform } from './sound'
import { CtxMenu, type MenuItem } from './Inspector'
import { moveRow, setSolo, soloOf, working } from './tracks'
import { KeyBtn, KeyHeads, KeyLanes, keyItem, keysHeight } from './KeyRows'

export const FREE_KEY = { text: 'texts', overlay: 'overlays', adjust: 'adjust', audio: 'audio' } as const
/** Overlays and adjustment layers share their tracks. */
export const sameTrack = (key: string) => (key === 'overlays' || key === 'adjust' ? ['overlays', 'adjust'] : [key])
export const freeLen = (x: any): number => (x.dur === undefined ? x.out - x.in : x.dur)
export const freeAll = (p: Project): [keyof typeof FREE_KEY, any][] => (Object.keys(FREE_KEY) as (keyof typeof FREE_KEY)[]).flatMap((k) => (((p as any)[FREE_KEY[k]] || []) as any[]).map((o) => [k, o] as [keyof typeof FREE_KEY, any]))
/** A clip at another speed; its keyframes keep their place in the picture. */
function atSpeed(c: Clip, speed: number): Clip {
  const k = c.speed / speed
  return { ...c, speed, kf: c.kf && Object.fromEntries(Object.entries(c.kf).map(([n, l]) => [n, l!.map((x: any) => [+(x[0] * k).toFixed(3), ...x.slice(1)])])) as KF }
}
/** Extra timeline height goes to the video and audio lanes. */
const laneH = (k: Lane, base: number, height: number) => base + Math.max(0, height - 262) * (k === 'V' ? 0.6 : k === 'A' ? 0.4 : 0)
/** Every marker: go there, rename, recolor, add a note, delete; copy them as YouTube chapters. */
/** Motion tracking buttons for a text or overlay. */
export function TrackBox({ on, busy, onTrack, onClear }: { on: boolean; busy: boolean; onTrack: (face: boolean) => void; onClear: () => void }) {
  return <div className="space-y-1.5">
    <div className="grid grid-cols-2 gap-1.5">
      <button className="btn !h-8 text-[12px] justify-center" disabled={busy} onClick={() => onTrack(false)} title="Follow what is under it now"><Crosshair size={13} />Follow object</button>
      <button className="btn !h-8 text-[12px] justify-center" disabled={busy} onClick={() => onTrack(true)} title="Follow the face nearest to it"><Smile size={13} />Follow face</button>
    </div>
    {on && <button className="hud-btn !h-7 w-full justify-center !text-[12px]" disabled={busy} onClick={onClear}><X size={12} />Stop following</button>}
    <div className="text-[11px] text-[var(--nle-t3)] leading-snug">Put it on the thing to follow (or near the face) at its first frame, then {say('press', 'tap')}. It keeps the same place relative to it while it shows.</div>
  </div>
}
export function MarkerList({ at, p, t, commit, seek, close, onAdd }: {
  at: { x: number; y: number; focus?: string }; p: Project; t: number; commit: (p: Project) => void; seek: (t: number) => void; close: () => void; onAdd: () => void
}) {
  const ms = [...(p.marks || [])].sort((a, b) => a.t - b.t)
  const set = (id: string, f: Partial<Mark>) => commit({ ...p, marks: ms.map((m) => (m.id === id ? { ...m, ...f } : m)) })
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const out = (e: PointerEvent) => { if (ref.current && !ref.current.contains(e.target as Node) && !(e.target as HTMLElement).closest?.('[data-marks-btn]')) close() }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    addEventListener('pointerdown', out); addEventListener('keydown', esc)
    return () => { removeEventListener('pointerdown', out); removeEventListener('keydown', esc) }
  }, [])
  useEffect(() => { if (at.focus) ref.current?.querySelector<HTMLInputElement>(`[data-mark="${at.focus}"]`)?.select() }, [at.focus])
  const w = Math.min(340, innerWidth - 16)
  return (
    <div ref={ref} role="dialog" aria-label="Markers" className="fixed z-50 rounded-xl border border-[var(--nle-line)] bg-[var(--nle-panel)] shadow-2xl p-2.5 flex flex-col gap-2"
      style={{ width: w, left: Math.max(8, Math.min(at.x - w / 2, innerWidth - w - 8)), bottom: Math.max(8, innerHeight - at.y + 6), maxHeight: Math.min(440, at.y - 16) }}>
      <div className="flex items-center gap-2">
        <Flag size={14} className="text-[var(--nle-acc-hi)]" /><div className="font-semibold text-[13px] flex-1">Markers <span className="text-[var(--nle-t3)] font-normal">{ms.length || ''}</span></div>
        <button className="hud-btn !h-7 !px-2 !text-[12px]" onClick={onAdd}><Plus size={13} />At {tc(t).slice(0, 8)}</button>
        <button className="nle-icon !w-7 !h-7" aria-label="Close" onClick={close}><X size={14} /></button>
      </div>
      <div className="overflow-y-auto scroll-thin flex flex-col gap-1.5 min-h-0">
        {!ms.length && <div className="text-[12px] text-[var(--nle-t3)] py-3 text-center leading-relaxed">{say('No markers yet. Press M (or the flag) to mark the moment at the playhead. Shift+M jumps to the next one.', 'No markers yet. Tap the flag to mark the moment at the playhead.')}</div>}
        {ms.map((m) => (
          <div key={m.id} className={`rounded-lg border p-1.5 flex flex-col gap-1 ${Math.abs(m.t - t) < 0.05 ? 'border-[var(--nle-acc)]' : 'border-[var(--nle-line)]'}`}>
            <div className="flex items-center gap-1.5">
              <button className="text-[11px] tc text-[var(--nle-acc-hi)] hover:underline shrink-0" title="Go to this marker" onClick={() => seek(m.t)}>{tc(m.t).slice(0, 8)}</button>
              <input data-mark={m.id} className="field flex-1 min-w-0 !h-7 !text-[12px]" aria-label="Marker name" maxLength={60} defaultValue={m.name}
                onBlur={(e) => { const v = e.target.value.trim(); if (v !== m.name) set(m.id, { name: v }) }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
              <button className="nle-icon !w-7 !h-7" aria-label={`Delete marker ${m.name}`} title="Delete this marker" onClick={() => commit({ ...p, marks: ms.filter((y) => y.id !== m.id) })}><Trash2 size={13} /></button>
            </div>
            <div className="flex items-center gap-1">
              {MARK_COLORS.map(([c, name]) => <button key={c} aria-label={name} aria-pressed={m.color === c} title={name} onClick={() => set(m.id, { color: c })}
                className={`w-5 h-5 rounded-full border-2 ${m.color === c ? 'border-white' : 'border-transparent'}`} style={{ background: c }} />)}
              <button className="nle-chip !h-6 !px-1.5 !text-[11px]" aria-pressed={!!m.dur} title={m.dur ? 'Remove the length' : 'Give the marker a length: up to the playhead, or 5 seconds'} onClick={() => set(m.id, { dur: m.dur ? undefined : +(t > m.t + 0.1 ? t - m.t : 5).toFixed(3) })}>{m.dur ? m.dur.toFixed(1) + ' s' : 'Length'}</button>
              <input className="field flex-1 min-w-0 !h-6 !text-[11px] ml-1" aria-label="Marker note" maxLength={300} placeholder="Note" defaultValue={m.note || ''}
                onBlur={(e) => { const v = e.target.value.trim(); if (v !== (m.note || '')) set(m.id, { note: v }) }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
            </div>
          </div>
        ))}
      </div>
      {ms.length > 0 && <div className="flex gap-1.5">
        <button className="hud-btn flex-1 justify-center !h-7 !text-[12px]" title="Copy the markers as chapter lines for a YouTube description"
          onClick={async () => { try { await navigator.clipboard.writeText(chapters(ms)); toast('Chapters copied: paste them in the video description') } catch { toast('Could not copy', false) } }}><Copy size={13} />Copy as chapters</button>
        <button className="hud-btn !h-7 !text-[12px]" onClick={() => commit({ ...p, marks: [] })}><Trash2 size={13} />All</button>
      </div>}
    </div>
  )
}
/** The red playhead line: the only part of the timeline that moves on every frame while playing. */
type Live = { t: number; subs: Set<() => void> }
function Playhead({ live, zoom }: { live: Live; zoom: number }) {
  const t = useSyncExternalStore((f) => { live.subs.add(f); return () => { live.subs.delete(f) } }, () => live.t)
  return <div className="absolute top-0 bottom-0 w-px bg-rose-500 pointer-events-none z-[600]" style={{ left: 8 + t * zoom }}>
    <span className="nle-ph tc" style={{ transform: `translateX(${-Math.min(50, (8 + t * zoom) / 0.72)}%)` }}>{tc(t)}</span>
  </div>
}
export function Timeline({ p, media, t, zoom, sel, setSel, seek, setP, commit, marks = [], tool, flags, setFlags, snap, onRazor, zoomBy, onDrop, height = 262, onMenu, onMark, playing = false, ids, onPick, onBox, vw = VW0 }: {
  ids: Set<string>; onPick: (s: NonNullable<Sel>, range: boolean) => void; onBox: (l: string[]) => void; vw?: Vw
  playing?: boolean; height?: number; marks?: number[]; p: Project; media: Record<string, Media>; t: number; zoom: number; sel: Sel; setSel: (s: Sel) => void
  seek: (t: number) => void; setP: (p: Project) => void; commit: (p: Project, before?: Project) => void
  tool: ToolKind; flags: Flags; setFlags: (f: Flags) => void; snap: boolean; onRazor: (s: Sel, at: number) => void; zoomBy: (k: number) => void
  onDrop: (mid: string, lane: Lane, at: number) => void; onMenu?: (x: number, y: number) => void; onMark?: (id: string) => void
}) {
  const scroller = useRef<HTMLDivElement>(null), tracks = useRef<HTMLDivElement>(null), heads = useRef<HTMLDivElement>(null)
  // while playing only the playhead moves: the tracks are drawn again when something else changes or playback stops
  const live = useRef<Live>({ t, subs: new Set() }).current
  live.t = t
  useEffect(() => { live.subs.forEach((f) => f()) })
  const dur = total(p)
  const width = Math.max((dur + 5) * zoom, 600)
  const [roomW, setRoomW] = useState(0)  // the ruler and tracks fill the window, however short the video is
  useEffect(() => { const el = scroller.current; if (!el) return; const ro = new ResizeObserver(() => setRoomW(el.clientWidth - (heads.current?.offsetWidth || 0))); ro.observe(el); return () => ro.disconnect() }, [])
  const st = starts(p)
  const step = zoom > 80 ? 1 : zoom > 30 ? 2 : zoom > 12 ? 5 : 10
  const toTime = (clientX: number) => Math.max(0, (clientX - tracks.current!.getBoundingClientRect().left - 8) / zoom)
  const ovs = p.overlays || []
  const laneOf: Record<string, Lane> = { text: 'T', overlay: 'O', adjust: 'O', clip: 'V', trans: 'V', audio: 'A' }
  // snap points: playhead, every clip edge, every text / overlay / sound edge
  const points = useMemo(() => {
    const s = new Set<number>([0, t])
    st.forEach((v, i) => { s.add(v); s.add(v + clipLen(p.clips[i])) })
    p.texts.forEach((x) => { s.add(x.start); s.add(x.start + x.dur) }); ovs.forEach((o) => { s.add(o.start); s.add(o.start + o.dur) })
    p.audio.forEach((a) => { s.add(a.start); s.add(a.start + a.out - a.in) })
    ;(p.marks || []).forEach((m) => s.add(m.t))
    return Array.from(s)
  }, [p, t])
  const snapTo = (v: number, own: number[] = []) => {
    if (!snap) return v
    const lim = 8 / zoom
    let best = v, d = lim
    for (const q of points) { if (own.some((o) => Math.abs(o - q) < 1e-6)) continue; const k = Math.abs(q - v); if (k < d) { d = k; best = q } }
    return best
  }

  /** The track an item is on, and whether that track is locked. */
  const rowOfSel = (s: Sel) => { const x = s && [...p.texts, ...ovs, ...(p.adjust || []), ...p.audio].find((y) => y.id === s.id); return x ? rowOf(x) : 0 }
  const lockedSel = (s: Sel) => !!s && rowFlags(flags, laneOf[s.kind], s.kind === 'clip' || s.kind === 'trans' ? 0 : rowOfSel(s)).lock
  /** The track under the pointer (y) for an item of this kind, or its own track when the pointer is not over one (or it is locked). */
  const rowTo = (lane: RowLane, y: number, cur: number) => {
    const v = scroller.current?.querySelector('[data-row="V:0"]')?.getBoundingClientRect()
    if (v && y >= v.top && y < v.bottom) return cur  // the main video stays on top of whatever is scrolled under it
    for (const el of scroller.current?.querySelectorAll<HTMLElement>(`[data-row^="${lane}:"]`) || []) {
      const r = el.getBoundingClientRect()
      if (y >= r.top && y < r.bottom) { const n = +el.dataset.row!.split(':')[1]; return rowFlags(flags, lane, n).lock ? cur : n }
    }
    return cur
  }
  /** Generic drag: f gets the moved seconds (and the pointer) and returns the new project. */
  const dragging = (e: React.PointerEvent, s: Sel, f: (before: Project, dt: number, x: number, y: number) => Project, rows = false) => {
    e.stopPropagation(); e.preventDefault()
    if (e.button === 2) { setSel(s && ids.has(s.id) && sel ? (ids.size > 1 ? sel : s) : s); return }  // right button: select, the menu opens on contextmenu
    if (tool === 'razor' && s && s.kind !== 'trans') { if (!lockedSel(s)) onRazor(s, toTime(e.clientX)); return }
    if (s && s.kind !== 'trans' && (e.ctrlKey || e.metaKey || e.shiftKey)) return onPick(s, e.shiftKey)
    setSel(s)
    if (lockedSel(s)) return
    const before = p, ox = e.clientX
    let last = p
    // several chosen: the free items move together, and stay together at the start of the film
    const lk = s && !ids.has(s.id) && vw.linksel ? freeAll(p).find(([, x]) => x.id === s.id)?.[1].lk : undefined, mine = lk ? new Set(freeAll(p).filter(([, x]) => x.lk === lk).map(([, x]) => x.id)) : ids  // an item that was not chosen yet brings its linked ones
    const crew = rows && s && mine.has(s.id) && mine.size > 1 ? freeAll(p).filter(([k, x]) => mine.has(x.id) && !rowFlags(flags, laneOf[k], rowOf(x)).lock).map(([, x]) => x) : []
    const gang = (n: Project): Project => {
      if (crew.length < 2) return n
      const me = freeAll(n).find(([, x]) => x.id === s!.id)![1], was = crew.find((x) => x.id === s!.id)!, d = Math.max(-Math.min(...crew.map((x) => x.start)), me.start - was.start), at = new Map(crew.map((x) => [x.id, +(x.start + d).toFixed(4)]))
      const go = <X extends { id: string; start: number }>(l?: X[]) => (l || []).map((x) => (at.has(x.id) ? { ...x, start: at.get(x.id)! } : x)); return { ...n, texts: go(n.texts), overlays: go(n.overlays), adjust: go(n.adjust), audio: go(n.audio) }
    }
    const move = (ev: PointerEvent) => { if (last === p && Math.abs(ev.clientX - ox) < 3 && !rows) return; last = gang(f(before, (ev.clientX - ox) / zoom, ev.clientX, ev.clientY)); setP(last) }
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up)
      if (last === before) { if (ids.size > 1) onBox(s ? [s.id] : []) } else commit(rows ? { ...last, texts: byRow(last.texts), overlays: byRow(last.overlays || []), adjust: byRow(last.adjust || []), audio: byRow(last.audio) } : last, before)
    }
    addEventListener('pointermove', move); addEventListener('pointerup', up)
  }
  const mapC = (b: Project, id: string, f: (c: Clip) => Clip) => ({ ...b, clips: b.clips.map((c) => (c.id === id ? f(c) : c)) })
  const mapT = (b: Project, id: string, f: (c: Txt) => Txt) => ({ ...b, texts: b.texts.map((c) => (c.id === id ? f(c) : c)) })
  const mapA = (b: Project, id: string, f: (c: Aud) => Aud) => ({ ...b, audio: b.audio.map((c) => (c.id === id ? f(c) : c)) })
  const mapO = (b: Project, id: string, f: (c: Ovl) => Ovl) => ({ ...b, overlays: (b.overlays || []).map((c) => (c.id === id ? f(c) : c)) })
  const mapJ = (b: Project, id: string, f: (c: Adj) => Adj) => ({ ...b, adjust: (b.adjust || []).map((c) => (c.id === id ? f(c) : c)) })
  const maxOut = (c: Clip) => (media[c.media]?.kind === 'video' && !sceneOf(c.media)?.newest ? media[c.media].duration : 3600)  // a scene grows with its clip
  const still = (c: Clip) => media[c.media]?.kind !== 'video'
  // move a block so its start (or end) snaps
  const moved = (start: number, len: number, dt: number) => {
    const raw = Math.max(0, start + dt), a = snapTo(raw, [start, start + len]), b = snapTo(raw + len, [start, start + len]) - len
    return Math.abs(a - raw) <= Math.abs(b - raw) ? a : Math.max(0, b)
  }

  /** Roll the cut after clip k by dt seconds: clip k and k+1 change length, the total stays the same. */
  const roll = (b: Project, k: number, dt: number) => {
    const cut = st[k + 1]; return trimCut(b, media, k + 1, 'roll', snapTo(cut + dt, [cut]) - cut)
  }
  /** Rate stretch: the same footage over a longer or shorter time, by changing the speed (0.25x to 4x, as in the Speed tab). */
  const stretch = (b: Project, c: Clip, i: number, dt: number, side: 'l' | 'r') => {
    const len = clipLen(c), end = side === 'r' ? snapTo(st[i] + len + dt, [st[i] + len]) - st[i] : len - dt
    return mapC(b, c.id, (y) => atSpeed({ ...y, speed: c.speed, kf: c.kf }, +Math.max(0.25, Math.min(4, (c.out - c.in) / Math.max(0.05, end))).toFixed(3)))
  }
  const upper = (e: React.PointerEvent) => { const b = (e.currentTarget as HTMLElement).getBoundingClientRect(); return e.clientY < b.top + b.height / 2 }
  const canStretch = (c: Clip) => tool === 'stretch' && media[c.media]?.kind === 'video'
  const Handle = ({ side, on }: { side: 'l' | 'r'; on: (e: React.PointerEvent) => void }) => (
    <span onPointerDown={on} className={`absolute top-0 bottom-0 w-2 cursor-ew-resize z-10 ${side === 'l' ? 'left-0 rounded-l' : 'right-0 rounded-r'} bg-white/0 hover:bg-white/40`} />
  )
  const ring = (id: string) => (ids.has(id) ? 'nle-clip-sel' : '')
  /** Clip color and flag, from the menus. */
  const mark = (x: { col?: string; flag?: string }) => <>{x.col && <i className="nle-ctint" style={{ background: x.col }} />}{x.flag && <Flag size={11} className="nle-cflag" style={{ color: x.flag, fill: x.flag }} aria-label="Flag" />}</>
  const cursor = tool === 'trim' ? 'is-trim' : tool === 'razor' ? 'cursor-[crosshair]' : tool === 'hand' ? 'cursor-grab' : tool === 'track' ? 'cursor-e-resize' : tool === 'zoom' ? 'cursor-zoom-in' : ''
  const laneProps = (lane: Lane) => ({
    'data-lane': '1',
    onDragOver: (e: React.DragEvent) => { if ((e.dataTransfer.types.includes(MEDIA_DND) || e.dataTransfer.types.includes(STOCK_DND)) && !flags[lane].lock) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' } },
    onDrop: (e: React.DragEvent) => { const mid = e.dataTransfer.getData(MEDIA_DND), st = e.dataTransfer.getData(STOCK_DND); if (st) { e.preventDefault(); emit('stock', [st, lane, snapTo(toTime(e.clientX))]) } if (mid) { e.preventDefault(); onDrop(mid, lane, snapTo(toTime(e.clientX))) } },
  })
  const flip = (lane: Lane, row: number, k: 'lock' | 'mute' | 'hide' | 'collapse') => setFlags(setRowFlags(flags, lane, row, { [k]: !rowFlags(flags, lane, row)[k] }))
  const real = working(p, flags), quiet = Object.entries(p.mix?.s || {}).some(([k, s]) => s?.solo && !p.mix?.b?.some((b) => b.id === k))
  const dim = (lane: Lane, row = 0) => (rowFlags(real, lane, row).hide ? 'opacity-40' : '')
  // a whole track moves among its kind: drag its name, Alt+Up / Alt+Down, or its menu
  const [going, setGoing] = useState<{ k: Lane; from: number; to: number } | null>(null), [menu, setMenu] = useState<{ x: number; y: number; k: Lane; r: number } | null>(null)
  const shift = (k: Lane, from: number, to: number) => { const n = k === 'V' ? p : moveRow(p, k, from, to); if (n !== p) commit(n) }
  const upOf = (k: Lane, r: number) => (k === 'A' ? r - 1 : r + 1), downOf = (k: Lane, r: number) => (k === 'A' ? r + 1 : r - 1), can = (k: Lane, to: number) => k !== 'V' && to >= 0 && to < rowCount(p, k as RowLane)
  const grabRow = (e: React.PointerEvent, k: Lane, r: number) => {
    if (e.button || k === 'V') return
    const y0 = e.clientY; let to = r, on = false
    const mv = (ev: PointerEvent) => {
      if (!on && Math.abs(ev.clientY - y0) < 6) return
      on = true; ev.preventDefault(); let near = Infinity
      heads.current?.querySelectorAll<HTMLElement>(`[data-head^="${k}:"]`).forEach((el) => { const b = el.getBoundingClientRect(), d = Math.abs(ev.clientY - (b.top + b.height / 2)); if (d < near) { near = d; to = +el.dataset.head!.split(':')[1] } })
      setGoing({ k, from: r, to })
    }
    const end = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', end); removeEventListener('keydown', esc, true); setGoing(null) }
    const up = () => { end(); if (on) shift(k, r, to) }, esc = (ev: KeyboardEvent) => { if (ev.key === 'Escape') { ev.stopPropagation(); end() } }
    addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', end); addEventListener('keydown', esc, true)
  }
  const solo = (k: Lane, r: number) => commit(setSolo(p, k, r, !soloOf(p, flags, k, r)))
  const trackMenu = (k: Lane, r: number): MenuItem[] => {
    const f = rowFlags(flags, k, r)
    return [{ label: 'Rename', run: () => setNaming(`${k}${r + 1}`) }, ...(k === 'V' ? [] : [{ label: 'Move up', kbd: 'Alt+Up', dis: !can(k, upOf(k, r)), run: () => shift(k, r, upOf(k, r)) }, { label: 'Move down', kbd: 'Alt+Down', dis: !can(k, downOf(k, r)), run: () => shift(k, r, downOf(k, r)) }] as MenuItem[]), '-',
      { label: k === 'A' ? 'Solo: hear only this track' : 'Solo: show only this track', on: soloOf(p, flags, k, r), run: () => solo(k, r) }, ...(k === 'A' ? [] : [{ label: 'Hide', on: f.hide, run: () => flip(k, r, 'hide') }]), ...(k === 'T' ? [] : [{ label: 'Mute', on: f.mute, run: () => flip(k, r, 'mute') }]), { label: 'Lock', on: f.lock, run: () => flip(k, r, 'lock') }]
  }
  const [naming, setNaming] = useState('')
  // the rows of one item's keyframes, under its track; choosing another item while they are open shows that one's
  const [keysId, setKeys] = useState(''), shown = keysId ? keyItem(p, keysId) : null, keyLane = shown && laneOf[shown.kind], keyRow = shown && keyLane !== 'V' ? rowOfSel({ kind: shown.kind, id: shown.id }) : 0
  useEffect(() => { if (keysId && sel && sel.id !== keysId && sel.kind !== 'trans' && keyItem(p, sel.id)) setKeys(sel.id) }, [sel?.id])  // eslint-disable-line react-hooks/exhaustive-deps
  const keysOf = (k: Lane, r: number) => (shown && keyLane === k && keyRow === r && !rowFlags(flags, k, r).collapse ? shown : null), keysLock = !!shown && rowFlags(flags, keyLane!, keyRow).lock
  const keyBtn = (kind: 'clip' | 'text' | 'overlay', id: string) => { const it = keyItem(p, id); return it && <KeyBtn it={it} open={keysId === id} show={sel?.id === id} on={() => { if (keysId === id) setKeys(''); else { setSel({ kind, id }); setKeys(id) } }} /> }
  const keyLanes = (k: Lane, r: number) => { const it = keysOf(k, r); return it && <KeyLanes key={'k' + it.id} p={p} it={it} t={t} zoom={zoom} seek={seek} setP={setP} commit={commit} locked={keysLock} snap={snap} /> }
  // every track, top to bottom: text and overlay tracks with the highest on top (it is drawn above), the main video, then sound tracks.
  // Each kind also has one thin empty track (the next number): drag an item there to make a new track.
  const nRows = (k: RowLane) => Math.min(MAX_ROWS, rowCount(p, k) + 1)
  const rowsList: [Lane, number][] = [
    ...Array.from({ length: nRows('T') }, (_, i) => ['T', nRows('T') - 1 - i] as [Lane, number]),
    ...Array.from({ length: nRows('O') }, (_, i) => ['O', nRows('O') - 1 - i] as [Lane, number]),
    ['V', 0],
    ...Array.from({ length: nRows('A') }, (_, i) => ['A', i] as [Lane, number]),
  ]
  const spare = (k: Lane, r: number) => k !== 'V' && r === nRows(k as RowLane) - 1 && r === rowCount(p, k as RowLane)
  const rowH = (k: Lane, r: number) => spare(k, r) ? 14 : rowFlags(flags, k, r).collapse ? 16 : k === 'V' ? laneH('V', 58, height) : k === 'A' ? (r === 0 ? laneH('A', 50, height) : 44) : 36
  const tint = (k: Lane, r: number) => { const c = rowFlags(flags, k, r).color; return c ? { background: c + 'd9', borderColor: c } : {} }

  // The main video never leaves the window: it sticks to the top or bottom edge while the other tracks scroll behind it.
  const place = (k: Lane, r: number) => { let y = 28; for (const [a, b] of rowsList) { const h = rowH(a, b); if (a === k && b === r) return [y + 4, y + 4 + h]; y += h + 4 + keysHeight(keysOf(a, b)) } return [28, 28] }
  useLayoutEffect(() => { const el = scroller.current; if (el) el.scrollTop = Math.max(0, place('A', 0)[1] + 4 - el.clientHeight) }, [])  // start with the first sound track in view  // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {  // bring the chosen item's track out from behind the main video
    const el = scroller.current, k = sel && laneOf[sel.kind]
    if (!el || !sel || !k || k === 'V') return
    const [a, b] = place(k, rowOfSel(sel)), [v0, v1] = place('V', 0), vh = v1 - v0 + 4, half = (b - a) / 2
    const up = k === 'A' ? 28 + vh : 28, down = k === 'A' ? 0 : vh
    if (a + half < el.scrollTop + up) el.scrollTo({ top: a - up - 4, behavior: 'smooth' })
    else if (b - half > el.scrollTop + el.clientHeight - down) el.scrollTo({ top: b + down + 4 - el.clientHeight, behavior: 'smooth' })
  }, [sel?.kind, sel?.id])  // eslint-disable-line react-hooks/exhaustive-deps

  // hand tool pans, zoom tool zooms; both win over clicks on clips
  const capture = (e: React.PointerEvent) => {
    if (tool === 'zoom') { e.stopPropagation(); e.preventDefault(); zoomBy(e.altKey ? 1 / 1.4 : 1.4); return }
    if (tool === 'track' && e.button === 0 && (e.target as HTMLElement).closest('[data-row]')) {  // everything from here on, on every free track that is not locked
      e.stopPropagation(); e.preventDefault()
      const at = toTime(e.clientX), ids = new Set<string>(), before = p, ox = e.clientX; let first = Infinity, last = p
      for (const [kind, x] of freeAll(p)) if (x.start + freeLen(x) > at && !rowFlags(flags, laneOf[kind], rowOf(x)).lock) { ids.add(x.id); first = Math.min(first, x.start) }
      if (!ids.size) return toast('No text, overlay or sound from here on.', false)
      setSel(null)
      const mv = (ev: PointerEvent) => {
        const d = Math.max(-first, snapTo(first + (ev.clientX - ox) / zoom, freeAll(before).filter(([, x]) => ids.has(x.id)).flatMap(([, x]) => [x.start, x.start + freeLen(x)])) - first)
        const go = <X extends { id: string; start: number }>(l?: X[]) => (l || []).map((x) => (ids.has(x.id) ? { ...x, start: +(x.start + d).toFixed(4) } : x))
        last = { ...before, texts: go(before.texts), overlays: go(before.overlays), adjust: go(before.adjust), audio: go(before.audio) }; setP(last)
      }
      const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); if (last !== before) commit(last, before) }
      addEventListener('pointermove', mv); addEventListener('pointerup', up); return
    }
    if (tool !== 'hand') return
    e.stopPropagation(); e.preventDefault()
    const el = scroller.current!, ox = e.clientX, sx = el.scrollLeft, oy = e.clientY, sy = el.scrollTop
    const mv = (ev: PointerEvent) => { el.scrollLeft = sx - (ev.clientX - ox); el.scrollTop = sy - (ev.clientY - oy) }
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up) }
    addEventListener('pointermove', mv); addEventListener('pointerup', up)
  }

  /** A box drawn over the tracks chooses everything it touches; a plain click moves the playhead there. */
  const [band, setBand] = useState<number[] | null>(null)
  const marquee = (e: React.PointerEvent) => {
    const el = tracks.current!, o = el.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY; let on = false
    const mv = (v: PointerEvent) => { if (!on && Math.hypot(v.clientX - x0, v.clientY - y0) < 5) return; on = true; const q = el.getBoundingClientRect(), X = x0 - o.left, Y = y0 - o.top, x1 = v.clientX - q.left, y1 = v.clientY - q.top; setBand([Math.min(X, x1), Math.min(Y, y1), Math.abs(x1 - X), Math.abs(y1 - Y)]) }
    const up = (v: PointerEvent) => {
      removeEventListener('pointermove', mv); removeEventListener('pointerup', up); setBand(null)
      if (!on) { setSel(null); seek(toTime(v.clientX)); return }
      const q = el.getBoundingClientRect(), X = x0 - o.left + q.left, Y = y0 - o.top + q.top, a = Math.min(X, v.clientX), b = Math.max(X, v.clientX), c = Math.min(Y, v.clientY), d = Math.max(Y, v.clientY)
      onBox([...el.querySelectorAll<HTMLElement>('[data-id]')].filter((n) => { const z = n.getBoundingClientRect(); return z.right > a && z.left < b && z.bottom > c && z.top < d }).map((n) => n.dataset.id!))
    }
    addEventListener('pointermove', mv); addEventListener('pointerup', up)
  }
  const io = p.io && (p.io[0] !== null || p.io[1] !== null) ? [p.io[0] ?? 0, p.io[1] ?? dur] : null
  const view = useMemo(() => (
    <div ref={scroller} data-tl-scroll className="nle-tl scroll-thin" style={{ height }}><div className="nle-tl-in">
      {/* track headers */}
      <div ref={heads} className="nle-heads">
        <div className="nle-corner" />
        {rowsList.map(([k, r]) => {
          const f = rowFlags(flags, k, r), id = `${k}${r + 1}`, kind = { T: 'Text', O: 'Overlay', V: 'Video', A: 'Audio' }[k]
          if (spare(k, r)) return <div key={id} className="nle-spare-h" style={{ height: 14, marginTop: 4 }} title={`Drag a ${kind.toLowerCase()} item here to put it on a new track (${id})`}>+ {id}</div>
          const label = f.name || id
          const it = keysOf(k, r)
          return (<Fragment key={id}>
            <div className={`nle-track !gap-0.5 ${k === 'V' ? 'is-main' : ''}`} data-kind={k} data-head={`${k}:${r}`} data-moving={(going?.k === k && going.from === r) || undefined} data-drop={going?.k === k && going.to === r && going.from !== r ? (upOf(k, going.from) > going.from === r > going.from ? 'up' : 'down') : undefined}
              onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, k, r }) }} style={{ height: rowH(k, r), marginTop: 4, ...(f.color ? { '--trk': f.color } as React.CSSProperties : {}) }} title={`${kind} track ${id}${f.name ? ': ' + f.name : ''}`}>
              {k !== 'V' ? <button className="nle-icon !w-4 !h-4 shrink-0" aria-label={f.collapse ? `Expand ${label}` : `Collapse ${label}`} aria-expanded={!f.collapse} onClick={() => flip(k, r, 'collapse')}>
                <ChevronRight size={11} className={f.collapse ? '' : 'rotate-90'} /></button> : <Film size={12} className="w-4 shrink-0 text-[var(--k-v)]" aria-label="Main video" />}
              {naming === id
                ? <input autoFocus className="field !h-5 !px-1 !text-[11px] w-[52px] shrink-0" aria-label={`Name of track ${id}`} maxLength={24} defaultValue={f.name}
                    onBlur={(e) => { setNaming(''); if (e.target.value.trim() !== f.name) setFlags(setRowFlags(flags, k, r, { name: e.target.value.trim() })) }}
                    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setNaming('') }} />
                : <button className="nle-tname" title={`${label}: ${k === 'V' ? '' : 'drag to move the track, '}double-click to rename, right-click for more`} onDoubleClick={() => setNaming(id)} onPointerDown={(e) => grabRow(e, k, r)}
                    onKeyDown={(e) => { if (e.key === 'F2') setNaming(id); else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); e.stopPropagation(); const to = (e.key === 'ArrowUp' ? upOf : downOf)(k, r); if (can(k, to)) { shift(k, r, to); requestAnimationFrame(() => heads.current?.querySelector<HTMLElement>(`[data-head="${k}:${to}"] .nle-tname`)?.focus()) } } }}>{label}</button>}
              <button className="nle-tcol" aria-label={`Color of ${label}`} title="Track color (click for the next one)" data-set={!!f.color || undefined}
                onClick={() => { const cs = ['', ...MARK_COLORS.map((c) => c[0])]; setFlags(setRowFlags(flags, k, r, { color: cs[(cs.indexOf(f.color) + 1) % cs.length] })) }} />
              {!f.collapse && <>
                <button className="nle-icon nle-solo !w-5 !h-5 shrink-0" aria-pressed={soloOf(p, flags, k, r)} aria-label={`Solo ${label}`} title={k === 'A' ? `Solo: hear only ${label} (preview and export)` : `Solo: show only ${label} (preview and export)`} onClick={() => solo(k, r)}>S</button>
                <button className="nle-icon !w-5 !h-5 shrink-0" aria-pressed={f.lock} title={f.lock ? `Unlock ${label}` : `Lock ${label} (no edits)`} onClick={() => flip(k, r, 'lock')}>{f.lock ? <Lock size={12} /> : <Unlock size={12} />}</button>
                {k !== 'T' && <button className="nle-icon !w-5 !h-5 shrink-0" aria-pressed={f.mute} title={f.mute ? `Unmute ${label}` : `Mute ${label} (preview and export)`} onClick={() => flip(k, r, 'mute')}>{f.mute ? <VolumeX size={12} /> : <Volume2 size={12} />}</button>}
                {k !== 'A' && <button className="nle-icon !w-5 !h-5 shrink-0" aria-pressed={f.hide} title={f.hide ? `Show ${label}` : `Hide ${label} (preview and export)`} onClick={() => flip(k, r, 'hide')}>{f.hide ? <EyeOff size={12} /> : <Eye size={12} />}</button>}
              </>}
            </div>
            {it && <KeyHeads p={p} it={it} t={t} seek={seek} commit={commit} locked={keysLock} />}
          </Fragment>)
        })}
      </div>
      <div ref={tracks} className={`nle-tracks ${cursor}`} style={{ width: Math.max(width + 16, roomW) }} onPointerDownCapture={capture}
        onContextMenu={(e) => { e.preventDefault(); if (!(e.target === e.currentTarget || (e.target as HTMLElement).dataset.lane)) onMenu?.(e.clientX, e.clientY) }}
        onPointerDown={(e) => { if (e.target === e.currentTarget || (e.target as HTMLElement).dataset.lane) { if (e.pointerType === 'mouse' && e.button === 0) return marquee(e); setSel(null); seek(toTime(e.clientX)) } }}>
        <div data-lane="1" className="relative min-h-full">{band && <div className="nle-band" style={{ left: band[0], top: band[1], width: band[2], height: band[3] }} />}
          {/* ruler */}
          <div className="nle-ruler cursor-pointer" data-lane="1" style={{ backgroundSize: `${(step * zoom) / 5}px 5px` }}
            onPointerDown={(e) => {
              e.stopPropagation(); seek(toTime(e.clientX))
              const mv = (ev: PointerEvent) => seek(toTime(ev.clientX))
              const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up) }
              addEventListener('pointermove', mv); addEventListener('pointerup', up)
            }}>
            {Array.from({ length: Math.ceil(Math.max(width, roomW) / zoom / step) + 1 }, (_, k) => k * step).map((s) => (
              <span key={s} className="absolute bottom-0 h-3 border-l border-[color:rgba(255,255,255,0.2)] text-[11px] tc text-[var(--nle-t3)] pointer-events-none" style={{ left: 8 + s * zoom }}>
                <span className="absolute -top-3.5 left-1 whitespace-nowrap" style={{ opacity: Math.abs(s - t) * zoom < 62 ? 0 : 1 }}>{tc(s).slice(0, 8)}</span></span>
            ))}
            {io && <span className="nle-io" aria-hidden data-in={p.io![0] !== null || undefined} data-out={p.io![1] !== null || undefined} style={{ left: 8 + io[0] * zoom, width: Math.max(2, (io[1] - io[0]) * zoom) }} />}
            {(p.marks || []).map((m) => !!m.dur && <span key={'d' + m.id} className="absolute top-0 h-1.5 rounded-sm opacity-70 pointer-events-none z-10" style={{ left: 8 + m.t * zoom, width: m.dur * zoom, background: m.color }} />)}
            {(p.marks || []).map((m) => (  // markers: click to go there, drag to move, double-click to edit
              <button key={m.id} type="button" aria-label={`Marker ${m.name} at ${tc(m.t).slice(0, 8)}`} title={`${m.name}${m.note ? ' - ' + m.note : ''} (${tc(m.t).slice(0, 8)}). Drag to move, double-click to edit`}
                className="absolute top-0 z-20 -translate-x-1/2 w-3.5 h-4 cursor-pointer" style={{ left: 8 + m.t * zoom }}
                onDoubleClick={(e) => { e.stopPropagation(); onMark?.(m.id) }}
                onPointerDown={(e) => {
                  e.stopPropagation(); e.preventDefault()
                  const before = p, ox = e.clientX
                  let last = p
                  const mv = (ev: PointerEvent) => {
                    const nt = Math.max(0, snapTo(m.t + (ev.clientX - ox) / zoom, [m.t]))
                    last = { ...before, marks: (before.marks || []).map((y) => (y.id === m.id ? { ...y, t: +nt.toFixed(3) } : y)) }; setP(last)
                  }
                  const up = () => {
                    removeEventListener('pointermove', mv); removeEventListener('pointerup', up)
                    if (last !== before) commit({ ...last, marks: [...(last.marks || [])].sort((a, b) => a.t - b.t) }, before); else seek(m.t)
                  }
                  addEventListener('pointermove', mv); addEventListener('pointerup', up)
                }}>
                <svg viewBox="0 0 14 16" className="w-full h-full drop-shadow"><path d="M1 1h12v9l-6 5-6-5z" fill={m.color} stroke="rgba(0,0,0,.5)" /></svg>
              </button>
            ))}
          </div>
          {/* text tracks (highest on top) */}
          {rowsList.filter(([k]) => k === 'T').map(([, r]) => (
          <Fragment key={r}><div data-row={`T:${r}`} className={`nle-lane ${dim('T', r)} ${spare('T', r) ? 'is-spare' : ''}`} style={{ height: rowH('T', r) }} {...laneProps('T')}>
            {p.texts.filter((x) => rowOf(x) === r).map((x) => (
              <div key={x.id} data-id={x.id} className={`absolute top-0.5 bottom-0.5 nle-item is-text ${ring(x.id)} ${x.off ? 'is-off' : ''}`}
                style={{ left: 8 + x.start * zoom, width: Math.max(6, x.dur * zoom), ...tint('T', r) }}
                onPointerDown={(e) => dragging(e, { kind: 'text', id: x.id }, (b, dt, _x, py) => mapT(b, x.id, (y) => ({ ...y, start: moved(x.start, x.dur, dt), row: rowTo('T', py, r) })), true)}>
                <Handle side="l" on={(e) => dragging(e, { kind: 'text', id: x.id }, (b, dt) => mapT(b, x.id, (y) => {
                  const s = Math.max(0, Math.min(x.start + x.dur - 0.2, snapTo(x.start + dt, [x.start]))); return { ...y, ...headBy(x, s - x.start), start: s, dur: x.start + x.dur - s }
                }))} />
                {x.cap ? <Captions size={12} className="nle-item-ic" /> : <Type size={12} className="nle-item-ic" />}<span className="truncate">{x.text}</span>{mark(x)}{keyBtn('text', x.id)}
                <Handle side="r" on={(e) => dragging(e, { kind: 'text', id: x.id }, (b, dt) => mapT(b, x.id, (y) => ({ ...y, dur: Math.max(0.2, snapTo(x.start + x.dur + dt, [x.start + x.dur]) - x.start) })))} />
              </div>
            ))}
          </div>{keyLanes('T', r)}</Fragment>))}
          {/* overlay tracks (highest on top), with adjustment layers */}
          {rowsList.filter(([k]) => k === 'O').map(([, r]) => (
          <Fragment key={r}><div data-row={`O:${r}`} className={`nle-lane ${dim('O', r)} ${spare('O', r) ? 'is-spare' : ''}`} style={{ height: rowH('O', r) }} {...laneProps('O')}>
            {r === 0 && !ovs.length && !(p.adjust || []).length && !rowFlags(flags, 'O', 0).collapse && <span className="nle-lane-hint">Put a logo, picture or second video on top here</span>}
            {ovs.filter((o) => rowOf(o) === r).map((o) => {
              const m = media[o.media], top = m?.kind === 'video' && !sceneOf(o.media)?.newest ? m.duration : 36000
              return (
                <div key={o.id} data-id={o.id} data-lost={media[o.media]?.lost || undefined} title={media[o.media]?.lost ? `${media[o.media].name} is missing. The Media page can find it again.` : undefined} className={`absolute top-0.5 bottom-0.5 nle-item is-over ${ring(o.id)} ${o.off ? 'is-off' : ''}`}
                  style={{ left: 8 + o.start * zoom, width: Math.max(6, o.dur * zoom), ...tint('O', r) }}
                  onPointerDown={(e) => dragging(e, { kind: 'overlay', id: o.id }, (b, dt, _x, py) => mapO(b, o.id, (y) => ({ ...y, start: moved(o.start, o.dur, dt), row: rowTo('O', py, r) })), true)}>
                  <Handle side="l" on={(e) => dragging(e, { kind: 'overlay', id: o.id }, (b, dt) => mapO(b, o.id, (y) => {
                    const d = Math.max(Math.max(-o.start, m?.kind === 'video' ? -o.in : -o.start), Math.min(o.dur - 0.2, dt))
                    return { ...y, ...headBy(o, d), start: o.start + d, dur: o.dur - d, in: m?.kind === 'video' ? o.in + d : o.in }
                  }))} />
                  {o.key ? <Scissors size={12} className="nle-item-ic" /> : <Layers size={12} className="nle-item-ic" />}<span className="truncate">{m?.name}</span>{mark(o)}{keyBtn('overlay', o.id)}
                  <Handle side="r" on={(e) => dragging(e, { kind: 'overlay', id: o.id }, (b, dt) => mapO(b, o.id, (y) => ({ ...y, dur: Math.max(0.2, Math.min(top - o.in, o.dur + dt)) })))} />
                </div>
              )
            })}
            {(p.adjust || []).filter((j) => rowOf(j) === r).map((j) => (
              <div key={j.id} data-id={j.id} className={`absolute top-0.5 bottom-0.5 nle-item is-adj ${ring(j.id)} ${j.off ? 'is-off' : ''}`}
                style={{ left: 8 + j.start * zoom, width: Math.max(6, j.dur * zoom) }} title={j.gfx?.n.some((n) => n.k === 'show') ? 'Graphic: double-click to edit it' : 'Adjustment layer'} onDoubleClick={() => { const n = j.gfx?.n.find((x) => x.k === 'show'); if (n) emit('open', ['graphic', { t: { s: 'adj', id: j.id }, n: n.id }]) }}
                onPointerDown={(e) => dragging(e, { kind: 'adjust', id: j.id }, (b, dt, _x, py) => mapJ(b, j.id, (y) => ({ ...y, start: moved(j.start, j.dur, dt), row: rowTo('O', py, r) })), true)}>
                <Handle side="l" on={(e) => dragging(e, { kind: 'adjust', id: j.id }, (b, dt) => mapJ(b, j.id, (y) => {
                  const d = Math.max(-j.start, Math.min(j.dur - 0.2, dt)); return { ...y, ...headBy(j as Cuttable, d), start: j.start + d, dur: j.dur - d }
                }))} />
                <SlidersHorizontal size={12} className="nle-item-ic" /><span className="truncate">{j.gfx?.n.find((n) => n.k === 'show')?.name || 'Adjustment'}</span>{mark(j)}
                <Handle side="r" on={(e) => dragging(e, { kind: 'adjust', id: j.id }, (b, dt) => mapJ(b, j.id, (y) => ({ ...y, dur: Math.max(0.2, j.dur + dt) })))} />
              </div>))}
          </div>{keyLanes('O', r)}</Fragment>))}
          {/* main video lane */}
          <div data-row="V:0" className={`nle-lane is-main ${dim('V')}`} style={{ height: rowH('V', 0) }} {...laneProps('V')}>
            {p.clips.map((c, i) => {
              const m = media[c.media]
              const fx = !!(c.look?.preset || (c.motion && c.motion !== 'none') || Object.values(c.look?.adjust || {}).some(Boolean) || Object.values(c.look?.effects || {}).some(Boolean) || c.lut?.id || c.gfx?.n?.length)
              return (
                <div key={c.id} data-id={c.id} title={isGap(c) ? 'A gap: select it and press Delete to close it' : m?.lost ? `${m.name} is missing. The Media page can find it again.` : c.off ? 'Deactivated: not shown or heard' : undefined} data-lost={m?.lost || undefined} className={`absolute top-0 bottom-0 nle-vclip ${isGap(c) ? 'is-gap' : ''} ${ring(c.id)} ${c.off ? 'opacity-40 grayscale' : ''}`}
                  style={{ left: 8 + st[i] * zoom, width: Math.max(6, clipLen(c) * zoom), zIndex: i, backgroundImage: vw.thumbs !== 'none' && !isGap(c) && m && m.kind !== 'audio' ? `url(${thumb(c.media)})` : undefined, backgroundSize: 'auto 100%', backgroundRepeat: vw.thumbs === 'ends' ? 'no-repeat' : 'repeat-x', backgroundPosition: '0 16px' }}
                  onPointerDown={(e) => canStretch(c) ? dragging(e, { kind: 'clip', id: c.id }, (b, dt) => stretch(b, c, i, dt, 'r')) : tool === 'slip' || (tool === 'trim' && upper(e)) ? dragging(e, { kind: 'clip', id: c.id }, (b, dt) => mapC(b, c.id, (y) => {
                    const d = Math.max(-c.in, Math.min(maxOut(c) - c.out, dt * c.speed))  // the same length, another part of the source
                    return { ...y, in: c.in + d, out: c.out + d }
                  })) : tool === 'slide' || tool === 'trim' ? dragging(e, { kind: 'clip', id: c.id }, (b, dt) => {
                    const pv = b.clips[i - 1], nx = b.clips[i + 1]
                    if (!pv) return b  // the first clip has nothing before it to give or take time
                    let d = Math.max((pv.in + 0.1 - pv.out) / pv.speed, Math.min((maxOut(pv) - pv.out) / pv.speed, dt))
                    if (nx) d = Math.max(still(nx) ? -3600 : -nx.in / nx.speed, Math.min((nx.out - 0.1 - nx.in) / nx.speed, d))
                    d = snapTo(st[i] + d, [st[i]]) - st[i]
                    return { ...b, clips: b.clips.map((y, k) => (k === i - 1 ? { ...y, out: pv.out + d * pv.speed } : k === i + 1 && nx ? startBy(nx, still(nx), d) : y)) }
                  }) : dragging(e, { kind: 'clip', id: c.id }, (b, _dt, cx) => {  // drag to reorder
                    if (vw?.tl === 'lock') return placeAt(b, c.id, moved(st[i], clipLen(c), _dt), media)
                    const at = toTime(cx), rest = b.clips.filter((y) => y.id !== c.id)
                    let acc = 0, k = 0
                    for (; k < rest.length; k++) { const l = clipLen(rest[k]); if (at < acc + l / 2) break; acc += l }
                    const clips = [...rest]; clips.splice(k, 0, c)
                    return clips.map((y) => y.id).join() === b.clips.map((y) => y.id).join() ? b : { ...b, clips }
                  })}>
                  <div className="nle-vclip-h">{isGap(c) ? 'Gap' : <>{fx ? 'fx · ' : ''}{c.speed !== 1 ? `${c.speed}× · ` : ''}{m?.name}</>}</div>{mark(c)}{!isGap(c) && keyBtn('clip', c.id)}
                  <Handle side="l" on={(e) => canStretch(c) ? dragging(e, { kind: 'clip', id: c.id }, (b, dt) => stretch(b, c, i, dt, 'l')) : tool === 'roll' && i > 0 ? dragging(e, { kind: 'clip', id: c.id }, (b, dt) => roll(b, i - 1, dt))
                    : dragging(e, { kind: 'clip', id: c.id }, (b, dt) => mapC(b, c.id, () => startBy(c, still(c), Math.max(still(c) ? -3600 : -c.in / c.speed, Math.min(clipLen(c) - 0.1, dt)))))} />
                  <Handle side="r" on={(e) => canStretch(c) ? dragging(e, { kind: 'clip', id: c.id }, (b, dt) => stretch(b, c, i, dt, 'r')) : tool === 'roll' && i < p.clips.length - 1 ? dragging(e, { kind: 'clip', id: c.id }, (b, dt) => roll(b, i, dt))
                    : dragging(e, { kind: 'clip', id: c.id }, (b, dt) => mapC(b, c.id, (y) => ({ ...y, out: Math.min(maxOut(c), Math.max(c.in + 0.1, c.out + dt * c.speed)) })))} />
                </div>
              )
            })}
            {tool === 'trim' && p.clips.map((c, i) => i > 0 && <span key={'ro' + c.id} className="nle-rollgrip" title="Drag to roll this cut" style={{ left: 8 + st[i] * zoom }} onPointerDown={(e) => dragging(e, { kind: 'clip', id: c.id }, (b, dt) => roll(b, i - 1, dt))} />)}
            {/* transition markers between clips */}
            {p.clips.map((c, i) => {
              if (i === 0) return null
              const on = !!c.trans && c.trans.kind !== 'none'
              const ov = overlapOf(p.clips, i)
              return (
                <button key={'tr' + c.id} title={on ? `Transition: ${TRANS.find(([k]) => k === c.trans!.kind)?.[1]}` : 'Add a transition'}
                  onPointerDown={(e) => { e.stopPropagation(); setSel({ kind: 'trans', id: c.id }) }} onClick={() => setSel({ kind: 'trans', id: c.id })}
                  className={`nle-tdot absolute top-1/2 -translate-x-1/2 -translate-y-1/2 grid place-items-center ${sel?.kind === 'trans' && sel.id === c.id ? 'is-sel' : ''} ${on ? 'is-on' : ''}`}
                  style={{ left: 8 + (st[i] + ov / 2) * zoom, zIndex: 500 }}>
                  {on ? <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M2 3h6l-2 10H2zM10 3h4v10H8z" fill="currentColor" /></svg> : <Plus size={12} strokeWidth={2.6} />}
                </button>
              )
            })}
          </div>{keyLanes('V', 0)}
          {/* sound tracks */}
          {rowsList.filter(([k]) => k === 'A').map(([, r]) => (
          <div key={r} data-row={`A:${r}`} className={`nle-lane ${rowFlags(flags, 'A', r).mute || (quiet && !soloOf(p, flags, 'A', r)) ? 'opacity-50' : ''} ${spare('A', r) ? 'is-spare' : ''}`} style={{ height: rowH('A', r) }} {...laneProps('A')}>
            {r === 0 && marks.map((m, k) => <span key={k} className="absolute top-0 bottom-0 w-px bg-amber-300/70 pointer-events-none z-10" style={{ left: 8 + m * zoom }} />)}
            {r === 0 && !p.audio.length && !rowFlags(flags, 'A', 0).collapse && <span className="nle-lane-hint">Drag music or a sound here</span>}
            {p.audio.filter((a) => rowOf(a) === r).map((a) => {
              const w = Math.max(6, (a.out - a.in) * zoom)
              return (
                <div key={a.id} data-id={a.id} data-lost={media[a.media]?.lost || undefined} title={media[a.media]?.lost ? `${media[a.media].name} is missing. The Media page can find it again.` : undefined} className={`absolute top-0.5 bottom-0.5 nle-item is-sound ${ring(a.id)} ${a.off ? 'is-off' : ''}`}
                  style={{ left: 8 + a.start * zoom, width: w, ...tint('A', r) }}
                  onPointerDown={(e) => dragging(e, { kind: 'audio', id: a.id }, (b, dt, _x, py) => mapA(b, a.id, (y) => ({ ...y, start: moved(a.start, a.out - a.in, dt), row: rowTo('A', py, r) })), true)}>
                  {vw.wave && media[a.media]?.kind === 'audio' && <Waveform mid={a.media} from={a.in} to={a.out} width={w} />}
                  <span className="nle-sound-h"><Music size={11} className="inline mr-1 -mt-px" />{media[a.media]?.name}</span>{mark(a)}
                  <Handle side="l" on={(e) => dragging(e, { kind: 'audio', id: a.id }, (b, dt) => mapA(b, a.id, (y) => {
                    const d = Math.max(-a.in, -a.start, Math.min(a.out - a.in - 0.2, dt)); return { ...y, ...headBy(a as Cuttable, d), in: a.in + d, start: a.start + d }
                  }))} />
                  <Handle side="r" on={(e) => dragging(e, { kind: 'audio', id: a.id }, (b, dt) => mapA(b, a.id, (y) => ({ ...y, out: Math.min(media[a.media]?.duration || a.out, Math.max(a.in + 0.2, a.out + dt)) })))} />
                </div>
              )
            })}
          </div>))}
          {/* markers: a line down every track */}
          {(p.marks || []).map((m) => <span key={m.id} className="absolute top-7 bottom-0 w-px pointer-events-none z-10 opacity-60" style={{ left: 8 + m.t * zoom, background: m.color }} />)}
          {/* playhead */}
          <Playhead live={live} zoom={zoom} />
        </div>
      </div>
    </div></div>
  ), [p, media, zoom, sel, flags, snap, tool, height, roomW, marks.join(','), naming, keysId, playing ? -1 : t, ids, vw, band, going])  // eslint-disable-line react-hooks/exhaustive-deps
  return <>{view}{menu && <CtxMenu x={menu.x} y={menu.y} close={() => setMenu(null)} items={trackMenu(menu.k, menu.r)} />}</>
}
