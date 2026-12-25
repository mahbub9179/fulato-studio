/** Hides faces, number plates, screens and private text, and turns eyes to the camera. Both are nodes in the clip's own graph, so they can be changed later. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { api, toast } from '../../api'
import { clipLen, clipOpts, starts } from '../../Editor'
import { chain, type GNode } from '../../gfx/graph'
import { addNode, getG, setG, type Target } from '../edit'
import type { Clip, Media, Project } from '../host'
import { still } from '../frame'
import { tr } from '../menu/i18n'
import { Btn, Check, Pick, Row, Win } from '../menu/Win'
import { hms } from '../prod/data'
import { Empty, Going, type P } from '../prod/ui'
import { ask, kit, oops, under, useKit } from './data'
import { cover, frameBox, type Seen } from './place'
import { useKept } from './store'
import { Hue, Slide } from './ui'

const KINDS: [string, string][] = [['face', 'Faces'], ['plate', 'Number plates'], ['text', 'Passwords, card numbers and other private text'], ['screen', 'Phones and screens in the picture']]
const NAMES: Record<string, string> = { face: 'Face', plate: 'Number plate', screen: 'Screen', card: 'Card number', email: 'E-mail address', secret: 'Password or key', phone: 'Phone number', mouth: 'Mouth' }
export type Hide = { how: 'blur' | 'pixel' | 'solid'; size: number; col: string; grow: number }
/** Puts the cover over everything that was seen in a clip. What is there all the time shares one node; the rest is switched on and off. */
export function hideIn(p: Project, id: string, m: Media, l: Seen[], o: Hide): Project {
  const i = p.clips.findIndex((c) => c.id === id), c = p.clips[i]; if (!c || !l.length) return p
  const d = clipLen(c), time = (t: number) => (t - c.in) / c.speed, at: Target = { s: 'clip', id }, big = (f: Seen): Seen => { const g = f.kind === 'mouth' ? 0 : o.grow, [x, y, w, h] = f.box; return { ...f, box: [x - (w * g) / 2, y - (h * g) / 2, w * (1 + g), h * (1 + g)] } }
  const make = (g: ReturnType<typeof getG>, f: Seen[], kf?: [number, number][]) => { const [k, q] = o.how === 'blur' ? ['gblur', { r: Math.round(4 + o.size * 96) }] : o.how === 'pixel' ? ['mosaic', { s: Math.round(p.h / (90 - o.size * 78)), st: 'sq', g: 0 }] : ['duo', { a: o.col, b: o.col, c: o.col, amt: 1 }], [n, nid] = addNode(g, k as string, g.n[g.n.length - 1]?.id, q as any); return { ...n, n: n.n.map((x): GNode => (x.id === nid ? { ...x, name: tr(f.length > 1 ? 'Hidden' : NAMES[f[0].kind] || 'Hidden'), win: f.map((y) => ({ ...frameBox(p, c, m, big(y), time), soft: o.how === 'solid' ? 0.005 : 0.04 })), ...(kf ? { kf: { mix: kf } } : {}) } as GNode : x)) } }
  let g = getG(p, at); if (!g.n.length) g = chain([]); const all: Seen[] = [], some: Seen[] = []
  for (const f of l) (m.kind === 'image' || (time(f.a) <= 0.15 && time(f.b) >= d - 0.15) ? all : some).push(f)
  for (let k = 0; k < all.length; k += 8) g = make(g, all.slice(k, k + 8))
  for (const f of some.slice(0, 60)) { const a = Math.max(0, time(f.a) - 0.12), b = Math.min(d, time(f.b) + 0.12); g = make(g, [f], [...(a > 0.02 ? [[0, 0], [+(a - 0.01).toFixed(3), 0]] : []), [+a.toFixed(3), 1], [+b.toFixed(3), 1], ...(b < d - 0.02 ? [[+(b + 0.01).toFixed(3), 0]] : [])] as [number, number][]) }
  return setG(p, at, g)
}
const Shot = ({ E, c, f }: { E: any; c: Clip; f: Seen }) => {
  const mid = c.media, m = E.media[mid] as Media
  const box = useRef<HTMLCanvasElement>(null)
  useEffect(() => { let on = true; void (async () => { const ar = ((m as any).w || 16) / ((m as any).h || 9), t = m.kind === 'image' ? 0 : f.a + Math.min(0.2, (f.b - f.a) / 2), r = await still(mid, m.kind as any, t, { ...clipOpts(E.p, E.media, { ...c, fit: 'fill', gfx: undefined } as Clip, 0, 0, false) }, 960, ar, true).catch(() => null), g = box.current?.getContext('2d'); if (!on || !r || !g) return; const [x, y, w, h] = f.box, W = r.width, H = r.height, pad = 0.25, sw = w * (1 + pad * 2) * W, sh = h * (1 + pad * 2) * H, k = Math.min(84 / sw, 52 / sh); g.fillStyle = '#0b0c0f'; g.fillRect(0, 0, 84, 52); g.drawImage(r, (x - w * pad) * W, (y - h * pad) * H, sw, sh, (84 - sw * k) / 2, (52 - sh * k) / 2, sw * k, sh * k) })(); return () => { on = false } }, [f, mid]) // eslint-disable-line react-hooks/exhaustive-deps
  return <canvas ref={box} width={84} height={52} aria-hidden="true" />
}
const seeing = (p: Project, media: Record<string, Media>, whole: boolean, one?: Clip) => (whole ? p.clips : one ? [one] : []).filter((c) => media[c.media] && media[c.media].kind !== 'audio' && !media[c.media].lost)
const pickOf = (E: any): Clip | undefined => { const p = E.p as Project; return E.sel?.kind === 'clip' ? p.clips.find((c) => c.id === E.sel.id) : under(p, E.tRef.current).c }

export function PrivateWin({ E, close }: P) {
  const p = E.p as Project, media = E.media as Record<string, Media>, one = useRef(pickOf(E)).current, [o, set] = useKept('hide', { want: ['face'] as string[], how: 'blur', size: 0.6, col: '#000000', grow: 0.12, whole: false }), [got, setGot] = useState<Record<string, Seen[]> | null>(null), [no, setNo] = useState<Record<string, boolean>>({}), q = useRef<Clip[]>([]), acc = useRef<Record<string, Seen[]>>({}), n = useRef(0)
  const next = () => { const c = q.current.shift(); if (c) void J.start('private', { media: c.media, a: c.in, b: c.out, want: o.want }); else { const l = Object.values(acc.current).flat(); setGot({ ...acc.current }); if (!l.length) toast(tr('Nothing of this kind was found.'), false) } }, going = useRef<Clip | null>(null)
  const J = useKit((r, k) => { if (k !== 'private' || !going.current) return; acc.current[going.current.id] = r.found; going.current = q.current[0] || null; next() })
  const look = () => { const l = seeing(p, media, o.whole, one); if (!l.length) return; acc.current = {}; setGot(null); setNo({}); n.current = l.length; q.current = [...l]; going.current = l[0]; next() }
  const s = starts(p), rows = got ? p.clips.flatMap((c, i) => (got[c.id] || []).map((f, k) => ({ id: `${c.id}|${k}`, c, f, t: s[i] + (f.a - c.in) / c.speed, e: s[i] + (f.b - c.in) / c.speed }))) : [], use = rows.filter((x) => !no[x.id])
  const go = () => { let x = E.pRef.current as Project; for (const c of p.clips) { const l = use.filter((r) => r.c.id === c.id).map((r) => r.f); if (l.length) x = hideIn(x, c.id, media[c.media], l, o as Hide) } E.commit(x); toast(`${tr('Covered')}: ${use.length}`); close() }
  const flip = (k: string) => set({ want: o.want.includes(k) ? o.want.filter((x) => x !== k) : [...o.want, k] })
  return <Win title="Hide Faces and Private Things" size="is-l" close={close} foot={J.job ? <Going job={{ ...J.job, step: n.current > 1 ? `${n.current - q.current.length} / ${n.current} · ${J.job.step || ''}` : J.job.step }} stop={() => { q.current = []; going.current = null; J.stop() }} /> : <><span className="pr-sum">{got ? `${tr('Chosen')}: ${use.length} / ${rows.length}` : ''}</span><Btn l={got ? 'Look Again' : 'Look for Them'} main={!got} off={!o.want.length || !seeing(p, media, o.whole, one).length} on={look} />{got && <Btn l="Cover Them" main off={!use.length} on={go} />}</>}>
    <Row l="Where"><Pick label="Where" v={o.whole ? 1 : 0} l={[[0, 'This clip'], [1, 'Whole film']]} set={(v) => { set({ whole: !!v }); setGot(null) }} />{!o.whole && <span className="kt-hint">{one ? media[one.media]?.name : tr('No clip is chosen.')}</span>}</Row>
    <Row l="Look for"><div className="kt-checks">{KINDS.map(([k, l]) => <Check key={k} v={o.want.includes(k)} set={() => flip(k)} l={l} />)}</div></Row>
    <Row l="Cover with"><Pick label="Cover with" v={o.how} l={[['blur', 'Blur'], ['pixel', 'Pixels'], ['solid', 'Solid color']]} set={(v) => set({ how: v })} />{o.how === 'solid' && <Hue label="Color" v={o.col} set={(v) => set({ col: v })} />}</Row>
    {o.how !== 'solid' && <Row l="Strength"><Slide label="Strength" v={o.size} set={(v) => set({ size: v })} /></Row>}
    <Row l="Margin"><Slide label="Margin" v={o.grow} max={1} set={(v) => set({ grow: v })} /></Row>
    {got && (rows.length ? <><h4 className="pr-h">{tr('Found')}</h4><div className="kt-list is-shots">{rows.map((x) => <div key={x.id}><input type="checkbox" checked={!no[x.id]} aria-label={tr(NAMES[x.f.kind] || 'Hidden')} onChange={(e) => setNo({ ...no, [x.id]: !e.target.checked })} /><Shot E={E} c={x.c} f={x.f} /><b>{tr(NAMES[x.f.kind] || x.f.kind)}</b><time>{hms(x.t)} – {hms(x.e)}</time><Btn l="Show" on={() => { E.seek(x.t + 0.05); close() }} /></div>)}</div></> : <Empty>{tr('Nothing of this kind was found.')}</Empty>)}
    <p className="kt-hint">{tr('Watch the film once before you share it: a face from behind or a very small number can be missed. Every cover is a node on the clip and can be moved on the Color and Effects pages.')}</p>
  </Win>
}

/** The eye rows of the engine (places in the file) as the node wants them (places in the frame, seconds of the clip). */
export function eyesFor(p: Project, c: Clip, m: Media, trk: number[][]): number[][] {
  return trk.map(([t, ...v]) => { const q = cover(p, c, m, (t - c.in) / c.speed), X = (x: number) => +(q.ox + x * q.sw).toFixed(5), Y = (x: number) => +(q.oy + x * q.sh).toFixed(5); return [+((t - c.in) / c.speed).toFixed(3), ...v.map((x, i) => { const k = i % 6; return k === 4 ? +(x * q.sw).toFixed(5) : k === 5 ? +(x * q.sh).toFixed(5) : k % 2 ? Y(x) : X(x) })] })
}
export function EyesWin({ E, close }: P) {
  const p = E.p as Project, media = E.media as Record<string, Media>, one = useRef(pickOf(E)).current, had = one && getG(p, { s: 'clip', id: one.id }).n.find((n) => n.k === 'eyec'), [o, set] = useKept('eyes', { amt: 0.7, whole: false, out: false }), [amt, setAmt] = useState<number>(had?.p.amt ?? o.amt), [busy, setBusy] = useState(''), [ad, setAd] = useState(false), [trk, setTrk] = useState<number[][] | null>(null), a = useRef<HTMLCanvasElement>(null), b = useRef<HTMLCanvasElement>(null)
  useEffect(() => { void ask<any>('adapters').then((r) => r && setAd(!!r.l.find((x: any) => x.id === 'gaze')?.ready)) }, [])
  const { st } = under(p, E.tRef.current), at = one ? Math.max(0, Math.min(clipLen(one) - 0.05, one.id === under(p, E.tRef.current).c?.id ? E.tRef.current - st : 0.5)) : 0
  const put = (x: Project, c: Clip, rows: number[][], k = amt): Project => { const t: Target = { s: 'clip', id: c.id }, g = getG(x, t), was = g.n.find((n) => n.k === 'eyec'), q = { trk: eyesFor(x, c, media[c.media], rows), amt: k, ux: was?.p.ux || 0, uy: was?.p.uy || 0 }; if (was) return setG(x, t, { ...g, n: g.n.map((n) => (n.id === was.id ? { ...n, p: q } : n)) }); const [n, id] = addNode(g.n.length ? g : chain([]), 'eyec', undefined, q); return setG(x, t, { ...n, n: n.n.map((y) => (y.id === id ? { ...y, name: tr('Eye contact') } : y)) }) }
  // the picture now, before and after
  useEffect(() => { if (!one) return; let on = true; void (async () => { const m = media[one.media]; if (!m || m.kind === 'audio') return; const T = m.kind === 'image' ? 0 : one.in + at * one.speed, rows = trk || (await kit<any>('eyes', { media: one.media, a: Math.max(0, T - 0.2), b: T + 0.3 }).catch(() => null))?.trk; if (!on) return; if (rows && !trk) setTrk(rows)
    const shot = async (x: Project, box: HTMLCanvasElement | null) => { const c = x.clips.find((y) => y.id === one.id)!, r = await still(c.media, m.kind as any, T, clipOpts(x, media, c, 0, at, false), 960, p.w / p.h); const g = box?.getContext('2d'); if (!on || !r || !g || !box) return; let z: [number, number, number, number] = [0, 0, 1, 1]; if (rows?.length) { const e = eyesFor(x, c, m, rows)[Math.floor(rows.length / 2)], cx = (e[3] + e[9]) / 2, cy = (e[4] + e[10]) / 2, w = Math.min(1, Math.abs(e[3] - e[9]) * 3.2), h = Math.min(1, (w * p.w * 0.4) / p.h); z = [Math.max(0, cx - w / 2), Math.max(0, cy - h / 2), w, h] } box.width = 460; box.height = Math.round((460 * z[3] * r.height) / (z[2] * r.width)); g.drawImage(r, z[0] * r.width, z[1] * r.height, z[2] * r.width, z[3] * r.height, 0, 0, box.width, box.height) }
    const off: Project = { ...p, clips: p.clips.map((c) => (c.id === one.id && c.gfx ? { ...c, gfx: { ...c.gfx, n: c.gfx.n.map((n) => (n.k === 'eyec' ? { ...n, off: true } : n)) } as any } : c)) }; await shot(off, a.current); if (rows) await shot(put(p, one, rows), b.current) })(); return () => { on = false } }, [amt, trk, one?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const go = async () => {
    const l = seeing(p, media, o.whole, one); let x = E.pRef.current as Project, done = 0, none = 0
    try { for (const [i, c] of l.entries()) { const m = media[c.media]; setBusy(`${i + 1} / ${l.length} · ${tr('Following the eyes')}`)
      if (o.out && ad && m.kind === 'video') { let r = (await kit<any>('adapt', { id: 'gaze', video: c.media, a: c.in, b: c.out, strength: amt })).job; for (;;) { await new Promise((f) => setTimeout(f, 900)); r = (await api<any>('/api/video/studio/library/job')).job || {}; if (r.status === 'done') break; if (r.status !== 'running') throw new Error(r.error || 'Stopped.') } const n = r.result.media; E.addMedia(n); x = { ...x, clips: x.clips.map((y) => (y.id === c.id ? { ...y, media: n.id, in: 0, out: Math.min(n.duration, c.out - c.in) } : y)) }; done++; continue }
      const rows: number[][] = []; for (let t = m.kind === 'image' ? 0 : c.in; t < (m.kind === 'image' ? 0.1 : c.out); t += 170) { const r = await kit<any>('eyes', { media: c.media, a: t, b: Math.min(c.out, t + 170) }).catch((e) => { if (l.length === 1) throw e; return null }); if (r) rows.push(...r.trk) }
      if (rows.length) { x = put(x, c, rows); done++ } else none++ }
      if (done) { E.commit(x); toast(`${tr('Eyes turned to the camera')}: ${done}${none ? `. ${tr('Without open eyes')}: ${none}` : ''}`); set({ amt }); close() } else toast(tr('No open eyes were found.'), false)
    } catch (e) { oops(e) } finally { setBusy('') }
  }
  const drop = () => { const t: Target = { s: 'clip', id: one!.id }, x = E.pRef.current as Project, g = getG(x, t), n = g.n.find((y) => y.k === 'eyec'); if (!n) return; const from = g.l.find((y) => y.b === n.id && !y.i)?.a || 'in'; E.commit(setG(x, t, { ...g, n: g.n.filter((y) => y.id !== n.id), l: g.l.filter((y) => y.b !== n.id).map((y) => (y.a === n.id ? { ...y, a: from } : y)) })); close() }
  return <Win title="Eye Contact" size="is-l" close={close} foot={busy ? <span className="pr-sum" role="status">{busy}</span> : <>{had && <Btn l="Take It Off" on={drop} />}<span className="flex-1" /><Btn l={had ? 'Apply Again' : 'Apply'} main off={!seeing(p, media, o.whole, one).length} on={() => void go()} /></>}>
    {one ? <div className="kt-pair"><figure><canvas ref={a} /><figcaption>{tr('Before')}</figcaption></figure><figure><canvas ref={b} /><figcaption>{tr('After')}</figcaption></figure></div> : <Empty>{tr('Put the playhead on a clip with a face first.')}</Empty>}
    <Row l="Strength" note="At full strength the eyes always meet the camera. Around 70% keeps small natural movements."><Slide label="Strength" v={amt} set={setAmt} /></Row>
    <Row l="Where"><Pick label="Where" v={o.whole ? 1 : 0} l={[[0, 'This clip'], [1, 'Whole film']]} set={(v) => set({ whole: !!v })} /></Row>
    <Row l="Made by"><Pick label="Made by" v={o.out && ad ? 1 : 0} l={[[0, 'Fulato Studio on this PC'], [1, 'Connected program']]} set={(v) => (v && !ad ? E.ask('links', 'gaze') : set({ out: !!v }))} /></Row>
  </Win>
}
