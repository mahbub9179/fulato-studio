import { createPortal } from 'react-dom'
import SourceView, { type PlaceHow } from './SourceView'
import { usedIn } from './studio/lib'
import { PageBar, Strip as PageStrip, type StripCtx } from './studio/Strip'
import { holdTime, isGap, noGaps, placeAt } from './studio/kit/lock'
import { saw } from './studio/kit/macro'
import { useFloats } from './studio/kit/store'
import { HoverPic } from './studio/kit/HoverPic'
import { Tree } from './studio/kit/tree'
import { HomeButton, BackTo } from './HomeButton'
import { AnimatePresence, motion } from 'framer-motion'
import {
  ChevronsRight, Gauge, LayoutGrid, SeparatorVertical, ListX, FoldHorizontal, ClipboardPaste, CopyPlus, Power, Paintbrush, PaintBucket, ArrowUpToLine,
  Eraser, Brush, Expand, Flag, ListOrdered, AlignHorizontalJustifyStart, MousePointer2, Slice, ChevronsLeftRight, ArrowLeftRight, Columns2, Hand, UnfoldHorizontal,
  Copy, Download, ExternalLink, FolderOpen, Share2, Loader2, Minus, Music, Pause, Play, Plus, Redo2,
  Scissors, Search, SkipBack, Trash2, Type, Undo2, XCircle, Layers, Sparkles, Captions, AudioLines, Crop, Activity, Palette, Rocket, Rows3, Workflow, CircleCheck, X,
  Clapperboard, SkipForward, StepBack, StepForward, Repeat, Magnet, Lock, Unlock, Volume2, VolumeX, Eye, EyeOff,
  Monitor, Grid3x3, Square, Blend, ArrowLeftToLine, ArrowRightToLine, Snowflake, Rewind, FlipHorizontal2,
  FlipVertical2, Mic, Link2, Unlink2, MoveHorizontal, Camera, Maximize, Scan as ScanIcon, Diamond, RotateCw, Smile, Wand2, SlidersHorizontal, Film, Image as ImageIcon, ChevronRight, Star, Speech, ZoomIn, ChevronDown, ChevronLeft, Crosshair, RefreshCw, Languages, Check, Zap, Wind, ScanFace, History as HistoryIcon, Keyboard, MoreHorizontal, FastForward, Upload, BetweenVerticalStart, Replace } from 'lucide-react'
import { Fragment, Suspense, createContext, lazy, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { api, isNative, isStandaloneConn, mediaUrl, post, toast, useStore } from './api'
import { FONTS, fontCss, loadFonts } from './fonts'
import { FontPick } from './studio/FontPick'
import MOTION_DATA from '../../fulato_studio/motion.json'
import TEXTFX_DATA from '../../fulato_studio/textfx.json'
import { Designed, DesignArt, DESIGNS, DESIGN_CATS } from './textkit/Designed'
import EFX_DATA from '../../fulato_studio/effects.json'
import TRANSX_DATA from '../../fulato_studio/transitions.json'
import { Scan, Working } from './Working'
import { EDITION } from './edition'
import { LANGS } from './studio/langs'
import { glow, handsOff, idleFor, join, onLive, sameCut } from './studio/together'
import { LiveScene, SceneFields, sceneOf, scenesReady, useSceneLinks, useSceneOf } from './studio/scenes'
import { ColorPanel, type CTab } from './ColorPanel'
import { withLook } from './studio/looks'
import { creatorTab, CREATOR_TABS, isPro, keepPro, ProSwitch, QuickLook, QuickSound } from './studio/Creator'
import { COLOR_PRESETS, FILTERS, Grader, LOOKS, lookId, PRESET_CSS, gradeOf, gradeThumb, isGraded, withFilter, type Grade } from './grade'
import { VEC_TARGETS, renderScope, vecPoint, type ScopeKind } from './scopes'
import { Progress, Section, Seg, Slider } from './ui'
import { ToolGate, useTools } from './studio/AiGate'
import { alive as gfxAlive, bez, cutGraph, cutKeys, kfAt, kfEase, type GNode, type Graph, type KPt } from './gfx/graph'
import { setView } from './studio/view'
import { rowsFrom } from './gfx/cam'
import { swap, trim as trimCut } from './studio/cuts'
import { deskOut, deskPlug, deskTime, setDesk } from './sound/live'
import type { Mix, Strip } from './sound/types'
import { drawn, stepsAt, touched, type Group } from './gfx/steps'
import { GfxCanvas } from './studio/GfxCanvas'
import { useView } from './studio/view'
import { Again } from './gfx/again'
import { firstPic, headOf, keepHead } from './studio/viewer'
import { Frame } from './studio/deliver/Frame'
import './studio/deliver/deliver.css'
import { regPic } from './studio/frame'
import type { LiveOpts } from './gfx/live'
import MenuHost from './studio/menu/Host'
import ViewOver from './studio/menu/ViewOver'
import KeysWin from './studio/menu/KeysWin'
import { keyLabel, loadKeys, saveKeys, type KeyMap } from './studio/menu/keys'
import { emit } from './studio/menu/bus'
import { STOCK_DND } from './studio/kit/store'
import { HealthBox, type Health } from './studio/deliver/Health'
import { CameraMoves } from './studio/Camera'
import { CAM_EASES } from './studio/ease'
import { tr, useLang } from './studio/menu/i18n'
import { askName } from './studio/menu/ask'
import { PAGE_NAMES, VW0, type Vw } from './studio/menu/menus'
import { dropOf, timing } from './studio/prod/data'
import { tcf } from './studio/tc'
import { all as allItems, bare, copy as copyItems, dress, duplicate as dupItems, find as findItem, ioOf, kept, paste as pasteItems, without } from './studio/menu/ops'
import { micOf, pref, prefs, setOf, usePrefs } from './studio/menu/prefs'
import { subStyle } from './studio/menu/Host'
import { RAWS } from './gfx/steps'
import { Load, busiest, type Use } from './studio/Load'

// ── types ────────────────────────────────────────────────────────────────────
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
export type KP = 's' | 'x' | 'y' | 'r' | 'op'
export type KF = Partial<Record<KP, KPt[]>>
export type Ovl = {
  id: string; media: string; start: number; dur: number; in: number; x: number; y: number; w: number; opacity: number
  round: boolean; anim: string; volume: number; key: string; keyStrength: number; look?: Look; row?: number; sfx?: Strip
  /** motion tracking: [seconds after its start, x, y] (share of the frame) */
  path?: [number, number, number][]
  gfx?: Graph; lt?: number; li?: number; le?: number; out?: string
  col?: string; flag?: string; lk?: string; off?: boolean
}
export type Txt = {
  id: string; text: string; start: number; dur: number; x: number; y: number; size: number; color: string; bg: string
  /** motion tracking: [seconds after its start, x, y] (share of the frame) */
  path?: [number, number, number][]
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
const duckAt = (regs: number[][], t: number) => {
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
export type Media = { name: string; kind: 'video' | 'audio' | 'image'; duration: number; w: number; h: number; has_audio: boolean; proxy?: '' | 'none' | 'making' | 'ready'; cv?: 0 | unknown[]; /** the file is no longer where it was */ lost?: boolean }
export type Exp = { status?: string; pct?: number; step?: string; output?: string; error?: string; cover?: string; use?: Use; peak?: Use; health?: Health; batch?: { i: number; of: number; files: string[]; aspect?: string } }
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
const MARK_COLORS: [string, string][] = [['#f5b301', 'Yellow'], ['#ef4444', 'Red'], ['#22c55e', 'Green'], ['#3b82f6', 'Blue'], ['#06b6d4', 'Cyan'], ['#a855f7', 'Purple'], ['#ec4899', 'Pink']]
/** Markers as YouTube chapters: "0:00 Name" lines (YouTube needs the first one at 0:00). */
const chapters = (ms: Mark[]) => {
  const f = (t: number) => { const s = Math.floor(t), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}` }
  const list = [...ms].sort((a, b) => a.t - b.t)
  return [...(list[0]?.t >= 1 ? ['0:00 Start'] : []), ...list.map((m, i) => `${f(m.t)} ${m.name || `Chapter ${i + 1}`}`)].join('\n')
}
export type Sel = { kind: 'clip' | 'text' | 'audio' | 'overlay' | 'trans' | 'adjust'; id: string } | null
/** Adjustment layer: changes everything below it while it runs (CSS backdrop-filter; studio.adj_css draws the same in the export). */
export type Adj = { id: string; start: number; dur: number; b: number; c: number; s: number; h: number; w: number; g: number; bl: number; row?: number; gfx?: Graph; col?: string; flag?: string; lk?: string; off?: boolean }
const ADJ0 = { b: 1, c: 1, s: 1, h: 0, w: 0, g: 0, bl: 0 }
const adjCss = (x: Adj, sc = 1) => `brightness(${x.b}) contrast(${x.c}) saturate(${x.s}) hue-rotate(${x.h}deg) sepia(${x.w}) grayscale(${x.g})${x.bl > 0 ? ` blur(${x.bl * sc}px)` : ''}`
const ADJ_PRESETS: [string, Partial<Adj>][] = [['Neutral', {}], ['Fade', { c: 0.82, b: 1.08, s: 0.85 }], ['Vivid', { s: 1.5, c: 1.12 }], ['Warm', { w: 0.25, s: 1.1 }],
  ['Cool', { h: -12, s: 0.9, b: 1.03 }], ['B&W', { g: 1, c: 1.15 }], ['Dark', { b: 0.75, c: 1.15 }], ['Dream', { bl: 3, b: 1.12, s: 1.1 }], ['Night', { b: 0.85, h: 200, s: 0.6 }]]
const TF0: TF = { s: 1, x: 0, y: 0, r: 0, fh: false, fv: false, op: 1, blend: 'normal', crop: { l: 0, t: 0, r: 0, b: 0 }, mask: 'rect', key: '', keyStrength: 0.15, auto: false }
const tfOf = (c?: Clip | null): TF => ({ ...TF0, ...(c?.tf || {}), crop: { ...TF0.crop, ...(c?.tf?.crop || {}) } })
const BLEND_MODES: [string, string][] = [['normal', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['overlay', 'Overlay'], ['plus-lighter', 'Add'], ['lighten', 'Lighten'], ['darken', 'Darken'],
  ['soft-light', 'Soft light'], ['hard-light', 'Hard light'], ['color-dodge', 'Dodge'], ['color-burn', 'Burn'], ['difference', 'Difference'], ['exclusion', 'Exclusion'], ['luminosity', 'Luminosity']]
/** Value of a keyframed property at time t (straight lines between keyframes), or d when it has none. */
/** Easing presets for the move between two keyframes. */
const EASES: [string, string, number[] | null][] = [['line', 'Linear', null], ['in', 'Ease in', [0.42, 0, 1, 1]], ['out', 'Ease out', [0, 0, 0.58, 1]],
  ['inout', 'Ease in-out', [0.42, 0, 0.58, 1]], ['back', 'Overshoot', [0.34, 1.56, 0.64, 1]], ...CAM_EASES.filter(([, , b]) => b.length).map(([k, , b]) => [k, k, b] as [string, string, number[]]), ['hold', 'Hold', [-1]]]
/** Keyframes for one half of a clip cut at `at` seconds. */
function kfCut(kf: KF | undefined, at: number, first: boolean): KF | undefined {
  if (!kf) return kf
  const o: KF = {}
  for (const k of Object.keys(kf) as KP[]) {
    if (kf[k]!.length) o[k] = cutKeys(kf[k]!, at)[first ? 0 : 1]
  }
  return o
}
type Cuttable = { kf?: KF; gfx?: Graph; lt?: number; li?: number; le?: number; ca?: Clip['ca']; lo?: number; vers?: Clip['vers']; path?: [number, number, number][] }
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
// ── shape masks: the same SVG picture as studio.mask_svg (white = shown) ──
type Mk = { s: 'line' | 'mirror' | 'circle' | 'rect' | 'star' | 'heart'; x: number; y: number; w: number; h: number; r: number; f: number; inv: boolean }
const MASK_KINDS: [Mk['s'], string, Partial<Mk>][] = [['line', 'Line', {}], ['mirror', 'Mirror', { h: 0.35 }], ['circle', 'Circle', { w: 0.6, h: 0.6 }],
  ['rect', 'Rectangle', { w: 0.7, h: 0.5 }], ['star', 'Star', { w: 0.8, h: 0.8 }], ['heart', 'Heart', { w: 0.8, h: 0.75 }]]
const STAR_PTS = Array.from({ length: 10 }, (_, i) => { const r = i % 2 === 0 ? 0.5 : 0.2; return `${+(Math.sin((i * Math.PI) / 5) * r).toFixed(4)},${+(-Math.cos((i * Math.PI) / 5) * r).toFixed(4)}` }).join(' ')
const HEART_D = 'M0 .38C-.12 .27-.5 .06-.5-.16-.5-.4-.22-.52 0-.3 .22-.52 .5-.4 .5-.16 .5 .06 .12 .27 0 .38Z'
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
function tfCss(c: Clip, local: number, aspect = 16 / 9): React.CSSProperties {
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
function posAt(it: { x: number; y: number; start: number; path?: [number, number, number][] }, now: number): [number, number] {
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
function shiftItem<T extends { x: number; y: number; path?: [number, number, number][] }>(y: T, dx: number, dy: number): T {
  return { ...y, x: Math.max(0, Math.min(1, y.x + dx)), y: Math.max(0, Math.min(1, y.y + dy)), ...(y.path ? { path: y.path.map(([t, a, b]) => [t, a + dx, b + dy] as [number, number, number]) } : {}) }
}
/** A clip's picture on the frame: video point (share of the video) <-> frame point (share of the frame), at a moment of the clip.
 *  Follows fit, focus point, position and scale (not rotation). */
function clipGeo(c: Clip, m: Media, W: number, H: number) {
  const tf = tfOf(c), kf = c.kf || {}
  const k0 = (c.fit === 'contain' ? Math.min : Math.max)(W / m.w, H / m.h), kx = c.fit === 'fill' ? W / m.w : k0, ky = c.fit === 'fill' ? H / m.h : k0
  const ox = (W - m.w * kx) * (c.fx ?? 0.5), oy = (H - m.h * ky) * (c.fy ?? 0.5)
  const at = (local: number) => {
    const s = kfAt(kf.s, local, tf.s)
    return { sx: s * (tf.fh ? -1 : 1), sy: s * (tf.fv ? -1 : 1), tx: kfAt(kf.x, local, tf.x) * W, ty: kfAt(kf.y, local, tf.y) * H }
  }
  return {
    toFrame: (u: number, v: number, local: number): [number, number] => {
      const g = at(local), px = ox + u * m.w * kx, py = oy + v * m.h * ky
      return [(W / 2 + g.tx + (px - W / 2) * g.sx) / W, (H / 2 + g.ty + (py - H / 2) * g.sy) / H]
    },
    toMedia: (x: number, y: number, local: number): [number, number] => {
      const g = at(local), qx = W / 2 + (x * W - W / 2 - g.tx) / g.sx, qy = H / 2 + (y * H - H / 2 - g.ty) / g.sy
      return [(qx - ox) / (m.w * kx), (qy - oy) / (m.h * ky)]
    },
  }
}
/** Brightness, contrast and color fixes read from a clip's picture (for Auto color). */
async function autoAdjust(mid: string) {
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
async function toWav(blob: Blob): Promise<Blob> {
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

const ASPECTS: [string, number, number][] = [['9:16', 1080, 1920], ['16:9', 1920, 1080], ['1:1', 1080, 1080], ['4:5', 1080, 1350]]
const PRESETS: [string, string][] = [['', 'None'], ...LOOKS.filter(([k]) => k !== 'neutral').map(([k, l]) => [k, l.name] as [string, string])]
/** Looks with the texture of film, tape or print; those of color only are in the Color panel. */
const FILM_LOOKS = LOOKS.filter(([k, l]) => l.film || k === 'faded-album').map(([k, l]) => [k, l.name] as [string, string])
const FX: [string, string, string, number][] = [['details', 'vignette', 'Vignette', 1], ['details', 'grain', 'Film grain', 1], ['effects', 'blur', 'Blur', 1], ['effects', 'pixelate', 'Pixelate', 1], ['effects', 'bloom', 'Glow', 3]]
const MOTIONS: [string, string][] = [['none', 'None'], ['zoom-in', 'Zoom in'], ['zoom-out', 'Zoom out'], ['pan-left', 'Pan left'], ['pan-right', 'Pan right']]
const TRANS: [string, string][] = [['none', 'Cut'], ['fade', 'Crossfade'], ['black', 'Dip to black'], ['white', 'Flash'], ['slide-left', 'Slide left'], ['slide-up', 'Slide up'], ['zoom', 'Zoom in'], ['wipe', 'Wipe left'],
  ['slide-right', 'Slide right'], ['slide-down', 'Slide down'], ['wipe-right', 'Wipe right'], ['wipe-up', 'Wipe up'], ['wipe-down', 'Wipe down'], ['split-v', 'Open doors'], ['split-h', 'Open blinds'],
  ['iris', 'Iris'], ['diagonal', 'Diagonal'], ['zoom-out', 'Zoom out'], ['spin', 'Spin'], ['blur', 'Blur'], ['drop', 'Drop'], ['pop', 'Pop'], ['whip-left', 'Whip left'], ['whip-right', 'Whip right'],
  ['box', 'Box'], ['corner', 'Corner reveal'], ['diamond', 'Diamond'], ['flip', 'Flip'], ['turn', 'Turn'], ['zoom-blur', 'Zoom blur'], ['glitch', 'Glitch'], ['swirl', 'Swirl'], ['stretch', 'Stretch'], ['tilt', 'Tilt in'], ['bounce', 'Bounce']]
type TxDef = { name: string; cats: string[]; ease: string; from: Record<string, number | string>; to: Record<string, number | string>; origin?: string }
const TRANSX = Object.fromEntries(Object.entries(TRANSX_DATA as Record<string, any>).filter(([k]) => !k.startsWith('_'))) as Record<string, TxDef>
TRANS.push(...Object.entries(TRANSX).map(([k, v]) => [k, v.name] as [string, string]))
const TX_REST: Record<string, number> = { opacity: 1, xPercent: 0, yPercent: 0, scale: 1, scaleX: 1, scaleY: 1, rotation: 0, rotationX: 0, rotationY: 0, skewX: 0, transformPerspective: 0 }
/** The numbers of `b` moved from the matching numbers of `a` by k (CSS strings such as filter or clip-path). */
const lerpStr = (a: string, b: string, k: number) => { const na = a.match(/-?\d*\.?\d+/g) || []; let i = 0; return b.replace(/-?\d*\.?\d+/g, (m) => { const f = +(na[i++] ?? m); return String(+(f + (+m - f) * k).toFixed(3)) }) }
/** A transitions.json move at k (0..1) as CSS: the same values the export moves. */
function txCss(d: TxDef, k: number): React.CSSProperties {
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
const OVERLAP = [...Object.keys(TRANSX), 'fade', 'slide-left', 'slide-up', 'zoom', 'wipe', 'slide-right', 'slide-down', 'wipe-right', 'wipe-up', 'wipe-down', 'split-v', 'split-h', 'iris', 'diagonal', 'zoom-out', 'spin', 'blur', 'drop', 'pop', 'whip-left', 'whip-right', 'box', 'corner', 'diamond', 'flip', 'turn', 'zoom-blur', 'glitch', 'swirl', 'stretch', 'tilt', 'bounce']
const backOut = (k: number) => { const c = 1.70158; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2) }
const bounceOut = (k: number) => { const n = 7.5625, d = 2.75; return k < 1 / d ? n * k * k : k < 2 / d ? n * (k -= 1.5 / d) * k + 0.75 : k < 2.5 / d ? n * (k -= 2.25 / d) * k + 0.9375 : n * (k -= 2.625 / d) * k + 0.984375 }
/** Preview of the extra transitions; the export has the same tweens in studio.TRANS_TWEENS. k = 0..1 through the transition. */
const TRANS_FX: Record<string, (k: number) => React.CSSProperties> = {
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
function lookCss(l: Look | undefined, sc = 1, fxOnly = false) {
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
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4]
/** Frames a second of the open project: timecode and frame steps follow it. */
let FPS = 30, DROP = false
const uid = () => Math.random().toString(16).slice(2, 10)
const err = (e: any) => toast(String(e?.message || e), false)
const clipLen = (c: Clip) => (c.out - c.in) / c.speed
const fmt = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`
/** Editor timecode HH:MM:SS:FF at the preview frame rate. */
const tc = (t: number) => tcf(t, FPS, DROP)
type ToolKind = 'select' | 'trim' | 'track' | 'razor' | 'stretch' | 'roll' | 'slip' | 'slide' | 'hand' | 'zoom'
/** Timeline tools: [kind, name, key, what it does]. Select trims with ripple on the main track (later clips move up). */
const TOOLS: [ToolKind, string, string, string][] = [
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
export type Flags = Record<Lane, { lock: boolean; mute: boolean; hide: boolean }> & { rows?: Record<string, RowMeta> }
/** One track of text, overlays or sound: its name, color, collapse and (from the second track on) its own switches. */
type RowMeta = { name?: string; color?: string; lock?: boolean; hide?: boolean; mute?: boolean; collapse?: boolean }
type RowLane = 'T' | 'O' | 'A'
const MAX_ROWS = 1000
const rowOf = (x: { row?: number }) => x.row || 0
/** A track's switches: the first track of a kind uses the lane switches (as before), the others their own. */
const rowFlags = (f: Flags, lane: Lane, row: number) => {
  const m = f.rows?.[lane + (row + 1)] || {}
  const sw = row === 0 ? f[lane] : { lock: !!m.lock, hide: !!m.hide, mute: !!m.mute }
  return { name: m.name || '', color: m.color || '', collapse: !!m.collapse, lock: sw.lock, hide: sw.hide, mute: sw.mute }
}
const setRowFlags = (f: Flags, lane: Lane, row: number, patch: RowMeta): Flags => {
  const key = lane + (row + 1), rows = { ...(f.rows || {}) }
  const { lock, hide, mute, ...meta } = patch
  const sw = { ...(lock !== undefined ? { lock } : {}), ...(hide !== undefined ? { hide } : {}), ...(mute !== undefined ? { mute } : {}) }
  if (row === 0) { rows[key] = { ...rows[key], ...meta }; return { ...f, [lane]: { ...f[lane], ...sw }, rows } }
  rows[key] = { ...rows[key], ...meta, ...sw }
  return { ...f, rows }
}
/** How many tracks each kind uses (at least one). */
const rowCount = (p: Project, lane: RowLane) => 1 + Math.max(0, ...(lane === 'T' ? p.texts : lane === 'A' ? p.audio : [...(p.overlays || []), ...(p.adjust || [])]).map(rowOf))
/** Older projects kept overlapping items on one track: give each item that overlaps an earlier one the next track up,
 *  so nothing hides another on the timeline and the stacking (later items on top) stays the same. */
function packRows(p: Project): Project {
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
function placeNew(prev: Project, next: Project): Project {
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
const byRow = <X extends { row?: number }>(xs: X[]) => xs.map((x, i) => [x, i] as const).sort((a, b) => rowOf(a[0]) - rowOf(b[0]) || a[1] - b[1]).map((a) => a[0])
const FLAGS0: Flags = { T: { lock: false, mute: false, hide: false }, O: { lock: false, mute: false, hide: false }, V: { lock: false, mute: false, hide: false }, A: { lock: false, mute: false, hide: false } }
export type Mode = 'media' | 'photo' | 'cut' | 'edit' | 'effects' | 'color' | 'audio' | 'deliver'
/** The studio's pages load together the first time one of them opens, so a simple edit stays light. */
const Pages = lazy(() => import('./studio/Pages'))
/** True while the media query matches (re-renders on change). */
function useMq(q: string) {
  const [m, setM] = useState(() => matchMedia(q).matches)
  useEffect(() => { const l = matchMedia(q); const f = () => setM(l.matches); l.addEventListener('change', f); return () => l.removeEventListener('change', f) }, [q])
  return m
}
/** Phone layout: a panel opens as a sheet from the bottom; on a computer it is just the panel. */
function MobSheet({ mob, open, close, title, children }: { mob: boolean; open: boolean; close: () => void; title: string; children: React.ReactNode }) {
  if (!mob) return <>{children}</>
  return <AnimatePresence>{open && <>
    <motion.div key="dim" className="fixed inset-0 z-[900] bg-black/40" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={close} />
    <motion.div key="sheet" role="dialog" aria-label={title} className="nle-sheet" initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ type: 'spring', stiffness: 380, damping: 36 }}>
      <div className="flex items-center h-11 px-3 shrink-0 border-b border-[var(--nle-line)]">
        <span className="flex-1 text-[14px] font-semibold">{title}</span>
        <button className="nle-icon" aria-label="Close" onClick={close}><X size={18} /></button>
      </div>
      <div className="flex-1 min-h-0 flex flex-col">{children}</div>
    </motion.div></>}</AnimatePresence>
}
export type LTab = 'media' | 'audio' | 'text' | 'captions' | 'effects' | 'trans' | 'filters' | 'stickers' | 'cutout' | 'templates' | 'smart'
type ITab = 'scene' | 'video' | 'audio' | 'text' | 'color' | 'speed' | 'anim'
type VSub = 'basic' | 'cutout' | 'mask' | 'enhance'
const MODES: [Mode, string][] = [['media', 'Bins, details, syncing and copies of your files'], ['photo', 'Edit and sort photos'], ['cut', 'Fast first cut'], ['edit', 'The full timeline'],
  ['effects', 'Node tree, effects and keyframes'], ['color', 'Grade the picture'], ['audio', 'Mix the sound'], ['deliver', 'Export your film']]
const PAGE_IC: Record<Mode, typeof Film> = { media: FolderOpen, photo: ImageIcon, cut: Scissors, edit: Rows3, effects: Workflow, color: Palette, audio: AudioLines, deliver: Rocket }
const PAGE_H: Partial<Record<Mode, number>> = { media: 380, effects: 360, color: 420 }
const MEDIA_DND = 'application/x-fulato-media'

// ── live audio meter: media elements on this origin are routed through one analyser ──
let actx: AudioContext | null = null
let meterL: AnalyserNode | null = null, meterR: AnalyserNode | null = null, bus: GainNode | null = null
let loudL: AnalyserNode | null = null, loudR: AnalyserNode | null = null  // K-weighted, for momentary loudness (EBU R128, 400 ms)
const routed = new WeakSet<HTMLMediaElement>()
/** Preferences > Speakers: everything plays through the graph, so one switch moves it all. */
let sinkNow = ''
function toSpeaker() {
  const to = String(pref('spk') || ''), c = actx as any
  if (!c?.setSinkId || to === sinkNow) return
  sinkNow = to; c.setSinkId(to).catch(() => { sinkNow = ''; toast('The chosen speakers are not connected. The sound plays through the system speakers.', false) })
}
/** Call from a click or key press (browsers only start audio after a user gesture). */
function startMeter() {
  try {
    if (!actx) {
      actx = new AudioContext()
      bus = actx.createGain()
      const split = actx.createChannelSplitter(2), sink = actx.createGain()
      meterL = actx.createAnalyser(); meterR = actx.createAnalyser()
      meterL.fftSize = meterR.fftSize = 1024; sink.gain.value = 0
      deskOut(actx, [actx.destination, bus]); bus.connect(split); split.connect(meterL, 0); split.connect(meterR, 1)
      meterL.connect(sink); meterR.connect(sink); sink.connect(actx.destination)
      // K-weighting: a +4 dB shelf above 1.5 kHz and a high-pass at 38 Hz, then the mean square over 400 ms per channel
      const shelf = actx.createBiquadFilter(), hp = actx.createBiquadFilter(), ks = actx.createChannelSplitter(2)
      shelf.type = 'highshelf'; shelf.frequency.value = 1681; shelf.gain.value = 4
      hp.type = 'highpass'; hp.frequency.value = 38; hp.Q.value = -6.02  // Web Audio takes this Q in dB: Q 0.5
      loudL = actx.createAnalyser(); loudR = actx.createAnalyser()
      loudL.fftSize = loudR.fftSize = 32768
      bus.connect(shelf); shelf.connect(hp); hp.connect(ks); ks.connect(loudL, 0); ks.connect(loudR, 1)
      loudL.connect(sink); loudR.connect(sink)
    }
    toSpeaker()
    if (actx.state === 'suspended') actx.resume().catch(() => {})
  } catch { /* no Web Audio: the meter stays empty */ }
}
/** Route an element through the meter. Only same-origin media (cross-origin media would go silent). */
function meter(el: HTMLMediaElement | null) {
  if (!el || !actx || actx.state !== 'running' || routed.has(el) || !el.currentSrc) return
  try {
    if (new URL(el.currentSrc, location.href).origin !== location.origin) return
    const src = actx.createMediaElementSource(el)
    const mix = actx.createGain(); src.connect(mix); mix.connect(actx.destination); mix.connect(bus!); routed.add(el); wires.set(el, [src, mix])
  } catch { /* already routed or not allowed */ }
}

const wires = new WeakMap<HTMLMediaElement, [AudioNode, AudioNode]>()
/** On a phone without a PC the sound effects of a clip play live (the PC makes a changed copy instead). */
function liveVoice(el: HTMLMediaElement, mid: string, v: Voice | undefined, denoise: boolean) {
  const w = wires.get(el)
  if (w && phoneOnly()) import('./phoneVoice').then((m) => m.setVoice(el, w[0], w[1], mid, v, denoise)).catch(() => {})
}

// ── waveform peaks for audio clips (decoded once per file) ──
const PEAKS_PER_SEC = 60
const peakCache = new Map<string, Promise<Float32Array | null>>()
function peaksOf(mid: string) {
  if (!peakCache.has(mid)) {
    peakCache.set(mid, (async () => {
      try {
        const buf = await (await fetch(file(mid))).arrayBuffer()
        const ac = new OfflineAudioContext(1, 1, 44100)
        const au = await ac.decodeAudioData(buf)
        const ch = au.getChannelData(0), step = Math.max(1, Math.floor(au.sampleRate / PEAKS_PER_SEC))
        const out = new Float32Array(Math.ceil(ch.length / step))
        for (let i = 0; i < out.length; i++) {
          let m = 0
          for (let j = i * step, e = Math.min(ch.length, j + step); j < e; j++) { const v = Math.abs(ch[j]); if (v > m) m = v }
          out[i] = m
        }
        return out
      } catch { return null }
    })())
  }
  return peakCache.get(mid)!
}
const peakNow = new Map<string, Float32Array | null>()
/** How loud the film is at time t, 0..1 (studio_gfx.envelope does the same for the export). */
export function loudAt(p: Project, media: Record<string, Media>, t: number): number {
  let v = 0
  const add = (mid: string, at: number, vol: number) => {
    if (!vol) return
    if (!peakNow.has(mid)) { peakNow.set(mid, null); void peaksOf(mid).then((x) => peakNow.set(mid, x)) }
    v += (peakNow.get(mid)?.[Math.round(at * PEAKS_PER_SEC)] || 0) * vol
  }
  const st = starts(p)
  p.clips.forEach((c, i) => { if (media[c.media]?.has_audio && !c.off && t >= st[i] && t < st[i] + clipLen(c)) add(c.media, c.in + (t - st[i]) * c.speed, c.volume) })
  for (const a of p.audio) if (t >= a.start && t < a.start + a.out - a.in) add(a.media, a.in + t - a.start, a.volume)
  return Math.min(1, v)
}
function Waveform({ mid, from, to, width, color = 'rgba(204,251,241,.85)' }: { mid: string; from: number; to: number; width: number; color?: string }) {
  const cv = useRef<HTMLCanvasElement>(null)
  const [pk, setPk] = useState<Float32Array | null>(null)
  useEffect(() => { let on = true; peaksOf(mid).then((x) => on && setPk(x)); return () => { on = false } }, [mid])
  useEffect(() => {
    const c = cv.current; if (!c || !pk) return
    const w = Math.max(1, Math.min(4000, Math.round(width))), h = c.clientHeight || 30
    c.width = w; c.height = h
    const g = c.getContext('2d')!; g.clearRect(0, 0, w, h); g.fillStyle = color
    const a = from * PEAKS_PER_SEC, b = to * PEAKS_PER_SEC
    for (let x = 0; x < w; x++) {
      const i = Math.floor(a + (b - a) * (x / w)), v = pk[Math.min(pk.length - 1, Math.max(0, i))] || 0
      const bh = Math.max(1, v * h * 0.95); g.fillRect(x, (h - bh) / 2, 1, bh)
    }
  }, [pk, from, to, width, color])
  return <canvas ref={cv} className="absolute inset-x-0 bottom-0 h-[70%] w-full pointer-events-none" />
}

const SCOPES: [ScopeKind, string][] = [['wave', 'Waveform'], ['parade', 'Parade'], ['vector', 'Vector'], ['hist', 'Histogram']]
/** The picture of the main clip at the playhead (after its color grade), as pixels for the scopes. */
function stagePixels(box: HTMLElement | null, work: HTMLCanvasElement) {
  if (!box) return null
  const layers = [...box.querySelectorAll<HTMLElement>('[data-clip-layer]')].filter((l) => l.style.visibility !== 'hidden')
    .sort((a, b) => (+b.style.zIndex || 0) - (+a.style.zIndex || 0))
  for (const l of layers) {
    const cv = l.querySelector<HTMLCanvasElement>('canvas[data-gfx], canvas[data-grade]')  // the graded picture, when there is a grade
    const v = [...l.querySelectorAll('video')].find((x) => x.style.display !== 'none' && x.readyState >= 2 && !x.style.filter.includes('blur'))
    const im = [...l.querySelectorAll('img')].find((x) => x.complete && x.naturalWidth && !x.style.filter.includes('blur'))  // not the blurred backdrop
    const src: CanvasImageSource | null = cv && cv.width > 1 ? cv : v || (im && im.complete && im.naturalWidth ? im : null)
    if (!src) continue
    const sw = src instanceof HTMLVideoElement ? src.videoWidth : src instanceof HTMLImageElement ? src.naturalWidth : (src as HTMLCanvasElement).width
    const sh = src instanceof HTMLVideoElement ? src.videoHeight : src instanceof HTMLImageElement ? src.naturalHeight : (src as HTMLCanvasElement).height
    if (!sw || !sh) continue
    const k = Math.min(1, 240 / Math.max(sw, sh)), w = Math.max(1, Math.round(sw * k)), h = Math.max(1, Math.round(sh * k))
    work.width = w; work.height = h
    const g = work.getContext('2d', { willReadFrequently: true })!
    g.drawImage(src, 0, 0, w, h)
    return { px: g.getImageData(0, 0, w, h).data, w, h }
  }
  return null
}
function Scopes({ box, t, playing }: { box: React.RefObject<HTMLElement | null>; t: number; playing: boolean }) {
  const [kind, setKind] = useState<ScopeKind>(() => (localStorage.getItem('nle.scope') as ScopeKind) || 'wave')
  const [msg, setMsg] = useState('')
  const cv = useRef<HTMLCanvasElement>(null), work = useRef<HTMLCanvasElement | null>(null)
  const draw = useCallback(() => {
    const c = cv.current; if (!c) return
    work.current = work.current || document.createElement('canvas')
    let got: ReturnType<typeof stagePixels> = null
    try { got = stagePixels(box.current, work.current) } catch { setMsg('This picture cannot be read.'); return }
    const W = c.width, H = c.height, g = c.getContext('2d')!
    if (!got) { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); setMsg('No picture at the playhead.'); return }
    setMsg('')
    const out = g.createImageData(W, H)
    renderScope(got.px, got.w, got.h, kind, out)
    g.putImageData(out, 0, 0)
    // graticule
    g.strokeStyle = 'rgba(255,255,255,.18)'; g.fillStyle = 'rgba(255,255,255,.45)'; g.font = '9px ui-monospace, monospace'; g.lineWidth = 1
    if (kind === 'wave' || kind === 'parade') {
      for (const q of [0, 25, 50, 75, 100]) { const y = Math.round((H - 1) * (1 - q / 100)) + 0.5; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); g.fillText(String(q), 2, Math.min(H - 2, Math.max(9, y - 2))) }
      if (kind === 'parade') for (const x of [W / 3, (2 * W) / 3]) { g.beginPath(); g.moveTo(Math.round(x) + 0.5, 0); g.lineTo(Math.round(x) + 0.5, H); g.stroke() }
    } else if (kind === 'vector') {
      const R = Math.min(W, H) / 2 - 6, cx = (W - 1) / 2, cy = (H - 1) / 2
      g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.stroke()
      g.beginPath(); g.moveTo(cx - R, cy); g.lineTo(cx + R, cy); g.moveTo(cx, cy - R); g.lineTo(cx, cy + R); g.stroke()
      g.strokeStyle = 'rgba(255,190,140,.5)'; g.beginPath(); g.moveTo(cx, cy)  // skin tone line
      const sa = (123 * Math.PI) / 180; g.lineTo(cx + Math.cos(sa) * R, cy - Math.sin(sa) * R); g.stroke()
      g.strokeStyle = 'rgba(255,255,255,.45)'
      for (const [l, r, gg, b] of VEC_TARGETS) {
        const [d, a] = vecPoint(r, gg, b), x = cx + Math.cos((a * Math.PI) / 180) * d * R, y = cy - Math.sin((a * Math.PI) / 180) * d * R
        g.strokeRect(Math.round(x) - 4.5, Math.round(y) - 4.5, 9, 9); g.fillText(l, x + 6, y + 3)
      }
    }
  }, [box, kind])
  // while playing, about 8 times a second; when stopped, after each move of the playhead (and again once the frame has loaded)
  useEffect(() => {
    if (!playing) return
    const h = window.setInterval(draw, 125)
    return () => window.clearInterval(h)
  }, [playing, draw])
  useEffect(() => {
    if (playing) return
    draw(); const h = window.setTimeout(draw, 250), h2 = window.setTimeout(draw, 800)
    return () => { window.clearTimeout(h); window.clearTimeout(h2) }
  }, [t, playing, draw])
  const sq = kind === 'vector'
  return (
    <div className="w-[248px] shrink-0 border-l border-[var(--nle-line)] flex flex-col gap-1.5 p-2 overflow-y-auto scroll-thin">
      <div className="grid grid-cols-4 gap-0.5">{SCOPES.map(([k, l]) => (
        <button key={k} className="nle-seg !h-6 !text-[10px] !px-0" aria-pressed={kind === k} onClick={() => { localStorage.setItem('nle.scope', k); setKind(k) }}>{l}</button>))}</div>
      <canvas key={kind} ref={cv} width={sq ? 230 : 230} height={sq ? 230 : 150} className="w-full rounded bg-black" role="img"
        aria-label={`${SCOPES.find(([k]) => k === kind)?.[1]} of the picture at the playhead`} />
      <div className="text-[10px] text-[var(--nle-t3)] leading-snug">{msg || (kind === 'wave' ? 'Brightness across the picture, left to right. 0 is black, 100 is white; keep the picture between them.'
        : kind === 'parade' ? 'Red, green and blue side by side. Even tops on something white or grey mean neutral white balance.'
        : kind === 'vector' ? 'Color direction and strength. Grey sits in the middle; skin tones fall near the orange line; the boxes are 75% color.'
        : 'How many pixels at each level, dark on the left. A pile against either edge means lost detail.')}</div>
    </div>
  )
}

const pctOf = (d: number) => ((d + 48) / 48) * 100
function VuMeter({ on, flat }: { on: boolean; flat?: boolean }) {
  const bars = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)]
  const peaks = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)]
  const clip = useRef<HTMLDivElement>(null), lu = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    let raf = 0
    const buf = new Float32Array(1024), hold = [-60, -60], held = [0, 0]
    const level = (a: AnalyserNode | null) => {
      if (!a) return -60
      a.getFloatTimeDomainData(buf); let s = 0
      for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i]
      return 20 * Math.log10(Math.sqrt(s / buf.length) || 1e-6)
    }
    const pct = (d: number) => Math.max(0, Math.min(100, ((d + 48) / 48) * 100))
    const kb = new Float32Array(32768)
    const ms = (a: AnalyserNode) => {  // mean square of the last 400 ms
      a.getFloatTimeDomainData(kb); const n = Math.min(kb.length, Math.round((actx?.sampleRate || 48000) * 0.4)); let s = 0
      for (let i = kb.length - n; i < kb.length; i++) s += kb[i] * kb[i]
      return s / n
    }
    let lastL = 0
    const tick = (now: number) => {
      if (lu.current && now - lastL > 250) {
        lastL = now
        const m = on && loudL && loudR ? -0.691 + 10 * Math.log10(ms(loudL) + ms(loudR) || 1e-12) : -99
        lu.current.textContent = m > -60 ? m.toFixed(0) : '–'
        lu.current.style.color = m > -60 ? (m > -9 ? '#ef4444' : m >= -18 ? '#22c55e' : 'var(--nle-t2)') : 'var(--nle-t3)'
      }
      const ds = on ? [level(meterL), level(meterR)] : [-60, -60]
      ds.forEach((d, i) => {
        if (d >= hold[i]) { hold[i] = d; held[i] = now } else if (now - held[i] > 1500) hold[i] = Math.max(d, hold[i] - 0.5)
        if (bars[i].current) bars[i].current!.style.clipPath = flat ? `inset(0 ${100 - pct(d)}% 0 0)` : `inset(${100 - pct(d)}% 0 0 0)`
        if (peaks[i].current) { peaks[i].current!.style[flat ? 'left' : 'bottom'] = `${pct(hold[i])}%`; peaks[i].current!.style.opacity = hold[i] > -47 ? '1' : '0' }
      })
      if (clip.current) clip.current.style.opacity = Math.max(...hold) > -1 ? '1' : '0.15'
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [on])
  if (flat) return <div className="dv-vu" title="Audio level, left and right (dB)">{(['L', 'R'] as const).map((n, i) => [<span key={n}>{n}</span>, <div key={n + 1}><i ref={bars[i] as any} style={{ clipPath: 'inset(0 100% 0 0)' }} /><b ref={peaks[i] as any} style={{ opacity: 0 }} /></div>])}<p>{[-48, -36, -24, -12, -6, 0].map((d) => <span key={d} style={{ left: `${pctOf(d)}%` }}>{d}</span>)}</p></div>
  const bar = 'absolute inset-0 rounded-sm bg-[linear-gradient(to_top,#22c55e_0%,#22c55e_62%,#eab308_80%,#ef4444_100%)]'
  return (
    <div className="w-[72px] shrink-0 border-l border-[var(--nle-line)] flex flex-col py-2 pr-2 pl-1 gap-1" title="Audio level, left and right (dB). The thin line holds the last peak; the red dot lights when the sound clips.">
      <div className="flex justify-end pr-1"><div ref={clip} className="w-3 h-1.5 rounded-sm bg-rose-500" style={{ opacity: 0.15 }} /></div>
      <div className="flex-1 flex gap-1 min-h-0">
        <div className="relative w-7 text-[10px] tc text-[var(--nle-t2)] vu-t">{[0, -6, -12, -24, -36, -48].map((d) => (
          <span key={d} data-d={d} className="absolute right-0 -translate-y-1/2 leading-none" style={{ top: `${(-d / 48) * 100}%` }}>{d}</span>))}</div>
        {bars.map((ref, i) => (
          <div key={i} className="w-3 h-full rounded-sm bg-[color:#1a1d27] relative overflow-hidden">
            <div ref={ref} className={bar} style={{ clipPath: 'inset(100% 0 0 0)' }} />
            <div ref={peaks[i]} className="absolute inset-x-0 h-[2px] bg-white" style={{ opacity: 0 }} />
          </div>))}
      </div>
      <div className="flex gap-1 text-[10px] text-[var(--nle-t2)]"><span className="w-7 text-right">dB</span><span className="w-3 text-center">L</span><span className="w-3 text-center">R</span></div>
      <div className="text-[10px] text-center tc leading-tight" title="Loudness now (momentary, LUFS, over the last 0.4 s). Aim near −14 for YouTube and TikTok; green is −18 to −9.">
        <span ref={lu} className="font-semibold text-[12px]">–</span><br /><span className="text-[var(--nle-t3)]">LUFS</span></div>
    </div>
  )
}
/** Studio running on a phone without a PC: files stay on the phone, and tools with large AI models are marked. */
const phoneOnly = () => isStandaloneConn(useStore.getState().conn)
/** A screen for fingers: no double-clicks, no keys. `say` picks the right wording. */
const TOUCH = matchMedia('(hover: none) and (pointer: coarse)').matches
const say = (mouse: string, touch: string) => (TOUCH ? touch : mouse)
/** Where the work is done, in words. */
const here = () => (phoneOnly() ? 'this phone' : isNative ? 'your PC' : 'this PC')
/** Copies one file into Media, on the PC or in this phone's own storage. */
async function sendFile(f: Blob, name: string): Promise<{ media: Media & { id: string } }> {
  if (/\.(json|lottie)$/i.test(name)) { // a drawn animation becomes a see-through video
    if (phoneOnly()) throw new Error('Lottie animations need Fulato Studio on a PC.')
    const { lottieFrames } = await import('./studio/lottie'), r = await lottieFrames(f, name, () => {}), c = useStore.getState().conn!
    const res = await fetch(`${c.base}/api/video/studio/frames?fps=${r.fps}`, { method: 'POST', body: r.data, headers: { 'X-Token': c.token, 'X-Session': localStorage.getItem('session') || '', 'X-Filename': encodeURIComponent(name.replace(/\.\w+$/, '')) } }), q = await res.json()
    if (!res.ok) throw new Error(res.status === 404 ? 'Close Fulato Studio and open it again to use this tool.' : q.error || 'The animation could not be added'); return q
  }
  if (phoneOnly()) return (await import('./phoneStudioApi')).upload(f, name) as any
  const conn = useStore.getState().conn!
  const res = await fetch(`${conn.base}/api/video/studio/upload`, {
    method: 'POST', body: f,
    headers: { 'X-Token': conn.token, 'X-Session': localStorage.getItem('session') || '', 'X-Filename': encodeURIComponent(name) },
  })
  const r = await res.json()
  if (!res.ok) throw new Error(r.error || 'Upload failed')
  return r
}
/** The shape by name; a size of one's own gives its ratio, like 1:2 or 2.35:1. */
const aspectOf = (p: Project) => { const at = ASPECTS.find(([, w, h]) => w === p.w && h === p.h)?.[0]; if (at) return at; let a = p.w, b = p.h; while (b) [a, b] = [b, a % b]; return p.w / a <= 32 && p.h / a <= 32 ? `${p.w / a}:${p.h / a}` : p.w > p.h ? `${(p.w / p.h).toFixed(2)}:1` : `1:${(p.h / p.w).toFixed(2)}` }
const file = (mid: string) => mediaUrl(`/api/video/studio/media/${mid}/file`)
/** proxies: the small editing copy of a big video is shown while editing (export always uses the original) */
const isBig = (m: Media) => Math.max(m.w || 0, m.h || 0) > 1920
const PROXY = { on: localStorage.getItem('nle.proxy') !== '0', ready: new Set<string>(), fix: new Set<string>() }
const pic = (mid: string) => ((PROXY.on || PROXY.fix.has(mid)) && PROXY.ready.has(mid) ? mediaUrl(`/api/video/studio/media/${mid}/proxy`) : file(mid))
const thumb = (mid: string) => mediaUrl(`/api/video/studio/media/${mid}/thumb`)
const cleanUrl = (mid: string) => mediaUrl(`/api/video/studio/media/${mid}/clean`)
const hasVoice = (v?: Voice) => !!(v && (v.fx || v.ch || v.loud || v.eq?.some((g) => g) || v.comp || v.rev || v.echo || v.lim || v.vclean))
const mixQs = (v?: Voice) => (v?.eq?.some((g) => g) ? `&eq=${v.eq.join(',')}` : '') + (v?.comp ? `&comp=${v.comp}` : '') + (v?.rev ? `&rev=${v.rev}` : '')
  + (v?.echo ? `&echo=${v.echo}` : '') + (v?.lim ? '&lim=1' : '') + (v?.vclean ? '&vclean=1' : '')
const soundUrl = (mid: string, denoise?: boolean, v?: Voice, lut0?: Lut) => { const lut = lut0?.id ? lut0 : undefined; return !hasVoice(v) && !lut ? (denoise ? cleanUrl(mid) : pic(mid))
  : mediaUrl(`/api/video/studio/media/${mid}/voice?fx=${v?.fx || ''}&ch=${v?.ch || ''}&loud=${v?.loud ? 1 : 0}&clean=${denoise ? 1 : 0}${mixQs(v)}${lut ? `&lut=${lut.id}&lamt=${lut.amt}` : ''}`) }
const keyedUrl = (mid: string, color: string, s: number) => mediaUrl(`/api/video/studio/media/${mid}/keyed?color=${encodeURIComponent(color)}&strength=${s}`)

const overlapOf = (clips: Clip[], i: number) => (i > 0 && clips[i].trans && OVERLAP.includes(clips[i].trans!.kind) ? clips[i].trans!.dur : 0)
function starts(p: Project) {
  let t = 0
  return p.clips.map((c, i) => { t -= overlapOf(p.clips, i); const s = t; t += clipLen(c); return s })
}
const mainEnd = (p: Project) => { const st = starts(p); return p.clips.length ? st[st.length - 1] + clipLen(p.clips[p.clips.length - 1]) : 0 }
/** Where the last picture, text or overlay ends. What comes after it is black, with sound only. */
export const seenEnd = (p: Project) => Math.max(mainEnd(p), ...p.texts.map((t) => t.start + t.dur), ...(p.overlays || []).map((o) => o.start + o.dur), 0)
function total(p: Project) {
  return Math.max(mainEnd(p), ...p.texts.map((t) => t.start + t.dur), ...p.audio.map((a) => a.start + a.out - a.in),
    ...(p.overlays || []).map((o) => o.start + o.dur), 0)
}
/** Where a moment of the old timeline lands after the clips changed (trim, speed, split, reorder, delete),
 *  so captions and titles stay on the words and pictures they belong to. */
function retime(t: number, a: Project, b: Project) {
  const as = starts(a), bs = starts(b), aEnd = mainEnd(a), bEnd = mainEnd(b)
  if (t >= aEnd) return t + bEnd - aEnd
  const i = a.clips.findIndex((c, k) => t >= as[k] && t < as[k] + clipLen(c))
  if (i < 0) return t
  const c = a.clips[i], s = c.in + (t - as[i]) * c.speed
  const inside = (n: Clip) => n.media === c.media && s >= n.in && s < n.out
  let j = b.clips.findIndex((n) => n.id === c.id && inside(n))
  if (j < 0) j = b.clips.findIndex(inside)
  if (j >= 0) { const n = b.clips[j]; return bs[j] + (s - n.in) / n.speed }
  j = b.clips.findIndex((n) => n.id === c.id && n.media !== c.media); if (j >= 0) return bs[j] + (t - as[i]) * clipLen(b.clips[j]) / Math.max(0.01, clipLen(c))  // the same clip with a new file, such as after an AI tool
  if (Math.abs(aEnd - bEnd) < 0.002) return t  // a slip, a roll or another angle: nothing moved
  j = b.clips.findIndex((n) => n.id === c.id && s < n.in); if (j >= 0) return bs[j]  // only its beginning is gone: go to where it begins now
  for (let k = i + 1; k < a.clips.length; k++) { const q = b.clips.findIndex((n) => n.id === a.clips[k].id); if (q >= 0) return bs[q] }
  return bEnd
}
function followClips(before: Project, next: Project): Project {
  if (before.clips === next.clips) return next
  return {
    ...next, texts: next.texts.flatMap((x) => {
      const s = retime(x.start, before, next), e = retime(x.start + x.dur, before, next)
      if (e - s < 0.05 && x.dur > 0.2) return []  // its part of the video was deleted
      return [{ ...x, start: Math.max(0, +s.toFixed(3)), dur: Math.max(0.2, +(e - s).toFixed(3)) }]
    }),
    overlays: (next.overlays || []).map((o) => {
      const s = retime(o.start, before, next)
      return { ...o, start: Math.max(0, +s.toFixed(3)) }
    }),
    audio: followLinks(before, next),
  }
}
/** Sounds linked with a clip move with it. */
function followLinks(a: Project, b: Project): Aud[] {
  const as = starts(a), bs = starts(b), d = new Map<string, number>()
  b.clips.forEach((c, k) => { if (!c.lk) return; const i = a.clips.findIndex((y) => y.id === c.id); if (i >= 0 && !d.has(c.lk)) d.set(c.lk, bs[k] - as[i]) })
  if (![...d.values()].some((v) => Math.abs(v) > 0.001)) return b.audio
  return b.audio.map((x) => { const v = x.lk ? d.get(x.lk) : 0, was = a.audio.find((y) => y.id === x.id); return v && was && was.start === x.start ? { ...x, start: Math.max(0, +(x.start + v).toFixed(3)) } : x })
}

// ── text motion: in / out / loop from fulato_studio/motion.json (the export runs the same values) ──
type MState = { o?: number; x?: number; y?: number; s?: number; sx?: number; sy?: number; r?: number; rx?: number; ry?: number; sk?: number; b?: number; br?: number; clip?: number[] }
type MDef = { name: string; d: number; ease: string; from?: MState; to?: MState; yoyo?: boolean; cat?: string }
const MOTION = MOTION_DATA as unknown as { in: Record<string, MDef>; out: Record<string, MDef>; loop: Record<string, MDef> }
const IN_KEYS = Object.keys(MOTION.in), OUT_KEYS = Object.keys(MOTION.out), LOOP_KEYS = Object.keys(MOTION.loop)
const COMBO = (MOTION_DATA as any).combo as Record<string, { name: string; in: string; out: string; loop?: string }>
const MO_CATS = (MOTION_DATA as any)._cats as [string, string][]
/** Category pills over a motion grid (In / Out). */
function MoCats({ kind, cat, set }: { kind: 'in' | 'out'; cat: string; set: (c: string) => void }) {
  const used = MO_CATS.filter(([k]) => Object.values(MOTION[kind]).some((d) => d.cat === k))
  return <div className="nle-pills" role="tablist" aria-label="Animation type">{[['all', 'All'] as [string, string], ...used].map(([k, l]) => (
    <button key={k} role="tab" aria-selected={cat === k} aria-pressed={cat === k} onClick={() => set(k)}>{l}</button>))}</div>
}
const inCat = (kind: string, cat: string) => (k: string) => cat === 'all' || k === 'none' || (kind !== 'in' && kind !== 'out') || MOTION[kind as 'in'][k]?.cat === cat
// ── text effect styles: fulato_studio/textfx.json (export: studio._tfx_css) ──
type TfxDef = { name: string; cat: string; css: Record<string, string> }
const TFX_ALL = TEXTFX_DATA as unknown as Record<string, any>
const TFX: Record<string, TfxDef> = Object.fromEntries(Object.entries(TFX_ALL).filter(([k]) => !k.startsWith('_')))
const TFX_CATS = TFX_ALL._cats as [string, string][]
/** A gradient fill cut to the letters must sit on each letter once the text is split (letters, words, arc). */
const cssOf = (x: Txt) => x.css || (x.tfx ? TFX[x.tfx]?.css : undefined)
const tfxFill = (x: Txt) => cssOf(x)?.['background-clip'] === 'text' && (x.anim === 'letters' || x.anim === 'words' || !!x.arc)
const tfxLetter = (x: Txt): React.CSSProperties => (tfxFill(x) ? { ...cssStyle(cssOf(x), x.color), padding: undefined, filter: undefined } : {})
/** The soft shadow of a text effect, for the still box around the text: a movement writes its own filter on the text itself (studio._tfx_shadow). */
const tfxShadow = (x: Txt, sc: number) => cssOf(x)?.filter?.split('$c').join(x.color).replace(/(-?[\d.]+)em/g, (_, n) => `${+(+n * x.size * sc).toFixed(2)}px`) || undefined
/** How many pictures a CSS background has: the commas that are not inside brackets. */
const layersOf = (bg: string) => { let d = 0, n = 1; for (const c of bg) { if (c === '(') d++; else if (c === ')') d--; else if (c === ',' && !d) n++ } return n }
const tfxStyle = (k: string | undefined, color: string) => cssStyle(k ? TFX[k]?.css : undefined, color)
function cssStyle(css: Record<string, string> | undefined, color: string): React.CSSProperties {
  if (!css) return {}
  if (css['background-clip'] === 'text' && !css['-webkit-background-clip']) css = { ...css, '-webkit-background-clip': 'text', ...(css.color ? {} : { color: 'transparent' }) }  // studio._tstyle does the same
  const o: Record<string, string> = {}
  for (const [p, v] of Object.entries(css)) {
    const name = p.startsWith('-webkit-') ? 'Webkit' + p.slice(7).replace(/-(\w)/g, (_, c) => c.toUpperCase()) : p.replace(/-(\w)/g, (_, c) => c.toUpperCase())
    o[name] = v.split('$c').join(color)
    if (p.endsWith('background-clip')) o[name] = Array(layersOf(css.background || '')).fill(v).join(',')  // said for every layer: a copied style keeps it that way
  }
  return o as React.CSSProperties
}
/** The text's style as code: change any value, or start from the effect it wears. An AI app writes its own styles here too. */
function OwnStyle({ x, set }: { x: Txt; set: (css: Record<string, string> | undefined) => void }) {
  const text = (c?: Record<string, string>) => Object.entries(c || {}).filter(([k]) => k !== '-webkit-background-clip').map(([k, v]) => `${k}: ${v};`).join('\n')
  const now = text(cssOf(x)), [v, setV] = useState(now), [open, setOpen] = useState(!!x.css)
  useEffect(() => { setV(now); if (x.css) setOpen(true) }, [now])
  const read = () => {
    const css: Record<string, string> = {}
    for (const l of v.split(/[;\n]+/)) { const i = l.indexOf(':'); if (i > 0 && l.slice(i + 1).trim()) css[l.slice(0, i).trim().toLowerCase()] = l.slice(i + 1).trim() }
    if (text(css) !== now) set(Object.keys(css).length ? css : undefined)
  }
  return <details open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
    <summary className="text-[12px] cursor-pointer">Own style{x.css ? ' (in use)' : ''}</summary>
    <textarea aria-label="Own style" className="field font-mono text-[12px] mt-1.5" style={{ height: 132, resize: 'vertical', lineHeight: 1.5 }} spellCheck={false} value={v} placeholder={'color: #ffffff;\ntext-shadow: 0 .05em .2em #000;'} onChange={(e) => setV(e.target.value)} onBlur={read} />
    <div className="text-[11px] text-[var(--nle-t3)]">Color, shadow, background, border, outline and letter spacing, as CSS. Sizes in em grow with the text; $c is the text color.</div>
  </details>
}
const clipMo = (c: Clip) => ({ anim: c.ca?.in || 'none', out: c.ca?.out || 'none', loop: c.ca?.loop, lo: c.ca?.lo, li: c.li })
const easeCache: Record<string, (t: number) => number> = {}
/** Eases by name (power1-4, sine, expo, back, elastic, bounce; in / out / inOut). */
function easeOf(n: string): (t: number) => number {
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
const REST: Required<MState> = { o: 1, x: 0, y: 0, s: 1, sx: 1, sy: 1, r: 0, rx: 0, ry: 0, sk: 0, b: 0, br: 1, clip: [0, 0, 0, 0] }
const MULT = new Set(['o', 's', 'sx', 'sy', 'br'])
/** Move `cur` toward state `st` by k (0 = rest, 1 = st). */
function push(cur: Required<MState>, st: MState | undefined, k: number) {
  for (const [key, v] of Object.entries(st || {})) {
    if (key === 'clip') { cur.clip = cur.clip.map((c, i) => Math.max(c, (v as number[])[i] * k)); continue }
    const r = (REST as any)[key] as number, val = r + ((v as number) - r) * k
    if (MULT.has(key)) (cur as any)[key] *= val; else (cur as any)[key] += val - r
  }
}
function stateCss(c: Required<MState>, sc: number): React.CSSProperties {
  const tr = `${c.rx || c.ry ? `perspective(${Math.max(90, 600 * sc)}px) ` : ''}translate(${c.x * sc}px,${c.y * sc}px) rotate(${c.r}deg)${c.ry ? ` rotateY(${c.ry}deg)` : ''}${c.rx ? ` rotateX(${c.rx}deg)` : ''}${c.sk ? ` skewX(${c.sk}deg)` : ''} scale(${c.s * c.sx},${c.s * c.sy})`
  return { opacity: Math.max(0, Math.min(1, c.o)), transform: tr, filter: [c.b > 0.05 ? `blur(${c.b * sc}px)` : '', Math.abs(c.br - 1) > 0.005 ? `brightness(${c.br})` : ''].filter(Boolean).join(' ') || undefined, clipPath: c.clip.some(Boolean) ? `inset(${c.clip.map((v) => `${v}%`).join(' ')})` : undefined }
}
/** In and out on the outer box, loop on the inner one: the same split as the export (#t{i}i / #t{i}l). */
function motionStyle(m: { anim: string; out?: string; loop?: string; lo?: number; li?: number }, local: number, dur: number, sc = 1): { outer: React.CSSProperties; inner: React.CSSProperties } {
  const outer = { ...REST, clip: [0, 0, 0, 0] }, inner = { ...REST, clip: [0, 0, 0, 0] }
  const a = MOTION.in[m.anim]
  if (a) push(outer, a.from, 1 - easeOf(a.ease)(Math.min(1, Math.max(0, local / a.d))))
  const ok = m.out || (m.anim !== 'none' ? 'fade' : 'none'), o = MOTION.out[ok]
  if (o && dur + (m.li || 0) > 0.8) push(outer, o.to, easeOf(o.ease)(Math.min(1, Math.max(0, (local - (dur - o.d - 0.02)) / o.d))))
  const l = m.loop ? MOTION.loop[m.loop] : undefined, s0 = a && m.anim !== 'words' ? a.d : 0
  if (l && local > s0) push(inner, l.to, loopK(l.d, l.ease, !!l.yoyo, local - s0, dur - s0, m.lo))
  return { outer: stateCss(outer, sc), inner: l ? stateCss(inner, sc) : {} }
}
// ── picture effects from fulato_studio/effects.json (the export draws the same: studio._efx_html) ──
type Efx = { id: string; amt: number }
type EfxLoop = { d: number; ease: string; yoyo?: boolean; at?: 'in' | 'out' }
type EfxOv = { bg: string; o?: number; size?: string; blend?: string; bf?: string; mask?: string; loop?: EfxLoop & { o?: number[]; bgp?: string[] } }
type EfxDef = { name: string; cat: string; f?: [string, number, number][]; fs?: string; body?: boolean; svg?: string; ov?: EfxOv[]; loop?: EfxLoop & { to: MState } }
const EFX_ALL = EFX_DATA as unknown as Record<string, any>
const EFX: Record<string, EfxDef> = Object.fromEntries(Object.entries(EFX_ALL).filter(([k]) => !k.startsWith('_')))
const EFX_CATS: [string, string][] = [['intro', 'Intro'], ['outro', 'Outro'], ['party', 'Party'], ['body', 'Body'], ['glitch', 'Glitch'], ['light', 'Light'], ['retro', 'Retro'], ['distort', 'Distortion'], ['decor', 'Decor'], ['art', 'Art'], ['weather', 'Weather'], ['color', 'Color']]
const pxs = (t: string, sc: number) => t.replace(/\{(-?[\d.]+)\}/g, (_, n) => `${+(+n * sc).toFixed(2)}px`)
let fxSvgDone = false
function ensureFxSvg() {
  if (fxSvgDone || typeof document === 'undefined') return
  fxSvgDone = true
  const d = document.createElement('div'); d.setAttribute('aria-hidden', 'true'); d.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden'
  d.innerHTML = `<svg width="0" height="0"><defs>${EFX_ALL._svg}</defs></svg>`; document.body.appendChild(d)
}
/** Where a repeating move is at `local` seconds. It goes on until the clip ends (studio._loop does the same in the export). */
function loopK(d: number, ease: string, yoyo: boolean, local: number, dur: number, gone = 0) {
  const u = (Math.min(local, dur) + gone) / d; if (local < 0 || u < 0) return 0
  const it = Math.floor(u), fr = u - it, e = easeOf(ease)
  return yoyo && it % 2 === 1 ? e(1 - fr) : e(fr)
}
/** Where an effect's move is: repeating, or once at the clip's start (at: in) or end (at: out), 0..1. */
function efxK(lp: EfxLoop, local: number, dur: number, gone = 0, head = 0, rest = 0) {
  if (!lp.at) return loopK(lp.d, lp.ease, lp.yoyo !== false, local, dur, gone)
  const d = Math.min(lp.d, dur + (lp.at === 'in' ? head + rest : 0)), u = lp.at === 'in' ? (local + head) / d : (local - (dur - d)) / d
  return easeOf(lp.ease)(Math.max(0, Math.min(1, u)))
}
const ONE_KEYS = ['s', 'sx', 'sy']
const lerpNums = (a: string, b: string, k: number) => { const A = a.match(/-?[\d.]+/g) || [], B = b.match(/-?[\d.]+/g) || []; let i = 0; return a.replace(/-?[\d.]+/g, () => { const v = +A[i] + ((+B[i] || 0) - +A[i]) * k; i++; return String(+v.toFixed(2)) }) }
function efxFilter(e: EfxDef, a: number, sc: number) {
  const f = (e.f || []).map(([fn, base, per]) => `${fn}(${+(base + per * a).toFixed(3)}${fn === 'blur' ? 'px' : fn === 'hue-rotate' ? 'deg' : ''})`)
  if (e.fs) f.push(pxs(e.fs, sc * (0.4 + 0.6 * a)))
  if (e.svg) f.push(`url(#${e.svg})`)
  return f.join(' ') || undefined
}
/** A clip's effects around its picture: one box per effect (filter + move), layers on top inside. */
function EfxLayers({ efx, local, dur, gone, head, rest, sc, children }: { efx?: Efx[]; local: number; dur: number; gone?: number; head?: number; rest?: number; sc: number; children: React.ReactNode }) {
  if (!efx?.length) return <>{children}</>
  ensureFxSvg()
  const ovs = efx.flatMap((x) => {
    const e = EFX[x.id]; if (!e) return []
    return (e.ov || []).map((o, j) => {
      const lp = o.loop, k = lp ? efxK(lp, local, dur, gone, head, rest) : 0
      const base = (o.o ?? 1) * x.amt
      const st: React.CSSProperties = { background: pxs(o.bg, sc), opacity: lp?.o ? base * (lp.o[0] + (lp.o[1] - lp.o[0]) * k) : base, ...(o.size ? { backgroundSize: pxs(o.size, sc) } : {}),
        mixBlendMode: (o.blend as any) || undefined, backdropFilter: o.bf ? pxs(o.bf, sc) : undefined, WebkitBackdropFilter: o.bf ? pxs(o.bf, sc) : undefined,
        maskImage: o.mask && pxs(o.mask, sc), WebkitMaskImage: o.mask && pxs(o.mask, sc) }
      if (lp?.bgp) st.backgroundPosition = lerpNums(pxs(lp.bgp[0], sc), pxs(lp.bgp[1], sc), k)
      return <div key={`${x.id}-${j}`} aria-hidden className="absolute inset-0 pointer-events-none" style={st} />
    })
  })
  let node: React.ReactNode = <>{children}{ovs}</>
  for (const x of [...efx].reverse()) {
    const e = EFX[x.id]; if (!e) continue
    let transform: string | undefined
    if (e.loop?.to) {
      const cur = { ...REST, clip: [0, 0, 0, 0] }, to: MState = {}
      for (const [k, v] of Object.entries(e.loop.to)) (to as any)[k] = ONE_KEYS.includes(k) ? 1 + ((v as number) - 1) * x.amt : (v as number) * x.amt
      const k = efxK(e.loop, local, dur, gone, head, rest)
      push(cur, to, e.loop.at === 'in' ? 1 - k : k); transform = stateCss(cur, sc).transform as string
    }
    node = <div className="absolute inset-0" style={{ filter: efxFilter(e, x.amt, sc), transform }}>{node}</div>
  }
  return <>{node}</>
}
/** A person shape (original art) for body effect tiles: they follow the outline of a cut-out person. */
const BODY_ART = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g fill="#d9c2ad"><circle cx="50" cy="34" r="13"/><path d="M24 100c0-22 11-40 26-40s26 18 26 40z" fill="#4f7cff"/></g></svg>')
/** One shared clock for the library tiles that are on screen: every preview plays all the time (no pointing needed), ~30 frames a second. */
const clockSubs = new Set<(t: number) => void>()
let clockRaf = 0, clockLast = 0
function clockTick(now: number) {
  if (now - clockLast >= 33) { clockLast = now; clockSubs.forEach((f) => f(now / 1000)) }
  clockRaf = clockSubs.size ? requestAnimationFrame(clockTick) : 0
}
function useTileClock<T extends Element>(on = true): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null), [t, setT] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!on || !el) return
    const f = (v: number) => setT(v)
    const io = new IntersectionObserver(([en]) => {
      if (en.isIntersecting) { clockSubs.add(f); if (!clockRaf) clockRaf = requestAnimationFrame(clockTick) } else clockSubs.delete(f)
    })
    io.observe(el)
    return () => { io.disconnect(); clockSubs.delete(f) }
  }, [on])
  return [ref, t]
}
function FxArt({ mid, id }: { mid?: string; id: string }) {
  const src = usePicSrc()(mid), e = EFX[id]
  const at = [e?.loop, ...(e?.ov || []).map((o) => o.loop)].find((l) => l?.at)?.at
  const body = !!e?.body
  const moves = !!(e?.loop || e?.ov?.some((o) => o.loop))
  const [box, now] = useTileClock<HTMLSpanElement>(moves)
  const local = !moves ? 0.35 : at === 'out' ? 28 + (now % 2.4) : at === 'in' ? now % 2.4 : now % 30
  return <span ref={box} className="nle-pic" style={body ? { background: '#1b2030' } : undefined}>{src || body ? <EfxLayers efx={[{ id, amt: 0.85 }]} local={local} dur={30} sc={0.3}><img src={body ? BODY_ART : src} alt="" loading="lazy" style={body ? { objectFit: 'contain', padding: '14% 18% 0' } : undefined} /></EfxLayers> : <i className="nle-pic-ph" />}</span>
}

/** Letters as people read them: a Bengali or Hindi letter keeps its vowel signs and joined letters (the export: studio._letters). */
const segments = 'Segmenter' in Intl ? new (Intl as any).Segmenter(undefined, { granularity: 'grapheme' }) : null
/** Arabic, Urdu, Persian and other joined writing: a letter taken alone loses its shape, so such a word stays in one piece. */
const JOINED = /^[\u0600-\u07bf\u07c0-\u07ff\u0840-\u08ff\u1800-\u18af\ufb50-\ufdff\ufe70-\ufefc]/
const graphemes = (s: string): string[] => (segments ? Array.from(segments.segment(s), (g: any) => g.segment as string) : [...s])
  .reduce((out: string[], g) => { if (out.length && JOINED.test(g) && JOINED.test(out[out.length - 1])) out[out.length - 1] += g; else out.push(g); return out }, [])
let measureCv: CanvasRenderingContext2D | null = null
/** Each letter's move and turn for text bent along an arc, at font size `size` (the export: studio._ARC_JS). */
function arcLayout(chars: string[], font: string, size: number, bend: number): [number, number, number][] {
  measureCv = measureCv || document.createElement('canvas').getContext('2d')
  if (!measureCv || !bend) return chars.map(() => [0, 0, 0])
  measureCv.font = `800 ${size}px ${font}`
  const w = chars.map((c) => measureCv!.measureText(c).width), L = w.reduce((a, v) => a + v, 0), T = Math.abs(bend) * Math.PI * 1.5, R = L / T, g = bend > 0 ? 1 : -1
  if (!(L > 0)) return chars.map(() => [0, 0, 0])
  let x = 0
  return w.map((wi) => { const at = x + wi / 2 - L / 2, th = at / R; x += wi; return [R * Math.sin(th) - at, g * R * (1 - Math.cos(th)), (g * th * 180) / Math.PI] })
}
/** How each word comes in when captions go word by word (the export: studio.WORD_MOVES). */
const WORD_MOVES: Record<string, { d: number; ease: string; from: MState }> = {
  none: { d: 0, ease: 'none', from: {} }, pop: { d: 0.2, ease: 'back.out(2)', from: { o: 0, s: 0.6 } }, bounce: { d: 0.35, ease: 'bounce.out', from: { o: 0, y: -40 } },
  rise: { d: 0.25, ease: 'power3.out', from: { o: 0, y: 30 } }, fade: { d: 0.2, ease: 'power1.out', from: { o: 0 } }, slam: { d: 0.2, ease: 'power4.out', from: { o: 0, s: 2.2 } },
}
/** In and out of a picture or sticker on top (the export uses the same values). */
const ovlStyle = (o: Ovl, t: number, sc = 1): React.CSSProperties => motionStyle({ anim: o.anim === 'words' ? 'pop' : o.anim, out: o.out, li: o.li }, t - o.start, o.dur, sc).outer

// ── editor ───────────────────────────────────────────────────────────────────
/** What the menus hide on each page (L left, R right, B bottom, T timeline, K its toolbar, V meters), and the page bar. */
type Hides = Partial<Record<Mode, Partial<Record<'L' | 'R' | 'B' | 'T' | 'K' | 'V' | 'MX' | 'DV', boolean>>>> & { bar?: { on: boolean } }
const stored = <T,>(k: string, d: T): T => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v && typeof v === 'object' ? { ...d, ...v } : d } catch { return d } }
export default function Editor({ pid, onClose, onHome, onOpen, startTab = 'media' }: { pid: string; onClose: () => void; onHome?: () => void; onOpen?: (id: string) => void; startTab?: LTab }) {
  const [p, setP] = useState<Project | null>(null)
  const [media, setMedia] = useState<Record<string, Media>>({})
  const [proxyOn, setProxyOn] = useState(PROXY.on)
  PROXY.on = proxyOn; useEffect(() => { void loadFonts() }, [])
  PROXY.ready = useMemo(() => new Set(Object.entries(media).filter(([, m]) => m.proxy === 'ready').map(([k]) => k)), [media])
  PROXY.fix = useMemo(() => new Set(Object.entries(media).filter(([, m]) => (m.cv && !isBig(m)) || (m as any).hdr).map(([k]) => k)), [media])  // the same video with its missing color tags: always shown, else the browser guesses the colors
  const proxyMaking = Object.values(media).some((m) => m.proxy === 'making')
  const hasBig = Object.values(media).some((m) => !!m.proxy && isBig(m))
  const pf = usePrefs(); useLang(); useEffect(() => { if (actx) toSpeaker() }, [pf.spk])
  useEffect(() => { RAWS.clear(); for (const [k, m] of Object.entries(media)) if ((m as any).raw) RAWS.add(k) }, [media])
  const auto = pf.autoproxy !== false, noProxy = Object.entries(media).filter(([, m]) => m.proxy === 'none' && (proxyOn && auto || PROXY.fix.size && m.cv && !isBig(m))).map(([k]) => k).join(',')
  useEffect(() => {  // big videos added before proxies existed: make theirs now
    if (!noProxy) return
    noProxy.split(',').forEach((k) => post(`/api/video/studio/media/${k}/proxy?fmt=${pRef.current ? setOf(pRef.current).opt : '720'}`, {}).then((r) => setMedia((x) => ({ ...x, [k]: { ...x[k], proxy: r.proxy } }))).catch(() => {}))
  }, [noProxy])
  useEffect(() => {  // proxies being made: ask every few seconds until they are ready
    if (!proxyMaking) return
    const id = setInterval(() => { api(`/api/video/studio/projects/${pid}`).then((r) => setMedia((x) => ({ ...x, ...r.media }))).catch(() => {}) }, 4000)
    return () => clearInterval(id)
  }, [proxyMaking, pid])
  const [sel, setSelRaw] = useState<Sel>(null)
  /** more than one chosen item: hold Ctrl or Shift and click, or draw a box on the timeline */
  const [multi, setMulti] = useState<string[]>([])
  const setSel = useCallback((s: Sel) => { setSelRaw(s); setMulti((m) => (s && s.kind !== 'trans' && m.includes(s.id) ? m : m.length ? [] : m)) }, [])
  const [vw, setVwRaw] = useState<Vw>(() => stored('fulato.vw', VW0)), setVw = (v: Vw) => { setVwRaw(v); localStorage.setItem('fulato.vw', JSON.stringify(v)) }
  const [hides, setHidesRaw] = useState<Hides>(() => stored('fulato.hides', {})), setHides = (v: Hides) => { setHidesRaw(v); localStorage.setItem('fulato.hides', JSON.stringify(v)) }
  const [big, setBig] = useState<'' | 'enhanced' | 'cinema'>(''), [bypass, setBypass] = useState(false)
  const [burger, setBurger] = useState<HTMLElement | null>(null)
  /** playing one part: where it stops, and where the playhead goes then */
  const until = useRef<{ a: number; b: number; back?: number } | null>(null), vwRef = useRef(vw); vwRef.current = vw
  const [t, setT] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [zoom, setZoom] = useState(40)  // pixels per second
  const [saved, setSaved] = useState<'saved' | 'saving' | 'unsaved'>('saved')
  const past = useRef<Project[]>([]); const future = useRef<Project[]>([]), tree = useRef(new Tree()), mixFar = useFloats((s) => s.l.some((x) => x.k === 'mixer')), scopeFar = useFloats((s) => s.l.some((x) => x.k === 'scopes'))
  const tRef = useRef(0); const pRef = useRef<Project | null>(null)
  const saveTimer = useRef<any>(null), holdRef = useRef(() => {})
  /** the project as it was last read or saved here, and the last AI change that is in it */
  const sync = useRef<{ base: Project | null; at: number }>({ base: null, at: 0 }), aiRun = useRef<Promise<any>>(Promise.resolve()), aiFrom = useRef<Project | null>(null), undoRef = useRef(() => {}), playRef = useRef(false)
  const evt = useStore((s) => s.studioEvt)
  const [ai, setAi] = useState<AiState>(null)
  const [beats, setBeats] = useState<{ media: string; bpm: number; beats: number[] } | null>(null)
  const [exCard, setExCard] = useState(false)  // the result card: only for an export seen running here
  useEffect(() => { if (p?.export?.status === 'running') setExCard(true) }, [p?.export?.status])
  const [tool, setTool] = useState<ToolKind>('select')
  const [box, setBox] = useState(false)  // the window with every tool
  const [loop, setLoop] = useState(false)
  const loopRef = useRef(false); loopRef.current = loop
  /** J/K/L shuttle: playback speed and direction (1 = normal play; other speeds show frames without sound) */
  const [shuttle, setShuttle] = useState(1)
  const shuttleRef = useRef(1); shuttleRef.current = shuttle
  const [keysOpen, setKeysOpen] = useState(false)
  const [keyMap, setKeyMap] = useState<KeyMap>(loadKeys)
  const setTlHs = (h: number) => { setTlH(h); localStorage.setItem('fulato.tlH', String(h)) }
  const [grid, setGrid] = useState(false)
  const [compare, setCompare] = useState(false)
  const [tlH, setTlH] = useState(() => Math.max(200, Math.min(640, +(localStorage.getItem('fulato.tlH') || 300))))
  const resizeTl = (e: React.PointerEvent) => {
    e.preventDefault(); const y0 = e.clientY, h0 = tlV
    const mv = (ev: PointerEvent) => setTlH(Math.max(200, Math.min(Math.round(innerHeight * 0.65), h0 + (y0 - ev.clientY))))
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); setTlH((h) => { localStorage.setItem('fulato.tlH', String(h)); return h }) }
    addEventListener('pointermove', mv); addEventListener('pointerup', up)
  }
  const [pz, setPz] = useState<'fit' | number>('fit')
  const [snap, setSnap] = useState(true)
  const [posLock, setPosLock] = useState(false), posFrom = useRef<Project | null>(null)
  /** Dynamic trim: play from a cut, stop where the cut should be. */
  const [dyn, setDyn] = useState(false), dynAt = useRef<number | null>(null)
  // track lock / mute / hide are saved with the project; mute and hide also apply to the export
  const flags: Flags = { ...FLAGS0, ...(p?.tracks || {}) }
  const setFlags = (f: Flags) => { if (p) commit({ ...p, tracks: f }) }
  const [mode, setMode] = useState<Mode>('edit')
  useEffect(() => { if (p) setDesk(p.mix, [...p.clips, ...p.audio, ...p.overlays].map((x) => x.sfx), mode === 'audio') }, [p?.mix, p?.clips, p?.audio, p?.overlays, mode])
  const [pro, setPro0] = useState(isPro), creator = !pro
  const setPro = (v: boolean) => { keepPro(v); setPro0(v); setBig(''); setSheet(''); setMarkList(null); setBox(false); if (!v) { setMode('edit'); setTool('select') } }
  const [slot, setSlot] = useState<Record<string, HTMLElement | null>>({})
  const slotRef = useMemo(() => Object.fromEntries(['L', 'R', 'B', 'X', 'F', 'O', 'G', 'C', 'M', 'S'].map((k) => [k, (el: HTMLElement | null) => setSlot((x) => (x[k] === el ? x : { ...x, [k]: el }))])), [])
  const [pageH, setPageH] = useState<Record<string, number>>(() => { try { return JSON.parse(localStorage.getItem('fulato.pageH') || '{}') } catch { return {} } })
  const [vsub, setVsub] = useState<VSub>('basic')
  const [busy, setBusy] = useState('')
  useEffect(() => {  // a phone that turns its screen off stops the work
    if (!(busy || ai?.status === 'running') || !phoneOnly()) return
    let lock: any, over = false
    void (navigator as any).wakeLock?.request('screen').then((l: any) => { if (over) void l.release(); else lock = l }).catch(() => {})
    return () => { over = true; void lock?.release().catch(() => {}) }
  }, [!!busy, ai?.status])
  // a long job on the phone itself says how far it is
  useEffect(() => { const f = (e: Event) => setBusy((x) => (x ? (e as CustomEvent).detail : x)); window.addEventListener('nle-busy', f); return () => window.removeEventListener('nle-busy', f) }, [])
  const [scopes, setScopes] = useState(() => localStorage.getItem('nle.scopes') === '1')
  const [link, setLink] = useState(false)
  const [recOn, setRecOn] = useState(false), [arm, setArm] = useState<number | null>(null)  // arm: the sound track a recording goes to
  const recRef = useRef<{ r: MediaRecorder; chunks: Blob[]; at: number } | null>(null)
  const stageBox = useRef<HTMLElement>(null)
  const acts = useRef<{ trim?: (s: 'l' | 'r') => void }>({})
  const [ltab, setLtab] = useState<LTab>(startTab)
  const mob = useMq('(max-width: 899px)'), [winH, setWinH] = useState(innerHeight)
  useEffect(() => { const f = () => setWinH(innerHeight); addEventListener('resize', f); return () => removeEventListener('resize', f) }, [])
  const [sheet, setSheet] = useState<'' | 'left' | 'insp'>('')
  useEffect(() => { const f = () => { setLtab('cutout'); setSheet('left') }; window.addEventListener('nle-ai-open', f); return () => window.removeEventListener('nle-ai-open', f) }, [])
  const [peek, setPeek] = useState<Peek>(null)
  const [itab, setItab] = useState<ITab>('video'), [tryN, setTry] = useState(0), [count, setCount] = useState({ saves: 0, loads: 0 }), wrote = () => setCount((x) => ({ ...x, saves: x.saves + 1 }))
  pRef.current = p; playRef.current = playing
  FPS = p?.fps || 30; DROP = !!p && dropOf(p)

  useEffect(() => {
    api(`/api/video/studio/projects/${pid}`).then((r) => { const got = packRows({ ...r.project, overlays: r.project.overlays || [] }); sync.current = { base: got, at: r.project.ai_at || 0 }; if (!tryN) { tRef.current = headOf(pid, total(got)); setT(tRef.current) } setP(got); setMedia(r.media); setCount((x) => ({ ...x, loads: x.loads + 1 })); const n = [...usedIn(r.project)].filter((k) => r.media[k]?.lost).length; if (n) toast(`${n === 1 ? 'A file' : `${n} files`} of this project ${n === 1 ? 'is' : 'are'} missing. The Media page can find ${n === 1 ? 'it' : 'them'} again.`, false) }).catch(async (e) => {
      // a project with a password asks for it here
      if (/locked with a password/.test(String(e?.message))) { const { openLocked } = await import('./studio/prod/Key'); if (await openLocked(pid)) return setTry((x) => x + 1); return onClose() }
      err(e); onClose()
    })
  }, [pid, tryN])
  // the playhead stays where it was, also when the project is opened again
  useEffect(() => { if (playing || !pRef.current || insideOn) return; const id = setTimeout(() => keepHead(pid, tRef.current), 400); return () => clearTimeout(id) }, [t, playing, pid])
  useEffect(() => () => { if (pRef.current && !inside.current) keepHead(pid, tRef.current) }, [pid])
  useEffect(() => { if (evt && evt.project === pid) setP((x) => x && { ...x, export: evt.export }) }, [evt])
  // progress also by asking, while an export runs: live events go only to the project's owner and can drop with the connection
  const exportRuns = p?.export?.status === 'running'
  useEffect(() => {
    if (!exportRuns) return
    const id = setInterval(() => {
      api(`/api/video/studio/projects/${pid}`).then((r) => setP((x) => x && r.project?.export ? { ...x, export: r.project.export } : x)).catch(() => {})
    }, 3000)
    return () => clearInterval(id)
  }, [exportRuns, pid])

  /** Inside a compound clip: the timeline shows its own clips; the project around it is kept here. */
  const inside = useRef<{ outer: Project; id: string; orig: Clip[]; past: Project[]; future: Project[]; tree: Tree } | null>(null)
  const [insideOn, setInsideOn] = useState(false)
  /** What is saved: the project itself, or (inside a compound clip) the project with that clip's own clips put back. */
  const whole = (x: Project) => {
    const n = inside.current, q = n ? { ...n.outer, clips: n.outer.clips.map((y) => (y.id === n.id ? { ...y, sub: x.clips } : y)), prod: x.prod } : x
    return { ...q, aspect: aspectOf(q) }
  }
  /** Saves a version. When an AI app changed the project meanwhile, its change is taken in first, so neither side is lost. */
  const store = async (x: Project): Promise<any> => {
    for (let n = 0; ; n++) {
      try { const r = await post(`/api/video/studio/projects/${pid}`, { ...whole(x), seen: sync.current.at }); sync.current = { ...sync.current, base: x }; return r }
      catch (e: any) { if (n > 4 || !/changed by an AI app/i.test(String(e?.message))) throw e; x = await takeAi() }
    }
  }
  const takeAi = (): Promise<Project> => (aiRun.current = aiRun.current.catch(() => {}).then(async () => {
    const r = await api(`/api/video/studio/projects/${pid}`); await handsOff()
    const cur = pRef.current!, theirs: Project = packRows({ ...r.project, overlays: r.project.overlays || [] }), at = r.project.ai_at || 0, n = inside.current
    setMedia((x) => ({ ...x, ...r.media }))
    if (n) { n.past.push(n.outer); n.outer = theirs; sync.current = { ...sync.current, at }; return cur }  // inside a compound clip: the project around it is renewed
    const next = join(sync.current.base, cur, theirs)
    sync.current = { base: theirs, at }
    if (sameCut(cur, next)) return cur
    past.current.push(cur); if (past.current.length > 100) past.current.shift(); future.current = []; tree.current.add(cur, next); aiFrom.current = cur
    pRef.current = next; setP(next)
    if (next !== theirs) persist(next)
    return next
  }))
  useEffect(() => {
    const off = onLive((m) => {
      if (m.type !== 'studio_edit' || m.project !== pid || !pRef.current || (m.at || 0) <= sync.current.at) return
      void takeAi().then((x) => { if (m.by === 'You') return  // by hand, from a panel: the playhead stays where the person looks
        const ids = m.ids || []; glow(ids)
        const i = x.clips.findIndex((c) => ids.includes(c.id)), row: any = [...x.texts, ...x.overlays, ...x.audio, ...(x.adjust || [])].find((y) => ids.includes(y.id))
        if (!playRef.current && idleFor(6000) && ids.length) { tRef.current = Math.max(0, Math.min((i >= 0 ? starts(x)[i] : row?.start ?? tRef.current) + 0.05, total(x))); setT(tRef.current) } }).catch(() => {})
    })
    const back = () => { if (aiFrom.current && past.current.at(-1) === aiFrom.current) undoRef.current(); else toast('You changed something after that. Use Undo or the History menu to go back step by step.', false) }
    const hold = () => holdRef.current()  // an AI app starts to work: stop playing and keep what the person did last
    window.addEventListener('fulato-ai-undo', back); window.addEventListener('fulato-hold', hold); return () => { off(); window.removeEventListener('fulato-ai-undo', back); window.removeEventListener('fulato-hold', hold) }
  }, [pid])
  useSceneLinks(pid, p, (mid) => (media[mid]?.kind === 'video' ? media[mid].duration : 1e9))
  const persist = useCallback((next: Project) => {
    setSaved('unsaved')
    clearTimeout(saveTimer.current)
    if (pref('live') === false) return  // Preferences > Project Save and Load: only Save Project writes it
    saveTimer.current = setTimeout(async () => {
      setSaved('saving')
      try {
        const r = await store(next)
        setP((cur) => (cur ? { ...cur, export: r.project.export } : cur)); setSaved('saved'); wrote()
      } catch (e) { err(e); setSaved('unsaved') }
    }, 700)
  }, [pid])
  /** Every finished change goes through here: undo history + autosave. */
  const commit = useCallback((next: Project, before?: Project, force = false, placed = false) => {
    const prev = before || pRef.current
    // Picture Lock: clips and overlays keep their order and length, everything else stays free
    if (!force && prev?.prod?.lock && next.prod?.lock && (prev.clips !== next.clips || prev.overlays !== next.overlays) && timing(prev) !== timing(next)) { toast('The picture is locked, so cuts and lengths stay as they are. Unlock it in Production > Cut Stages and Versions.', false); pRef.current = prev; setP(prev); return }
    if (prev) { next = placeNew(prev, placed ? next : followClips(prev, next));  // placed: the caller has already moved titles and sounds
      past.current.push(prev); if (past.current.length > 100) past.current.shift(); saw(prev, next, tRef.current) }
    tree.current.add(prev, next)
    future.current = []
    setP(next); persist(next)
  }, [persist])
  const before0 = useRef<Project | null>(null)
  // Project Settings > Transcription: the words of new clips are found in the background, so subtitles come at once
  const heard = useRef(new Set<string>()), talk = p && setOf(p).trauto && !phoneOnly() ? [...new Set(p.clips.map((c) => c.media))].filter((k) => media[k]?.kind === 'video' && media[k].has_audio).join(',') : ''
  useEffect(() => { for (const k of talk ? talk.split(',') : []) if (!heard.current.has(k)) { heard.current.add(k); const s = setOf(pRef.current!); post(`/api/video/studio/media/${k}/words`, { lang: s.trlang, engine: s.treng }).catch(() => {}) } }, [talk])
  // the Deliver page's settings and presets are not steps of the edit: they stay as they are
  const withDlv = (x: Project): Project => ({ ...x, dlv: p?.dlv })
  const undo = () => { const q = past.current.pop(), x = q && withDlv(q); if (x && p) { future.current.push(p); tree.current.at(x); setP(x); persist(x) } }
  undoRef.current = undo
  const redo = () => { const q = future.current.pop(), x = q && withDlv(q); if (x && p) { past.current.push(p); tree.current.at(x); setP(x); persist(x) } }
  /** A change of the main track. In Track-Locked mode the rest keeps its time. */
  const hold = (next: Project, before?: Project) => { const from = before || pRef.current; if (vw.tl === 'lock' && from && from.clips !== next.clips) commit(holdTime(from, next, media), before, false, true); else commit(next, before) }

  const seek = (v: number) => { tRef.current = Math.max(0, Math.min(v, p ? total(p) : 0)); setT(tRef.current) }

  // split / delete / duplicate on the selection (or the clip under the playhead)
  const split = (s: Sel = sel, now = tRef.current) => {
    if (!p) return
    if (link) {  // track linkage: cut every track under the playhead
      const q = splitAll(p, now, media)
      if (q === p) return toast('Move the playhead inside a clip to split it.', false)
      return commit(q)
    }
    if (s?.kind === 'text') {
      const x = p.texts.find((y) => y.id === s.id); if (!x || now <= x.start + 0.1 || now >= x.start + x.dur - 0.1) return
      return commit({ ...p, texts: p.texts.flatMap((y) => y.id !== x.id ? [y] : [{ ...y, dur: now - y.start, ...cutAt(y, now - y.start, true) }, { ...y, id: uid(), start: now, dur: y.start + y.dur - now, ...cutAt(y, now - y.start, false) }]) })
    }
    if (s?.kind === 'audio') {
      const a = p.audio.find((y) => y.id === s.id); if (!a) return
      const cut = a.in + (now - a.start); if (cut <= a.in + 0.1 || cut >= a.out - 0.1) return
      return commit({ ...p, audio: p.audio.flatMap((y) => y.id !== a.id ? [y] : [{ ...y, out: cut, ...cutAt(y, cut - a.in, true) }, { ...y, id: uid(), start: now, in: cut, ...cutAt(y, cut - a.in, false) }]) })
    }
    if (s?.kind === 'adjust') {
      const j = (p.adjust || []).find((y) => y.id === s.id); if (!j || now <= j.start + 0.1 || now >= j.start + j.dur - 0.1) return
      return commit({ ...p, adjust: (p.adjust || []).flatMap((y) => y.id !== j.id ? [y] : [{ ...y, dur: now - j.start }, { ...y, id: uid(), start: now, dur: j.start + j.dur - now, ...cutAt(y as { gfx?: Graph; dur: number }, now - j.start, false) }]) })
    }
    if (s?.kind === 'overlay') {
      const o = p.overlays.find((y) => y.id === s.id); if (!o || now <= o.start + 0.1 || now >= o.start + o.dur - 0.1) return
      const isV = media[o.media]?.kind === 'video', d = now - o.start
      return commit({ ...p, overlays: p.overlays.flatMap((y) => y.id !== o.id ? [y] : [{ ...y, dur: d, ...cutAt(y, d, true) }, { ...y, id: uid(), start: now, dur: o.dur - d, in: isV ? o.in + d : o.in, ...cutAt(y, d, false) }]) })
    }
    const st = starts(p)
    const i = p.clips.findIndex((c, k) => now > st[k] + 0.05 && now < st[k] + clipLen(c) - 0.05)
    if (i < 0) return toast('Move the playhead inside a clip to split it.', false)
    const c = p.clips[i], local = now - st[i], cut = c.in + local * c.speed
    const clips = [...p.clips]; clips.splice(i, 1, { ...c, out: cut, ...cutAt(c, local, true) }, { ...c, id: uid(), in: cut, trans: undefined, ...cutAt(c, local, false) })
    commit({ ...p, clips }); setSel({ kind: 'clip', id: clips[i + 1].id })
  }
  /** Everything chosen: the selection, the others chosen with it, and what is linked with them. */
  const ids = useMemo(() => {
    const s = new Set(multi); if (sel && sel.kind !== 'trans') s.add(sel.id)
    if (!p || !s.size || !vw.linksel) return s
    const l = allItems(p), lk = new Set(l.filter((i) => s.has(i.x.id) && i.x.lk).map((i) => i.x.lk)); if (lk.size) for (const i of l) if (i.x.lk && lk.has(i.x.lk)) s.add(i.x.id)
    return s
  }, [p, sel, multi, vw.linksel])
  /** Ctrl+click adds or takes away one item; Shift+click takes everything on that track up to it. */
  const pickMore = (s: NonNullable<Sel>, range: boolean) => {
    if (!p) return
    const has = new Set(multi); if (sel && sel.kind !== 'trans') has.add(sel.id)
    const from = sel && sel.kind !== 'trans' ? findItem(p, sel.id) : undefined, to = findItem(p, s.id)
    if (range && from && to && from.kind === to.kind && from.row === to.row) { const a = Math.min(from.start, to.start), b = Math.max(from.end, to.end); for (const i of allItems(p)) if (i.kind === to.kind && i.row === to.row && i.start >= a - 0.001 && i.end <= b + 0.001) has.add(i.x.id); return setMulti([...has]) }
    if (has.has(s.id)) { has.delete(s.id); const rest = [...has]; if (sel?.id === s.id) { const n = rest.length ? findItem(p, rest[0]) : undefined; setSelRaw(n ? { kind: n.kind, id: n.x.id } : null) } setMulti(rest.length > 1 ? rest : []); return }
    has.add(s.id); setSelRaw(s); setMulti([...has])
  }
  const pickBox = (l: string[]) => { const n = p && l.length ? findItem(p, l[0]) : undefined; setSelRaw(n ? { kind: n.kind, id: n.x.id } : null); setMulti(l.length > 1 ? l : []) }
  const remove = () => {
    if (!p || !sel) return
    if (sel.kind === 'trans') { commit({ ...p, clips: p.clips.map((c) => (c.id === sel.id ? { ...c, trans: { kind: 'none', dur: 0.5 } } : c)) }); setSel(null); return }
    hold(without(p, ids)); setSel(null)
  }
  const duplicate = () => { if (!p || !ids.size) return; const [n, l] = dupItems(p, ids); commit(n); const f = findItem(n, l[0]); if (f) setSelRaw({ kind: f.kind, id: f.x.id }); setMulti(l.length > 1 ? l : []) }
  // clipboard and right-click menu
  const attrs = useRef<Partial<Clip> | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const copySel = () => (p ? copyItems(p, ids, media) > 0 : false)
  const cutSel = () => { if (copySel()) remove() }
  const paste = () => { if (!p) return; const r = pasteItems(p, tRef.current, sel?.kind === 'clip' ? sel.id : ''); if (!r) return; setMedia((x) => ({ ...kept()!.media, ...x })); commit(r[0]); const f = findItem(r[0], r[1][0]); if (f) setSelRaw({ kind: f.kind, id: f.x.id }); setMulti(r[1].length > 1 ? r[1] : []) }
  const mapClip = (c: Clip, f: (y: Clip) => Clip) => { const cur = pRef.current!; commit({ ...cur, clips: cur.clips.map((y) => (y.id === c.id ? f(y) : y)) }) }
  const copyAttrs = (c: Clip) => {
    const a: Partial<Clip> = {}
    for (const [, keys] of ATTR_GROUPS) for (const k of keys) (a as any)[k] = (c as any)[k]
    attrs.current = a; toast('Attributes copied')
  }
  /** Paste copied attributes: every group, or only one (color, effects, mask...), onto one clip or every clip. */
  const [presets, setPresets] = useState<{ name: string; a: Partial<Clip> }[]>(() => { try { return JSON.parse(localStorage.getItem('studio.clipPresets') || '[]') } catch { return [] } })
  const keepPresets = (x: { name: string; a: Partial<Clip> }[]) => { localStorage.setItem('studio.clipPresets', JSON.stringify(x)); setPresets(x) }
  /** Clip preset: a clip's settings (color, effects, mask, animation, transform, sound, speed) kept under a name, for any clip later. */
  const savePreset = async (c: Clip) => {
    const name = await askName('Name for this preset', `Preset ${presets.length + 1}`); if (!name) return
    const a: Partial<Clip> = {}
    for (const [, keys] of ATTR_GROUPS) for (const k of keys) if ((c as any)[k] !== undefined) (a as any)[k] = JSON.parse(JSON.stringify((c as any)[k]))
    keepPresets([{ name, a }, ...presets.filter((x) => x.name !== name)].slice(0, 60)); toast(`Preset "${name}" saved`)
  }
  const pasteAttrs = (c: Clip | null, group = '', from?: Partial<Clip>, label = 'Attributes') => {
    const a = from || attrs.current, cur = pRef.current
    if (!a || !cur) return
    const keys = group ? ATTR_GROUPS.find(([g]) => g === group)?.[1] || [] : ATTR_GROUPS.flatMap(([, k]) => k)
    const put = (y: Clip): Clip => {
      const o: any = { ...y }
      for (const k of keys) { if (k === 'speed' && (y.ramp || media[y.media]?.kind === 'image' || (from && (a as any).speed === undefined))) continue; o[k] = (a as any)[k] }
      return o
    }
    commit({ ...cur, clips: cur.clips.map((y) => (!c || y.id === c.id ? put(y) : y)) })
    toast(from ? (c ? `${label} applied` : `${label} applied to ${cur.clips.length} clips`) : c ? 'Attributes pasted' : `Attributes pasted to ${cur.clips.length} clips`)
  }
  /** Compound clip: clips next to each other rendered into one video; the originals are kept for Break apart. */
  const compound = async (c: Clip, n: number) => {
    const cur = pRef.current; if (!cur) return
    const i = cur.clips.findIndex((y) => y.id === c.id), group = cur.clips.slice(i, i + n)
    if (!group.length) return
    setBusy(n > 1 ? 'Making the compound clip…' : 'Rendering the clip…')
    try {
      await store(cur)  // the server renders what is saved
      const r = await post(`/api/video/studio/projects/${pid}/compound`, { ids: group.map((y) => y.id) })
      const { id, ...m } = r.media; setMedia((x) => ({ ...x, [id]: m }))
      const now = pRef.current!, j = now.clips.findIndex((y) => y.id === c.id)
      if (j < 0) return
      const one: Clip = { id: uid(), media: id, in: 0, out: m.duration, speed: 1, volume: 1, fit: 'cover', trans: group[0].trans, sub: group }
      commit({ ...now, clips: [...now.clips.slice(0, j), one, ...now.clips.slice(j + group.length)] }); setSel({ kind: 'clip', id: one.id })
      toast(group.length > 1 ? `${group.length} clips joined into one` : 'Rendered in place. Decompose in Place brings the original back.')
    } catch (e) { err(e) } finally { setBusy('') }
  }
  /** Open a compound clip: its own clips on the timeline, to change them; Done renders it again. */
  const openCompound = (c: Clip) => {
    const cur = pRef.current; if (!cur || !c.sub?.length || inside.current) return
    clearTimeout(saveTimer.current)
    inside.current = { outer: cur, id: c.id, orig: c.sub, past: past.current, future: future.current, tree: tree.current }
    past.current = []; future.current = []; tree.current = new Tree()
    setP({ ...cur, clips: c.sub, texts: [], audio: [], overlays: [], adjust: [], cover: null }); setSel(null); setInsideOn(true); tRef.current = 0; setT(0)
  }
  const closeCompound = async (keep: boolean) => {
    const n = inside.current, cur = pRef.current; if (!n || !cur) return
    clearTimeout(saveTimer.current)
    const host = n.outer.clips.find((y) => y.id === n.id)
    const back = () => {
      inside.current = null; setInsideOn(false); past.current = n.past; future.current = n.future; tree.current = n.tree
      setSel(host ? { kind: 'clip', id: host.id } : null)
    }
    if (!keep || !host || JSON.stringify(cur.clips) === JSON.stringify(n.orig)) {  // nothing changed (or Discard): the project as it was
      back(); setP(n.outer); persist(n.outer); return
    }
    if (!cur.clips.length) return toast('A compound clip needs at least one clip. Add one, or choose Discard.', false)
    setBusy('Rendering the compound clip again…')
    try {
      await store(cur)
      const r = await post(`/api/video/studio/projects/${pid}/compound`, { inside: n.id })
      const { id, ...m } = r.media; setMedia((x) => ({ ...x, [id]: m }))
      const next = { ...n.outer, clips: n.outer.clips.map((y) => (y.id === n.id ? { ...y, media: id, in: 0, out: m.duration, sub: cur.clips, orig: '', ramp: null } : y)) }
      back(); setP(n.outer); pRef.current = n.outer; commit(next, n.outer)
      toast('Compound clip updated')
    } catch (e) { err(e) } finally { setBusy('') }
  }
  const breakApart = (c: Clip) => {
    const cur = pRef.current; if (!cur || !c.sub?.length) return
    const j = cur.clips.findIndex((y) => y.id === c.id)
    commit({ ...cur, clips: [...cur.clips.slice(0, j), ...c.sub.map((y, k) => (k === 0 ? { ...y, trans: c.trans } : y)), ...cur.clips.slice(j + 1)] })
    toast('Compound clip broken apart')
  }
  /** Replace clip: new picture or video in the same place, same length and settings (like CapCut). */
  const replaceClip = (c: Clip, mid: string) => {
    const m = media[mid]; if (!m) return
    const len = (c.out - c.in) / c.speed
    mapClip(c, (y) => m.kind === 'image' ? { ...y, media: mid, in: 0, out: len, speed: 1, orig: '', ramp: null }
      : { ...y, media: mid, in: 0, out: Math.min(m.duration, len * y.speed), orig: '', ramp: null })
    toast(m.kind === 'video' && m.duration < len * c.speed ? 'Clip replaced (the new video is shorter, so the clip is shorter too)' : 'Clip replaced')
  }
  const detachAudio = (c: Clip) => {
    if (!p) return
    const i = p.clips.findIndex((y) => y.id === c.id), st = starts(p)
    commit({ ...p, clips: p.clips.map((y) => (y.id === c.id ? { ...y, volume: 0 } : y)),
      audio: [...p.audio, { id: uid(), media: c.media, start: st[i], in: c.in, out: c.out, volume: c.volume || 1, denoise: c.denoise }] })
    toast('Sound moved to its own audio track')
  }
  /** motion tracking: a text or overlay follows an object (what is under it) or a face in the video clip below it */
  const trackItem = async (kind: 'text' | 'overlay', id: string, face: boolean) => {
    const cur = pRef.current; if (!cur) return
    const it: Txt | Ovl | undefined = kind === 'text' ? cur.texts.find((y) => y.id === id) : (cur.overlays || []).find((y) => y.id === id)
    if (!it) return
    const st = starts(cur), i = cur.clips.findIndex((c, k) => it.start >= st[k] - 0.001 && it.start < st[k] + clipLen(c) - 0.05)
    const c = cur.clips[i], m = c && media[c.media]
    if (!c || m?.kind !== 'video' || !m.w) return toast('Put it over a video clip on V1 first: tracking follows things in the video.', false)
    const end = Math.min(it.start + it.dur, st[i] + clipLen(c)), l0 = it.start - st[i], g = clipGeo(c, m, cur.w, cur.h)
    const [cx, cy] = it.path ? posAt(it, it.start) : [it.x, it.y]
    const om = kind === 'overlay' ? media[(it as Ovl).media] : undefined
    const bw = kind === 'overlay' ? (it as Ovl).w * 0.8 : 0.12 * Math.min(cur.w, cur.h) / cur.w
    const bh = kind === 'overlay' && om?.w ? (it as Ovl).w * 0.8 * (om.h / om.w) * (cur.w / cur.h) : 0.12 * Math.min(cur.w, cur.h) / cur.h
    const [u0, v0] = g.toMedia(cx - bw / 2, cy - bh / 2, l0), [u1, v1] = g.toMedia(cx + bw / 2, cy + bh / 2, l0)
    const box = [Math.min(u0, u1), Math.min(v0, v1), Math.abs(u1 - u0), Math.abs(v1 - v0)].map((q) => Math.max(0, Math.min(1, q)))
    if (!face && (box[2] < 0.005 || box[3] < 0.005)) return toast('Move it onto the picture first.', false)
    setBusy(face ? 'Following the face…' : 'Following the object…')
    try {
      const r = await post('/api/video/studio/track', { media: c.media, from: c.in + l0 * c.speed, to: c.in + (end - st[i]) * c.speed, box, face })
      const pts = (r.pts as [number, number, number][]).map(([mt, u, v]) => { const local = (mt - c.in) / c.speed; return [st[i] + local - it.start, ...g.toFrame(u, v, local)] as [number, number, number] })
      const dx = cx - pts[0][1], dy = cy - pts[0][2]  // it keeps its place relative to what it follows
      const path = pts.map(([t, x, y]) => [+t.toFixed(3), +(x + dx).toFixed(4), +(y + dy).toFixed(4)] as [number, number, number])
      const now = pRef.current!
      commit(kind === 'text' ? { ...now, texts: now.texts.map((y) => (y.id === id ? { ...y, path } : y)) } : { ...now, overlays: now.overlays.map((y) => (y.id === id ? { ...y, path } : y)) })
      toast(r.lost > 0.2 ? 'Tracked, but it lost sight of it for a while. Check the result.' : face ? 'It follows the face now' : 'It follows the object now', r.lost <= 0.2)
    } catch (e) { err(e) } finally { setBusy('') }
  }
  /** multicam: angles lined up by their sound, put in as one clip that shows the first angle */
  const makeMulticam = async (ids: string[]) => {
    setBusy('Lining up the angles by sound…')
    try {
      const r = await post('/api/video/studio/multicam', { media: ids })
      const angles = (r.angles as { media: string; off: number; sure: number }[])
      addMedia(ids[0], media[ids[0]], { mc: { angles: angles.map(({ media: m, off }) => ({ media: m, off })), a: 0 } })
      const weak = angles.filter((x) => x.sure < 0.2).map((x) => angles.indexOf(x) + 1)
      toast(weak.length ? `Multicam added. Angle ${weak.join(', ')} may not match: its sound is too different.` : `Multicam added: ${angles.length} angles. ${say(`Press 1-${angles.length} to switch at the playhead.`, 'Select it and open Edit to switch angles at the playhead.')}`, !weak.length)
    } catch (e) { err(e) } finally { setBusy('') }
  }
  /** the multicam clip under the playhead */
  const mcAt = () => {
    const cur = pRef.current; if (!cur) return null
    const st = starts(cur), now = tRef.current
    const i = cur.clips.findIndex((c, k) => !!c.mc && now >= st[k] - 0.001 && now < st[k] + clipLen(c) - 0.001)
    return i < 0 ? null : { i, st: st[i] }
  }
  /** show another angle from the playhead to the end of this part (cuts there, same moment in the other angle) */
  const switchAngle = (b: number) => {
    const cur = pRef.current, hit = mcAt()
    if (!cur || !hit) return toast('Put the playhead on a multicam clip.', false)
    const c = cur.clips[hit.i], mc = c.mc!, A = mc.angles[b]
    if (!A || b === mc.a) return
    const local = tRef.current - hit.st, cut = c.in + local * c.speed
    const shift = mc.angles[mc.a].off - A.off, nin = cut + shift, nout = Math.min(c.out + shift, media[A.media]?.duration ?? 0)
    if (nin < 0 || nout - nin < 0.1) return toast(`Angle ${b + 1} has no picture at this point.`, false)
    const right: Clip = { ...c, ...(local < 0.05 ? {} : cutAt(c, local, false)), id: uid(), media: A.media, in: +nin.toFixed(3), out: +nout.toFixed(3), mc: { ...mc, a: b }, kf: undefined, orig: undefined, ramp: undefined, trans: undefined }
    const clips = [...cur.clips]
    if (local < 0.05) clips.splice(hit.i, 1, { ...right, id: c.id, trans: c.trans, kf: c.kf })
    else if (c.out - cut < 0.1) return
    else clips.splice(hit.i, 1, { ...c, out: +cut.toFixed(3), ...cutAt(c, local, true) }, right)
    commit({ ...cur, clips }); toast(`Angle ${b + 1}`)
  }
  /** another project rendered into one clip (a nested sequence), put in at the playhead */
  const nestProject = async (src: string, name: string) => {
    setBusy(`Making “${name}” into a clip…`)
    try {
      const r = await post(`/api/video/studio/projects/${pid}/nest`, { source: src })
      const { id, ...m } = r.media; setMedia((x) => ({ ...x, [id]: m })); addMedia(id, m as Media, { seq: r.seq })
      toast(`“${name}” added as a clip`)
    } catch (e) { err(e) } finally { setBusy('') }
  }
  /** make a nested clip again from its project, after that project was changed */
  const renest = async (c: Clip) => {
    if (!c.seq) return
    setBusy('Updating from the project…')
    try {
      const r = await post(`/api/video/studio/projects/${pid}/nest`, { source: c.seq.id })
      const { id, ...m } = r.media; setMedia((x) => ({ ...x, [id]: m }))
      const d = (m as Media).duration
      mapClip(c, (y) => ({ ...y, media: id, seq: r.seq, in: Math.min(y.in, Math.max(0, d - 0.1)), out: Math.min(Math.max(y.out, y.in + 0.1), d) }))
      toast('Clip updated from the project')
    } catch (e) { err(e) } finally { setBusy('') }
  }
  const rampClip = async (c: Clip, name: string | null) => {
    if (!name) { if (c.ramp && c.orig) mapClip(c, (y) => ({ ...y, media: c.orig!, orig: '', in: c.ramp!.in, out: c.ramp!.out, ramp: null })); return }
    const base = c.ramp && c.orig ? { media: c.orig, in: c.ramp.in, out: c.ramp.out } : { media: c.media, in: c.in, out: c.out }
    if (media[base.media]?.kind !== 'video') return toast('Curve speed works on video clips.', false)
    const smooth = name.startsWith('smooth-')
    if (smooth && base.out - base.in > 20.05) return toast('Smooth slow motion works on up to 20 seconds. Split the clip first.', false)
    const got = await derive(base.media, smooth ? name : `ramp-${name}`, base.in, smooth ? 'Making new in-between frames…' : 'Changing the speed…', base.out); if (!got) return
    mapClip(c, (y) => ({ ...y, media: got[0], in: 0, out: got[1].duration, speed: 1, orig: base.media, ramp: { name, in: base.in, out: base.out }, kf: undefined }))
    toast(smooth ? `Smooth slow motion: ${name.slice(7)}× slower` : 'Curve speed applied')
  }
  const menuItems = (): MenuItem[] => {
    if (!p || !sel) return []
    const common: MenuItem[] = [
      { label: 'Copy', kbd: 'Ctrl+C', run: copySel }, { label: 'Cut', kbd: 'Ctrl+X', run: cutSel },
      { label: 'Paste', kbd: 'Ctrl+V', run: paste, dis: !kept() }, { label: 'Duplicate', kbd: 'Ctrl+D', run: duplicate },
      { label: 'Delete', kbd: 'Del', run: remove }, '-', { label: 'Split', kbd: 'S', run: () => split() },
    ]
    const lane = sel.kind === 'clip' || sel.kind === 'trans' ? 'V' : sel.kind === 'text' ? 'T' : sel.kind === 'overlay' || sel.kind === 'adjust' ? 'O' : 'A'
    const it = [...p.texts, ...(p.overlays || []), ...(p.adjust || []), ...p.audio].find((y) => y.id === sel.id), row = it && lane !== 'V' ? rowOf(it) : 0
    const locked = rowFlags(flags, lane as Lane, row).lock
    const lock: MenuItem = { label: locked ? 'Unlock track' : 'Lock track', run: () => setFlags(setRowFlags(flags, lane as Lane, row, { lock: !locked })) }
    if (sel.kind !== 'clip') return sel.kind === 'trans' ? [{ label: 'Remove transition', kbd: 'Del', run: remove }] : [...common, '-', lock]
    const c = p.clips.find((y) => y.id === sel.id); if (!c) return common
    const m = media[c.media], vid = m?.kind === 'video'
    return [
      ...common, '-',
      { label: 'Copy attributes', kbd: 'Ctrl+Alt+C', run: () => copyAttrs(c) },
      { label: 'Paste attributes', kbd: 'Ctrl+Alt+V', dis: !attrs.current, sub: [
        { label: 'All attributes', run: () => pasteAttrs(c) }, '-',
        ...ATTR_GROUPS.map(([g]) => ({ label: g, run: () => pasteAttrs(c, g) })), '-',
        { label: 'All attributes to every clip', run: () => pasteAttrs(null) }] },
      { label: 'Save settings as preset', run: () => savePreset(c) },
      { label: 'Apply preset', dis: !presets.length, sub: [
        ...presets.map((x) => ({ label: x.name, run: () => pasteAttrs(c, '', x.a, `Preset "${x.name}"`) })), '-',
        { label: 'To every clip', sub: presets.map((x) => ({ label: x.name, run: () => pasteAttrs(null, '', x.a, `Preset "${x.name}"`) })) },
        { label: 'Delete a preset', sub: presets.map((x) => ({ label: x.name, run: () => { keepPresets(presets.filter((y) => y.name !== x.name)); toast(`Preset "${x.name}" deleted`) } })) }] },
      { label: 'Replace clip', dis: !Object.values(media).some((x) => x.kind !== 'audio'), sub: (() => {
        const list = Object.entries(media).filter(([id, x]) => x.kind !== 'audio' && id !== c.media).slice(-24).reverse()
        return list.length ? list.map(([id, x]) => ({ label: `${x.kind === 'image' ? '🖼' : '🎬'} ${x.name.length > 34 ? x.name.slice(0, 33) + '…' : x.name}`, run: () => replaceClip(c, id) }))
          : [{ label: 'Add another picture or video first', dis: true }]
      })() },
      ...(c.sub?.length ? [{ label: 'Edit compound clip', run: () => openCompound(c), dis: !!busy || insideOn }] as MenuItem[] : []),
      c.sub?.length ? { label: 'Break apart compound clip', run: () => breakApart(c), dis: !!busy }
        : { label: 'Create compound clip', dis: !!busy || p.clips.indexOf(c) >= p.clips.length - 1, sub: (() => {
          const left = p.clips.length - 1 - p.clips.indexOf(c)
          return [...[1, 2, 3, 4].filter((k) => k < left).map((k) => ({ label: `This and the next ${k === 1 ? 'clip' : `${k} clips`}`, run: () => compound(c, k + 1) })),
            { label: `This and all ${left} clips after it`, run: () => compound(c, left + 1) }]
        })() }, '-',
      { label: 'Speed', sub: SPEEDS.map((v) => ({ label: `${v}×`, run: () => mapClip(c, (y) => ({ ...y, speed: v })), on: c.speed === v })) },
      { label: 'Freeze frame', run: freeze, dis: !vid }, { label: 'Reverse', run: reverse, dis: !vid },
      { label: 'Mirror', run: mirror }, { label: 'Rotate 90°', run: () => mapClip(c, (y) => ({ ...y, tf: { ...tfOf(y), r: (tfOf(y).r + 90) % 360 } })) },
      { label: 'Crop', run: crop }, '-',
      { label: isCut(m) ? 'Restore background' : 'Remove background', run: () => cutBg(c, !isCut(m)), dis: !!busy || (!vid && m?.kind !== 'image') },
      { label: isStab(m) ? 'Undo stabilize' : 'Stabilize', run: () => stabilize(c, !isStab(m)), dis: !!busy || (!vid && !isStab(m)) },
      { label: 'Separate audio', run: () => detachAudio(c), dis: !vid || !m?.has_audio || c.volume === 0 || c.speed !== 1 || !!c.ramp }, '-',
      { label: 'Reset color', run: () => mapClip(c, (y) => ({ ...y, look: undefined })), dis: !c.look },
      { label: 'Reset transform', run: () => mapClip(c, (y) => ({ ...y, tf: { ...TF0, key: tfOf(y).key, keyStrength: tfOf(y).keyStrength }, kf: undefined })) },
      { label: c.off ? 'Activate clip' : 'Deactivate clip', run: () => mapClip(c, (y) => ({ ...y, off: !y.off })) }, lock,
    ]
  }
  const addOverlay = (mid: string, m: Media) => {
    if (!p) return
    const o: Ovl = { id: uid(), media: mid, start: tRef.current, dur: m.kind === 'video' ? Math.min(m.duration, 5) : pref<number>('still') || 3, in: 0, x: 0.5, y: 0.3, w: 0.4,
      opacity: 1, round: false, anim: 'pop', volume: 0, key: '', keyStrength: 0.15 }
    commit({ ...p, overlays: [...p.overlays, o] }); setSel({ kind: 'overlay', id: o.id })
  }
  const [srcFrom, setSrcFrom] = useState(0), openSource = (id: string, at = 0) => { setPlaying(false); setSrcFrom(at); setSource(id) }
  const [source, setSource] = useState('')  // the file open in the source viewer
  /** Put a marked part of a file into the timeline, in one of seven ways. */
  const placePart = (mid: string, a: number, b: number, how: PlaceHow): boolean => {
    const m = media[mid], q = pRef.current
    if (!m || !q) return false
    const now = tRef.current
    if (m.kind === 'audio') { const x: Aud = { id: uid(), media: mid, start: now, in: a, out: b, volume: 1 }; commit({ ...q, audio: [...q.audio, x] }); setSel({ kind: 'audio', id: x.id }); return true }
    if (how === 'top') {
      const o: Ovl = { id: uid(), media: mid, start: now, dur: b - a, in: a, x: 0.5, y: 0.3, w: 0.4, opacity: 1, round: false, anim: 'pop', volume: 0, key: '', keyStrength: 0.15 }
      commit({ ...q, overlays: [...q.overlays, o] }); setSel({ kind: 'overlay', id: o.id }); return true
    }
    let nc: Clip = { id: uid(), media: mid, in: a, out: b, speed: 1, volume: 1, ...newFit(q, m) }
    if (how === 'insert') { addMedia(mid, m, { in: a, out: b }); return true }
    const st = starts(q), i = q.clips.findIndex((c, k) => now >= st[k] - 0.01 && now < st[k] + clipLen(c) - 0.01), under = q.clips[i]
    let clips: Clip[]
    if (how === 'append') clips = [...q.clips, nc]
    else if (how === 'overwrite') {
      const end = now + clipLen(nc), part = (c: Clip, x: number, y: number): Clip[] => y - x < 0.05 ? [] : [{ ...c, id: x > 0 ? uid() : c.id, in: c.in + x * c.speed, out: c.in + y * c.speed, trans: x > 0 ? undefined : c.trans, ...cutAt({ ...c, ...cutAt(c, y, true) }, x, false) }]
      const before = q.clips.flatMap((c, k) => part(c, 0, Math.min(clipLen(c), now - st[k])))
      const after = q.clips.flatMap((c, k) => part(c, Math.max(0, end - st[k]), clipLen(c)))
      clips = [...before, nc, ...after]
    } else {
      if (!under) { toast('Move the playhead onto a clip to replace it.', false); return false }
      const want = clipLen(under)
      if (how === 'fit') {
        const sp = (b - a) / want
        if (sp < 0.25 || sp > 4) { toast('That part is too long or too short to fit: the speed can go from 0.25x to 4x.', false); return false }
        nc = { ...nc, speed: +sp.toFixed(4) }
      } else if (how === 'replace') {
        if (m.duration < want - 0.05) { toast(`That file is shorter than the clip (${fmt(m.duration)}). Try Fit to fill.`, false); return false }
        const from = Math.min(a, Math.max(0, m.duration - want)); nc = { ...nc, in: from, out: Math.min(m.duration, from + want) }
      }
      nc = { ...nc, trans: under.trans, volume: under.volume, fit: under.fit, tf: under.tf }
      clips = q.clips.map((c) => (c.id === under.id ? nc : c))
    }
    commit({ ...q, clips }); setSel({ kind: 'clip', id: nc.id }); return true
  }
  const [markList, setMarkList] = useState<{ x: number; y: number; focus?: string } | null>(null)
  /** M: a marker at the playhead (or open the one already there). */
  const addMark = () => {
    const cur = pRef.current; if (!cur) return
    const at = tRef.current, ms = cur.marks || []
    const near = ms.find((m) => Math.abs(m.t - at) < 0.05)
    if (near) return openMarks(near.id)
    const m: Mark = { id: uid(), t: +at.toFixed(3), name: `Marker ${ms.length + 1}`, color: MARK_COLORS[0][0] }
    commit({ ...cur, marks: [...ms, m].sort((a, b) => a.t - b.t) }); toast(`Marker added at ${tc(at).slice(0, 8)}`)
  }
  /** Shift+M: the next marker; Ctrl+Shift+M: the one before. */
  const jumpMark = (dir: 1 | -1) => {
    const ms = [...(pRef.current?.marks || [])].sort((a, b) => a.t - b.t), at = tRef.current
    const m = dir > 0 ? ms.find((x) => x.t > at + 0.01) : [...ms].reverse().find((x) => x.t < at - 0.01)
    if (m) { setPlaying(false); seek(m.t) } else toast(ms.length ? (dir > 0 ? 'No marker after the playhead' : 'No marker before the playhead') : say('No markers yet: press M to add one', 'No markers yet: tap the flag to add one'), false)
  }
  const openMarks = (focus?: string) => {
    const r = document.querySelector('[data-marks-btn]')?.getBoundingClientRect()
    setMarkList({ x: r ? r.left : 8, y: r ? r.top : innerHeight / 2, focus })
  }
  const addText = () => {
    if (!p) return
    const x: Txt = { id: uid(), text: 'Your text', start: tRef.current, dur: 3, x: 0.5, y: 0.3, size: 80, color: '#ffffff', bg: '', font: 'bold', anim: 'pop', stroke: true }
    commit({ ...p, texts: [...p.texts, x] }); setSel({ kind: 'text', id: x.id })
  }
  const addMedia = (mid: string, m: Media, extra?: Partial<Clip>) => {
    if (!p) return
    if (m.kind === 'audio') commit({ ...p, audio: [...p.audio, { id: uid(), media: mid, start: tRef.current, in: 0, out: m.duration, volume: 1 }] })
    else {  // video / picture: in at the playhead (cuts the clip there if needed)
      const nc: Clip = { id: uid(), media: mid, in: 0, out: m.kind === 'image' ? pref<number>('still') || 3 : m.duration, speed: 1, volume: 1, ...newFit(p, m), ...extra }
      const st = starts(p), now = tRef.current, clips = [...p.clips]
      const i = p.clips.findIndex((c, k) => now > st[k] + 0.05 && now < st[k] + clipLen(c) - 0.05)
      if (i >= 0) {
        const c = p.clips[i], local = now - st[i], cut = c.in + local * c.speed
        clips.splice(i, 1, { ...c, out: cut, ...cutAt(c, local, true) }, nc, { ...c, id: uid(), in: cut, trans: undefined, ...cutAt(c, local, false) })
      } else {
        const k = p.clips.findIndex((_, j) => st[j] >= now - 0.05)
        clips.splice(k < 0 ? clips.length : k, 0, nc)
      }
      hold({ ...p, clips }); setSel({ kind: 'clip', id: nc.id })
    }
  }

  // smart tools run on the PC; their answer is applied here as one undoable change
  const applyAi = (tool: string, r: any, args: Record<string, any>) => {
    const cur = pRef.current
    if (!cur) return
    if (tool === 'captions') {
      const st = args.limits ? subStyle(setOf(cur)) as any : capStyle(args.style || 'words')
      const caps: Txt[] = r.captions.map((c: any) => ({ id: uid(), text: c.text, start: c.start, dur: c.dur, x: 0.5, y: args.pos ?? 0.78, size: 64, color: '#ffffff',
        bg: '', font: 'bold', anim: 'pop', stroke: true, ...st, cap: true }))
      commit({ ...cur, texts: [...cur.texts.filter((x) => !x.cap), ...caps] })
      toast(caps.length ? `${caps.length} captions added` : 'No speech found', !!caps.length)
    } else if (tool === 'reframe') {
      commit({ ...cur, clips: cur.clips.map((c) => (r.focus[c.id] ? { ...c, ...r.focus[c.id] } : c)) })
      toast('Reframed: the subject stays in the picture')
    } else if (tool === 'beats') {
      setBeats(r)
      const [next, moved] = snapToBeats(cur, media, beatMarks(cur, r))
      if (moved) commit(next)
      toast(moved ? `${moved} cuts moved onto the beat (${Math.round(r.bpm)} BPM)` : `Beat found (${Math.round(r.bpm)} BPM). The cuts were already on it.`)
    }
  }
  const runAi = async (tool: string, args: Record<string, any>) => {
    try {
      clearTimeout(saveTimer.current)
      if (pRef.current) await store(pRef.current)
      if (tool === 'captions' && pRef.current) { const s = setOf(pRef.current); args = { engine: s.treng, ...args, lang: args.lang || s.trlang, ...(args.limits ? { chars: s.subchars, lines: s.sublines, least: s.submin, gap: s.subgap / (pRef.current.fps || FPS) } : {}) } }
      const r = await post(`/api/video/studio/projects/${pid}/ai`, { tool, ...args }); setAi(r.ai)
      const poll = async () => {
        try {
          const s = (await api(`/api/video/studio/projects/${pid}/ai`)).ai
          setAi(s)
          if (s.status === 'running') return void setTimeout(poll, 900)
          if (s.status === 'done') applyAi(tool, s.result, args)
          if (s.status === 'error') err(s.error)
          setTimeout(() => setAi((x) => (x?.status === 'running' ? x : null)), 400)
        } catch (e) { err(e); setAi(null) }
      }
      setTimeout(poll, 700)
    } catch (e) { err(e) }
  }

  // edits of the free items (texts, overlays, adjustment layers, sounds) and moves of the playhead
  const freeSel = () => {
    const cur = pRef.current; if (!cur || !sel || sel.kind === 'clip' || sel.kind === 'trans') return null
    const key = FREE_KEY[sel.kind], x = ((cur as any)[key] || []).find((y: any) => y.id === sel.id)
    return x ? { cur, key, x, start: x.start as number, end: x.start + freeLen(x) } : null
  }
  const more = {
    /** Pull the end (or the start) of the selected item to the playhead, as far as its file goes. */
    extend: () => {
      const cur = pRef.current, now = tRef.current; if (!cur) return
      if (sel?.kind === 'clip') {
        const i = cur.clips.findIndex((c) => c.id === sel.id), c = cur.clips[i], end = c ? starts(cur)[i] + clipLen(c) : 0
        if (!c || now <= end + 0.02) return toast('Put the playhead after the end of the clip first.', false)
        const top = media[c.media]?.kind === 'video' ? media[c.media].duration : 3600, out = Math.min(top, c.out + (now - end) * c.speed)
        if (out - c.out < 0.02) return toast('This clip has no more footage after its end.', false)
        return mapClip(c, (y) => ({ ...y, out: +out.toFixed(3) }))
      }
      const s = freeSel(); if (!s) return toast('Select an item first.', false)
      const { x, key } = s, m = x.media ? media[x.media] : undefined, timed = !!m && m.kind !== 'image'
      if (now >= s.start - 0.02 && now <= s.end + 0.02) return toast('Put the playhead before or after the item first.', false)
      let y: any
      if (now > s.end) { const d = Math.min(now - s.end, timed ? m!.duration - (key === 'audio' ? x.out : x.in + x.dur) : 1e9); if (d < 0.02) return toast('There is no more of this file after its end.', false)
        y = key === 'audio' ? { ...x, out: x.out + d } : { ...x, dur: x.dur + d } }
      else { const d = Math.min(s.start - now, timed ? x.in : 1e9); if (d < 0.02) return toast('There is no more of this file before its start.', false)
        y = key === 'audio' ? { ...x, in: x.in - d, start: x.start - d } : { ...x, dur: x.dur + d, start: x.start - d, ...(timed ? { in: x.in - d } : {}) } }
      commit({ ...cur, [key]: (cur as any)[key].map((o: any) => (o.id === x.id ? y : o)) })
    },
    /** Delete, and move what comes later on the same track up to close the gap. */
    ripple: () => {
      const s = freeSel(); if (!s) return remove()  // the main track always closes its gaps
      const len = s.end - s.start, row = rowOf(s.x), next: any = { ...s.cur }
      for (const k of sameTrack(s.key)) next[k] = ((s.cur as any)[k] || []).filter((o: any) => o.id !== s.x.id).map((o: any) => (rowOf(o) === row && o.start >= s.end - 0.02 ? { ...o, start: Math.max(0, o.start - len) } : o))
      commit(next); setSel(null)
    },
    gaps: () => {
      const s = freeSel(); if (!s) { const q = pRef.current; if (q?.clips.some(isGap)) { commit(noGaps(q)); return toast('Gaps closed') } return toast('There are no gaps on the main track. Select a text, overlay or sound to close the gaps of its track.', false) }
      const row = rowOf(s.x), l = sameTrack(s.key).flatMap((k) => ((s.cur as any)[k] || []).filter((o: any) => rowOf(o) === row)).sort((a: any, z: any) => a.start - z.start)
      const at: Record<string, number> = {}; let end = -1
      for (const o of l) { at[o.id] = end >= 0 && o.start > end ? end : o.start; end = Math.max(end, at[o.id] + freeLen(o)) }
      if (l.every((o: any) => at[o.id] === o.start)) return toast('No gaps on this track.')
      const next: any = { ...s.cur }; for (const k of sameTrack(s.key)) next[k] = ((s.cur as any)[k] || []).map((o: any) => (at[o.id] === undefined ? o : { ...o, start: at[o.id] }))
      commit(next); toast('Gaps closed')
    },
    nudge: (dir: 1 | -1) => {
      const s = freeSel(); if (!s) return toast('Select a text, overlay or sound to move it by one frame.', false)
      commit({ ...s.cur, [s.key]: (s.cur as any)[s.key].map((o: any) => (o.id === s.x.id ? { ...o, start: Math.max(0, +(o.start + dir / FPS).toFixed(4)) } : o)) })
    },
    cut: (dir: 1 | -1) => {
      const cur = pRef.current; if (!cur) return
      const st = starts(cur), pts = [0, total(cur), ...cur.clips.flatMap((c, i) => [st[i], st[i] + clipLen(c)]), ...freeAll(cur).flatMap(([, o]) => [o.start, o.start + freeLen(o)])], now = tRef.current
      const to = dir > 0 ? Math.min(...pts.filter((v) => v > now + 0.01)) : Math.max(...pts.filter((v) => v < now - 0.01))
      if (Number.isFinite(to)) { setPlaying(false); seek(to) }
    },
    /** What the playhead is on: the clip first, then overlays, texts and sounds, one after another. */
    pick: () => {
      const cur = pRef.current, now = tRef.current; if (!cur) return
      const st = starts(cur), i = cur.clips.findIndex((c, k) => now >= st[k] - 0.001 && now < st[k] + clipLen(c)), l: NonNullable<Sel>[] = i >= 0 ? [{ kind: 'clip', id: cur.clips[i].id }] : []
      for (const [kind, o] of freeAll(cur)) if (now >= o.start - 0.001 && now < o.start + freeLen(o)) l.push({ kind, id: o.id } as NonNullable<Sel>)
      if (!l.length) return toast('Nothing at the playhead.', false)
      setSel(l[(l.findIndex((x) => x.id === sel?.id) + 1) % l.length])
    },
    splitAll: () => { const cur = pRef.current; if (!cur) return; const n = splitAll(cur, tRef.current, media); if (n === cur) toast('Move the playhead inside an item first.', false); else commit(n) },
  }
  const swapSel = (dir: 1 | -1) => { if (posLock) return toast(tr('Position Lock is on, so nothing moves. Switch it off in the Timeline menu.'), false); const cur = pRef.current; if (!cur || sel?.kind !== 'clip') return toast('Select a clip on the main track first.', false); const n = swap(cur, sel.id, dir); if (typeof n === 'string') toast(n, false); else commit(n) }
  useEffect(() => {
    const cur = pRef.current; if (!dyn || !cur) return
    if (playing) { const st = starts(cur), l = st.map((x, i) => ({ i, t: x })).slice(1), b = l.length ? l.reduce((x, y) => (Math.abs(y.t - tRef.current) < Math.abs(x.t - tRef.current) ? y : x)) : null; dynAt.current = b && Math.abs(b.t - tRef.current) < 3 ? b.i : null; if (dynAt.current === null) toast('There is no cut near the playhead to trim.', false); return }
    const i = dynAt.current; dynAt.current = null; if (i === null || !cur.clips[i]) return
    const d = tRef.current - starts(cur)[i]; if (Math.abs(d) < 0.02) return
    const n = trimCut(cur, media, i, 'roll', d), moved = starts(n)[i] - starts(cur)[i]; if (Math.abs(moved) < 0.01) return toast('There is no more footage on that side.', false)
    commit(n); toast(`Cut moved ${moved > 0 ? '+' : ''}${moved.toFixed(2)} s`)
  }, [playing])
  const toggleDyn = () => { dynAt.current = null; setDyn(!dyn); toast(dyn ? 'Dynamic trim off' : 'Dynamic trim on: put the playhead near a cut, play, and stop where the cut should be') }

  // playback clock
  useEffect(() => {
    if (!playing || !p) return
    let raf = 0, last = performance.now()
    const end = total(p)
    if (tRef.current >= end - 0.05 && shuttleRef.current > 0) tRef.current = 0
    let late = 0
    const tick = (now: number) => {
      const d = (now - last) / 1000; last = now
      if (d > 0.2 && document.visibilityState === 'visible') { if (vwRef.current.stopDrop && ++late > 1) { setPlaying(false); return toast('Playback stopped: this PC dropped frames here. Try a lower Timeline Proxy Resolution.', false) } } else if (d < 0.05) late = 0
      tRef.current += (vwRef.current.skip ? d : Math.min(d, 1 / FPS)) * shuttleRef.current
      const u = until.current, io = !u && loopRef.current && pRef.current ? ioOf(pRef.current) : null
      if (u && tRef.current >= u.b) { if (loopRef.current) tRef.current = u.a; else { until.current = null; tRef.current = u.back ?? u.b; setPlaying(false) } }
      else if (io && tRef.current >= io[1]) tRef.current = io[0]
      else if (tRef.current >= end) { if (loopRef.current && end > 0) tRef.current = 0; else { tRef.current = end; setPlaying(false) } }
      if (tRef.current <= 0 && shuttleRef.current < 0) { tRef.current = 0; setPlaying(false) }
      setT(tRef.current)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing])
  useEffect(() => { if (!playing) until.current = null }, [playing])
  const shown = useMemo(() => (p && bypass ? bare(p) : p), [p, bypass])

  if (!p) return <div className="nle fixed inset-0 z-[60] grid place-items-center"><Loader2 className="animate-spin text-slate-400" /></div>
  const dur = total(p)
  const ex = p.export || {}
  const exporting = ex.status === 'running'
  /** The time the selected item covers (export only the selection). */
  const selSpan = (): [number, number] | null => {
    if (!sel) return null
    if (sel.kind === 'clip') { const i = p.clips.findIndex((y) => y.id === sel.id), c = p.clips[i]; if (!c) return null; const a = starts(p)[i]; return [a, a + (c.out - c.in) / c.speed] }
    const x: any = sel.kind === 'text' ? p.texts.find((y) => y.id === sel.id) : sel.kind === 'audio' ? p.audio.find((y) => y.id === sel.id)
      : sel.kind === 'overlay' ? p.overlays.find((y) => y.id === sel.id) : sel.kind === 'adjust' ? (p.adjust || []).find((y) => y.id === sel.id) : null
    return x ? [x.start, x.start + (x.dur ?? x.out - x.in)] : null
  }
  holdRef.current = () => { setPlaying(false); if (saved === 'unsaved' && pRef.current) void saveNow().catch(() => {}) }
  const saveNow = async () => { clearTimeout(saveTimer.current); await store(pRef.current!); if (await scenesReady()) await takeAi(); setSaved('saved'); wrote() }  // changed scenes are in their clips before anything is rendered
  const doExport = async (quality: string, range?: [number, number], opts?: ExpOpts, shapes?: string[]) => {
    clearTimeout(saveTimer.current)
    try {
      await saveNow(); await aiRun.current.catch(() => {})
      const r = await post(`/api/video/studio/projects/${pid}/${shapes && shapes.length ? 'versions' : 'export'}`, { quality, opts, aspects: shapes, ...(range ? { range: [+range[0].toFixed(3), +Math.min(range[1], dur).toFixed(3)] } : {}) }); setP((o) => ({ ...(o || p), export: r.export })); setExCard(true)
    } catch (e) { err(e) }
  }
  const exactPreview = async () => {
    const w = window.open('', '_blank')
    try {
      await saveNow()
      const r = await post(`/api/video/studio/projects/${pid}/preview`, {})
      if (w) w.location.href = r.url; else window.open(r.url, '_blank')
    } catch (e) { w?.close(); err(e) }
  }

  const aspect = aspectOf(p)
  const playToggle = () => { startMeter(); setShuttle(1); until.current = null; setPlaying((v) => !v) }
  /** Plays from a to b and stops there (or goes on from a again while Loop is on). */
  const playSpan = (a: number, b: number, back?: number) => { if (b - a < 0.02) return; startMeter(); setShuttle(1); tRef.current = a; setT(a); until.current = { a, b, back }; setPlaying(true) }
  const hide: Record<string, boolean> = { ...(creator ? { R: !sel && !mob } : hides[mode] || {}), ...(big ? { L: true, R: true } : {}), ...(big === 'cinema' ? { B: true, T: true, V: true } : {}) }, cinema = big === 'cinema'
  // the small mixer beside the timeline, and the second viewer: shown by themselves only where there is room
  const mixOn = pro && !mob && !big && (mode === 'edit' ? !!hides.edit?.MX : mode === 'cut' && (hides.cut?.MX ?? innerWidth >= 1500)), dualOn = pro && !mob && !big && (mode === 'edit' || mode === 'effects') && (hides[mode]?.DV ?? innerWidth >= 1600)
  const poolProps = { media, setMedia, onAdd: addMedia, onOverlay: addOverlay, onText: addText, onSource: (id: string) => openSource(id), pid }
  const tear = { scopes: () => <Scopes box={stageBox} t={t} playing={playing} />, pool: () => <MediaBin {...poolProps} />, viewer: () => stageView(true), mixer: slotRef.M }
  const setPanel = (k: string, v: boolean) => { setBig(''); setHides({ ...hides, [mode]: { ...(hides[mode] || {}), [k]: v } }) }
  const stripC: StripCtx = { mode, hide, setHide: setPanel, ltab, setLtab, mixer: mixOn, setMixer: (v) => setPanel('MX', v) }
  const safe = vw.title || vw.action || vw.app, setSafe = (v: boolean) => setVw({ ...vw, title: v, action: v, app: v })
  const undress = (f: (n: Project, b?: Project) => void) => (n: Project, b?: Project) => (bypass ? f(dress(n, pRef.current!), b && dress(b, pRef.current!)) : f(n, b))
  /** The picture again, for a second window: no sound, nothing to drag. */
  const stageView = (dual: boolean) => <div className="fm-feed-in"><Stage p={shown!} media={media} t={t} playing={playing && shuttle === 1} sel={null} setSel={() => {}} setP={() => {}} commit={() => {}} pz="fit" flags={flags} second />
    {dual && <footer><b>{p.name}</b><span className="tc">{tc(t)} / {tc(total(p))}</span></footer>}</div>
  /** J (dir -1) and L (dir 1): start playing that way, or go faster (1x, 2x, 4x, 8x); K stops. */
  const shuttleGo = (dir: 1 | -1) => {
    startMeter()
    const cur = playing ? shuttleRef.current : 0
    const next = Math.sign(cur) === dir ? Math.min(8, Math.abs(cur) * 2) * dir : dir
    setShuttle(next); setPlaying(true)
  }
  const pickMode = (m: Mode) => { if (creator && m !== 'edit') { keepPro(true); setPro0(true); toast('This page is part of Pro Mode, which is on now. The switch at the top brings you back.') } setMode(m); setBig(''); setSheet(''); if (m === 'audio') setLtab('audio'); if (m === 'cut') setLtab('media') }
  /** pages with their own bottom part take the timeline's place */
  const own = mode === 'media' || mode === 'effects' || mode === 'color', classic = mode === 'edit' || mode === 'cut'
  // the timeline gives way on a low screen, so the viewer above keeps its buttons
  const tlV = Math.max(180, Math.min(tlH, winH - (hide.B || (mode !== 'cut' && mode !== 'audio') ? 450 : mode === 'cut' ? 560 : 620)))
  const botH = Math.min(pageH[mode] || PAGE_H[mode] || 360, Math.round(winH * 0.68))
  const resizePage = (e: React.PointerEvent) => {
    e.preventDefault(); const y0 = e.clientY; let h = botH
    const mv = (ev: PointerEvent) => { h = Math.max(200, Math.min(Math.round(innerHeight * 0.68), botH + y0 - ev.clientY)); setPageH((x) => ({ ...x, [mode]: h })) }
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); localStorage.setItem('fulato.pageH', JSON.stringify({ ...pageH, [mode]: h })) }
    addEventListener('pointermove', mv); addEventListener('pointerup', up)
  }
  /** The selected clip, or the one under the playhead. */
  const pickClip = () => {
    const st = starts(p)
    let i = sel?.kind === 'clip' || sel?.kind === 'trans' ? p.clips.findIndex((c) => c.id === sel.id) : -1
    if (i < 0) i = p.clips.findIndex((c, k) => tRef.current >= st[k] && tRef.current < st[k] + clipLen(c))
    return i < 0 ? null : p.clips[i]
  }
  /** Delete left (Q) / right (W): trim the selected item (or the clip under the playhead) up to the playhead. */
  const trimTo = (side: 'l' | 'r') => {
    const now = tRef.current, inside = 'Move the playhead inside the item first.'
    if (sel?.kind === 'text') {
      const x = p.texts.find((y) => y.id === sel.id); if (!x || now <= x.start + 0.05 || now >= x.start + x.dur - 0.05) return toast(inside, false)
      return commit({ ...p, texts: p.texts.map((y) => (y.id !== x.id ? y : side === 'l' ? { ...y, ...headBy(y, now - x.start), start: now, dur: x.start + x.dur - now } : { ...y, dur: now - x.start })) })
    }
    if (sel?.kind === 'adjust') {
      const j = (p.adjust || []).find((y) => y.id === sel.id); if (!j || now <= j.start + 0.05 || now >= j.start + j.dur - 0.05) return toast(inside, false)
      return commit({ ...p, adjust: (p.adjust || []).map((y) => (y.id !== j.id ? y : side === 'l' ? { ...y, ...headBy(y as Cuttable, now - j.start), start: now, dur: j.start + j.dur - now } : { ...y, dur: now - j.start })) })
    }
    if (sel?.kind === 'overlay') {
      const o = p.overlays.find((y) => y.id === sel.id); if (!o || now <= o.start + 0.05 || now >= o.start + o.dur - 0.05) return toast(inside, false)
      const d = now - o.start, isV = media[o.media]?.kind === 'video'
      return commit({ ...p, overlays: p.overlays.map((y) => (y.id !== o.id ? y : side === 'l' ? { ...y, ...headBy(y, d), start: now, dur: o.dur - d, in: isV ? o.in + d : o.in } : { ...y, dur: d })) })
    }
    if (sel?.kind === 'audio') {
      const a = p.audio.find((y) => y.id === sel.id); if (!a) return
      const cut = a.in + now - a.start; if (cut <= a.in + 0.05 || cut >= a.out - 0.05) return toast(inside, false)
      return commit({ ...p, audio: p.audio.map((y) => (y.id !== a.id ? y : side === 'l' ? { ...y, ...headBy(y as Cuttable, now - a.start), in: cut, start: now } : { ...y, out: cut })) })
    }
    const st = starts(p), i = p.clips.findIndex((c, k) => now > st[k] + 0.02 && now < st[k] + clipLen(c) - 0.02)
    if (i < 0) return toast('Move the playhead inside a clip first.', false)
    const c = p.clips[i], local = now - st[i], cut = c.in + local * c.speed
    hold({ ...p, clips: p.clips.map((y) => (y.id !== c.id ? y : side === 'l' ? { ...y, in: cut, ...trimAt(y, local, false) } : { ...y, out: cut, ...trimAt(y, local, true) })) })
    if (side === 'l' && vw.tl !== 'lock') seek(st[i])
    setSel({ kind: 'clip', id: c.id })
  }
  acts.current.trim = trimTo
  const derive = async (mid: string, op: string, at: number, label: string, to = 0) => {
    setBusy(label)
    try { const r = await post('/api/video/studio/derive', { media: mid, op, at, to }); const { id, ...m } = r.media; setMedia((x) => ({ ...x, [id]: m })); return [id, m as Media] as [string, Media] }
    catch (e) { err(e); return null } finally { setBusy('') }
  }
  const openCut = () => {
    if (sel?.kind === 'overlay') { setItab('video'); return setSheet('insp') }
    const c = pickClip(); if (!c) return noClip()
    setSel({ kind: 'clip', id: c.id }); setItab('video'); setVsub('cutout'); setSheet('insp')
  }
  const noClip = () => toast('Select a clip or move the playhead onto one.', false)
  const freeze = async () => {
    const c = pickClip(); if (!c) return noClip()
    const st = starts(p), i = p.clips.indexOf(c), local = Math.max(0, Math.min(clipLen(c) - 0.01, tRef.current - st[i]))
    const got = await derive(c.media, 'freeze', c.in + local * c.speed, 'Making a freeze frame…'); if (!got) return
    const cur = pRef.current!, k = cur.clips.findIndex((y) => y.id === c.id); if (k < 0) return
    const still: Clip = { id: uid(), media: got[0], in: 0, out: 2, speed: 1, volume: 1, fit: c.fit, look: c.look, tf: c.tf, fx: c.fx, fy: c.fy }
    const clips = [...cur.clips]
    if (local > 0.05 && local < clipLen(c) - 0.05) {
      const cut = c.in + local * c.speed
      clips.splice(k, 1, { ...c, out: cut, ...cutAt(c, local, true) }, still, { ...c, id: uid(), in: cut, trans: undefined, ...cutAt(c, local, false) })
    } else clips.splice(local <= 0.05 ? k : k + 1, 0, still)
    commit({ ...cur, clips }); setSel({ kind: 'clip', id: still.id }); toast('Freeze frame added (2 s)')
  }
  const reverse = async () => {
    const c = pickClip(); if (!c) return noClip()
    if (media[c.media]?.kind !== 'video') return toast('Only video clips can be reversed.', false)
    const got = await derive(c.media, 'reverse', 0, 'Reversing the clip…'); if (!got) return
    const D = got[1].duration, cur = pRef.current!
    commit({ ...cur, clips: cur.clips.map((y) => (y.id !== c.id ? y : { ...y, media: got[0], in: Math.max(0, D - y.out), out: Math.max(Math.max(0, D - y.out) + 0.1, Math.min(D, D - y.in)), orig: '' })) })
    toast('Clip reversed')
  }
  const stabilize = async (c: Clip, on: boolean) => {
    if (!on) { const cur = pRef.current!; if (c.orig) commit({ ...cur, clips: cur.clips.map((y) => (y.id === c.id ? { ...y, media: c.orig!, orig: '' } : y)) }); return }
    if (media[c.media]?.kind !== 'video' || isCut(media[c.media])) return toast(isCut(media[c.media]) ? 'Turn off Auto remove background first, then stabilise.' : 'Only video clips can be stabilised.', false)
    const got = await derive(c.media, 'stabilize', 0, 'Stabilising… this can take a minute'); if (!got) return
    const cur = pRef.current!
    commit({ ...cur, clips: cur.clips.map((y) => (y.id === c.id ? { ...y, media: got[0], orig: c.orig || c.media } : y)) }); toast('Clip stabilised')
  }
  /** Remove flicker, motion blur, face retouch: a new copy of the clip made on this PC (the original is kept for "Back to the original"). */
  const fixClip = async (op: string) => {
    const c = pickClip(); if (!c) return noClip()
    if (op === 'off') { if (c.orig) { mapClip(c, (y) => ({ ...y, media: c.orig!, orig: '' })); toast('Back to the original clip') } return }
    const m = media[c.media], fam = op.replace(/-.*/, '')
    if (!m || m.kind === 'audio' || (m.kind === 'image' && fam !== 'retouch')) return toast(fam === 'retouch' ? 'Pick a video or picture clip.' : 'Pick a video clip.', false)
    if (isCut(m)) return toast('Turn off Remove background first, then try again.', false)
    // the same fix again (another strength) starts from the original instead of stacking on the last result
    const same = { deflicker: /\sdeflickered\.mp4$/i, mblur: /\smotion blur \d\.mp4$/i, retouch: /\sretouch \d+-\d+(-[fsc]-\d+-\d+)?\.(mp4|png)$/i }[fam]
    const base = same?.test(m.name) && c.orig ? c.orig : c.media
    const part = fam === 'retouch' && phoneOnly()  // on a phone only the part that is used
    const got = await derive(base, op, part ? c.in : 0, fam === 'deflicker' ? 'Removing the flicker…' : fam === 'mblur' ? 'Adding motion blur…' : 'Retouching… about as long as the clip', part ? c.out : 0); if (!got) return
    const cur = pRef.current!
    commit({ ...cur, clips: cur.clips.map((y) => (y.id === c.id ? { ...y, media: got[0], orig: c.orig || c.media } : y)) })
    toast(fam === 'deflicker' ? 'Flicker removed' : fam === 'mblur' ? 'Motion blur added' : 'Retouched')
  }
  /** Color match: the selected clip (or every clip) gets a grade that makes it look like the reference clip. */
  const matchColor = async (refId: string, all: boolean) => {
    const cur = pRef.current!, ref = cur.clips.find((y) => y.id === refId); if (!ref) return
    const ok = (y: Clip) => y.id !== refId && ['video', 'image'].includes(media[y.media]?.kind || '') && !isCut(media[y.media])
    const one = all ? null : pickClip()
    if (!all && !one) return noClip()
    if (one && one.id === refId) return toast('Pick another clip as the reference.', false)
    const list = all ? cur.clips.filter(ok) : [one!].filter(ok)
    if (!list.length) return toast('Nothing to match.', false)
    setBusy(`Matching the colors (${list.length} ${list.length === 1 ? 'clip' : 'clips'})…`)
    try {
      const got: Record<string, Record<string, number>> = {}
      for (const y of list) {
        const r = await post('/api/video/studio/match', { media: y.media, in: y.in, out: y.out, ref: ref.media, ref_in: ref.in, ref_out: ref.out, ref_adjust: ref.look?.adjust || {} })
        got[y.id] = r.adjust
      }
      const now = pRef.current!
      commit({ ...now, clips: now.clips.map((y) => (got[y.id] ? { ...y, look: { ...(y.look || {}), adjust: { ...(y.look?.adjust || {}), ...got[y.id] } } } : y)) })
      toast(`Colors matched to ${media[ref.media]?.name || 'the reference'}${list.length > 1 ? ` on ${list.length} clips` : ''}. Fine-tune in Color.`)
    } catch (e) { err(e) } finally { setBusy('') }
  }
  /** Where the playhead is inside a clip's own file, in seconds (its start if the playhead is elsewhere). */
  const srcAt = (c: Clip) => {
    const cur = pRef.current!, i = cur.clips.indexOf(c), st0 = starts(cur)[i] ?? 0
    return +Math.max(c.in, Math.min(c.out - 0.05, c.in + Math.max(0, tRef.current - st0) * c.speed)).toFixed(2)
  }
  /** On-device AI tools: voice and music apart, sharper copy, text read aloud. */
  const aiTool = async (op: AiOp, o: { keep?: 'voice' | 'music' | 'both'; text?: string; voice?: string; speed?: number; mask?: string; clip?: string; shape?: string; prompt?: string } = {}) => {
    const needClip = op !== 'speak' || o.voice === 'clone'
    const c = needClip ? (o.clip && pRef.current!.clips.find((y) => y.id === o.clip)) || pickClip() : undefined
    if (needClip && !c) return noClip()
    const k = c ? media[c.media]?.kind : undefined
    if (op === 'separate' && k === 'image') return toast('Pick a clip with sound.', false)
    if (op === 'upscale' && k === 'audio') return toast('Pick a video or picture clip.', false)
    if (op === 'upscale' && isUp(media[c!.media])) return toast('This clip is already upscaled.', false)
    if ((op === 'remove' || op === 'expand') && k === 'audio') return toast('Pick a video or picture clip.', false)
    setBusy(op === 'separate' ? 'Splitting voice and music…' : op === 'upscale' ? 'Making it sharper… about 15 frames a second' : op === 'remove' ? 'Removing it from every frame… about 6 frames a second' : op === 'expand' ? 'Making the new space around it… about 30 seconds' : (o.voice === 'clone' || o.voice === 'bn') ? 'Making the voice… about 10 seconds a sentence' : 'Making the voice…')
    try {
      const r = await post(`/api/video/studio/tools/${op}`, op === 'speak' ? { text: o.text, voice: o.voice, speed: o.speed, ref: c?.media || '' }
        : op === 'remove' ? { media: c!.media, mask: o.mask, a: c!.in, b: c!.out }
        : op === 'expand' ? { media: c!.media, shape: o.shape, prompt: o.prompt || '', t: srcAt(c!) } : { media: c!.media })
      if (r?.error) throw new Error(r.error)
      const put = (x: any) => { const { id, ...m } = x; setMedia((y) => ({ ...y, [id]: m })); return [id, m as Media] as [string, Media] }
      const cur = pRef.current!
      if (op === 'speak') {
        const [id, m] = put(r.media), a: Aud = { id: uid(), media: id, start: +tRef.current.toFixed(3), in: 0, out: m.duration, volume: 1 }
        commit({ ...cur, audio: [...cur.audio, a] }); setSel({ kind: 'audio', id: a.id }); toast('Voice added at the playhead')
      } else if (op === 'separate') {
        const keep = o.keep || 'voice', i = cur.clips.findIndex((y) => y.id === c!.id), at = starts(cur)[i] ?? 0
        const add: Aud[] = []
        for (const part of ['voice', 'music'] as const) {
          const [id] = put(r.media[part === 'voice' ? 'vocals' : 'music'])
          if (keep === part || keep === 'both') add.push({ id: uid(), media: id, start: +at.toFixed(3), in: c!.in, out: c!.in + clipLen(c!) * c!.speed, volume: 1 })
        }
        commit({ ...cur, clips: cur.clips.map((y) => (y.id === c!.id ? { ...y, volume: 0 } : y)), audio: [...cur.audio, ...add] })
        toast(keep === 'both' ? 'Voice and music are now on their own tracks' : keep === 'voice' ? 'Music removed: the voice is on its own track' : 'Voice removed: the music is on its own track')
      } else {
        const [id] = put(r.media)
        commit({ ...cur, clips: cur.clips.map((y) => (y.id === c!.id ? { ...y, media: id, orig: c!.orig || c!.media } : y)) })
        toast(op === 'remove' ? 'Removed from the whole clip. Undo brings it back.' : op === 'expand' ? `Clip expanded to ${o.shape}. Undo brings it back.` : 'Clip upscaled: twice as big and sharper')
      }
    } catch (e) { err(e) } finally { setBusy('') }
  }
  const cutBg = async (c: Clip, on: boolean, main = false) => {
    const cur0 = pRef.current!
    if (!on) {
      if (c.orig) commit({ ...cur0, clips: cur0.clips.map((y) => (y.id === c.id ? { ...y, media: c.orig!, orig: '' } : y)) })
      return
    }
    const k = media[c.media]?.kind
    if (k !== 'video' && k !== 'image') return toast('Pick a video or picture clip.', false)
    const src = (c.orig && isCut(media[c.media]) && c.orig) || c.media
    const got = await derive(src, main ? 'cutout-main' : 'cutout', 0, k === 'video' ? 'Removing the background… about 2 seconds for each second of video' : 'Removing the background…'); if (!got) return
    const cur = pRef.current!
    commit({ ...cur, clips: cur.clips.map((y) => (y.id === c.id ? { ...y, media: got[0], orig: c.orig || c.media } : y)) }); toast('Background removed')
  }
  const autoColor = async (c: Clip, on: boolean) => {
    const adj: Record<string, number> = { ...(c.look?.adjust || {}) }
    if (on) { try { Object.assign(adj, await autoAdjust(c.media)) } catch { return toast('Could not read the picture for Auto color.', false) } }
    else { delete adj.exposure; delete adj.contrast; delete adj.saturation }
    const cur = pRef.current!
    commit({ ...cur, clips: cur.clips.map((y) => (y.id === c.id ? { ...y, look: { ...(y.look || {}), adjust: adj }, tf: { ...tfOf(y), auto: on } } : y)) })
  }
  const mirror = () => {
    const c = pickClip(); if (!c) return noClip()
    commit({ ...p, clips: p.clips.map((y) => (y.id === c.id ? { ...y, tf: { ...tfOf(y), fh: !tfOf(y).fh } } : y)) }); setSel({ kind: 'clip', id: c.id })
  }
  const crop = () => { const c = pickClip(); if (!c) return noClip(); setSel({ kind: 'clip', id: c.id }); setItab('video'); setVsub('mask') }
  const snapshot = async () => {
    const c = pickClip(); if (!c) return noClip()
    const st = starts(p), i = p.clips.indexOf(c), local = Math.max(0, Math.min(clipLen(c) - 0.01, tRef.current - st[i]))
    if (await derive(c.media, 'freeze', c.in + local * c.speed, 'Saving the frame…')) { setLtab('media'); toast('Frame saved to the Media Pool') }
  }
  const zoomFit = () => {
    const tl = document.querySelector<HTMLElement>('[data-tl-scroll]'), w = tl ? tl.clientWidth - (tl.querySelector<HTMLElement>('.nle-heads')?.offsetWidth || 0) : 800
    setZoom(Math.max(6, Math.min(300, (w - 40) / Math.max(1, dur))))
  }
  const voice = async () => {
    if (recRef.current) { recRef.current.r.stop(); return }
    const row = arm || 0; if (rowFlags(flags, 'A', row).lock) return toast('That track is locked. Unlock it to record on it.', false)
    let stream: MediaStream
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: micOf({ echoCancellation: true, noiseSuppression: true }) }) }
    catch { return toast('The microphone is not available. Allow it and try again.', false) }
    const r = new MediaRecorder(stream), o = { r, chunks: [] as Blob[], at: tRef.current }
    recRef.current = o
    r.ondataavailable = (e) => { if (e.data.size) o.chunks.push(e.data) }
    r.onstop = async () => {
      stream.getTracks().forEach((x) => x.stop()); recRef.current = null; setRecOn(false); setPlaying(false)
      if (!o.chunks.length) return
      setBusy('Saving the voice-over…')
      try {
        const wav = await toWav(new Blob(o.chunks, { type: r.mimeType || 'audio/webm' }))
        const j = await sendFile(wav, `Voice-over ${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.wav`)
        const { id, ...m } = j.media; setMedia((x) => ({ ...x, [id]: m }))
        const cur = pRef.current!, a: Aud = { id: uid(), media: id, start: o.at, in: 0, out: m.duration, volume: 1, ...(row ? { row } : {}) }
        commit({ ...cur, audio: [...cur.audio, a] }); setSel({ kind: 'audio', id: a.id }); toast('Voice-over added')
      } catch (e) { err(e) } finally { setBusy('') }
    }
    r.start(); setRecOn(true); startMeter(); setPlaying(true)
  }
  const vflags: Flags = recOn ? { ...flags, V: { ...flags.V, mute: true }, O: { ...flags.O, mute: true }, A: { ...flags.A, mute: true }, rows: Object.fromEntries([...new Set([...Object.keys(flags.rows || {}), ...(p?.audio || []).filter((a) => a.row).map((a) => 'A' + (a.row! + 1)), ...(p?.overlays || []).filter((o) => (o as any).row).map((o) => 'O' + ((o as any).row + 1))])].map((k) => [k, { ...flags.rows?.[k], mute: true }])) } as Flags : flags  // silent while recording, so the microphone does not hear the film
  const razor = (s: Sel, at: number) => { setPlaying(false); seek(at); setSel(s); split(s, at) }
  const dropMedia = (mid: string, lane: Lane, at: number) => {
    const m = media[mid]; if (!m || !p) return
    if (lane === 'O' && m.kind !== 'audio') { tRef.current = at; return addOverlay(mid, m) }
    if (m.kind === 'audio') { commit({ ...p, audio: [...p.audio, { id: uid(), media: mid, start: Math.max(0, at), in: 0, out: m.duration, volume: 1 }] }); return }
    seek(at); addMedia(mid, m)
  }
  const kl = (id: string, _d = '') => (keyMap[id] || []).slice(0, 1).map(keyLabel).join('')
  const zoomBy = (k: number) => setZoom((z) => Math.max(6, Math.min(300, z * k)))

  const fromSource = (how: string) => { if (!emit('source', how)) { emit('source-gone'); toast('Open a file in the source viewer first: double-click it in the Media Pool, then mark the part you want.', false) } }
  const nameBox = <div className="nh-name min-w-0 leading-tight">
          <input aria-label="Project name" maxLength={40} title={`${p.name} (click to rename)`} className="block bg-transparent font-medium text-[14px] outline-none rounded px-1 -mx-1 border border-transparent hover:border-[var(--nle-line)] focus:border-[var(--nle-acc-hi)] min-w-0 w-[clamp(120px,17vw,300px)] text-ellipsis overflow-hidden"
            value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} onBlur={() => commit(p)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
          <div className={`text-[11px] ${saved === 'unsaved' ? 'text-amber-300' : 'text-[var(--nle-t3)]'}`}>{saved === 'saved' ? 'Saved' : saved === 'saving' ? 'Saving…' : 'Unsaved changes'}</div>
        </div>
  const sourceView = (dock = false) => <SourceView key={`${source}@${srcFrom}`} from={srcFrom} dock={dock} src={mediaUrl(`/api/video/studio/media/${source}/file`)} name={media[source].name} dur={media[source].duration} audio={media[source].kind === 'audio'} touch={TOUCH} close={() => setSource('')} place={(a, b, how) => placePart(source, a, b, how)} />

  return (
    <motion.div data-creator={creator || undefined} className="nle fixed inset-0 z-[60] flex flex-col pt-safe pb-safe select-none" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <MenuHost c={{ count, tear, tree, hold, readAgain: () => { clearTimeout(saveTimer.current); past.current = [...past.current, pRef.current!]; future.current = []; setSel(null); setTry((x) => x + 1); toast('The newer version is open. Undo goes back to yours.') }, p, pid, mode, ids, sel, media, t, tRef, pRef, past, future, pickClip, setSel, setMulti, commit, setP, persist, whole, saveNow, onOpen: onOpen || (() => {}), onClose, onHome, setMedia, setBusy, busy, vw, setVw, flags, setFlags, compound, breakApart, openCompound, insideOn, ATTR_GROUPS, stageView, pickMode, hides, hide: hides[mode] || {}, setHides,
        scopes, setScopes: (v: boolean) => { localStorage.setItem('nle.scopes', v ? '1' : '0'); setScopes(v) }, big, setBig, tlH, setTlH: setTlHs, pageH, setPageH: (v: Record<string, number>) => { setPageH(v); localStorage.setItem('fulato.pageH', JSON.stringify(v)) }, pz, setPz, keyMap, setKeyMap, keysOpen, setKeysOpen, seek: (v: number) => { setPlaying(false); seek(v) }, runAi, tool, setTool, dyn, toggleDyn, snap, setSnap, dropMedia, posLock, togglePosLock: () => { posFrom.current = null; setPosLock(!posLock) }, loop, setLoop, playing, setPlaying, playToggle, shuttleGo,
        stopAt: () => { until.current = null; setShuttle(1) }, playSpan, grid, setGrid, bypass, setBypass, compare, setCompare, undo, redo, openCut, openSource, reverse, freeze, setLtab, setSheet, setItab, openMarks, jumpMark, proxyOn, setProxy: (v: boolean) => { localStorage.setItem('nle.proxy', v ? '1' : '0'); setProxyOn(v) }, exactPreview, phone: phoneOnly(), remove, trimTo, more, split, swapSel, addText, stageBox, box, setBox, setZoom, live0: before0, zoomBy, zoomFit, switchAngle, mcAt, mob, slot: burger, mixer: mixOn, setMixer: (v: boolean) => setPanel('MX', v), dual: dualOn, setDual: (v: boolean) => setPanel('DV', v), dur, exporting, doExport }} />
      {/* top bar */}
      {!cinema && <header className="nle-head relative z-[700] grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 px-2 h-12 bg-[var(--nle-panel)] border-b border-[var(--nle-line)] shrink-0">
        <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-1 shrink-0">
          {onHome && <HomeButton title="Home (your work is saved)" onClick={() => { onClose(); onHome() }} />}
          <BackTo onClick={onClose} label="Projects" title="Back to your projects" />
          {mob && <span ref={setBurger} className={creator ? 'hidden' : 'contents'} />}
        </div>
        {pro && !mob && <PageStrip side="l" c={stripC} />}
        {creator && !mob && <div className="cr-undo"><button className="nle-icon" title="Undo (Ctrl+Z)" onClick={undo} disabled={!past.current.length}><Undo2 size={17} /></button>
          <button className="nle-icon" title="Redo (Ctrl+Y)" onClick={redo} disabled={!future.current.length}><Redo2 size={17} /></button></div>}
        {mob && nameBox}
        </div>
        {mob ? <span /> : nameBox}
        <div className="flex items-center gap-2 justify-end min-w-0">
        {pro && !mob && <PageStrip side="r" c={stripC} />}
        <ProSwitch on={pro} set={setPro} />
        {busy && <span role="status" title={busy} className="nh-busy relative hidden md:inline-flex shrink-0 items-center gap-1.5 h-7 pl-2.5 pr-3 max-w-[240px] rounded-full overflow-hidden text-[12px] text-[var(--nle-t1)] bg-[var(--nle-panel)] border border-[var(--nle-line)]">
          <Loader2 size={13} className="animate-spin shrink-0 text-[var(--nle-acc-hi)]" /><span className="truncate">{busy}</span>
          <span className="absolute left-0 right-0 bottom-0 h-[2px] overflow-hidden"><i className="block h-full w-1/3 bg-[var(--nle-acc-hi)] animate-[fx-busy_1.2s_ease-in-out_infinite]" /></span></span>}
        {recOn && <span className="inline-flex items-center gap-1.5 text-[12px] text-rose-300"><span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />Recording{arm !== null && ` on ${rowFlags(flags, 'A', arm).name || `Audio ${arm + 1}`}`}</span>}
        <div className="nh-hist hidden md:flex items-center shrink-0">
          <HistoryMenu pid={pid} onRestore={(q) => { commit(q, p); toast(`Went back to that version. ${say('Ctrl+Z', 'Undo')} brings your edit back.`) }} />
        </div>
        {EDITION.Review && !insideOn && <EDITION.Review pid={pid} t={t} ids={multi.length ? multi : sel ? [sel.id] : []} seek={(v) => { setPlaying(false); seek(v) }} save={saveNow} pro={pro} />}
        {mob && pro && <HistoryMenu pid={pid} onRestore={(q) => { commit(q, p); toast(`Went back to that version. ${say('Ctrl+Z', 'Undo')} brings your edit back.`) }} />}
        {exporting
          ? <button className="hud-btn" onClick={() => post(`/api/video/studio/projects/${pid}/cancel`, {}).catch(err)}><XCircle size={15} />Stop export</button>
          : insideOn ? <div className="flex items-center gap-1.5">
            <span className="hidden md:inline text-[12px] text-[var(--nle-acc-hi)]">Inside a compound clip</span>
            <button className="hud-btn" disabled={!!busy} onClick={() => closeCompound(false)} title="Leave without the changes">Discard</button>
            <button className="btn btn-primary !h-9 !px-4 text-sm" disabled={!!busy} onClick={() => closeCompound(true)}><Check size={15} />Done</button></div>
          : !mob && !phoneOnly() ? <button className="btn btn-primary nh-quick !h-8 !px-3.5 text-[12.5px] shrink-0" title={tr('Quick Export')} onClick={() => (p.clips.length || p.audio.length ? emit('open', ['quick']) : toast('Add a clip to the timeline first.', false))}><Upload size={14} />{tr('Quick Export')}</button>
          : <ExportMenu onPick={doExport} t={t} dur={dur} span={selSpan()} cover={p.cover} setCover={(v) => commit({ ...p, cover: v })}
            lufs={p.master?.lufs} setLufs={(v) => commit({ ...p, master: v ? { lufs: v } : {} })} short={Math.min(p.w, p.h)} aspect={p.w * 16 === p.h * 9 ? '9:16' : p.w * 9 === p.h * 16 ? '16:9' : p.w === p.h ? '1:1' : p.w * 5 === p.h * 4 ? '4:5' : ''} />}
        </div>
      </header>}
      {mob && pro && <nav role="tablist" aria-label="Pages" className="nle-pages is-mob">{MODES.map(([k]) => <button key={k} role="tab" aria-selected={mode === k} onClick={(e) => { pickMode(k); e.currentTarget.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }) }}>{PAGE_NAMES[k]}</button>)}</nav>}
      {keysOpen && <KeysWin map={keyMap} set={(m, k) => { saveKeys(m, k); setKeyMap(loadKeys()) }} close={() => setKeysOpen(false)} />}
      <AnimatePresence>{(mob || mode !== 'deliver') && (exporting || (exCard && (ex.status === 'done' || ex.status === 'error'))) && (
        <motion.div key="exp" initial={{ opacity: 0, y: -12, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -12 }}
          className={`nle-excard fixed right-3 sm:right-5 ${mob ? 'top-16' : 'top-[86px]'} z-[80] w-[min(380px,calc(100vw-24px))]`}>
          {exporting ? <Working compact title={ex.batch ? `Exporting ${ex.batch.aspect || ''} · ${ex.batch.i} of ${ex.batch.of}` : 'Exporting your video'} step={ex.step || 'Getting ready'} pct={ex.pct ?? 0}
            steps={['Prepare', 'Render frames', 'Encode']} at={(ex.pct || 0) < 3 ? 1 : (ex.pct || 0) < 92 ? 2 : 3}><Load use={ex.use} /></Working>
            : ex.status === 'done' ? (
              <div className="rounded-2xl bg-[color:#14161d] ring-1 ring-emerald-400/30 p-4">
                <div className="flex items-start gap-3">
                  <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 14 }}
                    className="w-10 h-10 rounded-full grid place-items-center bg-emerald-400/15 text-emerald-300 shrink-0"><CircleCheck size={22} /></motion.div>
                  <div className="min-w-0 flex-1">
                    <div className="text-white font-medium">{/\.m4a$/i.test(ex.output || '') ? 'Your sound is ready' : /\.gif$/i.test(ex.output || '') ? 'Your GIF is ready' : 'Your video is ready'}</div>
                    {ex.batch && ex.batch.of > 1 ? <div className="text-[11px] text-slate-400 space-y-0.5 mt-0.5">{[...ex.batch.files, ex.output || ''].map((f) => (
                      <div key={f} className="truncate" title={f}>{f.split(/[\\/]/).pop()}</div>))}</div>
                      : <div className="text-[11px] text-slate-400 truncate" title={ex.output}>{(ex.output || '').split(/[\\/]/).pop()}{ex.cover ? " + cover picture" : ""}</div>}
                    {busiest(ex.peak) && <div className="text-[11px] text-slate-500 mt-1">{busiest(ex.peak)}</div>}
                    {ex.health && <HealthBox x={ex.health} go={(t) => { setPlaying(false); seek(t) }} />}
                  </div>
                  <button className="p-1 text-slate-500 hover:text-white" onClick={() => setExCard(false)}><X size={15} /></button>
                </div>
                <button className="mt-3 w-full h-9 rounded-xl bg-white text-black text-sm flex items-center justify-center gap-1.5 hover:bg-slate-200"
                  onClick={() => post(`/api/video/studio/projects/${pid}/reveal`, {}).catch(err)}>{phoneOnly() ? <><Share2 size={15} />Share</> : <><FolderOpen size={15} />Show in folder</>}</button>
              </div>
            ) : (
              <div className="rounded-2xl bg-[color:#1a0d12] ring-1 ring-rose-400/30 p-4 flex gap-3">
                <div className="min-w-0 flex-1"><div className="text-rose-200 font-medium">Export did not finish</div><div className="text-[11px] text-slate-400 break-words mt-0.5">{ex.error}</div></div>
                <button className="p-1 text-slate-500 hover:text-white self-start" onClick={() => setExCard(false)}><X size={15} /></button>
              </div>
            )}
        </motion.div>
      )}</AnimatePresence>

      <div className={`flex-1 min-h-0 flex ${mob ? 'flex-col p-1.5' : 'flex-row gap-2 p-2'}`}>
        {!mob && (mode === 'effects' || mode === 'color' || mode === 'media' || mode === 'deliver') && <div ref={slotRef.L} className="st-side" hidden={hide.L} data-page={mode} />}
        {mode === 'photo' && <div ref={slotRef.F} className="flex-1 min-w-0 min-h-0" />}
        {(classic || mode === 'audio') && (mob || !hide.L) && <MobSheet mob={mob} open={sheet === 'left'} close={() => setSheet('')} title={(creator && CREATOR_TABS.find(([k]) => k === creatorTab(ltab))?.[1]) || (RAIL.find(([k]) => k === ltab)?.[1] as string) || 'AI Tools'}>
        <LeftPanel creator={creator} setP={setP} onAuto={autoColor} bare={mob} tab={ltab} setTab={setLtab} sel={sel} setSel={setSel} at={t} busy={busy} onCut={cutBg} onOpenCut={openCut} onAi={aiTool} onFix={fixClip} onMatch={matchColor} media={media} setMedia={setMedia} onAdd={addMedia} onOverlay={addOverlay} onSource={(id) => openSource(id)} onText={addText} pid={pid} onNest={nestProject} onMulticam={makeMulticam} setPeek={setPeek}
          p={p} ai={ai} run={runAi} commit={commit} beats={beats} latest={() => pRef.current!} seek={(v) => { setPlaying(false); seek(v) }} />
        </MobSheet>}
        {dualOn && <section className="nle-panel v1" aria-label={mode === 'edit' ? 'Source viewer' : 'Viewer 1'}>{mode === 'effects' ? <div ref={slotRef.S} className="v1-in" /> : source && media[source] ? sourceView(true)
          : <><header className="v1-h"><span><b>Source</b></span><button className="nle-icon" title="Close the source viewer" aria-label="Close the source viewer" onClick={() => setPanel('DV', false)}><X size={14} /></button></header><div className="v1-b"><p>Double-click a file in the Media Pool to look at it here and choose a part.</p></div></>}</section>}
        <section ref={stageBox} className={`nle-panel flex-1 min-w-0 ${mob && own ? 'min-h-[180px]' : 'min-h-[220px]'} flex-col overflow-hidden ${mode === 'photo' ? 'hidden' : 'flex'}`}>
          <div className="nle-progbar flex items-center gap-2 px-3 h-11 border-b border-[var(--nle-line)] shrink-0 overflow-x-auto scroll-thin">
            {pro && !mob && (mode === 'edit' || mode === 'effects') && <button className="nle-icon shrink-0" aria-pressed={dualOn} title={mode === 'edit' ? 'Two viewers: the source beside the timeline' : 'Two viewers: the chosen node beside the finished picture'} aria-label="Two viewers" onClick={() => setPanel('DV', !dualOn)}><Columns2 size={15} /></button>}
            <span className="text-[13px] font-medium whitespace-nowrap">{mode === 'effects' ? 'MediaOut' : mode === 'edit' && dualOn ? 'Timeline' : 'Program'} <span className="nle-tbl text-[var(--nle-t3)] font-normal">· {aspect}</span></span>
            <div className="flex-1" />
            {pro && <><button className="hud-btn !h-7 whitespace-nowrap" aria-pressed={grid} onClick={() => setGrid(!grid)} title="Rule-of-thirds grid and centre lines" aria-label="Grid">
              <Grid3x3 size={13} /><span className="nle-tbl">Grid</span></button>
            <button className="hud-btn !h-7 whitespace-nowrap" aria-pressed={safe} onClick={() => setSafe(!safe)} title="Show safe areas: titles inside the yellow line; on phones keep clear of the red app-button area" aria-label="Safe zone">
              <ScanIcon size={13} /><span className="nle-tbl">Safe Zone</span></button></>}
            <button className="hud-btn !h-7 whitespace-nowrap" aria-pressed={compare} onClick={() => setCompare(!compare)} title="Before / after the color grade, split down the middle (\\)" aria-label="Before and after">
              <Blend size={13} /><span className="nle-tbl">Before/After</span></button>
            {pro && <button className="hud-btn !h-7 whitespace-nowrap" aria-pressed={scopes} onClick={() => { localStorage.setItem('nle.scopes', scopes ? '0' : '1'); setScopes(!scopes) }}
              title="Scopes: waveform, RGB parade, vectorscope and histogram of the picture" aria-label="Scopes"><Activity size={13} /><span className="nle-tbl">Scopes</span></button>}
            <select aria-label="Preview zoom" className="nle-tbw field !h-7 !min-h-0 !py-0 !w-20 !text-xs" value={String(pz)} onChange={(e) => setPz(e.target.value === 'fit' ? 'fit' : (+e.target.value as 0.5 | 1))}>
              <option value="fit">Fit</option><option value="0.25">25%</option><option value="0.5">50%</option><option value="1">100%</option><option value="2">200%</option>{pz !== 'fit' && ![0.25, 0.5, 1, 2].includes(pz) && <option value={String(pz)}>{Math.round(pz * 100)}%</option>}
            </select>
            {!dualOn && <span className="nle-tbw tc text-[12px] text-[var(--nle-t2)] pl-1 whitespace-nowrap">{tc(t)} <span className="nle-tbt text-[var(--nle-t3)]">/ {tc(dur)}</span></span>}
          </div>
          <div className="flex-1 min-h-0 flex">
            <div data-monitor className="relative flex-1 min-w-0 min-h-0 flex" style={vw.cb ? { filter: `url(#fl-cb-${vw.cb})` } : undefined}>{vw.cb && <span className="fv-cb">{({ prot: 'Protanopia', deut: 'Deuteranopia', trit: 'Tritanopia' } as any)[vw.cb]}</span>}<Frame on={mode === 'deliver'} p={shown!}>{(fp, tight) => <Stage p={fp} tight={tight} media={media} t={t} playing={playing && shuttle === 1} sel={sel} setSel={setSel} setP={undress(setP)} commit={undress(commit)} grid={grid} pz={pz} flags={vflags} vw={vw} compare={compare} peek={peek}
              scan={ai?.status === 'running' ? ai.step || 'Working…' : ''} />}</Frame><div ref={slotRef.O} className="absolute inset-0 pointer-events-none z-[20]" /></div>
            {pro && scopes && !mob && mode !== 'color' && !scopeFar && <Scopes box={stageBox} t={t} playing={playing} />}
            {pro && !mob && mode !== 'audio' && mode !== 'deliver' && !hide.V && (mode !== 'edit' || !!hide.T) && <VuMeter on={playing} />}
          </div>
          {!mob && mode === 'deliver' && <div ref={slotRef.G} className="shrink-0" />}
          <div className="flex items-center gap-1 h-12 px-2 border-t border-[var(--nle-line)] shrink-0">
            <div className="flex-1 min-w-0 flex items-center gap-0.5">{dualOn && <span className="tc text-[11.5px] text-[var(--nle-t2)] whitespace-nowrap pl-1.5">{tc(t)}</span>}{mob && <>
              <span className="tc text-[11px] text-[var(--nle-t2)] whitespace-nowrap">{tc(t).slice(3, 8)} <span className="text-[var(--nle-t3)]">/ {tc(dur).slice(3, 8)}</span></span></>}</div>
            <button className="nle-icon" title="Go to start (Home)" onClick={() => { setPlaying(false); seek(0) }}><SkipBack size={16} /></button>
            {!mob && <button className="nle-icon" title="Previous frame (←)" onClick={() => { setPlaying(false); seek(tRef.current - 1 / FPS) }}><StepBack size={16} /></button>}
            <button className="nle-icon mx-1 !text-[var(--nle-t1)]" title="Play / pause (Space)" onClick={playToggle}>{playing ? <Pause size={17} /> : <Play size={17} className="ml-0.5" />}</button>
            {!mob && <button className="nle-icon" title="Next frame (→)" onClick={() => { setPlaying(false); seek(tRef.current + 1 / FPS) }}><StepForward size={16} /></button>}
            <button className="nle-icon" title="Go to end (End)" onClick={() => { setPlaying(false); seek(dur) }}><SkipForward size={16} /></button>
            <div className="flex-1 flex justify-end gap-0.5">
              {mob && <><button className="nle-icon" title="Undo" onClick={undo} disabled={!past.current.length}><Undo2 size={15} /></button>
                <button className="nle-icon" title="Redo" onClick={redo} disabled={!future.current.length}><Redo2 size={15} /></button></>}
              {!mob && <button className="nle-icon" aria-pressed={loop} title="Loop playback" onClick={() => setLoop(!loop)}><Repeat size={15} /></button>}
              {!mob && <button className="nle-icon" title="Snapshot: save this frame to the Media Pool" onClick={snapshot} disabled={!!busy}><Camera size={15} /></button>}
              {pro && hasBig && <button className={'hud-btn !h-7 !px-2 !text-[11px] ' + (proxyOn ? '!text-[var(--nle-acc-hi)]' : '')} aria-pressed={proxyOn}
                title={proxyOn ? 'Proxy on: big videos play from a small copy while you edit. Export always uses the originals.' : 'Proxy off: big videos play at full size.'}
                onClick={() => { localStorage.setItem('nle.proxy', proxyOn ? '0' : '1'); setProxyOn(!proxyOn) }}>
                {proxyMaking ? <Loader2 size={12} className="animate-spin" /> : null}Proxy</button>}
              <button className="nle-icon" title="Full screen preview (Esc to leave)" onClick={() => stageBox.current?.requestFullscreen?.().catch(() => {})}><Maximize size={15} /></button>
            </div>
          </div>
          {!mob && mode === 'deliver' && <div ref={slotRef.C} className="shrink-0" />}
        </section>
        {!mob && !classic && mode !== 'photo' && <div ref={slotRef.R} hidden={hide.R} className={`st-side is-right ${mode === 'color' || mode === 'effects' ? 'is-wide' : mode === 'audio' ? 'is-mix' : ''}`} data-page={mode} />}
        {classic && (mob || !hide.R) && <MobSheet mob={mob} open={sheet === 'insp'} close={() => setSheet('')} title="Edit">
        <Inspector simple={creator} bare={mob} tab={itab} setTab={setItab} p={p} media={media} sel={sel} setP={setP} commit={commit} onSplit={() => split()} onDelete={remove} onDuplicate={duplicate}
          t={t} vsub={vsub} setVsub={setVsub} busy={busy} onStab={stabilize} onAuto={autoColor} onCut={cutBg} onRamp={rampClip} onRenest={renest} onAngle={switchAngle} onTrack={trackItem} />
        </MobSheet>}
      </div>
      {own && <div className="st-bottom" hidden={hide.B} style={{ height: mob ? '52dvh' : botH }}>
        {!mob && <div role="separator" aria-orientation="horizontal" aria-label="Resize this part" title="Drag to make this part taller or shorter" className="absolute -top-1.5 inset-x-0 h-3 cursor-row-resize z-10 group" onPointerDown={resizePage}><div className="mx-auto mt-1 w-12 h-1 rounded-full bg-[var(--nle-line)] group-hover:bg-[var(--nle-acc-hi)]" /></div>}
        <div ref={slotRef.B} className="flex-1 min-h-0 min-w-0 flex" /></div>}
      {!own && mode !== 'edit' && mode !== 'photo' && <div ref={slotRef.X} className="shrink-0" hidden={cinema} />}
      {(mode !== 'edit' || mixOn || mixFar) && <Suspense fallback={null}><Pages arm={arm} setArm={setArm} recording={recOn} mixer={mixOn} setMixer={(v) => setPanel('MX', v)} setDual={(v) => setPanel('DV', v)} page={mode} slots={slot} p={p} media={media} setMedia={setMedia} pid={pid} t={t} dur={dur} playing={playing} sel={sel} setSel={setSel} setP={setP} commit={commit} pRef={pRef} tRef={tRef} mob={mob} stage={stageBox}
        seek={(v) => { setPlaying(false); seek(v) }} busy={busy} setBusy={setBusy} derive={derive} addMedia={addMedia} addOverlay={addOverlay} split={() => split()} doExport={doExport} placePart={placePart} setMode={pickMode} play={playToggle} rate={(r) => { startMeter(); setShuttle(r); setPlaying(true) }} openSource={openSource} exporting={exporting} zoomFit={zoomFit} saveNow={saveNow} /></Suspense>}

      {/* timeline */}
      {!own && mode !== 'photo' && <div hidden={hide.T || (mode === 'deliver' && !mob)} className="border-t border-[var(--nle-line)] shrink-0 bg-[var(--nle-panel)] relative">
        <div role="separator" aria-orientation="horizontal" aria-label="Resize the timeline" title="Drag to make the timeline taller or shorter (double-click to reset)" tabIndex={0}
          className="absolute -top-1.5 inset-x-0 h-3 cursor-row-resize z-10 group" onPointerDown={resizeTl} onDoubleClick={() => { setTlH(300); localStorage.setItem('fulato.tlH', '300') }}
          onKeyDown={(e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); setTlH((h) => { const n = Math.max(200, Math.min(640, h + (e.key === 'ArrowUp' ? 20 : -20))); localStorage.setItem('fulato.tlH', String(n)); return n }) } }}>
          <div className="mx-auto mt-1 w-12 h-1 rounded-full bg-[var(--nle-line)] group-hover:bg-[var(--nle-acc-hi)]" /></div>
        <div className="nle-tbar" hidden={hide.K} role="toolbar" aria-label="Timeline tools">
          {creator ? <>
          <button className="nle-split" title="Split at the playhead (S)" onClick={() => split()}><Scissors size={15} />Split{!TOUCH && <kbd>S</kbd>}</button>
          <button className="nle-alltools" title="Take away everything up to the playhead (Q)" onClick={() => trimTo('l')}><ArrowLeftToLine size={15} />Cut start</button>
          <button className="nle-alltools" title="Take away everything after the playhead (W)" onClick={() => trimTo('r')}><ArrowRightToLine size={15} />Cut end</button>
          <button className="nle-alltools" title="Delete the selected item (Del)" onClick={remove} disabled={!sel}><Trash2 size={15} />Delete</button>
          <span className="nle-sep" />
          <button className="nle-alltools" title="Add text at the playhead (T)" onClick={addText}><Type size={15} />Text</button>
          <button className={`nle-alltools ${recOn ? '!text-rose-400' : ''}`} aria-pressed={recOn} title={recOn ? 'Stop recording' : 'Record your voice from the playhead'} onClick={voice} disabled={!!busy && !recOn}><Mic size={15} />{recOn ? 'Stop' : 'Voice'}</button>
          <div className="flex-1 min-w-4" />
          <button className="nle-icon" title="Zoom to fit the whole video" onClick={zoomFit}><MoveHorizontal size={16} /></button>
          <button className="nle-icon" title="Zoom out" onClick={() => zoomBy(1 / 1.4)}><Minus size={15} /></button>
          <button className="nle-icon" title="Zoom in" onClick={() => zoomBy(1.4)}><Plus size={15} /></button>
          </> : <>
          {!mob && <><button className="nle-icon" title="Undo (Ctrl+Z)" onClick={undo} disabled={!past.current.length}><Undo2 size={16} /></button>
          <button className="nle-icon" title="Redo (Ctrl+Y)" onClick={redo} disabled={!future.current.length}><Redo2 size={16} /></button>
          <span className="nle-sep" /></>}
          <button className="nle-split" title={link ? 'Split every track at the playhead (S)' : 'Split at the playhead (S)'} onClick={() => split()}><Scissors size={15} />Split{!TOUCH && <kbd>S</kbd>}</button>
          {mob && <button className="nle-icon shrink-0" title="More: copy, paste, compound clip, presets" aria-label="More for the selected item" disabled={!sel} onClick={() => setMenu({ x: 0, y: 9999 })}><MoreHorizontal size={18} /></button>}
          <span className="nle-sep" />
          <div className="nle-tgroup" role="radiogroup" aria-label="Edit tool">
            {TOOLS.filter(([k]) => !mob || (k !== 'hand' && k !== 'zoom')).map(([k, name, key, what]) => {
              const Ic = { select: MousePointer2, trim: UnfoldHorizontal, track: ChevronsRight, stretch: Gauge, razor: Slice, roll: Columns2, slip: ArrowLeftRight, slide: ChevronsLeftRight, hand: Hand, zoom: ZoomIn }[k]
              return <button key={k} role="radio" aria-checked={tool === k} aria-label={name} className="nle-icon" title={`${name}${kl(k, key) ? ` (${kl(k, key)})` : ''}: ${what}`} onClick={() => setTool(k)}><Ic size={16} /></button>
            })}
          </div>
          <button className="nle-alltools" data-toolbox aria-expanded={box} aria-haspopup="dialog" title="Every tool, with its name and key (F2)" onClick={() => setBox(!box)}><LayoutGrid size={15} />All tools</button>
          <span className="nle-sep" />
          <button className="nle-icon" title="Delete left: trim the start up to the playhead (Q)" onClick={() => trimTo('l')}><ArrowLeftToLine size={16} /></button>
          <button className="nle-icon" title="Delete right: trim the end from the playhead (W)" onClick={() => trimTo('r')}><ArrowRightToLine size={16} /></button>
          <button className="nle-icon" title="Delete the selected item (Del)" onClick={remove} disabled={!sel}><Trash2 size={16} /></button>
          {!mob && mode === 'edit' && <span className="tb-wide"><span className="nle-sep" />
            <button className="nle-icon" title="Insert the marked part of the source at the playhead; what follows moves on" aria-label="Insert from the source" onClick={() => fromSource('insert')}><BetweenVerticalStart size={16} /></button>
            <button className="nle-icon" title="Overwrite: the marked part of the source replaces what is at the playhead" aria-label="Overwrite from the source" onClick={() => fromSource('overwrite')}><Replace size={16} /></button></span>}
          <span className="nle-sep" />
          <button className="nle-icon" title="Freeze frame: hold this frame for 2 seconds" onClick={freeze} disabled={!!busy}><Snowflake size={16} /></button>
          <button className="nle-icon" title="Reverse: play the clip backwards" onClick={reverse} disabled={!!busy}><Rewind size={16} /></button>
          <button className="nle-icon" title="Mirror: flip the clip left to right" onClick={mirror}><FlipVertical2 size={16} /></button>
          <button className="nle-icon" title="Crop and mask" onClick={crop}><Crop size={16} /></button>
          <button className="nle-icon" title="Add text at the playhead (T)" onClick={addText}><Type size={16} /></button>
          <button className={`nle-icon ${recOn ? '!text-rose-400' : ''}`} aria-pressed={recOn} title={recOn ? 'Stop recording' : 'Record a voice-over from the playhead (the video plays while you talk)'} onClick={voice} disabled={!!busy && !recOn}><Mic size={16} /></button>
          <span className="nle-sep" />
          <button className="nle-icon" title="Add a marker at the playhead (M). Shift+M goes to the next one" onClick={addMark}><Flag size={16} /></button>
          <button className="nle-icon" data-marks-btn aria-pressed={!!markList} title="All markers: rename, color, notes, chapters" onClick={() => (markList ? setMarkList(null) : openMarks())}><ListOrdered size={16} /></button>
          <div className="flex-1 min-w-4" />
          <button className="nle-icon" aria-pressed={snap} title="Snap to the playhead, clip edges and markers" onClick={() => setSnap(!snap)}><Magnet size={16} /></button>
          <button className="nle-icon" aria-pressed={vw.tl === 'lock'} title={vw.tl === 'lock' ? 'Track-locked: a cut leaves a gap and nothing else moves. Click for the magnetic timeline' : 'Magnetic: later clips close the gap. Click for the track-locked timeline'} onClick={() => { posFrom.current = null; setVw({ ...vw, tl: vw.tl === 'lock' ? 'mag' : 'lock' }) }}>{vw.tl === 'lock' ? <Rows3 size={16} /> : <AlignHorizontalJustifyStart size={16} />}</button>
          <button className="nle-icon" aria-pressed={posLock} title="Position lock: clips can be trimmed but not moved" onClick={() => { posFrom.current = null; setPosLock(!posLock) }}><Lock size={15} /></button>
          <button className="nle-icon" aria-pressed={dyn} title="Dynamic trim (Shift+W): play from a cut and stop where the cut should be" onClick={toggleDyn}><FastForward size={16} /></button>
          <button className="nle-icon" aria-pressed={link} title={link ? 'Track linkage on: Split cuts every track at the playhead' : 'Track linkage off: Split cuts only the selected item'} onClick={() => setLink(!link)}>{link ? <Link2 size={16} /> : <Unlink2 size={16} />}</button>
          <button className="nle-icon" title="Zoom to fit the whole video" onClick={zoomFit}><MoveHorizontal size={16} /></button>
          <span className="nle-sep" />
          <button className="nle-icon" title="Zoom out" onClick={() => zoomBy(1 / 1.4)}><Minus size={15} /></button>
          <input aria-label="Timeline zoom" type="range" min={Math.log(6)} max={Math.log(300)} step={0.01} value={Math.log(zoom)} onChange={(e) => setZoom(Math.exp(+e.target.value))} className="w-28 shrink-0" />
          <button className="nle-icon" title="Zoom in" onClick={() => zoomBy(1.4)}><Plus size={15} /></button>
          </>}
        </div>
        <div className="flex min-w-0"><div className="flex-1 min-w-0 relative"><Timeline marks={beatMarks(p, beats)} p={p} media={media} t={t} playing={playing} zoom={zoom} sel={sel} setSel={setSel} seek={(v) => { setPlaying(false); seek(v) }} setP={vw.tl === 'lock' && !posLock && tool !== 'trim' ? ((n) => setP((c) => (c && typeof n !== 'function' && n ? holdTime((posFrom.current ||= c), n, media) : (n as any)))) : posLock ? ((n) => setP((c) => (c && typeof n !== 'function' && n ? holdPlace((posFrom.current ||= c), n) : (n as any)))) : setP} commit={vw.tl === 'lock' && !posLock ? ((n, b) => { const from = b || posFrom.current || p; posFrom.current = null; if (tool === 'trim') commit(n, b); else commit(holdTime(from, n, media), b, false, true) }) : posLock ? ((n, b) => { const from = b || posFrom.current || p; posFrom.current = null; commit(holdPlace(from, n), b) }) : commit}
          tool={tool} flags={flags} setFlags={setFlags} snap={snap} onRazor={razor} zoomBy={zoomBy} onDrop={dropMedia} height={mob ? 200 : tlV} onMenu={(x, y) => setMenu({ x, y })} onMark={openMarks} ids={ids} onPick={pickMore} onBox={pickBox} vw={vw} /></div>
          {mixOn && !mixFar && <div ref={slotRef.M} className="tl-mix" style={{ height: tlV }} />}
          {pro && !mob && mode === 'edit' && !hide.V && <div className="tl-vu" style={{ height: tlV }}><b>Master</b><VuMeter on={playing} /></div>}</div>
        {box && <ToolBox close={() => setBox(false)} groups={(() => {
          const k = (id: string) => (keyMap[id] || []).slice(0, 1).map(keyLabel).join(''), z = 17, c = pickClip(), vid = !!c && media[c.media]?.kind === 'video', free = !!sel && sel.kind !== 'clip' && sel.kind !== 'trans'
          const on = (f: (c: Clip) => void) => () => { const x = pickClip(); if (x) f(x); else noClip() }
          return [
            ['Pointer', TOOLS.map(([id, n]) => [{ select: <MousePointer2 size={z} />, trim: <UnfoldHorizontal size={z} />, track: <ChevronsRight size={z} />, razor: <Slice size={z} />, stretch: <Gauge size={z} />, roll: <Columns2 size={z} />, slip: <ArrowLeftRight size={z} />, slide: <ChevronsLeftRight size={z} />, hand: <Hand size={z} />, zoom: <ZoomIn size={z} /> }[id], n, k(id), () => setTool(id), false, tool === id] as BoxItem)],
            ['Cut', [
              [<Scissors size={z} />, 'Split', k('split'), () => split()], [<SeparatorVertical size={z} />, 'Split all tracks', k('splitAll'), more.splitAll],
              [<ArrowLeftToLine size={z} />, 'Trim start', k('trimL'), () => trimTo('l')], [<ArrowRightToLine size={z} />, 'Trim end', k('trimR'), () => trimTo('r')],
              [<MoveHorizontal size={z} />, 'Extend to playhead', k('extend'), more.extend, !sel], [<Trash2 size={z} />, 'Delete', k('del'), remove, !sel],
              [<ListX size={z} />, 'Ripple delete', k('ripple'), more.ripple, !sel], [<FoldHorizontal size={z} />, 'Close gaps', k('gaps'), more.gaps, !free]]],
            ['Clip', [
              [<Copy size={z} />, 'Copy', k('copy'), copySel, !sel], [<ClipboardPaste size={z} />, 'Paste', k('paste'), paste, !kept()], [<CopyPlus size={z} />, 'Duplicate', k('dup'), duplicate, !sel || sel.kind === 'trans'],
              [<Gauge size={z} />, 'Speed', '', on((x) => { setSel({ kind: 'clip', id: x.id }); setItab('speed'); setSheet('insp') }), !c], [<Rewind size={z} />, 'Reverse', '', reverse, !vid || !!busy], [<Snowflake size={z} />, 'Freeze frame', '', freeze, !vid || !!busy],
              [<AudioLines size={z} />, 'Separate audio', '', on(detachAudio), !vid || !media[c!.media]?.has_audio || c!.volume === 0 || c!.speed !== 1 || !!c!.ramp], [<Power size={z} />, c?.off ? 'Turn clip on' : 'Turn clip off', '', on((x) => mapClip(x, (y) => ({ ...y, off: !y.off }))), !c]]],
            ['Picture', [
              [<Crop size={z} />, 'Crop and mask', '', () => { crop(); setSheet('insp') }, !c], [<FlipVertical2 size={z} />, 'Mirror', '', mirror, !c], [<FlipHorizontal2 size={z} />, 'Flip', '', on((x) => mapClip(x, (y) => ({ ...y, tf: { ...tfOf(y), fv: !tfOf(y).fv } }))), !c],
              [<RotateCw size={z} />, 'Rotate 90°', '', on((x) => mapClip(x, (y) => ({ ...y, tf: { ...tfOf(y), r: (tfOf(y).r + 90) % 360 } }))), !c],
              [<ScanIcon size={z} />, c?.fit === 'contain' ? 'Fill the frame' : 'Fit in frame', '', on((x) => mapClip(x, (y) => ({ ...y, fit: y.fit === 'contain' ? 'cover' : 'contain' }))), !c],
              [<Paintbrush size={z} />, 'Copy look', k('attrC'), on(copyAttrs), !c], [<PaintBucket size={z} />, 'Paste look', k('attrV'), on((x) => pasteAttrs(x)), !c || !attrs.current],
              [<Undo2 size={z} />, 'Reset picture', '', on((x) => mapClip(x, (y) => ({ ...y, tf: { ...TF0, key: tfOf(y).key, keyStrength: tfOf(y).keyStrength }, kf: undefined }))), !c]]],
            ['Timeline', [
              [<ArrowUpToLine size={z} className="-rotate-90" />, 'Previous cut', k('cutP'), () => more.cut(-1)], [<ArrowUpToLine size={z} className="rotate-90" />, 'Next cut', k('cutN'), () => more.cut(1)], [<Crosshair size={z} />, 'Select at playhead', k('pick'), more.pick],
              [<ChevronLeft size={z} />, 'One frame earlier', k('nudgeL'), () => more.nudge(-1), !free], [<ChevronRight size={z} />, 'One frame later', k('nudgeR'), () => more.nudge(1), !free],
              [<ChevronLeft size={z} />, 'Swap back', k('swapL'), () => swapSel(-1), !c], [<ChevronRight size={z} />, 'Swap on', k('swapR'), () => swapSel(1), !c], [<FastForward size={z} />, 'Dynamic trim', k('dyn'), toggleDyn, false, dyn], [<Lock size={z} />, 'Position lock', '', () => { posFrom.current = null; setPosLock(!posLock) }, false, posLock],
              [<Captions size={z} />, 'Script cut', '', () => { setView({ want: 'script' }); pickMode('cut') }, !Object.keys(media).length], [<Clapperboard size={z} />, 'Angles', '', () => { setView({ want: 'angles' }); pickMode('cut') }, !p.clips.some((x) => x.mc)],
              [<Flag size={z} />, 'Marker', k('mark'), addMark], [<Type size={z} />, 'Text', k('text'), addText], [<Mic size={z} />, 'Record voice', '', voice, !!busy && !recOn]]],
          ] as [string, BoxItem[]][]
        })()} />}
        {menu && sel && <CtxMenu x={menu.x} y={menu.y} close={() => setMenu(null)} items={menuItems()} />}
        {markList && <MarkerList at={markList} p={p} t={t} commit={commit} seek={(v) => { setPlaying(false); seek(v) }} close={() => setMarkList(null)} onAdd={addMark} />}
      </div>}
      {source && media[source] && !(dualOn && mode === 'edit') && createPortal(<div className="nle">{sourceView()}</div>, document.body)}
      {pro && !mob && !cinema && !hides.bar && <PageBar mode={mode} pick={pickMode} pages={MODES.map(([k, d]) => [k, PAGE_IC[k], d])} />}
      {mob && (busy || ai?.status === 'running') && <div role="status" className="nle-mobbusy"><Loader2 size={15} className="animate-spin shrink-0" /><span className="truncate">{busy || ai?.step || 'Working…'}</span></div>}
      {mob && (classic || mode === 'audio') && <nav className="nle-mobbar" aria-label="Tools">
        <button aria-current={sheet === 'insp' ? 'page' : undefined} disabled={!sel} onClick={() => setSheet('insp')} className={sel ? 'nle-mob-on' : ''}><SlidersHorizontal size={20} /><span>Edit</span></button>
        {creator && CREATOR_TABS.map(([k, l, ic, to]) => <button key={k} aria-current={sheet === 'left' && creatorTab(ltab) === k ? 'page' : undefined} onClick={() => { setLtab(to); setSheet('left') }}>{ic}<span>{l}</span></button>)}
        {pro && RAIL.map(([k, l, ic]) => <button key={k} aria-current={sheet === 'left' && ltab === k ? 'page' : undefined} onClick={() => { setLtab(k); setSheet('left') }}>{ic}<span>{l}</span></button>)}
      </nav>}
    </motion.div>
  )
}

/** How a new clip fits the frame, from Project Settings > Image Scaling. */
export function newFit(p: Project, m?: Media): Pick<Clip, 'fit' | 'tf'> {
  const f = setOf(p).fit as string
  if (f === 'fit' || f === 'contain') return { fit: 'contain' }
  if (f === 'center' && m?.w && m.h) {  // its own pixels in the middle: neither made bigger nor smaller
    const s = setOf(p), [w, h] = String(s.res).split('x').map(Number), k = Math.min(w / m.w, h / m.h)
    return { fit: 'contain', tf: { ...TF0, s: +Math.max(0.05, Math.min(10, 1 / k)).toFixed(4) } }
  }
  return { fit: f === 'stretch' ? 'fill' : 'cover' }
}
const FREE_KEY = { text: 'texts', overlay: 'overlays', adjust: 'adjust', audio: 'audio' } as const
/** Overlays and adjustment layers share their tracks. */
const sameTrack = (key: string) => (key === 'overlays' || key === 'adjust' ? ['overlays', 'adjust'] : [key])
const freeLen = (x: any): number => (x.dur === undefined ? x.out - x.in : x.dur)
const freeAll = (p: Project): [keyof typeof FREE_KEY, any][] => (Object.keys(FREE_KEY) as (keyof typeof FREE_KEY)[]).flatMap((k) => (((p as any)[FREE_KEY[k]] || []) as any[]).map((o) => [k, o] as [keyof typeof FREE_KEY, any]))
/** A clip at another speed; its keyframes keep their place in the picture. */
function atSpeed(c: Clip, speed: number): Clip {
  const k = c.speed / speed
  return { ...c, speed, kf: c.kf && Object.fromEntries(Object.entries(c.kf).map(([n, l]) => [n, l!.map((x: any) => [+(x[0] * k).toFixed(3), ...x.slice(1)])])) as KF }
}
type BoxItem = [icon: React.ReactNode, name: string, key: string, run: () => void, off?: boolean, on?: boolean]
/** With the position lock on, drags on the timeline may trim but not move: starts, rows and the order of clips stay. */
export function holdPlace(old: Project, next: Project): Project {
  const keep = (a: any[] = [], b: any[] = []) => b.map((x) => { const o = a.find((y) => y.id === x.id); return o && Math.abs(freeLen(o) - freeLen(x)) < 0.002 && (o.start !== x.start || rowOf(o) !== rowOf(x)) ? { ...x, start: o.start, row: o.row } : x })
  const same = old.clips.length === next.clips.length && old.clips.every((c) => next.clips.some((y) => y.id === c.id))
  return { ...next, clips: same ? old.clips.map((c) => next.clips.find((y) => y.id === c.id)!) : next.clips, texts: keep(old.texts, next.texts), overlays: keep(old.overlays, next.overlays), audio: keep(old.audio, next.audio), ...(next.adjust ? { adjust: keep(old.adjust, next.adjust) } : {}) }
}
/** Every tool with its picture, name and key, in groups. */
function ToolBox({ groups, close }: { groups: [string, BoxItem[]][]; close: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.focus()
    const out = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest?.('[data-toolbox]')) close() }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close() } }
    addEventListener('pointerdown', out); addEventListener('keydown', esc, true)
    return () => { removeEventListener('pointerdown', out); removeEventListener('keydown', esc, true) }
  }, [])
  return <div ref={ref} role="dialog" aria-label="All tools" tabIndex={-1} className="nle-box">
    {groups.map(([g, l]) => <section key={g}><h4>{g}</h4><div>{l.map(([ic, n, k, run, off, on]) => (
      <button key={n} disabled={off} aria-pressed={on} title={k ? `${n} (${k})` : n} onClick={() => { close(); run() }}>{ic}<span>{n}</span>{!TOUCH && k && <kbd>{k}</kbd>}</button>))}</div></section>)}
  </div>
}
/** Split every track at `now` (track linkage). */
function splitAll(p: Project, now: number, media: Record<string, Media>): Project {
  const st = starts(p)
  let changed = false
  const clips = p.clips.flatMap((c, k) => {
    const local = now - st[k]
    if (local <= 0.05 || local >= clipLen(c) - 0.05) return [c]
    changed = true
    const cut = c.in + local * c.speed
    return [{ ...c, out: cut, ...cutAt(c, local, true) }, { ...c, id: uid(), in: cut, trans: undefined, ...cutAt(c, local, false) }]
  })
  const texts = p.texts.flatMap((x) => {
    if (now <= x.start + 0.1 || now >= x.start + x.dur - 0.1) return [x]
    changed = true; return [{ ...x, dur: now - x.start, ...cutAt(x, now - x.start, true) }, { ...x, id: uid(), start: now, dur: x.start + x.dur - now, ...cutAt(x, now - x.start, false) }]
  })
  const overlays = p.overlays.flatMap((o) => {
    if (now <= o.start + 0.1 || now >= o.start + o.dur - 0.1) return [o]
    changed = true; const d = now - o.start, isV = media[o.media]?.kind === 'video'
    return [{ ...o, dur: d, ...cutAt(o, d, true) }, { ...o, id: uid(), start: now, dur: o.dur - d, in: isV ? o.in + d : o.in, ...cutAt(o, d, false) }]
  })
  const audio = p.audio.flatMap((a) => {
    const cut = a.in + now - a.start
    if (cut <= a.in + 0.1 || cut >= a.out - 0.1) return [a]
    changed = true; return [{ ...a, out: cut, ...cutAt(a, cut - a.in, true) }, { ...a, id: uid(), start: now, in: cut, ...cutAt(a, cut - a.in, false) }]
  })
  return changed ? { ...p, clips, texts, overlays, audio } : p
}

/** Export settings (studio.export_opts): format, size by the short side, frames a second, video bitrate. */
type ExpOpts = { fmt: 'mp4' | 'hevc' | 'webm' | 'gif' | 'audio'; res: 'project' | '720' | '1440' | '2160'; fps: number; rate: string }
const EXP0: ExpOpts = { fmt: 'mp4', res: 'project', fps: 30, rate: '' }
function ExportSettings({ o, set, short }: { o: ExpOpts; set: (o: ExpOpts) => void; short: number }) {
  const seg = <T extends string | number>(items: [T, string][], v: T, put: (v: T) => void, cols = items.length) => (
    <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${cols},minmax(0,1fr))` }}>{items.map(([k, l]) => (
      <button key={String(k)} className="nle-seg !h-7 !text-[11px] !px-0" aria-pressed={v === k} onClick={() => put(k)}>{l}</button>))}</div>)
  const vid = o.fmt !== 'audio' && o.fmt !== 'gif'
  return <div className="space-y-1.5">
    <div className="text-[11px] text-slate-400">Format</div>
    {seg<ExpOpts['fmt']>([['mp4', 'MP4'], ['hevc', 'HEVC'], ['webm', 'WebM'], ['gif', 'GIF'], ['audio', 'Sound']], o.fmt, (fmt) => set({ ...o, fmt }))}
    {vid && <><div className="text-[11px] text-slate-400">Size</div>
      {seg<ExpOpts['res']>([['720', '720p'], ['project', `${short}p`], ['1440', '1440p'], ['2160', '4K']], o.res, (res) => set({ ...o, res }))}
      <div className="text-[11px] text-slate-400">Frames a second</div>
      {seg<number>([[24, '24'], [25, '25'], [30, '30'], [50, '50'], [60, '60']], o.fps, (fps) => set({ ...o, fps }))}
      {o.fmt !== 'webm' && <><div className="text-[11px] text-slate-400">Video bitrate</div>
        {seg<string>([['', 'Auto'], ['4M', '4 Mb'], ['8M', '8 Mb'], ['16M', '16 Mb'], ['40M', '40 Mb']], o.rate, (rate) => set({ ...o, rate }))}</>}</>}
    <div className="text-[11px] text-slate-500 leading-snug">{o.fmt === 'hevc' ? 'HEVC (H.265): about half the size at the same quality; plays on phones and new PCs.'
      : o.fmt === 'webm' ? 'WebM (VP9) for the web.' : o.fmt === 'gif' ? 'A looping GIF, 640 px wide, 15 frames a second, no sound.'
        : o.fmt === 'audio' ? 'Only the mixed sound, as an .m4a file.' : 'MP4 (H.264): plays everywhere.'}</div>
  </div>
}
// ── keyboard shortcuts: a list of every action and its keys; any key can be changed (saved on this PC) ──
// ── version history: earlier versions kept from the autosaves (studio.history) ──
type Version = { id: string; at: number; label: string; name: string; clips: number; texts: number; audio: number; dur: number }
function ago(at: number) {
  const s = Math.max(0, Date.now() / 1000 - at)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  const d = new Date(at * 1000), today = new Date().toDateString() === d.toDateString()
  return today ? `Today ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : d.toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}
function HistoryMenu({ pid, onRestore }: { pid: string; onRestore: (p: Project) => void }) {
  const [open, setOpen] = useState(false)
  const [list, setList] = useState<Version[] | null>(null)
  const [sure, setSure] = useState('')
  const load = () => api<{ versions: Version[] }>(`/api/video/studio/projects/${pid}/history`).then((r) => setList(r.versions)).catch((e) => { setList([]); toast(String(e?.message || e)) })
  const back = async (v: Version) => {
    try {
      const r = await post(`/api/video/studio/projects/${pid}/history/${v.id}/restore`, {})
      setOpen(false); setSure(''); onRestore(r.project)
    } catch (e) { toast(String((e as Error)?.message || e)) }
  }
  return <div className="relative">
    <button className="nle-icon" title="Version history" aria-expanded={open} onClick={() => { setOpen((o) => !o); setSure(''); if (!open) { setList(null); load() } }}><HistoryIcon size={15} /></button>
    {open && <div className="nle-hist absolute right-0 top-9 z-30 w-80 max-h-[70vh] overflow-y-auto scroll-thin rounded-xl bg-[color:#1c1f2a] ring-1 ring-[#262a38] p-1.5 shadow-2xl" onMouseLeave={() => { setOpen(false); setSure('') }}>
      <div className="px-2.5 pt-1.5 pb-2 text-[12px] text-[var(--nle-t1)]">Version history<div className="text-[10.5px] text-slate-500">A version is kept every 2 minutes while you edit (the last 40).</div></div>
      {list === null ? <div className="px-3 py-4 text-[12px] text-slate-400 flex items-center gap-2"><Loader2 size={13} className="animate-spin" />Loading</div>
        : !list.length ? <div className="px-3 py-4 text-[12px] text-slate-400">No earlier versions yet. Keep editing; they appear here.</div>
          : list.map((v) => (
            <div key={v.id} className="flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-white/5">
              <div className="min-w-0 flex-1">
                <div className="text-[12.5px] text-white">{ago(v.at)}{v.label && <span className="ml-1.5 text-[10.5px] text-amber-300/90">{v.label}</span>}</div>
                <div className="text-[11px] text-slate-400 truncate">{v.clips} clip{v.clips === 1 ? '' : 's'} · {v.texts} text{v.texts === 1 ? '' : 's'}{v.audio ? ` · ${v.audio} sound` : ''} · {fmt(v.dur)}</div>
              </div>
              {sure === v.id
                ? <button className="btn btn-primary !h-7 !px-2.5 !text-[11.5px]" onClick={() => back(v)}>Go back</button>
                : <button className="hud-btn !h-7 !px-2.5 !text-[11.5px]" title="Open this version (your current edit is kept in the list)" onClick={() => setSure(v.id)}>Restore</button>}
            </div>))}
    </div>}
  </div>
}
const SHAPES: [string, string][] = [['9:16', 'Tall 9:16'], ['1:1', 'Square 1:1'], ['16:9', 'Wide 16:9'], ['4:5', 'Post 4:5']]
function ExportMenu({ onPick, t, dur, span, cover, setCover, lufs, setLufs, short, aspect }: {
  onPick: (q: string, range?: [number, number], opts?: ExpOpts, shapes?: string[]) => void; short: number; aspect: string; t: number; dur: number; span: [number, number] | null; cover?: number | null; setCover: (v: number | null) => void
  lufs?: number; setLufs: (v: number | undefined) => void
}) {
  const [open, setOpen] = useState(false)
  const [part, setPart] = useState<'all' | 'sel' | 'range'>('all')
  const [more, setMore] = useState<string[]>([])  // other shapes to export in the same go
  const shapes = more.length ? [aspect, ...SHAPES.map(([k]) => k).filter((k) => k !== aspect && more.includes(k))] : undefined
  const [opts, setOpts0] = useState<ExpOpts>(() => { try { return { ...EXP0, ...JSON.parse(localStorage.getItem('nle.exportOpts') || '{}') } } catch { return EXP0 } })
  const setOpts = (o: ExpOpts) => { setOpts0(o); localStorage.setItem('nle.exportOpts', JSON.stringify(o)) }
  const [rg, setRg] = useState<[number, number]>([0, dur])
  const r: [number, number] = [Math.min(rg[0], dur), Math.min(rg[1] || dur, dur)]
  const range = part === 'sel' && span ? span : part === 'range' ? r : undefined
  const bad = part === 'sel' ? !span : part === 'range' && r[1] - r[0] < 0.2
  return (
    <div className="relative">
      <button className="btn btn-primary !h-9 !px-4 text-sm" onClick={() => setOpen((v) => !v)}><Download size={15} />Export</button>
      {open && (
        <div className="absolute right-0 top-11 z-20 w-72 max-h-[calc(100vh-90px)] overflow-y-auto scroll-thin rounded-xl bg-[color:#1c1f2a] ring-1 ring-[#262a38] p-1.5 shadow-2xl" onMouseLeave={() => setOpen(false)}>
          {[['draft', 'Fast draft', 'Quick check'], ['looks', 'High quality', 'For sharing (recommended)'], ['delivery', 'Best quality', 'Largest file, slowest']].map(([q, l, d]) => (
            <button key={q} disabled={bad} className="w-full text-left px-3 py-2 rounded-lg hover:bg-white/5 disabled:opacity-40" onClick={() => { setOpen(false); onPick(q, range, opts, shapes) }}>
              <div className="text-sm text-[var(--nle-t1)]">{l}</div><div className="text-[11px] text-slate-500">{d}</div>
            </button>
          ))}
          <div className="mt-1 pt-2 px-3 pb-2 border-t border-white/10">
            <div className="text-[12px] text-[var(--nle-t1)] mb-1.5">Settings</div>
            <ExportSettings o={opts} set={setOpts} short={short} />
          </div>
          <div className="pt-2 px-3 pb-2 border-t border-white/10">
            <div className="text-[12px] text-[var(--nle-t1)] mb-1">Also export as</div>
            <div className="grid grid-cols-3 gap-1">{SHAPES.filter(([k]) => k !== aspect).map(([k, l]) => (
              <button key={k} className="nle-seg !h-7 !text-[11px] !px-0" aria-pressed={more.includes(k)} title={`Also make a ${l} copy: the same edit reframed, exported right after`}
                onClick={() => setMore((m) => m.includes(k) ? m.filter((x) => x !== k) : [...m, k])}>{l}</button>))}</div>
            {shapes && <div className="text-[10.5px] text-slate-500 mt-1">{shapes.length} videos, one after another: {shapes.join(' · ')}</div>}
          </div>
          <div className="pt-2 px-3 pb-2 border-t border-white/10">
            <div className="text-[12px] text-[var(--nle-t1)] mb-1.5">What to export</div>
            <div className="grid grid-cols-3 gap-1">{([['all', 'All'], ['sel', 'Selection'], ['range', 'A range']] as const).map(([k, l]) => (
              <button key={k} className="nle-seg !h-7 !text-[11px]" aria-pressed={part === k} onClick={() => setPart(k)}>{l}</button>))}</div>
            {part === 'sel' && <div className="text-[11px] text-slate-500 mt-1.5">{span ? `${fmt(span[0])} to ${fmt(span[1])} (the selected item)` : 'Select a clip, text or sound on the timeline first.'}</div>}
            {part === 'range' && <div className="mt-1.5 space-y-1">
              <div className="text-[11px] text-slate-500">{fmt(r[0])} to {fmt(r[1])} · {(r[1] - r[0]).toFixed(1)} s</div>
              <div className="flex gap-1.5">
                <button className="hud-btn !h-7 flex-1 justify-center !text-[11px]" onClick={() => setRg([+t.toFixed(3), Math.max(r[1], t + 0.2)])}>Start at playhead</button>
                <button className="hud-btn !h-7 flex-1 justify-center !text-[11px]" onClick={() => setRg([Math.min(r[0], Math.max(0, t - 0.2)), +t.toFixed(3)])}>End at playhead</button>
              </div></div>}
          </div>
          <div className="pt-2 px-3 pb-2 border-t border-white/10">
            <div className="text-[12px] text-[var(--nle-t1)] mb-1.5">Sound loudness</div>
            <div className="grid grid-cols-4 gap-1">{([[undefined, 'As is'], [-14.5, '−14.5'], [-16, '−16'], [-23, '−23']] as const).map(([k, l]) => (
              <button key={l} className="nle-seg !h-7 !text-[11px]" aria-pressed={lufs === k || (k === -14.5 && lufs === -14)} onClick={() => setLufs(k)}>{l}</button>))}</div>
            <div className="text-[11px] text-slate-500 mt-1.5">{lufs === -14.5 ? '−14.5 LUFS: YouTube, TikTok, Instagram, Spotify.' : lufs === -16 ? '−16 LUFS: podcasts and Apple.' : lufs === -23 ? '−23 LUFS: TV broadcast.' : 'Sound is kept as mixed. Pick a target to bring the whole video to one loudness.'}</div>
          </div>
          <div className="pt-2 px-3 pb-1 border-t border-white/10">
            <div className="text-[12px] text-[var(--nle-t1)]">Cover picture</div>
            <div className="text-[11px] text-slate-500 mb-1.5">{cover == null ? 'None. Saved as a .jpg beside the video.' : `Frame at ${fmt(cover)}, saved as a .jpg beside the video.`}</div>
            <div className="flex gap-1.5">
              <button className="hud-btn !h-7 flex-1 justify-center" onClick={() => setCover(+t.toFixed(3))}>Use playhead</button>
              {cover != null && <button className="hud-btn !h-7" onClick={() => setCover(null)}>Clear</button>}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ── smart tools & templates ──────────────────────────────────────────────────
type AiState = { tool?: string; status?: string; step?: string; result?: any; error?: string } | null
type CapStyle = string
const CAP0: Partial<Txt> = { dz: undefined, big: undefined, acc: undefined, hl: '', hbg: '', said: '', wm: 'pop', out: '', loop: '' }
export const CAP_STYLES: [CapStyle, string, Partial<Txt>][] = ([
  ['clean', 'Clean', { color: '#ffffff', bg: '', font: 'bold', stroke: true, anim: 'pop', size: 64 }],
  ['yellow', 'Highlight', { color: '#ffffff', hl: '#facc15', bg: '', font: 'bold', stroke: true, anim: 'words', size: 76 }],
  ['words', 'Word by word', { color: '#ffffff', bg: '', font: 'bold', stroke: true, anim: 'words', size: 72 }],
  ['boxed', 'Boxed', { color: '#ffffff', bg: '#000000', font: 'sans', stroke: false, anim: 'fade', size: 56 }],
  ['karaoke', 'Karaoke', { color: '#ffffff', hl: '#22d3ee', wm: 'none', bg: '', font: 'bold', stroke: true, anim: 'words', size: 70 }],
  ['dim', 'Spotlight', { color: '#9ca3af', hl: '#ffffff', said: '#ffffff', wm: 'none', bg: '', font: 'bold', stroke: true, anim: 'words', size: 70 }],
  ['red-box', 'Red box', { color: '#ffffff', hl: '#ffffff', hbg: '#ef4444', wm: 'none', bg: '', font: 'bold', stroke: true, anim: 'words', size: 68 }],
  ['purple-box', 'Purple box', { color: '#ffffff', hl: '#ffffff', hbg: '#7c3aed', wm: 'rise', bg: '', font: 'bold', stroke: true, anim: 'words', size: 68 }],
  ['green-pop', 'Green pop', { color: '#ffffff', hl: '#4ade80', wm: 'pop', bg: '', font: 'bold', stroke: true, anim: 'words', size: 78 }],
  ['slam', 'Slam', { color: '#ffffff', hl: '#f97316', wm: 'slam', bg: '', font: 'bold', stroke: true, anim: 'words', size: 84 }],
  ['bounce', 'Bounce', { color: '#fde047', wm: 'bounce', bg: '', font: 'bold', stroke: true, anim: 'words', size: 76 }],
  ['rise', 'Rise', { color: '#ffffff', wm: 'rise', bg: '', font: 'serif', stroke: true, anim: 'words', size: 66 }],
  ['neon', 'Neon', { color: '#f0abfc', hl: '#ffffff', wm: 'fade', bg: '', font: 'bold', stroke: true, anim: 'words', size: 72, loop: 'flicker' }],
  ['yellow-box', 'Yellow box', { color: '#111111', bg: '#facc15', font: 'bold', stroke: false, anim: 'pop', size: 60 }],
  ['subtle', 'Subtle', { color: '#ffffff', bg: '#000000', font: 'sans', stroke: false, anim: 'fade', size: 46 }],
  ['float', 'Floating', { color: '#ffffff', bg: '', font: 'bold', stroke: true, anim: 'rise', size: 66, loop: 'float' }],
  ['typer', 'One by one', { color: '#ffffff', wm: 'fade', bg: '', font: 'mono', stroke: true, anim: 'words', size: 60 }],
  ['lyric', 'Lyrics', { color: '#ffffff', hl: '#f9a8d4', said: '#f9a8d4', wm: 'fade', bg: '', font: 'serif', stroke: true, anim: 'words', size: 62 }],
  ['glow', 'Glow', { color: '#ffffff', bg: '', font: 'bold', stroke: false, anim: 'pop', size: 68, tfx: 'glow' }],
  ['neon-blue', 'Neon blue', { color: '#ffffff', wm: 'fade', bg: '', font: 'bold', stroke: false, anim: 'words', size: 70, tfx: 'neon-blue' }],
  ['neon-pink', 'Neon pink', { color: '#ffffff', wm: 'fade', bg: '', font: 'bold', stroke: false, anim: 'words', size: 70, tfx: 'neon-pink' }],
  ['gold', 'Gold', { color: '#ffffff', bg: '', font: 'bold', stroke: false, anim: 'pop', size: 72, tfx: 'gold' }],
  ['fire', 'Fire', { color: '#ffffff', wm: 'slam', bg: '', font: 'bold', stroke: false, anim: 'words', size: 76, tfx: 'fire' }],
  ['comic', 'Comic', { color: '#fde047', wm: 'bounce', bg: '', font: 'bold', stroke: false, anim: 'words', size: 74, tfx: 'comic' }],
  ['sticker', 'Sticker', { color: '#ffffff', wm: 'pop', bg: '', font: 'bold', stroke: false, anim: 'words', size: 70, tfx: 'sticker' }],
  ['3d-pop', '3D pop', { color: '#ffffff', wm: 'slam', bg: '', font: 'bold', stroke: false, anim: 'words', size: 78, tfx: '3d-pop' }],
  ['outline', 'Outline', { color: '#ffffff', bg: '', font: 'bold', stroke: false, anim: 'fade', size: 72, tfx: 'outline' }],
  ['sunset', 'Sunset', { color: '#ffffff', wm: 'rise', bg: '', font: 'bold', stroke: false, anim: 'words', size: 72, tfx: 'sunset' }],
  ['rainbow', 'Rainbow', { color: '#ffffff', bg: '', font: 'bold', stroke: false, anim: 'pop', size: 72, tfx: 'rainbow' }],
  ['chrome', 'Chrome', { color: '#ffffff', bg: '', font: 'bold', stroke: false, anim: 'pop', size: 72, tfx: 'chrome' }],
  ['glitch', 'Glitch', { color: '#ffffff', wm: 'none', bg: '', font: 'bold', stroke: false, anim: 'words', size: 70, tfx: 'glitch', loop: 'flicker' }],
  ['blue-box', 'Blue box', { color: '#ffffff', hl: '#ffffff', hbg: '#2563eb', wm: 'none', bg: '', font: 'bold', stroke: true, anim: 'words', size: 68 }],
  ['pink-box', 'Pink box', { color: '#ffffff', hl: '#ffffff', hbg: '#ec4899', wm: 'pop', bg: '', font: 'bold', stroke: true, anim: 'words', size: 68 }],
  ['cyan', 'Cyan pop', { color: '#ffffff', hl: '#22d3ee', wm: 'pop', bg: '', font: 'bold', stroke: true, anim: 'words', size: 76 }],
  ['news', 'News bar', { color: '#ffffff', bg: '#1d4ed8', font: 'sans', stroke: false, anim: 'fade', size: 52 }],
  ['white-box', 'White box', { color: '#111111', bg: '#ffffff', font: 'bold', stroke: false, anim: 'pop', size: 58 }],
  ...Object.entries(DESIGNS).filter(([, d]) => d.cat === 'caption').map(([k, d]) => [k, d.name, { color: '#ffffff', bg: '', font: 'bold', stroke: false, anim: 'none', size: 76, dz: k }] as [string, string, Partial<Txt>]),
  ['minimal', 'Minimal', { color: '#ffffff', bg: '', font: 'sans', stroke: false, anim: 'fade', size: 46, tfx: 'soft-shadow' }],
] as [CapStyle, string, Partial<Txt>][]).map(([k, l, v]) => [k, l, { ...CAP0, ...v }])
export const capStyle = (s: CapStyle): Partial<Txt> => ({ css: undefined, ...(CAP_STYLES.find(([k]) => k === s) || CAP_STYLES[0])[2] })
/** The translated line under a caption: smaller, plain, no per-word moves (keeps the caption's colors and effect). */
const trLine = (c: Txt, text: string, h: number): Txt => ({ ...c, id: uid(), text, tr: true, size: Math.round(c.size * 0.62), anim: 'fade', wm: 'none', hl: '', hbg: '', said: '',
  y: Math.min(0.97, c.y + (c.size * 1.25) / h), out: '', loop: '' })
/** languages with a natural voice on the PC (DUB in studio_tools.py) */
export const DUB_LANGS = ['en', 'bn', 'hi', 'es', 'fr', 'it', 'pt']
export { LANGS }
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
function snapToBeats(p: Project, media: Record<string, Media>, marks: number[]): [Project, number] {
  const clips = p.clips.map((c) => ({ ...c }))
  let start = 0, moved = 0
  clips.forEach((c, i) => {
    start -= overlapOf(clips, i)
    const end = start + clipLen(c)
    if (i < clips.length - 1 && marks.length) {
      const b = marks.reduce((best, m) => (Math.abs(m - end) < Math.abs(best - end) ? m : best), marks[0])
      const nl = b - start, top = media[c.media]?.kind === 'video' ? media[c.media].duration : 3600
      if (nl >= 0.4 && Math.abs(b - end) < 1.2) {
        const out = +(c.in + nl * c.speed).toFixed(3)
        if (out <= top && Math.abs(out - c.out) > 0.005) { c.out = out; moved++ }
      }
    }
    start += clipLen(c)
  })
  return [{ ...p, clips }, moved]
}
const beatMarks = (p: Project, b: { media: string; beats: number[] } | null) =>
  !b ? [] : p.audio.filter((a) => a.media === b.media).flatMap((a) => b.beats.filter((t) => t >= a.in && t <= a.out).map((t) => a.start + t - a.in))

function Tool({ icon, title, note, children, busy }: { icon: React.ReactNode; title: string; note: string; children: React.ReactNode; busy?: boolean }) {
  return (
    <div className={`rounded-xl p-3 space-y-2.5 transition ${busy ? 'bg-cyan-400/[.06] ring-1 ring-cyan-400/40' : 'bg-[var(--nle-card)] ring-1 ring-[color:rgba(255,255,255,0.08)] hover:ring-[color:rgba(129,140,248,0.5)]'}`}>
      <div className="flex gap-2.5">
        <div className="w-8 h-8 rounded-lg grid place-items-center bg-[color:#23264a] text-amber-200 shrink-0">{icon}</div>
        <div className="min-w-0"><div className="text-[13px] font-medium text-[var(--nle-t1)]">{title}</div><div className="text-[11px] text-[var(--nle-t2)] leading-snug">{note}</div></div>
      </div>
      {children}
    </div>
  )
}
const runBtn = 'w-full h-8 rounded-lg text-xs font-medium bg-[var(--nle-acc)] text-[var(--nle-ink)] hover:bg-[var(--nle-acc-hi)] disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-1.5'

function SmartTools({ p, media, ai, run, commit, beats, seek, part, pick, setMedia, latest }: {
  setMedia: React.Dispatch<React.SetStateAction<Record<string, Media>>>; latest: () => Project
  part?: 'captions' | 'ai'; pick?: string
  p: Project; media: Record<string, Media>; ai: AiState; run: (tool: string, args: Record<string, any>) => void
  commit: (p: Project) => void; beats: { media: string; bpm: number; beats: number[] } | null; seek: (t: number) => void
}) {
  const [lang, setLang] = useState('auto')
  const [n, setN] = useState(3)
  const [style, setStyle] = useState<CapStyle>('words')
  const [pos, setPos] = useState(0.78)
  const [music, setMusic] = useState('')
  const busy = ai?.status === 'running'
  const caps = p.texts.filter((x) => x.cap).sort((a, b) => a.start - b.start || +!!a.tr - +!!b.tr)
  const mains = caps.filter((x) => !x.tr), trs = caps.filter((x) => x.tr)
  const songs = p.audio.filter((a) => media[a.media])
  const [tlang, setTlang] = useState('en')
  const [tbusy, setTbusy] = useState(false)
  const [find, setFind] = useState('')
  const [repl, setRepl] = useState('')
  const rx = find ? new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi') : null
  const hits = rx ? caps.filter((x) => x.text.match(rx)) : caps
  const translate = async () => {
    setTbusy(true)
    try {
      const r = await post('/api/video/studio/translate-lines', { lines: mains.map((x) => x.text), target: tlang, name: LANGS.find(([k]) => k === tlang)?.[1] })
      const add = mains.map((c, i) => trLine(c, r.lines[i] || '', p.h)).filter((x) => x.text)
      commit({ ...p, texts: [...p.texts.filter((x) => !x.tr), ...add] }); toast(`${add.length} translated lines added (${r.by})`)
    } catch (e) { err(e) } finally { setTbusy(false) }
  }
  const [dlang, setDlang] = useState('en')
  const [man, setMan] = useState(false)
  const [quiet, setQuiet] = useState(true)
  const [dbusy, setDbusy] = useState(false)
  const isDub = (a: Aud) => /^Dubbed [a-z]{2} /.test(media[a.media]?.name || '')
  const dubbed = p.audio.filter(isDub)
  const dub = async () => {
    setDbusy(true)
    try {
      const r = await post('/api/video/studio/tools/dub', { lines: mains.map((x) => ({ text: x.text, start: x.start, end: x.start + x.dur })), target: dlang, name: LANGS.find(([k]) => k === dlang)?.[1], man })
      const { id, ...m } = r.media
      setMedia((y) => ({ ...y, [id]: m }))
      const cur = latest()
      commit({ ...cur, clips: cur.clips.map((c) => (media[c.media]?.has_audio && media[c.media]?.kind === 'video' ? { ...c, volume: quiet ? 0.12 : 0 } : c)),
        audio: [...cur.audio.filter((a) => !isDub(a)), { id: uid(), media: id, start: 0, in: 0, out: m.duration, volume: 1 }] })
      toast(`The voice now speaks ${LANGS.find(([k]) => k === dlang)?.[1]}. Undo brings the original back.`)
    } catch (e) { err(e) } finally { setDbusy(false) }
  }
  const talk = p.clips.filter((c) => media[c.media]?.kind === 'video' && media[c.media]?.has_audio)
  const heardAny = talk.length > 0 || p.audio.some((a) => media[a.media]) || p.overlays.some((o) => media[o.media]?.kind === 'video' && media[o.media]?.has_audio)
  const cleaned = talk.filter((c) => c.denoise).length
  const tracks = Array.from(new Set(p.audio.map((a) => a.media)))
  const mus = music && tracks.includes(music) ? music : tracks[0] || ''
  const now = (tool: string) => busy && ai?.tool === tool
  const pill = (on: boolean) => `h-7 px-2 rounded-md text-[11px] ${on ? 'bg-[var(--nle-acc)] text-[var(--nle-ink)]' : 'bg-[var(--nle-card)] border border-[var(--nle-line)] text-[var(--nle-t1)] hover:border-[var(--nle-acc-hi)]'}`
  const [ccat, setCcat] = useState('auto')
  const restyle = (k: CapStyle) => {
    setStyle(k); if (!caps.length) return
    const main = new Map<string, Txt>()
    const texts = p.texts.map((x) => { if (!x.cap || x.tr) return x; const y = { ...x, ...capStyle(k), y: x.y }; main.set(`${x.start}`, y); return y })
    commit({ ...p, texts: texts.map((x) => { const m = x.tr && main.get(`${x.start}`); return m ? { ...trLine(m, x.text, p.h), id: x.id } : x }) })
  }
  const capArt = (s: Partial<Txt>, big = false) => (
    <span className={`nle-an-${s.anim}`} style={{ fontFamily: fontCss(s.font!), fontSize: big ? 13 : 12, fontWeight: 700, color: s.color, ...(s.bg ? { background: s.bg, padding: '1px 5px', borderRadius: 3 } : { textShadow: '0 1px 3px #000', WebkitTextStroke: s.stroke ? '0.5px #000' : undefined }) }}>
      <span style={{ ...tfxStyle(s.tfx, s.hl || s.color!), color: s.hl || s.color, background: s.hbg || undefined, padding: s.hbg ? '0 3px' : undefined, borderRadius: 3 }}>Your</span> <span style={tfxStyle(s.tfx, s.color!)}>words</span></span>)
  if (part === 'captions') return (
    <CatPanel label="Captions" cat={ccat} setCat={setCcat} cats={[['auto', 'Auto captions'], ['lyrics', 'Lyrics'], ['bi', 'Bilingual', trs.length || undefined], ...(phoneOnly() ? [] : [['dub', 'Voice translation', dubbed.length || undefined] as [string, string, number?]]), ['styles', 'Styles', CAP_STYLES.length], ['edit', 'Edit words', caps.length]]}>
      {busy && ai?.tool === 'captions' && <div className="mb-2.5"><Working compact title="Making captions" step={ai?.step} /></div>}
      {ccat === 'auto' && <Tool icon={<Captions size={16} />} title="Auto captions" note="Listens to the speech and writes timed captions in any language." busy={now('captions')}>
        <div className="flex gap-1">{[['auto', 'Detect'], ['en', 'English']].map(([k, l]) => <button key={k} className={`${pill(lang === k)} flex-1`} onClick={() => setLang(k)}>{l}</button>)}</div>
        <button className="w-full flex items-center gap-2 h-11 px-2 rounded-md bg-[#2a2a30] border border-[var(--nle-line)] hover:border-[var(--nle-acc-hi)] text-left" onClick={() => setCcat('styles')} title="Pick a caption style">
          <span className="flex-1 min-w-0 truncate">{capArt(capStyle(style), true)}</span>
          <span className="text-[11px] text-[var(--nle-t2)] shrink-0">{CAP_STYLES.find(([k]) => k === style)?.[1]} · Change</span></button>
        <div className="flex flex-wrap items-center gap-1 text-[11px] text-[var(--nle-t2)]">
          Words<div className="flex gap-0.5 ml-1">{[1, 2, 3, 4].map((k) => <button key={k} className={`${pill(n === k)} w-7`} onClick={() => setN(k)}>{k}</button>)}</div>
          <div className="flex-1" />{[['Low', 0.78], ['Mid', 0.6]].map(([l, y]) => <button key={l} className={pill(pos === y)} onClick={() => setPos(y as number)}>{l}</button>)}
        </div>
        <button className={runBtn} disabled={busy || !heardAny} onClick={() => run('captions', { lang, words: n, style, pos })}>
          <Sparkles size={13} />{caps.length ? 'Make captions again' : 'Generate captions'}</button>
        {!heardAny && <div className="text-[10px] text-[var(--nle-t2)]">Add a video or a voice first.</div>}
        {caps.length > 0 && <button className="text-[11px] text-[var(--nle-acc-hi)] hover:underline" onClick={() => setCcat('edit')}>{caps.length} captions made · edit the words</button>}
      </Tool>}
      {ccat === 'lyrics' && <Tool icon={<Music size={16} />} title="Song lyrics" note="Listens to the song on the audio track and writes its words line by line, in time with the singing." busy={now('captions')}>
        <div className="flex gap-1">{[['auto', 'Detect'], ['en', 'English']].map(([k, l]) => <button key={k} className={`${pill(lang === k)} flex-1`} onClick={() => setLang(k)}>{l}</button>)}</div>
        <button className={runBtn} disabled={busy || !songs.length} onClick={() => run('captions', { source: 'music', lang, words: 9, style: style === 'words' ? 'lyric' : style, pos })}>
          <Sparkles size={13} />Write the lyrics</button>
        <div className="text-[10px] text-[var(--nle-t2)] leading-snug">{songs.length ? `From ${media[songs[0].media]?.name}${songs.length > 1 ? ` and ${songs.length - 1} more` : ''}. Replaces the captions that are there now. Clear singing works best.` : 'Add a song in Audio first.'}</div>
      </Tool>}
      {ccat === 'bi' && <Tool icon={<Languages size={16} />} title="Bilingual captions" note={`Adds a second, translated line under every caption. ${phoneOnly() ? 'Translated by the AI model you use in Translate.' : `Translated on ${here()}: an offline language pack from Translate, or a local AI model.`}`} busy={tbusy}>
        <select className="field !h-8 !text-xs w-full" value={tlang} onChange={(e) => setTlang(e.target.value)} aria-label="Second language">
          {LANGS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <button className={runBtn} disabled={tbusy || !mains.length} onClick={translate}>{tbusy ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}{trs.length ? 'Translate again' : 'Add translated line'}</button>
        {trs.length > 0 && <button className="hud-btn w-full justify-center !text-[11px] text-rose-300" onClick={() => commit({ ...p, texts: p.texts.filter((x) => !x.tr) })}>Remove the translated lines</button>}
        <div className="text-[10px] text-[var(--nle-t2)]">{mains.length ? `${mains.length} captions${trs.length ? ` · ${trs.length} translated` : ''}. Fix any line in Edit words.` : 'Make captions or lyrics first.'}</div>
      </Tool>}
      {ccat === 'dub' && <Tool icon={<Speech size={16} />} title="Voice translation" note={`Translates what is said and speaks it in the new language at the same moments. Everything happens on ${here()}.`} busy={dbusy}>
        <select className="field !h-8 !text-xs w-full" value={dlang} onChange={(e) => setDlang(e.target.value)} aria-label="New language">
          {LANGS.filter(([k]) => DUB_LANGS.includes(k)).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        {!['bn', 'fr'].includes(dlang) && <div className="flex gap-1" role="group" aria-label="Voice">{[[false, 'Woman'], [true, 'Man']].map(([k, l]) => <button key={String(k)} aria-pressed={man === k} className={`${pill(man === k)} flex-1`} onClick={() => setMan(k as boolean)}>{l}</button>)}</div>}
        <label className="flex items-center gap-2 text-[11px] text-[var(--nle-t1)]"><input type="checkbox" checked={quiet} onChange={(e) => setQuiet(e.target.checked)} />Keep the original sound quietly underneath</label>
        <button className={runBtn} disabled={dbusy || !mains.length} onClick={dub}>{dbusy ? <Loader2 size={13} className="animate-spin" /> : <Speech size={13} />}{dbusy ? 'Translating and speaking…' : dubbed.length ? 'Translate the voice again' : 'Translate the voice'}</button>
        <div className="text-[10px] text-[var(--nle-t2)] leading-snug">{mains.length ? 'It follows the captions, so correct them first in Edit words. The voice is not the speaker\'s own.' : 'Make captions first: they say what is spoken and when.'}</div>
      </Tool>}
      {phoneOnly() && ['auto', 'lyrics'].includes(ccat) && <div className="text-[11px] text-[var(--nle-t3)] leading-snug mt-2">Runs on this phone with a small free speech model (74 MB, downloaded once). It is good at English and other big languages, but makes more mistakes in Bengali. A PC uses a bigger model.</div>}
      {ccat === 'styles' && <>
        <div className="text-[11px] text-[var(--nle-t3)] mb-2">{say('Click', 'Tap')} a style{caps.length ? ': every caption changes at once.' : ' for the next captions you make.'}</div>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(80px,1fr))] gap-x-1.5 gap-y-2">{CAP_STYLES.map(([k, l, st]) => (
          <div key={k} className="nle-lib"><button className="nle-lib-art nle-capt" aria-pressed={style === k} title={l} onClick={() => restyle(k)}>{capArt(st)}</button>
            <div className="nle-lib-name">{l}</div></div>))}</div>
      </>}
      {ccat === 'edit' && (caps.length ? <div className="space-y-2">
        <div className="grid grid-cols-[1fr_1fr_auto] gap-1">
          <label className="nle-search !h-7"><Search size={12} /><input dir="auto" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find" aria-label="Find in captions" /></label>
          <input dir="auto" className="field !h-7 !text-xs" value={repl} onChange={(e) => setRepl(e.target.value)} placeholder="Replace with" aria-label="Replace with" />
          <button className="hud-btn !h-7 !text-[11px]" disabled={!rx || !hits.length} title="Replace in every caption"
            onClick={() => { commit({ ...p, texts: p.texts.map((y) => (y.cap && rx && y.text.match(rx) ? { ...y, text: y.text.replace(rx, repl).trim() || y.text } : y)) }); toast(`Replaced in ${hits.length} captions`) }}>Replace{rx ? ` (${hits.length})` : ''}</button>
        </div>
        {rx && !hits.length && <div className="text-[11px] text-[var(--nle-t3)]">Not found.</div>}
        <div className="space-y-1">{hits.map((x) => (
          <div key={x.id} className="flex items-start gap-1.5">
            <button className="text-[10px] text-[var(--nle-acc-hi)] tabular-nums pt-1.5 w-9 shrink-0 text-left hover:underline" title="Go to this caption" onClick={() => seek(x.start + 0.01)}>{fmt(x.start)}</button>
            <input key={x.text} dir="auto" className={`field bn !h-7 !text-xs flex-1 ${x.tr ? 'opacity-75' : ''}`} defaultValue={x.text} aria-label={`${x.tr ? 'Translated line' : 'Caption'} at ${fmt(x.start)}`}
              onBlur={(e) => e.target.value.trim() !== x.text && commit({ ...p, texts: p.texts.map((y) => (y.id === x.id ? { ...y, text: e.target.value.trim() || y.text } : y)) })} />
          </div>))}</div>
        <div className="flex gap-1">
          <button className="hud-btn flex-1 justify-center !text-[11px]" onClick={() => restyle(style)}>Restyle all</button>
          <button className="hud-btn !text-[11px] text-rose-300" onClick={() => commit({ ...p, texts: p.texts.filter((x) => !x.cap) })}>Remove all</button>
        </div>
      </div> : <div className="text-[12px] text-[var(--nle-t3)] py-4 text-center">No captions yet. Make them in Auto captions.</div>)}
    </CatPanel>)
  return (
    <div className="space-y-2.5">
      {busy && <Working compact title={{ captions: 'Making captions', beats: 'Finding the beat', reframe: 'Reframing' }[ai!.tool!] || 'Working'} step={ai?.step} />}
      <>
      {(!pick || pick === 'clean') && <Tool icon={<AudioLines size={16} />} title="Clean voice" note="Removes hum, hiss and background noise and evens out the loudness.">
        <button className={runBtn} disabled={!talk.length} onClick={() => commit({ ...p, clips: p.clips.map((c) => (talk.includes(c) ? { ...c, denoise: cleaned < talk.length } : c)), audio: p.audio })}>
          <Sparkles size={13} />{cleaned && cleaned === talk.length ? 'Turn off' : 'Clean every clip'}</button>
        <div className="text-[10px] text-[var(--nle-t2)]">{talk.length ? `${cleaned} of ${talk.length} clips cleaned. The first play after turning it on takes a few seconds.` : 'No clip with sound yet.'}</div>
      </Tool>}
      {(!pick || pick === 'reframe') && <Tool icon={<Crop size={16} />} title="Auto reframe" note="Changes the shape and keeps the subject in the picture." busy={now('reframe')}>
        <div className="grid grid-cols-4 gap-1">{ASPECTS.map(([k, w, h]) => (
          <button key={k} disabled={busy || !p.clips.length} className={pill(p.w === w && p.h === h)}
            onClick={() => { commit({ ...p, w, h }); setTimeout(() => run('reframe', {}), 900) }}>{k}</button>))}</div>
        <div className="text-[10px] text-[var(--nle-t2)]">Pick a shape. Fine-tune each clip with Framing in {say('the right panel', 'Edit')}.</div>
      </Tool>}
      {(!pick || pick === 'beats') && <Tool icon={<Activity size={16} />} title="Cut to the beat" note="Finds the beat of your music and moves every cut onto it." busy={now('beats')}>
        {tracks.length ? <>
          {tracks.length > 1 && <select className="field !h-8 !text-xs w-full" value={mus} onChange={(e) => setMusic(e.target.value)}>
            {tracks.map((m) => <option key={m} value={m}>{media[m]?.name}</option>)}</select>}
          <button className={runBtn} disabled={busy || p.clips.length < 2} onClick={() => run('beats', { media: mus })}><Sparkles size={13} />Sync cuts to the beat</button>
          {beats && beats.media === mus && <div className="text-[10px] text-[var(--nle-t2)]">{Math.round(beats.bpm)} BPM · {beats.beats.length} beats marked on the music track</div>}
          {p.clips.length < 2 && <div className="text-[10px] text-[var(--nle-t2)]">Split the video into a few clips first.</div>}
        </> : <div className="text-[11px] text-[var(--nle-t2)]">Add music from Media with + first.</div>}
      </Tool>}
      </>
    </div>
  )
}

function Templates({ p, commit }: { p: Project; commit: (p: Project) => void }) {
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

type LeftProps = { creator?: boolean; setP: (p: Project) => void; onAuto: (c: Clip, on: boolean) => void | Promise<void> } & React.ComponentProps<typeof MediaBin> & React.ComponentProps<typeof SmartTools> & { tab: LTab; setTab: (t: LTab) => void; sel: Sel; setSel: (s: Sel) => void; at: number; busy: string; onCut: (c: Clip, on: boolean, main?: boolean) => void | Promise<void>; onAi: (op: AiOp, o?: any) => void; onOpenCut: () => void; setPeek: (p: Peek) => void
  onFix: (op: string) => void; onMatch: (ref: string, all: boolean) => void }
const RAIL: [LTab, string, React.ReactNode][] = [
  ['media', 'Media', <Film size={19} key="m" />], ['audio', 'Audio', <Music size={19} key="a" />], ['text', 'Text', <Type size={19} key="t" />],
  ['captions', 'Captions', <Captions size={19} key="c" />], ['effects', 'Effects', <Sparkles size={19} key="e" />], ['trans', 'Transitions', <Blend size={19} key="r" />],
  ['filters', 'Filters', <SlidersHorizontal size={19} key="f" />], ['stickers', 'Stickers', <Smile size={19} key="s" />], ['cutout', 'AI Tools', <Wand2 size={19} key="x" />],
]
function LeftPanel(props: LeftProps & { bare?: boolean }) {
  const { tab, setTab } = props
  useEffect(() => { if (props.ai?.status === 'running' && tab !== 'captions' && tab !== 'cutout') setTab(props.ai?.tool === 'captions' ? 'captions' : 'cutout') }, [props.ai?.status])
  const active = tab === 'templates' ? 'filters' : tab === 'smart' ? 'cutout' : tab
  if (props.creator) {
    const on = creatorTab(tab), q = { p: props.p, media: props.media, sel: props.sel, at: props.at, setP: props.setP, commit: props.commit }
    return <div data-library className={props.bare ? 'flex-1 min-h-0 flex' : 'flex gap-2 shrink-0 min-h-0'}>
      {!props.bare && <nav className="nle-rail nle-panel w-[80px] shrink-0 flex flex-col py-1.5 gap-0.5" aria-label="Creator Mode">
        {CREATOR_TABS.map(([k, l, ic, to]) => <button key={k} aria-current={on === k ? 'page' : undefined} onClick={() => setTab(to)}>{ic}<span>{l}</span></button>)}</nav>}
      <aside className={`flex flex-col min-h-0 overflow-hidden ${props.bare ? 'flex-1 w-full' : 'nle-panel w-[300px] xl:w-[340px] shrink-0'}`} aria-label={CREATOR_TABS.find(([k]) => k === on)![1]}>
        {on === 'text' && <div className="cr-seg p-2.5 pb-0"><button className="nle-seg" aria-pressed={tab !== 'captions'} onClick={() => setTab('text')}>Titles</button><button className="nle-seg" aria-pressed={tab === 'captions'} onClick={() => setTab('captions')}>Captions</button></div>}
        <div className={`nle-lp-body flex-1 min-h-0 ${on === 'media' || (on === 'text' && tab !== 'captions') ? 'flex' : 'overflow-y-auto scroll-thin'}`}>
          {on === 'media' ? <MediaBin {...props} onNest={undefined} onMulticam={undefined} /> : on === 'sound' ? <QuickSound {...q} library={<MediaBin key="audio" {...props} only="audio" />} />
            : on === 'look' ? <QuickLook {...q} busy={props.busy} onAuto={props.onAuto} /> : tab === 'captions' ? <div className="flex min-h-full"><SmartTools {...props} part="captions" /></div> : <TextPane p={props.p} commit={props.commit} at={props.at} setSel={props.setSel} />}
        </div></aside></div>
  }
  const title = tab === 'smart' || tab === 'cutout' ? 'AI Tools' : tab === 'templates' ? 'Templates' : RAIL.find(([k]) => k === tab)?.[1]
  return (
    <div data-library className={props.bare ? 'flex-1 min-h-0 flex' : 'flex gap-2 shrink-0 min-h-0'}>
      {!props.bare && <nav className="nle-rail nle-panel w-[80px] shrink-0 flex flex-col py-1.5 gap-0.5 overflow-y-auto scroll-thin" aria-label="Assets">
        {RAIL.map(([k, l, ic]) => (
          <button key={k} aria-current={active === k ? 'page' : undefined} onClick={() => setTab(k)} title={l}>{ic}<span>{l}</span></button>))}
      </nav>}
      <aside className={`flex flex-col min-h-0 overflow-hidden ${props.bare ? 'flex-1 w-full' : 'nle-panel w-[300px] xl:w-[340px] shrink-0'}`} aria-label={title}>
        <div className={`nle-lp-body flex-1 min-h-0 ${LIB_TABS.includes(tab) ? 'flex' : 'overflow-y-auto scroll-thin p-3'}`}>
          {tab === 'media' ? <MediaBin {...props} />
            : tab === 'audio' ? <MediaBin key="audio" {...props} only="audio" />
              : tab === 'captions' ? <SmartTools {...props} part="captions" />
                : tab === 'trans' ? <TransitionsPane p={props.p} sel={props.sel} commit={props.commit} setPeek={props.setPeek} />
                  : tab === 'templates' ? <Templates p={props.p} commit={props.commit} />
                    : tab === 'filters' ? <EffectsPane p={props.p} sel={props.sel} commit={props.commit} openTemplates={() => setTab('templates')} setPeek={props.setPeek} />
                      : tab === 'effects' ? <FxPane p={props.p} sel={props.sel} commit={props.commit} setPeek={props.setPeek} at={props.at} setSel={props.setSel} media={props.media} onCut={props.onCut} />
                        : tab === 'text' ? <TextPane p={props.p} commit={props.commit} at={props.at} setSel={props.setSel} />
                          : tab === 'stickers' ? <StickersPane p={props.p} commit={props.commit} at={props.at} setSel={props.setSel} media={props.media} onOverlay={props.onOverlay} setMedia={props.setMedia} />
                            : <AiPane {...props} />}
        </div>
      </aside>
    </div>
  )
}

// ── asset library: categories, search, favourites, picture tiles, hover preview ──
type Peek = { f: (c: Clip) => Clip } | null
const LIB_TABS: LTab[] = ['media', 'audio', 'captions', 'text', 'effects', 'trans', 'filters', 'stickers', 'cutout', 'smart']
type LibItem = { id: string; name: string; cats: string[]; art: React.ReactNode; on?: boolean; apply: () => void; peek?: (c: Clip) => Clip; disabled?: boolean; title?: string }
const favKey = (k: string) => `fulato.fav.${k}`
function useFav(store: string) {
  const [fav, setFav] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(favKey(store)) || '[]') } catch { return [] } })
  const star = (id: string) => { const n = fav.includes(id) ? fav.filter((x) => x !== id) : [...fav, id]; setFav(n); localStorage.setItem(favKey(store), JSON.stringify(n)) }
  return [fav, star] as const
}
/** Same layout as the asset library: category list on the left, a scrolling area on the right. */
function CatPanel({ cats, cat, setCat, children, label, onDrop }: {
  cats: [string, React.ReactNode, number?][]; cat: string; setCat: (k: string) => void; children: React.ReactNode; label?: string; onDrop?: (f: FileList) => void
}) {
  const [drop, setDrop] = useState(false)
  return <>
    <nav className="nle-cats" aria-label={label || 'Categories'}>{cats.map(([k, l, n]) => k.startsWith('-') ? <div key={k} className="nle-cat-h">{l}</div> : (
      <button key={k} aria-current={cat === k ? 'true' : undefined} onClick={() => setCat(k)}>{k === 'fav' && <Star size={11} />}<span className="truncate">{l}</span>{n !== undefined && <span className="nle-cat-n">{n}</span>}</button>))}</nav>
    <div className={`flex-1 min-w-0 min-h-0 overflow-y-auto scroll-thin p-2.5 ${drop ? 'ring-2 ring-inset ring-[var(--nle-acc-hi)]' : ''}`}
      onDragOver={onDrop && ((e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrop(true) } })} onDragLeave={() => setDrop(false)}
      onDrop={onDrop && ((e) => { setDrop(false); if (e.dataTransfer.files.length) { e.preventDefault(); onDrop(e.dataTransfer.files) } })}>{children}</div>
  </>
}
function Library({ store, cats, items, cols = 3, top, foot, setPeek, empty, demo }: {
  demo?: boolean; store: string; cats: [string, string][]; items: LibItem[]; cols?: 2 | 3 | 4 | 6; top?: React.ReactNode; foot?: React.ReactNode; setPeek?: (p: Peek) => void; empty?: string
}) {
  const [cat, setCat] = useState('all')
  const [q, setQ] = useState('')
  const [scene, setScene] = useState(() => localStorage.getItem('fulato.lib.pic') !== 'clip')
  const flip = (v: boolean) => { setScene(v); localStorage.setItem('fulato.lib.pic', v ? 'scene' : 'clip') }
  const [fav, setFav] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(favKey(store)) || '[]') } catch { return [] } })
  useEffect(() => () => setPeek?.(null), [])
  const star = (id: string) => { const n = fav.includes(id) ? fav.filter((x) => x !== id) : [...fav, id]; setFav(n); localStorage.setItem(favKey(store), JSON.stringify(n)) }
  const words = q.trim().toLowerCase()
  const shown = items.filter((it) => (cat === 'all' || (cat === 'fav' ? fav.includes(it.id) : it.cats.includes(cat))) && (!words || it.name.toLowerCase().includes(words)))
  const all: [string, string][] = [['fav', 'Favorites'], ['all', 'All'], ...cats]
  // columns follow the panel width (no fixed count), so tiles never squash or overflow when the window is resized
  const grid = cols === 2 ? 'grid-cols-[repeat(auto-fill,minmax(82px,1fr))]' : cols === 4 ? 'grid-cols-[repeat(auto-fill,minmax(64px,1fr))]' : cols === 6 ? 'grid-cols-[repeat(auto-fill,minmax(44px,1fr))]' : 'grid-cols-[repeat(auto-fill,minmax(72px,1fr))]'
  return <PicMode.Provider value={scene || !!demo}>
    <nav className="nle-cats" aria-label="Categories">{all.map(([k, l]) => (
      <button key={k} aria-current={cat === k ? 'true' : undefined} onClick={() => setCat(k)}>{k === 'fav' && <Star size={11} />}{l}</button>))}</nav>
    <div className="flex-1 min-w-0 flex flex-col min-h-0">
      <div className="p-2 pb-1.5 space-y-2 shrink-0">
        <label className="nle-search"><Search size={13} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search" /></label>
        {top}
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto scroll-thin px-2 pb-3" onMouseLeave={() => setPeek?.(null)}>
        <div className="flex items-center gap-2 py-1"><span className="flex-1 text-[11px] text-[var(--nle-t3)]">{all.find(([k]) => k === cat)?.[1]} · {shown.length}</span>
          {store !== 'stickers' && store !== 'text' && !demo && <div className="nle-seg2" role="group" aria-label="Tile pictures">
            <button aria-pressed={scene} onClick={() => flip(true)} title="Show every item on the sample picture">Sample</button>
            <button aria-pressed={!scene} onClick={() => flip(false)} title="Show every item on a frame of your clip">My clip</button></div>}
        </div>
        {!shown.length ? <div className="text-[12px] text-[var(--nle-t3)] py-6 text-center">{cat === 'fav' ? say('Click the ☆ on an item to keep it here.', 'Tap the ☆ on an item to keep it here.') : words ? 'Nothing matches your search.' : empty || 'Nothing here yet.'}</div>
          : <div className={`grid ${grid} gap-x-1.5 gap-y-2`}>{shown.map((it) => (
            <div key={it.id} className="nle-lib" aria-disabled={it.disabled || undefined}>
              <button className="nle-lib-art" aria-pressed={!!it.on} disabled={it.disabled} title={it.title || it.name} onClick={it.apply}
                onMouseEnter={() => it.peek && !it.disabled && setPeek?.({ f: it.peek })} onFocus={() => it.peek && setPeek?.({ f: it.peek })} onBlur={() => setPeek?.(null)}>{it.art}</button>
              <button className="nle-lib-star" aria-pressed={fav.includes(it.id)} title={fav.includes(it.id) ? 'Remove from favourites' : 'Add to favourites'} onClick={() => star(it.id)}><Star size={11} fill={fav.includes(it.id) ? 'currentColor' : 'none'} /></button>
              <div className="nle-lib-name">{it.name}</div>
            </div>))}</div>}
        {foot}
      </div>
    </div>
  </PicMode.Provider>
}
/** Library tiles show our own 2D sample scene by default; the switch shows a frame of the user's clip instead. */
const SCENE = ['./samples/scene-a.svg', './samples/scene-b.svg']
const PicMode = createContext(true)
const usePicSrc = () => { const scene = useContext(PicMode); return (mid: string | undefined, b = false): string => (scene ? SCENE[b ? 1 : 0] : mid ? thumb(mid) : '') }
/** A frame with a CSS look, for library tiles. */
function Pic({ mid, filter, cls, children }: { mid?: string; filter?: string; cls?: string; children?: React.ReactNode }) {
  const src = usePicSrc()(mid)
  return <span className={`nle-pic ${cls || ''}`}>{src ? <img src={src} alt="" loading="lazy" style={{ filter: filter || undefined }} /> : <i className="nle-pic-ph" />}{children}</span>
}
/** Pixelated copy of a frame, drawn small then scaled up. */
function PixPic({ mid }: { mid?: string }) {
  const cv = useRef<HTMLCanvasElement>(null)
  const src = usePicSrc()(mid)
  useEffect(() => {
    if (!src) return
    const im = new Image(); im.crossOrigin = 'anonymous'; im.src = src
    im.onload = () => { const c = cv.current; if (!c) return; const x = c.getContext('2d')!; c.width = 16; c.height = 12; x.drawImage(im, 0, 0, 16, 12) }
  }, [src])
  return <span className="nle-pic"><canvas ref={cv} style={{ imageRendering: 'pixelated' }} /></span>
}
/** A frame of the user's clip drawn through the real color engine (same as the preview and export). */
const GRADE_THUMBS = new Map<string, string>()
function GradePic({ mid, g, id }: { mid?: string; g: Grade; id: string }) {
  const base = usePicSrc()(mid)
  const key = `${base}|${id}`
  const [src, setSrc] = useState(() => GRADE_THUMBS.get(key) || '')
  useEffect(() => {
    if (!base || GRADE_THUMBS.has(key)) { setSrc(GRADE_THUMBS.get(key) || ''); return }
    let live = true
    const im = new Image(); im.crossOrigin = 'anonymous'; im.src = base
    im.onload = () => { const u = gradeThumb(im, withFilter(g), 120, 120); if (u) GRADE_THUMBS.set(key, u); if (live) setSrc(u) }
    return () => { live = false }
  }, [key])
  return <span className="nle-pic">{src ? <img src={src} alt="" /> : base ? <img src={base} alt="" loading="lazy" /> : <i className="nle-pic-ph" />}</span>
}
function TrPic({ a, b, k }: { a?: string; b?: string; k: string }) {
  const scene = useContext(PicMode), src = usePicSrc(), A = src(a), B = scene ? src(b, true) : src(b)
  const js = !!TRANSX[k], hot = js
  const [box, now] = useTileClock<HTMLSpanElement>(js)
  const ph = (now / 1.6) % 1, u = Math.min(1, Math.max(0, (ph - 0.15) / 0.45))
  const st: React.CSSProperties = !scene && b === a ? { filter: 'hue-rotate(150deg) saturate(1.3)' } : {}
  const jsSt: React.CSSProperties = js ? (hot ? { ...txCss(TRANSX[k], u), opacity: (txCss(TRANSX[k], u).opacity as number) ?? 1, ...(st.filter && !TRANSX[k].from.filter ? { filter: st.filter } : {}) } : { opacity: 0 }) : st
  return <span ref={box} className={`nle-pic nle-tr ${js ? 'tr-js' : `tr-${k}`}`}>
    {A ? <img src={A} alt="" loading="lazy" /> : <i className="nle-pic-ph" />}{B && <img src={B} alt="" loading="lazy" className="b" style={jsSt} />}</span>
}
const FILTER_CATS: [string, string][] = [['portrait', 'Portrait'], ['life', 'Life'], ['landscape', 'Landscape'], ['night', 'Night'], ['mono', 'Mono'], ['movies', 'Movies'], ['film', 'Film'], ['retro', 'Retro'], ['food', 'Food'], ['editorial', 'Editorial']]
const FILTER_CAT: Record<string, string[]> = {
  '': ['portrait', 'life', 'night', 'mono', 'film', 'editorial'], ...Object.fromEntries(LOOKS.map(([k, l]) => [k, l.cats || []])),
}
const TRANS_CATS: [string, string][] = [['basic', 'Basic'], ['light', 'Light'], ['slide', 'Slide'], ['wipe', 'Wipe'], ['shape', 'Shape'], ['camera', 'Camera'], ['glitch', 'Glitch'], ['blur', 'Blur']]
const TRANS_CAT: Record<string, string[]> = {
  ...Object.fromEntries(Object.entries(TRANSX).map(([k, d]) => [k, d.cats])),
  none: ['basic'], fade: ['basic'], black: ['basic', 'light'], white: ['light'], blur: ['light', 'camera', 'blur'], 'slide-left': ['slide'], 'slide-up': ['slide'], 'slide-right': ['slide'], 'slide-down': ['slide'],
  'whip-left': ['slide', 'camera', 'blur'], 'whip-right': ['slide', 'camera', 'blur'], drop: ['slide'], wipe: ['wipe'], 'wipe-right': ['wipe'], 'wipe-up': ['wipe'], 'wipe-down': ['wipe'], 'split-v': ['wipe', 'shape'], 'split-h': ['wipe', 'shape'],
  iris: ['shape'], diagonal: ['shape', 'wipe'], zoom: ['camera'], 'zoom-out': ['camera'], spin: ['camera'], pop: ['camera', 'basic'], 'box': ['shape'], 'corner': ['shape', 'wipe'], 'diamond': ['shape'], 'flip': ['camera'], 'turn': ['camera', 'slide'], 'zoom-blur': ['camera', 'light', 'blur'], 'glitch': ['light', 'glitch'], 'swirl': ['camera'], 'stretch': ['shape'], 'tilt': ['slide'], 'bounce': ['slide'],
}
function newText(p: Project, commit: (p: Project) => void, at: number, setSel: (s: Sel) => void, ch: Partial<Txt>) {
  const x: Txt = { id: uid(), text: 'Your text', start: at, dur: 3, x: 0.5, y: 0.3, size: 80, color: '#ffffff', bg: '', font: 'bold', anim: 'pop', stroke: true, ...ch }
  commit({ ...p, texts: [...p.texts, x] }); setSel({ kind: 'text', id: x.id })
}
const TEXT_PRESETS: [string, Partial<Txt>][] = [
  ['Title', { text: 'Title', size: 120, font: 'bold', y: 0.3, stroke: true, anim: 'pop' }],
  ['Subtitle', { text: 'Subtitle', size: 64, font: 'sans', y: 0.42, stroke: true, anim: 'fade' }],
  ['Lower third', { text: 'Name · Role', size: 52, font: 'sans', y: 0.82, bg: '#000000', stroke: false, anim: 'slide' }],
  ['Caption box', { text: 'Your caption', size: 60, font: 'bold', y: 0.75, bg: '#4f46e5', stroke: false, anim: 'pop' }],
  ['Yellow pop', { text: 'WOW', size: 150, font: 'bold', y: 0.5, color: '#facc15', stroke: true, anim: 'bounce' }],
  ['Word by word', { text: 'One word at a time', size: 72, font: 'bold', y: 0.6, stroke: true, anim: 'words' }],
  ['Serif quote', { text: '“A quote”', size: 84, font: 'serif', y: 0.45, stroke: false, anim: 'blur' }],
  ['Code label', { text: 'npm run dev', size: 56, font: 'mono', y: 0.2, bg: '#111827', stroke: false, anim: 'fade' }],
  ['Big headline', { text: 'BIG NEWS', size: 170, font: 'bold', y: 0.35, color: '#ffffff', stroke: true, anim: 'zoom' }],
  ['Red alert', { text: 'BREAKING', size: 96, font: 'bold', y: 0.2, color: '#ffffff', bg: '#dc2626', stroke: false, anim: 'slide' }],
  ['Neon pink', { text: 'Tonight', size: 110, font: 'serif', y: 0.4, color: '#f472b6', stroke: true, anim: 'blur' }],
  ['Mint label', { text: 'New', size: 70, font: 'bold', y: 0.15, color: '#052e16', bg: '#6ee7b7', stroke: false, anim: 'pop' }],
  ['Sky title', { text: 'Travel diary', size: 100, font: 'serif', y: 0.3, color: '#7dd3fc', stroke: true, anim: 'fade' }],
  ['Orange punch', { text: 'SALE', size: 160, font: 'bold', y: 0.5, color: '#fb923c', stroke: true, anim: 'bounce' }],
  ['Clean caption', { text: 'Clean caption', size: 58, font: 'sans', y: 0.78, color: '#ffffff', stroke: true, anim: 'fade' }],
  ['Yellow words', { text: 'Every word pops', size: 70, font: 'bold', y: 0.72, color: '#fde047', stroke: true, anim: 'words' }],
  ['Boxed caption', { text: 'Boxed caption', size: 56, font: 'sans', y: 0.8, color: '#ffffff', bg: '#000000', stroke: false, anim: 'pop' }],
  ['Purple box', { text: 'Subscribe', size: 64, font: 'bold', y: 0.85, color: '#ffffff', bg: '#7c3aed', stroke: false, anim: 'slide' }],
  ['Mono tag', { text: '#tag', size: 60, font: 'mono', y: 0.1, color: '#a3e635', stroke: false, anim: 'words' }],
  ['Quiet note', { text: 'a quiet note', size: 50, font: 'serif', y: 0.88, color: '#e5e7eb', stroke: false, anim: 'blur' }],
  ['Indic title', { text: 'शीर्षक', size: 110, font: 'bangla', y: 0.3, color: '#ffffff', stroke: true, anim: 'pop' }],
  ['Countdown', { text: '3 · 2 · 1', size: 130, font: 'bold', y: 0.5, color: '#ffffff', stroke: true, anim: 'zoom' }],
]
const TEXT_CAT: Record<string, string[]> = {
  Title: ['titles'], Subtitle: ['titles'], 'Lower third': ['labels', 'captions'], 'Caption box': ['captions'], 'Yellow pop': ['titles', 'bold'], 'Word by word': ['captions'], 'Serif quote': ['titles', 'elegant'], 'Code label': ['labels'],
  'Big headline': ['titles', 'bold'], 'Red alert': ['labels', 'bold'], 'Neon pink': ['titles', 'elegant'], 'Mint label': ['labels'], 'Sky title': ['titles', 'elegant'], 'Orange punch': ['bold'],
  'Clean caption': ['captions'], 'Yellow words': ['captions', 'bold'], 'Boxed caption': ['captions'], 'Purple box': ['labels'], 'Mono tag': ['labels'], 'Quiet note': ['elegant', 'captions'], 'Indic title': ['titles'], Countdown: ['bold', 'titles'],
}
// more original text styles: each of the five groups gets 10 colors x 3 looks
const TEXT_TONES: [string, string, string][] = [['White', '#ffffff', '#111827'], ['Gold', '#facc15', '#422006'], ['Coral', '#fb7185', '#ffffff'], ['Sky', '#7dd3fc', '#0c4a6e'], ['Mint', '#6ee7b7', '#052e16'],
  ['Lilac', '#c4b5fd', '#2e1065'], ['Orange', '#fb923c', '#ffffff'], ['Lime', '#a3e635', '#1a2e05'], ['Rose', '#f9a8d4', '#500724'], ['Ice', '#e0f2fe', '#0f172a']]
const TEXT_LOOKS: [string, string, string, (c: string, d: string) => Partial<Txt>][] = [
  ['titles', 'Title', 'Title', (c) => ({ size: 120, font: 'bold', y: 0.3, color: c, stroke: true, anim: 'pop' })],
  ['titles', 'Headline', 'HEADLINE', (c) => ({ size: 140, font: 'bold', y: 0.35, color: c, stroke: true, anim: 'zoom' })],
  ['titles', 'Heading', 'Heading', (c) => ({ size: 104, font: 'serif', y: 0.3, color: c, stroke: true, anim: 'fade' })],
  ['captions', 'Caption', 'Your caption here', (c) => ({ size: 58, font: 'bold', y: 0.78, color: c, stroke: true, anim: 'fade' })],
  ['captions', 'Words', 'Word by word', (c) => ({ size: 66, font: 'bold', y: 0.72, color: c, stroke: true, anim: 'words' })],
  ['captions', 'Caption box', 'Boxed caption', (c, d) => ({ size: 56, font: 'sans', y: 0.8, color: d, bg: c, stroke: false, anim: 'pop' })],
  ['labels', 'Label', 'Label', (c, d) => ({ size: 56, font: 'bold', y: 0.15, color: d, bg: c, stroke: false, anim: 'slide' })],
  ['labels', 'Tag', '#tag', (c) => ({ size: 58, font: 'mono', y: 0.12, color: c, stroke: false, anim: 'words' })],
  ['labels', 'Badge', 'NEW', (c, d) => ({ size: 64, font: 'bold', y: 0.18, color: d, bg: c, stroke: false, anim: 'bounce' })],
  ['bold', 'Punch', 'WOW', (c) => ({ size: 160, font: 'bold', y: 0.5, color: c, stroke: true, anim: 'bounce' })],
  ['bold', 'Shout', 'NOW!', (c) => ({ size: 170, font: 'bold', y: 0.45, color: c, stroke: true, anim: 'zoom' })],
  ['bold', 'Impact', 'BOOM', (c) => ({ size: 150, font: 'bold', y: 0.5, color: c, stroke: true, anim: 'pop' })],
  ['elegant', 'Serif', 'Elegant', (c) => ({ size: 96, font: 'serif', y: 0.4, color: c, stroke: false, anim: 'blur' })],
  ['elegant', 'Quote', '“A quote”', (c) => ({ size: 80, font: 'serif', y: 0.45, color: c, stroke: false, anim: 'fade' })],
  ['elegant', 'Whisper', 'softly', (c) => ({ size: 64, font: 'serif', y: 0.85, color: c, stroke: false, anim: 'blur' })],
]
for (const [cat, look, text, mk] of TEXT_LOOKS) for (const [tone, c, d] of TEXT_TONES) {
  const n = `${tone} ${look.toLowerCase()}`
  if (TEXT_CAT[n]) continue
  TEXT_PRESETS.push([n, { text, ...mk(c, d) }]); TEXT_CAT[n] = [cat]
}
// ── graphics templates: a few texts made to go together, placed at the playhead (sizes are for a 1080 px short side) ──
type GPart = Partial<Txt> & { dt?: number }
const LT = (name: Partial<Txt>, role: Partial<Txt>, al: 'l' | 'r' = 'l'): GPart[] => {
  const x = al === 'l' ? 0.06 : 0.94
  return [{ text: 'Your Name', x, y: 0.79, size: 58, font: 'bold', anim: al === 'l' ? 'slide-right' : 'slide-left', out: 'fade', stroke: false, al, ...name },
    { text: 'Title or role', x, y: 0.855, size: 38, font: 'sans', anim: al === 'l' ? 'slide-right' : 'slide-left', out: 'fade', stroke: false, al, dt: 0.18, ...role }]
}
const GRAPHICS: [string, string, GPart[]][] = [
  ['lower', 'Classic', LT({ color: '#ffffff', bg: '#111827' }, { color: '#111827', bg: '#ffffff' })],
  ['lower', 'Red accent', LT({ color: '#ffffff', bg: '#e11d48' }, { color: '#ffffff', bg: '#111111' })],
  ['lower', 'Indigo', LT({ color: '#ffffff', bg: '#4f46e5' }, { color: '#e0e7ff', bg: '#312e81' })],
  ['lower', 'Minimal', LT({ color: '#ffffff', stroke: true, anim: 'fade' }, { color: '#e5e7eb', stroke: true, anim: 'fade' })],
  ['lower', 'Neon', LT({ tfx: 'neon-blue', anim: 'flicker-in' }, { color: '#bae6fd', stroke: true, anim: 'fade' })],
  ['lower', 'Gold', LT({ tfx: 'gold', font: 'serif', size: 64, anim: 'rise' }, { color: '#fef3c7', font: 'serif', stroke: true, anim: 'fade' })],
  ['lower', 'Right side', LT({ color: '#ffffff', bg: '#0f766e' }, { color: '#ccfbf1', bg: '#134e4a' }, 'r')],
  ['lower', 'Breaking news', [{ text: 'LIVE', x: 0.06, y: 0.8, size: 40, font: 'bold', color: '#ffffff', bg: '#dc2626', anim: 'pop', out: 'fade', stroke: false, al: 'l', loop: 'blink' },
    { text: 'Your headline goes here', x: 0.06, y: 0.87, size: 50, font: 'bold', color: '#ffffff', bg: '#0b1220', anim: 'wipe', out: 'fade', stroke: false, al: 'l', dt: 0.2 }]],
  ['title', 'Cinema', [{ text: 'The Title', y: 0.45, size: 130, font: 'serif', color: '#ffffff', anim: 'blur', out: 'fade', stroke: false },
    { text: 'A  FILM  BY  YOUR  NAME', y: 0.57, size: 36, font: 'sans', color: '#d1d5db', anim: 'fade', out: 'fade', stroke: false, dt: 0.6 }]],
  ['title', 'Big and bold', [{ text: 'BIG TITLE', y: 0.45, size: 170, font: 'bold', color: '#facc15', anim: 'zoom', out: 'zoom', stroke: true },
    { text: 'with a short line under it', y: 0.58, size: 48, font: 'bold', color: '#111111', bg: '#ffffff', anim: 'rise', out: 'fade', stroke: false, dt: 0.3 }]],
  ['title', 'Chapter', [{ text: 'CHAPTER 1', y: 0.4, size: 42, font: 'mono', color: '#facc15', anim: 'letters', out: 'fade', stroke: false },
    { text: 'The Beginning', y: 0.5, size: 112, font: 'serif', color: '#ffffff', anim: 'rise', out: 'fade', stroke: true, dt: 0.5 }]],
  ['title', 'Sunset', [{ text: 'Summer', y: 0.45, size: 160, font: 'bold', tfx: 'sunset', anim: 'pop', out: 'fade', stroke: false },
    { text: 'memories', y: 0.57, size: 60, font: 'serif', color: '#ffffff', anim: 'fade', out: 'fade', stroke: true, dt: 0.4 }]],
  ['title', 'Chrome', [{ text: 'CHROME', y: 0.47, size: 150, font: 'bold', tfx: 'chrome', anim: 'flip', out: 'fade', stroke: false },
    { text: 'presents', y: 0.36, size: 44, font: 'sans', color: '#e5e7eb', anim: 'fade', out: 'fade', stroke: true }]],
  ['title', 'Neon sign', [{ text: 'OPEN LATE', y: 0.47, size: 130, font: 'bold', tfx: 'neon-pink', anim: 'flicker-in', out: 'flicker-out', loop: 'flicker', stroke: false }]],
  ['title', 'Arch', [{ text: 'ONCE UPON A TIME', y: 0.5, size: 90, font: 'serif', color: '#ffffff', anim: 'letters', wm: 'fade', out: 'fade', stroke: true, arc: 0.45 }]],
  ['social', 'Subscribe', [{ text: 'SUBSCRIBE', y: 0.8, size: 64, font: 'bold', color: '#ffffff', bg: '#dc2626', anim: 'pop', out: 'pop', loop: 'pulse', stroke: false },
    { text: '🔔', x: 0.72, y: 0.8, size: 72, font: 'sans', anim: 'pop', out: 'fade', loop: 'swing', stroke: false, dt: 0.4 },
    { text: '👆', x: 0.56, y: 0.87, size: 70, font: 'sans', anim: 'rise', out: 'fade', stroke: false, dt: 0.8 }]],
  ['social', 'Like and subscribe', [{ text: '👍 LIKE', x: 0.485, y: 0.8, size: 56, font: 'bold', color: '#ffffff', bg: '#2563eb', anim: 'slide-right', out: 'fade', stroke: false, al: 'r' },
    { text: 'SUBSCRIBE', x: 0.515, y: 0.8, size: 56, font: 'bold', color: '#ffffff', bg: '#dc2626', anim: 'slide-left', out: 'fade', stroke: false, al: 'l', dt: 0.2, loop: 'pulse' }]],
  ['social', 'Follow', [{ text: '+ FOLLOW', y: 0.78, size: 60, font: 'bold', color: '#ffffff', bg: '#ec4899', anim: 'bounce', out: 'pop', stroke: false },
    { text: '@yourname', y: 0.86, size: 44, font: 'bold', color: '#ffffff', anim: 'fade', out: 'fade', stroke: true, dt: 0.3 }]],
  ['social', 'Comment below', [{ text: '💬 Tell me in the comments', y: 0.8, size: 50, font: 'bold', color: '#111827', bg: '#ffffff', anim: 'rise', out: 'fade', loop: 'bob', stroke: false }]],
  ['social', 'Swipe up', [{ text: '⬆', y: 0.8, size: 80, font: 'sans', color: '#ffffff', anim: 'fade', out: 'fade', loop: 'bob', stroke: true },
    { text: 'SWIPE UP', y: 0.87, size: 48, font: 'bold', color: '#ffffff', anim: 'letters', out: 'fade', stroke: true, dt: 0.2 }]],
  ['end', 'Thanks for watching', [{ text: 'Thanks for watching', y: 0.45, size: 100, font: 'serif', color: '#ffffff', anim: 'blur', out: 'fade', stroke: true },
    { text: 'See you next time', y: 0.56, size: 50, font: 'sans', color: '#d1d5db', anim: 'fade', out: 'fade', stroke: true, dt: 0.5 }]],
  ['end', 'Up next', [{ text: 'UP NEXT', y: 0.35, size: 54, font: 'bold', color: '#111111', bg: '#facc15', anim: 'pop', out: 'fade', stroke: false },
    { text: 'Your next video', y: 0.45, size: 84, font: 'bold', color: '#ffffff', anim: 'rise', out: 'fade', stroke: true, dt: 0.25 }]],
]
const GRAPHICS_CATS: [string, string][] = [['lower', 'Lower thirds'], ['title', 'Title cards'], ['social', 'Subscribe & social'], ['end', 'End cards']]
function newGraphic(p: Project, commit: (p: Project) => void, at: number, setSel: (s: Sel) => void, parts: GPart[]) {
  const k = Math.min(p.w, p.h) / 1080, dur = 4
  const made: Txt[] = parts.map(({ dt = 0, ...ch }) => ({ id: uid(), text: 'Text', x: 0.5, y: 0.5, color: '#ffffff', bg: '', font: 'bold', anim: 'pop', stroke: true,
    ...ch, start: +(at + dt).toFixed(3), dur: +(dur - dt).toFixed(3), size: Math.round((ch.size || 60) * k) }))
  commit({ ...p, texts: [...p.texts, ...made] }); setSel({ kind: 'text', id: made[0].id })
}
/** A project starter (studio_templates.json) drawn small for the home page: its gradient and texts with the real styles. */
export type StudioTemplate = { id: string; name: string; cat: string; aspect: string; dur: number; bg: string[]; texts: GPart[] }
export function TemplateArt({ t, h }: { t: StudioTemplate; h: number }) {
  const [a, b] = t.aspect.split(':').map(Number), w = Math.round((h * a) / b), k = Math.min(w, h) / 1080
  const col = (c?: string) => '#' + String(c || '0x111827').slice(2)
  return <span style={{ position: 'relative', overflow: 'hidden', display: 'block', borderRadius: 8, width: w, height: h, background: `radial-gradient(120% 90% at 50% 45%, transparent 55%, rgba(0,0,0,.35)), linear-gradient(${Math.atan2(h, w) * 180 / Math.PI + 90}deg, ${col(t.bg[0])}, ${col(t.bg[1])})` }}>
    {t.texts.map((q, i) => (
      <span key={i} style={{ position: 'absolute', whiteSpace: 'pre-wrap', left: `${(q.x ?? 0.5) * 100}%`, top: `${(q.y ?? 0.5) * 100}%`, lineHeight: 1.12, maxWidth: w * 0.9, width: 'max-content',
        transform: (q.al === 'l' ? 'translate(0,-50%)' : q.al === 'r' ? 'translate(-100%,-50%)' : 'translate(-50%,-50%)') + (q.arc ? ` perspective(${h}px) rotateX(${q.arc * 25}deg)` : ''),
        textAlign: q.al === 'l' ? 'left' : q.al === 'r' ? 'right' : 'center', fontFamily: fontCss(q.font || 'bold'), fontWeight: 800, fontSize: Math.max(4, (q.size || 60) * k), color: q.color || '#fff',
        background: q.bg && !q.tfx ? q.bg : undefined, padding: q.bg && !q.tfx ? '0.15em 0.45em' : undefined, borderRadius: '0.25em',
        WebkitTextStroke: q.stroke && !q.tfx ? '0.4px #000' : undefined, ...tfxStyle(q.tfx, q.color || '#ffffff') }}>{q.text}</span>))}
  </span>
}
/** A small drawing of a template for its tile (the real styles, shrunk). */
function GraphicArt({ parts }: { parts: GPart[] }) {
  return <span className="nle-pic relative overflow-hidden block" style={{ background: 'linear-gradient(135deg,#334155,#0f172a)' }}>{parts.map((q, i) => (
    <span key={i} className="absolute whitespace-nowrap" style={{ left: `${(q.x ?? 0.5) * 100}%`, top: `${(q.y ?? 0.5) * 100}%`, lineHeight: 1.1,
      transform: (q.al === 'l' ? 'translate(0,-50%)' : q.al === 'r' ? 'translate(-100%,-50%)' : 'translate(-50%,-50%)') + (q.arc ? ` perspective(80px) rotateX(${q.arc * 25}deg)` : ''),
      fontFamily: fontCss(q.font || 'bold'), fontWeight: 800, fontSize: Math.max(5, (q.size || 60) * 0.085), color: q.color || '#fff',
      background: q.bg && !q.tfx ? q.bg : undefined, padding: q.bg && !q.tfx ? '0.15em 0.45em' : undefined, borderRadius: '0.25em',
      WebkitTextStroke: q.stroke && !q.tfx ? '0.3px #000' : undefined, ...tfxStyle(q.tfx, q.color || '#ffffff') }}>{q.text}</span>))}</span>
}
/** The first whole words of a style's text, and a size at which the longest of them fits its tile. */
const tileWords = (s: string, max = 16) => s.split(/\s+/).reduce((a, w) => (a && (a + ' ' + w).length > max ? a : a ? a + ' ' + w : w), '')
const tileFont = (s: string, line = false) => Math.min(13, 50 / (Math.max(...(line ? [tileWords(s, 10)] : tileWords(s).split(' ')).map(w => w.length)) * (line ? 0.62 : 0.72)))
function TextPane({ p, commit, at, setSel }: { p: Project; commit: (p: Project) => void; at: number; setSel: (s: Sel) => void }) {
  return <Library store="text" cols={2} cats={[['designs', 'Designs'], ...GRAPHICS_CATS.map(([k, l]) => ['g-' + k, l] as [string, string]), ['titles', 'Titles'], ['captions', 'Captions'], ['labels', 'Labels'], ['bold', 'Bold'], ['elegant', 'Elegant'], ['effects', 'Text effects'], ...TFX_CATS.map(([k, l]) => ['fx-' + k, '· ' + l] as [string, string])]}
    top={<button className="btn btn-primary w-full justify-center !h-8 text-[12.5px]" onClick={() => newText(p, commit, at, setSel, {})}><Plus size={14} />Add text</button>}
    items={TEXT_PRESETS.map(([n, ch]) => ({
      id: n, name: n, cats: TEXT_CAT[n] || [], title: `Add “${n}” at the playhead`, apply: () => newText(p, commit, at, setSel, ch),
      art: <span className="nle-pic nle-pic-text"><span className={`nle-an-${ch.anim}`} style={{ fontFamily: fontCss(ch.font || 'bold'), color: ch.color || '#fff', background: ch.bg || undefined, WebkitTextStroke: ch.stroke ? '0.6px #000' : undefined, fontSize: tileFont(ch.text || n, ch.anim === 'words'), whiteSpace: ch.anim === 'words' ? 'nowrap' : undefined }}>{tileWords(ch.text || n, ch.anim === 'words' ? 10 : 16)}</span></span>,
    })).concat(Object.entries(TFX).map(([k, fx]) => ({
      id: 'fx-' + k, name: fx.name, cats: ['effects', 'fx-' + fx.cat], title: `Add text with the “${fx.name}” effect`,
      apply: () => newText(p, commit, at, setSel, { tfx: k, stroke: false, color: '#ffffff', size: 110, anim: 'pop' }),
      art: <span className="nle-pic nle-pic-text nle-fxart"><b style={{ fontFamily: fontCss('bold'), fontWeight: 900, color: '#ffffff', ...tfxStyle(k, '#ffd84a') }}>ART</b></span>,
    }))).concat(Object.entries(DESIGNS).map(([k, d]) => ({
      id: 'dz-' + k, name: d.name, cats: ['designs', 'dz-' + d.cat], title: `Add text with the “${d.name}” design`,
      apply: () => newText(p, commit, at, setSel, { dz: k, stroke: false, color: '#ffffff', size: d.cat === 'caption' ? 80 : 120, anim: 'none' }),
      art: <DesignArt k={k} />,
    }))).concat(GRAPHICS.map(([cat, n, parts]) => ({
      id: 'g-' + n, name: n, cats: ['g-' + cat], title: `Add the “${n}” graphic at the playhead (${parts.length} text${parts.length > 1 ? 's' : ''}; edit each one)`,
      apply: () => newGraphic(p, commit, at, setSel, parts), art: <GraphicArt parts={parts} />,
    })))} />
}
const STICKERS: [string, string][] = [
  ['react', '🔥 ❤️ 😂 😍 👍 👏 🎉 👀 😮 🤯 😎 🙌 🥹 😭 🤣 😅 🤔 🙄 😴 🥳 🤩 😱 🫶 💀'],
  ['love', '💖 💕 💘 💝 💞 💓 💗 💜 💙 💚 💛 🧡 🤍 🖤 💋 🌹'],
  ['party', '🎈 🎂 🎁 🎊 🪅 🥂 🍾 🎆 🎇 🕺 💃 🎤 🎧 🎶'],
  ['nature', '🌸 🌺 🌻 🌼 🍀 🌿 🌈 ☀️ 🌙 ⭐ 🌊 ❄️ 🔆 🌴 🦋 🐝'],
  ['food', '🍕 🍔 🍟 🌮 🍩 🍪 🍰 🧁 🍫 🍿 ☕ 🧋 🍓 🍉 🥭 🍋'],
  ['symbols', '✨ 💯 ⚡ 🚀 💡 ✅ ❌ ⚠️ 📌 📢 🔔 💬 🔒 🏆 🥇 💰 📈 🎯 🔴 🟢'],
  ['arrows', '➡️ ⬅️ ⬆️ ⬇️ ↗️ ↘️ 🔄 🔁 ▶️ ⏸️ ⏩ 👉 👈 👆 👇 ☝️'],
  ['faces', '😀 😃 😄 😁 😆 😊 🙂 😉 😇 🥰 😘 😋 😜 🤪 🤗 🤫 🤭 😐 😑 😶 😏 😒 😬 😌 😔 😪 🤤 😷 🤒 🥵 🥶 🥴 😵 🤠 🤓 🧐 😕 😟 🙁 😯 😲 🥺 😦 😨 😰 😥 😢 😤 😡 🤬 😈 👻 👽 🤖 💩 🤡'],
  ['hands', '👋 🤚 ✋ 🖖 👌 🤌 🤏 ✌️ 🤞 🫰 🤟 🤘 🤙 👊 ✊ 🤛 🤜 🫡 🙏 💪 🫵 ✍️ 🤝 👐'],
  ['animals', '🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🐔 🐧 🐦 🦆 🦉 🦄 🐴 🐢 🐍 🐙 🐠 🐬 🐳 🦈 🐊 🦒 🐘 🦋 🐞'],
  ['sports', '⚽ 🏀 🏈 ⚾ 🎾 🏐 🏏 🏓 🏸 🥊 🥋 ⛳ 🏹 🎣 🛹 🏂 🏋️ 🚴 🏊 🏆 🥈 🥉 🏅 🎖️'],
  ['gaming', '🎮 🕹️ 👾 🎲 ♟️ 🧩 🃏 🎯 🎰 💣 🗡️ 🛡️ 🏰 🐉 💎 🪙 ❤️‍🔥 ⚔️'],
  ['travel', '✈️ 🚗 🚕 🚌 🏎️ 🚲 🛵 🚀 🛸 🚁 ⛵ 🚢 🗺️ 🧭 🏖️ 🏝️ 🏔️ 🗻 🏕️ 🏙️ 🌉 🗽 🗼 🕌 🎡 🎢'],
  ['weather', '☀️ 🌤️ ⛅ 🌥️ ☁️ 🌦️ 🌧️ ⛈️ 🌩️ 🌨️ ❄️ ☃️ ⛄ 🌬️ 💨 🌪️ 🌫️ 🌈 ☔ ⚡ 🔥 💧 🌊 🌙 🌛 ⭐ 🌟 ☄️'],
  ['objects', '📱 💻 ⌨️ 🖥️ 📷 🎥 📺 📻 🎙️ ⏰ ⌛ 💡 🔦 🕯️ 📚 📖 ✏️ 🖊️ 📝 📎 ✂️ 🔑 🗝️ 🔨 🧰 🧲 💊 🧪 🎨 🧵 👑 💍 👓 🕶️ 🎒 👟 🧢'],
  ['shapes', '🔴 🟠 🟡 🟢 🔵 🟣 🟤 ⚫ ⚪ 🟥 🟧 🟨 🟩 🟦 🟪 🟫 ⬛ ⬜ 🔶 🔷 🔸 🔹 🔺 🔻 💠 🔘 🔳 🔲 ❤️ 🧡 💛 💚 💙 💜 🖤 🤍 ⭐ ✴️ ❇️ ✳️'],
  ['signs', '🆕 🆓 🆒 🆗 🆙 🔝 🔜 🔛 💲 ©️ ®️ ™️ #️⃣ 🔟 💯 ❗ ❓ ‼️ ⁉️ ⭕ 🚫 ⛔ 📵 🔞 ♻️ ✔️ ☑️ ➕ ➖ ✖️ ➗ 🟰 💤 🔊 🔇 📣'],
  ['celebrate', '🎄 🎅 🤶 🎃 🦃 🧧 🪔 🕎 🎍 🎑 🎐 🎀 🎗️ 🎟️ 🎫 🏮 🧨 ✨ 🎉 🎊 🥳 🍰 🎂'],
]
const EMOJI = STICKERS.flatMap(([, l]) => l.split(' '))
const EMOJI_CAT: Record<string, string> = Object.fromEntries(STICKERS.flatMap(([c, l]) => l.split(' ').map((e) => [e, c])))
// ── free asset packs: downloaded (checked by SHA-256) or made on this PC only when asked; see fulato_studio/asset_packs.py ──
type Pack = { id: string; name: string; kind: 'stickers' | 'sounds' | 'music'; licence: string; credit: string; count: number; installed: boolean; size: number; items: { name: string; file: string; dur?: number; kept?: boolean }[] }
const packFile = (pid: string, f: string) => mediaUrl(`/api/video/studio/packs/${pid}/file/${encodeURIComponent(f)}`)
/** One list for every panel that shows packs: it opens at once from what is already known, and downloads go on while another panel is open. */
const packs = { list: null as Pack[] | null, busy: '', done: 0, all: 0, bad: '', wait: null as Promise<void> | null, subs: new Set<() => void>() }
const tellPacks = () => packs.subs.forEach((f) => f())
const loadPacks = () => (packs.wait ??= api('/api/video/studio/packs').then((r: any) => { packs.list = r.packs; packs.bad = '' }, (e: any) => { packs.bad = String(e?.message || e) }).finally(() => { packs.wait = null; tellPacks() }))
const putPack = (k: Pack) => { packs.list = (packs.list || []).map((y) => (y.id === k.id ? k : y)) }
async function getPacks(ids: string[]) {
  if (packs.busy) return
  let n = 0, last = ''
  try {
    for (const id of ids) {
      packs.busy = id; packs.done = packs.all = 0; tellPacks()
      const k: Pack = phoneOnly() ? await (await import('./phonePacks')).install(id, (d, a) => { packs.done = d; packs.all = a; tellPacks() }) as any : (await post(`/api/video/studio/packs/${id}`, {})).pack
      putPack(k); n += k.count; last = k.name
    }
    toast(`${ids.length > 1 ? 'All packs' : last}: ${n} items ready`)
  } catch (e) { err(e); void loadPacks() } finally { packs.busy = ''; tellPacks() }
}
function usePacks(kind: Pack['kind']) {
  const [, up] = useState(0)
  useEffect(() => { const f = () => up((x) => x + 1); packs.subs.add(f); void loadPacks(); return () => { packs.subs.delete(f) } }, [])
  return { packs: (packs.list || []).filter((k) => k.kind === kind), busy: packs.busy, get: (id: string) => getPacks([id]), bad: packs.bad, loading: !packs.list && !packs.bad }
}
async function takePack(pid: string, file: string, setMedia: (f: (m: Record<string, Media>) => Record<string, Media>) => void) {
  const r = await post(`/api/video/studio/packs/${pid}/use`, { file }); const { id, ...m } = r.media
  setMedia((x) => ({ ...x, [id]: m })); return [id, m as Media] as [string, Media]
}
function PackOffers({ packs: list, busy, get }: { packs: Pack[]; busy: string; get: (id: string) => void | Promise<void> }) {
  const left = list.filter((k) => !k.installed)
  if (!left.length) return null
  const all = () => getPacks(left.map((k) => k.id))
  return <div className="space-y-1.5">{left.length > 1 && left[0].kind !== 'stickers' && (
    <button className="btn btn-primary w-full justify-center !h-9 text-[13px]" disabled={!!busy} onClick={all}>
      {busy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}{busy ? `Making ${left.find((k) => k.id === busy)?.name || ''}…` : `Make all ${left.reduce((n, k) => n + k.count, 0)} on ${here()}`}</button>)}
    {left.map((k) => (
    <div key={k.id} className="flex items-center gap-2 rounded-lg border border-[var(--nle-line)] bg-[var(--nle-card)] px-2.5 py-2">
      <div className="flex-1 min-w-0">
        <div className="text-[12px] font-medium truncate">{k.name}</div>
        <div className="text-[10.5px] text-[var(--nle-t3)] truncate" title={k.credit}>{k.count} free{k.size ? ` · ${Math.round(k.size / 1024)} KB` : ` · made on ${here()}`} · {k.licence}</div>
      </div>
      <button className="hud-btn !h-7 !px-2.5 !text-[11px] shrink-0" disabled={!!busy} onClick={() => get(k.id)} title={k.kind !== 'stickers' ? `Make these on ${here()}` : `Download from ${k.credit}`}>
        {busy === k.id ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />}{busy === k.id ? (k.kind !== 'stickers' ? 'Making…' : 'Downloading…') : k.kind !== 'stickers' ? 'Make' : 'Download'}</button>
    </div>))}</div>
}
const mb = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1000))} KB` : `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`)
/** On a phone: keep a whole group of sounds on it, with progress, and let it go again. */
function PhoneKeep({ list, pid }: { list: Pack[]; pid?: string }) {
  const left = list.filter((k) => !k.installed), on = list.find((k) => k.id === packs.busy), n = left.reduce((x, k) => x + k.items.filter((i) => !i.kept).length, 0)
  if (on) return <div className="fx-progress" role="status">
    <div className="flex items-center gap-2"><Loader2 size={14} className="animate-spin shrink-0" /><span className="flex-1 truncate">Downloading {on.name}</span><span className="tc text-[11px] text-[var(--nle-t2)]">{packs.done}/{packs.all || on.count}</span></div>
    <div className="fx-progress-bar"><i style={{ width: `${100 * packs.done / Math.max(1, packs.all)}%` }} /></div></div>
  if (!left.length) return <div className="flex items-center gap-1.5 text-[11.5px] text-[var(--nle-t2)]"><CircleCheck size={14} className="text-emerald-400 shrink-0" /><span className="flex-1">On this phone. Works without internet.</span>
    {pid && <button className="underline underline-offset-2" onClick={async () => { try { putPack(await (await import('./phonePacks')).remove(pid) as any); tellPacks() } catch (e) { err(e) } }}>Remove</button>}</div>
  if (!pid && list[0]?.kind === 'music') return <div className="text-[11.5px] text-[var(--nle-t3)] leading-snug">Tap a track to listen. Open a mood to download all of it, or tap the arrow on one track.</div>
  return <button className="btn btn-primary w-full justify-center !h-9 text-[13px]" disabled={!!packs.busy} onClick={() => getPacks(left.map((k) => k.id))}>
    <Download size={15} />Download {n === 1 ? 'the last one' : `all ${n}`} · about {mb(left.reduce((x, k) => x + k.size * k.items.filter((i) => !i.kept).length / Math.max(1, k.count), 0))}</button>
}
/** What a sound is for, by its name: the words a sound editor looks under. */
const SND_KIND: [string, string, RegExp][] = [['amb', 'Ambience', /rain|drizzle|storm|waterfall|stream|waves|wind|breeze|air$|cricket|insect|cicada|frog|bird|owl|bees|fire|campfire|room|hum$|spaceship|generator|night/i], ['fol', 'Foley', /tap$|press|click|switch|page|paper|card|footstep|steps|stomp|door|knock|zip|typing|shutter|snap|sword|squeak|table hit|crunch|slap|applause/i],
  ['hard', 'Hard effects', /glass break|crash|shatter|clang|pipe|wood break|rock|ice crack|punch|smack|hammer|explosion|thunder|engine|horn|bell|alarm|siren|laser|blaster|drum/i], ['rise', 'Risers', /ris(e|er)|power up|charge|warp|hyperspace|suspense|arp up|harp up|slide up|zoom in|climb/i], ['hit', 'Impacts', /impact|boom|thud|hit|drop|kick|shake|punch|rumble|smash|stomp/i], ['who', 'Whooshes', /whoosh|swipe|swoosh|flyby|arrow|swing|transition|slide (in|out)|spin|zoom|dash/i]]
/** Sound effects, or one music mood: listen, star, insert at the playhead. Made on this PC or phone when asked. */
function SoundPack({ setMedia, onAdd, q, setQ, kind = 'sounds', pid }: { setMedia: (f: (m: Record<string, Media>) => Record<string, Media>) => void; onAdd: (mid: string, m: Media) => void; q: string; setQ: (v: string) => void; kind?: 'sounds' | 'music'; pid?: string }) {
  const pk = usePacks(kind), shown = pid ? pk.packs.filter((x) => x.id === pid) : pk.packs, phone = phoneOnly()
  const [playing, setPlaying] = useState(''), [wait, setWait] = useState('')
  const [fav, star] = useFav(kind === 'music' ? 'music' : 'sfx')
  const [cat, setCat] = useState(''), [over, setOver] = useState(() => localStorage.getItem('fulato.sndhover') === '1'), wantId = useRef<any>(0), byCat = SND_KIND.find(([k]) => k === cat)?.[2]
  const [room, setRoom] = useState(40), more = useRef<HTMLDivElement>(null)  // rows are drawn as you scroll, so hundreds of sounds open at once
  const au = useRef<HTMLAudioElement | null>(null)
  useEffect(() => () => { au.current?.pause(); au.current = null }, [])
  useEffect(() => setRoom(40), [q, cat])
  useEffect(() => {
    if (!more.current) return
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) setRoom((n) => n + 40) }, { rootMargin: '300px' })
    io.observe(more.current); return () => io.disconnect()
  })
  if (!shown.length) return pk.bad ? <div className="fx-empty"><div className="fx-empty-t">The sounds did not load</div><div className="fx-empty-n">{pk.bad}</div><button className="hud-btn" onClick={() => void loadPacks()}><RefreshCw size={13} />Try again</button></div>
    : <div className="text-[12px] text-[var(--nle-t3)] py-4 text-center">Loading…</div>
  const fk = (it: { pid: string; file: string }) => (it.pid === 'made-sounds' || it.pid.startsWith('music-') ? it.file : `${it.pid}/${it.file}`)
  const hear = (it: { pid: string; file: string }) => {
    const id = it.pid + '/' + it.file; au.current?.pause(); setWait('')
    if (playing === id) { setPlaying(''); au.current = null; return }
    const a = new Audio(); au.current = a; setPlaying(id); a.onended = () => setPlaying('')
    const go = (src: string) => { if (au.current !== a) return; setWait(''); a.src = src; a.play().catch(() => setPlaying('')) }
    if (phone) { setWait(id); import('./phonePacks').then((P) => P.soundUrl(it.pid, it.file)).then(go, (e) => { setWait(''); setPlaying(''); err(e) }) } else go(packFile(it.pid, it.file))
  }
  const keepOne = async (it: { pid: string; file: string }) => {
    const id = it.pid + '/' + it.file; setWait(id)
    try { await (await import('./phonePacks')).keep(it.pid, it.file); await loadPacks() } catch (e) { err(e) } finally { setWait((x) => (x === id ? '' : x)) }
  }
  const words = q.trim().toLowerCase()
  const all = shown.flatMap((k) => k.items.map((it) => ({ ...it, pid: k.id, pack: k.name })))
  const items = all.filter((it) => (!byCat || byCat.test(it.name)) && (cat !== 'fav' || fav.includes(fk(it)))).filter((it) => !words || it.name.toLowerCase().includes(words) || it.pack.toLowerCase().includes(words)).sort((a, b) => +fav.includes(fk(b)) - +fav.includes(fk(a)))
  const title = pid ? shown[0].name + (kind === 'music' ? ' music' : '') : kind === 'music' ? 'All music' : 'All sounds'
  return <div className="space-y-2.5">
    {phone ? <PhoneKeep list={shown} pid={pid} /> : shown.some((k) => !k.installed) && <><PackOffers {...pk} packs={shown} />{kind === 'music' && <div className="text-[11px] text-[var(--nle-t3)] leading-snug">Original music composed on {here()} by Fulato. Free to use in any video, no credit needed.</div>}</>}{all.length > 0 && <>
      <label className="nle-search"><Search size={13} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={kind === 'music' ? 'Search music' : 'Search sounds'} aria-label={kind === 'music' ? 'Search music' : 'Search sounds'} /></label>
      {kind === 'sounds' && !pid && <div className="nle-sndcat"><select className="nle-select" aria-label="Kind of sound" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">Every kind</option>{SND_KIND.map(([k, l]) => <option key={k} value={k}>{l}</option>)}<option value="fav">Favourites</option></select>{!phone && <label><input type="checkbox" checked={over} onChange={(e) => { setOver(e.target.checked); localStorage.setItem('fulato.sndhover', e.target.checked ? '1' : '') }} />Play on hover</label>}</div>}
      <div className="text-[11px] text-[var(--nle-t3)]">{title} · {items.length} · {say('click', 'tap')} to listen</div>
      <div className="nle-sndlist">{items.slice(0, room).map((it) => {
        const id = it.pid + '/' + it.file, on = playing === id
        return <div key={id} className="nle-sndrow" data-on={on || undefined} onMouseEnter={over && !phone ? () => { clearTimeout(wantId.current); wantId.current = setTimeout(() => { if (playing !== id) hear(it) }, 260) } : undefined} onMouseLeave={over && !phone ? () => { clearTimeout(wantId.current); if (au.current) { au.current.pause(); au.current = null; setPlaying('') } } : undefined}>
          <button className="nle-sndplay" aria-pressed={on} aria-label={`Listen to ${it.name}`} title={`Listen to ${it.name}`} onClick={() => hear(it)}>
            <span className="nle-sndic">{wait === id ? <Loader2 size={14} className="animate-spin" /> : on ? <span className="nle-eq" aria-hidden="true"><i /><i /><i /></span> : <Play size={13} fill="currentColor" />}</span>
            <span className="min-w-0"><b>{it.name}</b><small>{pid ? '' : it.pack}{!pid && it.dur ? ' · ' : ''}{it.dur ? `${it.dur < 10 ? it.dur.toFixed(1) : Math.round(it.dur)} s` : ''}</small></span></button>
          <button className="nle-sndbtn is-star" aria-pressed={fav.includes(fk(it))} title={fav.includes(fk(it)) ? 'Remove from favourites' : 'Add to favourites'} aria-label={`Favourite ${it.name}`} onClick={() => star(fk(it))}><Star size={13} fill={fav.includes(fk(it)) ? 'currentColor' : 'none'} /></button>
          {phone && (it.kept ? <span className="nle-sndbtn is-kept" title="On this phone"><Check size={14} /></span>
            : <button className="nle-sndbtn" title="Download to this phone" aria-label={`Download ${it.name}`} disabled={!!packs.busy || !!wait} onClick={() => keepOne(it)}><Download size={14} /></button>)}
          <button className="nle-sndbtn is-add" title="Insert at the playhead" aria-label={`Insert ${it.name}`}
            onClick={async () => { try { const [mid, m] = await takePack(it.pid, it.file, setMedia); onAdd(mid, m) } catch (e) { err(e) } }}><Plus size={14} /></button>
        </div> })}</div>
      {room < items.length && <div ref={more} className="h-6" />}
      {!items.length && <div className="text-[12px] text-[var(--nle-t3)] py-4 text-center">Nothing matches your search.</div>}
    </>}
  </div>
}

function StickersPane({ p, commit, at, setSel, media, onOverlay, setMedia }: {
  p: Project; commit: (p: Project) => void; at: number; setSel: (s: Sel) => void; media: Record<string, Media>; onOverlay: (mid: string, m: Media) => void
  setMedia: (f: (m: Record<string, Media>) => Record<string, Media>) => void
}) {
  const pk = usePacks('stickers'), have = pk.packs.filter((k) => k.installed)
  const packed = new Set(have.flatMap((k) => k.items.map((it) => it.file)))
  const pics = Object.entries(media).filter(([, m]) => m.kind === 'image' && !packed.has(m.name))
  return <Library store="stickers" cols={4} cats={[['react', 'Reactions'], ['love', 'Love'], ['party', 'Party'], ['nature', 'Nature'], ['food', 'Food'], ['symbols', 'Symbols'], ['arrows', 'Arrows'], ['faces', 'Faces'], ['hands', 'Hands'], ['animals', 'Animals'], ['sports', 'Sports'], ['gaming', 'Gaming'], ['travel', 'Travel'], ['weather', 'Weather'], ['objects', 'Objects'], ['shapes', 'Shapes'], ['signs', 'Signs'], ['celebrate', 'Celebrate'],
    ...have.map((k) => [k.id, k.name] as [string, string]), ['yours', 'Your pictures']]}
    empty="Import a PNG (for example a logo) in Media to use it here."
    top={<PackOffers {...pk} />}
    foot={have.length > 0 && <div className="text-[10.5px] text-[var(--nle-t3)] pt-2">3D stickers: {have[0].credit}.</div>}
    items={[...have.flatMap((k) => k.items.map((it) => ({
      id: `${k.id}/${it.file}`, name: it.name, cats: [k.id], title: `Add ${it.name} on top`,
      art: <span className="nle-pic nle-pic-emoji"><img src={packFile(k.id, it.file)} alt="" className="!object-contain" loading="lazy" /></span>,
      apply: async () => { try { const [id, m] = await takePack(k.id, it.file, setMedia); onOverlay(id, m) } catch (e) { err(e) } },
    }))), ...EMOJI.map((e) => ({
      id: e, name: e, cats: [EMOJI_CAT[e] || 'symbols'], title: 'Add at the playhead',
      art: <span className="nle-pic nle-pic-emoji">{e}</span>,
      apply: () => newText(p, commit, at, setSel, { text: e, size: 180, font: 'sans', stroke: false, y: 0.45, anim: 'pop', dur: 2.5 }),
    })), ...pics.map(([mid, m]) => ({ id: mid, name: m.name, cats: ['yours'], title: `Add ${m.name} on top`, art: <span className="nle-pic nle-pic-emoji"><img src={thumb(mid)} alt="" className="!object-contain" loading="lazy" /></span>, apply: () => onOverlay(mid, m) }))]} />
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
function FxPane({ p, sel, commit, setPeek, at, setSel, media, onCut }: { p: Project; sel: Sel; commit: (p: Project) => void; setPeek: (p: Peek) => void; at: number; setSel: (s: Sel) => void; media: Record<string, Media>; onCut: (c: Clip, on: boolean, main?: boolean) => void | Promise<void> }) {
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
/** AI Tools launcher (left). Per-clip settings for these tools live in the inspector's Cutout tab. */
type AiOp = 'separate' | 'upscale' | 'speak' | 'remove' | 'expand'
function AiStudio({ busy, onAi, media, only, p, sel, at, setMedia, onAdd }: { busy: string; onAi: (op: AiOp, o?: any) => void; media: Record<string, Media>; only?: string; p?: Project; sel?: Sel; at?: number
  setMedia?: (f: (m: Record<string, Media>) => Record<string, Media>) => void; onAdd?: (mid: string, m: Media) => void }) {
  const { st, msg, get } = useTools()
  const [keep, setKeep] = useState<'voice' | 'music' | 'both'>('voice')
  const [text, setText] = useState('')
  const [voice, setVoice] = useState('auto')
  const [speed, setSpeed] = useState(1)
  const [shape, setShape] = useState('')
  const [hint, setHint] = useState('')
  const hasSound = Object.values(media).some((m) => m.kind !== 'image')
  if (!st) return null
  return (
    <div className="space-y-2">
      {(!only || only === 'separate') && <div className="fx-progress !gap-2">
        <div className="flex items-center gap-2 font-semibold"><AudioLines size={15} className="text-[var(--nle-acc-hi)]" />Voice and music apart</div>
        <div className="text-[12px] text-[var(--nle-t2)] leading-snug">Takes the music out of a talking clip, or the voice out of a song. The selected clip goes quiet and the part you keep goes on its own sound track.</div>
        <ToolGate t={st.separate} k="separate" get={get}>
          <Seg label="What to keep" value={keep} set={(v) => setKeep(v as any)} items={[['voice', 'Keep voice'], ['music', 'Keep music'], ['both', 'Both']]} />
          <button className="hud-btn justify-center !h-8" disabled={!!busy || !hasSound} onClick={() => onAi('separate', { keep })}>Split the selected clip</button>
        </ToolGate>
      </div>}
      {(!only || only === 'upscale') && <div className="fx-progress !gap-2">
        <div className="flex items-center gap-2 font-semibold"><ZoomIn size={15} className="text-[var(--nle-acc-hi)]" />Upscale and sharpen</div>
        <div className="text-[12px] text-[var(--nle-t2)] leading-snug">Makes the selected clip twice as big with sharper detail (up to 4K). Turn it back from Undo or the clip menu.</div>
        <ToolGate t={st.upscale} k="upscale" get={get}>
          <button className="hud-btn justify-center !h-8" disabled={!!busy} onClick={() => onAi('upscale')}>Upscale the selected clip</button>
        </ToolGate>
      </div>}
      {only === 'remove' && p && <div className="fx-progress !gap-2">
        <div className="flex items-center gap-2 font-semibold"><Eraser size={15} className="text-[var(--nle-acc-hi)]" />AI remove</div>
        <div className="text-[12px] text-[var(--nle-t2)] leading-snug">Paint over a thing (a sign, a cable, a person in the back) and it is filled in from what is around it, on every frame of the clip. Works best when the thing stays in one place.</div>
        <ToolGate t={st.remove} k="remove" get={get}>
          <RemovePaint p={p} sel={sel} at={at || 0} media={media} busy={busy} onAi={onAi} />
        </ToolGate>
      </div>}
      {only === 'expand' && p && <div className="fx-progress !gap-2">
        <div className="flex items-center gap-2 font-semibold"><Expand size={15} className="text-[var(--nle-acc-hi)]" />AI expand</div>
        <div className="text-[12px] text-[var(--nle-t2)] leading-snug">Gives the selected clip a new shape: it stays in the middle and AI makes up the space around it, so nothing is cut off. A video keeps moving in the middle; the space around it is made from the frame at the playhead.</div>
        <ToolGate t={st.expand} k="expand" get={get}>
          <Seg label="New shape" value={shape || aspectOf(p)} set={setShape} items={[['9:16', '9:16'], ['16:9', '16:9'], ['1:1', '1:1'], ['4:5', '4:5']]} />
          <input className="field !h-8 !text-[12.5px] w-full" maxLength={300} placeholder="What should be around it? (optional)" value={hint} onChange={(e) => setHint(e.target.value)} aria-label="What should be around it" />
          <button className="hud-btn justify-center !h-8" disabled={!!busy} onClick={() => onAi('expand', { shape: shape || aspectOf(p), prompt: hint })}>Expand the selected clip</button>
          <div className="text-[11px] text-[var(--nle-t3)] leading-snug">About 30 seconds on {here()}. Works best with a still camera.</div>
        </ToolGate>
      </div>}
      {only === 'video' && p && setMedia && onAdd && <div className="fx-progress !gap-2">
        <div className="flex items-center gap-2 font-semibold"><Clapperboard size={15} className="text-[var(--nle-acc-hi)]" />AI video</div>
        <div className="text-[12px] text-[var(--nle-t2)] leading-snug">Describe a shot and a new video clip is made on {here()} (Wan2.1), then put on the timeline at the playhead. No sound; add music or a voice after.</div>
        <ToolGate t={st.video} k="video" get={get}>
          <AiVideo p={p} setMedia={setMedia} onAdd={onAdd} />
        </ToolGate>
      </div>}
      {(!only || only === 'tts') && <div className="fx-progress !gap-2">
        <div className="flex items-center gap-2 font-semibold"><Speech size={15} className="text-[var(--nle-acc-hi)]" />Text to speech</div>
        <div className="text-[12px] text-[var(--nle-t2)] leading-snug">{phoneOnly() ? "Reads your text aloud with this phone's own voices and puts it at the playhead. For more languages, add voices in the phone's text-to-speech settings." : `Reads your text aloud on ${here()} and puts it at the playhead. All languages; or copy the voice of the person in the selected clip.`}</div>
        {!st.voices.length ? <div className="text-[12px] text-[var(--nle-t2)] leading-snug">This needs the newest Fulato Studio app for Android. Update the app in Settings, then open this again.</div> : <>
        <textarea className="field w-full !min-h-[64px] !text-[12.5px] !py-1.5" maxLength={2000} placeholder="Type what to say…" value={text} onChange={(e) => setText(e.target.value)} aria-label="Text to speak" />
        <select className="field !h-8 !text-xs w-full" value={voice} onChange={(e) => setVoice(e.target.value)} aria-label="Voice">
          {st.voices.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
        {voice === 'clone' && <div className="text-[11px] text-[var(--nle-t3)] leading-snug">Uses the first 12 seconds of the selected clip. Only copy a voice you have the right to use.</div>}
        <Slider label="Speed" value={speed} min={0.6} max={1.6} step={0.05} mul={100} unit="%" onChange={setSpeed} onCommit={() => {}} />
        <button className="hud-btn justify-center !h-8" disabled={!!busy || !text.trim()} onClick={() => onAi('speak', { text, voice, speed })}>Make the voice</button></>}
      </div>}
      {msg && <div className="text-[11px] text-rose-300">{msg}</div>}
    </div>
  )
}
/** AI video jobs started in this window that still need to go on the timeline (kept if the panel closes). */
const vWait = new Set<string>()
type VJob = { id: string; status: 'running' | 'done' | 'error'; step: number; n: number; seconds: number; error?: string; media?: any; prompt?: string }
/** Text to a new video clip (Wan2.1, a few minutes): progress is polled; the clip goes on the timeline when it is ready. */
function AiVideo({ p, setMedia, onAdd }: { p: Project; setMedia: (f: (m: Record<string, Media>) => Record<string, Media>) => void; onAdd: (mid: string, m: Media) => void }) {
  const [text, setText] = useState('')
  const [shape, setShape] = useState(aspectOf(p) === '16:9' ? '16:9' : aspectOf(p) === '1:1' ? '1:1' : '9:16')
  const [secs, setSecs] = useState('3')
  const [job, setJob] = useState<VJob | null>(null)
  const [msg, setMsg] = useState('')
  const add = useRef(onAdd); add.current = onAdd
  useEffect(() => {
    let live = true, timer = 0
    const poll = async () => {
      try {
        const r = await api('/api/video/studio/tools/video'); if (!live) return
        const j: VJob | null = r.job || null; setJob(j)
        if (j?.status === 'running') timer = window.setTimeout(poll, 2000)
        else if (j?.status === 'done' && j.media && vWait.has(j.id)) {
          vWait.delete(j.id)
          const { id, ...m } = j.media; setMedia((y) => ({ ...y, [id]: m })); add.current(id, m as Media); toast('AI video added at the playhead')
        }
      } catch { /* engine offline */ }
    }
    poll(); return () => { live = false; clearTimeout(timer) }
  }, [job?.status === 'running'])
  const go = async () => {
    setMsg('')
    try {
      const r = await post('/api/video/studio/tools/video', { prompt: text, shape, seconds: +secs })
      if (r?.error) return setMsg(r.error)
      vWait.add(r.job.id); setJob(r.job)
    } catch (e: any) { setMsg(e?.message || 'Could not start.') }
  }
  const run = job?.status === 'running'
  const mins = Math.max(1, Math.round((+secs / 3) * 3))
  return <>
    <textarea className="field w-full !min-h-[64px] !text-[12.5px] !py-1.5" maxLength={500} disabled={run} placeholder="For example: a red fox walking through a snowy forest at sunrise, slow camera move" value={text} onChange={(e) => setText(e.target.value)} aria-label="Describe the video" />
    <Seg label="Shape" value={shape} set={setShape} items={[['9:16', '9:16'], ['16:9', '16:9'], ['1:1', '1:1']]} />
    <Seg label="Length" value={secs} set={setSecs} items={[['2', '2 s'], ['3', '3 s'], ['5', '5 s']]} />
    {run ? <Progress title={job!.step ? 'Making the video' : 'Loading the model'} pct={job!.n ? (job!.step / job!.n) * 100 : 0} note={job!.step ? `Step ${job!.step} of ${job!.n}` : 'About 30 seconds'} />
      : <button className="hud-btn justify-center !h-8" disabled={!text.trim()} onClick={go}>Make the video</button>}
    <div className="text-[11px] text-[var(--nle-t3)] leading-snug">About {mins} min for {secs} s on {here()}. You can keep editing while it works.</div>
    {job?.status === 'error' && <div className="text-[11px] text-rose-300">{job.error}</div>}
    {msg && <div className="text-[11px] text-rose-300">{msg}</div>}
  </>
}
/** Paint over what AI remove should take away, on a still of the clip at the playhead. */
function RemovePaint({ p, sel, at, media, busy, onAi }: { p: Project; sel?: Sel; at: number; media: Record<string, Media>; busy: string; onAi: (op: AiOp, o?: any) => void }) {
  const st = starts(p)
  const c = (sel?.kind === 'clip' ? p.clips.find((y) => y.id === sel.id) : undefined) || p.clips.find((y, k) => at >= st[k] && at < st[k] + clipLen(y))
  const m = c ? media[c.media] : undefined
  const ok = !!c && !!m && m.kind !== 'audio'
  const i = c ? p.clips.indexOf(c) : -1
  const src = ok ? +Math.max(c!.in, Math.min(c!.out - 0.05, c!.in + Math.max(0, at - (st[i] ?? 0)) * c!.speed)).toFixed(1) : 0
  const cv = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState(28)
  const [erase, setErase] = useState(false)
  const [painted, setPainted] = useState(false)
  const [nat, setNat] = useState<[number, number] | null>(null)
  const last = useRef<[number, number] | null>(null)
  const url = ok ? mediaUrl(`/api/video/studio/tools/still/${c!.media}?t=${m!.kind === 'image' ? 0 : src}`) : ''
  useEffect(() => { const g = cv.current?.getContext('2d'); if (g) g.clearRect(0, 0, cv.current!.width, cv.current!.height); setPainted(false); setNat(null) }, [c?.media])
  const pos = (e: React.PointerEvent): [number, number] => {
    const r = cv.current!.getBoundingClientRect()
    return [(e.clientX - r.left) * (cv.current!.width / r.width), (e.clientY - r.top) * (cv.current!.height / r.height)]
  }
  const dab = (a: [number, number], b: [number, number], press = 1) => {
    const g = cv.current!.getContext('2d')!, k = cv.current!.width / cv.current!.getBoundingClientRect().width
    g.globalCompositeOperation = erase ? 'destination-out' : 'source-over'
    g.strokeStyle = '#ff2d55'; g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = Math.max(1, size * k * press)
    g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke()
    if (!erase) setPainted(true)
  }
  /** a pen paints thinner when it is pressed less */
  const press = (e: React.PointerEvent) => (e.pointerType === 'pen' ? 0.25 + 0.75 * Math.min(1, e.pressure * 1.3) : 1)
  const clear = () => { const g = cv.current?.getContext('2d'); if (g) g.clearRect(0, 0, cv.current!.width, cv.current!.height); setPainted(false) }
  if (!ok) return <div className="text-[12px] text-[var(--nle-t3)]">Select a video or picture clip on the timeline (or move the playhead onto one).</div>
  return <>
    <div className="relative rounded-md overflow-hidden bg-black select-none" style={{ aspectRatio: nat ? `${nat[0]} / ${nat[1]}` : '16 / 9' }}>
      <img src={url} alt="" draggable={false} className="absolute inset-0 w-full h-full object-contain pointer-events-none"
        onLoad={(e) => { const im = e.currentTarget; setNat([im.naturalWidth, im.naturalHeight]); if (cv.current && (cv.current.width !== im.naturalWidth || cv.current.height !== im.naturalHeight)) { cv.current.width = im.naturalWidth; cv.current.height = im.naturalHeight; setPainted(false) } }} />
      <canvas ref={cv} aria-label="Paint over what to remove" className="absolute inset-0 w-full h-full opacity-60 cursor-crosshair" style={{ touchAction: 'none' }}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); const q = pos(e); last.current = q; dab(q, q, press(e)) }}
        onPointerMove={(e) => { if (!last.current) return; const q = pos(e); dab(last.current, q, press(e)); last.current = q }}
        onPointerUp={() => { last.current = null }} onPointerCancel={() => { last.current = null }} />
    </div>
    <div className="text-[11px] text-[var(--nle-t3)]">{p.clips.indexOf(c!) + 1}. {m!.name}{m!.kind === 'video' ? ` · frame at ${src.toFixed(1)} s (move the playhead to see another)` : ''}</div>
    <div className="flex gap-1.5">
      <button className="nle-chip flex-1" aria-pressed={!erase} onClick={() => setErase(false)}><Brush size={13} />Paint</button>
      <button className="nle-chip flex-1" aria-pressed={erase} onClick={() => setErase(true)}><Eraser size={13} />Erase</button>
      <button className="nle-chip" onClick={clear} disabled={!painted}>Clear</button>
    </div>
    <Slider label="Brush size" value={size} min={6} max={90} step={1} mul={1} unit=" px" onChange={setSize} onCommit={() => {}} />
    <button className="hud-btn justify-center !h-8" disabled={!!busy || !painted}
      onClick={() => onAi('remove', { mask: cv.current!.toDataURL('image/png'), clip: c!.id })}>Remove from the whole clip</button>
  </>
}
const AI_TOOLS: [string, string, string, React.ReactNode, string][] = [
  ['remove', 'AI remove', 'Paint over a thing to erase it', <Eraser size={20} key="r" />, 'video'],
  ['expand', 'AI expand', 'New shape, AI fills the sides', <Expand size={20} key="x" />, 'video'],
  ['video', 'AI video', 'Describe a shot, get a clip', <Clapperboard size={20} key="v" />, 'video'],
  ['bg', 'Remove background', 'Keep the person, drop the rest', <Wand2 size={20} key="a" />, 'video'],
  ['chroma', 'Chroma key', 'Remove a green or blue screen', <Crop size={20} key="b" />, 'video'],
  ['upscale', 'Upscale', 'Twice the size, sharper detail', <ZoomIn size={20} key="c" />, 'video'],
  ['reframe', 'Auto reframe', 'New shape, subject kept in view', <Crop size={20} key="d" />, 'video'],
  ['beats', 'Cut to the beat', 'Move every cut onto the music', <Activity size={20} key="e" />, 'audio'],
  ['separate', 'Voice and music apart', 'Split a voice from its music', <AudioLines size={20} key="f" />, 'audio'],
  ['clean', 'Clean voice', 'Remove hum, hiss and noise', <AudioLines size={20} key="g" />, 'voice'],
  ['tts', 'Text to speech', 'Read your text aloud', <Speech size={20} key="h" />, 'voice'],
  ['match', 'Color match', 'Same colors as another clip', <Palette size={20} key="i" />, 'video'],
  ['flicker', 'Remove flicker', 'Steady light, no flashing', <Zap size={20} key="j" />, 'video'],
  ['mblur', 'Motion blur', 'Smooth blur on movement', <Wind size={20} key="k" />, 'video'],
  ['retouch', 'Face & body', 'Smooth skin, slim face or body', <ScanFace size={20} key="l" />, 'video'],
]
/** AI tools whose models are too big for a phone. */
const PC_AI = ['remove', 'expand', 'video', 'upscale', 'separate']
/** Said on a phone in place of a tool that only a PC can run. */
const NeedsPc = ({ what }: { what: string }) => <div className="rounded-lg border border-[var(--nle-line)] bg-[var(--nle-card)] p-3 text-[12px] text-[var(--nle-t2)] leading-snug">{what} needs Fulato Studio on a PC: it uses an AI model or files that are too big for a phone. Connect your PC in Settings to use it.</div>
/** A tool asked for from elsewhere (the clip's Enhance tab): the AI Tools panel opens it. */
let aiWant = ''
const openAiTool = (k: string) => { aiWant = k; window.dispatchEvent(new CustomEvent('nle-ai-open', { detail: k })) }
/** AI tools as a tile grid by category; a tile opens that tool. */
function AiPane(props: LeftProps) {
  const [cat, setCat] = useState('all')
  const [open, setOpen] = useState(() => { const k = aiWant; aiWant = ''; return k })
  useEffect(() => { const f = (e: Event) => { aiWant = ''; setCat('all'); setOpen((e as CustomEvent).detail) }; window.addEventListener('nle-ai-open', f); return () => window.removeEventListener('nle-ai-open', f) }, [])
  const [fav, star] = useFav('ai')
  const phone = phoneOnly(), TOOLS = AI_TOOLS.filter(([k]) => !phone || !PC_AI.includes(k))
  const shown = TOOLS.filter(([k, , , , c]) => cat === 'all' || (cat === 'fav' ? fav.includes(k) : c === cat))
  const tool = AI_TOOLS.find(([k]) => k === open)
  const running = props.ai?.status === 'running' && props.ai?.tool !== 'captions'
  useEffect(() => { if (running && props.ai?.tool && AI_TOOLS.some(([k]) => k === props.ai!.tool)) setOpen(props.ai.tool) }, [running])
  const cats: [string, React.ReactNode, number?][] = [['all', 'All', TOOLS.length], ['fav', 'Favorites', fav.length], ['video', 'Video'], ['audio', 'Audio'], ['voice', 'Voice']]
  return <CatPanel label="AI tools" cat={cat} setCat={(k) => { setCat(k); setOpen('') }} cats={cats}>
    {tool ? <div className="space-y-2.5">
      <button className="flex items-center gap-1 text-[12px] text-[var(--nle-t2)] hover:text-[var(--nle-t1)]" onClick={() => setOpen('')}><ChevronLeft size={14} />All AI tools</button>
      {phone && PC_AI.includes(open) ? <NeedsPc what={tool[1]} /> : ['bg', 'chroma'].includes(open) ? <AiLauncher onOpen={props.onOpenCut} only={open} />
        : ['upscale', 'separate', 'tts', 'remove', 'expand', 'video'].includes(open) ? <AiStudio busy={props.busy} onAi={props.onAi} media={props.media} only={open} p={props.p} sel={props.sel} at={props.at} setMedia={props.setMedia} onAdd={props.onAdd} />
        : ['match', 'flicker', 'mblur', 'retouch'].includes(open) ? <FixTools only={open} p={props.p} media={props.media} sel={props.sel} at={props.at} busy={props.busy} onFix={props.onFix} onMatch={props.onMatch} />
          : <SmartTools {...props} part="ai" pick={open} />}
    </div> : <>
      <div className="text-[11px] text-[var(--nle-t3)] mb-2">{phone ? 'Everything here runs on this phone. AI remove, AI expand, AI video, upscale, and voice and music apart need Fulato Studio on a PC.' : `Everything runs on ${here()}.`}</div>
      {!shown.length ? <div className="text-[12px] text-[var(--nle-t3)] py-6 text-center">{say('Click', 'Tap')} the ☆ on a tool to keep it here.</div>
        : <div className="grid grid-cols-[repeat(auto-fill,minmax(80px,1fr))] gap-x-1.5 gap-y-2">{shown.map(([k, l, note, ic]) => (
          <div key={k} className="nle-lib">
            <button className="nle-lib-art nle-aitile" title={note} onClick={() => setOpen(k)}>{ic}<span>{note}</span></button>
            <button className="nle-lib-star" aria-pressed={fav.includes(k)} title={fav.includes(k) ? 'Remove from favourites' : 'Add to favourites'} onClick={() => star(k)}><Star size={11} fill={fav.includes(k) ? 'currentColor' : 'none'} /></button>
            <div className="nle-lib-name">{l}</div>
          </div>))}</div>}
    </>}
  </CatPanel>
}
/** Color match, remove flicker, motion blur and face retouch, on the selected clip (or the clip under the playhead). */
function FixTools({ only, p, media, sel, at, busy, onFix, onMatch }: {
  only: string; p: Project; media: Record<string, Media>; sel: Sel; at: number; busy: string; onFix: (op: string) => void; onMatch: (ref: string, all: boolean) => void
}) {
  const st = starts(p)
  const c = (sel?.kind === 'clip' ? p.clips.find((y) => y.id === sel.id) : undefined) || p.clips.find((y, k) => at >= st[k] && at < st[k] + clipLen(y))
  const pics = p.clips.filter((y) => ['video', 'image'].includes(media[y.media]?.kind || ''))
  const [ref, setRef] = useState('')
  const [blur, setBlur] = useState<'3' | '5' | '7'>('5')
  const [sm, setSm] = useState(0.5)
  const [br, setBr] = useState(0.3)
  const [where, setWhere] = useState('f')
  const [slim, setSlim] = useState(0)
  const [body, setBody] = useState(0)
  const refC = pics.find((y) => y.id === ref) || pics.find((y) => y.id !== c?.id)
  const name = (y?: Clip) => (y ? `${p.clips.indexOf(y) + 1}. ${media[y.media]?.name || 'Clip'}` : '')
  const fixed = !!c?.orig
  const card = (icon: React.ReactNode, title: string, note: string, body: React.ReactNode) => (
    <div className="fx-progress !gap-2">
      <div className="flex items-center gap-2 font-semibold">{icon}{title}</div>
      <div className="text-[12px] text-[var(--nle-t2)] leading-snug">{note}</div>
      <div className="text-[11px] text-[var(--nle-t3)] truncate" title={name(c)}>{c ? `Clip: ${name(c)}` : 'Select a clip on the timeline (or move the playhead onto one).'}</div>
      {body}
      {fixed && only !== 'match' && <button className="text-[11px] text-[var(--nle-acc-hi)] hover:underline self-start" disabled={!!busy} onClick={() => onFix('off')}>Back to the original clip</button>}
    </div>)
  const ic = 'text-[var(--nle-acc-hi)]'
  if (only === 'match') return card(<Palette size={15} className={ic} />, 'Color match', 'Gives a clip the colors and brightness of another clip, so shots from different cameras fit together. It comes in as a normal grade: change it in Color, or undo it.',
    pics.length < 2 ? <div className="text-[11px] text-[var(--nle-t3)]">Add at least two video or picture clips.</div> : <>
      <label className="text-[11px] text-[var(--nle-t2)]">Look like
        <select className="field !h-8 !text-xs w-full mt-1" value={refC?.id || ''} onChange={(e) => setRef(e.target.value)} aria-label="Reference clip">
          {pics.map((y) => <option key={y.id} value={y.id}>{name(y)}</option>)}</select></label>
      <div className="grid grid-cols-2 gap-1.5">
        <button className="hud-btn justify-center !h-8" disabled={!!busy || !c || !refC || c.id === refC.id} onClick={() => refC && onMatch(refC.id, false)}>This clip</button>
        <button className="hud-btn justify-center !h-8" disabled={!!busy || !refC} onClick={() => refC && onMatch(refC.id, true)}>Every clip</button>
      </div></>)
  if (only === 'flicker') return card(<Zap size={15} className={ic} />, 'Remove flicker', 'Evens out the light from frame to frame: flickering lamps and screens, and time-lapses that pulse. Makes a new copy; the original is kept.',
    <button className="hud-btn justify-center !h-8" disabled={!!busy || !c} onClick={() => onFix('deflicker')}>Remove flicker</button>)
  if (only === 'mblur') return card(<Wind size={15} className={ic} />, 'Motion blur', 'Blends each frame with the ones next to it, so fast movement and quick pans look smooth, like a film camera. Still parts stay sharp.', <>
    <Seg label="Strength" value={blur} set={setBlur} items={[['3', 'Light'], ['5', 'Medium'], ['7', 'Strong']]} />
    <button className="hud-btn justify-center !h-8" disabled={!!busy || !c} onClick={() => onFix(`mblur-${blur}`)}>Add motion blur</button></>)
  const pc = (v: number) => Math.round(v * 100)
  return card(<ScanFace size={15} className={ic} />, 'Face and body retouch', 'Finds faces and people in every frame and smooths skin, brightens faces and can slim the face or body, keeping eyes, hair and edges sharp. Works on videos and pictures; the original is kept.', <>
    <Seg label="Smooth" value={where} set={setWhere} items={[['f', 'Faces'], ['s', 'Face + body'], ['c', 'All skin tones']]} />
    <Slider label="Smooth skin" value={sm} min={0} max={1} step={0.05} unit="%" onChange={setSm} onCommit={() => {}} />
    <Slider label="Brighten face" value={br} min={0} max={1} step={0.05} unit="%" onChange={setBr} onCommit={() => {}} />
    <Slider label="Slim face" value={slim} min={0} max={1} step={0.05} unit="%" onChange={setSlim} onCommit={() => {}} />
    <Slider label="Slim body" value={body} min={0} max={1} step={0.05} unit="%" onChange={setBody} onCommit={() => {}} />
    <button className="hud-btn justify-center !h-8" disabled={!!busy || !c || (!sm && !br && !slim && !body)} onClick={() => onFix(`retouch-${pc(sm)}-${pc(br)}-${where}-${pc(slim)}-${pc(body)}`)}>Retouch</button></>)
}
function AiLauncher({ onOpen, only }: { onOpen: () => void; only?: string }) {
  return (
    <div className="space-y-2">
      {(!only || only === 'bg') && <div className="fx-progress !gap-2">
        <div className="flex items-center gap-2 font-semibold"><Wand2 size={15} className="text-[var(--nle-acc-hi)]" />Remove background</div>
        <div className="text-[12px] text-[var(--nle-t2)] leading-snug">Keeps the person or object and makes the rest see-through, on {here()}.</div>
        <ModelCard />
        <button className="hud-btn justify-center !h-8" onClick={onOpen}>{say('Open in inspector', 'Open in Edit')}</button>
      </div>}
      {(!only || only === 'chroma') && <div className="fx-progress !gap-2">
        <div className="flex items-center gap-2 font-semibold"><Crop size={15} className="text-[var(--nle-acc-hi)]" />Chroma key</div>
        <div className="text-[12px] text-[var(--nle-t2)] leading-snug">Removes a green or blue screen behind the subject.</div>
        <button className="hud-btn justify-center !h-8" onClick={onOpen}>{say('Open in inspector', 'Open in Edit')}</button>
      </div>}
    </div>
  )
}
const isCut = (m?: Media) => !!m && /\scutout\.(webm|png)$/i.test(m.name)
const isStab = (m?: Media) => !!m && /\s(stabilized|steady)\.mp4$/i.test(m.name)
const isUp = (m?: Media) => !!m && /\supscaled\.(mp4|png)$/i.test(m.name)
type BgModel = { installed: boolean; libs: boolean; gpu: boolean; size_bytes: number; downloading: boolean; done_bytes: number; error: string }
/** Auto remove background: downloads the free on-device model on request, then cuts the clip out. */
function useBgModel() {
  const [st, setSt] = useState<BgModel | null>(null)
  const [msg, setMsg] = useState('')
  useEffect(() => {
    let live = true, timer = 0
    const poll = async () => {
      try { const s: BgModel = await api('/api/video/studio/cutout'); if (!live) return; setSt(s); if (s.downloading) timer = window.setTimeout(poll, 1000) } catch { /* engine offline */ }
    }
    poll(); return () => { live = false; clearTimeout(timer) }
  }, [st?.downloading])
  const get = async () => {
    setMsg('')
    try { const r = await post('/api/video/studio/cutout/install', {}); if (r?.error) setMsg(r.error); else setSt(r) } catch (e: any) { setMsg(e?.message || 'Could not start the download.') }
  }
  return { st, msg, get, mb: Math.round((st?.size_bytes || 177_727_234) / 1048576), ready: !!st?.installed }
}
/** Model status for Remove background: ready, downloading with progress, or a download button. */
function ModelCard() {
  const { st, msg, get, mb, ready } = useBgModel()
  if (!st) return null
  const pct = st.size_bytes ? (st.done_bytes / st.size_bytes) * 100 : 0
  return <>
    {ready ? <div className="flex items-center gap-1.5 text-[12px] text-emerald-300"><CircleCheck size={13} />Model ready on {here()}{st.gpu ? ' · graphics card' : ''}</div>
      : st.downloading ? <Progress title="Downloading AI model" pct={pct} note={`${Math.round(st.done_bytes / 1048576)} of ${mb} MB`} />
        : <button className="hud-btn justify-center !h-8" onClick={get} disabled={!st.libs}><Download size={14} />Download free model ({mb} MB)</button>}
    {(msg || st.error) && <div className="text-[11px] text-rose-300">{msg || st.error}</div>}
    {!st.libs && !ready && <div className="text-[11px] text-[var(--nle-t3)]">The AI libraries it needs are missing on {here()}.</div>}
  </>
}
function AutoBg({ c, media, busy, onCut }: { c?: Clip; media: Record<string, Media>; busy: string; onCut: (c: Clip, on: boolean, main?: boolean) => void }) {
  const { st, mb, ready } = useBgModel()
  const m = c ? media[c.media] : undefined, on = isCut(m)
  return (
    <div className="space-y-2">
      <Switch on={on} disabled={!ready || !c || (!!busy && !on) || (!on && m?.kind === 'audio')} set={(v) => c && onCut(c, v)} label="Auto remove background"
        note={!ready ? `Free AI model that runs on ${here()} (${phoneOnly() ? 'U²-Netp, Apache-2.0' : 'BiRefNet-lite, MIT'} licence, ${mb} MB). Download it once to use it.`
          : !c ? 'Select a clip on the timeline first.'
            : `Keeps the person or object and makes the rest see-through${phoneOnly() ? '. Every 10 seconds of video take about a minute or more; up to 90 seconds at once' : st?.gpu ? '' : ' (no graphics card found, so this is slow)'}. Your file is not changed.`} />
      {on && c?.orig && !phoneOnly() && <Switch on={/\smain cutout\./i.test(m!.name)} disabled={!ready || !!busy} set={(v) => onCut(c, true, v)} label="Only the main person"
        note="Leaves out other people and things, such as a building behind. It goes by the face." />}
      {!ready && st && <ModelCard />}
    </div>
  )
}

function Switch({ on, set, label, note, disabled }: { on: boolean; set: (v: boolean) => void; label: string; note?: string; disabled?: boolean }) {
  return (
    <div className={`flex items-start gap-3 ${disabled ? 'opacity-50' : ''}`}>
      <div className="flex-1 min-w-0"><div className="text-[12.5px] text-[var(--nle-t1)]">{label}</div>{note && <div className="text-[11px] text-[var(--nle-t3)] leading-snug mt-0.5">{note}</div>}</div>
      <button role="switch" aria-checked={on} aria-label={label} disabled={disabled} className="nle-switch shrink-0" onClick={() => set(!on)}><span /></button>
    </div>
  )
}

/** Effects, filters and transitions are all built in: they are shown on the sample picture even before a video is added. */
const DEMO: Clip = { id: 'demo', media: '', in: 0, out: 5, speed: 1, volume: 1, fit: 'cover' }
const needClip = (n = 1) => toast(n > 1 ? 'A transition goes between two clips. Split the video or add another clip first.' : 'Add a video or picture first, then pick this again.', false)
/** One-click looks: on the selected clip, or on every clip when nothing is selected. */
function EffectsPane({ p, sel, commit, openTemplates, setPeek }: { p: Project; sel: Sel; commit: (p: Project) => void; openTemplates: () => void; setPeek: (p: Peek) => void }) {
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

function TransitionsPane({ p, sel, commit }: { p: Project; sel: Sel; commit: (p: Project) => void; setPeek?: (p: Peek) => void }) {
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

// ── media bin ────────────────────────────────────────────────────────────────
/** Record the camera or the screen straight into Media (the browser records; the PC turns it into a normal video). Kept outside
 * the panel so a recording goes on while another tab is open. */
const live: { cur: { kind: 'Camera' | 'Screen'; at: number; r: MediaRecorder } | null } = { cur: null }
function Recorder({ onFile, onText }: { onFile: (f: File) => void; onText?: () => void }) {
  const [, tick] = useState(0)
  const cur = live.cur
  useEffect(() => { if (!cur) return; const h = setInterval(() => tick((x) => x + 1), 500); return () => clearInterval(h) }, [cur])
  const start = async (kind: 'Camera' | 'Screen') => {
    const streams: MediaStream[] = []
    try {
      if (kind === 'Camera') streams.push(await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: micOf() }))
      else {
        const scr = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true }); streams.push(scr)
        if (!scr.getAudioTracks().length) { try { streams.push(await navigator.mediaDevices.getUserMedia({ audio: micOf({ echoCancellation: true }) })) } catch { /* the screen without sound */ } }
      }
    } catch { streams.forEach((x) => x.getTracks().forEach((y) => y.stop())); return toast(kind === 'Camera' ? 'The camera is not available. Allow it and try again.' : 'Screen recording did not start.', false) }
    const mix = new MediaStream([...streams[0].getVideoTracks(), ...streams.flatMap((x) => x.getAudioTracks()).slice(0, 1)])
    const mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((x) => MediaRecorder.isTypeSupported(x))
    const r = new MediaRecorder(mix, mime ? { mimeType: mime, videoBitsPerSecond: 8_000_000 } : undefined), chunks: Blob[] = []
    r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data) }
    r.onstop = () => {
      streams.forEach((x) => x.getTracks().forEach((y) => y.stop())); live.cur = null; tick((x) => x + 1)
      if (chunks.length) onFile(new File(chunks, `${kind} ${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.webm`, { type: 'video/webm' }))
    }
    mix.getVideoTracks()[0].onended = () => { if (r.state !== 'inactive') r.stop() }  // the browser's own "Stop sharing"
    r.start(1000); live.cur = { kind, at: Date.now(), r }; tick((x) => x + 1)
  }
  if (cur) return (
    <button className="w-full h-9 rounded-lg flex items-center justify-center gap-2 text-[13px] bg-rose-600/90 hover:bg-rose-600 text-white" onClick={() => cur.r.stop()}>
      <span className="w-2.5 h-2.5 rounded-sm bg-white" />Stop {cur.kind.toLowerCase()} recording · {fmt((Date.now() - cur.at) / 1000)}</button>)
  return (
    <div className="nle-acts">
      {onText && <button className="nle-act" title="Add text at the playhead" onClick={onText}><Type size={16} />Text</button>}
      <button className="nle-act" title="Record from the camera into Media" onClick={() => start('Camera')}><Camera size={16} />Camera</button>
      {!!navigator.mediaDevices?.getDisplayMedia && <button className="nle-act" title="Record the screen (a window, a tab or the whole screen) into Media" onClick={() => start('Screen')}><Monitor size={16} />Screen</button>}
    </div>)
}

/** Two to nine videos of one scene, lined up by their sound into one multicam clip. */
function MulticamPicker({ media, onMake, busy }: { media: Record<string, Media>; onMake: (ids: string[]) => void; busy: boolean }) {
  const [open, setOpen] = useState(false), [pick, setPick] = useState<string[]>([])
  const vids = Object.entries(media).filter(([, m]) => m.kind === 'video' && m.has_audio)
  return (
    <div className="nle-fold">
      <button className="nle-fold-h" aria-expanded={open} title="Multicam: line up two to 25 videos of one scene by their sound" onClick={() => setOpen(!open)}>
        <span className="nle-fold-ic"><Clapperboard size={14} /></span><span className="nle-fold-t">Multicam</span>
        <ChevronDown size={13} className={open ? 'rotate-180 transition-transform' : 'transition-transform'} /></button>
      {open && <div className="px-1.5 pb-1.5">
        {vids.length < 2 ? <div className="p-2 text-[11px] text-[var(--nle-t3)]">Import two or more videos with sound of the same scene.</div> : <>
          <div className="px-1 pb-1 text-[11px] text-[var(--nle-t3)]">Tick the angles in order. The first one is shown first.</div>
          <div className="max-h-44 overflow-y-auto scroll-thin">{vids.map(([id, m]) => {
            const k = pick.indexOf(id)
            return <label key={id} className="flex items-center gap-2 px-2 h-8 rounded-md text-[12px] hover:bg-[var(--nle-card)] cursor-pointer">
              <input type="checkbox" checked={k >= 0} disabled={k < 0 && pick.length >= 25} onChange={() => setPick(k >= 0 ? pick.filter((x) => x !== id) : [...pick, id])} />
              <span className="truncate flex-1">{m.name}</span><span className="tc text-[11px] text-[var(--nle-t3)]">{k >= 0 ? `Angle ${k + 1}` : fmt(m.duration)}</span></label>
          })}</div>
          <button className="btn btn-primary !h-8 w-full justify-center text-[12px] mt-1.5" disabled={busy || pick.length < 2} onClick={() => { onMake(pick); setPick([]); setOpen(false) }}>
            Line up {pick.length >= 2 ? pick.length + ' angles' : ''} and add</button></>}
      </div>}
    </div>)
}

/** Other projects of this account, to put one in as a clip (a nested sequence). */
function NestPicker({ pid, onNest, busy }: { pid?: string; onNest: (src: string, name: string) => void; busy: boolean }) {
  const [open, setOpen] = useState(false)
  const [list, setList] = useState<{ id: string; name: string; duration: number; updated: number }[] | null>(null)
  useEffect(() => { if (open) api('/api/video/studio/projects').then((r) => setList((r.projects || []).filter((x: any) => x.id !== pid))).catch(() => setList([])) }, [open, pid])
  return (
    <div className="nle-fold">
      <button className="nle-fold-h" aria-expanded={open} title="Use another project as a clip" onClick={() => setOpen(!open)}>
        <span className="nle-fold-ic"><Layers size={14} /></span><span className="nle-fold-t">Add a project</span>
        <ChevronDown size={13} className={open ? 'rotate-180 transition-transform' : 'transition-transform'} /></button>
      {open && <div className="px-1.5 pb-1.5 max-h-52 overflow-y-auto scroll-thin">
        {list === null ? <div className="p-2 text-[11px] text-[var(--nle-t3)]">Loading…</div>
          : !list.length ? <div className="p-2 text-[11px] text-[var(--nle-t3)]">No other projects yet.</div>
          : list.map((x) => <button key={x.id} disabled={busy || !x.duration} title={x.duration ? `Put “${x.name}” in at the playhead, as one clip` : 'That project is empty'}
              className="w-full flex items-center gap-2 px-2 h-8 rounded-md text-[12px] hover:bg-[var(--nle-card)] disabled:opacity-50" onClick={() => onNest(x.id, x.name)}>
              <Film size={13} className="shrink-0 text-[var(--nle-t3)]" /><span className="truncate flex-1 text-left">{x.name}</span><span className="tc text-[11px] text-[var(--nle-t3)]">{fmt(x.duration || 0)}</span></button>)}
      </div>}
    </div>)
}

function MediaBin({ media, setMedia, onAdd, onOverlay, onText, onSource, only, pid, onNest, onMulticam, busy: working }: {
  pid?: string; onNest?: (src: string, name: string) => void; busy?: string; onMulticam?: (ids: string[]) => void
  media: Record<string, Media>; setMedia: (f: (m: Record<string, Media>) => Record<string, Media>) => void
  onAdd: (mid: string, m: Media) => void; onOverlay: (mid: string, m: Media) => void; onText: () => void; only?: 'audio'; onSource?: (mid: string) => void
}) {
  const [busy, setBusy] = useState('')
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<'new' | 'name' | 'long'>('new')
  const [cat, setCat] = useState(only ? (Object.values(media).some((m) => m.kind === 'audio') ? 'mine' : 'sfx') : 'all')
  const [fav, star] = useFav(only ? 'audio' : 'media')
  const music = usePacks('music').packs, sounds = usePacks('sounds').packs
  const sum = (ps: Pack[]) => ps.reduce((n, k) => n + k.count, 0)
  const got = (r: any) => { const { id, ...m } = r.media; setMedia((x) => ({ ...x, [id]: m })); return [id, m] as [string, Media] }
  const upload = async (files: FileList | File[] | null) => {
    for (const f of Array.from(files || [])) {
      setBusy(f.name)
      try {
        got(await sendFile(f, f.name))
      } catch (e) { err(e) }
    }
    setBusy('')
  }
  const all = Object.entries(media).filter(([, m]) => !only || m.kind === 'audio')
  const fits = (k: string, mid: string, m: Media) => k === 'all' || k === 'mine' || (k === 'fav' ? fav.includes(mid) : m.kind === k)
  const count = (k: string) => all.filter(([mid, m]) => fits(k, mid, m)).length
  const cats: [string, React.ReactNode, number?][] = only
    ? [['mine', 'My audio', count('mine')], ['fav', 'Favorites', count('fav')],
      ['-sfx', 'Sound effects'], ['sfx', 'All sounds', sum(sounds)], ...sounds.map((k) => ['s:' + k.id, k.name] as [string, string]),
      ['-music', 'Music'], ['m:', 'All music', sum(music)], ...music.map((k) => ['m:' + k.id, k.name] as [string, string])]
    : [['all', 'All', count('all')], ['fav', 'Favorites', count('fav')], ['video', 'Videos', count('video')], ['image', 'Pictures', count('image')], ['audio', 'Audio', count('audio')]]
  const list = all.sort((a: any, b: any) => sort === 'name' ? a[1].name.localeCompare(b[1].name) : sort === 'long' ? b[1].duration - a[1].duration : (b[1].added || 0) - (a[1].added || 0))
    .filter(([mid, m]) => fits(cat, mid, m) && (!q.trim() || m.name.toLowerCase().includes(q.trim().toLowerCase())))
  return (
    <CatPanel cats={cats} cat={cat} setCat={setCat} label={only ? 'Audio' : 'Media'} onDrop={upload}>
      {cat === 'sfx' || cat.startsWith('s:') ? <SoundPack key={cat} pid={cat === 'sfx' ? undefined : cat.slice(2)} setMedia={setMedia} onAdd={onAdd} q={q} setQ={setQ} /> : cat.startsWith('m:') ? <SoundPack key={cat} kind="music" pid={cat.slice(2) || undefined} setMedia={setMedia} onAdd={onAdd} q={q} setQ={setQ} /> : <div className="space-y-2.5">
        <div className="grid grid-cols-2 gap-2">
          <label className={`nle-import ${only ? '' : 'col-span-2'}`}>
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}Import
            <input type="file" multiple accept={only === 'audio' ? 'audio/*' : phoneOnly() ? 'video/*,audio/*,image/*' : 'video/*,audio/*,image/*,.json,.lottie'} className="hidden" onChange={(e) => { upload(e.target.files); e.target.value = '' }} />
          </label>
          {only && <button className="nle-act" onClick={onText}><Type size={15} />Text</button>}
        </div>
        {!only && <Recorder onText={onText} onFile={(f) => upload([f])} />}
        {!only && onNest && <NestPicker pid={pid} onNest={onNest} busy={!!working} />}
        {!only && onMulticam && <MulticamPicker media={media} onMake={onMulticam} busy={!!working} />}
        <div className="flex gap-1.5 items-center">
          <label className="nle-search flex-1 min-w-0"><Search size={13} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search media" /></label>
          <select aria-label="Sort media" title="Sort" className="field !w-[88px] shrink-0" value={sort} onChange={(e) => setSort(e.target.value as any)}>
            <option value="new">Newest</option><option value="name">Name</option><option value="long">Longest</option></select>
        </div>
        {busy && <div className="text-[11px] text-[var(--nle-t2)] truncate">Adding {busy}…</div>}
        {!list.length && <div className="text-[12px] text-[var(--nle-t3)] leading-relaxed py-4 text-center">{cat === 'fav' ? say('Click the ☆ on an item to keep it here.', 'Tap the ☆ on an item to keep it here.') : q.trim() ? 'Nothing matches your search.' : all.length && cat !== 'all' && cat !== 'mine' ? 'Nothing of this kind yet.' : only ? 'No music or sounds yet. Import one, or open Sound effects.' : say('Import or drop videos, music or pictures here. Double-click or drag one onto the timeline.', 'Import videos, music or pictures here. Tap + on one to put it on the timeline.')}</div>}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(80px,1fr))] gap-x-2 gap-y-2.5">
          {list.map(([mid, m]) => (
            <div key={mid} data-mid={mid} draggable onDragStart={(e) => { e.dataTransfer.setData(MEDIA_DND, mid); e.dataTransfer.effectAllowed = 'copy' }}
              onDoubleClick={() => onAdd(mid, m)} title={`${m.name}: double-click or drag to the timeline`} className="nle-lib group cursor-grab">
              <div className="relative aspect-video rounded overflow-hidden bg-[var(--nle-card)] border border-[var(--nle-line)] group-hover:border-[var(--nle-acc-hi)] grid place-items-center">
                {m.kind === 'audio' ? <AudioLines size={22} className="text-teal-300" /> : <HoverPic id={mid} m={m} />}
                {m.kind !== 'image' && <span className="absolute left-1 bottom-1 px-1 rounded bg-[color:rgba(0,0,0,0.7)] text-white text-[9.5px] tc">{fmt(m.duration).replace(/\.\d$/, '')}</span>}
                <button className="absolute bottom-1 right-1 w-6 h-6 rounded-md grid place-items-center bg-[color:rgba(0,0,0,0.7)] text-white opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-[var(--nle-acc)] hover:text-[var(--nle-ink)]"
                  title="Insert at the playhead" aria-label={`Insert ${m.name}`} onClick={(e) => { e.stopPropagation(); onAdd(mid, m) }}><Plus size={13} /></button>
                {/* the middle stays free: people double-click there */}
                {onSource && m.kind !== 'image' && <button className={`absolute top-1 ${m.kind === 'audio' ? 'left-1' : 'left-[26px]'} w-5 h-5 rounded-md grid place-items-center bg-[color:rgba(0,0,0,0.7)] text-white opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-[var(--nle-acc)] hover:text-[var(--nle-ink)]`}
                  title="Choose a part, then how to add it" aria-label={`Choose a part of ${m.name}`} onClick={(e) => { e.stopPropagation(); onSource(mid) }}><Scissors size={11} /></button>}
                {m.kind !== 'audio' && <button className="absolute top-1 left-1 w-5 h-5 rounded-md grid place-items-center bg-[color:rgba(0,0,0,0.7)] text-white opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-violet-600"
                  title="Put on top (overlay, logo, picture-in-picture)" aria-label={`Put ${m.name} on top`} onClick={(e) => { e.stopPropagation(); onOverlay(mid, m) }}><Layers size={11} /></button>}
              </div>
              <button className="nle-lib-star" aria-pressed={fav.includes(mid)} title={fav.includes(mid) ? 'Remove from favourites' : 'Add to favourites'} onClick={() => star(mid)}><Star size={11} fill={fav.includes(mid) ? 'currentColor' : 'none'} /></button>
              <div className="nle-lib-name flex items-center gap-1"><span className="truncate flex-1">{m.name}</span>
                {m.kind !== 'audio' && m.w > 0 && <span className="text-[9px] text-[var(--nle-t3)] shrink-0">{Math.min(m.w, m.h) >= 2160 ? '4K' : `${Math.min(m.w, m.h) >= 1080 ? 1080 : Math.min(m.w, m.h) >= 720 ? 720 : Math.min(m.w, m.h)}p`}</span>}</div>
            </div>
          ))}
        </div>
      </div>}
    </CatPanel>
  )
}

// ── preview stage ────────────────────────────────────────────────────────────
const ease3 = (k: number) => 1 - Math.pow(1 - k, 3)
const easeIO = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2)
const out4 = (k: number) => 1 - Math.pow(1 - k, 4) // power3.out
const io4 = (k: number) => (k < 0.5 ? 8 * k ** 4 : 1 - Math.pow(-2 * k + 2, 4) / 2) // power3.inOut
/** How a main-track clip looks at time t because of transitions (into it, or a dip to black out of it). */
function transStyle(p: Project, st: number[], k: number, t: number, sc: number): React.CSSProperties {
  const out: React.CSSProperties = {}
  const c = p.clips[k], tr = c.trans
  if (k > 0 && tr && tr.kind !== 'none') {
    const lt = t - st[k], d = tr.dur
    if (lt < d) {
      const e = easeIO(Math.max(0, lt / d)), sl = io4(Math.max(0, lt / d))
      if (tr.kind === 'fade') out.opacity = Math.max(0, lt / d)
      if (tr.kind === 'slide-left') out.transform = `translateX(${(1 - sl) * 100}%)`
      if (tr.kind === 'slide-up') out.transform = `translateY(${(1 - sl) * 100}%)`
      if (tr.kind === 'zoom') { const z = ease3(Math.max(0, lt / d)); out.opacity = z; out.transform = `scale(${1.35 - 0.35 * z})` }
      if (tr.kind === 'wipe') out.clipPath = `inset(0% ${(1 - e) * 100}% 0% 0%)`
      if (tr.kind === 'black' && lt < d / 2) out.opacity = 1 - (1 - lt / (d / 2)) ** 2
      if (TRANS_FX[tr.kind]) {
        Object.assign(out, TRANS_FX[tr.kind](Math.max(0, lt / d)))
        // blur and depth are written for the full-size picture: smaller here, as large as the preview is
        const px = (s: string) => s.replace(/(-?[\d.]+)px/g, (_, n) => `${+(+n * sc).toFixed(3)}px`)
        if (out.filter) out.filter = px(String(out.filter))
        if (out.transform) out.transform = px(String(out.transform))
      }
    }
  }
  const nx = p.clips[k + 1]
  if (nx?.trans?.kind === 'black') {
    const half = nx.trans.dur / 2, s = st[k + 1] - half
    if (t >= s) out.opacity = Math.max(0, 1 - ((t - s) / half) ** 2)
  }
  return out
}
function motionOf(c: Clip, u: number) {
  if (c.motion === 'zoom-in') return `scale(${1 + 0.18 * u})`
  if (c.motion === 'zoom-out') return `scale(${1.18 - 0.18 * u})`
  if (c.motion === 'pan-left') return `scale(1.15) translateX(${4 - 8 * u}%)`
  if (c.motion === 'pan-right') return `scale(1.15) translateX(${-4 + 8 * u}%)`
  return undefined
}
/** The grade the WebGL preview draws: a color preset's values with the clip's own values on top. Null when nothing to grade. */
/** Volume multiplier for a fade-in / fade-out at time `u` inside an item of length `len` (same as the export). */
function fadeGain(u: number, len: number, fi = 0, fo = 0) {
  let g = 1
  if (fi > 0) g = Math.min(g, Math.max(0, u / fi))
  if (fo > 0) g = Math.min(g, Math.max(0, (len - u) / fo))
  return g
}
const vignette = (l?: Look) => {
  const v = l?.details?.vignette || 0
  return v > 0 ? <div className="absolute inset-0 pointer-events-none" style={{ background: `radial-gradient(ellipse at center, transparent 45%, rgba(0,0,0,${Math.min(0.9, v * 0.85)}) 100%)` }} /> : null
}

/** How the picture engine draws a clip or an overlay on the viewer. */
export const clipOpts = (proj: Project, media: Record<string, Media>, c: Clip, start: number, t: number, playing: boolean): LiveOpts => {
  const ph = phoneOnly()
  return { look: c.look, steps: stepsAt(proj, c, start, clipLen(c), t, total(proj)), share: proj.gshare, t, dur: clipLen(c), fps: proj.fps || FPS, fit: c.fit === 'fill' ? 'stretch' : c.fit, fx: c.fx ?? 0.5, fy: c.fy ?? 0.5, playing,
    key: ph ? tfOf(c).key : '', keyStrength: tfOf(c).keyStrength, lut: ph && c.lut?.id ? c.lut : undefined, audio: (x) => loudAt(proj, media, x), kind: (id) => media[id]?.kind || 'image', url: pic, id: c.id, keep: !!(c as any).rc }
}
/** Overlays with nodes or any look are drawn by the picture engine, as in the export. */
export const ovlDrawn = (o: { gfx?: Graph; look?: Grade }) => gfxAlive(o.gfx) || drawn(o.look) || !!gradeOf(o.look)
export const ovlOpts = (proj: Project, media: Record<string, Media>, o: Ovl, t: number, playing: boolean): LiveOpts => ({
  look: o.look, steps: gfxAlive(o.gfx) ? [{ g: o.gfx!, t: t - o.start, dur: o.dur, gone: o.lt }] : [], share: proj.gshare, t, dur: o.dur, fps: proj.fps || FPS, fit: 'stretch', fx: 0.5, fy: 0.5, playing,
  key: phoneOnly() ? o.key || '' : '', keyStrength: o.keyStrength, audio: (x) => loudAt(proj, media, x), kind: (id) => media[id]?.kind || 'image', url: pic })
export { PRESETS, rowFlags, setRowFlags, FLAGS0, sendFile, toWav, clipLen, kfCut, clipGeo, fmt, tc, starts, total, uid, tfOf, pic, aspectOf, stagePixels, startMeter, soundUrl, OVERLAP, TF0, MARK_COLORS, TRANS, VuMeter }

/** The first picture of a clip, made by the studio, until the browser has loaded the film itself. */
function First({ mid, at, style }: { mid: string; at: number; style: React.CSSProperties }) {
  const [src] = useState(() => firstPic(mid, at)), [ok, setOk] = useState(false)
  return <img src={src} alt="" data-first="" onLoad={() => setOk(true)} className="absolute inset-0 w-full h-full" style={{ ...style, visibility: ok ? 'inherit' : 'hidden' }} />
}
/** One layer of the main track. Two of these take turns (odd / even clips), so a transition can show both
 *  clips and the next clip is already loaded before the cut. */
function ClipLayer({ c, m, start, t, playing, sc, show, style, z, muted, split = 0, aspect = 16 / 9, proj, media, second }: {
  second?: boolean
  proj?: Project; media?: Record<string, Media>
  c: Clip | null; m?: Media; start: number; t: number; playing: boolean; sc: number; show: boolean; style: React.CSSProperties; z: number; muted?: boolean; split?: number; aspect?: number
}) {
  const v = useRef<HTMLVideoElement>(null), b = useRef<HTMLVideoElement>(null), im = useRef<HTMLImageElement>(null), cv = useRef<HTMLCanvasElement>(null)
  const [bad, setBad] = useState('')
  const [glFail, setGlFail] = useState(false), [glNew, setGlNew] = useState(0), glAgain = useRef(new Again()), [got, setGot] = useState('')
  const pkey = c && phoneOnly() ? tfOf(c).key : '', plut = c?.lut?.id && phoneOnly() ? c.lut : undefined
  const nodes = !!c && !!proj && touched(proj, c, start, clipLen(c)), view = useView()
  const g = nodes ? null : gradeOf(c?.look) || (pkey || plut ? {} : null), gl = !!g && !glFail && !!c && (m?.kind === 'video' || m?.kind === 'image')
  const live = useRef({ g, c, split, pkey, plut }); live.current = { g, c, split, pkey, plut }
  // color grade on the GPU: the same maths as the export, redrawn every frame while visible
  useEffect(() => {
    if (!gl || !show) return
    let raf = 0, alive = true, grader: Grader | null = null
    const loop = () => {
      if (!alive) return
      const L = live.current, el = m?.kind === 'video' ? v.current : im.current, canvas = cv.current
      if (el && canvas && L.g && L.c) {
        const d = Math.min(2, window.devicePixelRatio || 1), w = Math.max(1, Math.round(canvas.clientWidth * d)), h = Math.max(1, Math.round(canvas.clientHeight * d))
        if (canvas.width !== w) canvas.width = w
        if (canvas.height !== h) canvas.height = h
        // the graphics card was lost: on a new canvas, and when that fails too often with the browser's own filters for a while
        if (grader?.lost) { alive = false; if (glAgain.current.may()) setGlNew((n) => n + 1); else { setGlFail(true); setTimeout(() => setGlFail(false), 20000) } return }
        try { grader = grader || new Grader(canvas); grader.draw(el, L.g, { fit: L.c.fit === 'fill' ? 'stretch' : L.c.fit, fx: L.c.fx, fy: L.c.fy, split: L.split, seed: Math.floor(performance.now() / 42) % 997, key: L.pkey, keyStrength: tfOf(L.c).keyStrength, lut: L.plut }) }
        catch { alive = false; setGlFail(true); return }
      }
      raf = requestAnimationFrame(loop)
    }
    loop()
    return () => { alive = false; cancelAnimationFrame(raf) }
  }, [gl, show, m?.kind, c?.media, glNew])
  const isVid = !!c && m?.kind === 'video'
  useEffect(() => (c && show && !second ? regPic(c.id, () => (isVid ? v.current : im.current)) : undefined), [c?.id, show, isVid])
  const blur = !!c && !!c.bgblur && c.fit === 'contain'
  useEffect(() => {
    for (const el of [v.current, blur ? b.current : null]) {
      if (!el) continue
      if (!isVid) { if (!el.paused) el.pause(); continue }
      const kk = tfOf(c).key
      const url = kk && el === v.current ? keyedUrl(c!.media, kk, tfOf(c).keyStrength) : el === v.current ? soundUrl(c!.media, c!.denoise, c!.voice, c!.lut) : pic(c!.media)
      if (el.dataset.src !== url) { el.src = url; el.dataset.src = url; if (el === v.current) setGot('') }
      const want = Math.max(c!.in, c!.in + (t - start) * c!.speed)
      el.playbackRate = c!.speed
      if (el === v.current) { el.volume = Math.min(1, c!.volume * fadeGain(t - start, clipLen(c!), c!.fadeIn, c!.fadeOut)); el.muted = c!.volume === 0 || !show || !!muted || !!c!.off } else el.muted = true
      const run = playing && show
      goTo(el, want, run)
      if (run && el === v.current) { meter(el); liveVoice(el, c!.media, c!.voice, !!c!.denoise); deskPlug(el, wires.get(el)?.[1], 'V', c!.sfx) }
      if (run && el.paused) el.play().catch(() => {})
      if (!run && !el.paused) el.pause()
    }
  }, [t, playing, show, muted, c?.id, c?.media, c?.in, c?.out, c?.speed, c?.volume, c?.denoise, c?.voice, c?.lut?.id, c?.lut?.amt, c?.tf?.key, c?.tf?.keyStrength, c?.sfx, blur])
  const u = c ? Math.max(0, Math.min(1, (t - start) / clipLen(c))) : 0
  const filter = lookCss(c?.look, sc, gl), own = gl || nodes
  const op = `${(c?.fx ?? 0.5) * 100}% ${(c?.fy ?? 0.5) * 100}%`
  return (
    <div data-clip-layer="" className="absolute inset-0" style={{ visibility: show ? 'visible' : 'hidden', zIndex: z, mixBlendMode: c && tfOf(c).blend !== 'normal' ? (tfOf(c).blend as any) : undefined, ...style }}>
      <ClipAnim c={c || undefined} local={t - start} sc={sc}>
      <div className="absolute inset-0" style={{ transform: c ? motionOf(c, u) : undefined, transformOrigin: '50% 40%' }}>
       <EfxLayers efx={c?.efx} local={t - start} dur={c ? clipLen(c) : 0} gone={c?.lt} head={c?.li} rest={c?.le} sc={sc}>
       <div className="absolute inset-0" style={c ? tfCss(c, t - start, aspect) : undefined}>
        {blur && (isVid
          ? <video ref={b} playsInline muted preload="auto" className="absolute inset-0 w-full h-full" style={{ objectFit: 'cover', filter: `blur(${Math.max(8, 60 * sc)}px) brightness(.8)`, transform: 'scale(1.15)' }} />
          : <img src={pic(c!.media)} alt="" className="absolute inset-0 w-full h-full" style={{ objectFit: 'cover', filter: `blur(${Math.max(8, 60 * sc)}px) brightness(.8)`, transform: 'scale(1.15)' }} />)}
        <video ref={v} onError={() => setBad(c?.media || '')} onLoadedData={(e) => { setBad(e.currentTarget.videoWidth ? '' : c?.media || '')  /* only the sound could be read */; if (!e.currentTarget.seeking) setGot(c?.media || '') }} onSeeked={() => setGot(c?.media || '')} playsInline preload="auto" className="absolute inset-0 w-full h-full" style={{ objectFit: c?.fit || 'cover', objectPosition: op, filter: own ? undefined : filter, display: isVid ? 'block' : 'none', opacity: own ? 0 : 1 }} />
        {c && isVid && show && got !== c.media && bad !== c.media && !phoneOnly() && <First key={c.media} mid={c.media} at={Math.max(c.in, c.in + (t - start) * c.speed)} style={{ objectFit: c.fit || 'cover', objectPosition: op, filter: lookCss(c.look, sc) || undefined }} />}
        {c && isVid && bad === c.media && m?.proxy === 'making' && <div data-wait="" className="absolute inset-0 grid place-items-center bg-black">{/* this browser cannot show the original: its first picture until the small copy is there */}
          <img src={mediaUrl(`/api/video/studio/media/${c.media}/thumb`)} alt="" className="absolute inset-0 w-full h-full opacity-60" style={{ objectFit: c.fit || 'cover', objectPosition: op }} />
          <span className="relative rounded-full bg-black/70 px-3 py-1.5 text-xs text-white inline-flex items-center gap-2"><Loader2 size={13} className="animate-spin" />{tr('Getting this clip ready. You can go on editing.')}</span></div>}
        {c && m?.kind === 'image' && <img ref={im} src={tfOf(c).key ? keyedUrl(c.media, tfOf(c).key, tfOf(c).keyStrength) : soundUrl(c.media, false, undefined, c.lut)} alt="" className="absolute inset-0 w-full h-full" style={{ objectFit: c.fit, objectPosition: op, filter: own ? undefined : filter, opacity: own ? 0 : 1 }} />}
        {c && <LiveScene mid={c.media} at={Math.max(c.in, c.in + (t - start) * c.speed)} fit={c.fit} on={show} />}
        {gl && <canvas key={glNew} ref={cv} data-grade="" aria-hidden className="absolute inset-0 w-full h-full pointer-events-none" style={{ filter: filter || undefined }} />}
        {nodes && c && (m?.kind === 'video' || m?.kind === 'image') && <GfxCanvas on={show} src={() => (m.kind === 'video' ? v.current : im.current)} opts={{ ...clipOpts(proj!, media || {}, c, start, t, playing && show), split, view: view.node?.pic === c.id && view.node.m !== 'out' ? view.node : undefined }} css={lookCss(c.look, sc)} />}
        {!!view.tool && !!c && show && (view.node ? view.node.pic === c.id : view.tool === 'pick') && <svg data-pic={c.id} aria-hidden className="absolute inset-0 w-full h-full pointer-events-none" />}
       </div>
       </EfxLayers>
      </div>
      </ClipAnim>
      {!own && vignette(c?.look)}
      {split > 0 && show && <div className="absolute inset-y-0 pointer-events-none" style={{ left: `${split * 100}%`, zIndex: 6 }}>
        <div className="absolute inset-y-0 -translate-x-1/2 w-px bg-white/80" />
        <span className="absolute top-2 right-2 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-black/70 text-white whitespace-nowrap">Before</span>
        <span className="absolute top-2 left-2 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-black/70 text-white whitespace-nowrap">After</span>
      </div>}
    </div>
  )
}

/** Green screen on a phone: draws the picture beside it with one color see-through, and hides the original. */
function KeyedView({ color, strength, on, r }: { color: string; strength: number; on: boolean; r: number }) {
  const cv = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = cv.current, el = canvas?.previousElementSibling as HTMLVideoElement | HTMLImageElement | null
    if (!on || !canvas || !el) return
    let raf = 0, gr: Grader | null = null
    const loop = () => {
      const w = Math.round(canvas.clientWidth * 2), h = Math.round(canvas.clientHeight * 2)
      if (w && h) {
        if (canvas.width !== w) canvas.width = w
        if (canvas.height !== h) canvas.height = h
        try { gr ||= new Grader(canvas); if (gr.draw(el, {}, { key: color, keyStrength: strength })) el.style.opacity = '0' } catch { return }
      }
      raf = requestAnimationFrame(loop)
    }
    loop()
    return () => { cancelAnimationFrame(raf); el.style.opacity = '' }
  }, [on, color, strength])
  return <canvas ref={cv} aria-hidden className="absolute inset-0 w-full h-full" style={{ borderRadius: r }} />
}

// ── the same picture for an export made on the phone: phoneRender.ts reads this tree frame by frame ──
/** Stands for the clip or overlay picture; the exporter draws the exact video frame here. */
const Hole = (a: { x: string; blur?: number; className?: string; style: React.CSSProperties }) => <div data-x={a.x} data-blur={a.blur} className={a.className} style={a.style} />
function OutClip({ c, m, start, t, sc, style, z, aspect, proj }: { proj: Project; c: Clip; m: Media; start: number; t: number; sc: number; style: React.CSSProperties; z: number; aspect: number }) {
  const u = Math.max(0, Math.min(1, (t - start) / clipLen(c))), nodes = touched(proj, c, start, clipLen(c)), g = nodes || !!(gradeOf(c.look) || tfOf(c).key)
  const op = `${(c.fx ?? 0.5) * 100}% ${(c.fy ?? 0.5) * 100}%`, full = 'absolute inset-0 w-full h-full'
  return (
    <div className="absolute inset-0" style={{ zIndex: z, mixBlendMode: tfOf(c).blend !== 'normal' ? (tfOf(c).blend as any) : undefined, ...style }}>
      <ClipAnim c={c} local={t - start} sc={sc}>
      <div className="absolute inset-0" style={{ transform: motionOf(c, u), transformOrigin: '50% 40%' }}>
       <EfxLayers efx={c.efx} local={t - start} dur={clipLen(c)} gone={c.lt} head={c.li} rest={c.le} sc={sc}>
       <div className="absolute inset-0" style={tfCss(c, t - start, aspect)}>
        {!!c.bgblur && c.fit === 'contain' && <Hole x={'clip:' + c.id} blur={Math.max(8, 60 * sc)} className={full} style={{ objectFit: 'cover', transform: 'scale(1.15)' }} />}
        {m.kind !== 'audio' && <Hole x={'clip:' + c.id} className={full} style={{ objectFit: c.fit, objectPosition: op, filter: (nodes ? '' : lookCss(c.look, sc, g)) || undefined }} />}
       </div>
       </EfxLayers>
      </div>
      </ClipAnim>
      {!g && vignette(c.look)}
    </div>)
}
function OutOverlay({ o, m, t, sc, W, H }: { o: Ovl; m: Media; t: number; sc: number; W: number; H: number }) {
  const [x, y] = posAt(o, t)
  return (
    <div className="absolute" style={{ left: x * W, top: y * H, width: o.w * W, transform: 'translate(-50%,-50%)', opacity: o.opacity, zIndex: 6 }}>
      <div style={ovlStyle(o, t, sc)}>
        <Hole x={'ovl:' + o.id} className="block w-full" style={{ aspectRatio: `${m.w || 1} / ${m.h || 1}`, borderRadius: o.round ? 24 * sc : 0, objectFit: 'cover' }} />
      </div>
    </div>)
}
/** The whole picture at time t, w x h pixels. */
export function ExportStage({ p, media, t, w, h }: { p: any; media: Record<string, Media>; t: number; w: number; h: number }) {
  return <Stage p={p} media={media} t={t} playing={false} sel={null} setSel={() => {}} setP={() => {}} commit={() => {}} pz="fit" flags={{ ...FLAGS0, ...(p.tracks || {}) }} out={{ w, h }} />
}
/** What the phone's own exporter shares with the preview: tracks that are switched off, grades, ducking and fades. */
export const forExport = { ovlDrawn, loudAt, gradeOf, duckAt, fadeGain, rowFlags, starts, FLAGS0 }

/** A sticker / logo / picture-in-picture on top of the video. */
function OverlayLayer({ o, m, t, playing, sc, W, H, selected, onDown, muted, proj, media }: {
  proj: Project; media: Record<string, Media>
  o: Ovl; m?: Media; t: number; playing: boolean; sc: number; W: number; H: number; selected: boolean; onDown: (e: React.PointerEvent) => void; muted?: boolean
}) {
  const v = useRef<HTMLVideoElement>(null), im = useRef<HTMLImageElement>(null), view = useView()
  const show = t >= o.start && t < o.start + o.dur, nodes = ovlDrawn(o)
  // the see-through copy is made on the PC; ask for it only once the settings stop changing
  const [key, setKey] = useState('')
  useEffect(() => {
    if (!o.key || phoneOnly()) { setKey(''); return }
    const h = setTimeout(() => setKey(`${o.key}|${o.keyStrength}`), 700)
    return () => clearTimeout(h)
  }, [o.key, o.keyStrength])
  const src = key ? mediaUrl(`/api/video/studio/media/${o.media}/keyed?color=${encodeURIComponent(key.split('|')[0])}&strength=${key.split('|')[1]}`) : pic(o.media)
  useEffect(() => {
    const el = v.current
    if (!el || m?.kind !== 'video') return
    const want = o.in + Math.max(0, t - o.start)
    el.volume = Math.min(1, o.volume); el.muted = o.volume === 0 || !show || !!o.key || !!muted
    const run = playing && show
    if (run) { meter(el); deskPlug(el, wires.get(el)?.[1], 'O', o.sfx) }
    goTo(el, want, run)
    if (run && el.paused) el.play().catch(() => {})
    if (!run && !el.paused) el.pause()
  }, [t, playing, show, muted, o.in, o.start, o.volume, o.sfx, src])
  const r = o.round ? 24 * sc : 0
  return (
    <div onPointerDown={onDown} className={`absolute cursor-move ${selected ? 'outline outline-2 outline-violet-400/80 outline-offset-2' : ''}`}
      style={{ left: posAt(o, t)[0] * W, top: posAt(o, t)[1] * H, width: o.w * W, transform: 'translate(-50%,-50%)', opacity: o.opacity, zIndex: 6, visibility: show ? 'visible' : 'hidden' }}>
      <div style={ovlStyle(o, t, sc)}>
        {m?.kind === 'video'
          ? <video ref={v} key={src} src={src} playsInline preload="auto" className="block w-full h-auto" style={{ borderRadius: r, opacity: nodes ? 0 : 1 }} />
          : <img ref={im} src={src} alt="" draggable={false} className="block w-full h-auto" style={{ borderRadius: r, opacity: nodes ? 0 : 1 }} />}
        <LiveScene mid={o.media} at={o.in + Math.max(0, t - o.start)} on={show} />
        {nodes && <GfxCanvas on={show} css={lookCss(o.look, sc)} style={{ borderRadius: r }} src={() => (m?.kind === 'video' ? v.current : im.current)} opts={{ ...ovlOpts(proj, media, o, t, playing && show), view: view.node?.pic === o.id && view.node.m !== 'out' ? view.node : undefined }} />}
        {!!view.tool && show && (view.node ? view.node.pic === o.id : view.tool === 'pick') && <svg data-pic={o.id} aria-hidden className="absolute inset-0 w-full h-full pointer-events-none" />}
        {o.key && phoneOnly() && <KeyedView color={o.key} strength={o.keyStrength} on={show} r={r} />}
      </div>
      {o.key && !phoneOnly() && key !== `${o.key}|${o.keyStrength}` && <span className="absolute -top-5 left-0 text-[10px] text-violet-200 bg-black/70 rounded px-1 whitespace-nowrap">removing background…</span>}
    </div>
  )
}

function Stage({ p, media, t, playing, sel, setSel, setP, commit, scan, grid, pz, flags, vw, compare, peek, out, second, tight }: {
  out?: { w: number; h: number }; second?: boolean; tight?: boolean
  p: Project; media: Record<string, Media>; t: number; playing: boolean; sel: Sel; setSel: (s: Sel) => void
  setP: (p: Project) => void; commit: (p: Project, before?: Project) => void; scan?: string; grid?: boolean; pz: 'fit' | number; flags: Flags; vw?: Vw; compare?: boolean; peek?: Peek
}) {
  const box = useRef<HTMLDivElement>(null)
  const auds = useRef<Record<string, HTMLAudioElement | null>>({})
  const [size, setSize] = useState(out || { w: 0, h: 0 })
  useLayoutEffect(() => {
    if (out) return
    const el = box.current!
    const ro = new ResizeObserver(() => {
      if (pz !== 'fit') { const d = window.devicePixelRatio || 1; setSize({ w: (p.w * pz) / d, h: (p.h * pz) / d }); return }
      const pad = second || tight ? 0 : 28
      const W = Math.max(40, el.clientWidth - pad), H = Math.max(40, el.clientHeight - pad), r = p.w / p.h
      setSize(W / H > r ? { w: H * r, h: H } : { w: W, h: W / r })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [p.w, p.h, pz, tight])
  const sc = size.w / p.w

  // the clips under the playhead (two during a crossfade); each parity has its own layer
  const st = useMemo(() => starts(p), [p.clips])
  const act = p.clips.map((_, k) => k).filter((k) => t >= st[k] && t < st[k] + clipLen(p.clips[k]))
  const slot = (s: number) => {
    const a = act.find((k) => k % 2 === s)
    return a !== undefined ? a : p.clips.findIndex((_, k) => k % 2 === s && st[k] > t)
  }
  const slots = [slot(0), slot(1)]
  // white flash between two clips
  let flash = 0
  p.clips.forEach((c, k) => {
    if (k > 0 && c.trans?.kind === 'white') {
      const h = c.trans.dur / 2, d = t - st[k]
      if (d >= -h && d < 0) flash = Math.max(flash, ((d + h) / h) ** 3)
      else if (d >= 0 && d < h) flash = Math.max(flash, (1 - d / h) ** 3)
    }
  })

  // where speech plays, for music set to duck under it (worked out by the engine from the saved project)
  const [speech, setSpeech] = useState<number[][]>([])
  const duckKey = !out && !second && p.audio.some((a) => a.duck) ? JSON.stringify([p.clips.map((c) => [c.media, c.in, c.out, c.speed, c.volume, c.voice, c.denoise]), p.audio.map((a) => [a.media, a.start, a.in, a.out, a.volume, a.duck, a.voice, a.denoise, a.row]), p.tracks]) : ''
  useEffect(() => {
    if (!duckKey) { setSpeech([]); return }
    let live = true
    const h = window.setTimeout(() => { api(`/api/video/studio/projects/${p.id}/speech`).then((r) => { if (live) setSpeech(r.regions || []) }).catch(() => {}) }, 1500)  // after the autosave
    return () => { live = false; window.clearTimeout(h) }
  }, [duckKey, p.id])
  useEffect(() => { if (!out && !second) deskTime(t, playing ? 1 : 0) }, [t, playing])
  // keep every <audio> in step with the playhead
  useEffect(() => {
    for (const a of p.audio) {
      const el = auds.current[a.id]
      if (!el) continue
      const inside = t >= a.start && t < a.start + a.out - a.in
      const duck = a.duck ? 1 - (1 - 10 ** (-a.duck / 20)) * duckAt(speech, t) : 1
      el.volume = Math.min(1, a.volume * duck * fadeGain(t - a.start, a.out - a.in, a.fadeIn, a.fadeOut)); el.muted = !!a.off || rowFlags(flags, 'A', rowOf(a)).mute
      if (inside && playing) { meter(el); liveVoice(el, a.media, a.voice, !!a.denoise); deskPlug(el, wires.get(el)?.[1], 'A' + rowOf(a), a.sfx) }
      if (!inside || !playing) { if (!el.paused) el.pause(); if (inside) { const w = a.in + t - a.start; if (Math.abs(el.currentTime - w) > 0.05) el.currentTime = w } continue }
      const want = a.in + t - a.start
      if (Math.abs(el.currentTime - want) > 0.3) el.currentTime = want
      if (el.paused) el.play().catch(() => {})
    }
  }, [t, playing, flags, speech, p.audio])

  // drag a text or an overlay on the picture
  const drag = (e: React.PointerEvent, kind: 'text' | 'overlay', id: string, x0: number, y0: number) => {
    e.stopPropagation(); setSel({ kind, id })
    const before = p, r = box.current!.querySelector('[data-stage]')!.getBoundingClientRect()
    const ox = e.clientX, oy = e.clientY
    let last = p
    const move = (ev: PointerEvent) => {
      const nx = Math.max(0, Math.min(1, x0 + (ev.clientX - ox) / r.width)), ny = Math.max(0, Math.min(1, y0 + (ev.clientY - oy) / r.height))
      const dx = nx - x0, dy = ny - y0  // a tracked item: its whole path moves with it
      last = kind === 'text'
        ? { ...before, texts: before.texts.map((y) => (y.id === id ? (y.path ? shiftItem(y, dx, dy) : { ...y, x: nx, y: ny }) : y)) }
        : { ...before, overlays: before.overlays.map((y) => (y.id === id ? (y.path ? shiftItem(y, dx, dy) : { ...y, x: nx, y: ny }) : y)) }
      setP(last)
    }
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); if (last !== before) commit(last, before) }
    addEventListener('pointermove', move); addEventListener('pointerup', up)
  }

  const textStyle = (x: Txt): React.CSSProperties => ({
    display: 'inline-block', fontFamily: fontCss(x.font), fontWeight: 800, lineHeight: 1.15, whiteSpace: 'pre-wrap',
    fontSize: x.size * sc, color: x.color,
    ...(x.bg && !cssOf(x) ? { background: x.bg, padding: '0.15em 0.45em', borderRadius: `${x.rd === undefined ? 0.25 : x.rd * 0.75}em` } : {}),
    ...(x.stroke && !cssOf(x) ? { textShadow: '0 0 6px #000, 0 3px 12px #000c', WebkitTextStroke: `${Math.max(1, 2 * sc)}px #000`, paintOrder: 'stroke fill' } : {}),
    ...(tfxFill(x) ? {} : { ...cssStyle(cssOf(x), x.color), filter: undefined }),
  })
  // letter by letter, and/or bent along an arc: one span per letter (the export: studio.py "ch" / "lt" spans)
  const letters = (x: Txt) => {
    const lines = x.arc ? [x.text.split('\n').join(' ')] : x.text.split('\n')
    const all = graphemes(lines.join(' ')).map((c) => (c === ' ' ? '\u00a0' : c))
    const geo = x.arc ? arcLayout(all, fontCss(x.font), x.size, x.arc) : null
    const n = graphemes(x.text).filter((c) => c !== ' ' && c !== '\n').length, local = t - x.start, wm = WORD_MOVES[x.wm || 'pop'] || WORD_MOVES.pop
    const lgap = Math.min(0.1, Math.max(0.02, ((x.dur - 0.5) * 0.5) / Math.max(n, 1)))
    const nw = x.text.split(/\s+/).filter(Boolean).length, wgap = Math.min(0.35, Math.max(0.08, (x.dur - 0.3) / Math.max(nw, 1)))
    let li = 0, wi = 0, k = 0, wj = -1, lastW = -1
    const fx = tfxLetter(x)
    return lines.map((line, ln) => (
      <span key={ln}>{ln > 0 && <br />}{graphemes(line).map((ch, ci) => {
        const g = geo ? geo[k] : null; k++
        if (ch === ' ') { wi++; return <span key={ci} style={{ display: 'inline-block', whiteSpace: 'pre', transform: g ? `translate(${g[0] * sc}px,${g[1] * sc}px) rotate(${g[2]}deg)` : undefined }}>{'\u00a0'}</span> }
        if (wi !== lastW) { lastW = wi; wj++ }
        const at = x.anim === 'letters' ? li * lgap : x.anim === 'words' ? wj * wgap : -1
        li++
        const cur = { ...REST, clip: [0, 0, 0, 0] }
        if (at >= 0 && wm.d) push(cur, wm.from, 1 - easeOf(wm.ease)(Math.min(1, Math.max(0, (local - at) / wm.d))))
        const color = x.anim === 'words' && at >= 0 ? (local >= at && local < at + wgap && x.hl ? x.hl : local >= at + wgap && x.said ? x.said : undefined) : undefined
        return <span key={ci} style={{ display: 'inline-block', whiteSpace: 'pre', transform: g ? `translate(${g[0] * sc}px,${g[1] * sc}px) rotate(${g[2]}deg)` : undefined }}>
          <span style={{ display: 'inline-block', ...fx, ...stateCss(cur, sc), color: color ?? fx.color }}>{ch}</span></span>
      })}{(() => { if (ln < lines.length - 1) { wi++; k++ } return null })()}</span>
    ))
  }
  const words = (x: Txt) => {
    const n = x.text.split(/\s+/).filter(Boolean).length
    const gap = Math.min(0.35, Math.max(0.08, (x.dur - 0.3) / Math.max(n, 1)))
    const wm = WORD_MOVES[x.wm || 'pop'] || WORD_MOVES.pop, local = t - x.start, fx = tfxLetter(x)
    let j = -1
    return x.text.split('\n').map((line, li) => (
      <span key={li}>{li > 0 && <br />}{line.split(' ').filter(Boolean).map((w, wi) => {
        j++
        const at = j * gap, now = local >= at && local < at + gap, said = local >= at + gap
        const cur = { ...REST, clip: [0, 0, 0, 0] }
        if (wm.d) push(cur, wm.from, 1 - easeOf(wm.ease)(Math.min(1, Math.max(0, (local - at) / wm.d))))
        const color = now && x.hl ? x.hl : said && x.said ? x.said : undefined
        return <Fragment key={wi}>{wi > 0 && ' '}<span style={{ display: 'inline-block', ...fx, ...stateCss(cur, sc), color: color ?? fx.color, background: now && x.hbg ? x.hbg : fx.background, borderRadius: `${x.rd === undefined ? 0.18 : x.rd * 0.6}em`, padding: x.hbg ? `0 ${x.rd ? 0.12 + x.rd * 0.16 : 0.12}em` : undefined }}>{w}</span></Fragment>
      })}</span>
    ))
  }


  return (
    <div ref={box} className={`flex-1 min-w-0 min-h-0 bg-[color:#0a0b0f] scroll-thin ${pz === 'fit' ? 'overflow-hidden grid place-items-center' : 'overflow-auto ' + 'grid place-items-center p-10'}`} onPointerDown={() => setSel(null)}>
      <div className="relative" style={{ width: size.w, height: size.h }}>
      <div data-stage className="relative overflow-hidden shadow-2xl ring-1 ring-[color:rgba(255,255,255,0.1)]" style={{ width: size.w, height: size.h, background: p.bg }}>
        {out && act.map((k) => { const c = p.clips[k], m = media[c.media]
          return m && !flags.V.hide && !c.off && <OutClip key={c.id} proj={p} c={c} m={m} start={st[k]} t={t} sc={sc} aspect={p.h / p.w} style={transStyle(p, st, k, t, sc)} z={1 + act.indexOf(k)} /> })}
        {!out && slots.map((k, s) => {
          const c0 = k >= 0 ? p.clips[k] : null, c = c0 && peek ? peek.f(c0) : c0
          return <ClipLayer key={s} proj={p} media={media} c={c} m={c ? media[c.media] : undefined} start={k >= 0 ? st[k] : 0} t={t} playing={playing} sc={sc} aspect={p.h / p.w}
            show={k >= 0 && act.includes(k) && !flags.V.hide && !p.clips[k]?.off} muted={second || flags.V.mute} second={second} split={compare ? 0.5 : 0} style={k >= 0 && act.includes(k) ? transStyle(p, st, k, t, sc) : {}} z={1 + Math.max(0, act.indexOf(k))} />
        })}
        {flash > 0 && <div className="absolute inset-0 pointer-events-none" style={{ opacity: flash, zIndex: 5, background: '#fff' }} />}
        {(p.adjust || []).filter((x) => !x.off && t >= x.start && t < x.start + x.dur && !rowFlags(flags, 'O', rowOf(x)).hide).map((x) => (
          <div key={x.id} aria-hidden data-adj className="absolute inset-0 pointer-events-none" style={{ zIndex: 5, backdropFilter: adjCss(x, sc), WebkitBackdropFilter: adjCss(x, sc) }} />))}
        {/* only overlays near the playhead are mounted (3 s ahead so a video is loaded before it shows): 100+ layers stay light */}
        {out && (p.overlays || []).filter((o) => !o.off && media[o.media] && !rowFlags(flags, 'O', rowOf(o)).hide && t >= o.start && t < o.start + o.dur)
          .map((o) => <OutOverlay key={o.id} o={o} m={media[o.media]} t={t} sc={sc} W={size.w} H={size.h} />)}
        {!out && (p.overlays || []).filter((o) => !o.off && !rowFlags(flags, 'O', rowOf(o)).hide && t >= o.start - 3 && t < o.start + o.dur + 1).map((o) => (
          <OverlayLayer key={o.id} proj={p} media={media} muted={second || rowFlags(flags, 'O', rowOf(o)).mute} o={o} m={media[o.media]} t={t} playing={playing} sc={sc} W={size.w} H={size.h} selected={sel?.id === o.id}
            onDown={(e) => drag(e, 'overlay', o.id, ...posAt(o, t))} />
        ))}
        {p.texts.filter((x) => !x.off && t >= x.start && t < x.start + x.dur && !rowFlags(flags, 'T', rowOf(x)).hide).map((x) => (
          <div key={x.id} data-txt="" onPointerDown={(e) => drag(e, 'text', x.id, ...posAt(x, t))}
            className={`absolute cursor-move text-center ${sel?.id === x.id ? 'outline outline-2 outline-cyan-400/80 outline-offset-4' : ''}`}
            style={{ left: posAt(x, t)[0] * size.w, top: posAt(x, t)[1] * size.h, transform: x.al === 'l' ? 'translate(0,-50%)' : x.al === 'r' ? 'translate(-100%,-50%)' : 'translate(-50%,-50%)',
              textAlign: x.al === 'l' ? 'left' : x.al === 'r' ? 'right' : 'center', width: 'max-content', maxWidth: x.dz ? undefined : size.w * 0.9, zIndex: 10, filter: x.dz ? undefined : tfxShadow(x, sc) }}>
            {x.dz && DESIGNS[x.dz] ? <Designed x={x} t={t - x.start} sc={sc} max={size.w * 0.9} /> : (() => { const mo = motionStyle(x, t - x.start, x.dur, sc); return (
              <div data-words style={{ ...textStyle(x), ...mo.outer }}><div style={mo.inner}>{x.anim === 'letters' || x.arc ? letters(x) : x.anim === 'words' ? words(x) : x.text}</div></div>) })()}
          </div>
        ))}
        {scan && <Scan label={scan} />}
        {grid && <div className="absolute inset-0 pointer-events-none z-[890]">
          {[1, 2].map((k) => <div key={'v' + k} className="absolute inset-y-0 w-px bg-[color:rgba(255,255,255,0.35)]" style={{ left: `${(k * 100) / 3}%` }} />)}
          {[1, 2].map((k) => <div key={'h' + k} className="absolute inset-x-0 h-px bg-[color:rgba(255,255,255,0.35)]" style={{ top: `${(k * 100) / 3}%` }} />)}
          <div className="absolute left-1/2 top-1/2 w-5 h-5 -translate-x-1/2 -translate-y-1/2"><div className="absolute left-1/2 inset-y-0 w-px bg-[color:rgba(129,140,248,0.9)]" /><div className="absolute top-1/2 inset-x-0 h-px bg-[color:rgba(129,140,248,0.9)]" /></div>
        </div>}
        {!out && !p.clips.length && !p.texts.length && <div className="absolute inset-0 grid place-items-center text-sm text-slate-500 p-6 text-center">{say('Import a video, then double-click it or drag it to the timeline.', 'Open Media, import a video, then tap + on it.')}</div>}
      </div>
      {vw && !out && size.w > 0 && <ViewOver p={p} media={media} t={t} playing={playing} sel={sel} vw={vw} W={size.w} H={size.h} setP={setP} commit={commit} />}
      </div>
      {!out && !second && p.audio.map((a) => <audio key={a.id} ref={(el) => { auds.current[a.id] = el }} src={soundUrl(a.media, a.denoise, a.voice)} preload="auto" />)}
    </div>
  )
}

// ── inspector ────────────────────────────────────────────────────────────────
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
function NameGrid({ items, value, set, cats, label, search = true }: {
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
        <div className="text-[11.5px] text-[var(--nle-t3)] leading-snug">New in-between frames are made from the motion between frames (optical flow), so the slow part plays smooth instead of stepping. Works on up to 20 seconds of the clip. Your file is not changed.</div>
      </>}
    </Section> : <>
    {mode === 'normal' ? <Section title="Constant speed">
      {c.ramp ? <div className="text-[12px] text-[var(--nle-t2)]">This clip has curve speed. Set the curve to None to use a constant speed.</div> : <>
        <Slider label="Speed" value={c.speed} def={1} min={0.25} max={4} step={0.05} fmt={(v) => `${v.toFixed(2)}×`} onChange={(v) => set(v)} onCommit={done} />
        <div className="grid grid-cols-5 gap-1">{[0.5, 1, 1.5, 2, 3].map((v) => (
          <button key={v} className="nle-chip" aria-pressed={c.speed === v} onClick={() => set(v, true)}>{v}×</button>))}</div>
        <div className="text-[11.5px] text-[var(--nle-t3)] tc">{fmt(clipLen(c))} on the timeline</div>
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
        <div className="text-[11.5px] text-[var(--nle-t3)] leading-snug">Makes a speed-ramped copy (your file is not changed). The line shows speed over the clip: above the middle is faster.</div>
      </>}
    </Section>}</>}
  </>
}

/** LUT import and choice for one clip. The look is baked into a copy on this PC, so the preview matches the export. */
function LutBox({ lut, keyed, set }: { lut?: Lut; keyed: boolean; set: (l: Lut | undefined) => void }) {
  const [list, setList] = useState<{ id: string; name: string; size: number }[]>([])
  const [busy, setBusy] = useState(false)
  const conn = useStore((s) => s.conn)
  const load = () => api('/api/video/studio/luts').then((r: any) => setList(r.luts || [])).catch(() => {})
  useEffect(() => { load() }, [])
  const add = async (f?: File) => {
    if (!f || !conn) return
    setBusy(true)
    try {
      if (phoneOnly()) { const { lut: l } = await (await import('./phoneStudioApi')).addLut(f); setList((x) => [...x, l]); set({ id: l.id, amt: 1 }); toast(`LUT “${l.name}” added`); setBusy(false); return }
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
    {keyed ? <div className="text-[11.5px] text-[var(--nle-t3)]">Turn off Chroma key to use a LUT on this clip.</div> : <>
      <div className="flex gap-1.5">
        <select className="field !h-8 flex-1 min-w-0" aria-label="LUT" value={lut?.id || ''} onChange={(e) => set(e.target.value ? { id: e.target.value, amt: lut?.amt ?? 1 } : undefined)}>
          <option value="">None</option>{list.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        <label className={`hud-btn !h-8 cursor-pointer ${busy ? 'opacity-50 pointer-events-none' : ''}`} title="Import a .cube LUT file"><Plus size={13} />Import
          <input type="file" accept=".cube" className="hidden" onChange={(e) => { add(e.target.files?.[0]); e.target.value = '' }} /></label>
      </div>
      {lut && <div className="grid grid-cols-4 gap-1">{[0.25, 0.5, 0.75, 1].map((a) => (
        <button key={a} className="nle-chip !h-8" aria-pressed={lut.amt === a} onClick={() => set({ ...lut, amt: a })}>{a * 100}%</button>))}</div>}
      {cur && <button className="text-[11px] text-[var(--nle-t3)] hover:text-rose-300 self-start" onClick={() => del(cur.id)}>Remove “{cur.name}” from my LUTs</button>}
      <div className="text-[11px] text-[var(--nle-t3)] leading-snug">{lut ? phoneOnly() ? 'Your file is not changed. Color settings below still apply on top.' : `Baked into a copy on ${here()} (your file is not changed); a long clip takes a moment. Color settings below still apply on top.` : 'Use a 3D .cube color table from any camera or grading app.'}</div>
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
const ATTR_GROUPS: [string, (keyof Clip)[]][] = [['Color & filter', ['look', 'lut']], ['Effects', ['efx']], ['Mask', ['mk']], ['Animation', ['ca', 'motion', 'kf']],
  ['Transform', ['tf', 'fit', 'bgblur', 'fx', 'fy']], ['Audio', ['volume', 'denoise', 'voice', 'fadeIn', 'fadeOut']], ['Speed', ['speed']]]
type MenuItem = '-' | { label: string; kbd?: string; run?: () => void; dis?: boolean; on?: boolean; sub?: MenuItem[] }
/** Right-click menu: keyboard navigable, closes on outside click or Escape, stays inside the window. */
function CtxMenu({ x, y, items, close }: { x: number; y: number; items: MenuItem[]; close: () => void }) {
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
function ClipAnim({ c, local, sc, children }: { c?: Clip; local: number; sc: number; children: React.ReactNode }) {
  if (!c?.ca || !(c.ca.in || c.ca.out || c.ca.loop)) return <>{children}</>
  const st = motionStyle(clipMo(c), local, clipLen(c), sc)
  return <div className="absolute inset-0" style={{ ...st.outer, transformOrigin: '50% 50%' }}><div className="absolute inset-0" style={{ ...st.inner, transformOrigin: '50% 50%' }}>{children}</div></div>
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
      <div className="text-[11.5px] text-[var(--nle-t3)]">Fill</div>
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
      {x.dz && <><label className="flex items-center gap-2 text-[11.5px] text-[var(--nle-t2)]">Big word
        <input className="flex-1 min-w-0 h-7 px-2 rounded bg-[var(--nle-card)] border border-[var(--nle-line)] text-[12px]" aria-label="Big word" placeholder="Chosen by itself" defaultValue={x.big || ''} key={x.id + (x.big || '')}
          onBlur={(e) => { if (e.target.value !== (x.big || '')) set({ big: e.target.value.trim() || undefined }, true) }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} /></label>
        <div className="text-[11.5px] text-[var(--nle-t3)]">Accent color</div>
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
  ['r', 'Rotate', -180, 180, 0, 1, '°'], ['op', 'Opacity', 0, 1, 1, 100, '%'],
]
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
function KfGraph({ kf, tf, len, local, set, done }: { kf: KF; tf: TF; len: number; local: number; set: (kf: KF, now?: boolean) => void; done: () => void }) {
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
  const cur = kfAt(pts, local, tf[k] as number)
  return <div className="space-y-2" onKeyDown={(e) => { if ((e.key === 'Delete' || e.key === 'Backspace') && pick >= 0) { e.preventDefault(); e.stopPropagation(); put(pts.filter((_, j) => j !== pick), true); setPick(-1) } }}>
    <div className="flex flex-wrap gap-1">{KP_INFO.map(([q, l]) => (
      <button key={q} className="nle-chip !h-6 !px-2 !text-[11px]" aria-pressed={k === q} onClick={() => { setK(q); setPick(-1) }}>
        {l}{kf[q] ? <span className="ml-1 text-[var(--nle-acc-hi)]">◆{kf[q]!.length}</span> : null}</button>))}</div>
    <svg ref={svg} viewBox={`0 0 ${W} ${H}`} tabIndex={0} role="application" aria-label={`${label} keyframes graph`} className="nle-graph"
      onDoubleClick={(e) => { const [t] = at(e); const v = pts.length ? kfAt(pts, t, def) : (tf[k] as number); const next = [...pts, [t, v] as KPt].sort((a, b) => a[0] - b[0]); put(next, true); setPick(next.findIndex((q) => q[0] === t)) }}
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

function Inspector({ p, media, sel, setP, commit, onSplit, onDelete, onDuplicate, tab, setTab, t, vsub, setVsub, busy, onStab, onAuto, onCut, onRamp, onRenest, onAngle, onTrack, bare, simple }: {
  simple?: boolean; bare?: boolean; onRenest?: (c: Clip) => void; onAngle?: (b: number) => void; onTrack?: (kind: 'text' | 'overlay', id: string, face: boolean) => void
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
    const val = (k: KP) => kfAt(kf[k], local, tf[k])
    // a keyframed property changes its keyframe at the playhead (or adds one); others change the clip's value
    const setV = (k: KP, v: number, now = false) => {
      const pts = kf[k]
      if (!pts) return setTf({ [k]: v } as Partial<TF>, now)
      const i = near(pts)
      const next = i >= 0 ? pts.map((q, j) => (j === i ? [q[0], v, ...q.slice(2)] as KPt : q)) : [...pts, [local, v] as KPt].sort((m, n) => m[0] - n[0])
      upd('clips', c.id, { kf: { ...kf, [k]: next } }, now)
    }
    const toggleKf = (k: KP) => {
      const pts = kf[k], v = val(k), i = near(pts)
      if (pts && i >= 0) {
        const rest = pts.filter((_, j) => j !== i), nk: KF = { ...kf }
        if (rest.length) nk[k] = rest; else delete nk[k]
        return upd('clips', c.id, { kf: nk, tf: { ...tf, [k]: v } }, true)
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
            onClick={() => upd('clips', c.id, { tf: { ...tf, s: 1, x: 0, y: 0, r: 0, fh: false, fv: false }, kf: kf.op ? { op: kf.op } : {} }, true)}>Reset</button>
        </div>
      </div>
      <div className="grid grid-cols-[66px_1fr] items-center gap-2"><span className="text-[12px] text-[var(--nle-t2)]">Fit</span>
        <div className="flex gap-1">{(['cover', 'contain'] as const).map((f) => (
          <button key={f} onClick={() => upd('clips', c.id, { fit: f }, true)} className="nle-chip flex-1" aria-pressed={c.fit === f}>{f === 'cover' ? 'Fill frame' : 'Whole picture'}</button>))}</div>
      </div>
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
        <KfGraph kf={kf} tf={tf} len={len} local={local} set={(k2, now) => upd('clips', c.id, { kf: k2 }, now)} done={done} />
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
      track={<TrackBox on={!!x.path} busy={!!busy} onTrack={(face) => onTrack?.('text', x.id, face)} onClear={() => upd('texts', x.id, { path: undefined }, true)} />}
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

// ── timeline ─────────────────────────────────────────────────────────────────
/** Extra timeline height goes to the video and audio lanes. */
const laneH = (k: Lane, base: number, height: number) => base + Math.max(0, height - 262) * (k === 'V' ? 0.6 : k === 'A' ? 0.4 : 0)
/** Every marker: go there, rename, recolor, add a note, delete; copy them as YouTube chapters. */
/** Motion tracking buttons for a text or overlay. */
function TrackBox({ on, busy, onTrack, onClear }: { on: boolean; busy: boolean; onTrack: (face: boolean) => void; onClear: () => void }) {
  return <div className="space-y-1.5">
    <div className="grid grid-cols-2 gap-1.5">
      <button className="btn !h-8 text-[12px] justify-center" disabled={busy} onClick={() => onTrack(false)} title="Follow what is under it now"><Crosshair size={13} />Follow object</button>
      <button className="btn !h-8 text-[12px] justify-center" disabled={busy} onClick={() => onTrack(true)} title="Follow the face nearest to it"><Smile size={13} />Follow face</button>
    </div>
    {on && <button className="hud-btn !h-7 w-full justify-center !text-[12px]" disabled={busy} onClick={onClear}><X size={12} />Stop following</button>}
    <div className="text-[11px] text-[var(--nle-t3)] leading-snug">Put it on the thing to follow (or near the face) at its first frame, then {say('press', 'tap')}. It keeps the same place relative to it while it shows.</div>
  </div>
}

function MarkerList({ at, p, t, commit, seek, close, onAdd }: {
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
              <button className="nle-chip !h-6 !px-1.5 !text-[10.5px]" aria-pressed={!!m.dur} title={m.dur ? 'Remove the length' : 'Give the marker a length: up to the playhead, or 5 seconds'} onClick={() => set(m.id, { dur: m.dur ? undefined : +(t > m.t + 0.1 ? t - m.t : 5).toFixed(3) })}>{m.dur ? m.dur.toFixed(1) + ' s' : 'Length'}</button>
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
function Timeline({ p, media, t, zoom, sel, setSel, seek, setP, commit, marks = [], tool, flags, setFlags, snap, onRazor, zoomBy, onDrop, height = 262, onMenu, onMark, playing = false, ids, onPick, onBox, vw = VW0 }: {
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
  const dim = (lane: Lane, row = 0) => (rowFlags(flags, lane, row).hide ? 'opacity-40' : '')
  const [naming, setNaming] = useState('')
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
  const place = (k: Lane, r: number) => { let y = 28; for (const [a, b] of rowsList) { const h = rowH(a, b); if (a === k && b === r) return [y + 4, y + 4 + h]; y += h + 4 } return [28, 28] }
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
          return (
            <div key={id} className={`nle-track !gap-0.5 ${k === 'V' ? 'is-main' : ''}`} data-kind={k} style={{ height: rowH(k, r), marginTop: 4, ...(f.color ? { '--trk': f.color } as React.CSSProperties : {}) }} title={`${kind} track ${id}${f.name ? ': ' + f.name : ''}`}>
              {k !== 'V' ? <button className="nle-icon !w-4 !h-4 shrink-0" aria-label={f.collapse ? `Expand ${label}` : `Collapse ${label}`} aria-expanded={!f.collapse} onClick={() => flip(k, r, 'collapse')}>
                <ChevronRight size={11} className={f.collapse ? '' : 'rotate-90'} /></button> : <Film size={12} className="w-4 shrink-0 text-[var(--k-v)]" aria-label="Main video" />}
              {naming === id
                ? <input autoFocus className="field !h-5 !px-1 !text-[11px] w-[52px] shrink-0" aria-label={`Name of track ${id}`} maxLength={24} defaultValue={f.name}
                    onBlur={(e) => { setNaming(''); if (e.target.value.trim() !== f.name) setFlags(setRowFlags(flags, k, r, { name: e.target.value.trim() })) }}
                    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setNaming('') }} />
                : <button className="nle-tname" title={`${label}: double-click to rename`} onDoubleClick={() => setNaming(id)}>{label}</button>}
              <button className="nle-tcol" aria-label={`Color of ${label}`} title="Track color (click for the next one)" data-set={!!f.color || undefined}
                onClick={() => { const cs = ['', ...MARK_COLORS.map((c) => c[0])]; setFlags(setRowFlags(flags, k, r, { color: cs[(cs.indexOf(f.color) + 1) % cs.length] })) }} />
              {!f.collapse && <>
                <button className="nle-icon !w-5 !h-5 shrink-0" aria-pressed={f.lock} title={f.lock ? `Unlock ${label}` : `Lock ${label} (no edits)`} onClick={() => flip(k, r, 'lock')}>{f.lock ? <Lock size={12} /> : <Unlock size={12} />}</button>
                {k !== 'T' && <button className="nle-icon !w-5 !h-5 shrink-0" aria-pressed={f.mute} title={f.mute ? `Unmute ${label}` : `Mute ${label} (preview and export)`} onClick={() => flip(k, r, 'mute')}>{f.mute ? <VolumeX size={12} /> : <Volume2 size={12} />}</button>}
                {k !== 'A' && <button className="nle-icon !w-5 !h-5 shrink-0" aria-pressed={f.hide} title={f.hide ? `Show ${label}` : `Hide ${label} (preview and export)`} onClick={() => flip(k, r, 'hide')}>{f.hide ? <EyeOff size={12} /> : <Eye size={12} />}</button>}
              </>}
            </div>
          )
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
              <span key={s} className="absolute bottom-0 h-3 border-l border-[color:rgba(255,255,255,0.2)] text-[10px] tc text-[var(--nle-t3)] pointer-events-none" style={{ left: 8 + s * zoom }}>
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
          <div key={r} data-row={`T:${r}`} className={`nle-lane ${dim('T', r)} ${spare('T', r) ? 'is-spare' : ''}`} style={{ height: rowH('T', r) }} {...laneProps('T')}>
            {p.texts.filter((x) => rowOf(x) === r).map((x) => (
              <div key={x.id} data-id={x.id} className={`absolute top-0.5 bottom-0.5 nle-item is-text ${ring(x.id)} ${x.off ? 'is-off' : ''}`}
                style={{ left: 8 + x.start * zoom, width: Math.max(6, x.dur * zoom), ...tint('T', r) }}
                onPointerDown={(e) => dragging(e, { kind: 'text', id: x.id }, (b, dt, _x, py) => mapT(b, x.id, (y) => ({ ...y, start: moved(x.start, x.dur, dt), row: rowTo('T', py, r) })), true)}>
                <Handle side="l" on={(e) => dragging(e, { kind: 'text', id: x.id }, (b, dt) => mapT(b, x.id, (y) => {
                  const s = Math.max(0, Math.min(x.start + x.dur - 0.2, snapTo(x.start + dt, [x.start]))); return { ...y, ...headBy(x, s - x.start), start: s, dur: x.start + x.dur - s }
                }))} />
                {x.cap ? <Captions size={12} className="nle-item-ic" /> : <Type size={12} className="nle-item-ic" />}<span className="truncate">{x.text}</span>{mark(x)}
                <Handle side="r" on={(e) => dragging(e, { kind: 'text', id: x.id }, (b, dt) => mapT(b, x.id, (y) => ({ ...y, dur: Math.max(0.2, snapTo(x.start + x.dur + dt, [x.start + x.dur]) - x.start) })))} />
              </div>
            ))}
          </div>))}
          {/* overlay tracks (highest on top), with adjustment layers */}
          {rowsList.filter(([k]) => k === 'O').map(([, r]) => (
          <div key={r} data-row={`O:${r}`} className={`nle-lane ${dim('O', r)} ${spare('O', r) ? 'is-spare' : ''}`} style={{ height: rowH('O', r) }} {...laneProps('O')}>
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
                  {o.key ? <Scissors size={12} className="nle-item-ic" /> : <Layers size={12} className="nle-item-ic" />}<span className="truncate">{m?.name}</span>{mark(o)}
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
          </div>))}
          {/* main video lane */}
          <div data-row="V:0" className={`nle-lane is-main ${dim('V')}`} style={{ height: rowH('V', 0) }} {...laneProps('V')}>
            {p.clips.map((c, i) => {
              const m = media[c.media]
              const fx = !!(c.look?.preset || (c.motion && c.motion !== 'none') || Object.values(c.look?.adjust || {}).some(Boolean) || Object.values(c.look?.effects || {}).some(Boolean))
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
                  <div className="nle-vclip-h">{isGap(c) ? 'Gap' : <>{fx ? 'fx · ' : ''}{c.speed !== 1 ? `${c.speed}× · ` : ''}{m?.name}</>}</div>{mark(c)}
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
          </div>
          {/* sound tracks */}
          {rowsList.filter(([k]) => k === 'A').map(([, r]) => (
          <div key={r} data-row={`A:${r}`} className={`nle-lane ${rowFlags(flags, 'A', r).mute ? 'opacity-50' : ''} ${spare('A', r) ? 'is-spare' : ''}`} style={{ height: rowH('A', r) }} {...laneProps('A')}>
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
  ), [p, media, zoom, sel, flags, snap, tool, height, roomW, marks.join(','), naming, playing ? -1 : t, ids, vw, band])  // eslint-disable-line react-hooks/exhaustive-deps
  return view
}
