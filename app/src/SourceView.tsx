import { useEffect, useRef, useState } from 'react'
import { useBus } from './studio/menu/bus'
import { ArrowDownToLine, ArrowRightToLine, Layers, Pause, Play, Replace, RotateCcw, StretchHorizontal, SquareStack, X } from 'lucide-react'
import { goTo } from './Editor'

export type PlaceHow = 'insert' | 'overwrite' | 'replace' | 'fit' | 'ripple' | 'top' | 'append'
const WAYS: [PlaceHow, string, string, React.ReactNode][] = [
  ['insert', 'Insert', 'At the playhead. Everything after it moves along.', <ArrowDownToLine size={17} key="i" />],
  ['overwrite', 'Overwrite', 'At the playhead, over what is there. The rest stays in place.', <SquareStack size={17} key="o" />],
  ['replace', 'Replace', 'In place of the clip under the playhead, at the same length.', <Replace size={17} key="r" />],
  ['ripple', 'Replace, full part', 'In place of the clip under the playhead, at its own length. The rest moves.', <RotateCcw size={17} key="p" />],
  ['fit', 'Fit to fill', 'In place of the clip under the playhead. The speed changes so it fits.', <StretchHorizontal size={17} key="f" />],
  ['top', 'Place on top', 'On the overlay track, above the main video.', <Layers size={17} key="t" />],
  ['append', 'Add at the end', 'After the last clip.', <ArrowRightToLine size={17} key="a" />],
]
const time = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`

/** Look at one video or sound on its own, mark the part to use, then choose how it goes into the timeline. */
export default function SourceView({ src, name, dur, audio, touch, close, place, dock, from = 0 }: {
  /** the moment to open at, in seconds */ from?: number
  /** beside the timeline's viewer instead of in a window over the editor */ dock?: boolean
  src: string; name: string; dur: number; audio: boolean; touch: boolean; close: () => void; place: (a: number, b: number, how: PlaceHow) => boolean
}) {
  const el = useRef<HTMLVideoElement>(null), bar = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null)
  const [t, setT] = useState(from), [part, setPart] = useState<[number, number]>([Math.max(0, Math.min(from, dur - 0.1)), dur]), [on, setOn] = useState(false), [bad, setBad] = useState(false)
  const [a, b] = part
  const go = (v: number) => { const x = Math.max(0, Math.min(dur, v)); if (el.current) goTo(el.current, x, !el.current.paused); setT(x) }
  const markIn = (v = t) => setPart(([, y]) => [Math.max(0, Math.min(v, y - 0.1)), y])
  const markOut = (v = t) => setPart(([x]) => [x, Math.min(dur, Math.max(v, x + 0.1))])
  const play = () => { const m = el.current; if (!m) return; if (!m.paused) return m.pause(); if (m.currentTime < a || m.currentTime >= b - 0.05) m.currentTime = a; m.play().catch(() => setBad(true)) }
  useEffect(() => { box.current?.focus(); if (from) go(from) }, [])
  useEffect(() => {  // stops at the end of the marked part
    if (!on) return
    let f = 0
    const tick = () => { const m = el.current; if (m) { setT(m.currentTime); if (m.currentTime >= b) m.pause() } f = requestAnimationFrame(tick) }
    f = requestAnimationFrame(tick); return () => cancelAnimationFrame(f)
  }, [on, b])
  useBus({ source: (how: PlaceHow) => { if (bad) return; el.current?.pause(); if (place(a, b, audio ? 'insert' : how) && !dock) close() } })
  const keys = (e: React.KeyboardEvent) => {
    const k = e.key.toLowerCase()
    if (k === 'tab' || /^f\d+$/.test(k)) return  // F9 to F12 are menu commands
    if (k === 'enter' || k === ' ') { if ((e.target as HTMLElement).closest('button')) { e.stopPropagation(); return } }
    e.stopPropagation(); e.nativeEvent.stopImmediatePropagation()
    if (k === 'escape') close()
    else if (k === ' ') { e.preventDefault(); play() }
    else if (k === 'i') markIn()
    else if (k === 'o') markOut()
    else if (k === 'arrowleft' || k === 'arrowright') { e.preventDefault(); go(t + (k === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 1 : 1 / 30)) }
  }
  const drag = (set: (v: number) => void) => (e: React.PointerEvent) => {
    e.preventDefault(); e.stopPropagation(); el.current?.pause()
    const r = bar.current!.getBoundingClientRect(), at = (x: number) => Math.max(0, Math.min(dur, ((x - r.left) / r.width) * dur))
    const mv = (ev: PointerEvent) => { const v = at(ev.clientX); set(v); go(v) }
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up) }
    addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up); mv(e.nativeEvent)
  }
  const pc = (v: number) => `${(v / dur) * 100}%`
  const track = <div ref={bar} className="src-bar" onPointerDown={drag(() => {})}>
          <i className="src-part" style={{ left: pc(a), right: `${100 - (b / dur) * 100}%` }} />
          <i className="src-now" style={{ left: pc(t) }} />
          {([['Start', a, markIn], ['End', b, markOut]] as const).map(([l, v, set]) => (
            <button key={l} role="slider" aria-label={`${l} of the part`} aria-valuemin={0} aria-valuemax={+dur.toFixed(1)} aria-valuenow={+v.toFixed(1)} aria-valuetext={time(v)} className={`src-h is-${l.toLowerCase()}`} style={{ left: pc(v) }}
              onPointerDown={drag(set)} onKeyDown={(e) => { const d = e.key === 'ArrowLeft' ? -0.1 : e.key === 'ArrowRight' ? 0.1 : 0; if (d) { e.preventDefault(); e.stopPropagation(); set(v + d); go(v + d) } }} />))}
        </div>
  if (dock) return <div ref={box} role="group" aria-label={`Source: ${name}`} tabIndex={-1} className="v1-in" onKeyDown={keys}>
    <header className="v1-h"><span><b>Source</b><small className="truncate" title={name}>{name}</small></span><button className="nle-icon" title="Close this file" aria-label="Close this file" onClick={close}><X size={14} /></button></header>
    <div className={`v1-b ${audio ? 'is-sound' : ''}`} onClick={play}><video ref={el} src={src} playsInline preload="auto" onPlay={() => setOn(true)} onPause={() => { setOn(false); if (el.current) setT(el.current.currentTime) }} onError={() => setBad(true)} />{bad && <p role="alert">This file cannot be played here. You can still add it whole from Media.</p>}{audio && !bad && <p>{on ? 'Playing the sound' : 'Click to play the sound'}</p>}</div>
    <div className="v1-bar">{track}</div>
    <div className="v1-f"><span className="tc">{time(t)}</span><span className="flex-1" /><button className="nle-icon" title="Start here (I)" aria-label="Start here" onClick={() => markIn()}><b>I</b></button><button className="nle-icon" title={on ? 'Pause (Space)' : 'Play (Space)'} aria-label={on ? 'Pause' : 'Play'} onClick={play}>{on ? <Pause size={16} /> : <Play size={16} />}</button><button className="nle-icon" title="End here (O)" aria-label="End here" onClick={() => markOut()}><b>O</b></button><span className="flex-1" />{WAYS.filter(([k]) => (audio ? k === 'insert' : ['insert', 'overwrite', 'replace', 'top', 'append'].includes(k))).map(([k, l, what, ic]) => <button key={k} className="nle-icon" disabled={bad} title={`${audio ? 'Add at the playhead' : l}: ${audio ? 'on a sound track' : what}`} aria-label={audio ? 'Add at the playhead' : l} onClick={() => { el.current?.pause(); place(a, b, k) }}>{ic}</button>)}</div>
  </div>
  return <div className="src-back" onPointerDown={(e) => { if (e.target === e.currentTarget) close() }}>
    <div ref={box} role="dialog" aria-modal="true" aria-label={`Choose a part of ${name}`} tabIndex={-1} className="src-box" onKeyDown={keys}>
      <header><b className="truncate">{name}</b><span>{time(b - a)} chosen of {time(dur)}</span><button className="nle-icon" aria-label="Close" title="Close (Esc)" onClick={close}><X size={17} /></button></header>
      <div className={`src-pic ${audio ? 'is-sound' : ''}`} onClick={play}>
        <video ref={el} src={src} playsInline preload="auto" onPlay={() => setOn(true)} onPause={() => { setOn(false); if (el.current) setT(el.current.currentTime) }} onError={() => setBad(true)} />
        {bad && <p role="alert">This file cannot be played here. You can still add it whole from Media.</p>}
      </div>
      <div className="src-ctl">
        <button className="nle-act !flex-row !min-h-0" onClick={play}>{on ? <Pause size={16} /> : <Play size={16} />}{on ? 'Pause' : 'Play'}</button>
        {track}
        <span className="tc src-t">{time(t)}</span>
      </div>
      <div className="src-marks">
        <button className="nle-act !flex-row !min-h-0" onClick={() => markIn()}>Start here{!touch && <kbd>I</kbd>}</button>
        <button className="nle-act !flex-row !min-h-0" onClick={() => markOut()}>End here{!touch && <kbd>O</kbd>}</button>
        <button className="nle-act !flex-row !min-h-0" disabled={a === 0 && b === dur} onClick={() => setPart([0, dur])}>Whole file</button>
      </div>
      <div className="src-ways">{WAYS.filter(([k]) => !audio || k === 'insert').map(([k, l, what, ic]) => (
        <button key={k} disabled={bad} onClick={() => { el.current?.pause(); if (place(a, b, k)) close() }}>{ic}<span><b>{audio ? 'Add at the playhead' : l}</b><small>{audio ? 'On a sound track.' : what}</small></span></button>))}</div>
    </div>
  </div>
}
