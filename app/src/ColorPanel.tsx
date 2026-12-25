/** Lightroom-style colour grading panel. Every control writes a part of the grade (see grade.ts). */
import { useEffect, useMemo, useState } from 'react'
import { Aperture, Bookmark, Circle, CircleDot, Copy, Clipboard, LayoutGrid, Palette, RotateCcw, Sun, Trash2, Wand2 } from 'lucide-react'
import { COLOR_PRESETS, lookId, DETAIL_ID, HSL_CH, gradeOf, gradeThumb, isGraded, mixerGet, mixerSet, type AdjKey, type CurveCh, type Grade, type HueCh, type Pt, type Zone } from './grade'
import { toast } from './api'
import { dropLook, saveLook, useLooks, type Look } from './studio/looks'
import type { Graph } from './gfx/graph'
import { CurveEditor, HUE_TRACK, IconTabs, Menu, Section, Seg, Slider, Wheel, hueColor } from './ui'

export type CTab = 'auto' | 'light' | 'color' | 'effects' | 'presets'
type Props = {
  look: Grade | undefined; live: (g: Grade) => void; done: () => void; now: (g: Grade) => void
  thumb: string; others: [string, string][]; thumbOf: (key: string) => string; onAll?: (g: Grade) => void
  nodes?: Graph; onUse?: (l: Look) => void
  tab: CTab; setTab: (t: CTab) => void
}

const LIGHT: [AdjKey, string, number, number, string?][] = [
  ['exposure', 'Exposure', -2, 2, 'linear-gradient(90deg,#0b0b0e,#8d8f99 50%,#fff)'], ['contrast', 'Contrast', -1, 1, 'linear-gradient(90deg,#55575f,#8d8f99 50%,#000 50.5%,#fff)'],
  ['highlights', 'Highlights', -1, 1], ['shadows', 'Shadows', -1, 1], ['whites', 'Whites', -1, 1], ['blacks', 'Blacks', -1, 1],
]
const SECTIONS: Record<string, (g: Grade) => Partial<Grade>> = {
  light: (g) => ({ adjust: pick(g.adjust, ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks']) }),
  curve: (g) => ({ curves: g.curves }),
  wb: (g) => ({ adjust: pick(g.adjust, ['temperature', 'tint']) }),
  presence: (g) => ({ adjust: pick(g.adjust, ['vibrance', 'saturation']) }),
  mixer: (g) => ({ hueCurves: g.hueCurves }),
  grading: (g) => ({ wheels: g.wheels }),
  vignette: (g) => ({ details: pickD(g.details, 'vignette') }),
  grain: (g) => ({ details: pickD(g.details, 'grain') }),
}
function pick(a: Grade['adjust'], keys: string[]) { const o: any = {}; for (const k of keys) if ((a as any)?.[k]) o[k] = (a as any)[k]; return o }
function pickD(d: Grade['details'], pre: string) { const o: any = {}; for (const [k, v] of Object.entries(d || {})) if (k.startsWith(pre)) o[k] = v; return o }
/** Remove a section's values from the grade (used by Reset and the eye toggle). */
function strip(g: Grade, id: string): Grade {
  const part = SECTIONS[id](g), out: any = { ...g }
  for (const [k, v] of Object.entries(part)) {
    if (k === 'curves' || k === 'hueCurves' || k === 'wheels') delete out[k]
    else if (v) { const rest = { ...(out[k] || {}) }; for (const kk of Object.keys(v)) delete rest[kk]; out[k] = Object.keys(rest).length ? rest : undefined }
  }
  return out
}
function merge(g: Grade, part: Partial<Grade>): Grade {
  const out: any = { ...g }
  for (const [k, v] of Object.entries(part)) out[k] = typeof v === 'object' && v && !Array.isArray(v) ? { ...(out[k] || {}), ...v } : v
  return out
}
const hasAny = (o: object | undefined): boolean => !!o && Object.values(o).some((v): boolean => (Array.isArray(v) ? v.length > 0 : typeof v === 'object' && v ? hasAny(v) : !!v))

// ── picture statistics for Auto tools (read from the clip's thumbnail) ──
function useImg(src: string) {
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  useEffect(() => { if (!src) return; const i = new Image(); i.onload = () => setImg(i); i.src = src; return () => { i.onload = null } }, [src])
  return img
}
function stats(img: HTMLImageElement) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64
  const x = c.getContext('2d', { willReadFrequently: true })!; x.drawImage(img, 0, 0, 64, 64)
  const d = x.getImageData(0, 0, 64, 64).data; let r = 0, g = 0, b = 0, l2 = 0, n = 0
  for (let i = 0; i < d.length; i += 4) { const R = d[i] / 255, G = d[i + 1] / 255, B = d[i + 2] / 255, L = 0.2126 * R + 0.7152 * G + 0.0722 * B; r += R; g += G; b += B; l2 += L * L; n++ }
  r /= n; g /= n; b /= n; const l = 0.2126 * r + 0.7152 * g + 0.0722 * b
  return { r, g, b, l, sd: Math.sqrt(Math.max(0, l2 / n - l * l)) }
}
const cl = (v: number, a = 1) => +Math.max(-a, Math.min(a, v)).toFixed(3)

export function ColorPanel({ look, live, done, now, thumb, others, thumbOf, onAll, tab, setTab, nodes, onUse }: Props) {
  const g: Grade = look || {}
  const img = useImg(thumb)
  const a = g.adjust || {}, d = { ...DETAIL_ID, ...(g.details || {}) }
  const byp: Record<string, Partial<Grade>> = (g as any).bypass || {}
  const setA = (k: AdjKey, v: number, commit = false) => { const nx = { ...g, adjust: { ...a, [k]: v } }; (commit ? now : live)(nx) }
  const setD = (k: string, v: number) => live({ ...g, details: { ...(g.details || {}), [k]: v } })
  const sl = (k: AdjKey, label: string, min: number, max: number, track?: string, hint?: string) =>
    <Slider key={k} label={label} value={a[k] || 0} min={min} max={max} step={k === 'exposure' ? 0.01 : 0.01} center track={track} hint={hint}
      fmt={k === 'exposure' ? (v) => `${v > 0 ? '+' : ''}${v.toFixed(2)}` : undefined} onChange={(v) => setA(k, v)} onCommit={done} />
  const secProps = (id: string, title: string) => ({
    title, on: !byp[id], onReset: hasAny(SECTIONS[id](g)) ? () => now(strip(g, id)) : undefined,
    onToggle: () => {
      if (byp[id]) { const { [id]: back, ...rest } = byp; now({ ...merge(g, back), bypass: Object.keys(rest).length ? rest : undefined } as Grade) }
      else if (hasAny(SECTIONS[id](g))) now({ ...strip(g, id), bypass: { ...byp, [id]: SECTIONS[id](g) } } as Grade)
    },
  })
  const dots = {
    light: hasAny(SECTIONS.light(g)) || hasAny(g.curves), color: hasAny(SECTIONS.wb(g)) || hasAny(SECTIONS.presence(g)) || hasAny(g.hueCurves) || hasAny(g.wheels),
    effects: !!g.details?.vignette || !!g.details?.grain,
  }
  return (
    <div className="space-y-3">
      <IconTabs<CTab> value={tab} set={setTab} dots={dots} items={[
        ['auto', 'Auto', <Wand2 size={16} key="a" />], ['light', 'Light', <Sun size={16} key="l" />], ['color', 'Color', <Palette size={16} key="c" />],
        ['effects', 'Effects', <Aperture size={16} key="e" />], ['presets', 'Presets', <LayoutGrid size={16} key="p" />]]} />
      {tab === 'auto' && <AutoTab g={g} img={img} now={now} others={others} thumbOf={thumbOf} onAll={onAll} />}
      {tab === 'light' && <>
        <Section {...secProps('light', 'Light')}>
          {LIGHT.map(([k, l, lo, hi, tr]) => sl(k, l, lo, hi, tr))}
        </Section>
        <Section {...secProps('curve', 'Tone curve')}><CurvePane g={g} live={live} done={done} now={now} /></Section>
      </>}
      {tab === 'color' && <>
        <Section {...secProps('wb', 'White balance')}>
          {sl('temperature', 'Temp', -1, 1, 'linear-gradient(90deg,#3d7bff,#d9dce6 50%,#ffc83d)', 'Cooler (blue) or warmer (yellow)')}
          {sl('tint', 'Tint', -1, 1, 'linear-gradient(90deg,#33c45a,#d9dce6 50%,#e04bd0)', 'Green or magenta')}
        </Section>
        <Section {...secProps('presence', 'Presence')}>
          {sl('vibrance', 'Vibrance', -1, 1, 'linear-gradient(90deg,#8a8d99,#c58a5a 60%,#ff7b2f)', 'Boosts dull colours more than strong ones and protects skin')}
          {sl('saturation', 'Saturation', -1, 1, `linear-gradient(90deg,#8a8d99,#8a8d99 50%,transparent 50%), ${HUE_TRACK}`, 'All colours equally')}
        </Section>
        <Section {...secProps('mixer', 'Color mixer')}><Mixer g={g} live={live} done={done} /></Section>
        <Section {...secProps('grading', 'Color grading')}><Grading g={g} live={live} done={done} now={now} /></Section>
      </>}
      {tab === 'effects' && <>
        <Section {...secProps('vignette', 'Vignette')}>
          <Slider label="Amount" value={d.vignette} min={0} max={1} onChange={(v) => setD('vignette', v)} onCommit={done} track="linear-gradient(90deg,#9aa0b4,#000)" />
          <Slider label="Midpoint" value={d.vignetteMidpoint} def={0.5} min={0} max={1} onChange={(v) => setD('vignetteMidpoint', v)} onCommit={done} disabled={!d.vignette} />
          <Slider label="Roundness" value={d.vignetteRoundness} min={-1} max={1} center onChange={(v) => setD('vignetteRoundness', v)} onCommit={done} disabled={!d.vignette} />
          <Slider label="Feather" value={d.vignetteFeather} def={0.65} min={0} max={1} onChange={(v) => setD('vignetteFeather', v)} onCommit={done} disabled={!d.vignette} />
        </Section>
        <Section {...secProps('grain', 'Film grain')}>
          <Slider label="Amount" value={d.grain} min={0} max={1} onChange={(v) => setD('grain', v)} onCommit={done} />
          <Slider label="Size" value={d.grainSize} def={0.25} min={0} max={1} onChange={(v) => setD('grainSize', v)} onCommit={done} disabled={!d.grain} />
          <Slider label="Roughness" value={d.grainRoughness} def={0.5} min={0} max={1} onChange={(v) => setD('grainRoughness', v)} onCommit={done} disabled={!d.grain} />
        </Section>
        <p className="text-[12px] text-[var(--fx-t2)] leading-relaxed">Blur, glow and pixelate are in the Effects library on the left.</p>
      </>}
      {tab === 'presets' && <Presets g={g} img={img} now={now} live={live} done={done} onAll={onAll} nodes={nodes} onUse={onUse} />}
    </div>
  )
}

function CurvePane({ g, live, done, now }: { g: Grade; live: (g: Grade) => void; done: () => void; now: (g: Grade) => void }) {
  const [ch, setCh] = useState<CurveCh>('master')
  const col: Record<CurveCh, string> = { master: '#e8eaf2', red: '#ff5a5a', green: '#4ade80', blue: '#60a5fa' }
  const set = (p: Pt[], commit = false) => {
    const flat = p.length === 2 && p.every(([x, y]) => Math.abs(x - y) < 1e-3)
    const c = { ...(g.curves || {}) }; if (flat) delete c[ch]; else c[ch] = p.map(([x, y]) => [+x.toFixed(4), +y.toFixed(4)] as Pt)
    const nx = { ...g, curves: Object.keys(c).length ? c : undefined }; (commit ? now : live)(nx)
  }
  return <div className="space-y-2">
    <Seg<CurveCh> label="Curve channel" value={ch} set={setCh} items={[['master', 'RGB'], ['red', <span key="r" className="text-[#ff7b7b]">Red</span>], ['green', <span key="g" className="text-[#5be38f]">Green</span>], ['blue', <span key="b" className="text-[#7cb6ff]">Blue</span>]]} />
    <CurveEditor points={g.curves?.[ch]} color={col[ch]} onChange={(p) => set(p)} onCommit={done} />
    <div className="flex items-center justify-between text-[11.5px] text-[var(--fx-t2)]">
      <span>Click to add a point. Drag a point out to remove it.</span>
      <button className="fx-ico" title="Reset this curve" onClick={() => set([[0, 0], [1, 1]], true)} disabled={!g.curves?.[ch]}><RotateCcw size={13} /></button>
    </div>
  </div>
}

function Mixer({ g, live, done }: { g: Grade; live: (g: Grade) => void; done: () => void }) {
  const [mode, setMode] = useState<'hsl' | 'color'>('hsl')
  const [ch, setCh] = useState<HueCh>('hueVsHue')
  const [pickI, setPickI] = useState(0)
  const set = (c: HueCh, i: number, v: number) => { const vals = mixerGet(g, c); vals[i] = v; live(mixerSet(g, c, vals)) }
  const track = (c: HueCh, h: number) => c === 'hueVsHue' ? `linear-gradient(90deg,${hueColor(h - 30)},${hueColor(h)},${hueColor(h + 30)})`
    : c === 'hueVsSaturation' ? `linear-gradient(90deg,#8a8d99,${hueColor(h)})` : `linear-gradient(90deg,${hueColor(h, 90, 12)},${hueColor(h, 90, 50)},${hueColor(h, 90, 88)})`
  const row = (c: HueCh, i: number, label: string) => <Slider key={c + i} label={label} value={mixerGet(g, c)[i]} min={-1} max={1} center track={track(c, HSL_CH[i][2])} onChange={(v) => set(c, i, v)} onCommit={done} />
  const NAMES: Record<HueCh, string> = { hueVsHue: 'Hue', hueVsSaturation: 'Saturation', hueVsLuma: 'Luminance' }
  return <div className="space-y-2">
    <div className="flex items-center gap-2">
      <span className="text-[12px] text-[var(--fx-t2)]">Adjust</span>
      <div className="flex-1"><Seg label="Mixer mode" value={mode} set={setMode} items={[['hsl', 'HSL'], ['color', 'Color']]} /></div>
    </div>
    {mode === 'hsl' ? <>
      <Seg<HueCh> label="Mixer property" value={ch} set={setCh} items={[['hueVsHue', 'Hue'], ['hueVsSaturation', 'Saturation'], ['hueVsLuma', 'Luminance']]} />
      {HSL_CH.map(([, l], i) => row(ch, i, l))}
    </> : <>
      <div className="flex items-center justify-between px-1 py-1">{HSL_CH.map(([k, l, h], i) => (
        <button key={k} className="fx-chipdot" style={{ background: hueColor(h) }} aria-pressed={pickI === i} title={l} aria-label={l} onClick={() => setPickI(i)} />))}</div>
      <div className="text-[12px] font-medium text-[var(--fx-t1)]">{HSL_CH[pickI][1]}</div>
      {(['hueVsHue', 'hueVsSaturation', 'hueVsLuma'] as HueCh[]).map((c) => row(c, pickI, NAMES[c]))}
    </>}
  </div>
}

const ZONES: [Zone, string][] = [['shadows', 'Shadows'], ['midtones', 'Midtones'], ['highlights', 'Highlights']]
function Grading({ g, live, done, now }: { g: Grade; live: (g: Grade) => void; done: () => void; now: (g: Grade) => void }) {
  const [view, setView] = useState<'all' | Zone>('all')
  const [menu, setMenu] = useState(false)
  const w = (z: Zone) => g.wheels?.[z] || { hue: 0, amount: 0, level: 0 }
  const set = (z: Zone, ch: Partial<{ hue: number; amount: number; level: number }>, commit = false) => {
    const v = { ...w(z), ...ch }, wh = { ...(g.wheels || {}) }
    if (!v.amount && !v.level) delete wh[z]; else wh[z] = { hue: Math.round(v.hue * 10) / 10 % 360, amount: +v.amount.toFixed(3), level: +v.level.toFixed(3) }
    const nx = { ...g, wheels: Object.keys(wh).length ? wh : undefined }; (commit ? now : live)(nx)
  }
  const edited = (z: Zone) => !!(g.wheels?.[z]?.amount || g.wheels?.[z]?.level)
  const icon = (z: Zone | 'all') => z === 'all' ? <span key="all" className="flex gap-[2px]"><Circle size={9} /><Circle size={9} /><Circle size={9} /></span>
    : z === 'shadows' ? <CircleDot key={z} size={14} className="opacity-60" /> : z === 'midtones' ? <CircleDot key={z} size={14} /> : <Circle key={z} size={14} fill="currentColor" />
  const one = (z: Zone, size: number) => {
    const v = w(z)
    return <div className="space-y-1.5">
      <Wheel label={z} hue={v.hue} amount={v.amount} size={size} onChange={(h, am) => set(z, { hue: h, amount: am })} onCommit={done} />
      <div className="flex items-center gap-2 justify-center text-[11.5px] text-[var(--fx-t2)]">
        <span className="w-3 h-3 rounded-sm ring-1 ring-[color:rgba(255,255,255,0.25)]" style={{ background: v.amount ? hueColor(v.hue, v.amount * 100, 50) : '#777' }} />
        {ZONES.find(([k]) => k === z)![1]}
      </div>
    </div>
  }
  return <div className="space-y-3">
    <div className="flex items-center gap-1">
      <span className="text-[12px] text-[var(--fx-t2)] mr-1">Adjust</span>
      {(['all', 'shadows', 'midtones', 'highlights'] as const).map((k) => (
        <button key={k} className="fx-ico relative !w-8" aria-pressed={view === k ? true : undefined} style={view === k ? { background: 'var(--fx-s3)', color: '#fff' } : undefined}
          title={k === 'all' ? '3-way view' : ZONES.find(([z]) => z === k)![1]} onClick={() => setView(k)}>
          {icon(k)}{k !== 'all' && edited(k) && <i className="fx-tabdot" />}</button>))}
      <div className="flex-1" />
      <div className="relative"><button className="fx-ico" aria-haspopup="menu" onClick={() => setMenu(!menu)} title="Grading options">▾</button>
        {menu && <Menu close={() => setMenu(false)} items={[
          ['Reset all wheels', () => now({ ...g, wheels: undefined }), !g.wheels],
          ['Copy wheels', () => localStorage.setItem('fulato.wheels', JSON.stringify(g.wheels || {}))],
          ['Paste wheels', () => { try { now({ ...g, wheels: JSON.parse(localStorage.getItem('fulato.wheels') || '{}') }) } catch { /* nothing copied */ } }, !localStorage.getItem('fulato.wheels')],
        ]} />}</div>
    </div>
    {view === 'all'
      ? <div className="grid grid-cols-3 gap-2">{ZONES.map(([z]) => <div key={z}>{one(z, 92)}
        <Slider label="Lum" value={w(z).level} min={-1} max={1} center track="linear-gradient(90deg,#000,#888 50%,#fff)" onChange={(v) => set(z, { level: v })} onCommit={done} /></div>)}</div>
      : <div className="space-y-2">
        {one(view, 176)}
        <Slider label="Hue" value={w(view).hue} def={0} min={0} max={359.9} step={0.5} mul={1} unit="°" track={HUE_TRACK} onChange={(v) => set(view, { hue: v })} onCommit={done} />
        <Slider label="Saturation" value={w(view).amount} min={0} max={1} track={`linear-gradient(90deg,#8a8d99,${hueColor(w(view).hue)})`} onChange={(v) => set(view, { amount: v })} onCommit={done} />
        <Slider label="Luminance" value={w(view).level} min={-1} max={1} center track="linear-gradient(90deg,#000,#888 50%,#fff)" onChange={(v) => set(view, { level: v })} onCommit={done} />
      </div>}
  </div>
}

function AutoTab({ g, img, now, others, thumbOf, onAll }: { g: Grade; img: HTMLImageElement | null; now: (g: Grade) => void; others: [string, string][]; thumbOf: (k: string) => string; onAll?: (g: Grade) => void }) {
  const [ref, setRef] = useState(others[0]?.[0] || '')
  const refImg = useImg(ref ? thumbOf(ref) : '')
  const a = g.adjust || {}
  const enhance = () => {
    if (!img) return; const s = stats(img)
    now({ ...g, adjust: { ...a, exposure: cl(Math.log2(0.46 / Math.max(0.03, s.l)) * 0.8, 1), contrast: cl((0.21 / Math.max(0.05, s.sd) - 1) * 0.35, 0.4), vibrance: 0.12 } })
  }
  const wb = () => {
    if (!img) return; const s = stats(img)
    now({ ...g, adjust: { ...a, temperature: cl((s.b - s.r) / 0.16), tint: cl((s.g - (s.r + s.b) / 2) / 0.12) } })
  }
  const match = () => {
    if (!img || !refImg) return; const m = stats(img), r = stats(refImg)
    now({ ...g, adjust: { ...a, exposure: cl(Math.log2(Math.max(0.03, r.l) / Math.max(0.03, m.l)), 2), temperature: cl(((r.r - r.b) - (m.r - m.b)) / 0.16), tint: cl(((m.g - (m.r + m.b) / 2) - (r.g - (r.r + r.b) / 2)) / 0.12) } })
  }
  return <div className="space-y-3">
    <Section title="Automatic">
      <div className="grid gap-2">
        <button className="hud-btn justify-center !h-9" onClick={enhance} disabled={!img}><Wand2 size={14} />Auto enhance</button>
        <button className="hud-btn justify-center !h-9" onClick={wb} disabled={!img}><Sun size={14} />Auto white balance</button>
      </div>
      <p className="text-[12px] text-[var(--fx-t2)] leading-relaxed">Reads the clip's picture and sets Light and White balance. You can fine-tune the values afterwards.</p>
    </Section>
    <Section title="Match color">
      {others.length ? <>
        <select className="field !h-9" aria-label="Clip to match" value={ref} onChange={(e) => setRef(e.target.value)}>{others.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
        <button className="hud-btn justify-center !h-9" onClick={match} disabled={!img || !refImg}><Palette size={14} />Match this clip to it</button>
        <p className="text-[12px] text-[var(--fx-t2)] leading-relaxed">Matches brightness and colour balance to the chosen clip.</p>
      </> : <p className="text-[12px] text-[var(--fx-t2)]">Add a second clip to match colours between clips.</p>}
    </Section>
    {onAll && <Section title="Whole timeline">
      <button className="hud-btn justify-center !h-9 w-full" onClick={() => onAll(g)} disabled={!isGraded(g)}><Copy size={14} />Apply this grade to every clip</button>
    </Section>}
  </div>
}

const NONE: Look[] = []
function Presets({ g, img, now, live, done, onAll, nodes, onUse }: { g: Grade; img: HTMLImageElement | null; now: (g: Grade) => void; live: (g: Grade) => void; done: () => void; onAll?: (g: Grade) => void; nodes?: Graph; onUse?: (l: Look) => void }) {
  const mine = useLooks() || NONE
  const [q, setQ] = useState('')
  const bad = (e: Error) => toast(e.message, false)
  const colorOnly = (x: Grade): Grade => ({ adjust: x.adjust, wheels: x.wheels, curves: x.curves, hueCurves: x.hueCurves, details: x.details })
  const builtIn = useMemo(() => COLOR_PRESETS.map(([id, name, adj, det]) => ({ id, name, g: { adjust: adj, details: det } as Grade })), [])
  const own = (p: object): Look | undefined => ('mine' in p ? p.mine as Look : undefined)
  const all = [...mine.map((m) => ({ id: m.id, name: m.name, g: gradeOf(m.look) || m.look, mine: m })), ...builtIn]
  const thumbs = useMemo(() => img ? Object.fromEntries(all.map((p) => [p.id, gradeThumb(img, p.g)])) : {}, [img, mine])
  const list = all.filter((p) => !q.trim() || p.name.toLowerCase().includes(q.trim().toLowerCase()))
  const film = COLOR_PRESETS.some(([id]) => id === lookId(g.preset)) ? undefined : g.preset
  const apply = (x: Grade) => now({ ...colorOnly(x), intensity: g.intensity ?? 1, preset: film, effects: g.effects })
  const same = (x: Grade) => JSON.stringify(colorOnly(x).adjust || {}) === JSON.stringify(g.adjust || {}) && !!hasAny(x.adjust) === !!hasAny(g.adjust)
  return <div className="space-y-3">
    <div className="flex gap-2">
      <input className="field !h-8 flex-1" placeholder="Search presets" aria-label="Search presets" value={q} onChange={(e) => setQ(e.target.value)} />
      <button className="fx-ico !w-8 !h-8" title="Save the current grade as a preset" disabled={!isGraded(g) && !nodes?.n.length}
        onClick={() => saveLook('My look', g, nodes).then((x) => toast(`Look “${x.name}” saved`), bad)}><Bookmark size={15} /></button>
      <button className="fx-ico !w-8 !h-8" title="Copy this grade" onClick={() => localStorage.setItem('fulato.gradeClip', JSON.stringify(colorOnly(g)))} disabled={!isGraded(g)}><Copy size={14} /></button>
      <button className="fx-ico !w-8 !h-8" title="Paste a copied grade" disabled={!localStorage.getItem('fulato.gradeClip')}
        onClick={() => { try { apply(JSON.parse(localStorage.getItem('fulato.gradeClip') || '{}')) } catch { /* nothing copied */ } }}><Clipboard size={14} /></button>
      <button className="fx-ico !w-8 !h-8" title="Reset all colour settings" onClick={() => now({ preset: film, effects: g.effects })} disabled={!isGraded(g)}><RotateCcw size={14} /></button>
    </div>
    <Slider label="Amount" value={g.intensity ?? 1} def={1} min={0} max={1} onChange={(v) => live({ ...g, intensity: v })} onCommit={done} hint="How strongly the whole grade is applied" />
    <div className="grid grid-cols-2 gap-2">{list.map((p) => (
      <div key={p.id} className="relative group">
        <button className="fx-card w-full" aria-pressed={same(p.g)} onClick={() => (own(p) && onUse ? onUse(own(p)!) : apply(p.g))} title={`Apply ${p.name}`}>
          {thumbs[p.id] ? <img src={thumbs[p.id]} alt="" /> : <div className="fx-card-ph" />}<span>{p.name}</span>
        </button>
        {own(p) && <button className="absolute top-1 right-1 fx-ico !w-6 !h-6 bg-[color:rgba(0,0,0,0.7)] opacity-0 group-hover:opacity-100 focus:opacity-100" title="Delete preset"
          onClick={() => dropLook(p.id).catch(bad)}><Trash2 size={12} /></button>}
      </div>))}</div>
    {onAll && <button className="hud-btn justify-center !h-9 w-full" onClick={() => onAll(g)} disabled={!isGraded(g)}>Apply to every clip</button>}
  </div>
}
