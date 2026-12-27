/** The inspector: everything that can be set for the chosen clip, text, overlay or sound. */
import { KeyMoves } from './KeyRows'
import { LutChoices, type Lut as LutFile } from '../studio/lutpics'
import {
  Crosshair, Gauge, Copy, Music, Plus, Scissors, Search, Trash2, Type, Layers, X, FlipHorizontal2, FlipVertical2, Maximize, Diamond, RotateCw, SlidersHorizontal,
  Film, Image as ImageIcon, ChevronRight, RefreshCw,
} from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api, toast, useStore } from '../api'
import { FONTS, fontCss } from '../fonts'
import { FontPick } from '../studio/FontPick'
import { DesignArt, DESIGNS, DESIGN_CATS } from '../textkit/Designed'
import { onLive } from '../studio/together'
import { SceneFields, useSceneOf } from '../studio/scenes'
import type { ColorPanel as CP, CTab } from '../ColorPanel'
import { withLook } from '../studio/looks'
import { Section, Seg, Slider } from '../ui'
import { bez, kfAt, type KPt } from '../gfx/graph'
import { emit } from '../studio/menu/bus'
import { CameraMoves } from '../studio/Camera'
import { tr } from '../studio/menu/i18n'
import { bare } from '../studio/menu/ops'
import {
  type Trans, type Clip, type TF, type KP, type KF, type Txt, type Voice, type Lut, type Media, type Project, type Sel, type Adj, ADJ0, ADJ_PRESETS,
  tfOf, BLEND_MODES, EASES, type Mk, MASK_KINDS, STAR_PTS, HEART_D, ASPECTS, PRESETS, MOTIONS, TRANS, FPS, clipLen, fmt, type ITab, type VSub, thumb,
  MOTION, IN_KEYS, OUT_KEYS, LOOP_KEYS, COMBO, MoCats, inCat,
} from './model'
import { phoneOnly, TOUCH, say, here, hasVoice, live } from './files'
import { starts, total } from './times'
import { TFX, TFX_CATS, tfxStyle, OwnStyle, motionStyle, useTileClock, WORD_MOVES } from './motion'
import { TrPic, TRANS_CATS, TRANS_CAT } from './library'
import { TrackBox } from './Timeline'
import { isStab } from './effects'
import { PC_AI, openAiTool, Switch } from './aiopen'
import { later } from '../later'

const ColorPanel = later<React.ComponentProps<typeof CP>>(() => import('../ColorPanel'), 'ColorPanel'), AutoBg = later<React.ComponentProps<typeof import('./AiTools').AutoBg>>(() => import('./AiTools'), 'AutoBg')

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="grid gap-1.5"><span className="text-[12px] text-[var(--nle-t2)]">{label}</span>{children}</label>
}
const chip = (on: boolean) => `px-2 h-7 rounded-md text-xs border ${on ? 'bg-[color:#2a2d45] text-white border-[var(--nle-acc-hi)]' : 'bg-[var(--nle-card)] text-[var(--nle-t2)] border-[var(--nle-line)] hover:text-white'}`
/** Color grade + effects. `live` while a slider moves, `done` when it is let go, `now` for one-click changes. */
/** Audio settings shared by clips and audio tracks: volume, fades, clean voice. */
const VOICE_FX: [string, string][] = [['', 'None'], ['chipmunk', 'Chipmunk'], ['high', 'Higher'], ['deep', 'Deeper'], ['giant', 'Giant'], ['robot', 'Robot'],
  ['telephone', 'Telephone'], ['radio', 'Radio'], ['megaphone', 'Megaphone'], ['echo', 'Echo'], ['hall', 'Big hall'],
  ['bass', 'More bass'], ['treble', 'More treble'], ['bright', 'Bright voice'], ['warm', 'Warm voice'], ['enhance', 'Clear voice'], ['whisper', 'Whisper'], ['underwater', 'Underwater'], ['lofi', 'Lo-fi'], ['vinyl', 'Vinyl'], ['room', 'Small room'], ['stadium', 'Stadium'], ['cathedral', 'Cathedral'], ['distorted', 'Distorted'], ['alien', 'Alien'], ['monster', 'Monster'], ['tremolo', 'Wobble'],
  ['kid', 'Kid'], ['old', 'Old man'], ['elf', 'Elf'], ['troll', 'Troll'], ['cyborg', 'Cyborg'], ['ghost', 'Ghost'], ['demon', 'Demon'], ['mouse', 'Mouse'], ['bee', 'Buzzy'], ['drunk', 'Dizzy'], ['astronaut', 'Astronaut'], ['announcer', 'Announcer'], ['walkie', 'Walkie-talkie'], ['choir', 'Choir'], ['flanger', 'Flanger'], ['phaser', 'Phaser'], ['8bit', '8-bit'], ['cave', 'Cave'], ['space', 'Space']]
const VOICE_CAT: Record<string, string> = { chipmunk: 'char', high: 'char', deep: 'char', giant: 'char', robot: 'char', alien: 'char', monster: 'char', whisper: 'char',
  echo: 'place', hall: 'place', room: 'place', stadium: 'place', cathedral: 'place', underwater: 'place',
  kid: 'char', old: 'char', elf: 'char', troll: 'char', cyborg: 'char', ghost: 'char', demon: 'char', mouse: 'char', bee: 'char', drunk: 'char', astronaut: 'char', choir: 'char', cave: 'place', space: 'place' }
/** Named tiles with category chips and search: the look used across the editor's pickers. */
export function NameGrid({ items, value, set, cats, label, search = true }: {
  items: { k: string; name: string; cat?: string; icon?: React.ReactNode }[]; value: string; set: (k: string) => void
  cats?: [string, string][]; label: string; search?: boolean
}) {
  const [cat, setCat] = useState(items.find((x) => x.k && x.k === value)?.cat || cats?.[0]?.[0] || '')
  const [q, setQ] = useState('')
  const w = q.trim().toLowerCase()
  const none = items.find((x) => !x.k)
  const shown = items.filter((x) => x.k && (w ? x.name.toLowerCase().includes(w) : !cats || x.cat === cat))
  return <div className="space-y-2">
    {search && <div className="nle-search"><Search size={13} /><input aria-label={`Search ${label.toLowerCase()}`} placeholder={`Search ${items.length - (none ? 1 : 0)} ${label.toLowerCase()}…`} value={q} onChange={(e) => setQ(e.target.value)} /></div>}
    {cats && !w && <div className="nle-pills" role="tablist" aria-label={label}>{cats.map(([k, l]) => (
      <button key={k} role="tab" aria-selected={cat === k} onClick={() => setCat(k)}>{l}</button>))}</div>}
    <div className="nle-ngrid" role="radiogroup" aria-label={label}>
      {none && !w && <button role="radio" aria-checked={!value} className="nle-ntile" onClick={() => set('')}><span>{none.name}</span></button>}
      {shown.map((x) => <button key={x.k} role="radio" aria-checked={value === x.k} className="nle-ntile" onClick={() => set(x.k)} title={x.name}>{x.icon}<span>{x.name}</span></button>)}
      {!shown.length && <div className="col-span-full text-[11px] text-[var(--nle-t3)] py-2">Nothing matches.</div>}
    </div>
  </div>
}
function AudioBody({ vol, fi, fo, len, clean, canClean, voice = {}, set, done }: {
  vol: number; fi: number; fo: number; len: number; clean: boolean; canClean: boolean; voice?: Voice
  set: (ch: { volume?: number; fadeIn?: number; fadeOut?: number; denoise?: boolean; voice?: Voice }, now?: boolean) => void; done: () => void
}) {
  const room = Math.max(0.1, Math.min(10, len / 2))
  const db = (v: number) => (v <= 0.001 ? '−∞ dB' : `${(20 * Math.log10(v)).toFixed(1)} dB`)
  return <>
    <Section title="Basic" onReset={vol !== 1 || fi || fo ? () => set({ volume: 1, fadeIn: 0, fadeOut: 0 }, true) : undefined}>
      <Slider label="Volume" value={vol} def={1} min={0} max={2} step={0.01} fmt={db} track="linear-gradient(90deg,#2a2a2a,#c98a2b 50%,#ff7a5c)" onChange={(v) => set({ volume: v })} onCommit={done} />
      <Slider label="Fade in" value={Math.min(fi, room)} min={0} max={room} step={0.05} fmt={(v) => `${v.toFixed(2)} s`} onChange={(v) => set({ fadeIn: +v.toFixed(2) })} onCommit={done} />
      <Slider label="Fade out" value={Math.min(fo, room)} min={0} max={room} step={0.05} fmt={(v) => `${v.toFixed(2)} s`} onChange={(v) => set({ fadeOut: +v.toFixed(2) })} onCommit={done} />
    </Section>
    {canClean && <>
      <Section title="Voice">
        <Switch on={clean} set={(v) => set({ denoise: v }, true)} label="Reduce noise" note="Removes hum, hiss and background noise." />
        <Switch on={!!voice.loud || clean} disabled={clean} set={(v) => set({ voice: { ...voice, loud: v } }, true)} label="Normalize loudness"
          note={clean ? 'Already done by Reduce noise.' : 'Brings the sound to a steady, standard loudness (−14 LUFS).'} />
        <Switch on={!!voice.vclean} set={(v) => set({ voice: { ...voice, vclean: v || undefined } }, true)} label="Voice clean-up"
          note="Takes out rumble, lowers background noise, softens sharp “s” sounds and evens the level." />
      </Section>
      <Section title="Equalizer" onReset={voice.eq?.some((g) => g) ? () => set({ voice: { ...voice, eq: undefined } }, true) : undefined}>
        <div className="flex flex-wrap gap-1">{EQ_PRESETS.map(([l, g]) => <button key={l} className="nle-chip !h-6 !px-2 !text-[11px]"
          aria-pressed={(voice.eq || [0, 0, 0]).every((x, i) => x === g[i])} onClick={() => set({ voice: { ...voice, eq: g.some((x) => x) ? g : undefined } }, true)}>{l}</button>)}</div>
        {(['Bass', 'Mid', 'Treble'] as const).map((l, i) => <MixSlider key={l} label={l} value={(voice.eq || [0, 0, 0])[i]} min={-12} max={12} step={0.5} def={0}
          fmt={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`} set={(v) => { const g = [...(voice.eq || [0, 0, 0])] as [number, number, number]; g[i] = v; set({ voice: { ...voice, eq: g.some((x) => x) ? g : undefined } }, true) }} />)}
        <div className="text-[11px] text-[var(--nle-t3)] leading-snug">Bass below 250 Hz, mid around 1 kHz, treble above 5 kHz.</div>
      </Section>
      <Section title="Dynamics" onReset={voice.comp || voice.lim ? () => set({ voice: { ...voice, comp: undefined, lim: undefined } }, true) : undefined}>
        <MixSlider label="Compressor" value={voice.comp || 0} min={0} max={1} step={0.05} def={0} fmt={(v) => (v ? `${Math.round(v * 100)}%` : 'Off')}
          set={(v) => set({ voice: { ...voice, comp: v || undefined } }, true)} />
        <div className="text-[11px] text-[var(--nle-t3)] leading-snug -mt-1">Brings loud and quiet parts closer together.</div>
        <Switch on={!!voice.lim} set={(v) => set({ voice: { ...voice, lim: v || undefined } }, true)} label="Limiter" note="Keeps peaks under about −1 dB, so nothing clips." />
      </Section>
      <Section title="Space" onReset={voice.rev || voice.echo ? () => set({ voice: { ...voice, rev: undefined, echo: undefined } }, true) : undefined}>
        <MixSlider label="Reverb" value={voice.rev || 0} min={0} max={1} step={0.05} def={0} fmt={(v) => (v ? `${Math.round(v * 100)}%` : 'Off')} set={(v) => set({ voice: { ...voice, rev: v || undefined } }, true)} />
        <MixSlider label="Echo" value={voice.echo || 0} min={0} max={1} step={0.05} def={0} fmt={(v) => (v ? `${Math.round(v * 100)}%` : 'Off')} set={(v) => set({ voice: { ...voice, echo: v || undefined } }, true)} />
      </Section>
      <Section title="Voice changer" onReset={voice.fx ? () => set({ voice: { ...voice, fx: undefined } }, true) : undefined}>
        <NameGrid label="Voice changer" value={voice.fx || ''} set={(k) => set({ voice: { ...voice, fx: k || undefined } }, true)}
          cats={[['filter', 'Voice filters'], ['char', 'Characters'], ['place', 'Places']]}
          items={VOICE_FX.map(([k, l]) => ({ k, name: l, cat: VOICE_CAT[k] || 'filter' }))} />
      </Section>
      <Section title="Channels">
        <Seg label="Channels" value={voice.ch || 'both'} set={(k) => set({ voice: { ...voice, ch: k === 'both' ? undefined : k as Voice['ch'] } }, true)}
          items={[['both', 'Stereo'], ['left', 'Use left'], ['right', 'Use right'], ['mono', 'Mono']]} />
        <div className="text-[11px] text-[var(--nle-t3)] leading-snug">Fixes a voice recorded on one side only.</div>
      </Section>
      {(hasVoice(voice) || clean) && <div className="text-[11px] text-[var(--nle-t3)] leading-snug">{phoneOnly() ? 'Plays live and goes into the export. Your file is not changed.' : `The changed sound is made once on ${here()} (your file is not changed); the first play can take a few seconds.`}</div>}
    </>}
  </>
}
const EQ_PRESETS: [string, [number, number, number]][] = [['Flat', [0, 0, 0]], ['Voice clarity', [-3, 2, 4]], ['Podcast', [2, -1, 3]], ['Bass boost', [6, 0, 0]],
  ['Warm', [3, 0, -3]], ['Bright', [-1, 0, 5]], ['Cut rumble', [-8, 0, 0]], ['Music', [3, -1, 2]]]
/** A slider whose change is applied when it is let go (each change makes a new sound file). */
function MixSlider({ label, value, min, max, step, def, fmt, set }: { label: string; value: number; min: number; max: number; step: number; def: number; fmt: (v: number) => string; set: (v: number) => void }) {
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  return <Slider label={label} value={v} def={def} min={min} max={max} step={step} fmt={fmt} onChange={setV} onCommit={() => { if (v !== value) set(+v.toFixed(2)) }} />
}
const RAMP_PRESETS: [string, string, number[]][] = [
  ['montage', 'Montage', [1, 3, 0.4, 3, 1]], ['hero', 'Hero', [2.5, 2.5, 0.3, 2.5, 2.5]], ['bullet', 'Bullet', [3, 0.25, 0.25, 0.25, 3]],
  ['jump', 'Jump cut', [1, 1, 6, 1, 1]], ['flash-in', 'Flash in', [5, 2, 1, 1, 1]], ['flash-out', 'Flash out', [1, 1, 1, 2, 5]],
]
/** Same smoothing as the export (studio.ramp_speed). */
const rampAt = (pts: number[], u: number) => {
  const x = Math.max(0, Math.min(1, u)) * (pts.length - 1), i = Math.min(Math.floor(x), pts.length - 2), k = (1 - Math.cos((x - i) * Math.PI)) / 2
  return pts[i] + (pts[i + 1] - pts[i]) * k
}
function RampGraph({ pts, w = 112, h = 44 }: { pts: number[]; w?: number; h?: number }) {
  const y = (v: number) => h / 2 - (Math.log2(v) / Math.log2(8)) * (h / 2 - 3)
  const d = Array.from({ length: 41 }, (_, i) => `${i ? 'L' : 'M'}${(i / 40 * w).toFixed(1)},${y(rampAt(pts, i / 40)).toFixed(1)}`).join('')
  return <svg viewBox={`0 0 ${w} ${h}`} className="w-full block" aria-hidden><line x1={0} x2={w} y1={h / 2} y2={h / 2} stroke="#3a3a3a" strokeDasharray="2 3" />
    <path d={d} fill="none" stroke="var(--nle-acc-hi)" strokeWidth={1.5} /></svg>
}
/** Speed: constant (preview and export) or a curve preset (a speed-ramped copy made on this PC). */
function SpeedBody({ c, video, busy, set, done, onRamp }: { c: Clip; video: boolean; busy: boolean; set: (v: number, now?: boolean) => void; done: () => void; onRamp: (n: string | null) => void }) {
  const [mode, setMode] = useState<'normal' | 'curve' | 'smooth'>(c.ramp ? (c.ramp.name.startsWith('smooth-') ? 'smooth' : 'curve') : 'normal')
  return <>
    <Seg label="Speed mode" value={mode} set={setMode} items={([['normal', 'Normal'], ['curve', 'Curve'], ['smooth', 'Smooth slow']] as ['normal' | 'curve' | 'smooth', string][])} />
    {mode === 'smooth' ? <Section title="Smooth slow motion">
      {!video ? <div className="text-[12px] text-[var(--nle-t2)]">Smooth slow motion works on video clips.</div> : <>
        <div className="grid grid-cols-4 gap-1">
          <button className="nle-chip" aria-pressed={!c.ramp} disabled={busy} onClick={() => onRamp(null)}>Off</button>
          {[2, 4, 8].map((k) => <button key={k} className="nle-chip" aria-pressed={c.ramp?.name === `smooth-${k}`} disabled={busy} onClick={() => onRamp(`smooth-${k}`)}
            title={`${k} times slower, with ${k - 1} new frame${k > 2 ? 's' : ''} made between each pair`}>{k}× slower</button>)}
        </div>
        <div className="text-[12px] text-[var(--nle-t3)] leading-snug">New in-between frames are made from the motion between frames (optical flow), so the slow part plays smooth instead of stepping. Works on up to 20 seconds of the clip. Your file is not changed.</div>
      </>}
    </Section> : <>
    {mode === 'normal' ? <Section title="Constant speed">
      {c.ramp ? <div className="text-[12px] text-[var(--nle-t2)]">This clip has curve speed. Set the curve to None to use a constant speed.</div> : <>
        <Slider label="Speed" value={c.speed} def={1} min={0.25} max={4} step={0.05} fmt={(v) => `${v.toFixed(2)}×`} onChange={(v) => set(v)} onCommit={done} />
        <div className="grid grid-cols-5 gap-1">{[0.5, 1, 1.5, 2, 3].map((v) => (
          <button key={v} className="nle-chip" aria-pressed={c.speed === v} onClick={() => set(v, true)}>{v}×</button>))}</div>
        <div className="text-[12px] text-[var(--nle-t3)] tc">{fmt(clipLen(c))} on the timeline</div>
      </>}
    </Section> : <Section title="Curve">
      {!video ? <div className="text-[12px] text-[var(--nle-t2)]">Curve speed works on video clips.</div> : <>
        <div className="grid grid-cols-2 gap-1.5">
          <button className="fx-card w-full" aria-pressed={!c.ramp} disabled={busy} onClick={() => onRamp(null)}>
            <div className="h-[44px] grid place-items-center text-[11px] text-[var(--nle-t3)]">Constant</div><span>None</span></button>
          {RAMP_PRESETS.map(([k, l, pts]) => (
            <button key={k} className="fx-card w-full" aria-pressed={c.ramp?.name === k} disabled={busy} onClick={() => onRamp(k)} title={`Apply ${l}`}>
              <div className="px-1 pt-1"><RampGraph pts={pts} /></div><span>{l}</span></button>))}
        </div>
        <div className="text-[12px] text-[var(--nle-t3)] leading-snug">Makes a speed-ramped copy (your file is not changed). The line shows speed over the clip: above the middle is faster.</div>
      </>}
    </Section>}</>}
  </>
}
/** LUT import and choice for one clip. The look is baked into a copy on this PC, so the preview matches the export. */
function LutBox({ lut, keyed, set }: { lut?: Lut; keyed: boolean; set: (l: Lut | undefined) => void }) {
  const [list, setList] = useState<LutFile[]>([])
  const [busy, setBusy] = useState(false)
  const conn = useStore((s) => s.conn)
  const load = () => api('/api/video/studio/luts').then((r: any) => setList(r.luts || [])).catch(() => {})
  useEffect(() => { load() }, [])
  const add = async (f?: File) => {
    if (!f || !conn) return
    setBusy(true)
    try {
      if (phoneOnly()) { const { lut: l } = await (await import('../phoneStudioApi')).addLut(f); setList((x) => [...x, l]); set({ id: l.id, amt: 1 }); toast(`LUT “${l.name}” added`); setBusy(false); return }
      const res = await fetch(`${conn.base}/api/video/studio/luts`, { method: 'POST', body: f,
        headers: { 'X-Token': conn.token, 'X-Session': localStorage.getItem('session') || '', 'X-Filename': encodeURIComponent(f.name) } })
      const r = await res.json()
      if (!res.ok) throw new Error(r.error || 'Import failed')
      setList((x) => [...x, r.lut]); set({ id: r.lut.id, amt: 1 }); toast(`LUT “${r.lut.name}” added`)
    } catch (e: any) { toast(e.message || String(e)) }
    setBusy(false)
  }
  const del = async (id: string) => {
    try { await api(`/api/video/studio/luts/${id}`, { method: 'DELETE' }); setList((x) => x.filter((y) => y.id !== id)); if (lut?.id === id) set(undefined) } catch (e: any) { toast(e.message || String(e)) }
  }
  const cur = list.find((x) => x.id === lut?.id)
  return <Section title="LUT" open={!!lut} onReset={lut ? () => set(undefined) : undefined}>
    {keyed ? <div className="text-[12px] text-[var(--nle-t3)]">Turn off Chroma key to use a LUT on this clip.</div> : <>
      <div className="flex gap-1.5">
        <select className="field !h-8 flex-1 min-w-0" aria-label="LUT" value={lut?.id || ''} onChange={(e) => set(e.target.value ? { id: e.target.value, amt: lut?.amt ?? 1 } : undefined)}>
          <option value="">None</option><LutChoices l={list} /></select>
        <label className={`hud-btn !h-8 cursor-pointer ${busy ? 'opacity-50 pointer-events-none' : ''}`} title="Import a .cube LUT file"><Plus size={13} />Import
          <input type="file" accept=".cube" className="hidden" onChange={(e) => { add(e.target.files?.[0]); e.target.value = '' }} /></label>
      </div>
      {lut && <div className="grid grid-cols-4 gap-1">{[0.25, 0.5, 0.75, 1].map((a) => (
        <button key={a} className="nle-chip !h-8" aria-pressed={lut.amt === a} onClick={() => set({ ...lut, amt: a })}>{a * 100}%</button>))}</div>}
      {cur && !cur.ours && <button className="text-[11px] text-[var(--nle-t3)] hover:text-rose-300 self-start" onClick={() => del(cur.id)}>Remove “{cur.name}” from my LUTs</button>}
      <div className="text-[11px] text-[var(--nle-t3)] leading-snug">{lut ? phoneOnly() ? 'Your file is not changed. Color settings below still apply on top.' : `Baked into a copy on ${here()} (your file is not changed); a long clip takes a moment. Color settings below still apply on top.` : 'Choose one of the ready LUTs, or import a 3D .cube file from any camera or grading app.'}</div>
    </>}
  </Section>
}
/** Small drawn icons for the align buttons. */
function AlignIcon({ l }: { l: string }) {
  const v = l === 'Top' || l === 'Middle' || l === 'Bottom', at = l === 'Left' || l === 'Top' ? 2 : l === 'Right' || l === 'Bottom' ? 14 : 8
  return <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden fill="currentColor">
    {v ? <><rect x="0" y={at - 0.5} width="16" height="1" opacity=".55" /><rect x="3" y={Math.max(1, Math.min(9, at - 3))} width="4" height="6" rx="1" /><rect x="9" y={Math.max(1, Math.min(11, at - 2))} width="4" height="4" rx="1" /></>
      : <><rect x={at - 0.5} y="0" width="1" height="16" opacity=".55" /><rect x={Math.max(1, Math.min(9, at - 3))} y="3" width="6" height="4" rx="1" /><rect x={Math.max(1, Math.min(11, at - 2))} y="9" width="4" height="4" rx="1" /></>}
  </svg>
}
/** What "Paste attributes" can copy, in groups (CapCut-style). */
export const ATTR_GROUPS: [string, (keyof Clip)[]][] = [['Color & filter', ['look', 'lut']], ['Effects', ['efx']], ['Mask', ['mk']], ['Animation', ['ca', 'motion', 'kf']],
  ['Transform', ['tf', 'fit', 'bgblur', 'fx', 'fy']], ['Audio', ['volume', 'denoise', 'voice', 'fadeIn', 'fadeOut']], ['Speed', ['speed']]]
export type MenuItem = '-' | { label: string; kbd?: string; run?: () => void; dis?: boolean; on?: boolean; sub?: MenuItem[] }
/** Right-click menu: keyboard navigable, closes on outside click or Escape, stays inside the window. */
export function CtxMenu({ x, y, items, close }: { x: number; y: number; items: MenuItem[]; close: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ x, y })
  useLayoutEffect(() => {
    const r = ref.current!.getBoundingClientRect()
    setPos({ x: Math.min(x, innerWidth - r.width - 8), y: Math.max(8, Math.min(y, innerHeight - r.height - 8)) })
    ref.current!.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
  }, [x, y])
  useEffect(() => {
    const off = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) close() }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); close() }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); e.stopPropagation()
        const bs = [...ref.current!.querySelectorAll<HTMLButtonElement>(':scope > button:not(:disabled), :scope > .sub > button:not(:disabled)')]
        const i = bs.indexOf(document.activeElement as HTMLButtonElement)
        bs[(i + (e.key === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length]?.focus()
      }
    }
    addEventListener('pointerdown', off, true); addEventListener('keydown', key, true); addEventListener('blur', close); addEventListener('resize', close)
    return () => { removeEventListener('pointerdown', off, true); removeEventListener('keydown', key, true); removeEventListener('blur', close); removeEventListener('resize', close) }
  }, [])
  const list = (its: MenuItem[]) => its.map((it, i) => it === '-' ? <hr key={i} />
    : it.sub && !it.dis ? <div key={it.label} className="sub"><button aria-haspopup="menu" onClick={(e) => e.currentTarget.parentElement!.classList.toggle('open')}>{it.label}<ChevronRight size={13} className="ml-auto text-[#8c8c8c]" /></button>
      <div role="menu" className="nle-ctx">{list(it.sub)}</div></div>
      : <button key={it.label} role="menuitem" disabled={it.dis} onClick={() => { close(); it.run?.() }}>
        <span className="w-3 text-[var(--nle-acc-hi)]">{it.on ? '✓' : ''}</span>{it.label}{it.kbd && <kbd>{it.kbd}</kbd>}</button>)
  return <div ref={ref} role="menu" className="nle-ctx" style={{ left: pos.x, top: pos.y }} onContextMenu={(e) => e.preventDefault()}>{list(items)}</div>
}
/** The Color panel remembers its last tab for each clip. */
const CTABS = new Map<string, CTab>()
function TransEditor({ p, c, onNow, onLive, done }: { p: Project; c: Clip; onNow: (tr: Trans) => void; onLive: (tr: Trans) => void; done: () => void }) {
  const i = p.clips.findIndex((x) => x.id === c.id), [cat, setCat] = useState('all')
  if (i <= 0) return <div className="text-[11px] text-slate-500">The first clip has nothing before it to blend from.</div>
  const tr = c.trans || { kind: 'none', dur: 0.5 }
  const room = Math.max(0.1, Math.min(clipLen(p.clips[i - 1]), clipLen(c)) - 0.05)
  return <>
    {tr.kind !== 'none' && <Slider label="Length" value={Math.min(tr.dur, room)} def={Math.min(0.5, room)} min={0.1} max={Math.min(2, room)} step={0.05}
      fmt={(v) => `${v.toFixed(2)} s`} onChange={(v) => onLive({ ...tr, dur: v })} onCommit={done} />}
    <div className="flex flex-wrap gap-1" role="group" aria-label="Kinds of transition">{([['all', 'All'], ...TRANS_CATS] as [string, string][]).map(([k, n]) => (
      <button key={k} className="nle-chip" aria-pressed={cat === k} onClick={() => setCat(k)}>{n}</button>))}</div>
    <div className="grid grid-cols-[repeat(auto-fill,minmax(76px,1fr))] gap-x-1.5 gap-y-2">{TRANS.filter(([k]) => k === 'none' || cat === 'all' || TRANS_CAT[k]?.includes(cat)).map(([k, n]) => (
      <div key={k} className="nle-lib"><button className="nle-lib-art" aria-pressed={tr.kind === k} aria-label={n} title={n} onClick={() => onNow({ kind: k, dur: Math.min(tr.dur, room) })}><TrPic k={k} /></button>
        <div className="nle-lib-name">{n}</div></div>))}</div>
  </>
}
const SWATCHES = ['#ffffff', '#000000', '#facc15', '#f97316', '#ef4444', '#ec4899', '#a855f7', '#3b82f6', '#22c55e']
/** A motion tile: the real animation (the same maths as the stage), always playing. */
function MotionTile({ k, kind, on, pick, art }: { k: string; kind: 'in' | 'out' | 'loop' | 'combo'; on: boolean; pick: () => void; art?: boolean }) {
  const [box, now] = useTileClock<HTMLButtonElement>(k !== 'none'), hot = true
  const lt = now % (kind === 'loop' ? 4 : kind === 'combo' ? 3.6 : 1.7)
  const cb = kind === 'combo' ? COMBO[k] : undefined
  const name = k === 'none' ? 'None' : k === 'words' ? 'Word by word' : k === 'letters' ? 'Letter by letter' : cb ? cb.name : MOTION[kind as 'in'][k]?.name || k
  const m = cb ? { anim: cb.in, out: cb.out, loop: cb.loop } : kind === 'in' ? { anim: k === 'words' || k === 'letters' ? 'pop' : k, out: 'none' } : kind === 'out' ? { anim: 'none', out: k } : { anim: 'none', out: 'none', loop: k }
  const st = hot && k !== 'none' ? motionStyle(m, kind === 'out' ? lt - 0.4 : lt, kind === 'out' ? 0.9 : kind === 'loop' ? 60 : cb ? 3.4 : 9, 0.35) : { outer: {}, inner: {} }
  return <button ref={box} className="nle-tile" aria-pressed={on} onClick={pick} title={name}>
    <b className="grid place-items-center" style={{ perspective: 300 }}><span style={{ display: 'inline-block', ...st.outer }}><span style={{ display: 'inline-block', ...st.inner }}>{art ? <i className="nle-mini" /> : 'Aa'}</span></span></b>
    <span>{name}</span></button>
}
/** Clip animation: moves the whole picture (same values as the export, studio.py #a{i}). */
function MaskIcon({ s }: { s: string }) {
  const p = s === 'line' ? <rect x="2" y="12" width="20" height="10" /> : s === 'mirror' ? <rect x="2" y="8" width="20" height="8" />
    : s === 'circle' ? <circle cx="12" cy="12" r="8" /> : s === 'rect' ? <rect x="4" y="6" width="16" height="12" rx="1" />
      : s === 'star' ? <polygon transform="translate(12 12.5) scale(20)" points={STAR_PTS} /> : s === 'heart' ? <path transform="translate(12 12) scale(19)" d={HEART_D} />
        : <path d="M5 5l14 14" stroke="currentColor" strokeWidth="2" fill="none" />
  return <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="1" y="1" width="22" height="22" rx="3" fill="none" stroke="currentColor" strokeOpacity=".35" />{p}</svg>
}
function ClipAnimPicker({ c, set }: { c: Clip; set: (ca: Clip['ca']) => void }) {
  const [part, setPart] = useState<'in' | 'out' | 'combo'>('in')
  const [cat, setCat] = useState('all')
  const ca = c.ca || {}
  const combo = Object.entries(COMBO).find(([, v]) => v.in === ca.in && v.out === ca.out && (v.loop || '') === (ca.loop || ''))?.[0]
  const keys = (part === 'in' ? ['none', ...IN_KEYS] : part === 'out' ? ['none', ...OUT_KEYS] : ['none', ...Object.keys(COMBO), ...LOOP_KEYS.map((k) => 'loop:' + k)]).filter(inCat(part, cat))
  const cur = part === 'in' ? ca.in || 'none' : part === 'out' ? ca.out || 'none' : combo || (ca.loop && !ca.in && !ca.out ? 'loop:' + ca.loop : 'none')
  const pick = (k: string) => set(k === 'none' ? (part === 'in' ? { ...ca, in: undefined } : part === 'out' ? { ...ca, out: undefined } : {})
    : part === 'in' ? { ...ca, in: k } : part === 'out' ? { ...ca, out: k } : k.startsWith('loop:') ? { loop: k.slice(5) } : { in: COMBO[k].in, out: COMBO[k].out, loop: COMBO[k].loop })
  return <>
    <div className="nle-seg2 flex" role="tablist">{([['in', `In · ${IN_KEYS.length}`], ['out', `Out · ${OUT_KEYS.length}`], ['combo', `Combo · ${Object.keys(COMBO).length + LOOP_KEYS.length}`]] as const).map(([k, l]) => (
      <button key={k} role="tab" aria-selected={part === k} aria-pressed={part === k} className="flex-1" onClick={() => setPart(k)}>{l}</button>))}</div>
    {part !== 'combo' && <MoCats kind={part} cat={cat} set={setCat} />}
    <div className="text-[11px] text-[var(--nle-t3)]">{part === 'in' ? 'How the clip comes in.' : part === 'out' ? 'How the clip leaves at its end.' : 'A move for the whole clip.'} Point at one to see it.</div>
    <div className="grid grid-cols-[repeat(auto-fill,minmax(68px,1fr))] gap-1.5">{keys.map((k) => (
      <MotionTile key={k} art k={k.startsWith('loop:') ? k.slice(5) : k} kind={k.startsWith('loop:') ? 'loop' : part} on={cur === k} pick={() => pick(k)} />))}</div>
  </>
}
function MotionPicker({ x, set }: { x: Pick<Txt, 'anim' | 'out' | 'loop'>; set: (ch: Partial<Txt>) => void }) {
  const [part, setPart] = useState<'in' | 'out' | 'loop'>('in')
  const [cat, setCat] = useState('all')
  const keys = (part === 'in' ? ['none', ...IN_KEYS, 'words', 'letters'] : part === 'out' ? ['none', ...OUT_KEYS] : ['none', ...LOOP_KEYS]).filter((k) => k === 'words' || k === 'letters' ? cat === 'all' || cat === 'basic' : inCat(part, cat)(k))
  const cur = part === 'in' ? x.anim : part === 'out' ? (x.out || (x.anim !== 'none' ? 'fade' : 'none')) : (x.loop || 'none')
  return <>
    <div className="nle-seg2 flex" role="tablist">{([['in', `In · ${IN_KEYS.length + 2}`], ['out', `Out · ${OUT_KEYS.length}`], ['loop', `Loop · ${LOOP_KEYS.length}`]] as const).map(([k, l]) => (
      <button key={k} role="tab" aria-selected={part === k} aria-pressed={part === k} className="flex-1" onClick={() => setPart(k)}>{l}</button>))}</div>
    {part !== 'loop' && <MoCats kind={part} cat={cat} set={setCat} />}
    <div className="text-[11px] text-[var(--nle-t3)]">{part === 'in' ? 'How it comes on screen.' : part === 'out' ? 'How it leaves at the end.' : 'Keeps moving while it is on screen.'} Point at one to see it.</div>
    <div className="grid grid-cols-4 gap-1.5">{keys.map((k) => (
      <MotionTile key={k} k={k} kind={part} on={cur === k} pick={() => set(part === 'in' ? { anim: k } : part === 'out' ? { out: k } : { loop: k === 'none' ? '' : k })} />))}</div>
  </>
}
function Swatches({ value, set, done, label }: { value: string; set: (v: string, now?: boolean) => void; done: () => void; label: string }) {
  return <div className="flex items-center gap-1.5 flex-wrap" role="radiogroup" aria-label={label}>
    {SWATCHES.map((k) => <button key={k} role="radio" aria-checked={value.toLowerCase() === k} title={k} className="nle-sw" style={{ background: k }} onClick={() => set(k, true)} />)}
    <label className="nle-sw nle-sw-pick" title="Any color"><input type="color" aria-label={`${label}: any color`} value={value || '#ffffff'} onChange={(e) => set(e.target.value)} onBlur={done} /></label>
  </div>
}
function TextBody({ x, set, done, tools, onAllCaps, track }: {
  x: Txt; set: (ch: Partial<Txt>, now?: boolean) => void; done: () => void; tools: React.ReactNode; onAllCaps?: () => void; track?: React.ReactNode
}) {
  const pct = (v: number) => `${Math.round(v * 100)}`
  return <>
    <Section title={x.cap ? 'Caption' : 'Text'} badge={x.cap ? <span className="nle-badge">auto</span> : undefined}>
      <textarea dir="auto" spellCheck aria-label="Text" className="field bn min-h-[64px]" value={x.text} onChange={(e) => set({ text: e.target.value })} onBlur={done} />
      {x.cap && onAllCaps && <button className="hud-btn w-full justify-center" onClick={onAllCaps}>Use this style for every caption</button>}
    </Section>
    <Section title="Font">
      <div className="grid grid-cols-3 gap-1.5">{FONTS.map(([f, l]) => (
        <button key={f} className="nle-tile" aria-pressed={x.font === f} onClick={() => set({ font: f }, true)} title={l}>
          <b style={{ fontFamily: fontCss(f) }}>{f === 'bangla' ? 'अआ' : 'Aa'}</b><span>{l}</span></button>))}</div>
      <FontPick className="field w-full" label="More fonts" v={x.font} set={(v) => set({ font: v }, true)} />
      <Slider label="Size" value={x.size} def={80} min={20} max={260} step={1} fmt={(v) => `${Math.round(v)}`} onChange={(v) => set({ size: v })} onCommit={done} />
    </Section>
    <Section title="Style" onReset={() => set({ color: '#ffffff', bg: '', stroke: true }, true)}>
      <div className="text-[12px] text-[var(--nle-t3)]">Fill</div>
      <Swatches value={x.color} set={(v, now) => set({ color: v }, now)} done={done} label="Text color" />
      <Switch on={x.stroke} set={(v) => set({ stroke: v }, true)} label="Outline" note="A dark edge so the text reads on any picture." />
      <Switch on={!!x.bg} set={(v) => set({ bg: v ? '#000000' : '' }, true)} label="Background box" />
      {x.bg && <Swatches value={x.bg} set={(v, now) => set({ bg: v }, now)} done={done} label="Box color" />}
      <Slider label="Curve" value={x.arc || 0} def={0} min={-1} max={1} step={0.05} fmt={(v) => (v ? `${v > 0 ? 'Arch' : 'Bowl'} ${Math.round(Math.abs(v) * 100)}` : 'Straight')}
        onChange={(v) => set({ arc: Math.abs(v) < 0.025 ? undefined : +v.toFixed(2) })} onCommit={done} />
      {!!x.arc && <div className="text-[11px] text-[var(--nle-t3)]">Bent text is kept on one line.</div>}
    </Section>
    <Section title="Design" onReset={x.dz ? () => set({ dz: undefined, big: undefined, acc: undefined }, true) : undefined}>
      <NameGrid label="Text designs" value={x.dz || ''} set={(k) => set(k ? { dz: k } : { dz: undefined }, true)} cats={DESIGN_CATS}
        items={[{ k: '', name: 'None' }, ...Object.entries(DESIGNS).map(([k, d]) => ({ k, name: d.name, cat: d.cat, icon: <DesignArt k={k} text="Aa" /> }))]} />
      {x.dz && <><label className="flex items-center gap-2 text-[12px] text-[var(--nle-t2)]">Big word
        <input className="flex-1 min-w-0 h-7 px-2 rounded bg-[var(--nle-card)] border border-[var(--nle-line)] text-[12px]" aria-label="Big word" placeholder="Chosen by itself" defaultValue={x.big || ''} key={x.id + (x.big || '')}
          onBlur={(e) => { if (e.target.value !== (x.big || '')) set({ big: e.target.value.trim() || undefined }, true) }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} /></label>
        <div className="text-[12px] text-[var(--nle-t3)]">Accent color</div>
        <Swatches value={x.acc || DESIGNS[x.dz]?.a || '#ffe14d'} set={(v, now) => set({ acc: v }, now)} done={done} label="Accent color" />
        <div className="text-[11px] text-[var(--nle-t3)]">A design brings its own letters, shapes and movement, in any language. The effect and animation below rest while it is on.</div></>}
    </Section>
    <Section title="Text effect" onReset={x.tfx || x.css ? () => set({ tfx: undefined, css: undefined }, true) : undefined}>
      <NameGrid label="Text effects" value={x.css ? 'own' : x.tfx || ''} set={(k) => set({ tfx: k || undefined, css: undefined }, true)} cats={TFX_CATS}
        items={[{ k: '', name: 'None' }, ...Object.entries(TFX).map(([k, fx]) => ({ k, name: fx.name, cat: fx.cat,
          icon: <b className="nle-fxicon" style={{ fontFamily: fontCss('bold'), color: '#ffffff', ...tfxStyle(k, x.color === '#ffffff' ? '#ffd84a' : x.color) }}>Aa</b> }))]} />
      {x.tfx && <div className="text-[11px] text-[var(--nle-t3)]">Uses the text color above where the effect has one. Replaces the outline and box.</div>}
      <OwnStyle key={x.id} x={x} set={(css) => set({ css }, true)} />
    </Section>
    <Section title="Position" onReset={() => set({ x: 0.5, y: 0.3, path: undefined }, true)}>
      {track}
      {x.path ? <div className="text-[11px] text-[var(--nle-t3)]">It follows the tracked motion. Drag it in the preview to move the whole path.</div> : <>
      <Seg label="Anchor" value={x.al || 'c'} set={(v) => set({ al: v === 'c' ? undefined : v as 'l' | 'r' }, true)} items={[['l', 'Left edge'], ['c', 'Center'], ['r', 'Right edge']]} />
      <Seg label="Place" value={x.x === 0.5 && [0.15, 0.5, 0.8].includes(x.y) ? String(x.y) : ''} set={(v) => set({ x: 0.5, y: +v }, true)}
        items={[['0.15', 'Top'], ['0.5', 'Middle'], ['0.8', 'Bottom']]} />
      <Slider label="Position X" value={x.x} def={0.5} min={0} max={1} step={0.005} fmt={pct} onChange={(v) => set({ x: v })} onCommit={done} />
      <Slider label="Position Y" value={x.y} def={0.3} min={0} max={1} step={0.005} fmt={pct} onChange={(v) => set({ y: v })} onCommit={done} /></>}
    </Section>
    <Section title="Animation">
      <MotionPicker x={x} set={(ch) => set(ch, true)} />
      {(x.anim === 'words' || x.anim === 'letters') && <div className="space-y-2 pt-2 border-t border-[var(--nle-line)]">
        <div className="text-[12px] font-semibold">{x.anim === 'letters' ? 'Each letter' : 'Each word'}</div>
        <div className="flex flex-wrap gap-1">{Object.keys(WORD_MOVES).map((k) => (
          <button key={k} className="nle-chip capitalize" aria-pressed={(x.wm || 'pop') === k} onClick={() => set({ wm: k }, true)}>{k === 'none' ? (x.anim === 'letters' ? 'Typed' : 'All at once') : k}</button>))}</div>
        {x.anim === 'words' && <>
        <Switch on={!!x.hl} set={(v) => set({ hl: v ? '#facc15' : '' }, true)} label="Color the spoken word" />
        {x.hl && <Swatches value={x.hl} set={(v, now) => set({ hl: v }, now)} done={done} label="Spoken word color" />}
        <Switch on={!!x.hbg} set={(v) => set({ hbg: v ? '#7c3aed' : '' }, true)} label="Box behind the spoken word" />
        {x.hbg && <Swatches value={x.hbg} set={(v, now) => set({ hbg: v }, now)} done={done} label="Box color" />}
        {x.hbg && <Slider label="Round corners" value={x.rd ?? 0.3} def={0.3} min={0} max={1} step={0.05} fmt={pct} onChange={(v) => set({ rd: v })} onCommit={done} />}
        <Switch on={!!x.said} set={(v) => set({ said: v ? '#ffffff' : '' }, true)} label="New color once said" />
        {x.said && <Swatches value={x.said} set={(v, now) => set({ said: v }, now)} done={done} label="Said color" />}
        {x.arc && x.hbg ? <div className="text-[11px] text-[var(--nle-t3)]">The box behind a word is not drawn on curved text.</div> : null}</>}
      </div>}
    </Section>
    <Section title="Timing">
      <div className="grid grid-cols-2 gap-2">
        <Field label="Starts at (s)"><input type="number" step={0.1} min={0} className="field" value={+x.start.toFixed(2)} onChange={(e) => set({ start: Math.max(0, +e.target.value) })} onBlur={done} /></Field>
        <Field label="Length (s)"><input type="number" step={0.1} min={0.2} className="field" value={+x.dur.toFixed(2)} onChange={(e) => set({ dur: Math.max(0.2, +e.target.value) })} onBlur={done} /></Field>
      </div>
    </Section>
    {tools}
  </>
}
const KP_INFO: [KP, string, number, number, number, number, string][] = [  // key, label, min, max, default, display mul, unit
  ['s', 'Scale', 0, 2, 1, 100, '%'], ['x', 'Position X', -1, 1, 0, 100, ''], ['y', 'Position Y', -1, 1, 0, 100, ''],
  ['r', 'Rotate', -180, 180, 0, 1, '°'], ['op', 'Opacity', 0, 1, 1, 100, '%'], ['fx', 'Framing X', 0, 1, 0.5, 100, '%'], ['fy', 'Framing Y', 0, 1, 0.5, 100, '%'],
]
/** The value of a clip's property without keyframes. */
const baseOf = (c: Clip, k: KP): number => (k === 'fx' || k === 'fy' ? c[k] ?? 0.5 : (tfOf(c)[k] as number))
const KF_PRESETS: [string, (len: number) => KF][] = [
  ['Pop in', () => ({ s: [[0, 0.6], [0.3, 1.06], [0.45, 1]], op: [[0, 0], [0.2, 1]] })],
  ['Slide in', () => ({ x: [[0, -1], [0.45, 0]] })],
  ['Rise up', () => ({ y: [[0, 0.5], [0.45, 0]], op: [[0, 0], [0.3, 1]] })],
  ['Punch', () => ({ s: [[0, 1], [0.12, 1.15], [0.4, 1]] })],
  ['Spin in', () => ({ r: [[0, -90], [0.5, 0]], s: [[0, 0.4], [0.5, 1]] })],
  ['Slow push', (l) => ({ s: [[0, 1], [l, 1.15]] })],
  ['Fade out', (l) => ({ op: [[Math.max(0, l - 0.6), 1], [l, 0]] })],
]
/** Graph of one keyframed property over the clip: drag points, double-click to add, Delete to remove. */
function KfGraph({ kf, c, len, local, set, done }: { kf: KF; c: Clip; len: number; local: number; set: (kf: KF, now?: boolean) => void; done: () => void }) {
  const [k, setK] = useState<KP>(() => (KP_INFO.find(([q]) => kf[q])?.[0]) || 's')
  const [pick, setPick] = useState(-1)
  const svg = useRef<SVGSVGElement>(null), drag = useRef(-1), last = useRef<KPt[]>([]), fin = useRef(done)
  fin.current = done
  const [, label, lo, hi, def, mul, unit] = KP_INFO.find(([q]) => q === k)!
  const pts = kf[k] || [], W = 300, H = 132, P = 10
  const L = Math.max(len, 0.1)
  const X = (t: number) => P + (t / L) * (W - 2 * P), Y = (v: number) => H - P - ((v - lo) / (hi - lo)) * (H - 2 * P)
  const at = (e: React.PointerEvent | React.MouseEvent): [number, number] => {
    const b = svg.current!.getBoundingClientRect(), fx = (e.clientX - b.left) / b.width * W, fy = (e.clientY - b.top) / b.height * H
    const t = Math.max(0, Math.min(L, ((fx - P) / (W - 2 * P)) * L)), v = lo + ((H - P - fy) / (H - 2 * P)) * (hi - lo)
    return [+t.toFixed(3), Math.max(lo, Math.min(hi, v))]
  }
  const put = (next: KPt[], now = false) => {
    last.current = next
    const nk: KF = { ...kf }; if (next.length) nk[k] = next; else delete nk[k]; set(nk, now)
  }
  // the curve as it plays: straight, eased or held between keyframes
  const line = pts.length ? [`${X(0)},${Y(pts[0][1])}`, ...pts.flatMap((q, i) => {
    const nx = pts[i + 1]; if (!nx) return [`${X(q[0])},${Y(q[1])}`]
    return Array.from({ length: q.length > 2 ? 24 : 1 }, (_, j) => { const tt = q[0] + ((nx[0] - q[0]) * j) / (q.length > 2 ? 24 : 1); return `${X(tt)},${Y(kfAt(pts, tt, q[1]))}` })
  }), `${X(L)},${Y(pts[pts.length - 1][1])}`].join(' ') : ''
  const ez = pick >= 0 && pick < pts.length - 1 ? pts[pick] : null
  const ezKey = ez ? (ez.length === 3 && ez[2] === -1 ? 'hold' : ez.length >= 6 ? EASES.find(([, , b]) => b && b.length === 4 && b.every((n, j) => Math.abs(n - ez[2 + j]) < 0.005))?.[0] || 'custom' : 'line') : ''
  const setEase = (b: number[] | null, now = true) => put(pts.map((q, j) => (j === pick ? [q[0], q[1], ...(b || [])] as KPt : q)), now)
  const cur = kfAt(pts, local, baseOf(c, k))
  return <div className="space-y-2" onKeyDown={(e) => { if ((e.key === 'Delete' || e.key === 'Backspace') && pick >= 0) { e.preventDefault(); e.stopPropagation(); put(pts.filter((_, j) => j !== pick), true); setPick(-1) } }}>
    <div className="flex flex-wrap gap-1">{KP_INFO.map(([q, l]) => (
      <button key={q} className="nle-chip !h-6 !px-2 !text-[11px]" aria-pressed={k === q} onClick={() => { setK(q); setPick(-1) }}>
        {l}{kf[q] ? <span className="ml-1 text-[var(--nle-acc-hi)]">◆{kf[q]!.length}</span> : null}</button>))}</div>
    <svg ref={svg} viewBox={`0 0 ${W} ${H}`} tabIndex={0} role="application" aria-label={`${label} keyframes graph`} className="nle-graph"
      onDoubleClick={(e) => { const [t] = at(e); const v = pts.length ? kfAt(pts, t, def) : baseOf(c, k); const next = [...pts, [t, v] as KPt].sort((a, b) => a[0] - b[0]); put(next, true); setPick(next.findIndex((q) => q[0] === t)) }}
      onPointerMove={(e) => { if (drag.current < 0) return; const [t, v] = at(e); put(pts.map((q, j) => (j === drag.current ? [t, v, ...q.slice(2)] as KPt : q))) }}
      onPointerUp={() => { if (drag.current < 0) return; const i = drag.current; drag.current = -1; const now = last.current; const moved = now[i]; const sorted = [...now].sort((a, b) => a[0] - b[0]); put(sorted); setPick(sorted.indexOf(moved)); requestAnimationFrame(() => fin.current()) }}>
      {[0.25, 0.5, 0.75].map((g) => <line key={g} x1={P} x2={W - P} y1={P + g * (H - 2 * P)} y2={P + g * (H - 2 * P)} className="g" />)}
      {lo < def && def < hi && <line x1={P} x2={W - P} y1={Y(def)} y2={Y(def)} className="d" />}
      <line x1={X(Math.min(local, L))} x2={X(Math.min(local, L))} y1={0} y2={H} className="ph" />
      {line && <polyline points={line} className="c" />}
      {pts.map(([t, v], i) => <rect key={i} x={X(t) - 5} y={Y(v) - 5} width={10} height={10} transform={`rotate(45 ${X(t)} ${Y(v)})`}
        className={`k ${pick === i ? 'on' : ''}`} onPointerDown={(e) => { e.stopPropagation(); drag.current = i; last.current = pts; setPick(i); try { svg.current?.setPointerCapture(e.pointerId) } catch { /* not a live pointer */ } }} />)}
      {!pts.length && <text x={W / 2} y={H / 2 + 4} textAnchor="middle" className="e">{say('Double-click', 'Double-tap')} to add a keyframe</text>}
    </svg>
    <div className="flex items-center gap-2 text-[11px] text-[var(--nle-t3)] tc">
      <span>{label} at playhead: <b className="text-[var(--nle-t1)]">{Math.round(cur * mul)}{unit}</b></span>
      {pick >= 0 && pts[pick] && <span className="ml-auto">{pts[pick][0].toFixed(2)} s · {Math.round(pts[pick][1] * mul)}{unit}</span>}
    </div>
    <div className="flex gap-1.5">
      <button className="hud-btn flex-1 justify-center" onClick={() => { const next = [...pts.filter(([t]) => Math.abs(t - local) > 0.01), [+local.toFixed(3), cur] as KPt].sort((a, b) => a[0] - b[0]); put(next, true) }}><Diamond size={13} />Add at playhead</button>
      <button className="hud-btn" disabled={pick < 0} title="Delete the selected keyframe (Delete key)" onClick={() => { put(pts.filter((_, j) => j !== pick), true); setPick(-1) }}><Trash2 size={13} /></button>
      <button className="hud-btn" disabled={!pts.length} title={`Remove every ${label} keyframe`} onClick={() => { put([], true); setPick(-1) }}>Clear</button>
    </div>
    {ez ? <div className="space-y-1.5 pt-1 border-t border-[var(--nle-line)]">
      <div className="text-[11px] text-[var(--nle-t3)]">Move to the next keyframe</div>
      <div className="flex flex-wrap gap-1">{EASES.map(([q, l, b]) => <button key={q} className="nle-chip !h-6 !px-2 !text-[11px]" aria-pressed={ezKey === q} onClick={() => setEase(b)}>{l}</button>)}
        <button className="nle-chip !h-6 !px-2 !text-[11px]" aria-pressed={ezKey === 'custom'} onClick={() => ezKey !== 'custom' && setEase([0.25, 0.1, 0.25, 1])}>Custom</button></div>
      {ezKey !== 'hold' && ezKey !== 'line' && ez.length >= 6 && <BezierPad b={[ez[2], ez[3], ez[4], ez[5]]} set={(b, now) => setEase(b, now)} done={done} />}
    </div> : pts.length > 1 && <div className="text-[11px] text-[var(--nle-t3)]">Pick a keyframe to set how it moves to the next one (ease in, ease out, hold or your own curve).</div>}
  </div>
}
/** Drag the two handles of a cubic Bézier easing curve (time across, progress up; above the top overshoots). */
function BezierPad({ b, set, done }: { b: number[]; set: (b: number[], now?: boolean) => void; done: () => void }) {
  const W = 150, H = 110, P = 14, ref = useRef<SVGSVGElement>(null), hold = useRef(-1)
  const X = (x: number) => P + x * (W - 2 * P), Y = (y: number) => H - P - 16 - y * (H - 2 * P - 32)
  const d = Array.from({ length: 33 }, (_, i) => `${i ? 'L' : 'M'}${X(i / 32).toFixed(1)},${Y(bez(b[0], b[1], b[2], b[3], i / 32)).toFixed(1)}`).join('')
  const move = (e: React.PointerEvent) => {
    if (hold.current < 0) return
    const r = ref.current!.getBoundingClientRect(), fx = ((e.clientX - r.left) / r.width) * W, fy = ((e.clientY - r.top) / r.height) * H
    const x = Math.max(0, Math.min(1, (fx - P) / (W - 2 * P))), y = Math.max(-0.5, Math.min(1.5, (H - P - 16 - fy) / (H - 2 * P - 32)))
    const nb = [...b]; nb[hold.current * 2] = +x.toFixed(3); nb[hold.current * 2 + 1] = +y.toFixed(3); set(nb)
  }
  return <div className="flex items-center gap-2">
    <svg ref={ref} viewBox={`0 0 ${W} ${H}`} className="nle-graph !h-auto w-[150px] shrink-0 touch-none" role="application" aria-label="Easing curve: drag the two handles"
      onPointerMove={move} onPointerUp={() => { if (hold.current >= 0) { hold.current = -1; done() } }}>
      <rect x={X(0)} y={Y(1)} width={X(1) - X(0)} height={Y(0) - Y(1)} className="g" fill="none" />
      <line x1={X(0)} y1={Y(0)} x2={X(b[0])} y2={Y(b[1])} className="d" /><line x1={X(1)} y1={Y(1)} x2={X(b[2])} y2={Y(b[3])} className="d" />
      <path d={d} className="c" fill="none" />
      {[0, 1].map((h) => <circle key={h} cx={X(b[h * 2])} cy={Y(b[h * 2 + 1])} r={6} className="k" style={{ cursor: 'grab' }}
        onPointerDown={(e) => { hold.current = h; try { ref.current?.setPointerCapture(e.pointerId) } catch { /* not a live pointer */ } }} />)}
    </svg>
    <div className="text-[11px] text-[var(--nle-t3)] tc leading-relaxed">{b.map((n) => n.toFixed(2)).join(', ')}<br />Steep = fast, flat = slow.</div>
  </div>
}
export function Inspector({ p, media, sel, setP, commit, onSplit, onDelete, onDuplicate, tab, setTab, t, vsub, setVsub, busy, onStab, onAuto, onCut, onRamp, onRenest, onAngle, onFollow, onTrack, bare, simple }: {
  simple?: boolean; bare?: boolean; onRenest?: (c: Clip) => void; onAngle?: (b: number) => void; onFollow?: (id: string) => void; onTrack?: (kind: 'text' | 'overlay', id: string, face: boolean) => void
  p: Project; media: Record<string, Media>; sel: Sel; setP: (p: Project) => void; commit: (p: Project, before?: Project) => void
  onSplit: () => void; onDelete: () => void; onDuplicate: () => void; tab: ITab; setTab: (t: ITab) => void
  t: number; vsub: VSub; setVsub: (v: VSub) => void; busy: string; onStab: (c: Clip, on: boolean) => void; onAuto: (c: Clip, on: boolean) => void; onCut: (c: Clip, on: boolean, main?: boolean) => void
  onRamp: (c: Clip, name: string | null) => void
}) {
  const before = useRef<Project | null>(null)
  const selId = sel?.id || ''
  const [ctab, setCtab] = useState<CTab>(() => CTABS.get(selId) || 'light')
  useEffect(() => setCtab(CTABS.get(selId) || 'light'), [selId])
  // live change while dragging a slider or typing; one undo step when it ends
  const live = (next: Project) => { if (!before.current) before.current = p; setP(next) }
  const done = () => { if (before.current) { commit(p, before.current); before.current = null } }
  const upd = <K extends 'clips' | 'texts' | 'audio' | 'overlays'>(key: K, id: string, ch: Partial<Project[K][number]>, now = false) => {
    const next = { ...p, [key]: (p[key] as any[]).map((x) => (x.id === id ? { ...x, ...ch } : x)) } as Project
    now ? commit(next) : live(next)
  }
  const tools = (split = true) => (
    <div className="flex gap-1.5 pt-1">
      {split && <button className="hud-btn flex-1 justify-center" onClick={onSplit}><Scissors size={14} />Split</button>}
      <button className={`hud-btn ${split ? '' : 'flex-1 justify-center'}`} title="Duplicate" onClick={onDuplicate}><Copy size={14} />{!split && 'Duplicate'}</button>
      <button className="hud-btn text-rose-300" title="Delete" onClick={onDelete}><Trash2 size={14} /></button>
    </div>
  )
  const slider = (label: string, val: number, show: string, min: number, max: number, step: number, set: (v: number) => void, reset?: number) => (
    <Slider label={label} value={val} min={min} max={max} step={step} def={reset ?? val} fmt={() => show} onChange={set} onCommit={done} />
  )
  const c = sel?.kind === 'clip' || sel?.kind === 'trans' ? p.clips.find((x) => x.id === sel.id) : undefined
  const x = sel?.kind === 'text' ? p.texts.find((y) => y.id === sel.id) : undefined
  const a = sel?.kind === 'audio' ? p.audio.find((y) => y.id === sel.id) : undefined
  const o = sel?.kind === 'overlay' ? (p.overlays || []).find((y) => y.id === sel.id) : undefined
  const j = sel?.kind === 'adjust' ? (p.adjust || []).find((y) => y.id === sel.id) : undefined
  const jg = j?.gfx?.n.find((n) => n.k === 'show')
  const cm = c ? media[c.media] : o ? media[o.media] : undefined
  const link = useSceneOf(sel?.kind === 'trans' ? undefined : c?.media || o?.media)
  useEffect(() => { if (link) setTab('scene') }, [selId, !!link])  // a scene is chosen: its words and colors come first
  const avail: ITab[] = sel?.kind === 'trans' && c ? ['video']
    : simple && c ? [...(link ? ['scene' as ITab] : []), 'video', ...(cm?.kind === 'video' ? ['audio' as ITab] : []), 'speed']
    : c ? [...(link ? ['scene' as ITab] : []), 'video', ...(cm?.kind === 'video' ? ['audio' as ITab] : []), 'speed', 'anim', 'color']
      : o ? [...(link ? ['scene' as ITab] : []), 'video', 'color', ...(cm?.kind === 'video' && cm.has_audio ? ['audio' as ITab] : [])]
        : x ? ['text'] : a ? ['audio'] : ['video']
  const cur: ITab = avail.includes(tab) ? tab : avail[0]
  const LABEL: Record<ITab, string> = { scene: 'Scene', video: sel?.kind === 'trans' ? 'Transition' : sel?.kind === 'adjust' ? jg?.name || 'Adjustment' : 'Video', audio: 'Audio', text: 'Text', color: 'Color', speed: 'Speed', anim: 'Animation' }
  const H = ({ children }: { children: React.ReactNode }) => <div className="text-[13px] font-semibold pt-1">{children}</div>
  const free = x || o, moves = free && <Section key={'mv' + free.id} title="Move over time" open={!simple || !!free.kf} onReset={free.kf ? () => upd(x ? 'texts' : 'overlays', free.id, { kf: undefined }, true) : undefined}><KeyMoves p={p} sel={sel} t={t} upd={(kf, now) => upd(x ? 'texts' : 'overlays', free.id, { kf }, now)} done={done} Slider={Slider} /></Section>

  let body: React.ReactNode
  if (cur === 'scene' && (c || o)) body = <SceneFields key={link?.scene} mid={(c || o)!.media} pid={p.id} media={media} />
  else if (j) {
    const setJ = (ch: Partial<Adj>, now = false) => upd('adjust' as any, j.id, ch as any, now)
    const sl = (label: string, k: keyof typeof ADJ0, min: number, max: number, step: number, show: (v: number) => string) =>
      <Slider label={label} value={j[k]} def={ADJ0[k]} min={min} max={max} step={step} fmt={show} center={ADJ0[k] === 1 || k === 'h'} onChange={(v) => setJ({ [k]: v })} onCommit={done} />
    const pct = (v: number) => `${Math.round((v - 1) * 100) > 0 ? '+' : ''}${Math.round((v - 1) * 100)}`
    body = <>
      {jg && <button className="hud-btn w-full justify-center" onClick={() => emit('open', ['graphic', { t: { s: 'adj', id: j.id }, n: jg.id }])}><SlidersHorizontal size={14} />Edit the graphic...</button>}
      <div className="text-[11px] text-[var(--nle-t3)] leading-snug">Changes everything below it on screen from {fmt(j.start)} to {fmt(j.start + j.dur)}. Move or stretch it on the timeline.</div>
      <Section title="Presets">
        <div className="grid grid-cols-3 gap-1.5">{ADJ_PRESETS.map(([n, v]) => (
          <button key={n} className="nle-chip !h-8" onClick={() => setJ({ ...ADJ0, ...v }, true)}>{n}</button>))}</div>
      </Section>
      <Section title="Adjust" onReset={() => setJ({ ...ADJ0 }, true)}>
        {sl('Brightness', 'b', 0.3, 2, 0.01, pct)}{sl('Contrast', 'c', 0.3, 2, 0.01, pct)}{sl('Saturation', 's', 0, 3, 0.01, pct)}
        {sl('Hue', 'h', -180, 180, 1, (v) => `${Math.round(v)}°`)}{sl('Warmth', 'w', 0, 1, 0.01, (v) => `${Math.round(v * 100)}`)}
        {sl('Black & white', 'g', 0, 1, 0.01, (v) => `${Math.round(v * 100)}%`)}{sl('Blur', 'bl', 0, 40, 0.5, (v) => `${v.toFixed(1)}`)}
      </Section>
      {tools()}
    </>
  } else if (c && sel?.kind === 'trans') {
    body = <>
      <H>Transition</H>
      <div className="text-[11px] text-[var(--nle-t3)]">How the clip before blends into “{cm?.name || 'this clip'}”.</div>
      <TransEditor p={p} c={c} onNow={(tr) => upd('clips', c.id, { trans: tr }, true)} onLive={(tr) => upd('clips', c.id, { trans: tr })} done={done} />
      {c.trans && c.trans.kind !== 'none' && <button className="hud-btn w-full justify-center text-rose-300" onClick={onDelete}><Trash2 size={14} />Remove transition</button>}
    </>
  } else if (c) {
    const st = starts(p), ci = p.clips.findIndex((y) => y.id === c.id), len = clipLen(c)
    const local = Math.max(0, Math.min(len, t - (st[ci] ?? 0)))
    const tf = tfOf(c), kf = c.kf || {}
    const setTf = (ch: Partial<TF>, now = false) => upd('clips', c.id, { tf: { ...tf, ...ch } }, now)
    const near = (pts?: KPt[]) => (pts || []).findIndex(([q]) => Math.abs(q - local) < 0.6 / FPS)
    const val = (k: KP) => kfAt(kf[k], local, baseOf(c, k))
    // a keyframed property changes its keyframe at the playhead (or adds one); others change the clip's value
    const plain = (k: KP, v: number): Partial<Clip> => (k === 'fx' || k === 'fy' ? { [k]: v } : { tf: { ...tf, [k]: v } })
    const setV = (k: KP, v: number, now = false) => {
      const pts = kf[k]
      if (!pts) return k === 'fx' || k === 'fy' ? upd('clips', c.id, plain(k, v), now) : setTf({ [k]: v } as Partial<TF>, now)
      const i = near(pts)
      const next = i >= 0 ? pts.map((q, j) => (j === i ? [q[0], v, ...q.slice(2)] as KPt : q)) : [...pts, [local, v] as KPt].sort((m, n) => m[0] - n[0])
      upd('clips', c.id, { kf: { ...kf, [k]: next } }, now)
    }
    const toggleKf = (k: KP) => {
      const pts = kf[k], v = val(k), i = near(pts)
      if (pts && i >= 0) {
        const rest = pts.filter((_, j) => j !== i), nk: KF = { ...kf }
        if (rest.length) nk[k] = rest; else delete nk[k]
        return upd('clips', c.id, { kf: nk, ...plain(k, v) }, true)
      }
      upd('clips', c.id, { kf: { ...kf, [k]: [...(pts || []), [local, v] as [number, number]].sort((m, n) => m[0] - n[0]) } }, true)
    }
    const kfBtn = (k: KP) => {
      const on = near(kf[k]) >= 0, has = !!kf[k]
      return <button className="nle-kf" aria-pressed={on} onClick={() => toggleKf(k)}
        title={on ? 'Remove the keyframe at the playhead' : has ? 'Add a keyframe at the playhead' : 'Add a keyframe: the value animates between keyframes'}>
        <Diamond size={13} fill={on ? 'currentColor' : 'none'} className={has && !on ? 'text-amber-300' : ''} /></button>
    }
    const prop = (label: string, k: KP, min: number, max: number, step: number, unit: string, mul: number, reset: number) => {
      const v = val(k)
      return <Slider label={label} value={v} min={min} max={max} step={step} def={reset} mul={mul} unit={unit} center={min < 0 && reset === 0}
        fmt={(n) => `${Math.round(n * mul)}${unit}`} onChange={(n) => setV(k, n)} onCommit={done} kf={kfBtn(k)} />
    }
    const sec = (title: string, b: React.ReactNode) => <div className="space-y-2.5 pb-3 border-b border-[var(--nle-line)] last:border-0 last:pb-0">
      <div className="sticky -top-3 z-[3] -mx-3 px-3 py-2 bg-[var(--nle-panel)] text-[13px] font-semibold">{title}</div>{b}</div>
    const head = <div className="flex items-start gap-2"><span className="mt-0.5 grid place-items-center w-7 h-7 rounded-md bg-[var(--nle-card)] text-[var(--nle-acc-hi)] shrink-0" aria-label={cm?.kind || 'clip'}>
      {cm?.kind === 'image' ? <ImageIcon size={15} /> : cm?.kind === 'audio' ? <Music size={15} /> : <Film size={15} />}</span><div className="min-w-0"><div className="text-[13px] font-medium truncate" title={cm?.name}>{cm?.name || 'Clip'}</div>
      <div className="text-[11px] text-[var(--nle-t3)] tc">{fmt(c.in)} – {fmt(c.out)} of the source · {fmt(len)} on the timeline</div>
      {c.seq && <div className="mt-1.5 flex items-center gap-2 text-[11px] text-[var(--nle-t2)]"><Layers size={12} className="shrink-0 text-[var(--nle-acc-hi)]" />
        <span className="truncate flex-1" title={`Made from the project “${c.seq.name}”`}>From project “{c.seq.name}”</span>
        <button className="hud-btn !h-6 !px-2 !text-[11px] shrink-0" disabled={!!busy} title="Make this clip again from the project, with its latest changes" onClick={() => onRenest?.(c)}><RefreshCw size={11} />Update</button></div>}
      {c.mc && <div className="mt-2" role="group" aria-label="Multicam angles">
        <div className="text-[11px] text-[var(--nle-t3)] mb-1">Multicam · switch at the playhead{say(` (keys 1-${c.mc.angles.length})`, '')}</div>
        <div className="flex flex-wrap gap-1">{c.mc.angles.map((a, k) => <button key={k} aria-pressed={k === c.mc!.a} title={`Show ${media[a.media]?.name || 'this angle'} from the playhead`}
          className={'h-7 px-2 rounded-md text-[11px] border max-w-[120px] truncate ' + (k === c.mc!.a ? 'border-[var(--nle-acc)] bg-[var(--nle-acc)]/20 text-[var(--nle-t1)]' : 'border-[var(--nle-line)] text-[var(--nle-t2)] hover:bg-[var(--nle-card)]')}
          onClick={() => onAngle?.(k)}>{k + 1} · {media[a.media]?.name || 'Angle'}</button>)}</div></div>}
      </div></div>
    const transform = sec('Transform', <>
      {prop('Scale', 's', 0.1, 4, 0.01, '%', 100, 1)}
      {prop('Position X', 'x', -1, 1, 0.001, '', p.w, 0)}
      {prop('Position Y', 'y', -1, 1, 0.001, '', p.h, 0)}
      {prop('Rotate', 'r', -180, 180, 1, '°', 1, 0)}
      <div className="grid grid-cols-[66px_1fr] items-center gap-2"><span className="text-[12px] text-[var(--nle-t2)]">Flip &amp; turn</span>
        <div className="flex gap-1.5">
          <button className="nle-chip !px-2" aria-pressed={tf.fh} title="Flip horizontally (mirror)" onClick={() => setTf({ fh: !tf.fh }, true)}><FlipVertical2 size={14} /></button>
          <button className="nle-chip !px-2" aria-pressed={tf.fv} title="Flip vertically" onClick={() => setTf({ fv: !tf.fv }, true)}><FlipHorizontal2 size={14} /></button>
          <button className="nle-chip !px-2" title="Rotate 90°" onClick={() => setV('r', ((val('r') + 270) % 360) - 180, true)}><RotateCw size={14} /></button>
          <button className="nle-chip ml-auto" title="Reset size, position, rotation and flips"
            onClick={() => upd('clips', c.id, { tf: { ...tf, s: 1, x: 0, y: 0, r: 0, fh: false, fv: false }, kf: Object.fromEntries(Object.entries(kf).filter(([k]) => k === 'op' || k === 'fx' || k === 'fy')) }, true)}>Reset</button>
        </div>
      </div>
      <div className="grid grid-cols-[66px_1fr] items-center gap-2"><span className="text-[12px] text-[var(--nle-t2)]">Fit</span>
        <div className="flex gap-1">{(['cover', 'contain'] as const).map((f) => (
          <button key={f} onClick={() => upd('clips', c.id, { fit: f }, true)} className="nle-chip flex-1" aria-pressed={c.fit === f}>{f === 'cover' ? 'Fill frame' : 'Whole picture'}</button>))}</div>
      </div>
      {c.fit === 'cover' && !!cm?.w && Math.abs((cm.w / cm.h) / (p.w / p.h) - 1) > 0.005 && (() => {  // a part of the picture lies outside the frame: which one
        const k: KP = cm.w / cm.h > p.w / p.h ? 'fx' : 'fy', moving = (kf[k]?.length || 0) > 1
        return <div data-framing="" className="space-y-2">{prop('Framing', k, 0, 1, 0.005, '%', 100, 0.5)}
          <div className="flex gap-1.5"><button className="hud-btn flex-1 justify-center" disabled={!!busy || !onFollow} title="Finds the person or subject and keeps it in the frame, also when it moves" onClick={() => onFollow?.(c.id)}><Crosshair size={13} />Follow the subject</button>
            {moving && <button className="hud-btn" title="The frame stays where it is now" onClick={() => { const n = { ...kf }, v = val(k); delete n[k]; upd('clips', c.id, { kf: n, ...plain(k, v) }, true) }}>Hold still</button>}</div></div>
      })()}
      <div className="grid grid-cols-[66px_1fr] items-center gap-2"><span className="text-[12px] text-[var(--nle-t2)]">Align</span>
        <div className="grid grid-cols-6 gap-1">{([['Left', 'x', -1], ['Center', 'x', 0], ['Right', 'x', 1], ['Top', 'y', -1], ['Middle', 'y', 0], ['Bottom', 'y', 1]] as [string, KP, number][]).map(([l, k, side]) => (
          <button key={l} className="nle-chip !px-0 !h-8" title={`Align ${l.toLowerCase()}`} aria-label={`Align ${l.toLowerCase()}`}
            onClick={() => setV(k, +((side * (1 - val('s'))) / 2).toFixed(4), true)}><AlignIcon l={l} /></button>))}</div>
      </div>
      {p.clips.length > 1 && <button className="hud-btn w-full justify-center" title="Give every clip this size, position, rotation, flips and fit"
        onClick={() => commit({ ...p, clips: p.clips.map((y) => y.id === c.id ? y : ({ ...y, fit: c.fit, tf: { ...tfOf(y), s: val('s'), x: val('x'), y: val('y'), r: val('r'), fh: tf.fh, fv: tf.fv } })) })}>Apply transform to all clips</button>}
      {Object.keys(kf).length > 0 && <div className="text-[11px] text-amber-200">◆ Keyframes: move the playhead and change a value to animate it.</div>}
    </>)
    const blend = sec('Blend & Opacity', <>
      <div className="grid grid-cols-[66px_1fr] items-center gap-2"><span className="text-[12px] text-[var(--nle-t2)]">Mode</span>
        <select className="field !h-8" value={tf.blend} onChange={(e) => setTf({ blend: e.target.value }, true)}>{BLEND_MODES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      {prop('Opacity', 'op', 0, 1, 0.01, '%', 100, 1)}
    </>)
    const keyOn = !!tf.key
    const cutout = sec('AI Cutout', <>
      <AutoBg c={c} media={media} busy={busy} onCut={onCut} />
      <Switch on={keyOn} set={(v) => setTf({ key: v ? '#00ff00' : '' }, true)} label="Chroma key" note="Makes a green or blue screen behind the subject see-through." />
      {keyOn && <>
        <div className="flex gap-1">{([['Green', '#00ff00'], ['Blue', '#0000ff']] as [string, string][]).map(([l, k]) => (
          <button key={l} className="nle-chip flex-1" aria-pressed={tf.key.toLowerCase() === k} onClick={() => setTf({ key: k }, true)}>{l}</button>))}
          <input type="color" title="Pick the background color" className="w-9 h-8 rounded bg-transparent" value={tf.key} onChange={(e) => setTf({ key: e.target.value }, true)} />
        </div>
        <div className="flex gap-1">{([['Soft', 0.08], ['Normal', 0.15], ['Strong', 0.3]] as [string, number][]).map(([l, v]) => (
          <button key={l} className="nle-chip flex-1" aria-pressed={Math.abs(tf.keyStrength - v) < 0.01} onClick={() => setTf({ keyStrength: v }, true)}>{l}</button>))}</div>
      </>}
    </>)
    const cr = tf.crop
    const setCrop = (k: 'l' | 't' | 'r' | 'b', v: number) => setTf({ crop: { ...cr, [k]: v } })
    const mk = c.mk?.s ? c.mk : undefined
    const setMk = (ch: Partial<Mk> | null, now = false) => upd('clips', c.id, { mk: ch === null ? undefined : { ...(mk as Mk), ...ch } }, now)
    const shapes = sec('Mask', <>
      <NameGrid label="Masks" search={false} value={mk?.s || ''} set={(k) => {
        const d = MASK_KINDS.find(([s]) => s === k)
        setMk(d ? { s: d[0], x: 0.5, y: 0.5, w: 0.6, h: 0.6, r: 0, f: mk?.f ?? 0.05, inv: mk?.inv ?? false, ...d[2] } : null, true)
      }} items={[{ k: '', name: 'None', icon: <MaskIcon s="" /> }, ...MASK_KINDS.map(([k, n]) => ({ k, name: n, icon: <MaskIcon s={k} /> }))]} />
      {mk && <>
        {slider('Position X', mk.x, `${Math.round(mk.x * 100)}%`, -0.5, 1.5, 0.005, (v) => setMk({ x: v }), 0.5)}
        {slider('Position Y', mk.y, `${Math.round(mk.y * 100)}%`, -0.5, 1.5, 0.005, (v) => setMk({ y: v }), 0.5)}
        {mk.s !== 'line' && mk.s !== 'mirror' && slider('Width', mk.w, `${Math.round(mk.w * 100)}%`, 0.02, 2, 0.005, (v) => setMk({ w: v }), 0.6)}
        {mk.s !== 'line' && slider(mk.s === 'mirror' ? 'Band size' : 'Height', mk.h, `${Math.round(mk.h * 100)}%`, 0.02, 2, 0.005, (v) => setMk({ h: v }), 0.6)}
        {slider('Rotation', mk.r, `${Math.round(mk.r)}°`, -180, 180, 1, (v) => setMk({ r: v }), 0)}
        {slider('Feather', mk.f, `${Math.round(mk.f * 100)}`, 0, 1, 0.01, (v) => setMk({ f: v }), 0)}
        <Switch on={mk.inv} set={(v) => setMk({ inv: v }, true)} label="Invert" note="Shows the outside of the shape instead." />
      </>}
    </>)
    const mask = sec('Mask & Crop', <>
      <div className="flex gap-1">{([['rect', 'Rectangle'], ['ellipse', 'Circle']] as const).map(([k, l]) => (
        <button key={k} className="nle-chip flex-1" aria-pressed={tf.mask === k} onClick={() => setTf({ mask: k }, true)}>{l}</button>))}</div>
      {slider('Left', cr.l, `${Math.round(cr.l * 100)}%`, 0, 0.45, 0.005, (v) => setCrop('l', v), 0)}
      {slider('Top', cr.t, `${Math.round(cr.t * 100)}%`, 0, 0.45, 0.005, (v) => setCrop('t', v), 0)}
      {slider('Right', cr.r, `${Math.round(cr.r * 100)}%`, 0, 0.45, 0.005, (v) => setCrop('r', v), 0)}
      {slider('Bottom', cr.b, `${Math.round(cr.b * 100)}%`, 0, 0.45, 0.005, (v) => setCrop('b', v), 0)}
      <button className="hud-btn w-full justify-center" onClick={() => setTf({ crop: { l: 0, t: 0, r: 0, b: 0 }, mask: 'rect' }, true)}>Reset crop</button>
    </>)
    const canvas = sec('Canvas & Ratio', <>
      <div className="grid grid-cols-4 gap-1">{ASPECTS.map(([k, w, h]) => (
        <button key={k} className="nle-chip !h-8" aria-pressed={p.w === w && p.h === h} onClick={() => commit({ ...p, w, h })}>{k}</button>))}</div>
      <div className="grid grid-cols-[66px_1fr] items-center gap-2"><span className="text-[12px] text-[var(--nle-t2)]">Background</span>
        <div className="flex items-center gap-2">
          <input type="color" aria-label="Background color" className="w-8 h-8 rounded bg-transparent shrink-0" value={p.bg} onChange={(e) => live({ ...p, bg: e.target.value })} onBlur={done} />
          <input className="field !h-8 tc uppercase" aria-label="Background hex" defaultValue={p.bg} key={p.bg}
            onBlur={(e) => { const v = e.target.value.trim(); if (/^#?[0-9a-f]{6}$/i.test(v)) commit({ ...p, bg: v.startsWith('#') ? v : '#' + v }); else e.target.value = p.bg }} />
        </div>
      </div>
    </>)
    const enhance = sec('Enhancements', <>
      <Switch on={tf.auto} set={(v) => onAuto(c, v)} label="Auto color" note="Balances brightness, contrast and color from the picture." />
      <Switch on={isStab(cm)} disabled={(!!busy && !isStab(cm)) || (cm?.kind !== 'video' && !isStab(cm))} set={(v) => onStab(c, v)} label="Stabilize"
        note={cm?.kind === 'video' || c.orig ? 'Smooths shaky footage. Makes a steady copy; your file is not changed.' : 'For video clips only.'} />
      {c.fit === 'contain' && <Switch on={!!c.bgblur} set={(v) => upd('clips', c.id, { bgblur: v }, true)} label="Blurred background" note="Fills the empty space with a blurred copy." />}
      {cm?.has_audio && <Switch on={!!c.denoise} set={(v) => upd('clips', c.id, { denoise: v }, true)} label="Clean voice" note="Removes background noise from the sound." />}
      {cm?.kind !== 'audio' && <div className="pt-1">
        <div className="text-[11px] text-[var(--nle-t3)] mb-1.5">More fixes (open in AI Tools)</div>
        <div className="grid grid-cols-2 gap-1.5">{([['match', 'Color match'], ['flicker', 'Remove flicker'], ['mblur', 'Motion blur'], ['retouch', 'Face & body']] as const).filter(([k]) => !phoneOnly() || !PC_AI.includes(k)).map(([k, l]) => (
          <button key={k} className="hud-btn justify-center !h-8 !text-xs" onClick={() => openAiTool(k)}>{l}</button>))}</div>
      </div>}
    </>)
    const subs: [VSub, string][] = [['basic', 'Basic'], ['cutout', 'Cutout'], ['mask', 'Mask'], ['enhance', 'Enhance']]
    body = cur === 'audio' ? <>{head}
      <AudioBody vol={c.volume} fi={c.fadeIn || 0} fo={c.fadeOut || 0} len={len} clean={!!c.denoise} canClean={!!cm?.has_audio} voice={c.voice}
        set={(ch, now) => upd('clips', c.id, ch, now)} done={done} />
    </> : cur === 'color' ? <>{head}
      <LutBox lut={c.lut?.id ? c.lut : undefined} keyed={!!tf.key} set={(l) => upd('clips', c.id, { lut: l }, true)} />
      <ColorPanel look={c.look} live={(l) => upd('clips', c.id, { look: l })} done={done} now={(l) => upd('clips', c.id, { look: l }, true)}
        thumb={thumb(c.media)} tab={ctab} setTab={(x) => { CTABS.set(c.id, x); setCtab(x) }}
        others={p.clips.filter((x) => x.id !== c.id).map((x, i) => [x.id, `${i + 1}. ${media[x.media]?.name || 'Clip'}`] as [string, string])}
        thumbOf={(id) => thumb(p.clips.find((x) => x.id === id)?.media || c.media)} nodes={c.gfx} onUse={(l) => upd('clips', c.id, withLook(c, l), true)}
        onAll={(g) => commit({ ...p, clips: p.clips.map((x) => ({ ...x, look: { ...g, effects: x.look?.effects } })) })} />
    </> : cur === 'speed' ? <>{head}
      <SpeedBody c={c} video={cm?.kind === 'video' || !!c.ramp} busy={!!busy} set={(v, now) => upd('clips', c.id, { speed: v }, now)} done={done} onRamp={(n) => onRamp(c, n)} />
    </> : cur === 'anim' ? <>{head}
      <Section title="Animation" onReset={c.ca && (c.ca.in || c.ca.out || c.ca.loop) ? () => upd('clips', c.id, { ca: undefined }, true) : undefined}>
        <ClipAnimPicker c={c} set={(ca) => upd('clips', c.id, { ca }, true)} />
      </Section>
      <Section title="Camera moves">
        <CameraMoves key={c.id} clip={c} len={len} local={local} ratio={p.w / p.h} pic={thumb(c.media)} set={(k2) => upd('clips', c.id, { kf: k2 as KF }, true)} say={(t) => toast(t, false)} />
      </Section>
      <Section title="Motion presets" onReset={Object.keys(kf).length ? () => upd('clips', c.id, { kf: {} }, true) : undefined}>
        <div className="grid grid-cols-3 gap-1.5">{KF_PRESETS.map(([n, mk]) => (
          <button key={n} className="nle-chip !h-8" onClick={() => {
            const k2 = mk(len); for (const q of Object.keys(k2) as KP[]) k2[q] = k2[q]!.map(([t, v]) => [Math.min(len, t), v] as [number, number])
            upd('clips', c.id, { kf: k2 }, true)
          }}>{n}</button>))}</div>
        <div className="text-[11px] text-[var(--nle-t3)]">A preset replaces this clip's keyframes. Fine-tune it in the graph below.</div>
      </Section>
      <Section title="Keyframes">
        <KfGraph kf={kf} c={c} len={len} local={local} set={(k2, now) => upd('clips', c.id, { kf: k2 }, now)} done={done} />
      </Section>
      <Section title="Camera movement">
        <NameGrid label="Camera movement" search={false} value={(c.motion || 'none') === 'none' ? '' : c.motion!} set={(k) => upd('clips', c.id, { motion: k || 'none' }, true)}
          items={MOTIONS.map(([k, n]) => ({ k: k === 'none' ? '' : k, name: n }))} />
      </Section>
      <Section title="Transition in" open={false}>
        <TransEditor p={p} c={c} onNow={(tr) => upd('clips', c.id, { trans: tr }, true)} onLive={(tr) => upd('clips', c.id, { trans: tr })} done={done} />
      </Section>
    </> : <>
      {!simple && <div className="flex gap-1 p-1 rounded-lg bg-[var(--nle-card)] border border-[var(--nle-line)]">{subs.map(([k, l]) => (
        <button key={k} className="nle-seg" aria-pressed={vsub === k} onClick={() => setVsub(k)}>{l}</button>))}</div>}
      {head}
      {simple ? <>{transform}{canvas}</> : vsub === 'basic' ? <>{transform}{blend}{cutout}{canvas}{enhance}</> : vsub === 'cutout' ? cutout : vsub === 'mask' ? <>{shapes}{mask}</> : enhance}
      {tools()}
    </>
  } else if (o) {
    const top = cm?.kind === 'video' ? cm.duration - o.in : 36000
    body = cur === 'color' ? <>
      <ColorPanel look={o.look} live={(l) => upd('overlays', o.id, { look: l })} done={done} now={(l) => upd('overlays', o.id, { look: l }, true)}
        thumb={thumb(o.media)} tab={ctab} setTab={(x) => { CTABS.set(o.id, x); setCtab(x) }} others={[]} thumbOf={() => thumb(o.media)} nodes={o.gfx} onUse={(l) => upd('overlays', o.id, withLook(o, l), true)} />
    </> : cur === 'audio' ? <><H>Audio</H>
      {o.key ? <div className="text-[11px] text-[var(--nle-t3)]">Sound is off while the background is removed.</div>
        : slider('Volume', o.volume, `${Math.round(o.volume * 100)}%`, 0, 2, 0.05, (v) => upd('overlays', o.id, { volume: v }), 1)}
    </> : <>
      <div className="text-[13px] font-medium truncate flex items-center gap-1.5"><Layers size={14} className="text-violet-300" />{cm?.name || 'Overlay'}</div>
      <H>Transform</H>
      {slider('Scale', o.w, `${Math.round(o.w * 100)}%`, 0.05, 1.5, 0.01, (v) => upd('overlays', o.id, { w: v }), 0.4)}
      {o.path ? <div className="text-[11px] text-[var(--nle-t3)]">It follows the tracked motion. Drag it in the preview to move the whole path.</div> : <>
      {slider('Position X', o.x, `${Math.round(o.x * 100)}`, 0, 1, 0.005, (v) => upd('overlays', o.id, { x: v }), 0.5)}
      {slider('Position Y', o.y, `${Math.round(o.y * 100)}`, 0, 1, 0.005, (v) => upd('overlays', o.id, { y: v }), 0.5)}</>}
      <H>Track motion</H>
      <TrackBox on={!!o.path} busy={!!busy} onTrack={(face) => onTrack?.('overlay', o.id, face)} onClear={() => upd('overlays', o.id, { path: undefined }, true)} />
      {moves}
      {slider('Opacity', o.opacity, `${Math.round(o.opacity * 100)}%`, 0, 1, 0.01, (v) => upd('overlays', o.id, { opacity: v }), 1)}
      <label className="flex items-center gap-2 text-[12px] text-[var(--nle-t2)]"><input type="checkbox" checked={o.round} onChange={(e) => upd('overlays', o.id, { round: e.target.checked }, true)} />Rounded corners</label>
      <H>Animation</H>
      <div className="flex flex-wrap gap-1">{['none', ...IN_KEYS].map((k) => (
        <button key={k} onClick={() => upd('overlays', o.id, { anim: k, out: undefined }, true)} className="nle-chip" aria-pressed={o.anim === k}>{MOTION.in[k]?.name || 'None'}</button>))}</div>
      <H>Remove background (green screen)</H>
      <div className="flex gap-1">{([['Off', ''], ['Green', '#00ff00'], ['Blue', '#0000ff']] as [string, string][]).map(([l, k]) => (
        <button key={l} className="nle-chip flex-1" aria-pressed={o.key.toLowerCase() === k} onClick={() => upd('overlays', o.id, { key: k }, true)}>{l}</button>))}
        <input type="color" title="Pick any color" className="w-9 h-7 rounded bg-transparent" value={o.key || '#00ff00'} onChange={(e) => upd('overlays', o.id, { key: e.target.value })} onBlur={done} />
      </div>
      {o.key && slider('Strength', o.keyStrength, `${Math.round(o.keyStrength * 100)}`, 0.02, 0.6, 0.01, (v) => upd('overlays', o.id, { keyStrength: v }))}
      <div className="grid grid-cols-2 gap-2">
        <Field label="Starts at (s)"><input type="number" step={0.1} min={0} className="field" value={+o.start.toFixed(2)} onChange={(e) => upd('overlays', o.id, { start: Math.max(0, +e.target.value) })} onBlur={done} /></Field>
        <Field label="Length (s)"><input type="number" step={0.1} min={0.2} className="field" value={+o.dur.toFixed(2)} onChange={(e) => upd('overlays', o.id, { dur: Math.max(0.2, Math.min(top, +e.target.value)) })} onBlur={done} /></Field>
      </div>
      {tools(false)}
    </>
  } else if (x) {
    const STY = ['color', 'bg', 'stroke', 'font', 'size', 'anim', 'y'] as const
    body = <TextBody x={x} set={(ch, now) => upd('texts', x.id, ch, now)} done={done} tools={tools()}
      track={<>{moves}<TrackBox on={!!x.path} busy={!!busy} onTrack={(face) => onTrack?.('text', x.id, face)} onClear={() => upd('texts', x.id, { path: undefined }, true)} /></>}
      onAllCaps={() => commit({ ...p, texts: p.texts.map((y) => (y.cap ? { ...y, ...Object.fromEntries(STY.map((q) => [q, x[q]])) } : y)) })} />
  } else if (a) {
    body = <>
      <div className="flex items-center gap-2"><span className="grid place-items-center w-7 h-7 rounded bg-[var(--nle-card)] text-[var(--nle-acc-hi)] shrink-0"><Music size={15} /></span>
        <div className="text-[13px] font-medium truncate" title={media[a.media]?.name}>{media[a.media]?.name || 'Audio'}</div></div>
      <AudioBody vol={a.volume} fi={a.fadeIn || 0} fo={a.fadeOut || 0} len={a.out - a.in} clean={!!a.denoise} canClean voice={a.voice} set={(ch, now) => upd('audio', a.id, ch, now)} done={done} />
      <Section title="Auto ducking">
        <Switch on={!!a.duck} set={(v) => upd('audio', a.id, { duck: v ? 12 : undefined }, true)} label="Lower under speech"
          note="For music: it gets quieter by itself whenever a voice or any other sound in the video plays, and comes back after." />
        {!!a.duck && <MixSlider label="Lower by" value={a.duck} min={3} max={30} step={1} def={12} fmt={(v) => `−${v.toFixed(0)} dB`} set={(v) => upd('audio', a.id, { duck: v }, true)} />}
      </Section>
      <Field label="Starts at (s)"><input type="number" step={0.1} min={0} className="field" value={+a.start.toFixed(2)} onChange={(e) => upd('audio', a.id, { start: Math.max(0, +e.target.value) })} onBlur={done} /></Field>
      {tools()}
    </>
  } else {
    const USE: Record<string, string> = { '9:16': 'Reels', '16:9': 'YouTube', '1:1': 'Square', '4:5': 'Portrait' }
    const len = fmt(total(p)).replace(/\.\d$/, '')
    body = <>
      <H>Shape</H>
      <div className="nle-ratios" role="radiogroup" aria-label="Shape of the video">{ASPECTS.map(([k, w, h]) => (
        <button key={k} role="radio" aria-checked={p.w === w && p.h === h} onClick={() => commit({ ...p, w, h })} className="nle-ratio">
          <span className="nle-ratio-pic"><i style={{ aspectRatio: `${w} / ${h}`, [w >= h ? 'width' : 'height']: w === h ? 20 : 26 }} /></span><b>{k}</b><small>{USE[k]}</small></button>))}</div>
      <H>Background</H>
      <div>
        <div className="flex items-center gap-1.5 mb-2" role="group" aria-label="Background colors">{['#000000', '#ffffff', '#1f2937', '#4f46e5', '#0f766e', '#be123c', '#f59e0b'].map((c2) => (
          <button key={c2} className="nle-sw !w-6 !h-6 !rounded-full" role="radio" aria-checked={p.bg.toLowerCase() === c2} aria-label={`Background ${c2}`} style={{ background: c2 }} onClick={() => commit({ ...p, bg: c2 })} />))}</div>
        <div className="nle-color">
          <input type="color" aria-label="Background color" value={p.bg} onChange={(e) => live({ ...p, bg: e.target.value })} onBlur={done} />
          <input className="tc uppercase" aria-label="Background hex" defaultValue={p.bg} key={p.bg}
            onBlur={(e) => { const v = e.target.value.trim(); if (/^#?[0-9a-f]{6}$/i.test(v)) commit({ ...p, bg: v.startsWith('#') ? v : '#' + v }); else e.target.value = p.bg }} />
        </div>
      </div>
      {p.clips.length > 0 && <>
        <H>Filter for every clip</H>
        <div>
          <select className="field" value={p.clips.every((c2) => (c2.look?.preset || '') === (p.clips[0].look?.preset || '')) ? p.clips[0].look?.preset || '' : 'mixed'}
            onChange={(e) => e.target.value !== 'mixed' && commit({ ...p, clips: p.clips.map((y) => ({ ...y, look: { ...(y.look || {}), preset: e.target.value, intensity: y.look?.intensity ?? 1 } })) })}>
            {!p.clips.every((c2) => (c2.look?.preset || '') === (p.clips[0].look?.preset || '')) && <option value="mixed">Mixed</option>}
            {PRESETS.map(([k, n]) => <option key={k || 'none'} value={k}>{n}</option>)}
          </select>
        </div>
      </>}
      <H>In this video</H>
      <dl className="nle-stats">{([[<Film size={14} />, p.clips.length, 'Clips'], [<Type size={14} />, p.texts.length, 'Texts'], [<Layers size={14} />, (p.overlays || []).length, 'Overlays'], [<Music size={14} />, p.audio.length, 'Sounds'], [<Gauge size={14} />, len, 'Length'], [<Maximize size={14} />, `${Math.min(p.w, p.h)}p`, 'Size']] as [React.ReactNode, React.ReactNode, string][]).map(([ic, v, l]) => (
        <div key={l}><dt>{ic}{l}</dt><dd>{v}</dd></div>))}</dl>
      {!TOUCH && <>
        <H>Shortcuts</H>
        <div className="nle-keys">{([['Space', 'Play'], ['S', 'Split'], ['Q', 'Trim start'], ['W', 'Trim end'], ['Del', 'Delete'], ['T', 'Text'], ['C', 'Razor'], ['V', 'Select'], ['Ctrl+Z', 'Undo'], ['F2', 'All tools']] as const).map(([k, l]) => <div key={k}><kbd>{k}</kbd><span>{l}</span></div>)}</div>
      </>}
      <div className="text-[11px] text-[var(--nle-t3)] leading-relaxed">{say('Click', 'Tap')} a clip, text, overlay or sound on the timeline to change it. {say('Click', 'Tap')} ◆ between two clips for a transition.</div>
    </>
  }
  return (
    <aside className={`flex flex-col min-h-0 overflow-hidden ${bare ? 'flex-1 w-full' : 'nle-panel w-[320px] shrink-0'}`}>
      <div role="tablist" aria-label="Inspector" className="flex gap-4 px-3 border-b border-[var(--nle-line)] overflow-x-auto scroll-thin shrink-0">
        {avail.map((k) => <button key={k} role="tab" aria-selected={cur === k} className="nle-utab" onClick={() => setTab(k)}>{LABEL[k]}</button>)}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto scroll-thin p-3 space-y-3">{body}</div>
    </aside>
  )
}
