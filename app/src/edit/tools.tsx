/** The box with every tool, the sheet for phones and small helpers of the editor. */
import { AnimatePresence, motion } from 'framer-motion'
import { X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { setOf } from '../studio/menu/prefs'
import { type Clip, type Media, type Project, TF0, cutAt, uid, clipLen, rowOf } from './model'
import { TOUCH } from './files'
import { starts } from './times'
import { freeLen } from './Timeline'

/** True while the media query matches (re-renders on change). */
export function useMq(q: string) {
  const [m, setM] = useState(() => matchMedia(q).matches)
  useEffect(() => { const l = matchMedia(q); const f = () => setM(l.matches); l.addEventListener('change', f); return () => l.removeEventListener('change', f) }, [q])
  return m
}
/** Phone layout: a panel opens as a sheet from the bottom; on a computer it is just the panel. */
export function MobSheet({ mob, open, close, title, children }: { mob: boolean; open: boolean; close: () => void; title: string; children: React.ReactNode }) {
  if (!mob) return <>{children}</>
  return <AnimatePresence>{open && <>
    <motion.div key="dim" className="fixed inset-0 z-[900] bg-black/40" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={close} />
    <motion.div key="sheet" role="dialog" aria-label={title} className="nle-sheet" initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }} transition={{ type: 'spring', stiffness: 380, damping: 36 }}>
      <div className="flex items-center h-11 px-3 shrink-0 border-b border-[var(--nle-line)]">
        <span className="flex-1 text-[14px] font-semibold">{title}</span>
        <button className="nle-icon" aria-label="Close" onClick={close}><X size={18} /></button>
      </div>
      <div className="flex-1 min-h-0 flex flex-col">{children}</div>
    </motion.div></>}</AnimatePresence>
}
/** How a new clip fits the frame, from Project Settings > Image Scaling. */
export function newFit(p: Project, m?: Media): Pick<Clip, 'fit' | 'tf'> {
  const f = setOf(p).fit as string
  if (f === 'fit' || f === 'contain') return { fit: 'contain' }
  if (f === 'center' && m?.w && m.h) {  // its own pixels in the middle: neither made bigger nor smaller
    const s = setOf(p), [w, h] = String(s.res).split('x').map(Number), k = Math.min(w / m.w, h / m.h)
    return { fit: 'contain', tf: { ...TF0, s: +Math.max(0.05, Math.min(10, 1 / k)).toFixed(4) } }
  }
  return { fit: f === 'stretch' ? 'fill' : 'cover' }
}
export type BoxItem = [icon: React.ReactNode, name: string, key: string, run: () => void, off?: boolean, on?: boolean]
/** With the position lock on, drags on the timeline may trim but not move: starts, rows and the order of clips stay. */
export function holdPlace(old: Project, next: Project): Project {
  const keep = (a: any[] = [], b: any[] = []) => b.map((x) => { const o = a.find((y) => y.id === x.id); return o && Math.abs(freeLen(o) - freeLen(x)) < 0.002 && (o.start !== x.start || rowOf(o) !== rowOf(x)) ? { ...x, start: o.start, row: o.row } : x })
  const same = old.clips.length === next.clips.length && old.clips.every((c) => next.clips.some((y) => y.id === c.id))
  return { ...next, clips: same ? old.clips.map((c) => next.clips.find((y) => y.id === c.id)!) : next.clips, texts: keep(old.texts, next.texts), overlays: keep(old.overlays, next.overlays), audio: keep(old.audio, next.audio), ...(next.adjust ? { adjust: keep(old.adjust, next.adjust) } : {}) }
}
/** Every tool with its picture, name and key, in groups. */
export function ToolBox({ groups, close }: { groups: [string, BoxItem[]][]; close: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.focus()
    const out = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest?.('[data-toolbox]')) close() }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close() } }
    addEventListener('pointerdown', out); addEventListener('keydown', esc, true)
    return () => { removeEventListener('pointerdown', out); removeEventListener('keydown', esc, true) }
  }, [])
  return <div ref={ref} role="dialog" aria-label="All tools" tabIndex={-1} className="nle-box">
    {groups.map(([g, l]) => <section key={g}><h4>{g}</h4><div>{l.map(([ic, n, k, run, off, on]) => (
      <button key={n} disabled={off} aria-pressed={on} title={k ? `${n} (${k})` : n} onClick={() => { close(); run() }}>{ic}<span>{n}</span>{!TOUCH && k && <kbd>{k}</kbd>}</button>))}</div></section>)}
  </div>
}
/** Split every track at `now` (track linkage). */
export function splitAll(p: Project, now: number, media: Record<string, Media>): Project {
  const st = starts(p)
  let changed = false
  const clips = p.clips.flatMap((c, k) => {
    const local = now - st[k]
    if (local <= 0.05 || local >= clipLen(c) - 0.05) return [c]
    changed = true
    const cut = c.in + local * c.speed
    return [{ ...c, out: cut, ...cutAt(c, local, true) }, { ...c, id: uid(), in: cut, trans: undefined, ...cutAt(c, local, false) }]
  })
  const texts = p.texts.flatMap((x) => {
    if (now <= x.start + 0.1 || now >= x.start + x.dur - 0.1) return [x]
    changed = true; return [{ ...x, dur: now - x.start, ...cutAt(x, now - x.start, true) }, { ...x, id: uid(), start: now, dur: x.start + x.dur - now, ...cutAt(x, now - x.start, false) }]
  })
  const overlays = p.overlays.flatMap((o) => {
    if (now <= o.start + 0.1 || now >= o.start + o.dur - 0.1) return [o]
    changed = true; const d = now - o.start, isV = media[o.media]?.kind === 'video'
    return [{ ...o, dur: d, ...cutAt(o, d, true) }, { ...o, id: uid(), start: now, dur: o.dur - d, in: isV ? o.in + d : o.in, ...cutAt(o, d, false) }]
  })
  const audio = p.audio.flatMap((a) => {
    const cut = a.in + now - a.start
    if (cut <= a.in + 0.1 || cut >= a.out - 0.1) return [a]
    changed = true; return [{ ...a, out: cut, ...cutAt(a, cut - a.in, true) }, { ...a, id: uid(), start: now, in: cut, ...cutAt(a, cut - a.in, false) }]
  })
  return changed ? { ...p, clips, texts, overlays, audio } : p
}
