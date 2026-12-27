/** How texts and clips look and move: text styles, in, out and loop moves, and picture effects. The export draws the same. */
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import TEXTFX_DATA from '../../../fulato_studio/textfx.json'
import { tr } from '../studio/menu/i18n'
import { kfAt } from '../gfx/graph'
import { type KF, type Clip, type Ovl, type Txt, clipLen, thumb, type MState, MOTION, easeOf, type Efx, type EfxLoop, type EfxDef, EFX_ALL, EFX } from './model'

type TfxDef = { name: string; cat: string; css: Record<string, string> }
const TFX_ALL = TEXTFX_DATA as unknown as Record<string, any>
export const TFX: Record<string, TfxDef> = Object.fromEntries(Object.entries(TFX_ALL).filter(([k]) => !k.startsWith('_')))
export const TFX_CATS = TFX_ALL._cats as [string, string][]
/** A gradient fill cut to the letters must sit on each letter once the text is split (letters, words, arc). */
export const cssOf = (x: Txt) => x.css || (x.tfx ? TFX[x.tfx]?.css : undefined)
export const tfxFill = (x: Txt) => cssOf(x)?.['background-clip'] === 'text' && (x.anim === 'letters' || x.anim === 'words' || !!x.arc)
export const tfxLetter = (x: Txt): React.CSSProperties => (tfxFill(x) ? { ...cssStyle(cssOf(x), x.color), padding: undefined, filter: undefined } : {})
/** The soft shadow of a text effect, for the still box around the text: a movement writes its own filter on the text itself (studio._tfx_shadow). */
export const tfxShadow = (x: Txt, sc: number) => cssOf(x)?.filter?.split('$c').join(x.color).replace(/(-?[\d.]+)em/g, (_, n) => `${+(+n * x.size * sc).toFixed(2)}px`) || undefined
/** How many pictures a CSS background has: the commas that are not inside brackets. */
const layersOf = (bg: string) => { let d = 0, n = 1; for (const c of bg) { if (c === '(') d++; else if (c === ')') d--; else if (c === ',' && !d) n++ } return n }
export const tfxStyle = (k: string | undefined, color: string) => cssStyle(k ? TFX[k]?.css : undefined, color)
export function cssStyle(css: Record<string, string> | undefined, color: string): React.CSSProperties {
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
export function OwnStyle({ x, set }: { x: Txt; set: (css: Record<string, string> | undefined) => void }) {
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
export const REST: Required<MState> = { o: 1, x: 0, y: 0, s: 1, sx: 1, sy: 1, r: 0, rx: 0, ry: 0, sk: 0, b: 0, br: 1, clip: [0, 0, 0, 0] }
const MULT = new Set(['o', 's', 'sx', 'sy', 'br'])
/** Move `cur` toward state `st` by k (0 = rest, 1 = st). */
export function push(cur: Required<MState>, st: MState | undefined, k: number) {
  for (const [key, v] of Object.entries(st || {})) {
    if (key === 'clip') { cur.clip = cur.clip.map((c, i) => Math.max(c, (v as number[])[i] * k)); continue }
    const r = (REST as any)[key] as number, val = r + ((v as number) - r) * k
    if (MULT.has(key)) (cur as any)[key] *= val; else (cur as any)[key] += val - r
  }
}
export function stateCss(c: Required<MState>, sc: number): React.CSSProperties {
  const tr = `${c.rx || c.ry ? `perspective(${Math.max(90, 600 * sc)}px) ` : ''}translate(${c.x * sc}px,${c.y * sc}px) rotate(${c.r}deg)${c.ry ? ` rotateY(${c.ry}deg)` : ''}${c.rx ? ` rotateX(${c.rx}deg)` : ''}${c.sk ? ` skewX(${c.sk}deg)` : ''} scale(${c.s * c.sx},${c.s * c.sy})`
  return { opacity: Math.max(0, Math.min(1, c.o)), transform: tr, filter: [c.b > 0.05 ? `blur(${c.b * sc}px)` : '', Math.abs(c.br - 1) > 0.005 ? `brightness(${c.br})` : ''].filter(Boolean).join(' ') || undefined, clipPath: c.clip.some(Boolean) ? `inset(${c.clip.map((v) => `${v}%`).join(' ')})` : undefined }
}
/** The keyframes of a text or an overlay at this moment, as one box around it (studio_film._moves does the same in the export). */
export function keyStyle(x: { kf?: KF }, local: number, W: number, H: number): React.CSSProperties | undefined {
  const k = x.kf; if (!k || !Object.keys(k).length) return undefined
  return { transform: `translate(${kfAt(k.x, local, 0) * W}px,${kfAt(k.y, local, 0) * H}px) rotate(${kfAt(k.r, local, 0)}deg) scale(${kfAt(k.s, local, 1)})`, opacity: kfAt(k.op, local, 1) }
}
/** In and out on the outer box, loop on the inner one: the same split as the export (#t{i}i / #t{i}l). */
export function motionStyle(m: { anim: string; out?: string; loop?: string; lo?: number; li?: number }, local: number, dur: number, sc = 1): { outer: React.CSSProperties; inner: React.CSSProperties } {
  const outer = { ...REST, clip: [0, 0, 0, 0] }, inner = { ...REST, clip: [0, 0, 0, 0] }
  const a = MOTION.in[m.anim]
  if (a) push(outer, a.from, 1 - easeOf(a.ease)(Math.min(1, Math.max(0, local / a.d))))
  const ok = m.out || (m.anim !== 'none' ? 'fade' : 'none'), o = MOTION.out[ok]
  if (o && dur + (m.li || 0) > 0.8) push(outer, o.to, easeOf(o.ease)(Math.min(1, Math.max(0, (local - (dur - o.d - 0.02)) / o.d))))
  const l = m.loop ? MOTION.loop[m.loop] : undefined, s0 = a && m.anim !== 'words' ? a.d : 0
  if (l && local > s0) push(inner, l.to, loopK(l.d, l.ease, !!l.yoyo, local - s0, dur - s0, m.lo))
  return { outer: stateCss(outer, sc), inner: l ? stateCss(inner, sc) : {} }
}
export const EFX_CATS: [string, string][] = [['intro', 'Intro'], ['outro', 'Outro'], ['party', 'Party'], ['body', 'Body'], ['glitch', 'Glitch'], ['light', 'Light'], ['retro', 'Retro'], ['distort', 'Distortion'], ['decor', 'Decor'], ['art', 'Art'], ['weather', 'Weather'], ['color', 'Color']]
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
export function EfxLayers({ efx, local, dur, gone, head, rest, sc, children }: { efx?: Efx[]; local: number; dur: number; gone?: number; head?: number; rest?: number; sc: number; children: React.ReactNode }) {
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
export function useTileClock<T extends Element>(on = true): [React.RefObject<T | null>, number] {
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
export function FxArt({ mid, id }: { mid?: string; id: string }) {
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
export const graphemes = (s: string): string[] => (segments ? Array.from(segments.segment(s), (g: any) => g.segment as string) : [...s])
  .reduce((out: string[], g) => { if (out.length && JOINED.test(g) && JOINED.test(out[out.length - 1])) out[out.length - 1] += g; else out.push(g); return out }, [])
let measureCv: CanvasRenderingContext2D | null = null
/** Each letter's move and turn for text bent along an arc, at font size `size` (the export: studio._ARC_JS). */
export function arcLayout(chars: string[], font: string, size: number, bend: number): [number, number, number][] {
  measureCv = measureCv || document.createElement('canvas').getContext('2d')
  if (!measureCv || !bend) return chars.map(() => [0, 0, 0])
  measureCv.font = `800 ${size}px ${font}`
  const w = chars.map((c) => measureCv!.measureText(c).width), L = w.reduce((a, v) => a + v, 0), T = Math.abs(bend) * Math.PI * 1.5, R = L / T, g = bend > 0 ? 1 : -1
  if (!(L > 0)) return chars.map(() => [0, 0, 0])
  let x = 0
  return w.map((wi) => { const at = x + wi / 2 - L / 2, th = at / R; x += wi; return [R * Math.sin(th) - at, g * R * (1 - Math.cos(th)), (g * th * 180) / Math.PI] })
}
/** How each word comes in when captions go word by word (the export: studio.WORD_MOVES). */
export const WORD_MOVES: Record<string, { d: number; ease: string; from: MState }> = {
  none: { d: 0, ease: 'none', from: {} }, pop: { d: 0.2, ease: 'back.out(2)', from: { o: 0, s: 0.6 } }, bounce: { d: 0.35, ease: 'bounce.out', from: { o: 0, y: -40 } },
  rise: { d: 0.25, ease: 'power3.out', from: { o: 0, y: 30 } }, fade: { d: 0.2, ease: 'power1.out', from: { o: 0 } }, slam: { d: 0.2, ease: 'power4.out', from: { o: 0, s: 2.2 } },
}
/** In and out of a picture or sticker on top (the export uses the same values). */
export const ovlStyle = (o: Ovl, t: number, sc = 1): React.CSSProperties => motionStyle({ anim: o.anim === 'words' ? 'pop' : o.anim, out: o.out, li: o.li }, t - o.start, o.dur, sc).outer
/** Library tiles show our own 2D sample scene by default; the switch shows a frame of the user's clip instead. */
const SCENE = ['./samples/scene-a.svg', './samples/scene-b.svg']
export const PicMode = createContext(true)
export const usePicSrc = () => { const scene = useContext(PicMode); return (mid: string | undefined, b = false): string => (scene ? SCENE[b ? 1 : 0] : mid ? thumb(mid) : '') }
export function ClipAnim({ c, local, sc, children }: { c?: Clip; local: number; sc: number; children: React.ReactNode }) {
  if (!c?.ca || !(c.ca.in || c.ca.out || c.ca.loop)) return <>{children}</>
  const st = motionStyle(clipMo(c), local, clipLen(c), sc)
  return <div className="absolute inset-0" style={{ ...st.outer, transformOrigin: '50% 50%' }}><div className="absolute inset-0" style={{ ...st.inner, transformOrigin: '50% 50%' }}>{children}</div></div>
}
