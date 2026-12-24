import { useState } from 'react'
import { Loader2, MapPin, ScanFace, Trash2, Video } from 'lucide-react'
import { post, toast } from '../api'
import { gid } from '../gfx/graph'
import type { Obj3 } from '../gfx/scene3d'
import { setView, useView } from './view'
import type { Work } from './work'

/** The file behind the picture being worked on: its part, speed, and how it sits in the frame. */
function source(w: Work) {
  const o = w.target.s === 'ovl' ? w.p.overlays.find((x) => x.id === w.target.id) : undefined, c = w.clip
  if (o) return { mid: o.media, a: o.in || 0, b: (o.in || 0) + o.dur, sp: 1, sw: 1, sh: 1, ox: 0, oy: 0 }
  if (!c) return null
  const m = w.media[c.media], ar = w.p.w / w.p.h, mr = (m?.w || 16) / (m?.h || 9), k = c.fit === 'contain' ? Math.min(ar / mr, 1) : Math.max(ar / mr, 1), sw = (mr * k) / ar
  if (c.fit === 'fill') return { mid: c.media, a: c.in, b: c.out, sp: c.speed, sw: 1, sh: 1, ox: 0, oy: 0 }
  return { mid: c.media, a: c.in, b: c.out, sp: c.speed, sw, sh: k, ox: (1 - sw) * ((c as any).fx ?? 0.5), oy: (1 - k) * ((c as any).fy ?? 0.5) }
}
const old = (e: any) => { const m = String(e?.message || e); toast(/not found/i.test(m) && !/media/i.test(m) ? 'Close Fulato Studio and open it again to use this tool.' : m, false) }

/** Finds the face through the clip, so the face tools stay on it. */
export function FaceTrack({ w }: { w: Work }) {
  const n = w.node!, rows: number[][] = n.p.trk || [], [busy, setBusy] = useState(false)
  const go = async () => {
    const s = source(w); if (!s) return; const still = w.media[s.mid]?.kind === 'image'; setBusy(true)
    try {
      const r = await post('/api/video/studio/smart/face', { media: s.mid, t0: s.a, t1: s.b })
      const trk = (r.path as number[][]).map((q) => [still ? 0 : +((q[0] - s.a) / s.sp).toFixed(3), ...q.slice(1).map((v, i) => +(i % 2 ? s.oy + v * s.sh : s.ox + v * s.sw).toFixed(4))])
      w.now({ p: { ...n.p, trk } }); toast('The face was found')
    } catch (e) { old(e) } finally { setBusy(false) }
  }
  return <div className="st-box"><div className="flex items-center gap-1.5"><button className={`hud-btn flex-1 justify-center ${rows.length ? '' : 'is-main'}`} disabled={busy} onClick={() => void go()}>{busy ? <Loader2 size={13} className="animate-spin" /> : <ScanFace size={13} />}{busy ? 'Following the face…' : rows.length ? 'Find the face again' : 'Find the face'}</button>
    {rows.length > 0 && <button className="nle-icon" title="Forget the face" onClick={() => w.now({ p: { ...n.p, trk: [] } })}><Trash2 size={14} /></button>}</div>
    <p>{rows.length ? 'The largest face is followed. Move the sliders below.' : 'Find the face first; the sliders below then work on it.'}</p></div>
}

/** Works out how the camera moved, so 3D things stand still in the filmed place. */
export function CameraTrack({ w }: { w: Work }) {
  const n = w.node!, rows: number[][] = n.p.cam || [], [busy, setBusy] = useState(false), [note, setNote] = useState(''), v = useView(), on = v.tool === 'anchor', list: Obj3[] = n.p.ob || []
  const go = async () => {
    const s = source(w); if (!s || w.media[s.mid]?.kind !== 'video') return toast('Camera tracking works on video clips.', false); setBusy(true)
    try {
      const r = await post('/api/video/studio/smart/camera', { media: s.mid, t0: s.a, t1: s.b })
      const cam = (r.cam as number[][]).map((q) => [+((q[0] - s.a) / s.sp).toFixed(3), ...q.slice(1)]), fov = +((2 * Math.atan(Math.tan((r.fov * Math.PI) / 360) / s.sh) * 180) / Math.PI).toFixed(3)
      const dots = (r.points as number[][]).map((q) => q.slice(0, 3)), mid = [...dots].sort((a, b) => a[2] - b[2])[dots.length >> 1]
      const ob = list.length ? list : [{ id: gid(), t: 'text' as const, tx: 'Text', c: '#ffffff', s: 0.6, x: mid[0], y: mid[1], z: mid[2] }]
      w.now({ p: { ...n.p, cam, dots, fov, bg: true, ob } }); setNote(`View angle ${r.fov.toFixed(1)}°, error ${r.error.toFixed(2)} px`)
      toast('Camera found. Choose what stands where.')
    } catch (e) { old(e) } finally { setBusy(false) }
  }
  return <div className="st-box space-y-1.5"><div className="flex items-center gap-1.5"><button className="hud-btn flex-1 justify-center" disabled={busy} onClick={() => void go()}>{busy ? <Loader2 size={13} className="animate-spin" /> : <Video size={13} />}{busy ? 'Working out the camera…' : rows.length ? 'Track the camera again' : 'Track the camera'}</button>
    {rows.length > 0 && <button className="nle-icon" title="Forget the camera track" onClick={() => { setView({ tool: '' }); w.now({ p: { ...n.p, cam: [], dots: [] } }) }}><Trash2 size={14} /></button>}</div>
    {rows.length > 0 && <button className="hud-btn w-full justify-center" aria-pressed={on} onClick={() => setView({ tool: on ? '' : 'anchor' })}><MapPin size={13} />{on ? 'Done' : 'Put the chosen object on a point'}</button>}
    <p>{rows.length ? note || 'The scene moves with the filmed camera. The camera settings below are not used.' : 'For a clip whose camera moves sideways, forward or around something. 3D objects then stand still in the filmed place.'}</p></div>
}
