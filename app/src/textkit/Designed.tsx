// Designed text in the editor: the same engine as the export (engine.ts), drawn at the playhead.
import { useLayoutEffect, useRef, useState } from 'react'
import DATA from '../../../fulato_studio/textdesign.json'
import type { Design } from './engine'
import { safe } from './export'
import './fonts.css'
const ALL = DATA as unknown as Record<string, any>
export const DESIGNS: Record<string, Design> = Object.fromEntries(Object.entries(ALL).filter(([k]) => !k.startsWith('_')))
export const DESIGN_CATS = ALL._cats as [string, string][]
type T = { text: string; dz?: string; dur: number; size: number; color: string; acc?: string; big?: string; font: string; al?: 'l' | 'r' }
const OWN = new Set(['sans', 'bold', 'serif', 'mono', 'bangla'])
export function Designed({ x, t, sc, max }: { x: T; t: number; sc: number; max: number }) {
  const ref = useRef<HTMLDivElement>(null), draw = useRef<(t: number) => void>(() => {})
  useLayoutEffect(() => {
    if (ref.current) draw.current = safe(ref.current, { text: x.text, design: DESIGNS[x.dz!], dur: x.dur, size: x.size * sc, max, color: x.color, accent: x.acc, key: x.big, font: OWN.has(x.font) ? '' : x.font, align: x.al })
  }, [x.text, x.dz, x.dur, x.size, sc, max, x.color, x.acc, x.big, x.font, x.al])
  useLayoutEffect(() => draw.current(t))
  return <div ref={ref} data-words />
}
/** A tile of the Text page: still, and playing while the pointer is on it. */
export function DesignArt({ k, text }: { k: string; text?: string }) {
  const [t, setT] = useState(1.3), run = useRef(0)
  const play = () => { const at = performance.now(); const step = () => { const v = (performance.now() - at) / 1000; if (v > 2.4) return setT(1.3); setT(v); run.current = requestAnimationFrame(step) }; cancelAnimationFrame(run.current); step() }
  return <span className="nle-pic nle-pic-text" style={{ overflow: 'hidden' }} onPointerEnter={play} onPointerLeave={() => { cancelAnimationFrame(run.current); setT(1.3) }}>
    <Designed x={{ text: text || (DESIGNS[k].cat === 'caption' ? 'Your words' : 'So good!'), dz: k, dur: 2.4, size: DESIGNS[k].cat === 'caption' ? 16 : 19, color: '#ffffff', font: 'bold' }} t={t} sc={1} max={74} /></span>
}
