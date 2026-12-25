/** The list of LUTs with a small picture of the clip through each one. The pictures use tables of 9 x 9 x 9 colors: small enough to have them all at once. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { api } from '../api'
import { tr } from './menu/i18n'

export type Lut = { id: string; name: string; size: number; cat?: string; ours?: boolean }
const N = 9, MINE = 'My LUTs'
const small = new Map<string, Uint8Array>()
export const catOf = (l: Lut) => l.cat || MINE
export const cats = (l: Lut[]) => [...new Set(l.map(catOf))]
/** The choices of a menu, in groups. */
export const LutChoices = ({ l }: { l: Lut[] }) => <>{cats(l).map((c) => <optgroup key={c} label={tr(c)}>{l.filter((x) => catOf(x) === c).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>)}</>

async function tables(l: Lut[]) {
  if (l.every((x) => small.has(x.id))) return
  const r = await api('/api/video/studio/luts/small').catch(() => ({ luts: {} }))
  for (const [k, v] of Object.entries(r.luts as Record<string, string>)) small.set(k, Uint8Array.from(atob(v), (c) => c.charCodeAt(0)))
}
/** A picture through a small table, mixed between its eight nearest colors. */
function through(from: ImageData, t: Uint8Array): ImageData {
  const out = new ImageData(from.width, from.height), a = from.data, b = out.data, k = (N - 1) / 255
  for (let i = 0; i < a.length; i += 4) {
    const r = a[i] * k, g = a[i + 1] * k, bl = a[i + 2] * k, r0 = Math.min(N - 2, r | 0), g0 = Math.min(N - 2, g | 0), b0 = Math.min(N - 2, bl | 0), fr = r - r0, fg = g - g0, fb = bl - b0
    for (let c = 0; c < 3; c++) {
      let v = 0
      for (let q = 0; q < 8; q++) { const x = q & 1, y = (q >> 1) & 1, z = q >> 2; v += t[(((b0 + z) * N + g0 + y) * N + r0 + x) * 3 + c] * (x ? fr : 1 - fr) * (y ? fg : 1 - fg) * (z ? fb : 1 - fb) }
      b[i + c] = v
    }
    b[i + 3] = 255
  }
  return out
}
/** Something to look at while there is no clip: sky, hills, two skin tones, water. */
function sample(): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = 128; c.height = 72; const g = c.getContext('2d')!, s = g.createLinearGradient(0, 0, 0, 46); s.addColorStop(0, '#5a8fd8'); s.addColorStop(1, '#d5dbd6'); g.fillStyle = s; g.fillRect(0, 0, 128, 72)
  g.fillStyle = '#4d7a2c'; g.beginPath(); g.moveTo(0, 42); g.quadraticCurveTo(40, 30, 74, 44); g.quadraticCurveTo(100, 34, 128, 40); g.lineTo(128, 72); g.lineTo(0, 72); g.fill(); g.fillStyle = '#1f7b98'; g.fillRect(0, 60, 128, 12)
  for (const [x, y, r, q] of [[38, 40, 13, '#dba083'], [68, 43, 11, '#80533d'], [94, 41, 8, '#efbe35'], [114, 46, 7, '#c8202a']] as const) { g.fillStyle = q; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill() }
  return c
}
function Pic({ t, base }: { t?: Uint8Array; base: ImageData | null }) {
  const c = useRef<HTMLCanvasElement>(null)
  useEffect(() => { if (c.current && base) { c.current.width = base.width; c.current.height = base.height; c.current.getContext('2d')!.putImageData(t ? through(base, t) : base, 0, 0) } }, [t, base])
  return <canvas ref={c} aria-hidden />
}
export function LutGrid({ l, picture, now, pick, drop }: { l: Lut[]; picture: () => Promise<HTMLCanvasElement | null>; now: string; pick: (l: Lut) => void; drop: (l: Lut) => void }) {
  const [q, setQ] = useState(''), [cat, setCat] = useState(''), [base, setBase] = useState<ImageData | null>(null), [, ready] = useState(0), all = useMemo(() => cats(l), [l])
  useEffect(() => { void tables(l).then(() => ready((n) => n + 1)) }, [l])
  const draw = () => void picture().catch(() => null).then((c) => { const x = c || sample(), s = document.createElement('canvas'); s.width = 128; s.height = 72; const g = s.getContext('2d', { willReadFrequently: true })!, k = Math.max(128 / x.width, 72 / x.height); g.drawImage(x, (128 - x.width * k) / 2, (72 - x.height * k) / 2, x.width * k, x.height * k); setBase(g.getImageData(0, 0, 128, 72)) })
  useEffect(draw, [now])
  const shown = l.filter((x) => (!cat || catOf(x) === cat) && `${x.name} ${catOf(x)}`.toLowerCase().includes(q.trim().toLowerCase()))
  return <><div className="st-bar"><input className="field flex-1 min-w-0" placeholder={tr('Search')} aria-label={tr('Search LUTs')} value={q} onChange={(e) => setQ(e.target.value)} />
    <select className="field" aria-label={tr('Kind of LUT')} value={cat} onChange={(e) => setCat(e.target.value)}><option value="">{tr('All')}</option>{all.map((c) => <option key={c} value={c}>{tr(c)}</option>)}</select></div>
    {all.filter((c) => shown.some((x) => catOf(x) === c)).map((c) => <section key={c}><div className="st-sub px-2">{tr(c)}</div><div className="st-grid2 st-luts">{shown.filter((x) => catOf(x) === c).map((x) => <div key={x.id}><button aria-pressed={now === x.id} title={`${x.name}. ${tr('Click to put it on the clip.')}`} onClick={() => pick(x)}><Pic t={small.get(x.id)} base={base} /><span>{x.name}</span></button>
      {!x.ours && <button className="nle-icon" title={tr('Delete this LUT')} aria-label={`${tr('Delete this LUT')}: ${x.name}`} onClick={() => drop(x)}><Trash2 size={13} /></button>}</div>)}</div></section>)}
    {!shown.length && <div className="st-none"><b>{tr('Nothing found')}</b></div>}</>
}
