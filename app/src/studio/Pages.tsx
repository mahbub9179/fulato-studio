import { lazy, Suspense, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Loader2 } from 'lucide-react'
import { OnPic } from './OnPic'
import { Wipe } from './Gallery'
import { useWork } from './useWork'
import { loadLive } from './frame'
import type { Host } from './host'
import './studio.css'

const ColorPage = lazy(() => import('./ColorPage')), EffectsPage = lazy(() => import('./EffectsPage')), MediaPage = lazy(() => import('./MediaPage')), PhotoPage = lazy(() => import('./PhotoPage')), CutPage = lazy(() => import('./CutPage')), AudioPage = lazy(() => import('./AudioPage')), DeliverPage = lazy(() => import('./DeliverPage'))
const Busy = ({ el }: { el?: HTMLElement | null }) => (el ? createPortal(<div className="st-load"><Loader2 size={18} className="animate-spin" /></div>, el) : null)
/** Puts a page's parts into the editor's places. On a phone the side parts become tabs of the bottom part. */
export function Parts({ h, left, right, bottom, extra, names = ['Tools', 'Settings', 'Main'] }: { h: Host; left?: React.ReactNode; right?: React.ReactNode; bottom?: React.ReactNode; extra?: React.ReactNode; names?: [string, string, string] | string[] }) {
  const [tab, setTab] = useState(bottom ? 2 : right ? 1 : 0), { L, R, B, X } = h.slots
  if (h.mob) {
    const el = B || X, l = [left, right, bottom], n = l.filter(Boolean).length
    return el ? createPortal(<div className={`st-mob ${B ? '' : 'is-short'}`}>{n > 1 && <div className="st-tabs" role="tablist">{[2, 0, 1].map((i) => l[i] && <button key={i} role="tab" aria-selected={tab === i} onClick={() => setTab(i)}>{names[i]}</button>)}</div>}{extra}<div className="st-mobin" key={tab}>{l[tab]}</div></div>, el) : null
  }
  return <>{L && left && createPortal(left, L)}{R && right && createPortal(right, R)}{B && bottom && createPortal(bottom, B)}{X && extra && createPortal(extra, X)}</>
}
function NodePages({ h }: { h: Host }) {
  const w = useWork(h)
  useEffect(() => { void loadLive() }, [])
  return <><Suspense fallback={<Busy el={h.slots.B} />}>{h.page === 'color' ? <ColorPage h={h} w={w} /> : <EffectsPage h={h} w={w} />}</Suspense>
    {h.slots.O && createPortal(<><Wipe w={w} box={h.stage} /><OnPic p={h.p} media={h.media} t={w.local} dur={w.dur} ed={w.ed} optsOf={w.optsOf} box={h.stage} base={w} /></>, h.slots.O)}</>
}
export default function Pages(h: Host) {
  const dock = h.slots.M && (h.page === 'edit' || h.page === 'cut') ? <Suspense fallback={null}><AudioPage h={h} dock /></Suspense> : null
  if (h.page === 'edit') return dock
  if (h.page === 'color' || h.page === 'effects') return <NodePages h={h} key="nodes" />
  const P = { media: MediaPage, photo: PhotoPage, cut: CutPage, audio: AudioPage, deliver: DeliverPage }[h.page as 'media']
  return P ? <Suspense fallback={<Busy el={h.slots.F || h.slots.B} />}><P h={h} />{dock}</Suspense> : null
}
