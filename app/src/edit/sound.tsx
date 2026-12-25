/** The sound the editor plays, its meters and waveforms, and the scopes for the picture. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from '../api'
import { VEC_TARGETS, renderScope, vecPoint, type ScopeKind } from '../scopes'
import { deskOut } from '../sound/live'
import { pref } from '../studio/menu/prefs'
import { type Voice, type Media, type Project, clipLen } from './model'
import { phoneOnly, file } from './files'
import { starts } from './times'

export let actx: AudioContext | null = null
let meterL: AnalyserNode | null = null, meterR: AnalyserNode | null = null, bus: GainNode | null = null
let loudL: AnalyserNode | null = null, loudR: AnalyserNode | null = null
// K-weighted, for momentary loudness (EBU R128, 400 ms)
const routed = new WeakSet<HTMLMediaElement>()
/** Preferences > Speakers: everything plays through the graph, so one switch moves it all. */
let sinkNow = ''
export function toSpeaker() {
  const to = String(pref('spk') || ''), c = actx as any
  if (!c?.setSinkId || to === sinkNow) return
  sinkNow = to; c.setSinkId(to).catch(() => { sinkNow = ''; toast('The chosen speakers are not connected. The sound plays through the system speakers.', false) })
}
/** Call from a click or key press (browsers only start audio after a user gesture). */
export function startMeter() {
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
export function meter(el: HTMLMediaElement | null) {
  if (!el || !actx || actx.state !== 'running' || routed.has(el) || !el.currentSrc) return
  try {
    if (new URL(el.currentSrc, location.href).origin !== location.origin) return
    const src = actx.createMediaElementSource(el)
    const mix = actx.createGain(); src.connect(mix); mix.connect(actx.destination); mix.connect(bus!); routed.add(el); wires.set(el, [src, mix])
  } catch { /* already routed or not allowed */ }
}
export const wires = new WeakMap<HTMLMediaElement, [AudioNode, AudioNode]>()
/** On a phone without a PC the sound effects of a clip play live (the PC makes a changed copy instead). */
export function liveVoice(el: HTMLMediaElement, mid: string, v: Voice | undefined, denoise: boolean) {
  const w = wires.get(el)
  if (w && phoneOnly()) import('../phoneVoice').then((m) => m.setVoice(el, w[0], w[1], mid, v, denoise)).catch(() => {})
}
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
export function Waveform({ mid, from, to, width, color = 'rgba(204,251,241,.85)' }: { mid: string; from: number; to: number; width: number; color?: string }) {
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
export function stagePixels(box: HTMLElement | null, work: HTMLCanvasElement) {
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
export function Scopes({ box, t, playing }: { box: React.RefObject<HTMLElement | null>; t: number; playing: boolean }) {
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
export function VuMeter({ on, flat }: { on: boolean; flat?: boolean }) {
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
