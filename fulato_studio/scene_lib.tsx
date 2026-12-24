/**
 * React scenes: a component is drawn again for every frame of the video, from the frame number alone.
 * scene_build.mjs puts this file behind `import … from "fulato"`. Written for Fulato Studio; it holds no code of other video libraries.
 */
import React, { createContext, useContext, useId, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'

type Film = { width: number; height: number; fps: number; durationInFrames: number }
type Kid = { children?: React.ReactNode }
type Style = { style?: React.CSSProperties; className?: string }

const Clock = createContext(0)
const Size = createContext<Film>({ width: 1920, height: 1080, fps: 30, durationInFrames: 1 })

/** The frame that is being drawn, counted from the start of the Sequence it is asked in. */
export const useCurrentFrame = () => useContext(Clock)
export const useFrame = useCurrentFrame
/** width, height, fps and durationInFrames (of the Sequence it is asked in). */
export const useVideoConfig = () => useContext(Size)
export const useFilm = useVideoConfig

// ── numbers ───────────────────────────────────────────────────────────────────
type Ease = (u: number) => number
const bezier = (x1: number, y1: number, x2: number, y2: number): Ease => (u) => {
  if (u <= 0 || u >= 1) return u <= 0 ? 0 : 1
  const at = (a: number, b: number, s: number) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3
  let lo = 0, hi = 1
  for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (at(x1, x2, m) < u) lo = m; else hi = m }
  return at(y1, y2, (lo + hi) / 2)
}
export const Easing = {
  linear: ((u) => u) as Ease, quad: ((u) => u * u) as Ease, cubic: ((u) => u ** 3) as Ease, sin: ((u) => 1 - Math.cos(u * Math.PI / 2)) as Ease, exp: ((u) => (u <= 0 ? 0 : 2 ** (10 * u - 10))) as Ease,
  poly: (n: number): Ease => (u) => u ** n, back: (s = 1.7): Ease => (u) => u * u * ((s + 1) * u - s),
  bounce: ((u) => { const n = 7.5625, d = 2.75; return u < 1 / d ? n * u * u : u < 2 / d ? n * (u -= 1.5 / d) * u + 0.75 : u < 2.5 / d ? n * (u -= 2.25 / d) * u + 0.9375 : n * (u -= 2.625 / d) * u + 0.984375 }) as Ease,
  bezier, in: (f: Ease): Ease => f, out: (f: Ease): Ease => (u) => 1 - f(1 - u), inOut: (f: Ease): Ease => (u) => (u < 0.5 ? f(u * 2) / 2 : 1 - f(2 - u * 2) / 2),
}
type Edge = 'extend' | 'clamp' | 'wrap' | 'identity'
/** A value read off a line through points: interpolate(frame, [0, 30], [0, 1]). */
export function interpolate(v: number, from: readonly number[], to: readonly number[], o: { easing?: Ease; extrapolateLeft?: Edge; extrapolateRight?: Edge } = {}): number {
  if (from.length !== to.length || from.length < 2) throw new Error('interpolate needs two lists of the same length, two numbers or more')
  const last = from.length - 1, edge = v < from[0] ? o.extrapolateLeft : v > from[last] ? o.extrapolateRight : undefined
  if (edge === 'identity') return v
  if (edge === 'clamp') return v < from[0] ? to[0] : to[last]
  if (edge === 'wrap') { const n = from[last] - from[0]; v = ((v - from[0]) % n + n) % n + from[0] }
  let i = 1
  while (i < last && v > from[i]) i++
  const u = (v - from[i - 1]) / (from[i] - from[i - 1])
  return to[i - 1] + (to[i] - to[i - 1]) * (o.easing && u >= 0 && u <= 1 ? o.easing(u) : u)
}
const rgba = (c: string): number[] => {
  const h = /^#([0-9a-f]{3,8})$/i.exec(c)?.[1]
  if (h) { const s = h.length < 6 ? [...h].map((x) => x + x).join('') : h; return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16)).concat(s.length > 6 ? parseInt(s.slice(6, 8), 16) / 255 : 1) }
  const n = /^rgba?\(([^)]+)\)$/i.exec(c)?.[1].split(/[\s,/]+/).filter(Boolean).map(Number)
  if (!n || n.length < 3 || n.some(Number.isNaN)) throw new Error(`Colors are #hex or rgb(): ${c}`)
  return [n[0], n[1], n[2], n[3] ?? 1]
}
export function interpolateColors(v: number, from: readonly number[], colors: readonly string[]): string {
  const c = colors.map(rgba), at = (k: number) => interpolate(v, from, c.map((x) => x[k]), { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
  return `rgba(${Math.round(at(0))}, ${Math.round(at(1))}, ${Math.round(at(2))}, ${+at(3).toFixed(4)})`
}
type Spring = { frame: number; fps: number; from?: number; to?: number; delay?: number; durationInFrames?: number; config?: { damping?: number; stiffness?: number; mass?: number; overshootClamping?: boolean } }
/** A weight on a spring, let go at frame 0: the exact answer of its equation, so every frame can be drawn alone. */
export function spring({ frame, fps, from = 0, to = 1, delay = 0, durationInFrames, config = {} }: Spring): number {
  const { damping = 10, stiffness = 100, mass = 1, overshootClamping } = config
  const w = Math.sqrt(stiffness / mass), z = damping / (2 * Math.sqrt(stiffness * mass))
  const at = (t: number) => {
    if (z < 1) { const d = w * Math.sqrt(1 - z * z); return 1 - Math.exp(-z * w * t) * (Math.cos(d * t) + (z * w / d) * Math.sin(d * t)) }
    if (z === 1) return 1 - Math.exp(-w * t) * (1 + w * t)
    const q = Math.sqrt(z * z - 1), a = -w * (z - q), b = -w * (z + q)
    return 1 - (b * Math.exp(a * t) - a * Math.exp(b * t)) / (b - a)
  }
  let t = Math.max(0, frame - delay) / fps
  if (durationInFrames) { let rest = 0; for (let i = 0; i < 20 * 60; i++) if (Math.abs(1 - at(i / 60)) > 0.005) rest = i / 60; t *= rest * fps / durationInFrames }
  const v = t <= 0 ? 0 : at(t)
  return from + (to - from) * (overshootClamping ? Math.min(1, v) : v)
}
/** The same number from 0 to 1 for the same seed, in every frame. */
export function random(seed: number | string): number {
  let h = 2166136261
  for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
/** Smooth noise from -1 to 1. */
export function noise(seed: number | string, x: number, y = 0, z = 0): number {
  const f = [x, y, z].map(Math.floor), u = [x, y, z].map((v, i) => { const s = v - f[i]; return s * s * s * (s * (s * 6 - 15) + 10) })
  let sum = 0
  for (let i = 0; i < 8; i++) {
    const c = [i & 1, (i >> 1) & 1, (i >> 2) & 1]
    sum += random(`${seed}/${f[0] + c[0]}/${f[1] + c[1]}/${f[2] + c[2]}`) * c.reduce((p, on, k) => p * (on ? u[k] : 1 - u[k]), 1)
  }
  return sum * 2 - 1
}

// ── time ──────────────────────────────────────────────────────────────────────
const fill: React.CSSProperties = { position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column' }
export const AbsoluteFill = ({ style, ...p }: Kid & Style & React.HTMLAttributes<HTMLDivElement>) => <div {...p} style={{ ...fill, ...style }} />
type Seq = Kid & Style & { from?: number; durationInFrames?: number; layout?: 'absolute-fill' | 'none'; name?: string }
/** Its children start at `from` and see frame 0 there. */
export function Sequence({ from = 0, durationInFrames = Infinity, layout, children, style, className }: Seq) {
  const f = useCurrentFrame() - from, film = useVideoConfig()
  if (f < 0 || f >= durationInFrames) return null
  const inner = <Size.Provider value={{ ...film, durationInFrames: Math.min(durationInFrames, film.durationInFrames - from) }}><Clock.Provider value={f}>{children}</Clock.Provider></Size.Provider>
  return layout === 'none' ? inner : <AbsoluteFill style={style} className={className}>{inner}</AbsoluteFill>
}
/** Sequences one after another; `offset` moves one and all after it. */
export function Series({ children }: Kid) {
  let at = 0
  return <>{React.Children.toArray(children).map((c, i) => {
    if (!React.isValidElement(c)) return null
    const p = c.props as Seq & { offset?: number }, from = at + (p.offset || 0)
    at = from + (p.durationInFrames ?? 0)
    return <Sequence key={i} {...p} from={from} />
  })}</>
}
Series.Sequence = (_: Omit<Seq, 'from'> & { durationInFrames: number; offset?: number }) => null
export function Loop({ durationInFrames, times = Infinity, children }: Kid & { durationInFrames: number; times?: number }) {
  const f = useCurrentFrame(), n = Math.floor(f / durationInFrames)
  return n >= times ? null : <Sequence from={n * durationInFrames} durationInFrames={durationInFrames}>{children}</Sequence>
}
export const Freeze = ({ frame, children }: Kid & { frame: number }) => <Clock.Provider value={frame}>{children}</Clock.Provider>

/** Scenes that melt into each other. how: fade, slide, push, wipe, iris, zoom, blur, flip. */
export function Transitions({ children, how = 'fade', frames = 15, easing = Easing.inOut(Easing.cubic) }: Kid & { how?: string; frames?: number; easing?: Ease }) {
  const f = useCurrentFrame(), kids = React.Children.toArray(children).filter(React.isValidElement) as React.ReactElement<Seq & { how?: string }>[]
  let at = 0
  const row = kids.map((c, i) => { const from = i ? at - frames : 0; at = from + (c.props.durationInFrames ?? 0); return { c, from, end: at } })
  return <>{row.map(({ c, from, end }, i) => {
    const next = kids[i + 1], u = i ? easing(Math.max(0, Math.min(1, (f - from) / frames))) : 1, o = next ? easing(Math.max(0, Math.min(1, (f - end + frames) / frames))) : 0
    return <Sequence key={i} from={from} durationInFrames={end - from} style={{ ...pass(c.props.how || how, u, true), ...(o > 0 ? pass(next.props.how || how, o, false) : {}) }}>{c.props.children}</Sequence>
  })}</>
}
function pass(how: string, u: number, comes: boolean): React.CSSProperties {
  const away = (1 - u) * 100
  if (comes && u >= 1) return {}
  switch (how) {
    case 'slide': return comes ? { transform: `translateX(${away}%)` } : {}
    case 'push': return { transform: `translateX(${comes ? away : -u * 100}%)` }
    case 'wipe': return comes ? { clipPath: `inset(0 ${away}% 0 0)` } : {}
    case 'iris': return comes ? { clipPath: `circle(${u * 72}% at 50% 50%)` } : {}
    case 'zoom': return comes ? { opacity: u, transform: `scale(${0.8 + 0.2 * u})` } : { opacity: 1 - u, transform: `scale(${1 + 0.4 * u})` }
    case 'blur': return comes ? { opacity: u, filter: `blur(${(1 - u) * 30}px)` } : { filter: `blur(${u * 30}px)` }
    case 'flip': return comes ? { transform: `perspective(2400px) rotateY(${(1 - Math.max(0, u * 2 - 1)) * -90}deg)`, visibility: u < 0.5 ? 'hidden' : 'visible' } : { transform: `perspective(2400px) rotateY(${Math.min(1, u * 2) * 90}deg)`, visibility: u >= 0.5 ? 'hidden' : 'visible' }
    default: return comes ? { opacity: u } : {}
  }
}

// ── drawing ───────────────────────────────────────────────────────────────────
/** A hand-drawn mark around, under or through its children, drawn from progress 0 to 1. kind: underline, circle, box, highlight, strike, bracket. */
export function Mark({ kind = 'underline', progress = 1, color = '#f2a541', width = 6, seed = 1, children }: Kid & { kind?: string; progress?: number; color?: string; width?: number; seed?: number }) {
  const ref = useRef<HTMLSpanElement>(null), [b, setB] = useState([0, 0])
  useLayoutEffect(() => { const e = ref.current; if (e && (e.offsetWidth !== b[0] || e.offsetHeight !== b[1])) setB([e.offsetWidth, e.offsetHeight]) })
  const [w, h] = b, j = (n: number, a = width) => (random(`${seed}/${n}`) - 0.5) * a * 1.6, p = width * 1.5
  const line = (x1: number, y1: number, x2: number, y2: number, n: number) => `M${x1 + j(n)} ${y1 + j(n + 1)}Q${(x1 + x2) / 2 + j(n + 2)} ${(y1 + y2) / 2 + j(n + 3, width * 1.6)} ${x2 + j(n + 4)} ${y2 + j(n + 5)}`
  const ring = (n: number) => { const pts = Array.from({ length: 13 }, (_, i) => { const a = -2.2 + i / 12 * Math.PI * 2.06; return [w / 2 + Math.cos(a) * (w / 2 + p * 1.6) + j(n + i), h / 2 + Math.sin(a) * (h / 2 + p) + j(n + i + 20)] })
    return pts.reduce((d, q, i) => { if (!i) return `M${q}`; const a = pts[i - 2] || pts[i - 1], o = pts[i - 1], z = pts[i + 1] || q; return `${d}C${o[0] + (q[0] - a[0]) / 6} ${o[1] + (q[1] - a[1]) / 6} ${q[0] - (z[0] - o[0]) / 6} ${q[1] - (z[1] - o[1]) / 6} ${q}` }, '') }
  const d = kind === 'circle' ? [ring(1), ring(40)] : kind === 'box' ? [line(-p, -p, w + p, -p, 1), line(w + p, -p, w + p, h + p, 7), line(w + p, h + p, -p, h + p, 13), line(-p, h + p, -p, -p, 19)]
    : kind === 'bracket' ? [`M${-p} ${-p}h${-p}v${h + 2 * p}h${p}`, `M${w + p} ${-p}h${p}v${h + 2 * p}h${-p}`] : kind === 'highlight' ? [line(-p / 2, h / 2, w + p / 2, h / 2, 1)] : kind === 'strike' ? [line(0, h / 2, w, h / 2, 1)] : [line(0, h + 2, w, h + 2, 1), line(w, h + width, w * 0.1, h + width * 1.4, 9)]
  return <span ref={ref} style={{ position: 'relative', display: 'inline-block', isolation: 'isolate' }}>
    <svg width={w} height={h} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', zIndex: kind === 'highlight' ? -1 : 1, pointerEvents: 'none' }} aria-hidden>
      {d.map((x, i) => { const u = Math.max(0, Math.min(1, progress * d.length - i)); return u > 0 && <path key={i} d={x} pathLength={1} fill="none" stroke={color} strokeWidth={kind === 'highlight' ? h * 0.8 : width} strokeLinecap={kind === 'highlight' ? 'butt' : 'round'} strokeLinejoin="round" strokeDasharray={`${u} 2`} /> })}
    </svg>{children}</span>
}
/** Copies of its children from the frames just before, fading out: a trail. With more copies closer together it is motion blur. */
export function Trail({ copies = 6, lag = 1, fade = 0.6, children }: Kid & { copies?: number; lag?: number; fade?: number }) {
  const f = useCurrentFrame()
  return <>{Array.from({ length: copies }, (_, i) => copies - i).map((i) => <AbsoluteFill key={i} style={{ opacity: fade ** i }}><Clock.Provider value={f - i * lag}>{children}</Clock.Provider></AbsoluteFill>)}<AbsoluteFill>{children}</AbsoluteFill></>
}
/** The largest font size at which a text fits in width, on one line. */
export function fitText({ text, withinWidth, fontFamily = 'Inter', fontWeight = 400, letterSpacing }: { text: string; withinWidth: number; fontFamily?: string; fontWeight?: number | string; letterSpacing?: string }): { fontSize: number } {
  const s = document.createElement('span')
  s.style.cssText = 'position:absolute;visibility:hidden;white-space:pre;font-size:100px'
  Object.assign(s.style, { fontFamily, fontWeight: String(fontWeight), letterSpacing: letterSpacing || '' })
  s.textContent = text; document.body.append(s)
  const w = s.getBoundingClientRect().width; s.remove()
  return { fontSize: w ? withinWidth / w * 100 : 100 }
}
type Levels = { fps: number; bands: number[][]; loud: number[] }
/** How loud a sound from Media is right now: loud and eight bands from low to high, each 0 to 1. name: its file name in assets/. */
export function useSound(name: string, startAt = 0): { loud: number; bands: number[] } {
  const f = useCurrentFrame(), { fps } = useVideoConfig(), s = ((window as any).fulatoSound || {})[name.replace(/^assets\//, '')] as Levels | undefined
  if (!s) throw new Error(`No sound levels for ${name}. Give its id in media, and load assets/${name}.levels.js in index.html before scene.js.`)
  const i = Math.max(0, Math.min(s.loud.length - 1, Math.round((f / fps + startAt) * s.fps)))
  return { loud: s.loud[i], bands: s.bands[i] }
}
/** A picture out of a list of drawings or a GIF's frames: always the right one for the time. */
export const asset = (name: string) => (name.startsWith('assets/') ? name : `assets/${name}`)
export const staticFile = asset
export { useId }

/** Shows the component. scene_build.mjs calls it with what scene.tsx exports as default. */
export function show(Scene: React.ComponentType<any>) {
  const root = document.querySelector<HTMLElement>('[data-composition-id]')!, n = (k: string, d: number) => Number(root.getAttribute(`data-${k}`)) || d
  const fps = n('fps', 30), film = { width: n('width', 1920), height: n('height', 1080), fps, durationInFrames: Math.round(n('duration', 1) * fps) }
  const values = (window as any).__hyperframes?.getVariables?.() || {}
  const r = createRoot(document.getElementById('react') || root.appendChild(Object.assign(document.createElement('div'), { id: 'react' })))
  let was = -1
  const draw = (t: number) => { const f = Math.min(film.durationInFrames - 1, Math.round(t * fps)); if (f === was) return; was = f; flushSync(() => r.render(<Size.Provider value={film}><Clock.Provider value={f}><Scene {...values} /></Clock.Provider></Size.Provider>)) }
  draw(0)
  const clock = { get t() { return Math.max(0, was) / fps }, set t(v: number) { draw(v) } }, w = window as any
  const tl = w.gsap.timeline({ paused: true })
  tl.fromTo(clock, { t: 0 }, { t: film.durationInFrames / fps, duration: film.durationInFrames / fps, ease: 'none' })
  w.__timelines = w.__timelines || {}
  w.__timelines[root.getAttribute('data-composition-id')!] = tl
}
