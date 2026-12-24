/**
 * The picture engine inside the PC's export page (built into fulato_studio/gfx.js by `npm run gfx`).
 * studio.py writes window.__gfxData; the renderer puts each exact video frame on the page and then awaits
 * __hf.colorGrading.waitForActiveLuts() before every picture, so that is where every canvas is drawn.
 */
import { engine, type Env, type Src, type Step } from './engine'
import type { GNode, Graph } from './graph'
import { Grader, gradeOf, readCube, type Grade } from '../grade'
import { lookStep } from './steps'
import { setSpec, specAt } from './spec'
import { newFonts } from './draw2d'

type Item = { el: string; cv: string; a: number; b: number; w: number; h: number; aud?: boolean; fit: 'cover' | 'contain' | 'stretch'; fx: number; fy: number; look?: Grade; steps: { g: Graph; t0: number; dur: number; gone?: number }[]; media: Record<string, string> }
type Data = { fps: number; share: Record<string, Partial<GNode>>; luts: Record<string, string>; items: Item[]; aud?: number[] | null; spec?: Record<string, { fps: number; n: number; v: string }>; fonts?: string[] }
declare global { interface Window { __gfxData?: Data; __gfx3d?: Env['scene']; __gfxErr?: string } }

const luts = new Map<string, ReturnType<typeof readCube>>()
let grader: Grader | null = null

/** the picture of an element right now: the injected frame of a video, or the image itself */
const now = (id: string): Src | null => {
  const f = document.getElementById(`__render_frame_${id}__`) as HTMLImageElement | HTMLCanvasElement | null
  if (f instanceof HTMLCanvasElement ? f.width : f?.naturalWidth) return f
  const e = document.getElementById(id)
  return e instanceof HTMLImageElement && e.naturalWidth ? e : e instanceof HTMLVideoElement && e.readyState >= 2 && e.videoWidth ? e : null
}
let first = true
async function draw() {
  // a canvas does not wait for a font by itself
  const d = window.__gfxData, fs = d?.fonts; if (d && fs) { d.fonts = undefined; await Promise.all(fs.flatMap((f) => ['400', '700'].map((w) => document.fonts.load(`${w} 40px "${f}"`).catch(() => {})))); newFonts() }
  await pass()
  // 3D models load on the first picture that shows them; that picture is then drawn again
  const w = window as any; if (first && w.__gfx3dReady) { first = false; for (let i = 0; i < 3; i++) await w.__gfx3dReady(); await pass() }
}
async function pass() {
  const d = window.__gfxData, e = engine()
  if (!d || !e) { if (d && !e) window.__gfxErr = 'no WebGL 2'; return }
  if (d.spec) { for (const [k, v] of Object.entries(d.spec)) setSpec(k, v); d.spec = undefined }
  const t = Number((window as any).__timelines?.main?.time?.() ?? 0)
  for (const it of d.items) {
    const cv = document.getElementById(it.cv) as HTMLCanvasElement | null
    if (!cv) continue
    // outside its time a picture is hidden: a clip with a mask must not show the last frame of the one before it
    const on = t >= it.a - 1e-4 && t < it.b - 1e-4, vis = on ? '' : 'hidden'
    if (cv.style.visibility !== vis) cv.style.visibility = vis
    if (!on) continue
    const k = Math.min(3, window.devicePixelRatio || 1), W = Math.round(it.w * k), H = Math.round(it.h * k)  // a 4K export of a 1080p project draws 4K pixels
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H }
    const ids = [it.el, ...Object.values(it.media)]
    await Promise.all(ids.map((id) => (document.getElementById(`__render_frame_${id}__`) as HTMLImageElement | null)?.decode?.().catch(() => {})))
    let src = now(it.el), fit: Item['fit'] = it.fit
    if (!src) continue
    const look = gradeOf(it.look)
    if (look) {
      grader ||= new Grader(document.createElement('canvas'))
      if (grader.canvas.width !== cv.width || grader.canvas.height !== cv.height) { grader.canvas.width = cv.width; grader.canvas.height = cv.height }
      if (grader.draw(src as HTMLImageElement, look, { fit: it.fit === 'contain' ? 'contain' : 'cover', fx: it.fx, fy: it.fy, seed: Math.floor(t * 24) % 997 })) { src = grader.canvas; fit = 'stretch' }
    }
    const steps: Step[] = [...lookStep(it.look, t - it.a, it.b - it.a), ...it.steps.filter((s) => t >= s.t0 - 1e-4 && t < s.t0 + s.dur + 1e-4).map((s) => ({ g: s.g, t: Math.max(0, t - s.t0), dur: s.dur, gone: s.gone }))]
    const env: Env = {
      t, dur: it.b - it.a, fps: d.fps, share: d.share, spec: specAt, scene: window.__gfx3d,
      audio: it.aud && d.aud ? (x) => d.aud![Math.min(d.aud!.length - 1, Math.max(0, Math.round(x * 60)))] || 0 : undefined,
      media: (_, n) => (it.media[n.id] ? now(it.media[n.id]) : null),
      lut: (id) => { if (!luts.has(id) && d.luts[id]) luts.set(id, readCube(d.luts[id])); return luts.get(id) },
    }
    e.draw(cv, src, steps, env, { fit, fx: it.fx, fy: it.fy })
    if (e.error) { window.__gfxErr = e.error; console.error('gfx', e.error) }
  }
}
/** Waits for the renderer's own color step, then draws ours. Set before or after the renderer's script: both work. */
function hook() {
  const w = window as any, wrap = (cg: any) => {
    if (!cg || cg.__gfx) return cg
    const was = cg.waitForActiveLuts
    cg.waitForActiveLuts = async (...a: unknown[]) => { await was?.apply(cg, a); await draw() }
    cg.__gfx = true; return cg
  }
  const hf = (w.__hf = w.__hf || {}); let cur = wrap(hf.colorGrading)
  Object.defineProperty(hf, 'colorGrading', { configurable: true, enumerable: true, get: () => cur, set: (v) => { cur = wrap(v) } })
}
hook()
;(window as any).__gfxDraw = draw
