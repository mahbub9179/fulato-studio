/** The colors of a scene, and two takes of the same shot joined behind a soft line. */
import { useEffect, useRef, useState } from 'react'
import { Copy } from 'lucide-react'
import { toast } from '../../api'
import { clipLen, clipOpts, starts, uid } from '../../Editor'
import type { Clip, Media, Project } from '../host'
import { still } from '../frame'
import { save } from '../interchange'
import { tr } from '../menu/i18n'
import { Btn, Check, Pick, Row, Win } from '../menu/Win'
import { fileOf, prodOf, tcOf, withProd } from './data'
import { Drop, Empty, Frame, Num, Sel, type P } from './ui'

type RGB = [number, number, number]
const lab = ([r, g, b]: RGB): RGB => { const f = (v: number) => { const x = v / 255; return x > 0.04045 ? ((x + 0.055) / 1.055) ** 2.4 : x / 12.92 }, R = f(r), G = f(g), B = f(b), q = (v: number) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116), x = q((R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047), y = q(R * 0.2126 + G * 0.7152 + B * 0.0722), z = q((R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883); return [116 * y - 16, 500 * (x - y), 200 * (y - z)] }
const hex = (c: number[]) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')
/** The main colors of the pixels (r, g, b, r, g, b…): groups of near colors, the largest first, with the share of the picture they fill. */
export function colors(px: number[], n: number): { c: string; s: number }[] {
  const all: { c: RGB; l: RGB }[] = []; for (let i = 0; i + 2 < px.length; i += 3) { const c: RGB = [px[i], px[i + 1], px[i + 2]]; all.push({ c, l: lab(c) }) } if (!all.length) return []
  const d = (a: RGB, b: RGB) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2, mid: RGB[] = [all.reduce((b, x) => [b[0] + x.l[0] / all.length, b[1] + x.l[1] / all.length, b[2] + x.l[2] / all.length] as RGB, [0, 0, 0] as RGB)]
  let own: number[] = all.map(() => 0); const near = (times: number) => { for (let k = 0; k < times; k++) { own = all.map((x) => { let b = 0; mid.forEach((m, i) => { if (d(x.l, m) < d(x.l, mid[b])) b = i }); return b }); mid.forEach((_, i) => { const g = all.filter((_, j) => own[j] === i); if (g.length) mid[i] = [0, 1, 2].map((q) => g.reduce((s, x) => s + x.l[q], 0) / g.length) as RGB }) } }
  while (mid.length < n) { const e = mid.map(() => 0); all.forEach((x, i) => { e[own[i]] += d(x.l, mid[own[i]]) }); const w = e.indexOf(Math.max(...e)); let far = 25, at = -1; all.forEach((x, i) => { const q = own[i] === w ? d(x.l, mid[w]) : 0; if (q > far) { far = q; at = i } }); if (at < 0) break; mid.push(all[at].l); near(4) }  // the least even group is parted again and again
  near(10)
  return mid.map((_, i) => { const g = all.filter((_, j) => own[j] === i); return { c: g.length ? hex([0, 1, 2].map((q) => g.reduce((s, x) => s + x.c[q], 0) / g.length)) : '', s: g.length / all.length } }).filter((x) => x.s > 0.002).sort((a, b) => b.s - a.s)
}
const pixels = (c: HTMLCanvasElement) => { const q = document.createElement('canvas'); q.width = 64; q.height = Math.max(2, Math.round((64 * c.height) / c.width)); const g = q.getContext('2d', { willReadFrequently: true })!; g.drawImage(c, 0, 0, q.width, q.height); const d = g.getImageData(0, 0, q.width, q.height).data, o: number[] = []; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128) o.push(d[i], d[i + 1], d[i + 2]); return o }
const at = (p: Project, t: number) => { const st = starts(p); let i = p.clips.findIndex((c, k) => t >= st[k] - 0.001 && t < st[k] + clipLen(c) - 0.001); if (i < 0) i = p.clips.length - 1; return { c: p.clips[i] as Clip | undefined, st: st[i] || 0 } }
export function PaletteWin({ E, close }: P) {
  const p = E.p as Project, media = E.media as Record<string, Media>, [of, setOf] = useState<'now' | 'clip' | 'film'>('now'), [n, setN] = useState(6), [l, setL] = useState<{ c: string; s: number }[] | null>(null), px = useRef<number[]>([]), [go, setGo] = useState(0), kept = prodOf(p).pal || [], t0 = useRef(E.tRef.current as number)
  const { c: here } = at(p, t0.current)
  useEffect(() => {
    let on = true; setL(null); void (async () => {
      const ts: number[] = [], { c, st } = at(p, t0.current); if (!c) return
      if (of === 'now') ts.push(t0.current); else if (of === 'clip') for (let i = 0; i < 8; i++) ts.push(st + clipLen(c) * (i + 0.5) / 8); else { const s = starts(p), step = Math.max(1, Math.ceil(p.clips.length / 60)); p.clips.forEach((x, i) => { if (i % step === 0) ts.push(s[i] + clipLen(x) / 2) }) }
      const out: number[] = []; for (const [i, t] of ts.entries()) { const q = at(p, t), m = q.c && media[q.c.media]; if (!q.c || !m) continue; const r = await still(q.c.media, m.kind, m.kind === 'image' ? 0 : q.c.in + (t - q.st) * q.c.speed, clipOpts(p, media, q.c, q.st, t, false), 160, p.w / p.h); if (!on) return; setGo(Math.round(((i + 1) * 100) / ts.length)); if (r) out.push(...pixels(r)) }
      px.current = out.length > 60000 ? out.filter((_, i) => Math.floor(i / 3) % Math.ceil(out.length / 60000) === 0) : out; if (on) setL(colors(px.current, n))
    })(); return () => { on = false }
  }, [of])
  useEffect(() => { if (l) setL(colors(px.current, n)) }, [n])
  const copy = (s: string) => navigator.clipboard.writeText(s).then(() => toast(`${s.length > 40 ? tr('Colors') : s} ${tr('copied')}`), () => toast(tr('The browser did not allow copying.'), false)), text = E.sel?.kind === 'text' ? p.texts.find((x) => x.id === E.sel.id) : null
  const card = () => { const c = document.createElement('canvas'); c.width = 1600; c.height = 420; const g = c.getContext('2d')!; g.fillStyle = '#16171b'; g.fillRect(0, 0, 1600, 420); let x = 0; const w = 1600 / l!.length; for (const q of l!) { g.fillStyle = q.c; g.fillRect(x, 0, w + 1, 330); g.fillStyle = '#e8e8ea'; g.font = "600 26px 'Segoe UI', sans-serif"; g.fillText(q.c.toUpperCase(), x + 20, 370); g.fillStyle = '#9a9ca6'; g.font = "400 20px 'Segoe UI', sans-serif"; g.fillText(`${Math.round(q.s * 100)}%`, x + 20, 398); x += w } c.toBlob((b) => b && save(b, `${fileOf(p.name)} palette.png`)) }
  const gpl = () => save(`GIMP Palette\nName: ${p.name}\nColumns: ${l!.length}\n#\n${l!.map((q) => `${[1, 3, 5].map((i) => String(parseInt(q.c.slice(i, i + 2), 16)).padStart(3)).join(' ')}\t${q.c}`).join('\n')}\n`, `${fileOf(p.name)}.gpl`)
  return <Win title="Color Palette of the Scene" close={close} foot={<><Btn l="Save PNG" off={!l?.length} on={card} /><Btn l="Save Swatches (.gpl)" off={!l?.length} on={gpl} /><span className="flex-1" /><Btn l="Keep in the Project" main off={!l?.length} on={() => { E.commit(withProd(E.pRef.current, { pal: [{ id: uid(), name: of === 'film' ? tr('Whole film') : `${here ? media[here.media]?.name : ''} ${tcOf(p, t0.current)}`.trim(), l: l!.map((q) => q.c) }, ...kept].slice(0, 40) })); toast(tr('Palette kept')) }} /></>}>
    {!here ? <Empty>{tr('Add a clip to the timeline first.')}</Empty> : <>
      <Row l="Look at"><Pick label="Look at" v={of} set={setOf} l={[['now', 'This frame'], ['clip', 'This clip'], ['film', 'Whole film']]} /></Row><Row l="Colors"><Num label="Colors" v={n} set={(v) => setN(Math.max(3, Math.min(12, Math.round(v))))} min={3} max={12} /></Row>
      <div className="pr-pal" aria-busy={!l}>{l ? l.map((q) => <button key={q.c} type="button" style={{ background: q.c, flexGrow: Math.max(0.5, Math.sqrt(q.s) * 3) }} title={`${tr('Copy')} ${q.c}`} onClick={() => void copy(q.c)}><b style={{ color: lab([1, 3, 5].map((i) => parseInt(q.c.slice(i, i + 2), 16)) as RGB)[0] > 58 ? '#111' : '#fff' }}>{q.c}<small>{Math.round(q.s * 100)}%</small></b></button>) : <p>{tr('Looking')} {go}%</p>}</div>
      {l && text && <div className="pr-bar mt-3"><span className="text-[12px] opacity-70">{tr('Color of the chosen title')}</span>{l.map((q) => <button key={q.c} type="button" className="pr-dot" aria-label={q.c} title={q.c} style={{ background: q.c }} onClick={() => E.commit({ ...E.pRef.current, texts: E.pRef.current.texts.map((x: any) => (x.id === text.id ? { ...x, color: q.c } : x)) })} />)}</div>}
      {kept.length > 0 && <><h4 className="pr-h">{tr('Kept')}</h4>{kept.map((k) => <div key={k.id} className="pr-kept"><span>{k.l.map((c) => <button key={c} type="button" aria-label={c} title={`${tr('Copy')} ${c}`} style={{ background: c }} onClick={() => void copy(c)} />)}</span><b>{k.name}</b><button type="button" className="nle-icon" aria-label={tr('Copy all colors')} title={tr('Copy all colors')} onClick={() => void copy(k.l.join(', '))}><Copy size={13} /></button><Drop l="Remove" on={() => E.commit(withProd(E.pRef.current, { pal: kept.filter((x) => x.id !== k.id) }))} /></div>)}</>}</>}
  </Win>
}

// ── two takes in one picture ──
export type Join = { s: number; a: number; soft: number; side: 'r' | 'l' }
/** The node that keeps one side of a picture: a very large box whose edge goes through the line. `k` = how wide the picture is laid over the frame. */
export function sideMask(j: Join, ratio: number, k = 1) {
  const big = 6, r = (j.a * Math.PI) / 180, d = j.side === 'r' ? 1 : -1, x = 0.5 + (j.s - 0.5) / k  // the line leans by a degrees around its middle
  return { n: [{ id: 'split1', k: 'rect', x: 140, y: 60, name: 'Split line', p: { c: [+(x + (d * Math.cos(r) * big) / 2 / ratio).toFixed(4), +(0.5 + (d * Math.sin(r) * big) / 2).toFixed(4)], w: big, h: big, r: j.a, s: j.soft, bw: 0, inv: false, m: 'cut', rd: 0 } }], l: [{ a: 'in', b: 'split1', i: 0 }, { a: 'split1', b: 'out', i: 0 }] }
}
export function TakesWin({ E, close }: P) {
  const p = E.p as Project, media = E.media as Record<string, Media>, i = (() => { const s = E.sel?.kind === 'clip' ? p.clips.findIndex((c) => c.id === E.sel.id) : -1; if (s >= 0) return s; const st = starts(p); return p.clips.findIndex((c, k) => E.tRef.current >= st[k] - 0.001 && E.tRef.current < st[k] + clipLen(c)) })(), A = p.clips[i] as Clip | undefined, ma = A && media[A.media]
  const list = Object.entries(media).filter(([, m]) => m.kind === 'video').sort(([, x], [, y]) => Number(y.w === ma?.w && y.h === ma?.h) - Number(x.w === ma?.w && x.h === ma?.h)), [b, setB] = useState(() => list.find(([k]) => k !== A?.media)?.[0] || A?.media || ''), [from, setFrom] = useState(0), [j, setJ] = useState<Join>({ s: 0.5, a: 0, soft: 0.06, side: 'r' }), [end, setEnd] = useState<'in' | 'out'>('in'), [snd, setSnd] = useState(false), box = useRef<HTMLDivElement>(null)
  const mb = media[b]; if (!A || ma?.kind !== 'video') return <Win title="Split-Screen Performance" close={close}><Empty>{tr('Put the playhead on a video clip first.')}</Empty></Win>
  const len = clipLen(A), B: Clip = { ...A, id: 'take-b', media: b, in: Math.min(from, Math.max(0, (mb?.duration || 0) - 0.1)), out: Math.min(mb?.duration || 0, from + len), speed: 1, look: A.look }, short = (mb?.duration || 0) - from < len - 0.05, ratio = p.w / p.h, rat = (mb?.w || 16) / (mb?.h || 9), k = A.fit === 'contain' ? Math.min(1, rat / ratio) : Math.max(1, rat / ratio)
  const drag = (e: React.PointerEvent) => { const el = box.current!; el.setPointerCapture(e.pointerId); const mv = (q: { clientX: number }) => { const r = el.getBoundingClientRect(); setJ((x) => ({ ...x, s: +Math.max(0.02, Math.min(0.98, (q.clientX - r.left) / r.width)).toFixed(3) })) }; mv(e); el.onpointermove = mv; el.onpointerup = el.onpointercancel = () => { el.onpointermove = null } }
  const line = j.s * 100, w = j.soft * 50 / ratio, mask = j.side === 'r' ? `linear-gradient(90deg, transparent ${line - w}%, #000 ${line + w}%)` : `linear-gradient(90deg, #000 ${line - w}%, transparent ${line + w}%)`
  const run = () => {
    const q = E.pRef.current as Project, s = starts(q)[i], id = uid(), t = A.tf, o = { id, media: b, start: +s.toFixed(4), dur: +Math.min(len, (mb?.duration || len) - from).toFixed(4), in: +from.toFixed(4), x: Math.max(0, Math.min(1, 0.5 + (t?.x || 0))), y: Math.max(0, Math.min(1, 0.5 + (t?.y || 0))), w: +Math.min(1.5, k * (t?.s || 1)).toFixed(4), opacity: 1, round: false, anim: 'none', volume: snd ? 1 : 0, key: '', keyStrength: 0.15, look: A.look, row: Math.max(-1, ...q.overlays.map((x) => x.row || 0)) + 1, gfx: sideMask({ ...j, s: 0.5 + (j.s - 0.5) / (t?.s || 1) }, rat, k) } as any
    E.commit({ ...q, overlays: [...q.overlays, o] }); E.pickOvl(id); toast(tr('Both takes are in one picture. Move the line later under Effects, node "Split line".')); close()
  }
  return <Win title="Split-Screen Performance" close={close} size="is-l" foot={<><span className="flex-1" /><Btn l="Cancel" on={close} /><Btn l="Join the Takes" main off={!mb} on={run} /></>}>
    <div className="pr-shot"><div><div ref={box} className="pr-pic pr-take" style={{ aspectRatio: `${p.w} / ${p.h}`, maxWidth: p.h > p.w ? 300 : undefined }} onPointerDown={drag}><Frame p={p} media={media} c={A} end={end} w={720} />{mb && <div className="absolute inset-0" style={{ maskImage: j.a ? undefined : mask, WebkitMaskImage: j.a ? undefined : mask, clipPath: j.a ? lean(j, ratio) : undefined }}><Frame p={{ ...p, clips: [B] }} media={media} c={B} end={end} w={720} /></div>}<i style={{ left: `${line}%`, transform: `rotate(${j.a}deg) scaleY(3)` }} /></div>
      <div className="pr-bar mt-2"><Pick tight label="Look at" v={end} set={setEnd} l={[['in', 'First frame'], ['out', 'Last frame']]} /><small className="opacity-70">{tr('Drag in the picture to move the line.')}</small></div></div>
    <div className="is-form"><Row l="Second take"><Sel label="Second take" v={b} set={(v) => { setB(v); setFrom(0) }} l={list.map(([k2, m]) => [k2, m.name] as [string, string])} /></Row>
      <Row l="Starts at" note={short ? 'This take ends before the clip does: the rest shows the first take.' : undefined}><input type="range" min={0} max={Math.max(0, (mb?.duration || 0) - 0.2)} step={1 / (p.fps || 30)} value={from} aria-label={tr('Starts at')} onChange={(e) => setFrom(+e.target.value)} /><Num label="Starts at" v={+from.toFixed(2)} set={(v) => setFrom(Math.max(0, Math.min((mb?.duration || 0) - 0.2, v)))} min={0} max={mb?.duration || 0} step={0.04} u="s" /></Row>
      <Row l="It shows on the"><Pick label="It shows on the" v={j.side} set={(side) => setJ({ ...j, side })} l={[['l', 'Left'], ['r', 'Right']]} /></Row>
      <Row l="Lean"><Num label="Lean" v={j.a} set={(a) => setJ({ ...j, a: Math.max(-60, Math.min(60, a)) })} min={-60} max={60} u="°" /></Row><Row l="Soft edge"><input type="range" min={0} max={0.5} step={0.01} value={j.soft} aria-label={tr('Soft edge')} onChange={(e) => setJ({ ...j, soft: +e.target.value })} /></Row>
      <Row l=""><Check v={snd} set={setSnd} l="Also use the sound of the second take" /></Row><p className="fm-p">{tr('It works when the camera did not move between the takes and nobody crosses the line.')}</p></div></div>
  </Win>
}
const lean = (j: Join, ratio: number) => { const f = (y: number) => (j.s - (Math.tan((j.a * Math.PI) / 180) * (y - 0.5)) / ratio) * 100; return j.side === 'r' ? `polygon(${f(0)}% 0, 200% 0, 200% 100%, ${f(1)}% 100%)` : `polygon(-100% 0, ${f(0)}% 0, ${f(1)}% 100%, -100% 100%)` }
