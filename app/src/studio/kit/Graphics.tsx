/** Charts, map routes, typed code, sound bars, notes on the picture, cards that follow something, and device frames. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { post, toast } from '../../api'
import { clipGeo, clipLen, clipOpts, total } from '../../Editor'
import type { Clip, Media, Project } from '../host'
import { drawShow, rowAt, type Mark } from '../../gfx/show'
import { specLive } from '../../gfx/live'
import { specReady } from '../../gfx/spec'
import { CITIES, placeOf } from '../../gfx/world'
import { FontPick } from '../FontPick'
import { addNode, getG, patchNode, setG, type Target } from '../edit'
import { still } from '../frame'
import { tr } from '../menu/i18n'
import { Btn, Check, Pick, Row, Win } from '../menu/Win'
import { Empty, Num, Sel, Tabs, type P } from '../prod/ui'
import { addGraphic, chartRows, heard, oops, pickText, showOf, under } from './data'
import { Hue, Slide, Stage, useFilm } from './ui'

export type Kind = 'chart' | 'map' | 'code' | 'spec' | 'note' | 'card'
export const KINDS: [Kind, string][] = [['chart', 'Chart'], ['map', 'Map Route'], ['code', 'Typed Code'], ['spec', 'Sound Bars'], ['note', 'Notes and Spotlight'], ['card', 'Tracked Card']]
const LOOK = { col: '#f2a541', c2: '#f4f5f7', bgc: '#15171c', rd: 0.03, fn: 'sans', s: 1 }
const DATA = 'Month, Videos\nJan, 12\nFeb, 18\nMar, 27\nApr, 41', CODE = "const film = open('My trip')\nfor (const clip of film.clips) {\n  if (clip.blurry) clip.remove()\n}\nfilm.export({ size: '4K' })"
const START: Record<Kind, () => Record<string, any>> = {
  chart: () => ({ ...LOOK, c: [0.5, 0.5], w: 0.82, h: 0.74, tm: 1.6, bo: 0.92, d: { k: 'bar', title: '', dec: 0, vals: true, grid: true } }),
  map: () => ({ ...LOOK, c: [0.5, 0.5], w: 1, h: 1, rd: 0, tm: 4, bo: 1, bgc: '#10202c', d: { icon: 'plane', arc: 0.25, follow: false, zoom: 1, land: true } }),
  code: () => ({ ...LOOK, c: [0.5, 0.5], w: 0.84, h: 0.74, tm: 5, bo: 0.97, d: { src: CODE, lang: 'js', how: 'chars', win: true, nums: true, fs: 0.05, title: 'film.js' } }),
  spec: () => ({ ...LOOK, c: [0.5, 0.8], w: 0.9, h: 0.28, tm: 1, bo: 0, d: { k: 'bars', n: 48, gain: 1, gap: 0.35, round: true } }),
  note: () => ({ ...LOOK, c: [0.5, 0.5], w: 1, h: 1, tm: 1, bo: 0, d: { l: [], spot: { on: false, dim: 0.65, w: 0.3, h: 0.4, soft: 0.15, a: 0 } } }),
  card: () => ({ ...LOOK, c: [0.72, 0.34], w: 1, h: 1, tm: 1, bo: 0.92, d: { title: 'New headphones', sub: '30 hours of battery', price: '$59', st: 'card', line: true, x: 0.5, y: 0.5 } }),
}
const LANGS: [string, string][] = [['js', 'JavaScript, TypeScript'], ['py', 'Python'], ['c', 'C, C++, Java, Go, Rust'], ['html', 'HTML'], ['css', 'CSS'], ['json', 'JSON'], ['sql', 'SQL'], ['sh', 'Shell']]
const MARKS: [Mark['t'] | 'spot', string][] = [['arrow', 'Arrow'], ['line', 'Line'], ['circle', 'Circle'], ['box', 'Box'], ['free', 'Pen'], ['mark', 'Marker'], ['spot', 'Spotlight']]
const secs = (v: number) => `${v.toFixed(1)} s`

export function GraphicWin({ E, arg, close }: P) {
  const p = E.p as Project, media = E.media as Record<string, Media>, had = useRef(typeof arg === 'object' && arg ? { t: arg.t as Target, n: getG(p, arg.t).n.find((x) => x.id === arg.n), start: E.tRef.current, dur: 5 } : arg === 'edit' ? showOf(p, E.sel) : null).current
  const [m, setM] = useState<Kind>(had?.n?.p.m || (KINDS.some(([k]) => k === arg) ? arg : 'chart')), [all, setAll] = useState<Record<string, any>>(() => (had?.n ? { [had.n.p.m]: { ...START[had.n.p.m as Kind](), ...had.n.p } } : {})), v = all[m] || START[m](), d = v.d
  const put = (c: Record<string, any>) => setAll((a) => ({ ...a, [m]: { ...(a[m] || START[m]()), ...c } })), D = (c: Record<string, any>) => setAll((a) => { const w = a[m] || START[m](); return { ...a, [m]: { ...w, d: { ...w.d, ...c } } } })
  const [a0] = useState(() => had?.start ?? Math.max(0, E.tRef.current as number)), [dur, setDur] = useState(() => had?.dur ?? Math.max(2, Math.min(6, Math.max(6, total(p) - a0)))), [txt, setTxt] = useState<string>(() => (had?.n?.p.m === 'chart' ? [['', ...(d.cols || ['Value'])], ...(d.rows || [])].map((r: any[]) => r.join(', ')).join('\n') : DATA)), [way, setWay] = useState<string>(() => (had?.n?.p.m === 'map' ? (d.pts || []).map((q: any[]) => q.join(', ')).join('\n') : 'New York\nLondon\nTokyo'))
  const sounds = useMemo(() => heard(p, media), [p, media]), [src, setSrc] = useState(() => sounds.find((s) => s.media === d.media)?.id || sounds.find((s) => a0 >= s.start && a0 < s.start + s.dur && p.audio.some((x) => x.id === s.id))?.id || sounds[0]?.id || ''), [busy, setBusy] = useState(false)
  // ── what the words say, as numbers ──
  const data = useMemo(() => { try { const r = chartRows(txt); return { ...r, bad: r.rows.length ? '' : 'Write one line for each bar: a name, a comma, a number.' } } catch (e) { return { cols: [], rows: [], bad: (e as Error).message } } }, [txt])
  const pts = useMemo(() => way.split('\n').map((x) => x.trim()).filter(Boolean).map((x) => [x, placeOf(x)] as const), [way]), lost = pts.filter((x) => !x[1]).map((x) => x[0]), s = sounds.find((x) => x.id === src)
  const start = !had && m === 'spec' && s ? Math.max(a0, s.start) < s.start + s.dur - 0.2 ? Math.max(a0, s.start) : s.start : a0, len = !had && m === 'spec' && s ? +(s.start + s.dur - start).toFixed(3) : dur
  const full = { m, ...v, d: m === 'chart' ? { ...d, cols: data.cols, rows: data.rows } : m === 'map' ? { ...d, pts: pts.flatMap((x) => (x[1] ? [x[1]] : [])) } : m === 'spec' && s ? { ...d, media: s.media, off: +(s.in + (start - s.start) * s.sp).toFixed(3), sp: s.sp } : d }
  const wrong = m === 'chart' ? data.bad : m === 'map' ? (full.d.pts.length < 1 ? 'Write at least one place.' : '') : m === 'code' ? (d.src.trim() ? '' : 'Write some code first.') : m === 'spec' ? (s ? '' : 'Put a sound on the timeline first.') : m === 'note' ? (d.l.length || d.spot.on ? '' : 'Draw on the picture first, or switch the spotlight on.') : d.title.trim() ? '' : 'Write a title first.'
  // ── drawing on the picture ──
  const [tool, setTool] = useState<Mark['t'] | 'spot' | 'at' | 'box'>('arrow'), [pen, setPen] = useState({ c: '#ff5a4d', w: 0.008, d: 0.6 }), [now, setNow] = useState<Mark | null>(null), [pick, setPick] = useState<[number, number, number, number] | null>(null), film = useFilm(p, media, start, 720), at = useRef(0), from = useRef<[number, number]>([0, 0])
  const draw = (g: CanvasRenderingContext2D, w: number, h: number, t: number) => {
    at.current = t; if (film) g.drawImage(film, 0, 0, w, h); const q = now ? { ...full, d: { ...full.d, l: [...full.d.l, { ...now, a: 0, d: 0 }] } } : full; g.drawImage(drawShow('kit', q, w, h, now ? Math.max(t, 0.001) : t, specLive), 0, 0)
    if (m === 'note' && tool === 'spot' && !d.spot.on) return; if (pick) { g.strokeStyle = '#ffd166'; g.lineWidth = 2; g.setLineDash([6, 4]); g.strokeRect(Math.min(pick[0], pick[2]) * w, Math.min(pick[1], pick[3]) * h, Math.abs(pick[2] - pick[0]) * w, Math.abs(pick[3] - pick[1]) * h); g.setLineDash([]) }
  }
  const down = (x: number, y: number, e: React.PointerEvent) => {
    from.current = [x - v.c[0], y - v.c[1]]
    if (m === 'note' && tool !== 'spot') setNow({ t: tool as Mark['t'], pts: tool === 'free' || tool === 'mark' ? [[x, y, e.pointerType === 'pen' ? e.pressure : 1]] : [[x, y], [x, y]], c: pen.c, w: tool === 'mark' ? pen.w * 4 : pen.w, a: +at.current.toFixed(2), d: pen.d })
    else if (m === 'note') { put({ c: [x, y] }); D({ spot: { ...d.spot, on: true } }); from.current = [0, 0] } else if (m === 'card' && tool === 'box') setPick([x, y, x, y]); else if (m === 'card' && tool === 'at') D({ x, y, trk: undefined })
  }
  const move = (x: number, y: number, e: React.PointerEvent) => {
    if (now) setNow((q) => q && (q.t === 'free' || q.t === 'mark' ? (Math.hypot(x - q.pts[q.pts.length - 1][0], y - q.pts[q.pts.length - 1][1]) > 0.004 ? { ...q, pts: [...q.pts, [+x.toFixed(4), +y.toFixed(4), e.pointerType === 'pen' ? +e.pressure.toFixed(3) : 1]] } : q) : { ...q, pts: [q.pts[0], [x, y]] }))
    else if (pick) setPick([pick[0], pick[1], x, y]); else if (m === 'card' && tool === 'at') D({ x, y, trk: undefined }); else put({ c: [+(x - from.current[0]).toFixed(4), +(y - from.current[1]).toFixed(4)] })
  }
  const up = () => { if (now) { const q = now.pts, a = q[0], z = q[q.length - 1]; if (q.length > 2 || Math.hypot(a[0] - z[0], a[1] - z[1]) > 0.012) D({ l: [...d.l, { ...now, pts: q.map((r) => r.map((n) => +(n as number).toFixed(4))) }].slice(0, 60) }); setNow(null) } else if (pick) { void follow(false, pick); setPick(null) } }
  /** Follows a thing or a face in the clip under the graphic, and keeps where it is at each moment. */
  const follow = async (face: boolean, r?: number[]) => {
    const { c, st } = under(p, start), f = c && media[c.media]; if (!c || f?.kind !== 'video') return toast(tr('Put the playhead on a video clip first.'), false); if (r && (Math.abs(r[2] - r[0]) < 0.01 || Math.abs(r[3] - r[1]) < 0.01)) return toast(tr('Draw a box around the thing to follow.'), false)
    const g = clipGeo(c, f, p.w, p.h), l0 = start - st, l1 = Math.min(l0 + len, clipLen(c)), A = r ? g.toMedia(Math.min(r[0], r[2]), Math.min(r[1], r[3]), l0) : [0, 0], B = r ? g.toMedia(Math.max(r[0], r[2]), Math.max(r[1], r[3]), l0) : [0, 0], box = [Math.min(A[0], B[0]), Math.min(A[1], B[1]), Math.abs(B[0] - A[0]), Math.abs(B[1] - A[1])].map((q) => Math.max(0, Math.min(1, q)))
    setBusy(true); try { const q = await post('/api/video/studio/track', { media: c.media, from: c.in + l0 * c.speed, to: c.in + l1 * c.speed, box, face }); const trk = (q.pts as number[][]).map(([t, a, b]) => { const l = (t - c.in) / c.speed, [x, y] = g.toFrame(a, b, l); return [+(l - l0).toFixed(3), +x.toFixed(4), +y.toFixed(4)] }); D({ trk, x: trk[0]?.[1] ?? d.x, y: trk[0]?.[2] ?? d.y }); setTool('spot'); toast(tr(q.lost > 0.2 ? 'It lost sight of it for a while. Check the result.' : 'The card follows it now'), q.lost <= 0.2) } catch (e) { oops(e) } finally { setBusy(false) }
  }
  const save = () => {
    const name = KINDS.find(([k]) => k === m)![1]
    if (had?.n) { E.commit(patchNode(E.pRef.current, had.t, had.n.id, { p: full, name })); toast(tr('Graphic changed')) } else { addGraphic(E, full, start, len, name); E.seek(+(start + Math.min(len * 0.6, m === 'chart' || m === 'map' || m === 'code' ? v.tm : 1)).toFixed(3)); toast(tr(m === 'chart' ? 'Chart added to the timeline' : 'Graphic added to the timeline')) } close()
  }
  const file = async () => { const f = await pickText('.csv,.tsv,.txt,.json'); if (f) { setTxt(f.text.slice(0, 200000)); if (!d.title) D({ title: f.name.replace(/\.\w+$/, '') }) } }, moving = m !== 'note'
  const show = Math.max(m === 'spec' || m === 'note' || m === 'card' ? Math.min(len, 20) : 0, m === 'spec' ? 2 : v.tm + 1.2)
  return <Win title={had ? 'Edit Graphic' : 'Add Graphic'} size="is-xl" close={close} foot={<><span className="kt-hint">{wrong ? tr(wrong) : m === 'spec' && s && !specReady(s.media) ? tr('Reading the sound…') : ''}</span><span className="flex-1" /><Btn l="Cancel" on={close} /><Btn l={had ? 'Save' : 'Add to Timeline'} main off={!!wrong || busy} on={save} /></>}>
    {!had && <Tabs label="Kind" v={m} set={(k) => { setM(k as Kind); setTool(k === 'note' ? 'arrow' : 'spot') }} l={KINDS} />}
    <div className="kt-two"><Stage p={p} dur={show} draw={draw} label="Preview" cursor={m === 'note' || (m === 'card' && (tool === 'at' || tool === 'box')) ? 'crosshair' : 'move'} down={down} move={move} up={up} />
      <div className="is-form">
        {m === 'chart' && <>
          <Row l="Type"><Sel label="Type" v={d.k} set={(k) => D({ k })} l={[['bar', 'Columns'], ['hbar', 'Bars'], ['line', 'Line'], ['area', 'Filled line'], ['pie', 'Ring'], ['count', 'Counting number']]} /></Row><Row l="Title"><input type="text" dir="auto" aria-label={tr('Title')} maxLength={90} value={d.title || ''} onChange={(e) => D({ title: e.target.value })} /></Row>
          <Row l="Numbers" wide><textarea className="is-code" rows={7} spellCheck={false} aria-label={tr('Numbers')} value={txt} onChange={(e) => setTxt(e.target.value)} /><Btn l="Open CSV or JSON..." on={() => void file()} />{data.bad && txt.trim() && <small className="is-bad">{tr(data.bad)}</small>}</Row>
          {d.k === 'count' && <Row l="Counts from"><Num label="Counts from" v={d.from || 0} set={(n) => D({ from: Number.isFinite(n) ? n : 0 })} min={-1e12} max={1e12} /></Row>}
          <Row l="Before, after"><div className="pr-in"><input type="text" aria-label={tr('Sign before the number')} placeholder="$" maxLength={6} value={d.pre || ''} onChange={(e) => D({ pre: e.target.value })} /><input type="text" aria-label={tr('Unit after the number')} placeholder="%" maxLength={10} value={d.unit || ''} onChange={(e) => D({ unit: e.target.value })} /></div></Row><Row l="Decimals"><Num label="Decimals" v={d.dec || 0} set={(n) => D({ dec: Math.max(0, Math.min(4, n || 0)) })} min={0} max={4} /></Row>
          {d.k !== 'count' && d.k !== 'pie' && <div className="fm-checks"><Check l="Show the numbers" v={d.vals !== false} set={(x) => D({ vals: x })} /><Check l="Show lines behind" v={d.grid !== false} set={(x) => D({ grid: x })} />{(d.k === 'bar' || d.k === 'hbar') && data.cols.length < 2 && <Check l="A color for each bar" v={!!d.each} set={(x) => D({ each: x })} />}</div>}</>}
        {m === 'map' && <>
          <Row l="Places, one in a line" wide note="A city, or a name with its latitude and longitude: Home, 23.81, 90.41"><textarea rows={5} aria-label={tr('Places, one in a line')} value={way} onChange={(e) => setWay(e.target.value)} />{lost.length > 0 && <small className="is-bad">{tr('Not in the list of cities, add its numbers:')} {lost.join(', ')}</small>}</Row>
          <Row l="Add a city"><Sel label="Add a city" v="" set={(k) => k && setWay((x) => `${x.trimEnd()}\n${k}`.trim())} l={[['', 'Choose…'], ...[...CITIES].map(([n]) => [n, n] as [string, string]).sort((a, b) => a[1].localeCompare(b[1]))]} /></Row>
          <Row l="Traveller"><Sel label="Traveller" v={d.icon} set={(icon) => D({ icon })} l={[['plane', 'Plane'], ['car', 'Car'], ['train', 'Train'], ['ship', 'Ship'], ['dot', 'Dot'], ['none', 'None']]} /></Row><Row l="Curve"><Slide label="Curve" v={d.arc} set={(arc) => D({ arc })} max={0.6} /></Row><Row l="Zoom"><Slide label="Zoom" v={d.zoom} set={(zoom) => D({ zoom })} min={0.5} max={4} step={0.05} say={(x) => `${x.toFixed(2)}×`} /></Row>
          <div className="fm-checks"><Check l="The camera follows the traveller" v={d.follow} set={(follow) => D({ follow })} /><Check l="Show land" v={d.land !== false} set={(land) => D({ land })} /></div></>}
        {m === 'code' && <>
          <Row l="Code" wide><textarea className="is-code" rows={9} spellCheck={false} aria-label={tr('Code')} maxLength={2000} value={d.src} onChange={(e) => D({ src: e.target.value })} /></Row><Row l="Language"><Sel label="Language" v={d.lang} set={(lang) => D({ lang })} l={LANGS} /></Row><Row l="File name"><input type="text" aria-label={tr('File name')} maxLength={60} value={d.title || ''} onChange={(e) => D({ title: e.target.value })} /></Row>
          <Row l="Typing"><Pick label="Typing" v={d.how} set={(how) => D({ how })} l={[['chars', 'Letter by letter'], ['line', 'Line by line']]} /></Row><Row l="Text size"><Slide label="Text size" v={d.fs} set={(fs) => D({ fs })} min={0.02} max={0.1} step={0.002} say={(x) => String(Math.round(x * 1000))} /></Row><div className="fm-checks"><Check l="Window bar" v={d.win !== false} set={(win) => D({ win })} /><Check l="Line numbers" v={d.nums !== false} set={(nums) => D({ nums })} /></div></>}
        {m === 'spec' && (sounds.length ? <>
          <Row l="Sound"><Sel label="Sound" v={src} set={setSrc} l={sounds.map((x) => [x.id, x.name] as [string, string])} /></Row><Row l="Form"><Sel label="Form" v={d.k} set={(k) => { D({ k }); put(k === 'ring' ? { c: [0.5, 0.5], w: 0.8, h: 0.8 } : k === 'mirror' || k === 'line' ? { c: [0.5, 0.5], w: 0.9, h: 0.4 } : { c: [0.5, 0.8], w: 0.9, h: 0.28 }) }} l={[['bars', 'Bars'], ['mirror', 'Mirrored bars'], ['ring', 'Ring'], ['line', 'Wave line']]} /></Row>
          <Row l="How many"><Slide label="How many" v={d.n} set={(n) => D({ n })} min={8} max={128} step={2} /></Row><Row l="Height"><Slide label="Height" v={d.gain} set={(gain) => D({ gain })} min={0.3} max={3} step={0.05} say={(x) => `${Math.round(x * 100)}%`} /></Row><Row l="Space between"><Slide label="Space between" v={d.gap} set={(gap) => D({ gap })} max={0.85} /></Row>{d.k === 'ring' && <Row l="Turning"><Slide label="Turning" v={d.spin || 0} set={(spin) => D({ spin })} min={-2} max={2} step={0.05} say={(x) => x.toFixed(2)} /></Row>}
          <div className="fm-checks"><Check l="Two colors" v={!!d.c3} set={(x) => D({ c3: x ? '#e0607e' : '' })} />{d.k !== 'line' && d.k !== 'ring' && <Check l="Round ends" v={d.round !== false} set={(round) => D({ round })} />}</div></> : <Empty>{tr('Put a sound on the timeline first.')}</Empty>)}
        {m === 'note' && <>
          <Row l="Draw" wide><Pick label="Draw" tight v={tool} set={setTool} l={MARKS} /></Row>
          {tool !== 'spot' ? <><Row l="Color and width"><Hue label="Color" v={pen.c} set={(c) => setPen({ ...pen, c })} /><Slide label="Width" v={pen.w} set={(w) => setPen({ ...pen, w })} min={0.002} max={0.03} step={0.001} say={(x) => String(Math.round(x * 1000))} /></Row><Row l="Drawn in"><Slide label="Drawn in" v={pen.d} set={(x) => setPen({ ...pen, d: x })} max={4} step={0.1} say={secs} /></Row></>
            : <><Check l="Spotlight on" v={d.spot.on} set={(on) => D({ spot: { ...d.spot, on } })} />{d.spot.on && <><Row l="Form"><Pick label="Form" v={d.spot.box ? 1 : 0} set={(x) => D({ spot: { ...d.spot, box: !!x } })} l={[[0, 'Oval'], [1, 'Box']]} /></Row>{([['w', 'Width', 1], ['h', 'Height', 1], ['dim', 'Darkness', 1], ['soft', 'Soft edge', 0.6]] as const).map(([k, l, x]) => <Row key={k} l={l}><Slide label={l} v={d.spot[k]} set={(q) => D({ spot: { ...d.spot, [k]: q } })} max={x} /></Row>)}</>}</>}
          <p className="kt-hint">{tr(tool === 'spot' ? 'Click the picture where the light should be.' : 'Draw on the picture. A new line starts at the moment the preview shows.')}</p>
          {d.l.length > 0 && <div className="kt-list" role="list" aria-label={tr('Drawn lines')}>{(d.l as Mark[]).map((x, i) => <div key={i} role="listitem"><i style={{ background: x.c }} /><b>{tr(MARKS.find(([k]) => k === x.t)![1])}</b><span className="fm-num"><input type="number" min={0} max={600} step={0.1} aria-label={tr('Starts at')} title={tr('Starts at')} value={x.a} onChange={(e) => D({ l: d.l.map((q: Mark, j: number) => (j === i ? { ...q, a: Math.max(0, +e.target.value || 0) } : q)) })} /><i>s</i></span><button type="button" className="nle-icon" aria-label={tr('Remove')} title={tr('Remove')} onClick={() => D({ l: d.l.filter((_: any, j: number) => j !== i) })}><X size={14} /></button></div>)}</div>}</>}
        {m === 'card' && <>
          {([['title', 'Title', 60], ['sub', 'Second line', 80], ['price', 'Price or number', 16]] as const).map(([k, l, x]) => <Row key={k} l={l}><input type="text" dir="auto" aria-label={tr(l)} maxLength={x} value={d[k] || ''} onChange={(e) => D({ [k]: e.target.value })} /></Row>)}
          <Row l="Form"><Pick label="Form" v={d.st} set={(st) => D({ st })} l={[['card', 'Card'], ['tag', 'Round tag']]} /></Row>
          <Row l="Points at" note={busy ? 'Following…' : tool === 'box' ? 'Draw a box around the thing on the picture.' : tool === 'at' ? 'Click the place on the picture.' : d.trk ? 'It follows a moving thing. Drag the card to place it.' : 'Drag the card to place it.'}><Btn l="A Place" off={busy} on={() => setTool('at')} /><Btn l="Follow a Thing" off={busy} on={() => setTool('box')} /><Btn l="Follow the Face" off={busy} on={() => void follow(true)} /></Row>
          <Check l="Line to the place" v={d.line !== false} set={(line) => D({ line })} /></>}
        {m !== 'note' && <h4 className="pr-h">{tr('Look')}</h4>}
        <div className="kt-hues mb-2">{m !== 'note' && <Hue label="Main color" v={v.col} set={(col) => put({ col })} />}{m === 'spec' && d.c3 && <Hue label="Second color" v={d.c3} set={(c3) => D({ c3 })} />}{m !== 'spec' && m !== 'note' && m !== 'code' && <Hue label="Text" v={v.c2} set={(c2) => put({ c2 })} />}{m !== 'spec' && m !== 'note' && <Hue label="Background" v={v.bgc} set={(bgc) => put({ bgc })} />}</div>
        {(m === 'chart' || m === 'map' || m === 'card') && <Row l="Font"><FontPick v={v.fn} set={(fn) => put({ fn })} /></Row>}
        {moving && m !== 'spec' && <Row l="Background strength"><Slide label="Background strength" v={v.bo} set={(bo) => put({ bo })} /></Row>}
        {moving && m !== 'card' && <><Row l="Width"><Slide label="Width" v={v.w} set={(w) => put({ w })} min={0.1} max={1.2} /></Row><Row l="Height"><Slide label="Height" v={v.h} set={(h) => put({ h })} min={0.05} max={1.2} /></Row></>}{m === 'card' && <Row l="Size"><Slide label="Size" v={v.s} set={(x) => put({ s: x })} min={0.4} max={2.5} /></Row>}
        {(m === 'chart' || m === 'map' || m === 'code') && <Row l="Time to finish"><Slide label="Time to finish" v={v.tm} set={(tm) => put({ tm })} min={0.2} max={20} step={0.1} say={secs} /></Row>}{!had && m !== 'spec' && <Row l="Length"><Num label="Length" v={dur} set={(n) => setDur(Math.max(0.5, Math.min(600, n || 0.5)))} min={0.5} max={600} step={0.5} u="s" /></Row>}
      </div></div>
  </Win>
}
export { rowAt }

// ── the picture on the screen of a device ──
const DEVS: [string, string][] = [['phone', 'Phone'], ['tablet', 'Tablet'], ['laptop', 'Laptop'], ['browser', 'Browser window']]
export function DeviceWin({ E, close }: P) {
  const p = E.p as Project, media = E.media as Record<string, Media>, c = E.pickClip() as Clip | null, was = c?.gfx?.n.find((n) => n.k === 'mock'), [v, setV] = useState<Record<string, any>>(() => ({ m: 'phone', c: [0.5, 0.5], s: 0.86, bd: 'dark', bg: 'blur', col: '#2b2f38', c2: '#14161b', sh: 0.8, z: 1, fx: 0.5, fy: 0.5, url: 'example.com', ...(was?.p || {}) })), put = (x: any) => setV((o) => ({ ...o, ...x })), pic = useRef<HTMLCanvasElement | null>(null), st = c ? under(p, E.tRef.current).st : 0
  const T: Target = { s: 'clip', id: c?.id || '' }, change = (q: Project) => (was ? patchNode(q, T, was.id, { p: v }) : setG(q, T, addNode(getG(q, T), 'mock', getG(q, T).n.at(-1)?.id, v)[0]))
  useEffect(() => { if (!c) return; let on = true; const id = setTimeout(() => { const q = change(p), k = q.clips.find((x) => x.id === c.id)!, m = media[c.media], t = Math.max(st, Math.min(st + clipLen(c) - 0.05, E.tRef.current)); void still(c.media, m.kind, m.kind === 'image' ? 0 : c.in + (t - st) * c.speed, clipOpts(q, media, k, st, t, false), 720, p.w / p.h).then((r) => { if (on && r) pic.current = r }) }, 60); return () => { on = false; clearTimeout(id) } }, [v]) // eslint-disable-line react-hooks/exhaustive-deps
  const off = useRef<[number, number]>([0, 0]), save = (every = false) => { let q = E.pRef.current as Project; if (every) for (const x of q.clips) { if (media[x.media]?.kind === 'audio') continue; const t: Target = { s: 'clip', id: x.id }, n = x.gfx?.n.find((y) => y.k === 'mock'); q = n ? patchNode(q, t, n.id, { p: v }) : setG(q, t, addNode(getG(q, t), 'mock', getG(q, t).n.at(-1)?.id, v)[0]) } else q = change(q); E.commit(q); toast(tr('Device frame added')); close() }
  return <Win title="Device Frame" size="is-xl" close={close} foot={<><span className="flex-1" /><Btn l="Every Clip" off={!c} on={() => save(true)} /><Btn l={was ? 'Save' : 'Add to This Clip'} main off={!c} on={() => save()} /></>}>
    {!c ? <Empty>{tr('Choose a clip on the main track first.')}</Empty> : <div className="kt-two"><Stage p={p} dur={1} idle label="Preview" cursor="move" draw={(g, w, h) => { if (pic.current) g.drawImage(pic.current, 0, 0, w, h) }} down={(x, y) => { off.current = [x - v.c[0], y - v.c[1]] }} move={(x, y) => put({ c: [+(x - off.current[0]).toFixed(3), +(y - off.current[1]).toFixed(3)] })} />
      <div className="is-form"><Row l="Device"><Sel label="Device" v={v.m} set={(m) => put({ m })} l={DEVS} /></Row><Row l="Body"><Pick label="Body" v={v.bd} set={(bd) => put({ bd })} l={[['dark', 'Dark'], ['silver', 'Silver'], ['sand', 'Sand']]} /></Row>{v.m === 'browser' && <Row l="Address"><input type="text" aria-label={tr('Address')} maxLength={80} value={v.url} onChange={(e) => put({ url: e.target.value })} /></Row>}
        <Row l="Size"><Slide label="Size" v={v.s} set={(s) => put({ s })} min={0.2} max={1.6} /></Row><Row l="Shadow"><Slide label="Shadow" v={v.sh} set={(sh) => put({ sh })} /></Row><Row l="Behind it"><Pick label="Behind it" v={v.bg} set={(bg) => put({ bg })} l={[['blur', 'Blurred picture'], ['color', 'Color'], ['none', 'Nothing']]} /></Row>{v.bg === 'color' && <div className="kt-hues mb-2"><Hue label="Color" v={v.col} set={(col) => put({ col })} /><Hue label="Second color" v={v.c2} set={(c2) => put({ c2 })} /></div>}
        <h4 className="pr-h">{tr('On the screen')}</h4><Row l="Zoom"><Slide label="Zoom" v={v.z} set={(z) => put({ z })} min={1} max={4} step={0.05} say={(x) => `${x.toFixed(2)}×`} /></Row><Row l="Left to right"><Slide label="Left to right" v={v.fx} set={(fx) => put({ fx })} /></Row><Row l="Up to down"><Slide label="Up to down" v={v.fy} set={(fy) => put({ fy })} /></Row><p className="kt-hint">{tr('Every value can move with keyframes on the Effects page.')}</p></div></div>}
  </Win>
}
