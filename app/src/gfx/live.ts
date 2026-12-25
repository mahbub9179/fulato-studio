/** The picture engine for the live preview: loaded only when a project uses nodes, so a simple edit stays light. */
import { api, isStandaloneConn, mediaUrl, useStore } from '../api'
import { onFont } from '../fonts'
import { newFonts } from './draw2d'
import { Grader, LUT_TABLES, gradeOf, readCube, type Grade } from '../grade'
import { engine, type Env, type Src, type Step } from './engine'
import type { GNode } from './graph'
import { lookStep, usedMedia } from './steps'
import { setSpec, specAt, specReady } from './spec'

type Kind = 'video' | 'audio' | 'image'
type Held = { el: HTMLVideoElement | HTMLImageElement; mid: string; used: number }
const held = new Map<string, Held>()
/** things that changed outside React (a video frame arrived, a LUT loaded): every canvas draws again for a moment */
let poke = 0
export const touch = (ms = 400) => { poke = Math.max(poke, performance.now() + ms) }
export const poked = () => performance.now() < poke
onFont(() => { newFonts(); touch(800) })

function mediaEl(key: string, mid: string, kind: Kind, url: string): Held['el'] {
  let h = held.get(key)
  if (!h || h.mid !== mid) {
    if (h && h.el instanceof HTMLVideoElement) h.el.removeAttribute('src')
    let el: Held['el']
    if (kind === 'image') { el = new Image(); el.decoding = 'async' } else { el = document.createElement('video'); el.muted = true; el.playsInline = true; el.preload = 'auto'; el.addEventListener('seeked', () => touch()); el.addEventListener('loadeddata', () => touch()) }
    el.onload = () => touch(); el.src = url
    h = { el, mid, used: 0 }; held.set(key, h)
  }
  h.used = performance.now(); return h.el
}
setInterval(() => { const now = performance.now(); held.forEach((h, k) => { if (now - h.used > 15000) { if (h.el instanceof HTMLVideoElement) { h.el.pause(); h.el.removeAttribute('src'); h.el.load() } held.delete(k) } }) }, 8000)

const cubes = new Map<string, { n: number; px: Uint8Array } | null>(), coming = new Set<Promise<unknown>>()
/** Waits for the LUTs that were asked for a moment ago; false when there were none. */
export const cubesHere = async () => { if (!coming.size) return false; await Promise.race([Promise.all(coming), new Promise((r) => setTimeout(r, 3000))]); return true }
/** A LUT's table by id: from the phone's own store, or fetched once from the PC. */
export function cubeOf(id: string) {
  const t = LUT_TABLES.get(id) as any; if (t) return t
  if (!cubes.has(id)) {
    cubes.set(id, null)
    if (!isStandaloneConn(useStore.getState().conn as any)) { const w: Promise<unknown> = fetch(mediaUrl(`/api/video/studio/luts/${id}/cube`)).then((r) => (r.ok ? r.text() : Promise.reject())).then((x) => { cubes.set(id, readCube(x)); touch() }).catch(() => { setTimeout(() => cubes.delete(id), 5000) }).finally(() => coming.delete(w)); coming.add(w) }
  }
  return cubes.get(id) || undefined
}
export const forgetCube = (id: string) => { cubes.delete(id); touch() }

let scene: Env['scene'], asked = false
const sceneHook: NonNullable<Env['scene']> = (...a) => {
  if (scene) return scene(...a)
  if (!asked) { asked = true; import('./scene3d').then((m) => { m.setFiles((id) => mediaUrl(`/api/video/studio/shelf/model/${id}`)); m.whenLoaded(() => touch(800)); scene = m.drawScene; touch() }).catch(() => { asked = false }) }
  return null
}

/** The pitches of a sound: asked from the PC once. A phone on its own puts them there itself (see Creator, Audio bars). */
const askedSpec = new Set<string>()
export const specLive = (m: string, t: number) => {
  if (!specReady(m) && !askedSpec.has(m)) { askedSpec.add(m); if (!isStandaloneConn(useStore.getState().conn as any)) api('/api/video/studio/kit/spec', { method: 'POST', body: JSON.stringify({ media: m }) }).then((d: any) => { setSpec(m, d); touch(800) }).catch(() => setTimeout(() => askedSpec.delete(m), 8000)); else specMaker.f?.(m) }
  return specAt(m, t)
}
export const specMaker: { f?: (m: string) => void } = {}

export type LiveOpts = {
  look?: Grade; steps: Step[]; share?: Record<string, Partial<GNode>>; t: number; fps: number; dur: number; fit: 'cover' | 'contain' | 'stretch'; fx: number; fy: number
  playing: boolean; key?: string; keyStrength?: number; lut?: { id: string; amt: number }; /** a LUT that the studio puts into the file itself, before look and nodes: single pictures have to do it themselves */ under?: { id: string; amt: number }; split?: number
  view?: Env['view']; /** the clip, and whether it was marked for the frame cache */ id?: string; keep?: boolean; audio?: (t: number) => number; kind: (mid: string) => Kind; url: (mid: string) => string
}
let grader: Grader | null = null
/** False when a picture or video that a node uses was not there yet in the last drawing. */
export let whole = true
/** Draws one picture with its look and its graphs; false when it could not (not loaded yet). */
export function drawLive(cv: HTMLCanvasElement, src: Src, o: LiveOpts): boolean {
  const e = engine(); if (!e) return false
  let s: Src = src, fit = o.fit
  const look = gradeOf(o.look)
  if (look || o.key || o.lut) {
    if (!grader || grader.lost) grader = new Grader(document.createElement('canvas'))
    const g = grader.canvas; if (g.width !== cv.width || g.height !== cv.height) { g.width = cv.width; g.height = cv.height }
    if (!grader.draw(src as any, look || {}, { fit, fx: o.fx, fy: o.fy, seed: Math.floor(o.t * 24) % 997, key: o.key || '', keyStrength: o.keyStrength ?? 0.15, lut: o.lut })) return false
    s = g; fit = 'stretch'
  }
  let steps = [...lookStep(o.look, o.t, o.dur), ...o.steps]
  // looking at one node: what works after its graph is left out
  if (o.view) { const i = steps.findIndex((x) => x.g.n.some((n) => n.id === o.view!.id)); if (i >= 0) steps = steps.slice(0, i + 1) }
  const at = new Map<string, HTMLVideoElement | HTMLImageElement>(); whole = true
  for (const u of usedMedia(steps, o.share)) {
    const el = mediaEl(u.id, u.m, o.kind(u.m), o.url(u.m)); at.set(u.id, el); if (el instanceof HTMLVideoElement ? el.readyState < 2 || el.seeking : !el.complete) whole = false
    if (el instanceof HTMLVideoElement && el.readyState >= 1) {
      const want = Math.min(Math.max(0, el.duration - 0.04), u.at)
      if (Math.abs(el.currentTime - want) > (o.playing ? 0.25 : 0.03)) el.currentTime = want
      if (o.playing && el.paused) el.play().catch(() => {}); else if (!o.playing && !el.paused) el.pause()
    }
  }
  const env: Env = {
    t: o.t, dur: o.dur, fps: o.fps, share: o.share, view: o.view, audio: o.audio, spec: specLive, scene: sceneHook, lut: cubeOf,
    media: (_, n) => { const el = at.get(n.id); return !el ? null : el instanceof HTMLVideoElement ? (el.readyState >= 2 ? el : null) : el.complete && el.naturalWidth ? el : null },
  }
  const ok = e.draw(cv, s, steps, env, { fit, fx: o.fx, fy: o.fy })
  if (e.error) { console.warn('Effects:', e.error); e.error = '' }
  if (ok && o.split) {  // before / after: the untouched picture on the right
    const g = cv.getContext('2d')!, w = cv.width, h = cv.height, sw = (src as any).videoWidth || (src as any).naturalWidth || (src as any).width, sh = (src as any).videoHeight || (src as any).naturalHeight || (src as any).height
    const k = (o.fit === 'contain' ? Math.min : Math.max)(w / sw, h / sh)
    g.save(); g.beginPath(); g.rect(w * o.split, 0, w, h); g.clip(); g.clearRect(0, 0, w, h); if (o.fit === 'stretch') g.drawImage(src as any, 0, 0, w, h); else g.drawImage(src as any, (w - sw * k) * o.fx, (h - sh * k) * o.fy, sw * k, sh * k); g.restore()
  }
  return ok
}
/** Waits (a second at most) until the other videos a picture uses show the asked frame; true when there were any to wait for. */
export async function settled(o: LiveOpts): Promise<boolean> {
  const l = usedMedia(o.steps, o.share).map((u) => mediaEl(u.id, u.m, o.kind(u.m), o.url(u.m))), end = performance.now() + 1200, busy = () => l.some((e) => (e instanceof HTMLVideoElement ? e.seeking || e.readyState < 2 : !e.complete))
  const lut = await cubesHere(); if (!l.length) return lut
  do await new Promise((r) => setTimeout(r, 30)); while (busy() && performance.now() < end)
  return true
}
export const redraw = () => touch()
/** Turns a chain of color nodes into a table (for "Save as LUT"). */
export const lutTable = (steps: Step[], n: number, env: Env) => engine()?.table(steps.map((x) => x.g), n, env) || null
