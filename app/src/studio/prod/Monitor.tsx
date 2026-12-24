/** How busy this PC is, in a small panel over the editor. It asks once a second and a half, and not at all while the window is hidden. */
import './prod.css'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { post } from '../../api'
import { tr } from '../menu/i18n'
import { PROD } from './data'

type M = { cpu: number; ram: number; ramUsed: number; ramAll: number; read: number; write: number; gpu: { use: number; used: number; all: number; enc: number; dec: number } | null }
const Bar = ({ l, v, s, title }: { l: string; v: number; s: string; title?: string }) => <div title={title && tr(title)}><span>{tr(l)}</span><i data-hot={v > 90} style={{ ['--v' as any]: Math.max(1, Math.min(100, v)) }} /><b>{s}</b></div>
export default function Monitor({ close }: { close: () => void }) {
  const [m, setM] = useState<M | null>(null), [bad, setBad] = useState(false), [ui, setUi] = useState(0), box = useRef<HTMLElement>(null), [at, setAt] = useState<[number, number] | null>(null)
  useEffect(() => {
    let on = true, id: any = 0, n = 0, raf = 0, t0 = performance.now(); const tick = () => { n++; raf = requestAnimationFrame(tick) }; raf = requestAnimationFrame(tick)
    const ask = async () => { if (!on) return; const t = performance.now(); if (t - t0 > 600) { setUi(Math.round((n * 1000) / (t - t0))); n = 0; t0 = t } if (!document.hidden) try { const r = await post(PROD + 'monitor', {}); if (on) { setM(r as any); setBad(false) } } catch { if (on) setBad(true) } if (on) id = setTimeout(ask, 1500) }
    void ask(); return () => { on = false; clearTimeout(id); cancelAnimationFrame(raf) }
  }, [])
  const drag = (e: React.PointerEvent) => { if ((e.target as HTMLElement).closest('button')) return; const b = box.current!.getBoundingClientRect(), dx = e.clientX - b.left, dy = e.clientY - b.top, h = e.currentTarget as HTMLElement; h.setPointerCapture(e.pointerId); h.onpointermove = (q) => setAt([Math.max(4, Math.min(innerWidth - b.width - 4, q.clientX - dx)), Math.max(4, Math.min(innerHeight - b.height - 4, q.clientY - dy))]); h.onpointerup = h.onpointercancel = () => { h.onpointermove = null } }
  return createPortal(<aside ref={box} className="pr-mon" aria-label={tr('Performance')} style={at ? { left: at[0], top: at[1], right: 'auto', bottom: 'auto' } : undefined}>
    <header onPointerDown={drag}><b>{tr('Performance')}</b><button type="button" className="nle-icon" aria-label={tr('Close')} title={tr('Close')} onClick={close}><X size={13} /></button></header>
    {m ? <><Bar l="CPU" v={m.cpu} s={`${Math.round(m.cpu)}%`} />{m.gpu ? <><Bar l="GPU" v={m.gpu.use} s={`${Math.round(m.gpu.use)}%`} /><Bar l="VRAM" v={(m.gpu.used / m.gpu.all) * 100} s={`${m.gpu.used} / ${m.gpu.all} GB`} /><Bar l="Encode" v={m.gpu.enc} s={`${Math.round(m.gpu.enc)}%`} title="The video encoder of the graphics card" /><Bar l="Decode" v={m.gpu.dec} s={`${Math.round(m.gpu.dec)}%`} title="The video decoder of the graphics card" /></> : <div><span>GPU</span><i style={{ ['--v' as any]: 0 }} /><b>{tr('no reading')}</b></div>}
      <Bar l="RAM" v={m.ram} s={`${m.ramUsed} / ${m.ramAll} GB`} /><Bar l="Read" v={m.read / 20} s={`${m.read} MB/s`} title="From the disks" /><Bar l="Write" v={m.write / 20} s={`${m.write} MB/s`} title="To the disks" /></> : <p>{tr(bad ? 'This needs the newest Fulato Studio engine. Close Fulato Studio and open it again.' : 'Reading…')}</p>}
    <div><span>{tr('Editor')}</span><i style={{ ['--v' as any]: Math.min(100, (ui / 60) * 100) }} /><b>{ui || '…'} fps</b></div>
  </aside>, document.querySelector('.nle') || document.body)
}
