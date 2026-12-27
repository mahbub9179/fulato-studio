/** The viewer: the film drawn as the export draws it, and everything that can be moved in it with the mouse. */
import { working } from './tracks'
import { Loader2 } from 'lucide-react'
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { api, mediaUrl } from '../api'
import { fontCss } from '../fonts'
import { Designed, DESIGNS } from '../textkit/Designed'
import { Scan } from '../Working'
import { Grip, pickLayer } from '../studio/Grip'
import { LiveScene, setMark, useMark } from '../studio/scenes'
import { Grader, gradeOf, type Grade } from '../grade'
import { alive as gfxAlive, type Graph } from '../gfx/graph'
import { useView } from '../studio/view'
import { deskPlug, deskTime } from '../sound/live'
import { drawn, stepsAt, touched } from '../gfx/steps'
import { GfxCanvas } from '../studio/GfxCanvas'
import { Again } from '../gfx/again'
import { firstPic } from '../studio/viewer'
import { regPic } from '../studio/frame'
import type { LiveOpts } from '../gfx/live'
import ViewOver from '../studio/menu/ViewOver'
import { tr } from '../studio/menu/i18n'
import type { Vw } from '../studio/menu/menus'
import {
  type Look, type Clip, type Ovl, type Txt, duckAt, goTo, type Media, type Project, type Sel, adjCss, tfOf, tfCss, posAt, shiftItem, TRANS_FX, lookCss,
  FPS, clipLen, seenAt, type Flags, rowOf, rowFlags, FLAGS0, easeOf, easeIO, io4,
} from './model'
import { phoneOnly, say, pic, soundUrl, keyedUrl, live } from './files'
import { starts, total } from './times'
import { meter, wires, liveVoice, loudAt } from './sound'
import {
  cssOf, tfxFill, tfxLetter, tfxShadow, cssStyle, REST, push, stateCss, motionStyle, keyStyle, EfxLayers, graphemes, arcLayout, WORD_MOVES, ovlStyle, ClipAnim,
} from './motion'
import type { Peek } from './library'

const ease3 = (k: number) => 1 - Math.pow(1 - k, 3)
// power3.inOut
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
export const vignette = (l?: Look) => {
  const v = l?.details?.vignette || 0
  return v > 0 ? <div className="absolute inset-0 pointer-events-none" style={{ background: `radial-gradient(ellipse at center, transparent 45%, rgba(0,0,0,${Math.min(0.9, v * 0.85)}) 100%)` }} /> : null
}
/** How the picture engine draws a clip or an overlay on the viewer. */
export const clipOpts = (proj: Project, media: Record<string, Media>, c: Clip, start: number, t: number, playing: boolean): LiveOpts => {
  const ph = phoneOnly()
  return { look: c.look, steps: stepsAt(proj, c, start, clipLen(c), t, total(proj)), share: proj.gshare, t, dur: clipLen(c), fps: proj.fps || FPS, fit: c.fit === 'fill' ? 'stretch' : c.fit, ...seenAt(c, t - start), playing,
    key: ph ? tfOf(c).key : '', keyStrength: tfOf(c).keyStrength, lut: ph && c.lut?.id ? c.lut : undefined, under: !ph && c.lut?.id ? c.lut : undefined, audio: (x) => loudAt(proj, media, x), kind: (id) => media[id]?.kind || 'image', url: pic, id: c.id, keep: !!(c as any).rc }
}
/** Overlays with nodes or any look are drawn by the picture engine, as in the export. */
export const ovlDrawn = (o: { gfx?: Graph; look?: Grade }) => gfxAlive(o.gfx) || drawn(o.look) || !!gradeOf(o.look)
export const ovlOpts = (proj: Project, media: Record<string, Media>, o: Ovl, t: number, playing: boolean): LiveOpts => ({
  look: o.look, steps: gfxAlive(o.gfx) ? [{ g: o.gfx!, t: t - o.start, dur: o.dur, gone: o.lt }] : [], share: proj.gshare, t, dur: o.dur, fps: proj.fps || FPS, fit: 'stretch', fx: 0.5, fy: 0.5, playing,
  key: phoneOnly() ? o.key || '' : '', keyStrength: o.keyStrength, audio: (x) => loudAt(proj, media, x), kind: (id) => media[id]?.kind || 'image', url: pic })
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
  const seen = c ? seenAt(c, t - start) : { fx: 0.5, fy: 0.5 }, live = useRef({ g, c, split, pkey, plut, seen }); live.current = { g, c, split, pkey, plut, seen }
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
        try { grader = grader || new Grader(canvas); grader.draw(el, L.g, { fit: L.c.fit === 'fill' ? 'stretch' : L.c.fit, ...L.seen, split: L.split, seed: Math.floor(performance.now() / 42) % 997, key: L.pkey, keyStrength: tfOf(L.c).keyStrength, lut: L.plut }) }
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
  const op = `${seen.fx * 100}% ${seen.fy * 100}%`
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
        <span className="absolute top-2 right-2 text-[11px] font-semibold px-1.5 py-0.5 rounded bg-black/70 text-white whitespace-nowrap">Before</span>
        <span className="absolute top-2 left-2 text-[11px] font-semibold px-1.5 py-0.5 rounded bg-black/70 text-white whitespace-nowrap">After</span>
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
/** Stands for the clip or overlay picture; the exporter draws the exact video frame here. */
const Hole = (a: { x: string; blur?: number; className?: string; style: React.CSSProperties }) => <div data-x={a.x} data-blur={a.blur} className={a.className} style={a.style} />
function OutClip({ c, m, start, t, sc, style, z, aspect, proj }: { proj: Project; c: Clip; m: Media; start: number; t: number; sc: number; style: React.CSSProperties; z: number; aspect: number }) {
  const u = Math.max(0, Math.min(1, (t - start) / clipLen(c))), nodes = touched(proj, c, start, clipLen(c)), g = nodes || !!(gradeOf(c.look) || tfOf(c).key)
  const seen = seenAt(c, t - start), op = `${seen.fx * 100}% ${seen.fy * 100}%`, full = 'absolute inset-0 w-full h-full'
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
      <div style={keyStyle(o, t - o.start, W, H)}><div style={ovlStyle(o, t, sc)}>
        <Hole x={'ovl:' + o.id} className="block w-full" style={{ aspectRatio: `${m.w || 1} / ${m.h || 1}`, borderRadius: o.round ? 24 * sc : 0, objectFit: 'cover' }} />
      </div></div>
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
      <div style={keyStyle(o, t - o.start, W, H)}><div style={ovlStyle(o, t, sc)}>
        {m?.kind === 'video'
          ? <video ref={v} key={src} src={src} playsInline preload="auto" className="block w-full h-auto" style={{ borderRadius: r, opacity: nodes ? 0 : 1 }} />
          : <img ref={im} src={src} alt="" draggable={false} className="block w-full h-auto" style={{ borderRadius: r, opacity: nodes ? 0 : 1 }} />}
        <LiveScene mid={o.media} at={o.in + Math.max(0, t - o.start)} on={show} over />
        {nodes && <GfxCanvas on={show} css={lookCss(o.look, sc)} style={{ borderRadius: r }} src={() => (m?.kind === 'video' ? v.current : im.current)} opts={{ ...ovlOpts(proj, media, o, t, playing && show), view: view.node?.pic === o.id && view.node.m !== 'out' ? view.node : undefined }} />}
        {!!view.tool && show && (view.node ? view.node.pic === o.id : view.tool === 'pick') && <svg data-pic={o.id} aria-hidden className="absolute inset-0 w-full h-full pointer-events-none" />}
        {o.key && phoneOnly() && <KeyedView color={o.key} strength={o.keyStrength} on={show} r={r} />}
      </div></div>
      {o.key && !phoneOnly() && key !== `${o.key}|${o.keyStrength}` && <span className="absolute -top-5 left-0 text-[11px] text-violet-200 bg-black/70 rounded px-1 whitespace-nowrap">removing background…</span>}
    </div>
  )
}
export function Stage({ p, media, t, playing, sel, setSel, setP, commit, scan, grid, pz, flags: switches, vw, compare, peek, out, second, tight }: {
  out?: { w: number; h: number }; second?: boolean; tight?: boolean
  p: Project; media: Record<string, Media>; t: number; playing: boolean; sel: Sel; setSel: (s: Sel) => void
  setP: (p: Project) => void; commit: (p: Project, before?: Project) => void; scan?: string; grid?: boolean; pz: 'fit' | number; flags: Flags; vw?: Vw; compare?: boolean; peek?: Peek
}) {
  const flags = working(p, switches)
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
  const sc = size.w / p.w, held = !!useMark() && !out && !second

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
    e.stopPropagation(); setMark(null); setSel({ kind, id })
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
    <div ref={box} className={`flex-1 min-w-0 min-h-0 bg-[color:#0a0b0f] scroll-thin ${pz === 'fit' ? 'overflow-hidden grid place-items-center' : 'overflow-auto ' + 'grid place-items-center p-10'}`} onPointerDown={() => { setSel(null); if (held) setMark(null) }}
      onDoubleClick={out || second ? undefined : (e) => { if (!(e.target as HTMLElement).closest('[data-txt], .gr, button')) void pickLayer(box.current!, e.clientX, e.clientY) }}>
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
            <div style={keyStyle(x, t - x.start, size.w, size.h)}>{x.dz && DESIGNS[x.dz] ? <Designed x={x} t={t - x.start} sc={sc} max={size.w * 0.9} /> : (() => { const mo = motionStyle(x, t - x.start, x.dur, sc); return (
              <div data-words style={{ ...textStyle(x), ...mo.outer }}><div style={mo.inner}>{x.anim === 'letters' || x.arc ? letters(x) : x.anim === 'words' ? words(x) : x.text}</div></div>) })()}</div>
          </div>
        ))}
        {scan && <Scan label={scan} />}
        {grid && <div className="absolute inset-0 pointer-events-none z-[890]">
          {[1, 2].map((k) => <div key={'v' + k} className="absolute inset-y-0 w-px bg-[color:rgba(255,255,255,0.35)]" style={{ left: `${(k * 100) / 3}%` }} />)}
          {[1, 2].map((k) => <div key={'h' + k} className="absolute inset-x-0 h-px bg-[color:rgba(255,255,255,0.35)]" style={{ top: `${(k * 100) / 3}%` }} />)}
          <div className="absolute left-1/2 top-1/2 w-5 h-5 -translate-x-1/2 -translate-y-1/2"><div className="absolute left-1/2 inset-y-0 w-px bg-[color:rgba(129,140,248,0.9)]" /><div className="absolute top-1/2 inset-x-0 h-px bg-[color:rgba(129,140,248,0.9)]" /></div>
        </div>}
        {!out && !p.clips.length && !p.texts.length && !p.overlays?.length && <div className="absolute inset-0 grid place-items-center text-sm text-slate-500 p-6 text-center">{say('Import a video, then double-click it or drag it to the timeline.', 'Open Media, import a video, then tap + on it.')}</div>}
      </div>
      {held && <Grip stage={box} />}
      {vw && !out && !held && size.w > 0 && <ViewOver p={p} media={media} t={t} playing={playing} sel={sel} vw={vw} W={size.w} H={size.h} setP={setP} commit={commit} />}
      </div>
      {!out && !second && p.audio.map((a) => <audio key={a.id} ref={(el) => { auds.current[a.id] = el }} src={soundUrl(a.media, a.denoise, a.voice)} preload="auto" />)}
    </div>
  )
}
