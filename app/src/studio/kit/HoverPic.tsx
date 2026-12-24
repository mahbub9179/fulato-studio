/** The picture of a file. Moving the mouse over a video runs through it, without opening it in the source viewer. */
import { useEffect, useRef, useState } from 'react'
import { mediaUrl } from '../../api'
import type { Media } from '../../Editor'
import { useKept } from './store'

export function HoverPic({ id, m }: { id: string; m: Media }) {
  const [u, setU] = useState(-1), v = useRef<HTMLVideoElement>(null), want = useRef(0), busy = useRef(false), [on] = useKept('hover', true), can = on && m.kind === 'video' && !m.lost
  // one jump at a time: the newest place wins, so it stays smooth with long files
  const go = () => { const x = v.current; if (!x || busy.current || x.readyState < 1) return; const t = Math.min(m.duration - 0.05, want.current * m.duration); if (Math.abs(x.currentTime - t) < 0.03) return; busy.current = true; x.currentTime = t }
  useEffect(() => { want.current = Math.max(0, u); if (u >= 0) go() }, [u])  // eslint-disable-line react-hooks/exhaustive-deps
  // the buttons of the card lie over the picture, so the whole card is listened to
  const me = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const el = me.current?.closest<HTMLElement>('[data-mid]') || me.current; if (!el || !can) return
    const mv = (e: PointerEvent) => { if (e.pointerType !== 'mouse' || e.buttons) return; const r = me.current!.getBoundingClientRect(); if (e.clientY > r.bottom) return; setU(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))) }, off = () => { setU(-1); busy.current = false }
    el.addEventListener('pointermove', mv); el.addEventListener('pointerleave', off); return () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerleave', off) }
  }, [can])
  return <span className="kt-hover" ref={me}>
    <img key={m.lost ? 'lost' : 'here'} src={mediaUrl(`/api/video/studio/media/${id}/thumb`)} alt="" loading="lazy" draggable={false} onError={(e) => { e.currentTarget.style.visibility = 'hidden' }} />
    {u >= 0 && <><video ref={v} src={mediaUrl(`/api/video/studio/media/${id}/${m.proxy === 'ready' ? 'proxy' : 'file'}`)} muted playsInline preload="auto" onLoadedMetadata={go} onSeeked={() => { busy.current = false; go() }} /><i style={{ left: `${u * 100}%` }} /><b>{Math.floor((u * m.duration) / 60)}:{String(Math.floor((u * m.duration) % 60)).padStart(2, '0')}</b></>}</span>
}
