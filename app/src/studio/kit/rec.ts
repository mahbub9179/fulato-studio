/** Records the screen, the camera and the microphone at the same moment, each into a file of its own, and lays them on the timeline. */
import { create } from 'zustand'
import { toast } from '../../api'
import { sendFile, toWav, uid } from '../../Editor'
import type { Clip, Media, Ovl, Project } from '../host'
import { newClip } from '../cuts'
import { micOf } from '../menu/prefs'
import { lengthOf } from '../prod/make'
import { freeRow } from '../prod/split'
import { kit, lane } from './data'
import { clicks, zooms, type Dot } from './zoom'

export type Opts = { screen: boolean; cam: boolean; mic: boolean; count: number; corner: 'tl' | 'tr' | 'bl' | 'br'; size: number; round: boolean; zoom: number; hold: number; place: boolean; camId: string }
export const OPTS: Opts = { screen: true, cam: true, mic: true, count: 3, corner: 'br', size: 0.24, round: true, zoom: 1.7, hold: 2.2, place: true, camId: '' }
type What = 'screen' | 'cam' | 'mic'
type Part = { what: What; r: MediaRecorder; s: MediaStream; l: Blob[] }
type State = { st: '' | 'ask' | 'count' | 'on' | 'pause' | 'save'; left: number; t0: number; gone: number; since: number; what: What[]; step: string }
export const useRec = create<State>(() => ({ st: '', left: 0, t0: 0, gone: 0, since: 0, what: [], step: '' }))
/** Seconds recorded so far, without the pauses. */
export const recSecs = () => { const s = useRec.getState(); return s.st === 'on' || s.st === 'pause' ? ((s.st === 'pause' ? s.since : performance.now()) - s.t0 - s.gone) / 1000 : 0 }
let parts: Part[] = [], stopped = 0, end: (() => void) | null = null, stopCount = false
const mime = (v: boolean) => (v ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'] : ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']).find((x) => MediaRecorder.isTypeSupported(x))
const drop = () => { parts.forEach((p) => p.s.getTracks().forEach((t) => t.stop())); parts = [] }

/** Picture in picture: where the camera sits. */
export function corner(o: Pick<Opts, 'corner' | 'size'>, p: { w: number; h: number }, m: { w: number; h: number }): { x: number; y: number; w: number } {
  const w = o.size, h = (w * p.w * (m.h || 9)) / (m.w || 16) / p.h, gx = 0.022, gy = (gx * p.w) / p.h; return { w, x: +(o.corner.endsWith('r') ? 1 - gx - w / 2 : gx + w / 2).toFixed(4), y: +(o.corner.startsWith('b') ? 1 - gy - h / 2 : gy + h / 2).toFixed(4) }
}
export type Got = Partial<Record<What, { id: string; m: Media; late: number }>>
/** The recorded files on tracks of their own, linked, starting where the film ends now. */
export function lay(p: Project, g: Got, o: Opts, dots: Dot[]): Project {
  const main = g.screen || g.cam, t0 = lengthOf(p), lk = uid(); if (!main) { if (!g.mic) return p; const d = g.mic.m.duration; return { ...p, audio: [...p.audio, { id: uid(), media: g.mic.id, start: t0, in: 0, out: d, volume: 1, row: freeRow(p.audio, t0, t0 + d), lk }] } }
  const late = main.late, n: Clip = { ...newClip(main.id, 0, main.m.duration, p, main.m), lk }, kf = g.screen && o.zoom > 1 ? zooms(dots, late, main.m.duration, { z: o.zoom, hold: o.hold, move: 0.6 }) : undefined, q: Project = { ...p, clips: [...p.clips, { ...n, ...(kf ? { kf } : {}) }] }
  const spot = (x: { m: Media; late: number }) => { const a = x.late - late, i = a < 0 ? -a : 0; return { start: +(t0 + Math.max(0, a)).toFixed(3), in: +i.toFixed(3), dur: +Math.max(0.2, Math.min(x.m.duration - i, main.m.duration - Math.max(0, a))).toFixed(3) } }
  if (g.screen && g.cam) { const s = spot(g.cam); q.overlays = [...p.overlays, { id: uid(), media: g.cam.id, ...s, ...corner(o, p, g.cam.m), opacity: 1, round: o.round, anim: 'none', volume: 0, key: '', keyStrength: 0.15, row: lane(p, s.start, s.start + s.dur), lk } as Ovl] }
  if (g.mic) { const s = spot(g.mic); q.audio = [...p.audio, { id: uid(), media: g.mic.id, start: s.start, in: s.in, out: +(s.in + s.dur).toFixed(3), volume: 1, row: freeRow(p.audio, s.start, s.start + s.dur), lk }] }
  return q
}

export async function start(E: any, o: Opts): Promise<boolean> {
  if (useRec.getState().st) return false
  useRec.setState({ st: 'ask', what: [], step: '' }); parts = []; stopCount = false; const nav = navigator.mediaDevices
  const no = (m: string) => { drop(); useRec.setState({ st: '' }); toast(m, false); return false }
  const make = (what: What, s: MediaStream) => { const t = mime(what !== 'mic'); parts.push({ what, s, l: [], r: new MediaRecorder(s, { ...(t ? { mimeType: t } : {}), ...(what === 'mic' ? { audioBitsPerSecond: 256_000 } : { videoBitsPerSecond: 12_000_000 }) }) }) }
  let whole = false
  if (o.screen) { if (!nav?.getDisplayMedia) return no('This device cannot record its screen. Choose the camera instead.'); try { const s = await nav.getDisplayMedia({ video: { frameRate: 60 }, audio: true }); whole = (s.getVideoTracks()[0].getSettings() as any).displaySurface === 'monitor'; make('screen', s) } catch { return no('Screen recording did not start.') } }
  if (o.cam) { try { make('cam', await nav.getUserMedia({ video: { ...(o.camId ? { deviceId: { ideal: o.camId } } : {}), width: { ideal: 1920 }, height: { ideal: 1080 } } })) } catch { return no('The camera is not available. Allow it and try again.') } }
  if (o.mic) { try { make('mic', await nav.getUserMedia({ audio: micOf({ echoCancellation: false, noiseSuppression: false, autoGainControl: false }) })) } catch { return no('The microphone is not available. Allow it and try again.') } }
  if (!parts.length) return no('Choose at least one thing to record.')
  for (let n = o.count; n > 0; n--) { if (stopCount) { drop(); useRec.setState({ st: '' }); return false } useRec.setState({ st: 'count', left: n }); await new Promise((r) => setTimeout(r, 1000)) }
  if (stopCount || !parts.length) { drop(); useRec.setState({ st: '' }); return false }
  const t0 = performance.now(), track = o.screen && o.zoom > 1 && whole; if (track) void kit('mouse', { on: true }).catch(() => {})
  const all = parts.map((p) => new Promise<void>((ok) => { p.r.ondataavailable = (e) => { if (e.data.size) p.l.push(e.data) }; p.r.onstop = () => ok(); p.r.onerror = () => ok(); p.r.start(1000) }))
  useRec.setState({ st: 'on', t0, gone: 0, what: parts.map((p) => p.what) }); parts.forEach((p) => { if (p.what !== 'mic') p.s.getVideoTracks()[0].onended = () => finish() })
  void Promise.all(all).then(() => save(E, o, track)); return true
}
export const finish = () => { stopCount = true; const { st } = useRec.getState(); if (st === 'on' || st === 'pause') { stopped = recSecs(); parts.forEach((p) => { if (p.r.state !== 'inactive') p.r.stop() }) } }
export const pause = () => { const s = useRec.getState(); if (s.st === 'on') { parts.forEach((p) => p.r.state === 'recording' && p.r.pause()); useRec.setState({ st: 'pause', since: performance.now() }) } else if (s.st === 'pause') { parts.forEach((p) => p.r.state === 'paused' && p.r.resume()); useRec.setState({ st: 'on', gone: s.gone + performance.now() - s.since }) } }
export const onDone = (f: () => void) => { end = f }

async function save(E: any, o: Opts, track: boolean) {
  const l = parts, gone = useRec.getState().gone; l.forEach((p) => p.s.getTracks().forEach((t) => t.stop())); parts = []; useRec.setState({ st: 'save', step: '' })
  const when = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-'), got: Got = {}; let dots: Dot[] = []
  if (track) { try { dots = (await kit<{ l: Dot[] }>('mouse', { on: false })).l } catch { /* without zooms */ } if (gone > 100) dots = [] } // a pause would put the clicks at the wrong moment
  try {
    for (const p of l) {
      if (!p.l.length) continue; useRec.setState({ step: { screen: 'Saving the screen', cam: 'Saving the camera', mic: 'Saving the microphone' }[p.what] })
      const b = new Blob(p.l, { type: p.r.mimeType }), f = p.what === 'mic' ? new File([await toWav(b)], `Microphone ${when}.wav`, { type: 'audio/wav' }) : new File([b], `${p.what === 'cam' ? 'Camera' : 'Screen'} ${when}.${/mp4/.test(p.r.mimeType) ? 'mp4' : 'webm'}`, { type: p.r.mimeType })
      const { id, ...m } = (await sendFile(f, f.name)).media; E.addMedia({ id, ...m }); // all of them stop at the same moment, so the length says when each one really began
      got[p.what] = { id, m: m as Media, late: Math.max(0, +(stopped - (m as Media).duration).toFixed(3)) }
    }
    if (o.place && Object.keys(got).length) { const q = E.pRef.current as Project, at = lengthOf(q); E.commit(lay(q, got, o, dots), undefined, false, true); E.seek(at); const n = clicks(dots).length; toast(n ? `Recording added to the timeline, with a zoom on ${n} ${n === 1 ? 'click' : 'clicks'}` : 'Recording added to the timeline') } else toast('Recording added to Media')
  } catch (e: any) { toast(String(e?.message || e), false) } finally { useRec.setState({ st: '', what: [], step: '' }); end?.(); end = null }
}
