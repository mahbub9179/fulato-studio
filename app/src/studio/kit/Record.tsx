/** Recording: the screen with the camera in a corner, the teleprompter, a room for guests, and streams that come in over the network. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Check as Tick, Copy, FlipHorizontal2, Pause, Play, RotateCcw } from 'lucide-react'
import { toast } from '../../api'
import { sendFile, toWav, uid } from '../../Editor'
import type { Media, Ovl, Project } from '../host'
import { newClip } from '../cuts'
import { tr } from '../menu/i18n'
import { Btn, Check, Pick, Row, Win } from '../menu/Win'
import { prodOf, withProd } from '../prod/data'
import { lengthOf } from '../prod/make'
import { Empty, Going, Num, Sel, Text, type P } from '../prod/ui'
import { ask, kit, lane, useKit } from './data'
import { Float } from './Float'
import { finish, OPTS, pause, recSecs, start, useRec, type Opts } from './rec'
import { float, unfloat, useKept } from './store'
import { Slide } from './ui'

const clock = (s: number) => { const n = Math.max(0, Math.floor(s)); return `${n >= 3600 ? Math.floor(n / 3600) + ':' : ''}${String(Math.floor(n / 60) % 60).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}` }
export const useTick = (on: boolean, ms = 250) => { const [, f] = useState(0); useEffect(() => { if (!on) return; const h = setInterval(() => f((x) => x + 1), ms); return () => clearInterval(h) }, [on, ms]) }
const Pic = ({ s, mute = true, name }: { s: MediaStream | null; mute?: boolean; name: string }) => { const v = useRef<HTMLVideoElement>(null); useEffect(() => { if (v.current && v.current.srcObject !== s) v.current.srcObject = s }, [s]); return <video ref={v} autoPlay playsInline muted={mute} aria-label={name} /> }

// ── screen and camera ──
export function RecordWin({ E, close }: P) {
  const [o, set] = useKept<Opts>('rec', OPTS), st = useRec((s) => s.st), [cams, setCams] = useState<[string, string][]>([]), can = !!navigator.mediaDevices?.getDisplayMedia, p = E.p as Project, both = o.screen && o.cam && can
  useEffect(() => { void navigator.mediaDevices?.enumerateDevices().then((l) => setCams(l.filter((d) => d.kind === 'videoinput' && d.deviceId).map((d, i) => [d.deviceId, d.label || `${tr('Camera')} ${i + 1}`]))).catch(() => {}) }, [st])
  const go = async (prompt = false) => { const n = { ...o, screen: o.screen && can }; close(); float('rec'); if (prompt) float('tele', 'go'); if (!(await start(E, n))) { unfloat('rec') } }
  const box = { tl: [0, 0], tr: [1, 0], bl: [0, 1], br: [1, 1] }[o.corner], w = o.size * 100
  return <Win title="Screen and Camera" close={close} foot={<><span className="pr-sum">{tr('Each one becomes a file and a track of its own.')}</span><Btn l="Cancel" on={close} /><Btn l="Record with Teleprompter" off={!!st || !(o.cam || o.mic || (o.screen && can))} on={() => void go(true)} /><Btn l="Record" main off={!!st || !(o.cam || o.mic || (o.screen && can))} on={() => void go()} /></>}>
    <Row l="Record"><Check v={o.screen && can} set={(v) => can && set({ screen: v })} l="Screen" /><Check v={o.cam} set={(v) => set({ cam: v })} l="Camera" /><Check v={o.mic} set={(v) => set({ mic: v })} l="Microphone" /></Row>
    {!can && <p className="kt-hint">{tr('This device cannot record its screen. Choose the camera instead.')}</p>}
    {o.cam && cams.length > 1 && <Row l="Camera"><Sel label="Camera" v={o.camId} l={[['', 'Default'], ...cams]} set={(v) => set({ camId: v })} /></Row>}
    <Row l="Countdown"><Pick label="Countdown" v={o.count} l={[[0, 'Off'], [3, '3 s'], [5, '5 s'], [10, '10 s']]} set={(v) => set({ count: v })} /></Row>
    {both && <><div className="kt-pip" style={{ aspectRatio: `${p.w} / ${p.h}` }} aria-hidden><span>{tr('Screen')}</span><i className={o.round ? 'is-round' : ''} style={{ width: `${w}%`, [box[0] ? 'right' : 'left']: '3%', [box[1] ? 'bottom' : 'top']: '4%' }}>{tr('Camera')}</i></div>
      <Row l="Camera corner"><Pick label="Camera corner" v={o.corner} l={[['tl', 'Top left'], ['tr', 'Top right'], ['bl', 'Bottom left'], ['br', 'Bottom right']]} set={(v) => set({ corner: v })} /></Row>
      <Row l="Camera size"><Slide label="Camera size" v={o.size} min={0.12} max={0.5} set={(v) => set({ size: v })} say={(v) => `${Math.round(v * 100)}%`} /></Row>
      <Row l="Corners"><Check v={o.round} set={(v) => set({ round: v })} l="Rounded corners" /></Row></>}
    {o.screen && can && <Row l="Zoom on clicks" note={E.phone ? undefined : 'Works on the PC that runs Fulato Studio, when the whole main screen is recorded. Every zoom is a keyframe you can change later.'}><Pick label="Zoom on clicks" v={o.zoom} l={[[1, 'Off'], [1.35, 'Light'], [1.7, 'Medium'], [2.3, 'Close']]} set={(v) => set({ zoom: v })} /></Row>}
    <Row l="Afterwards"><Check v={o.place} set={(v) => set({ place: v })} l="Put the recording at the end of the timeline" /></Row>
  </Win>
}
/** The small bar that stays while something is recorded. */
export function RecBar() {
  const s = useRec(); useTick(s.st === 'on'); useEffect(() => { if (!s.st) unfloat('rec') }, [s.st]); if (!s.st) return null
  return <Float id="rec" title="Recording" close={() => finish()} w={320} h={118} out={false}>
    {s.st === 'count' ? <div className="kt-count" role="timer" aria-live="assertive">{s.left}</div> : s.st === 'save' ? <p className="kt-hint" role="status">{tr(s.step || 'Saving the recording')}</p> : s.st === 'ask' ? <p className="kt-hint" role="status">{tr('Choose what may be recorded in the window of the browser.')}</p>
      : <div className="kt-recbar"><i className={s.st === 'on' ? 'is-on' : ''} /><b role="timer">{clock(recSecs())}</b><span className="flex-1" /><Btn l={s.st === 'on' ? 'Pause' : 'Go on'} on={pause} /><Btn l="Stop" main on={finish} /></div>}
  </Float>
}

// ── teleprompter ──
type Tele = { wpm: number; fs: number; flip: boolean; flop: boolean; count: number; wide: number; dock: boolean; line: number }
const TELE: Tele = { wpm: 140, fs: 44, flip: false, flop: false, count: 3, wide: 0.86, dock: false, line: 0.3 }
export function TeleWin({ E, arg, close }: P) {
  const p = E.p as Project, [o, set] = useKept<Tele>('tele', TELE), said = (prodOf(p).tele || []).join('\n'), [edit, setEdit] = useState(!said), [x, setX] = useState(said), [run, setRun] = useState(false), [left, setLeft] = useState(0)
  const view = useRef<HTMLDivElement>(null), roll = useRef<HTMLDivElement>(null), at = useRef(0), last = useRef({ o, run }); last.current = { o, run }
  const store = () => { const l = x.replace(/\r/g, '').split('\n').flatMap((s) => (s.length > 3900 ? s.match(/[\s\S]{1,3900}(\s|$)/g) || [s] : [s])), q = E.pRef.current as Project; if (l.join('\n') !== (prodOf(q).tele || []).join('\n')) E.commit(withProd(q, { tele: l.length > 1 || l[0] ? l : undefined }), undefined, true) }
  const fromScript = () => { const l = (prodOf(p).script || []).map((s: any) => String(s.text || s.t || '')).filter(Boolean); if (l.length) setX(l.join('\n')); else toast('There is no script in this project yet. Write one in Production, Script and Paper Edit.', false) }
  const begin = () => { if (!x.trim()) { setEdit(true); return } store(); setEdit(false); const n = last.current.o.count; if (!n) return setRun(true); setLeft(n) }
  useEffect(() => { if (!left) return; const h = setTimeout(() => { if (left === 1) { setLeft(0); setRun(true) } else setLeft(left - 1) }, 1000); return () => clearTimeout(h) }, [left])
  // starts together with a recording
  const rec = useRec((s) => s.st), was = useRef(rec); useEffect(() => { if (arg === 'go' && rec === 'on' && was.current !== 'on' && !edit) { at.current = 0; setRun(true) } if (was.current === 'on' && rec !== 'on') setRun(false); was.current = rec }, [rec, arg, edit])
  const words = useMemo(() => Math.max(1, x.split(/\s+/).filter(Boolean).length), [x])
  useEffect(() => {
    let id = 0, t = performance.now(); const w = view.current?.ownerDocument.defaultView || window
    const f = (n: number) => { const r = roll.current, v = view.current, { o: q, run: on } = last.current; if (r && v) { const len = r.scrollHeight; if (on) { at.current += (Math.min(0.2, (n - t) / 1000) * (q.wpm / 60) * len) / words; if (at.current > len) { at.current = len; setRun(false) } } r.style.transform = `translateY(${(v.clientHeight * q.line - at.current).toFixed(1)}px)` } t = n; id = w.requestAnimationFrame(f) }
    id = w.requestAnimationFrame(f); return () => w.cancelAnimationFrame(id)
  }, [words, edit])
  const key = (e: React.KeyboardEvent) => { if (edit || (e.target as HTMLElement).closest('input,select')) return; const k = e.key; if (k === ' ') { e.preventDefault(); e.stopPropagation(); run ? setRun(false) : begin() } else if (k === 'ArrowUp' || k === 'ArrowDown') { if (e.altKey) return; e.preventDefault(); set({ wpm: Math.max(40, Math.min(320, o.wpm + (k === 'ArrowUp' ? 5 : -5))) }) } else if (k === 'ArrowLeft' || k === 'ArrowRight') { if (e.altKey) return; at.current = Math.max(0, at.current + (k === 'ArrowRight' ? 1 : -1) * o.fs * 1.4) } else if (k === 'Home') at.current = 0 }
  return <Float id="tele" title="Teleprompter" close={() => { store(); close() }} w={620} h={420} dock={o.dock} tools={<button type="button" className="fm-btn is-quiet" aria-pressed={o.dock} onClick={() => set({ dock: !o.dock })}>{tr(o.dock ? 'Float' : 'Dock at the top')}</button>}
    foot={edit ? <><Btn l="From the Script" on={fromScript} /><span className="flex-1" /><span className="pr-sum">{`${words} ${tr('words')}, ${clock((words / o.wpm) * 60)}`}</span><Btn l="Done" main off={!x.trim()} on={() => { store(); setEdit(false); at.current = 0 }} /></>
      : <div className="kt-tele-f"><button type="button" className="fm-btn is-main" onClick={() => (run || left ? (setRun(false), setLeft(0)) : begin())}>{run || left ? <Pause size={14} /> : <Play size={14} />}{tr(run || left ? 'Pause' : 'Start')}</button><button type="button" className="nle-icon" title={tr('Back to the start')} aria-label={tr('Back to the start')} onClick={() => { at.current = 0 }}><RotateCcw size={15} /></button>
        <label><span>{tr('Speed')}</span><input type="range" min={40} max={320} step={5} value={o.wpm} aria-label={tr('Speed')} onChange={(e) => set({ wpm: +e.target.value })} /><output>{o.wpm}</output></label><label><span>{tr('Size')}</span><input type="range" min={18} max={140} step={2} value={o.fs} aria-label={tr('Size')} onChange={(e) => set({ fs: +e.target.value })} /><output>{o.fs}</output></label>
        <label><span>{tr('Width')}</span><input type="range" min={0.3} max={1} step={0.02} value={o.wide} aria-label={tr('Width')} onChange={(e) => set({ wide: +e.target.value })} /></label>
        <Sel label="Countdown" v={o.count} l={[[0, 'No countdown'], [3, '3 s'], [5, '5 s'], [10, '10 s']]} set={(v) => set({ count: +v })} />
        <button type="button" className="nle-icon" aria-pressed={o.flip} title={tr('Mirror for a glass prompter')} aria-label={tr('Mirror for a glass prompter')} onClick={() => set({ flip: !o.flip })}><FlipHorizontal2 size={15} /></button><Btn l="Edit Text" on={() => { setRun(false); setEdit(true) }} /></div>}>
    <div className="kt-tele" onKeyDown={key} tabIndex={edit ? -1 : 0} data-first aria-label={tr('Teleprompter. Space starts and stops, the arrow keys change speed and place.')}>
      {edit ? <textarea dir="auto" aria-label={tr('Text of the teleprompter')} placeholder={tr('Write or paste what you want to say.')} value={x} onChange={(e) => setX(e.target.value)} onBlur={store} />
        : <div ref={view} className="kt-tele-v" style={{ transform: o.flip ? 'scaleX(-1)' : undefined }}><div ref={roll} dir="auto" style={{ fontSize: o.fs, width: `${o.wide * 100}%` }}>{x}</div><i style={{ top: `${o.line * 100}%` }} aria-hidden /></div>}
      {left > 0 && <div className="kt-count is-over" role="timer" aria-live="assertive">{left}</div>}
    </div></Float>
}

// ── guests ──
type Person = { id: string; name: string; here: boolean; up: number }
type FileOf = { me: string; take: number; name: string; size: number; done: boolean; added: boolean }
export function RoomWin({ E, close }: P) {
  const [set, keepSet] = useKept('room', { stun: '', base: '', split: true }), [links, setLinks] = useState<string[]>([]), [who, setWho] = useState<Person[]>([]), [files, setFiles] = useState<FileOf[]>([]), [rec, setRec] = useState<{ take: number; at: number } | null>(null), [mine, setMine] = useState<MediaStream | null>(null), [their, setTheir] = useState<Record<string, MediaStream>>({}), [qr, setQr] = useState(''), [open, setOpen] = useState(false), [own, setOwn] = useState<{ media: string; at: number; take: number }[]>([])
  const pc = useRef<Record<string, RTCPeerConnection & { wait?: any[] }>>({}), me = useRef<MediaStream | null>(null), r = useRef<{ r: MediaRecorder; l: Blob[]; at: number; take: number } | null>(null), skew = useRef(0), alive = useRef(false), cfg = useRef(set); cfg.current = set
  const say = (to: string, d: any) => kit('roomsend', { to, d }).catch(() => {})
  const peer = (id: string) => {
    pc.current[id]?.close(); const p = (pc.current[id] = new RTCPeerConnection({ iceServers: cfg.current.stun ? [{ urls: cfg.current.stun }] : [] }) as any); p.wait = []; me.current?.getTracks().forEach((t) => p.addTrack(t, me.current!))
    p.ontrack = (e: RTCTrackEvent) => setTheir((x) => ({ ...x, [id]: e.streams[0] })); p.onicecandidate = (e: RTCPeerConnectionIceEvent) => e.candidate && void say(id, { t: 'ice', c: e.candidate }); return p as RTCPeerConnection & { wait: any[] }
  }
  const hear = async (x: any) => {
    const id = x.from, d = x.d || {}
    if (d.t === 'hello') { const p = peer(id); if (!me.current) { p.addTransceiver('video', { direction: 'recvonly' }); p.addTransceiver('audio', { direction: 'recvonly' }) } await p.setLocalDescription(await p.createOffer()); void say(id, { t: 'sdp', s: p.localDescription }) }
    else if (d.t === 'sdp') { const p: any = d.s.type === 'offer' ? peer(id) : pc.current[id]; if (!p) return; await p.setRemoteDescription(d.s); for (const c of p.wait.splice(0)) await p.addIceCandidate(c).catch(() => {}); if (d.s.type === 'offer') { await p.setLocalDescription(await p.createAnswer()); void say(id, { t: 'sdp', s: p.localDescription }) } }
    else if (d.t === 'ice') { const p: any = pc.current[id]; if (!p) return; if (p.remoteDescription) await p.addIceCandidate(d.c).catch(() => {}); else p.wait.push(d.c) }
  }
  const enter = async () => {
    try { me.current = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: false } }) } catch { try { me.current = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true } }) } catch { me.current = null; toast('Without a camera and microphone only the guests are recorded.', false) } }
    setMine(me.current); const o = await ask<{ links: string[] }>('room', { stun: set.stun.trim(), base: set.base.trim() }); if (!o) { me.current?.getTracks().forEach((t) => t.stop()); setMine(null); return }
    setLinks(o.links); setOpen(true); alive.current = true; let after = 0, k = 0
    const poll = async () => { if (!alive.current) return; try { const s = await kit<any>('roomstate', { after }); k = 0; after = s.n; skew.current = s.time - Date.now() / 1000; setWho(s.who.filter((w: Person) => w.id !== 'host')); setFiles(s.files); setRec(s.rec); for (const x of s.l) await hear(x).catch(() => {}) } catch { if (++k > 8) { alive.current = false; toast('The room was closed.', false); return } } setTimeout(poll, 700) }; void poll()
  }
  useEffect(() => { if (links[0]) void import('qrcode').then((q) => q.default.toDataURL(links[0], { margin: 1, width: 168 })).then(setQr).catch(() => {}) }, [links])
  const leave = () => { alive.current = false; Object.values(pc.current).forEach((p) => p.close()); pc.current = {}; if (r.current?.r.state === 'recording') r.current.r.stop(); me.current?.getTracks().forEach((t) => t.stop()) }
  useEffect(() => leave, [])
  const record = async () => {
    const o = await ask<{ rec: { take: number; at: number } | null; time: number }>('roomrec', { on: !rec }); if (!o) return; setRec(o.rec)
    if (o.rec && me.current) {
      const take = o.rec.take, w = Math.max(0, (o.rec.at - o.time) * 1000); setTimeout(() => {
        const v = me.current!.getVideoTracks().length > 0, t = (v ? ['video/webm;codecs=vp9,opus', 'video/webm'] : ['audio/webm']).find((x) => MediaRecorder.isTypeSupported(x)), q = { r: new MediaRecorder(me.current!, { ...(t ? { mimeType: t } : {}), videoBitsPerSecond: 8e6, audioBitsPerSecond: 256_000 }), l: [] as Blob[], at: 0, take }
        q.r.ondataavailable = (e) => { if (e.data.size) q.l.push(e.data) }; q.r.onstop = async () => { if (!q.l.length) return; try { const n = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-'), b = new Blob(q.l, { type: q.r.mimeType }), { id, ...m } = (await sendFile(v ? new File([b], `Camera host ${n}.webm`, { type: 'video/webm' }) : new File([await toWav(b)], `Host ${n}.wav`), v ? `Camera host ${n}.webm` : `Host ${n}.wav`)).media; E.addMedia({ id, ...m }); setOwn((x) => [...x, { media: id, at: q.at, take }]) } catch (e: any) { toast(String(e?.message || e), false) } }
        q.at = Date.now() / 1000 + skew.current; q.r.start(1000); r.current = q }, w)
    } else if (r.current?.r.state === 'recording') r.current.r.stop()
  }
  const { job, start: run, stop } = useKit((res) => {
    const l: { media: Media & { id: string }; at: number; take: number }[] = res.l; for (const x of l) E.addMedia(x.media)
    let p = E.pRef.current as Project, n = 0
    for (const take of [...new Set(l.map((x) => x.take))].sort((a, b) => a - b)) {
      const all = [...own.filter((x) => x.take === take).map((x) => ({ id: x.media, m: (E.media as any)[x.media] as Media, at: x.at })), ...l.filter((x) => x.take === take).map((x) => ({ id: x.media.id, m: x.media as Media, at: x.at }))].filter((x) => x.m); if (!all.length) continue; n += all.length
      const t0 = lengthOf(p), first = all[0], z = Math.max(...all.map((x) => x.at)), len = Math.max(0.5, Math.min(...all.map((x) => x.at + x.m.duration)) - z), cut = (x: (typeof all)[number]) => +(z - x.at).toFixed(3), lk = uid(), cols = all.length > 2 ? 2 : all.length, rows = Math.ceil(all.length / cols), w = 1 / cols
      p = { ...p, clips: [...p.clips, { ...newClip(first.id, cut(first), +(cut(first) + len).toFixed(3), p, first.m), lk, ...(set.split && all.length > 1 ? { tf: { op: 0 } as any } : {}) }] }
      const at = (i: number): Partial<Ovl> => ({ x: (i % cols + 0.5) * w, y: (Math.floor(i / cols) + 0.5) / rows, w: +(w * 0.97).toFixed(3) }); let q = p.overlays
      all.forEach((x, i) => { if (!i && !(set.split && all.length > 1)) return; if (x.m.kind === 'audio') { p = { ...p, audio: [...p.audio, { id: uid(), media: x.id, start: t0, in: cut(x), out: +(cut(x) + len).toFixed(3), volume: 1, lk }] }; return } const o = { id: uid(), media: x.id, start: t0, dur: +len.toFixed(3), in: cut(x), x: 0.82, y: 0.2 + 0.2 * (i - 1), w: 0.28, opacity: 1, round: true, anim: 'none', volume: i ? 1 : 0, key: '', keyStrength: 0.15, lk, ...(set.split ? at(i) : {}) } as Ovl; o.row = lane({ ...p, overlays: q }, t0, t0 + len); q = [...q, o] })
      p = { ...p, overlays: q }
    }
    if (n) { E.commit(p, undefined, false, true); toast(`${n} recordings added, lined up on tracks of their own`) }
  })
  const ready = files.filter((f) => f.done && !f.added).length, busy = files.some((f) => !f.done), copy = (t: string) => void navigator.clipboard.writeText(t).then(() => toast('Link copied')).catch(() => toast('Copy the link by hand.', false)); useTick(!!rec, 500)
  return <Win title="Guest Room" size="is-l" close={() => { if (rec) return toast('Stop the recording first.', false); leave(); close() }} foot={!open ? <><Btn l="Cancel" on={close} /><Btn l="Open the Room" main on={() => void enter()} /></> : job ? <Going job={job} stop={stop} /> : <>
    <span className="pr-sum">{rec ? `${tr('Recording')} ${clock(Date.now() / 1000 + skew.current - rec.at)}` : busy ? tr('The recordings of the guests are still arriving.') : ''}</span><Btn l="Close the Room" off={!!rec} on={() => { void kit('roomclose').catch(() => {}); leave(); close() }} /><Btn l={`${tr('Add to Timeline')}${ready ? ` (${ready})` : ''}`} off={!ready || !!rec} on={() => void run('roomadd', {})} /><Btn l={rec ? 'Stop' : 'Record'} main on={() => void record()} /></>}>
    {!open ? <><p className="kt-hint">{tr('Everyone is recorded on their own device in full quality; only the preview goes over the network. Guests on the same network open the link in a browser. For guests elsewhere, give the public address of your own tunnel or server.')}</p>
      <Row l="Public address" note="Only needed for guests outside your network."><Text label="Public address" ph="https://studio.example.com" v={set.base} set={(v) => keepSet({ base: v })} /></Row><Row l="STUN server" note="Helps two devices find each other over the internet. Empty: only the local network."><Text label="STUN server" ph="stun:example.com:3478" v={set.stun} set={(v) => keepSet({ stun: v })} /></Row>
      <Row l="On the timeline"><Pick label="On the timeline" v={set.split ? 1 : 0} l={[[1, 'Side by side'], [0, 'Host large, guests small']]} set={(v) => keepSet({ split: !!v })} /></Row></>
      : <div className="kt-room"><div className="kt-tiles">{mine && <figure><Pic s={mine} name={tr('You')} /><figcaption>{tr('You')}</figcaption></figure>}{who.filter((w) => w.here).map((w) => <figure key={w.id}>{their[w.id] ? <Pic s={their[w.id]} mute={false} name={w.name} /> : <span>{tr('Connecting')}</span>}<figcaption>{w.name || tr('Guest')}{w.up > 0 && <small>{`${w.up} MB`}</small>}</figcaption></figure>)}</div>
        <aside><h4 className="pr-h">{tr('Invite')}</h4>{qr && <img src={qr} width={148} height={148} alt={tr('Code with the link of the room')} />}{links.map((l) => <button key={l} type="button" className="kt-link" title={tr('Copy')} onClick={() => copy(l)}><span>{l}</span><Copy size={13} /></button>)}<p className="kt-hint">{tr('The browser of a guest may warn about the certificate of your PC once.')}</p>
          {files.length > 0 && <><h4 className="pr-h">{tr('Recordings')}</h4><div className="kt-list">{files.map((f) => <div key={f.me + f.take}><b>{`${f.name}, ${tr('take')} ${f.take}`}</b><span>{(f.size / 1e6).toFixed(1)} MB</span>{f.done && <Tick size={14} aria-label={tr('Arrived')} />}</div>)}</div></>}</aside></div>}
  </Win>
}

// ── streams over the network ──
export function LiveWin({ E, close }: P) {
  const [o, set] = useKept('live', { kind: 'srt', port: 9710, lat: 200, url: '' }), [s, setS] = useState<any>(null), [busy, setBusy] = useState(false), [ndi, setNdi] = useState<boolean | null>(null), run = !!s?.on
  useEffect(() => { let on = true; const f = async () => { const r = await kit<any>('livestate').catch(() => null); if (!on) return; if (r) setS(r); setTimeout(() => on && void f(), 1000) }; void f(); void kit<any>('adapters').then((r) => setNdi(r.l.find((x: any) => x.id === 'ndi')?.ready || false)).catch(() => {}); return () => { on = false } }, [])
  const go = async () => { setBusy(true); const r = await ask('livestart', o); if (r) setS(r); setBusy(false) }
  const end = async () => { setBusy(true); const r = await ask<{ media: any }>('livestop'); setBusy(false); setS(null); if (!r) return; if (!r.media) return toast('Nothing arrived, so nothing was saved.', false); const { id, ...m } = r.media; E.addMedia(r.media); const q = E.pRef.current as Project, at = lengthOf(q); E.commit({ ...q, clips: [...q.clips, newClip(id, 0, m.duration, q, m as Media)] }, undefined, false, true); E.seek(at); toast('The stream was saved and added to the timeline') }
  const copy = (t: string) => void navigator.clipboard.writeText(t).then(() => toast('Address copied')).catch(() => {})
  return <Win title="Live Input" close={close} foot={<><span className="pr-sum">{run && s.here ? `${clock(s.secs)}, ${(s.size / 1e6).toFixed(1)} MB` : ''}</span><Btn l="Close" on={close} />{run ? <Btn l="Stop and Add to Timeline" main off={busy} on={() => void end()} /> : <Btn l="Start Receiving" main off={busy || (o.kind === 'url' && !o.url.trim()) || (o.kind === 'ndi' && (!ndi || !o.url.trim()))} on={() => void go()} />}</>}>
    {!run ? <><Row l="What arrives"><Sel label="What arrives" v={o.kind} l={[['srt', 'SRT (encrypted)'], ['rtmp', 'RTMP, from OBS or a phone app'], ['url', 'A stream address'], ['ndi', 'NDI']]} set={(v) => set({ kind: v, port: v === 'rtmp' ? 1935 : 9710 })} /></Row>
      {(o.kind === 'srt' || o.kind === 'rtmp') && <Row l="Port"><Num label="Port" v={o.port} min={1024} max={65000} set={(v) => set({ port: v })} /></Row>}{o.kind === 'srt' && <Row l="Delay" note="A longer delay hides a bad network."><Num label="Delay" v={o.lat} min={20} max={8000} step={20} u="ms" set={(v) => set({ lat: v })} /></Row>}
      {o.kind === 'url' && <Row l="Address"><Text label="Address" ph="rtsp://192.168.1.20/stream" v={o.url} set={(v) => set({ url: v })} /></Row>}
      {o.kind === 'ndi' && <><Row l="NDI source"><Text label="NDI source" ph="CAMERA-PC (OBS)" v={o.url} set={(v) => set({ url: v })} /></Row>{!ndi && <p className="kt-hint">{tr('NDI needs a small bridge program, because its licence does not allow it inside Fulato Studio.')} <button type="button" className="pr-link" onClick={() => E.ask('links')}>{tr('Open Connections')}</button></p>}</>}
      <p className="kt-hint">{tr('The picture is saved exactly as it arrives, without new compression.')}</p></>
      : <div className="kt-live">{s.pic ? <img src={`data:image/jpeg;base64,${s.pic}`} alt={tr('The stream now')} /> : <Empty>{tr('Waiting for the picture.')}</Empty>}
        {!s.here && s.show?.length > 0 && <><p className="kt-hint">{tr('Send your stream to this address:')}</p>{s.show.map((x: string) => <button key={x} type="button" className="kt-link" title={tr('Copy')} onClick={() => copy(x)}><span>{x}</span><Copy size={13} /></button>)}</>}{s.say && <p className="kt-hint is-bad">{s.say}</p>}</div>}
  </Win>
}

