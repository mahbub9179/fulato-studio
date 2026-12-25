/** The panes with effects, filters, transitions and templates. */
import { Plus, Trash2, Layers, Palette } from 'lucide-react'
import { useState } from 'react'
import { toast } from '../api'
import { fontCss } from '../fonts'
import { FILTERS, lookId, PRESET_CSS } from '../grade'
import { Slider } from '../ui'
import { askName } from '../studio/menu/ask'
import {
  type Look, type Trans, type Clip, type KF, type Media, type Project, type Sel, type Adj, ADJ0, PRESETS, FILM_LOOKS, FX, MOTIONS, TRANS, lookCss, uid,
  clipLen, thumb, EFX,
} from './model'
import { say, live } from './files'
import { EFX_CATS, FxArt } from './motion'
import { type Peek, type LibItem, Library, Pic, PixPic, GradePic, TrPic, FILTER_CATS, FILTER_CAT, TRANS_CATS, TRANS_CAT } from './library'
import { vignette } from './stage'
import { type CapStyle, CAP_STYLES, capStyle } from './SmartTools'

type Tpl = { name: string; note: string; look: Look; motion: 'none' | 'zoom' | 'pan' | 'slow'; trans: Trans; cap: CapStyle; mine?: boolean }
const TEMPLATES: Tpl[] = [
  { name: 'Reel Pop', note: 'Punchy color, zooms, word-by-word captions', look: { preset: 'bright-day', intensity: 0.8 }, motion: 'zoom', trans: { kind: 'zoom', dur: 0.3 }, cap: 'yellow' },
  { name: 'Clean Vlog', note: 'True color, soft crossfades, clean captions', look: { preset: 'crisp', intensity: 0.7 }, motion: 'none', trans: { kind: 'fade', dur: 0.4 }, cap: 'clean' },
  { name: 'Cinematic', note: 'Deep contrast, vignette, grain, dips to black', look: { preset: 'bold', intensity: 0.7, details: { vignette: 0.45, grain: 0.15 } }, motion: 'slow', trans: { kind: 'black', dur: 0.8 }, cap: 'clean' },
  { name: 'Warm Story', note: 'Golden light, gentle pans, boxed captions', look: { preset: 'golden', intensity: 0.85 }, motion: 'pan', trans: { kind: 'fade', dur: 0.5 }, cap: 'boxed' },
  { name: 'Retro Tape', note: 'VHS color, film grain, flash cuts', look: { preset: 'video-tape', intensity: 1, details: { grain: 0.4 } }, motion: 'none', trans: { kind: 'white', dur: 0.4 }, cap: 'words' },
  { name: 'Monochrome', note: 'Black and white, soft vignette', look: { preset: 'silver-mono', intensity: 1, details: { vignette: 0.3 } }, motion: 'slow', trans: { kind: 'fade', dur: 0.6 }, cap: 'clean' },
  { name: 'Food & Product', note: 'Rich color that makes things pop', look: { preset: 'market', intensity: 0.8 }, motion: 'zoom', trans: { kind: 'slide-left', dur: 0.35 }, cap: 'boxed' },
  { name: 'Soft Portrait', note: 'Gentle skin tones, calm movement', look: { preset: 'portrait', intensity: 0.8 }, motion: 'slow', trans: { kind: 'fade', dur: 0.5 }, cap: 'clean' },
]
const myTemplates = (): Tpl[] => { try { return JSON.parse(localStorage.getItem('studio.templates') || '[]') } catch { return [] } }
function applyTemplate(p: Project, tp: Tpl): Project {
  const capped = p.texts.some((x) => x.cap)
  return {
    ...p,
    clips: p.clips.map((c, i) => ({
      ...c, look: tp.look,
      motion: tp.motion === 'zoom' ? (i % 2 ? 'zoom-out' : 'zoom-in') : tp.motion === 'pan' ? (i % 2 ? 'pan-right' : 'pan-left') : tp.motion === 'slow' ? 'zoom-in' : 'none',
      trans: i === 0 ? { kind: 'none', dur: 0.5 } : { ...tp.trans, dur: Math.max(0.1, Math.min(tp.trans.dur, clipLen(c) - 0.05, clipLen(p.clips[i - 1]) - 0.05)) },
    })),
    texts: p.texts.map((x) => (x.cap || !capped ? { ...x, ...capStyle(tp.cap) } : x)),
  }
}
export function Templates({ p, commit }: { p: Project; commit: (p: Project) => void }) {
  const [mine, setMine] = useState<Tpl[]>(myTemplates)
  const first = p.clips[0]
  const save = async () => {
    const name = await askName('Name for this template', 'My style')
    if (!name || !first) return
    const c1 = p.clips[1], cap = p.texts.find((x) => x.cap) || p.texts[0]
    const t: Tpl = { name, note: 'Your template', look: first.look || {}, mine: true,
      motion: first.motion === 'zoom-in' && c1?.motion === 'zoom-out' ? 'zoom' : first.motion?.startsWith('pan') ? 'pan' : first.motion === 'zoom-in' ? 'slow' : 'none',
      trans: c1?.trans || { kind: 'fade', dur: 0.4 }, cap: (CAP_STYLES.find(([, , s]) => cap && s.color === cap.color && s.anim === cap.anim && s.bg === cap.bg)?.[0]) || 'clean' }
    const next = [t, ...mine.filter((x) => x.name !== name)]
    localStorage.setItem('studio.templates', JSON.stringify(next)); setMine(next); toast('Template saved')
  }
  const del = (name: string) => { const next = mine.filter((x) => x.name !== name); localStorage.setItem('studio.templates', JSON.stringify(next)); setMine(next) }
  return (
    <div className="space-y-2.5">
      <div className="text-[11px] text-[var(--nle-t2)] leading-snug">{say('One click', 'One tap')} sets the color, movement, transitions and caption style of the whole video.{say(' Undo with Ctrl+Z.', '')}</div>
      <button className="hud-btn w-full justify-center !text-xs" disabled={!first} onClick={save}><Plus size={13} />Save this video's style as a template</button>
      <div className="grid grid-cols-2 gap-2">
        {[...mine, ...TEMPLATES].map((tp) => (
          <div key={(tp.mine ? 'm-' : '') + tp.name} className="group relative">
            <button disabled={!first} onClick={() => { commit(applyTemplate(p, tp)); toast(`${tp.name} applied`) }} className="w-full text-left disabled:opacity-50">
              <div className="aspect-[4/5] rounded-lg overflow-hidden ring-1 ring-[color:rgba(255,255,255,0.1)] group-hover:ring-cyan-400/60 transition relative bg-black">
                {first && <img src={thumb(first.media)} alt="" className="w-full h-full object-cover group-hover:scale-105 transition duration-500" style={{ filter: lookCss(tp.look) }} />}
                {vignette(tp.look)}
                <div className="absolute inset-x-0 bottom-1.5 text-center text-[10px] font-bold" style={{ color: capStyle(tp.cap).color, fontSize: 10, fontFamily: fontCss(capStyle(tp.cap).font!), WebkitTextStroke: capStyle(tp.cap).stroke ? '0.5px #000' : undefined }}>
                  <span style={capStyle(tp.cap).bg ? { background: '#000', padding: '1px 4px', borderRadius: 2 } : { textShadow: '0 1px 3px #000' }}>Aa caption</span></div>
              </div>
              <div className="mt-1 text-[11px] text-[var(--nle-t1)] truncate">{tp.name}</div>
              <div className="text-[10px] text-[var(--nle-t2)] leading-tight line-clamp-2">{tp.note}</div>
            </button>
            {tp.mine && <button className="absolute top-1 right-1 p-1 rounded bg-black/70 text-[var(--nle-t1)] hover:text-rose-300 opacity-0 group-hover:opacity-100" title="Delete template" onClick={() => del(tp.name)}><Trash2 size={11} /></button>}
          </div>
        ))}
      </div>
      {!first && <div className="text-[11px] text-[var(--nle-t2)]">Add a video first to see the looks on it.</div>}
    </div>
  )
}
const FX_CAT: Record<string, string> = { vignette: 'lens', blur: 'lens', bloom: 'lens', grain: 'texture', pixelate: 'texture' }
/** Effect mixes: several export-supported settings at once (details = vignette / grain, effects = blur / pixelate / bloom). */
const FX_MIX: [string, string, string, { details?: Record<string, number>; effects?: Record<string, number> }][] = [
  ['dreamy', 'Dreamy', 'lens', { effects: { bloom: 1.2, blur: 0.06 }, details: { vignette: 0.2 } }],
  ['soft-focus', 'Soft focus', 'lens', { effects: { blur: 0.1, bloom: 0.6 } }],
  ['haze', 'Haze', 'lens', { effects: { bloom: 1.8 } }],
  ['lens-blur', 'Lens blur', 'lens', { effects: { blur: 0.3 }, details: { vignette: 0.3 } }],
  ['spotlight', 'Spotlight', 'lens', { details: { vignette: 0.75, vignetteMidpoint: 0.3, vignetteFeather: 0.4 } }],
  ['dark-edges', 'Dark edges', 'lens', { details: { vignette: 0.55 } }],
  ['retro-tv', 'Retro TV', 'texture', { effects: { pixelate: 0.15 }, details: { grain: 0.4, vignette: 0.3 } }],
  ['film-dust', 'Film dust', 'texture', { details: { grain: 0.55, grainSize: 0.5, vignette: 0.2 } }],
  ['fine-grain', 'Fine grain', 'texture', { details: { grain: 0.3, grainSize: 0.1 } }],
  ['mosaic', 'Mosaic', 'texture', { effects: { pixelate: 0.55 } }],
  ['8-bit', '8-bit', 'texture', { effects: { pixelate: 0.8 } }],
  ['old-memory', 'Old memory', 'texture', { effects: { blur: 0.05 }, details: { grain: 0.45, vignette: 0.45 } }],
]
/** Movement effects: keyframes on the clip (replaces its keyframes), so the export renders them too. */
const FX_MOVE: [string, string, (len: number) => KF][] = [
  ['shake', 'Shake', (l) => ({ x: Array.from({ length: Math.min(60, Math.ceil(l * 12)) + 1 }, (_, i) => [+(i / 12).toFixed(3), i % 2 ? 0.012 : -0.012] as [number, number]).filter(([t]) => t <= l), s: [[0, 1.05]] })],
  ['heartbeat', 'Heartbeat', (l) => ({ s: Array.from({ length: Math.min(40, Math.ceil(l / 0.8) * 2) + 1 }, (_, i) => [+(i * 0.4).toFixed(3), i % 2 ? 1.08 : 1] as [number, number]).filter(([t]) => t <= l) })],
  ['wobble', 'Wobble', (l) => ({ r: Array.from({ length: Math.min(40, Math.ceil(l / 0.5)) + 1 }, (_, i) => [+(i * 0.5).toFixed(3), i % 2 ? 2 : -2] as [number, number]).filter(([t]) => t <= l), s: [[0, 1.06]] })],
  ['float', 'Float', (l) => ({ y: Array.from({ length: Math.min(20, Math.ceil(l / 1.5)) + 1 }, (_, i) => [+(i * 1.5).toFixed(3), i % 2 ? -0.02 : 0.02] as [number, number]).filter(([t]) => t <= l), s: [[0, 1.06]] })],
  ['slow-zoom', 'Slow zoom', (l) => ({ s: [[0, 1], [l, 1.2]] })],
]
const FX_ART: Record<string, string> = { vignette: 'fx-vig', blur: '', bloom: 'fx-glow', grain: 'fx-grain' }
export function FxPane({ p, sel, commit, setPeek, at, setSel, media, onCut }: { p: Project; sel: Sel; commit: (p: Project) => void; setPeek: (p: Peek) => void; at: number; setSel: (s: Sel) => void; media: Record<string, Media>; onCut: (c: Clip, on: boolean, main?: boolean) => void | Promise<void> }) {
  const addAdj = () => { const j: Adj = { id: uid(), start: +at.toFixed(3), dur: 3, ...ADJ0, w: 0.25, s: 1.1 }; commit({ ...p, adjust: [...(p.adjust || []), j] }); setSel({ kind: 'adjust', id: j.id }) }
  const one = sel?.kind === 'clip' ? p.clips.find((c) => c.id === sel.id) : undefined
  const none = !p.clips.length, first = one || p.clips[0] || DEMO
  const mine = (c: Clip) => !one || c.id === one.id
  const each = (f: (c: Clip) => Clip) => (none ? needClip() : commit({ ...p, clips: p.clips.map((c) => (mine(c) ? f(c) : c)) }))
  const amount = (c: Clip | undefined, g: string, k: string) => ((c?.look as any)?.[g]?.[k] as number) || 0
  const [draft, setDraft] = useState<Record<string, number>>({})
  const setFx = (c: Clip, g: string, k: string, v: number): Clip => ({ ...c, look: { ...(c.look || {}), [g]: { ...(((c.look as any) || {})[g] || {}), [k]: v } } })
  const mid = first?.media
  const items: LibItem[] = [
    ...FX.map(([g, k, l, max]) => {
      const on = amount(first, g, k) > 0
      return { id: k, name: l, cats: [FX_CAT[k]], on, title: on ? `Turn ${l} off` : `Add ${l}`,
        art: k === 'pixelate' ? <PixPic mid={mid} /> : <Pic mid={mid} cls={FX_ART[k]} filter={k === 'blur' ? 'blur(3px)' : k === 'bloom' ? 'brightness(1.15) saturate(1.1)' : undefined} />,
        peek: (c: Clip) => (mine(c) ? setFx(c, g, k, max * 0.5) : c), apply: () => each((c) => setFx(c, g, k, on ? 0 : max * 0.5)) }
    }),
    ...FILM_LOOKS.map(([k, n]) => {
      const on = lookId(first.look?.preset) === k
      const put = (c: Clip, v?: string): Clip => ({ ...c, look: { ...(c.look || {}), preset: v, intensity: c.look?.intensity ?? 1 } })
      return { id: k, name: n, cats: ['film'], on, art: <Pic mid={mid} filter={PRESET_CSS[k]} />, peek: (c: Clip) => (mine(c) ? put(c, k) : c), apply: () => each((c) => put(c, on ? undefined : k)) }
    }),
    ...FX_MIX.map(([id, n, cat, mix]) => {
      const lk = (first.look || {}) as any
      const on = [...Object.entries(mix.details || {}).map(([k, v]) => lk.details?.[k] === v), ...Object.entries(mix.effects || {}).map(([k, v]) => lk.effects?.[k] === v)].every(Boolean)
      const put = (c: Clip, off: boolean): Clip => {
        const l = (c.look || {}) as any, d = { ...(l.details || {}) }, e = { ...(l.effects || {}) }
        for (const [k, v] of Object.entries(mix.details || {})) d[k] = off ? 0 : v
        for (const [k, v] of Object.entries(mix.effects || {})) e[k] = off ? 0 : v
        return { ...c, look: { ...l, details: d, effects: e } }
      }
      return { id, name: n, cats: [cat], on, title: on ? `Turn ${n} off` : `Add ${n}`,
        art: <GradePic mid={mid} g={{ ...mix }} id={'mix-' + id} />, peek: (c: Clip) => (mine(c) ? put(c, false) : c), apply: () => each((c) => put(c, on)) }
    }),
    ...FX_MOVE.map(([id, n, mk]) => ({ id: 'kf-' + id, name: n, cats: ['motion'], title: `${n} (replaces this clip's keyframes)`, art: <Pic mid={mid} cls={`mo-${id}`} />,
      apply: () => each((c) => ({ ...c, kf: mk(clipLen(c)) })) })),
    ...MOTIONS.map(([k, n]) => ({ id: 'm-' + k, name: n, cats: ['motion'], on: (first.motion || 'none') === k, art: <Pic mid={mid} cls={`mo-${k}`} />,
      apply: () => each((c) => ({ ...c, motion: k })) })),
    ...Object.entries(EFX).map(([id, e]) => {
      const on = !!first.efx?.some((x) => x.id === id)
      const put = (c: Clip, add: boolean): Clip => ({ ...c, efx: add ? [...(c.efx || []).filter((x) => x.id !== id), { id, amt: 0.7 }].slice(-6) : (c.efx || []).filter((x) => x.id !== id) })
      // body effects follow a person: adding one also removes the clip's background (AI Cutout) when it still has one
      const uncut = () => p.clips.filter((c) => mine(c) && !isCut(media[c.media]) && ['video', 'image'].includes(media[c.media]?.kind || ''))
      const apply = () => { each((c) => put(c, !on)); if (e.body && !on) { const l = uncut(); void (async () => { for (const c of l) await onCut(c, true) })() } }
      return { id: 'x-' + id, name: e.name, cats: [e.cat], on, art: <FxArt mid={mid} id={id} />,
        title: on ? `Turn ${e.name} off` : e.body ? `Add ${e.name}. It follows the person, so the background is removed first.` : `Add ${e.name}`,
        peek: (c: Clip) => (mine(c) ? put(c, true) : c), apply }
    }),
  ]
  const liveX = first?.efx || []
  const live = first ? FX.filter(([g, k]) => amount(first, g, k) > 0) : []
  return <Library store="effects" setPeek={setPeek} cats={[['lens', 'Lens'], ['texture', 'Texture'], ['film', 'Film'], ['motion', 'Motion'], ...EFX_CATS]} items={items}
    demo={none}
    top={<><button className="hud-btn w-full justify-center" onClick={addAdj} title="A layer on the timeline that changes the color of everything below it while it runs"><Layers size={14} />Add adjustment layer</button>
      <div className="text-[11px] text-[var(--nle-t3)]">{none ? 'Every effect is already here. Add a video, then pick one.' : <>{one ? 'Applies to the selected clip.' : 'Applies to every clip. Select a clip to change only that one.'} {say('Point at an effect to preview it.', '')}</>}</div></>}
    foot={(live.length > 0 || liveX.length > 0) && <div className="pt-3 mt-2 border-t border-[var(--nle-line)]">{liveX.map((x) => (
      <Slider key={x.id} label={EFX[x.id]?.name || x.id} value={draft['x-' + x.id] ?? x.amt} min={0.05} max={1} step={0.01} mul={100} unit="%"
        onChange={(v) => setDraft({ ...draft, ['x-' + x.id]: v })} onCommit={() => { const v = draft['x-' + x.id]; if (v != null) each((c) => ({ ...c, efx: (c.efx || []).map((y) => (y.id === x.id ? { ...y, amt: v } : y)) })); setDraft({}) }} />))}{live.map(([g, k, l, max]) => (
      <Slider key={k} label={l} value={draft[k] ?? amount(first, g, k)} min={0} max={max} step={max / 100} mul={100 / max} unit="%"
        onChange={(v) => setDraft({ ...draft, [k]: v })} onCommit={() => { const v = draft[k]; if (v != null) each((c) => setFx(c, g, k, v)); setDraft({}) }} />))}</div>} />
}
export const isCut = (m?: Media) => !!m && /\scutout\.(webm|png)$/i.test(m.name)
export const isStab = (m?: Media) => !!m && /\s(stabilized|steady)\.mp4$/i.test(m.name)
export const isUp = (m?: Media) => !!m && /\supscaled\.(mp4|png)$/i.test(m.name)
/** Effects, filters and transitions are all built in: they are shown on the sample picture even before a video is added. */
const DEMO: Clip = { id: 'demo', media: '', in: 0, out: 5, speed: 1, volume: 1, fit: 'cover' }
export const needClip = (n = 1) => toast(n > 1 ? 'A transition goes between two clips. Split the video or add another clip first.' : 'Add a video or picture first, then pick this again.', false)
/** One-click looks: on the selected clip, or on every clip when nothing is selected. */
export function EffectsPane({ p, sel, commit, openTemplates, setPeek }: { p: Project; sel: Sel; commit: (p: Project) => void; openTemplates: () => void; setPeek: (p: Peek) => void }) {
  const one = sel?.kind === 'clip' ? p.clips.find((c) => c.id === sel.id) : undefined
  const none = !p.clips.length, first = one || p.clips[0] || DEMO
  const mine = (c: Clip) => !one || c.id === one.id
  const put = (c: Clip, preset: string): Clip => ({ ...c, look: { ...(c.look || {}), preset: preset || undefined, filter: undefined, famt: undefined, intensity: c.look?.intensity ?? 1 } })
  const putF = (c: Clip, id: string, amt = 1): Clip => ({ ...c, look: { ...(c.look || {}), preset: undefined, filter: id, famt: amt } })
  const each = (f: (c: Clip) => Clip) => (none ? needClip() : commit({ ...p, clips: p.clips.map((c) => (mine(c) ? f(c) : c)) }))
  const [amt, setAmt] = useState<number | null>(null)
  const cur = first?.look?.filter
  return <Library store="filters" setPeek={setPeek} cats={FILTER_CATS} demo={none}
    top={<div className="flex items-center gap-2"><span className="flex-1 text-[11px] text-[var(--nle-t3)] leading-snug">{none ? 'Add a video, then pick a look.' : <>{one ? 'Selected clip.' : 'Every clip.'} {say('Point to preview.', '')}</>}</span>
      <button className="hud-btn !h-7" onClick={openTemplates}><Palette size={13} />Templates</button></div>}
    foot={cur && <div className="pt-3 mt-2 border-t border-[var(--nle-line)]">
      <Slider label={`${FILTERS.find(([k]) => k === cur)?.[1].name || 'Filter'} strength`} value={amt ?? first?.look?.famt ?? 1} def={1} min={0} max={1} step={0.01} unit="%"
        onChange={setAmt} onCommit={() => { if (amt != null) each((c) => (c.look?.filter === cur ? { ...c, look: { ...c.look, famt: amt } } : c)); setAmt(null) }} /></div>}
    items={[
      ...PRESETS.map(([k, n]) => ({
        id: k || 'none', name: n, cats: FILTER_CAT[k] || [], on: !cur && (lookId(first.look?.preset) || '') === k,
        art: <Pic mid={first.media} filter={PRESET_CSS[k]} />, peek: (c: Clip) => (mine(c) ? put(c, k) : c), apply: () => each((c) => put(c, k)),
      })),
      ...FILTERS.map(([k, r]) => ({
        id: 'f-' + k, name: r.name, cats: r.cats, on: cur === k,
        art: <GradePic mid={first.media} g={{ filter: k, famt: 1 }} id={k} />, peek: (c: Clip) => (mine(c) ? putF(c, k) : c), apply: () => each((c) => putF(c, k)),
      })),
    ]} />
}
export function TransitionsPane({ p, sel, commit }: { p: Project; sel: Sel; commit: (p: Project) => void; setPeek?: (p: Peek) => void }) {
  const id = sel?.kind === 'clip' || sel?.kind === 'trans' ? sel.id : ''
  const i = p.clips.findIndex((c) => c.id === id)
  const target = i > 0 ? p.clips[i] : undefined
  const apply = (kind: string) => p.clips.length < 2 ? needClip(2) : commit({
    ...p, clips: p.clips.map((c, k) => {
      if (k === 0 || (target && c.id !== target.id)) return c
      const room = Math.max(0.1, Math.min(clipLen(p.clips[k - 1]), clipLen(c)) - 0.05)
      return { ...c, trans: { kind, dur: Math.min(c.trans?.dur || 0.5, room) } }
    }),
  })
  const cur = target?.trans?.kind || 'none'
  const a = p.clips[Math.max(0, i - 1)]?.media || p.clips[0]?.media, b = target?.media || p.clips[1]?.media || a
  return <Library store="trans" cats={TRANS_CATS} demo={p.clips.length < 2}
    top={<div className="text-[11px] text-[var(--nle-t3)] leading-snug">{target ? 'Sets the transition into the selected clip.' : p.clips.length > 1 ? 'Sets the transition on every cut. Point at one to see it move.' : 'Split the video or add another clip to use transitions.'}</div>}
    items={TRANS.map(([k, n]) => ({
      id: k, name: n, cats: TRANS_CAT[k] || [], on: !!target && cur === k, apply: () => apply(k),
      art: <TrPic a={a} b={b} k={k} />,
    }))} />
}
