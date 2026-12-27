/** The parts of a project (clips, texts, overlays, sound) and how long, where and how each one is shown. The export in fulato_studio/studio.py works with the same values. */
import { FolderOpen, Scissors, AudioLines, Palette, Rocket, Rows3, Workflow, X, Film, Image as ImageIcon } from 'lucide-react'
import { lazy } from 'react'
import { mediaUrl, toast } from '../api'
import MOTION_DATA from '../../../fulato_studio/motion.json'
import EFX_DATA from '../../../fulato_studio/effects.json'
import TRANSX_DATA from '../../../fulato_studio/transitions.json'
import { COLOR_PRESETS, LOOKS, lookId, PRESET_CSS, type Grade } from '../grade'
import { cutGraph, cutKeys, kfAt, type GNode, type Graph, type KPt } from '../gfx/graph'
import { rowsFrom } from '../gfx/cam'
import type { Mix, Strip } from '../sound/types'
import type { Group } from '../gfx/steps'
import type { Health } from '../studio/deliver/Health'
import { CAM_EASES } from '../studio/ease'
import { tcf } from '../studio/tc'
import type { Use } from '../studio/Load'

export type Look = Grade
export type Trans = { kind: string; dur: number }
export type Clip = {
  id: string; media: string; in: number; out: number; speed: number; volume: number; fit: 'cover' | 'contain' | 'fill'
  look?: Look; motion?: string; bgblur?: boolean; trans?: Trans; fx?: number; fy?: number; denoise?: boolean; voice?: Voice; lut?: Lut; efx?: Efx[]; mk?: Mk; ca?: { in?: string; out?: string; loop?: string; lo?: number }
  /** cut from a longer piece: seconds that ran before this part, so what repeats or moves by itself goes on where it was (ca.lo: the same for the repeating animation) */
  lt?: number; li?: number; le?: number
  tf?: TF; kf?: KF; orig?: string; off?: boolean; fadeIn?: number; fadeOut?: number; sfx?: Strip
  ramp?: { name: string; in: number; out: number } | null
  /** compound clip: the clips it was made from (Break apart puts them back) */
  sub?: Clip[]
  /** the titles, sounds, overlays and adjustment layers inside it; their times count from its start */
  subx?: Partial<Pick<Project, 'texts' | 'audio' | 'overlays' | 'adjust'>>
  /** from the menus: clip color, flag, the items it is linked with, keep its drawn frames in memory */
  col?: string; flag?: string; lk?: string; rc?: boolean
  /** nested sequence: the project this clip was made from, its name then and when it was made */
  seq?: { id: string; name: string; at: number }
  /** multicam: every angle (media, seconds after the first angle it started) and the one this part shows */
  mc?: { angles: { media: string; off: number }[]; a: number }
  /** node graph, the group it belongs to, and saved versions of its look */
  gfx?: Graph; grp?: string; vers?: { id: string; name: string; look?: Look; gfx?: Graph }[]; ver?: string
}
/** Clip transform. x / y are a share of the frame (-1..1), r in degrees, op 0..1, crop insets 0..0.45. */
export type TF = {
  s: number; x: number; y: number; r: number; fh: boolean; fv: boolean; op: number; blend: string
  crop: { l: number; t: number; r: number; b: number }; mask: 'rect' | 'ellipse'; key: string; keyStrength: number; auto: boolean
}
export type KP = 's' | 'x' | 'y' | 'r' | 'op' | 'fx' | 'fy'
export type KF = Partial<Record<KP, KPt[]>>
export type Ovl = {
  id: string; media: string; start: number; dur: number; in: number; x: number; y: number; w: number; opacity: number
  round: boolean; anim: string; volume: number; key: string; keyStrength: number; look?: Look; row?: number; sfx?: Strip
  /** motion tracking: [seconds after its start, x, y] (share of the frame) */
  path?: [number, number, number][]
  gfx?: Graph; lt?: number; li?: number; le?: number; out?: string
  /** moves, size, turn and opacity over time, on top of its own place */
  kf?: KF
  col?: string; flag?: string; lk?: string; off?: boolean
}
export type Txt = {
  id: string; text: string; start: number; dur: number; x: number; y: number; size: number; color: string; bg: string
  /** motion tracking: [seconds after its start, x, y] (share of the frame) */
  path?: [number, number, number][]
  /** moves, size, turn and opacity over time, on top of its own place */
  kf?: KF
  font: string; anim: string; stroke: boolean; cap?: boolean; out?: string; loop?: string; lo?: number
  /** a caption's second, translated line (bilingual captions) */
  tr?: boolean
  /** word by word: spoken-word color, its box, color once said, how each word comes in */
  hl?: string; hbg?: string; said?: string; wm?: string
  /** how round the boxes behind the text and the spoken word are: 0 square .. 1 a pill (unset = a little) */
  rd?: number
  /** text effect style from fulato_studio/textfx.json */
  tfx?: string
  /** its own style: CSS properties with sizes in em, checked by studio.text_css; used in place of the text effect */
  css?: Record<string, string>
  /** a whole design (fulato_studio/textdesign.json) with its own letters, shapes and movement; big: the words it makes big, acc: its accent color */
  dz?: string; big?: string; acc?: string
  /** bend along an arc, -1 (a bowl) .. 1 (a rainbow); 0 = straight */
  arc?: number
  /** anchored by its left or right edge at x (centre when unset) */
  al?: 'l' | 'r'
  row?: number; lt?: number; li?: number; le?: number
  col?: string; flag?: string; lk?: string; off?: boolean
}
/** duck: dB this sound (music) is lowered while other sound (speech) plays; studio.speech_regions / _ducked do the same in the export */
export type Aud = { id: string; media: string; start: number; in: number; out: number; volume: number; denoise?: boolean; voice?: Voice; fadeIn?: number; fadeOut?: number; row?: number; duck?: number; sfx?: Strip; col?: string; flag?: string; lk?: string; off?: boolean }
const DUCK_IN = 0.25, DUCK_OUT = 0.6
/** how far down a ducked sound is at timeline time t (0 = not at all, 1 = fully), same shape as the export */
export const duckAt = (regs: number[][], t: number) => {
  let d = 0
  for (const [a, b] of regs) { if (a - DUCK_IN > t) break; d = Math.max(d, Math.max(0, Math.min(1, (t - (a - DUCK_IN)) / DUCK_IN, (b + DUCK_OUT - t) / DUCK_OUT))) }
  return d
}
/** Sound processing made on this PC (studio_ai.voice): the same copy plays in the preview and goes into the export. */
/** Sound settings, made into a copy on this PC (studio_ai.voice): voice effect, channels, loudness, and mixing:
 *  eq = bass / mid / treble in dB, comp / rev / echo = amount 0..1, lim = limiter, vclean = voice clean-up */
export type Voice = { fx?: string; ch?: 'left' | 'right' | 'mono'; loud?: boolean; eq?: [number, number, number]; comp?: number; rev?: number; echo?: number; lim?: boolean; vclean?: boolean }
/** A .cube color table the user imported, baked into a copy of the clip on this PC (studio_ai.voice) for the preview and the export. */
export type Lut = { id: string; amt: number }
/** Brings a film to a moment. Standing still it goes to exactly that picture: a hair after its start, because at the very edge
 * the browser still shows the picture before. */
export function goTo(el: HTMLMediaElement, want: number, run = false) {
  const to = run ? want : want + 0.001
  if (Math.abs(el.currentTime - to) > (run ? 0.3 : 0.004)) { try { el.currentTime = to } catch { /* not loaded yet */ } }
}
export type Media = { name: string; kind: 'video' | 'audio' | 'image'; duration: number; w: number; h: number; has_audio: boolean; proxy?: '' | 'none' | 'making' | 'ready'; cv?: 0 | unknown[]; /** the file is no longer where it was */ lost?: boolean; /** holds the place of a scene whose film is still being made */ blank?: string }
export type Exp = { status?: string; pct?: number; step?: string; output?: string; error?: string; cover?: string; use?: Use; peak?: Use; enc?: string; kept?: number; health?: Health; batch?: { i: number; of: number; files: string[]; aspect?: string } }
export type Project = { id: string; name: string; w: number; h: number; bg: string; clips: Clip[]; texts: Txt[]; audio: Aud[]; overlays: Ovl[]; adjust?: Adj[]; export: Exp; tracks?: Flags; cover?: number | null; marks?: Mark[]; master?: { lufs?: number }; fps?: number
  /** nodes shared by several clips, clip groups, and the graph that works on the whole timeline */
  gshare?: Record<string, Partial<GNode>>; groups?: Group[]; gtl?: Graph | null
  /** the mixer */
  mix?: Mix
  /** project settings (studioset.json), In and Out, the family of timelines it belongs to, data shown over the picture */
  set?: Record<string, any>; io?: [number | null, number | null] | null; fam?: string; dlv?: any; burn?: { k: string; at: string; t?: string }[]
  /** the making of the film: stage, versions, notes, script, dates (studio/prod/data.ts) */
  prod?: any }
/** A timeline marker: a moment with a name, color and note (for editing; it is not drawn in the video). */
export type Mark = { id: string; t: number; name: string; color: string; note?: string; dur?: number }
export const MARK_COLORS: [string, string][] = [['#f5b301', 'Yellow'], ['#ef4444', 'Red'], ['#22c55e', 'Green'], ['#3b82f6', 'Blue'], ['#06b6d4', 'Cyan'], ['#a855f7', 'Purple'], ['#ec4899', 'Pink']]
/** Markers as YouTube chapters: "0:00 Name" lines (YouTube needs the first one at 0:00). */
export const chapters = (ms: Mark[]) => {
  const f = (t: number) => { const s = Math.floor(t), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}` }
  const list = [...ms].sort((a, b) => a.t - b.t)
  return [...(list[0]?.t >= 1 ? ['0:00 Start'] : []), ...list.map((m, i) => `${f(m.t)} ${m.name || `Chapter ${i + 1}`}`)].join('\n')
}
export type Sel = { kind: 'clip' | 'text' | 'audio' | 'overlay' | 'trans' | 'adjust'; id: string } | null
/** Adjustment layer: changes everything below it while it runs (CSS backdrop-filter; studio.adj_css draws the same in the export). */
export type Adj = { id: string; start: number; dur: number; b: number; c: number; s: number; h: number; w: number; g: number; bl: number; row?: number; gfx?: Graph; col?: string; flag?: string; lk?: string; off?: boolean }
export const ADJ0 = { b: 1, c: 1, s: 1, h: 0, w: 0, g: 0, bl: 0 }
export const adjCss = (x: Adj, sc = 1) => `brightness(${x.b}) contrast(${x.c}) saturate(${x.s}) hue-rotate(${x.h}deg) sepia(${x.w}) grayscale(${x.g})${x.bl > 0 ? ` blur(${x.bl * sc}px)` : ''}`
export const ADJ_PRESETS: [string, Partial<Adj>][] = [['Neutral', {}], ['Fade', { c: 0.82, b: 1.08, s: 0.85 }], ['Vivid', { s: 1.5, c: 1.12 }], ['Warm', { w: 0.25, s: 1.1 }],
  ['Cool', { h: -12, s: 0.9, b: 1.03 }], ['B&W', { g: 1, c: 1.15 }], ['Dark', { b: 0.75, c: 1.15 }], ['Dream', { bl: 3, b: 1.12, s: 1.1 }], ['Night', { b: 0.85, h: 200, s: 0.6 }]]
export const TF0: TF = { s: 1, x: 0, y: 0, r: 0, fh: false, fv: false, op: 1, blend: 'normal', crop: { l: 0, t: 0, r: 0, b: 0 }, mask: 'rect', key: '', keyStrength: 0.15, auto: false }
export const tfOf = (c?: Clip | null): TF => ({ ...TF0, ...(c?.tf || {}), crop: { ...TF0.crop, ...(c?.tf?.crop || {}) } })
export const BLEND_MODES: [string, string][] = [['normal', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['overlay', 'Overlay'], ['plus-lighter', 'Add'], ['lighten', 'Lighten'], ['darken', 'Darken'],
  ['soft-light', 'Soft light'], ['hard-light', 'Hard light'], ['color-dodge', 'Dodge'], ['color-burn', 'Burn'], ['difference', 'Difference'], ['exclusion', 'Exclusion'], ['luminosity', 'Luminosity']]
/** Value of a keyframed property at time t (straight lines between keyframes), or d when it has none. */
/** Easing presets for the move between two keyframes. */
export const EASES: [string, string, number[] | null][] = [['line', 'Linear', null], ['in', 'Ease in', [0.42, 0, 1, 1]], ['out', 'Ease out', [0, 0, 0.58, 1]],
  ['inout', 'Ease in-out', [0.42, 0, 0.58, 1]], ['back', 'Overshoot', [0.34, 1.56, 0.64, 1]], ...CAM_EASES.filter(([, , b]) => b.length).map(([k, , b]) => [k, k, b] as [string, string, number[]]), ['hold', 'Hold', [-1]]]
/** Keyframes for one half of a clip cut at `at` seconds. */
export function kfCut(kf: KF | undefined, at: number, first: boolean): KF | undefined {
  if (!kf) return kf
  const o: KF = {}
  for (const k of Object.keys(kf) as KP[]) {
    if (kf[k]!.length) o[k] = cutKeys(kf[k]!, at)[first ? 0 : 1]
  }
  return o
}
export type Cuttable = { kf?: KF; gfx?: Graph; lt?: number; li?: number; le?: number; ca?: Clip['ca']; lo?: number; vers?: Clip['vers']; path?: [number, number, number][] }
/** What moves inside an item whose start (first: end) was cut off `at` seconds in: every keyframe, tracked path and moving effect keeps its moment. */
export const trimAt = <X extends Cuttable>(c: X, at: number, first: boolean): Partial<X> => ({
  ...(c.kf ? { kf: kfCut(c.kf, at, first) } : {}), ...(c.gfx ? { gfx: cutGraph(c.gfx, at, first) } : {}),
  ...(first || Math.abs(at) < 1e-3 ? {} : { lt: Math.max(0, +((c.lt || 0) + at).toFixed(4)), ...(c.li ? { li: Math.max(0, +(c.li + at).toFixed(4)) } : {}), ...(c.ca?.lo ? { ca: { ...c.ca, lo: +(c.ca.lo + at).toFixed(4) } } : {}), ...(c.lo ? { lo: +(c.lo + at).toFixed(4) } : {}), ...(c.vers ? { vers: c.vers.map((v) => (v.gfx ? { ...v, gfx: cutGraph(v.gfx, at, false) } : v)) } : {}), ...(c.path?.length ? { path: rowsFrom(c.path, at) } : {}) }) }) as Partial<X>
/** The start of an item moved by d seconds (before 0: it begins earlier), the rest stays where it was in the film. */
export const headBy = <X extends Cuttable>(c: X, d: number): Partial<X> => (Math.abs(d) < 1e-3 ? {} : trimAt(c, d, false))
/** The same for a clip, with its part of the file. A picture has no beginning, so it only gets longer or shorter. */
export const startBy = (c: Clip, still: boolean, d: number): Clip => ({ ...c, ...headBy(c, d), in: +Math.max(0, c.in + d * c.speed).toFixed(4), ...(still && c.in + d * c.speed < 0 ? { out: +(c.out - c.in - d * c.speed).toFixed(4) } : {}) })
/** One half of an item cut in two. A cut alone changes nothing: the start animation and fade-in stay with the first part, the end animation and fade-out with the last, and what repeats goes on. */
export const cutAt = <X extends Cuttable & { ca?: Clip['ca']; anim?: string; out?: string | number; loop?: string; lo?: number; fadeIn?: number; fadeOut?: number; efx?: Efx[]; text?: string; words?: unknown }>(c: X, at: number, first: boolean): Partial<X> => {
  const o: any = trimAt(c, at, first), whole = 'speed' in c ? clipLen(c as unknown as Clip) : 'dur' in c ? (c as any).dur : (c as any).out - (c as any).in; if (first ? at > whole - 1e-3 : at < 1e-3) return o
  if (first) o.le = +((c.le || 0) + whole - at).toFixed(4); else o.li = +((c.li || 0) + at).toFixed(4)
  if (first ? c.fadeOut : c.fadeIn) o[first ? 'fadeOut' : 'fadeIn'] = 0
  if (first && c.efx?.length) { const l = c.efx.filter((x) => { const e = EFX[x.id]; return !e || ![e.loop, ...(e.ov || []).map((v) => v.loop)].some((v) => v?.at === 'out') }); if (l.length !== c.efx.length) o.efx = l }  // a start effect stays: the picture keeps what it ended with
  const lo = (had: string | undefined, before = 0) => +(before + at - (before ? 0 : MOTION.in[had || '']?.d || 0)).toFixed(4)
  if (c.ca) { const { in: i, out, loop } = c.ca; o.ca = first ? { ...c.ca, out: undefined } : { ...(out ? { out } : {}), ...(loop ? { loop, lo: lo(i, c.ca.lo) } : {}) } }
  if (typeof c.anim === 'string' && c.anim !== 'words' && c.anim !== 'letters') {
    if (first) o.out = 'none'
    else { o.anim = 'none'; o.out = c.out || (c.anim !== 'none' ? 'fade' : 'none'); if (c.loop && c.loop !== 'none') o.lo = lo(c.anim, c.lo) }
  }
  return o
}
export type Mk = { s: 'line' | 'mirror' | 'circle' | 'rect' | 'star' | 'heart'; x: number; y: number; w: number; h: number; r: number; f: number; inv: boolean }
export const MASK_KINDS: [Mk['s'], string, Partial<Mk>][] = [['line', 'Line', {}], ['mirror', 'Mirror', { h: 0.35 }], ['circle', 'Circle', { w: 0.6, h: 0.6 }],
  ['rect', 'Rectangle', { w: 0.7, h: 0.5 }], ['star', 'Star', { w: 0.8, h: 0.8 }], ['heart', 'Heart', { w: 0.8, h: 0.75 }]]
export const STAR_PTS = Array.from({ length: 10 }, (_, i) => { const r = i % 2 === 0 ? 0.5 : 0.2; return `${+(Math.sin((i * Math.PI) / 5) * r).toFixed(4)},${+(-Math.cos((i * Math.PI) / 5) * r).toFixed(4)}` }).join(' ')
export const HEART_D = 'M0 .38C-.12 .27-.5 .06-.5-.16-.5-.4-.22-.52 0-.3 .22-.52 .5-.4 .5-.16 .5 .06 .12 .27 0 .38Z'
function maskSvg(mk: Mk, aspect: number): string {
  const W = 1000, H = Math.round(1000 * aspect), f1 = (n: number) => String(+n.toFixed(1))
  const sw = mk.w * W, sh = mk.h * W
  const shape = mk.s === 'line' ? `<rect x="-${3 * W}" y="0" width="${6 * W}" height="${3 * W}"/>`
    : mk.s === 'mirror' ? `<rect x="-${3 * W}" y="${f1(-sh / 2)}" width="${6 * W}" height="${f1(sh)}"/>`
      : mk.s === 'circle' ? `<ellipse rx="${f1(sw / 2)}" ry="${f1(sh / 2)}"/>`
        : mk.s === 'rect' ? `<rect x="${f1(-sw / 2)}" y="${f1(-sh / 2)}" width="${f1(sw)}" height="${f1(sh)}" rx="${f1(Math.min(sw, sh) * 0.04)}"/>`
          : mk.s === 'star' ? `<polygon transform="scale(${f1(sw)} ${f1(sh)})" points="${STAR_PTS}"/>`
            : `<path transform="scale(${f1(sw)} ${f1(sh)})" d="${HEART_D}"/>`
  const sd = mk.f * 80
  const flt = sd > 0 ? `<filter id="b" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${f1(sd)}"/></filter>` : ''
  const fa = sd > 0 ? ' filter="url(#b)"' : ''
  const g = `<g transform="translate(${f1(mk.x * W)} ${f1(mk.y * H)}) rotate(${f1(mk.r)})">${shape}</g>`
  const body = mk.inv ? `<defs>${flt}<mask id="m"><rect x="-20" y="-20" width="${W + 40}" height="${H + 40}" fill="#fff"/><g fill="#000"${fa}>${g}</g></mask></defs><rect x="-20" y="-20" width="${W + 40}" height="${H + 40}" fill="#fff" mask="url(#m)"/>`
    : `<defs>${flt}</defs><g fill="#fff"${fa}>${g}</g>`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">${body}</svg>`
}
function maskCss(mk: Mk | undefined, aspect: number): React.CSSProperties {
  if (!mk?.s) return {}  // the server stores {} for “no mask”
  const u = `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(maskSvg(mk, aspect))}")`
  return { maskImage: u, WebkitMaskImage: u, maskSize: '100% 100%', WebkitMaskSize: '100% 100%', maskRepeat: 'no-repeat', WebkitMaskRepeat: 'no-repeat' }
}
/** CSS for a clip's transform at `local` seconds into the clip (the export builds the same). */
export function tfCss(c: Clip, local: number, aspect = 16 / 9): React.CSSProperties {
  const tf = tfOf(c), k = c.kf || {}, s = kfAt(k.s, local, tf.s), cr = tf.crop
  const clip = tf.mask === 'ellipse'
    ? `ellipse(${50 - (cr.l + cr.r) * 50}% ${50 - (cr.t + cr.b) * 50}% at ${50 + (cr.l - cr.r) * 50}% ${50 + (cr.t - cr.b) * 50}%)`
    : cr.l || cr.t || cr.r || cr.b ? `inset(${cr.t * 100}% ${cr.r * 100}% ${cr.b * 100}% ${cr.l * 100}%)` : undefined
  return {
    transform: `translate(${kfAt(k.x, local, tf.x) * 100}%, ${kfAt(k.y, local, tf.y) * 100}%) rotate(${kfAt(k.r, local, tf.r)}deg) scale(${s * (tf.fh ? -1 : 1)}, ${s * (tf.fv ? -1 : 1)})`,
    opacity: kfAt(k.op, local, tf.op), clipPath: clip, ...maskCss(c.mk, aspect),
  }
}
/** Where a text or overlay is at a moment: on its tracking path if it has one. */
export function posAt(it: { x: number; y: number; start: number; path?: [number, number, number][] }, now: number): [number, number] {
  const ps = it.path
  if (!ps || ps.length < 2) return [it.x, it.y]
  const r = now - it.start
  if (r <= ps[0][0]) return [ps[0][1], ps[0][2]]
  if (r >= ps[ps.length - 1][0]) return [ps[ps.length - 1][1], ps[ps.length - 1][2]]
  let lo = 0, hi = ps.length - 1
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (ps[mid][0] <= r) lo = mid; else hi = mid }
  const a = ps[lo], b = ps[hi], k = (r - a[0]) / Math.max(1e-6, b[0] - a[0])
  return [a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]
}
/** Moves a text or overlay, and its whole tracking path with it. */
export function shiftItem<T extends { x: number; y: number; path?: [number, number, number][] }>(y: T, dx: number, dy: number): T {
  return { ...y, x: Math.max(0, Math.min(1, y.x + dx)), y: Math.max(0, Math.min(1, y.y + dy)), ...(y.path ? { path: y.path.map(([t, a, b]) => [t, a + dx, b + dy] as [number, number, number]) } : {}) }
}
/** Which part of the picture a clip shows at a moment (0 to 1 across and down): fixed, or following somebody. */
export const seenAt = (c: Clip, local: number) => { const k = c.fit === 'cover' ? c.kf : undefined; return { fx: kfAt(k?.fx, local, c.fx ?? 0.5), fy: kfAt(k?.fy, local, c.fy ?? 0.5) } }
/** A clip's picture on the frame: video point (share of the video) <-> frame point (share of the frame), at a moment of the clip.
 *  Follows fit, focus point, position and scale (not rotation). */
export function clipGeo(c: Clip, m: Media, W: number, H: number) {
  const tf = tfOf(c), kf = c.kf || {}
  const k0 = (c.fit === 'contain' ? Math.min : Math.max)(W / m.w, H / m.h), kx = c.fit === 'fill' ? W / m.w : k0, ky = c.fit === 'fill' ? H / m.h : k0
  const at = (local: number) => {
    const s = kfAt(kf.s, local, tf.s)
    const f = seenAt(c, local)
    return { ox: (W - m.w * kx) * f.fx, oy: (H - m.h * ky) * f.fy, sx: s * (tf.fh ? -1 : 1), sy: s * (tf.fv ? -1 : 1), tx: kfAt(kf.x, local, tf.x) * W, ty: kfAt(kf.y, local, tf.y) * H }
  }
  return {
    toFrame: (u: number, v: number, local: number): [number, number] => {
      const g = at(local), px = g.ox + u * m.w * kx, py = g.oy + v * m.h * ky
      return [(W / 2 + g.tx + (px - W / 2) * g.sx) / W, (H / 2 + g.ty + (py - H / 2) * g.sy) / H]
    },
    toMedia: (x: number, y: number, local: number): [number, number] => {
      const g = at(local), qx = W / 2 + (x * W - W / 2 - g.tx) / g.sx, qy = H / 2 + (y * H - H / 2 - g.ty) / g.sy
      return [(qx - g.ox) / (m.w * kx), (qy - g.oy) / (m.h * ky)]
    },
  }
}
/** Brightness, contrast and color fixes read from a clip's picture (for Auto color). */
export async function autoAdjust(mid: string) {
  const img = new Image(); img.crossOrigin = 'anonymous'; img.src = thumb(mid); await img.decode()
  const cv = document.createElement('canvas'); cv.width = 64; cv.height = Math.max(1, Math.round((64 * img.naturalHeight) / Math.max(1, img.naturalWidth)))
  const g = cv.getContext('2d')!; g.drawImage(img, 0, 0, cv.width, cv.height)
  const d = g.getImageData(0, 0, cv.width, cv.height).data
  let n = 0, sum = 0, sq = 0, sat = 0
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], gg = d[i + 1], b = d[i + 2], l = 0.2126 * r + 0.7152 * gg + 0.0722 * b, mx = Math.max(r, gg, b), mn = Math.min(r, gg, b)
    sum += l; sq += l * l; sat += mx ? (mx - mn) / mx : 0; n++
  }
  const mean = sum / n, sd = Math.sqrt(Math.max(0, sq / n - mean * mean)), sa = sat / n
  const cl = (v: number, a: number, b: number) => Math.round(Math.max(a, Math.min(b, v)) * 100) / 100
  return { exposure: cl((120 - mean) / 160, -0.5, 0.6), contrast: cl((55 - sd) / 140, -0.25, 0.35), saturation: cl((0.32 - sa) * 1.1, -0.25, 0.35) }
}
/** A recording (webm / ogg from the browser) as a 16-bit WAV file the engine can read. */
export async function toWav(blob: Blob): Promise<Blob> {
  const ctx = new AudioContext(); const buf = await ctx.decodeAudioData(await blob.arrayBuffer()); ctx.close()
  const ch = Math.min(2, buf.numberOfChannels), len = buf.length, rate = buf.sampleRate
  const out = new DataView(new ArrayBuffer(44 + len * ch * 2))
  const w = (o: number, x: string) => { for (let i = 0; i < x.length; i++) out.setUint8(o + i, x.charCodeAt(i)) }
  w(0, 'RIFF'); out.setUint32(4, 36 + len * ch * 2, true); w(8, 'WAVE'); w(12, 'fmt '); out.setUint32(16, 16, true); out.setUint16(20, 1, true)
  out.setUint16(22, ch, true); out.setUint32(24, rate, true); out.setUint32(28, rate * ch * 2, true); out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true)
  w(36, 'data'); out.setUint32(40, len * ch * 2, true)
  const data = Array.from({ length: ch }, (_, c) => buf.getChannelData(c))
  let o = 44
  for (let i = 0; i < len; i++) for (let c = 0; c < ch; c++) { const v = Math.max(-1, Math.min(1, data[c][i])); out.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true); o += 2 }
  return new Blob([out], { type: 'audio/wav' })
}
export const ASPECTS: [string, number, number][] = [['9:16', 1080, 1920], ['16:9', 1920, 1080], ['1:1', 1080, 1080], ['4:5', 1080, 1350]]
export const PRESETS: [string, string][] = [['', 'None'], ...LOOKS.filter(([k]) => k !== 'neutral').map(([k, l]) => [k, l.name] as [string, string])]
/** Looks with the texture of film, tape or print; those of color only are in the Color panel. */
export const FILM_LOOKS = LOOKS.filter(([k, l]) => l.film || k === 'faded-album').map(([k, l]) => [k, l.name] as [string, string])
export const FX: [string, string, string, number][] = [['details', 'vignette', 'Vignette', 1], ['details', 'grain', 'Film grain', 1], ['effects', 'blur', 'Blur', 1], ['effects', 'pixelate', 'Pixelate', 1], ['effects', 'bloom', 'Glow', 3]]
export const MOTIONS: [string, string][] = [['none', 'None'], ['zoom-in', 'Zoom in'], ['zoom-out', 'Zoom out'], ['pan-left', 'Pan left'], ['pan-right', 'Pan right']]
export const TRANS: [string, string][] = [['none', 'Cut'], ['fade', 'Crossfade'], ['black', 'Dip to black'], ['white', 'Flash'], ['slide-left', 'Slide left'], ['slide-up', 'Slide up'], ['zoom', 'Zoom in'], ['wipe', 'Wipe left'],
  ['slide-right', 'Slide right'], ['slide-down', 'Slide down'], ['wipe-right', 'Wipe right'], ['wipe-up', 'Wipe up'], ['wipe-down', 'Wipe down'], ['split-v', 'Open doors'], ['split-h', 'Open blinds'],
  ['iris', 'Iris'], ['diagonal', 'Diagonal'], ['zoom-out', 'Zoom out'], ['spin', 'Spin'], ['blur', 'Blur'], ['drop', 'Drop'], ['pop', 'Pop'], ['whip-left', 'Whip left'], ['whip-right', 'Whip right'],
  ['box', 'Box'], ['corner', 'Corner reveal'], ['diamond', 'Diamond'], ['flip', 'Flip'], ['turn', 'Turn'], ['zoom-blur', 'Zoom blur'], ['glitch', 'Glitch'], ['swirl', 'Swirl'], ['stretch', 'Stretch'], ['tilt', 'Tilt in'], ['bounce', 'Bounce']]
type TxDef = { name: string; cats: string[]; ease: string; from: Record<string, number | string>; to: Record<string, number | string>; origin?: string }
export const TRANSX = Object.fromEntries(Object.entries(TRANSX_DATA as Record<string, any>).filter(([k]) => !k.startsWith('_'))) as Record<string, TxDef>
TRANS.push(...Object.entries(TRANSX).map(([k, v]) => [k, v.name] as [string, string]))
const TX_REST: Record<string, number> = { opacity: 1, xPercent: 0, yPercent: 0, scale: 1, scaleX: 1, scaleY: 1, rotation: 0, rotationX: 0, rotationY: 0, skewX: 0, transformPerspective: 0 }
/** The numbers of `b` moved from the matching numbers of `a` by k (CSS strings such as filter or clip-path). */
const lerpStr = (a: string, b: string, k: number) => { const na = a.match(/-?\d*\.?\d+/g) || []; let i = 0; return b.replace(/-?\d*\.?\d+/g, (m) => { const f = +(na[i++] ?? m); return String(+(f + (+m - f) * k).toFixed(3)) }) }
/** A transitions.json move at k (0..1) as CSS: the same values the export moves. */
export function txCss(d: TxDef, k: number): React.CSSProperties {
  const e = easeOf(d.ease)(k)
  const v = (p: string) => { const a = d.from[p] ?? TX_REST[p], b = d.to[p] ?? TX_REST[p]; return (a as number) + ((b as number) - (a as number)) * e }
  const has = (p: string) => p in d.from || p in d.to
  const per = has('transformPerspective') ? `perspective(${v('transformPerspective')}px) ` : ''
  const out: React.CSSProperties = {
    transform: `${per}translate(${v('xPercent')}%,${v('yPercent')}%) rotate(${v('rotation')}deg) rotateY(${v('rotationY')}deg) rotateX(${v('rotationX')}deg) skewX(${v('skewX')}deg) scale(${v('scale') * v('scaleX')},${v('scale') * v('scaleY')})`,
  }
  if (has('opacity')) out.opacity = v('opacity')
  if (d.from.filter) out.filter = lerpStr(String(d.from.filter), String(d.to.filter), e)
  if (d.from.clipPath) out.clipPath = lerpStr(String(d.from.clipPath), String(d.to.clipPath), e)
  if (d.origin) out.transformOrigin = d.origin
  return out
}
export const OVERLAP = [...Object.keys(TRANSX), 'fade', 'slide-left', 'slide-up', 'zoom', 'wipe', 'slide-right', 'slide-down', 'wipe-right', 'wipe-up', 'wipe-down', 'split-v', 'split-h', 'iris', 'diagonal', 'zoom-out', 'spin', 'blur', 'drop', 'pop', 'whip-left', 'whip-right', 'box', 'corner', 'diamond', 'flip', 'turn', 'zoom-blur', 'glitch', 'swirl', 'stretch', 'tilt', 'bounce']
const backOut = (k: number) => { const c = 1.70158; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2) }
const bounceOut = (k: number) => { const n = 7.5625, d = 2.75; return k < 1 / d ? n * k * k : k < 2 / d ? n * (k -= 1.5 / d) * k + 0.75 : k < 2.5 / d ? n * (k -= 2.25 / d) * k + 0.9375 : n * (k -= 2.625 / d) * k + 0.984375 }
/** Preview of the extra transitions; the export has the same tweens in studio.TRANS_TWEENS. k = 0..1 through the transition. */
export const TRANS_FX: Record<string, (k: number) => React.CSSProperties> = {
  ...Object.fromEntries(Object.entries(TRANSX).map(([k, d]) => [k, (x: number) => txCss(d, x)])),
  'slide-right': (k) => ({ transform: `translateX(${-(1 - io4(k)) * 100}%)` }), 'slide-down': (k) => ({ transform: `translateY(${-(1 - io4(k)) * 100}%)` }),
  'wipe-right': (k) => ({ clipPath: `inset(0% 0% 0% ${(1 - easeIO(k)) * 100}%)` }), 'wipe-up': (k) => ({ clipPath: `inset(${(1 - easeIO(k)) * 100}% 0% 0% 0%)` }),
  'wipe-down': (k) => ({ clipPath: `inset(0% 0% ${(1 - easeIO(k)) * 100}% 0%)` }),
  'split-v': (k) => ({ clipPath: `inset(0% ${(1 - easeIO(k)) * 50}% 0% ${(1 - easeIO(k)) * 50}%)` }), 'split-h': (k) => ({ clipPath: `inset(${(1 - easeIO(k)) * 50}% 0% ${(1 - easeIO(k)) * 50}% 0%)` }),
  iris: (k) => ({ clipPath: `circle(${easeIO(k) * 75}% at 50% 50%)` }), diagonal: (k) => ({ clipPath: `polygon(0% 0%, ${easeIO(k) * 200}% 0%, 0% ${easeIO(k) * 200}%)` }),
  'zoom-out': (k) => ({ opacity: out4(k), transform: `scale(${0.6 + 0.4 * out4(k)})` }),
  spin: (k) => ({ opacity: out4(k), transform: `rotate(${-90 * (1 - out4(k))}deg) scale(${0.5 + 0.5 * out4(k)})` }),
  blur: (k) => ({ opacity: out4(k), filter: `blur(${24 * (1 - out4(k))}px)` }), drop: (k) => ({ transform: `translateY(${-(1 - bounceOut(k)) * 100}%)` }),
  pop: (k) => ({ opacity: Math.min(1, backOut(k)), transform: `scale(${0.3 + 0.7 * backOut(k)})` }),
  'whip-left': (k) => { const e = 1 - Math.pow(1 - k, 5); return { transform: `translateX(${(1 - e) * 100}%)`, filter: `blur(${16 * (1 - e)}px)` } },
  'box': (k) => { const e = easeOf('power2.inOut')(k); return ({ clipPath: `inset(${(1 - e) * 50}% ${(1 - e) * 50}% ${(1 - e) * 50}% ${(1 - e) * 50}%)` }) },
  'corner': (k) => { const e = easeOf('power2.inOut')(k); return ({ clipPath: `circle(${e * 150}% at 0% 0%)` }) },
  'diamond': (k) => { const e = easeOf('power2.inOut')(k); return ({ clipPath: `polygon(50% ${50 - e * 100}%, ${50 + e * 100}% 50%, 50% ${50 + e * 100}%, ${50 - e * 100}% 50%)` }) },
  'flip': (k) => { const e = easeOf('power3.out')(k); return ({ transform: `perspective(900px) rotateY(${-90 * (1 - e)}deg)`, opacity: e }) },
  'turn': (k) => { const e = easeOf('power3.out')(k); return ({ transform: `perspective(900px) translateX(${60 * (1 - e)}%) rotateY(${-70 * (1 - e)}deg)`, opacity: e }) },
  'zoom-blur': (k) => { const e = easeOf('expo.out')(k); return ({ transform: `scale(${1.6 - 0.6 * e})`, opacity: e, filter: `blur(${22 * (1 - e)}px)` }) },
  'glitch': (k) => { const e = easeOf('steps(6)')(k); return ({ transform: `translateX(${-12 * (1 - e)}%) skewX(${25 * (1 - e)}deg)`, opacity: e }) },
  'swirl': (k) => { const e = easeOf('power3.out')(k); return ({ transform: `rotate(${-200 * (1 - e)}deg) scale(${0.1 + 0.9 * e})`, opacity: e }) },
  'stretch': (k) => { const e = easeOf('expo.out')(k); return ({ transform: `scaleX(${0.02 + 0.98 * e})` }) },
  'tilt': (k) => { const e = easeOf('power3.out')(k); return ({ transform: `translateY(${100 * (1 - e)}%) rotate(${12 * (1 - e)}deg)` }) },
  'bounce': (k) => { const e = easeOf('elastic.out(1,0.5)')(k); return ({ transform: `translateY(${-100 * (1 - e)}%)` }) },
  'whip-right': (k) => { const e = 1 - Math.pow(1 - k, 5); return { transform: `translateX(${-(1 - e) * 100}%)`, filter: `blur(${16 * (1 - e)}px)` } },
}
export function lookCss(l: Look | undefined, sc = 1, fxOnly = false) {
  if (!l) return ''
  const a = l.adjust || {}, e = l.effects || {}, f: string[] = []
  const kind = lookId(l.preset); if (kind && (l.intensity ?? 1) > 0.25 && !(fxOnly && COLOR_PRESETS.some(([id]) => id === kind))) f.push(PRESET_CSS[kind] || '')
  if (fxOnly) { if (e.blur) f.push(`blur(${e.blur * 14 * sc}px)`); if (e.bloom) f.push(`brightness(${1 + e.bloom * 0.08})`); return f.join(' ') }
  if (a.exposure) f.push(`brightness(${1 + a.exposure * 0.45})`)
  if (a.contrast) f.push(`contrast(${1 + a.contrast})`)
  if (a.saturation || a.vibrance) f.push(`saturate(${Math.max(0, 1 + (a.saturation || 0) + (a.vibrance || 0) * 0.5)})`)
  if (a.temperature) f.push(a.temperature > 0 ? `sepia(${a.temperature * 0.35})` : `hue-rotate(${a.temperature * -14}deg) saturate(${1 + a.temperature * 0.2})`)
  if (e.blur) f.push(`blur(${e.blur * 14 * sc}px)`)
  if (e.bloom) f.push(`brightness(${1 + e.bloom * 0.08})`)
  return f.join(' ')
}
export const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4]
/** Frames a second of the open project: timecode and frame steps follow it. */
export let FPS = 30, DROP = false
/** The open project's pictures a second, for every place that shows or steps through time. */
export const setRate = (fps: number, drop: boolean) => { FPS = fps; DROP = drop }
export const uid = () => Math.random().toString(16).slice(2, 10)
export const err = (e: any) => toast(String(e?.message || e), false)
export const clipLen = (c: Clip) => (c.out - c.in) / c.speed
export const fmt = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`
/** Editor timecode HH:MM:SS:FF at the preview frame rate. */
export const tc = (t: number) => tcf(t, FPS, DROP)
export type ToolKind = 'select' | 'trim' | 'track' | 'razor' | 'stretch' | 'roll' | 'slip' | 'slide' | 'hand' | 'zoom'
/** Timeline tools: [kind, name, key, what it does]. Select trims with ripple on the main track (later clips move up). */
export const TOOLS: [ToolKind, string, string, string][] = [
  ['select', 'Select', 'V', 'Move, and trim the ends (ripple: later clips on the main track move to close the gap)'],
  ['trim', 'Trim', 'T', 'Drag the ends to trim, a cut to roll it, the upper half of a clip to slip it, the lower half to slide it'],
  ['track', 'Track forward', 'A', 'Drag anywhere: every text, overlay and sound from that point on moves together'],
  ['razor', 'Razor', 'C', 'Click a clip to cut it there'],
  ['stretch', 'Rate stretch', 'R', 'Drag the end of a video clip: it plays slower or faster to fill the new length, and nothing is cut'],
  ['roll', 'Roll', 'N', 'Drag the cut between two clips: one gets longer, the other shorter, the total stays the same'],
  ['slip', 'Slip', 'Y', 'Drag a clip to show an earlier or later part of it, keeping its place and length'],
  ['slide', 'Slide', 'U', 'Drag a clip along the main track: the clips before and after it get longer or shorter'],
  ['hand', 'Hand', 'H', 'Drag to scroll the timeline'],
  ['zoom', 'Zoom', 'Z', 'Click to zoom in, Alt+click to zoom out'],
]
export type Lane = 'T' | 'O' | 'V' | 'A'
export type Flags = Record<Lane, { lock: boolean; mute: boolean; hide: boolean; solo?: boolean }> & { rows?: Record<string, RowMeta> }
/** One track of text, overlays or sound: its name, color, collapse and (from the second track on) its own switches. */
type RowMeta = { name?: string; color?: string; lock?: boolean; hide?: boolean; mute?: boolean; solo?: boolean; collapse?: boolean }
export type RowLane = 'T' | 'O' | 'A'
export const MAX_ROWS = 1000
export const rowOf = (x: { row?: number }) => x.row || 0
/** A track's switches: the first track of a kind uses the lane switches (as before), the others their own. */
export const rowFlags = (f: Flags, lane: Lane, row: number) => {
  const m = f.rows?.[lane + (row + 1)] || {}
  const sw = row === 0 ? f[lane] : { lock: !!m.lock, hide: !!m.hide, mute: !!m.mute, solo: !!m.solo }
  return { name: m.name || '', color: m.color || '', collapse: !!m.collapse, lock: sw.lock, hide: sw.hide, mute: sw.mute, solo: !!sw.solo }
}
export const setRowFlags = (f: Flags, lane: Lane, row: number, patch: RowMeta): Flags => {
  const key = lane + (row + 1), rows = { ...(f.rows || {}) }
  const { lock, hide, mute, solo, ...meta } = patch
  const sw = { ...(lock !== undefined ? { lock } : {}), ...(hide !== undefined ? { hide } : {}), ...(mute !== undefined ? { mute } : {}), ...(solo !== undefined ? { solo } : {}) }
  if (row === 0) { rows[key] = { ...rows[key], ...meta }; return { ...f, [lane]: { ...f[lane], ...sw }, rows } }
  rows[key] = { ...rows[key], ...meta, ...sw }
  return { ...f, rows }
}
/** How many tracks each kind uses (at least one). */
export const rowCount = (p: Project, lane: RowLane) => 1 + Math.max(0, ...(lane === 'T' ? p.texts : lane === 'A' ? p.audio : [...(p.overlays || []), ...(p.adjust || [])]).map(rowOf))
/** Older projects kept overlapping items on one track: give each item that overlaps an earlier one the next track up,
 *  so nothing hides another on the timeline and the stacking (later items on top) stays the same. */
export function packRows(p: Project): Project {
  const pack = <X extends { start: number; row?: number }>(xs: X[], len: (x: X) => number): X[] => {
    if (xs.some((x) => x.row !== undefined)) return xs
    const out: X[] = []
    xs.forEach((x, i) => {
      let r = 0
      for (let j = 0; j < i; j++) { const y = out[j]; if (x.start < y.start + len(y) - 1e-3 && y.start < x.start + len(x) - 1e-3) r = Math.max(r, rowOf(y) + 1) }
      out.push(r ? { ...x, row: Math.min(MAX_ROWS - 1, r) } : x)
    })
    return out
  }
  return { ...p, texts: pack(p.texts, (x) => x.dur), audio: pack(p.audio, (a) => a.out - a.in), overlays: pack(p.overlays || [], (o) => o.dur) }
}
/** New text, overlays and sounds go on the lowest track that is free for their time (not on top of another item). */
export function placeNew(prev: Project, next: Project): Project {
  const fit = <X extends { id: string; start: number; row?: number }>(xs: X[], old: X[], len: (x: X) => number): X[] => {
    const had = new Set(old.map((x) => x.id))
    if (xs.every((x) => had.has(x.id) || x.row !== undefined)) return xs
    const out: X[] = []
    for (const x of xs) {
      if (had.has(x.id) || x.row !== undefined) { out.push(x); continue }
      const busy = (r: number) => [...out, ...xs.filter((y) => had.has(y.id))].some((y) => y.id !== x.id && rowOf(y) === r && x.start < y.start + len(y) - 1e-3 && y.start < x.start + len(x) - 1e-3)
      let r = 0
      while (r < MAX_ROWS - 1 && busy(r)) r++
      out.push(r ? { ...x, row: r } : x)
    }
    return out
  }
  const ov = fit(next.overlays || [], prev.overlays || [], (o) => o.dur)
  return { ...next, texts: fit(next.texts, prev.texts, (x) => x.dur), audio: fit(next.audio, prev.audio, (a) => a.out - a.in), overlays: ov === next.overlays ? ov : byRow(ov) }
}
/** Items keep the stacking of their tracks: a higher track is drawn above a lower one (stable inside a track). */
export const byRow = <X extends { row?: number }>(xs: X[]) => xs.map((x, i) => [x, i] as const).sort((a, b) => rowOf(a[0]) - rowOf(b[0]) || a[1] - b[1]).map((a) => a[0])
export const FLAGS0: Flags = { T: { lock: false, mute: false, hide: false }, O: { lock: false, mute: false, hide: false }, V: { lock: false, mute: false, hide: false }, A: { lock: false, mute: false, hide: false } }
export type Mode = 'media' | 'photo' | 'cut' | 'edit' | 'effects' | 'color' | 'audio' | 'deliver'
/** The studio's pages load together the first time one of them opens, so a simple edit stays light. */
export const Pages = lazy(() => import('../studio/Pages'))
export type LTab = 'media' | 'audio' | 'text' | 'captions' | 'effects' | 'trans' | 'filters' | 'stickers' | 'cutout' | 'templates' | 'smart' | 'layers' | 'code' | 'vars' | 'renders'
export type ITab = 'scene' | 'video' | 'audio' | 'text' | 'color' | 'speed' | 'anim'
export type VSub = 'basic' | 'cutout' | 'mask' | 'enhance'
export const MODES: [Mode, string][] = [['media', 'Bins, details, syncing and copies of your files'], ['photo', 'Edit and sort photos'], ['cut', 'Fast first cut'], ['edit', 'The full timeline'],
  ['effects', 'Node tree, effects and keyframes'], ['color', 'Grade the picture'], ['audio', 'Mix the sound'], ['deliver', 'Export your film']]
export const PAGE_IC: Record<Mode, typeof Film> = { media: FolderOpen, photo: ImageIcon, cut: Scissors, edit: Rows3, effects: Workflow, color: Palette, audio: AudioLines, deliver: Rocket }
export const PAGE_H: Partial<Record<Mode, number>> = { media: 380, effects: 360, color: 420 }
export const MEDIA_DND = 'application/x-fulato-media'
export const thumb = (mid: string) => mediaUrl(`/api/video/studio/media/${mid}/thumb`)
export type MState = { o?: number; x?: number; y?: number; s?: number; sx?: number; sy?: number; r?: number; rx?: number; ry?: number; sk?: number; b?: number; br?: number; clip?: number[] }
type MDef = { name: string; d: number; ease: string; from?: MState; to?: MState; yoyo?: boolean; cat?: string }
export const MOTION = MOTION_DATA as unknown as { in: Record<string, MDef>; out: Record<string, MDef>; loop: Record<string, MDef> }
export const IN_KEYS = Object.keys(MOTION.in), OUT_KEYS = Object.keys(MOTION.out), LOOP_KEYS = Object.keys(MOTION.loop)
export const COMBO = (MOTION_DATA as any).combo as Record<string, { name: string; in: string; out: string; loop?: string }>
const MO_CATS = (MOTION_DATA as any)._cats as [string, string][]
/** Category pills over a motion grid (In / Out). */
export function MoCats({ kind, cat, set }: { kind: 'in' | 'out'; cat: string; set: (c: string) => void }) {
  const used = MO_CATS.filter(([k]) => Object.values(MOTION[kind]).some((d) => d.cat === k))
  return <div className="nle-pills" role="tablist" aria-label="Animation type">{[['all', 'All'] as [string, string], ...used].map(([k, l]) => (
    <button key={k} role="tab" aria-selected={cat === k} aria-pressed={cat === k} onClick={() => set(k)}>{l}</button>))}</div>
}
export const inCat = (kind: string, cat: string) => (k: string) => cat === 'all' || k === 'none' || (kind !== 'in' && kind !== 'out') || MOTION[kind as 'in'][k]?.cat === cat
const easeCache: Record<string, (t: number) => number> = {}
/** Eases by name (power1-4, sine, expo, back, elastic, bounce; in / out / inOut). */
export function easeOf(n: string): (t: number) => number {
  if (easeCache[n]) return easeCache[n]
  const [base, rest = 'out'] = n.split('.'), dir = rest.replace(/\(.*$/, ''), args = (n.match(/\(([^)]*)\)/)?.[1] || '').split(',').map(Number)
  const outOf = (fin: (t: number) => number) => (t: number) => 1 - fin(1 - t)
  let fin: (t: number) => number
  if (base === 'none') return (easeCache[n] = (t) => t)
  if (base.startsWith('steps')) { const k = args[0] || 1; return (easeCache[n] = (t) => Math.floor((k + 1) * Math.min(0.99999999, Math.max(0, t))) / k) } // k + 1 places, the last one is 1
  if (/^power\d$/.test(base)) { const k = +base.slice(5) + 1; fin = (t) => Math.pow(t, k) }
  else if (base === 'sine') fin = (t) => 1 - Math.cos((t * Math.PI) / 2)
  else if (base === 'expo') fin = (t) => (t <= 0 ? 0 : Math.pow(2, 10 * t - 10))
  else if (base === 'back') { const c = args[0] || 1.70158; fin = (t) => (c + 1) * t * t * t - c * t * t }
  else if (base === 'elastic') {
    const a = Math.max(1, args[0] || 1), p = args[1] || 0.3, sh = (p / (2 * Math.PI)) * Math.asin(1 / a)
    fin = outOf((t) => (t <= 0 ? 0 : t >= 1 ? 1 : a * Math.pow(2, -10 * t) * Math.sin(((t - sh) * 2 * Math.PI) / p) + 1))
  } else if (base === 'bounce') fin = outOf(bounceOut)
  else fin = (t) => t
  const f = dir === 'in' ? fin : dir === 'inOut' ? (t: number) => (t < 0.5 ? fin(2 * t) / 2 : 1 - fin(2 - 2 * t) / 2) : outOf(fin)
  return (easeCache[n] = f)
}
export type Efx = { id: string; amt: number }
export type EfxLoop = { d: number; ease: string; yoyo?: boolean; at?: 'in' | 'out' }
type EfxOv = { bg: string; o?: number; size?: string; blend?: string; bf?: string; mask?: string; loop?: EfxLoop & { o?: number[]; bgp?: string[] } }
export type EfxDef = { name: string; cat: string; f?: [string, number, number][]; fs?: string; body?: boolean; svg?: string; ov?: EfxOv[]; loop?: EfxLoop & { to: MState } }
export const EFX_ALL = EFX_DATA as unknown as Record<string, any>
export const EFX: Record<string, EfxDef> = Object.fromEntries(Object.entries(EFX_ALL).filter(([k]) => !k.startsWith('_')))
export const easeIO = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2)
const out4 = (k: number) => 1 - Math.pow(1 - k, 4)
// power3.out
export const io4 = (k: number) => (k < 0.5 ? 8 * k ** 4 : 1 - Math.pow(-2 * k + 2, 4) / 2)
