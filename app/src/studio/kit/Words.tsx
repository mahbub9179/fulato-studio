/** Tools that work on what is said: the transcript with its filler words, short clips out of a long talk, pictures that follow the words, bleeps, captions with emoji and speaker colors, and dubbing. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Play, Square } from 'lucide-react'
import { api, post, toast } from '../../api'
import { spoken } from '../langs'
import { CAP_STYLES, clipLen, DUB_LANGS, LANGS, starts, total, uid, type Txt } from '../../Editor'
import { fontCss } from '../../fonts'
import type { Media, Project } from '../host'
import { topOvl } from '../cuts'
import { getLib } from '../lib'
import { tr } from '../menu/i18n'
import { Btn, Check, Pick, Row, Win } from '../menu/Win'
import { hms, prodOf, withProd } from '../prod/data'
import { Drop, Empty, Going, Num, Sel, Tabs, Text, thumb, type P } from '../prod/ui'
import { ask, kit, lane, oops, useKit } from './data'
import { EMOJI, HOOKS, RUDE, SMALL, split, veil } from './said'
import { float, useKept } from './store'
import { bare, bitsOf, cutsFor, FILLERS, hush, lay, only, sentences, stutters, takeOut, unsay, voices, type Bit, type Line, type Said } from './time'
import { hideIn } from './Private'
import { Hue, Slide } from './ui'

const TALK: [string, string][] = spoken('Language: automatic')
const had = new Map<string, { w: any; b: any; u: any }>()
/** What is said on this timeline. The files are listened to once; the engine keeps the words. */
export function useSaid(E: any) {
  const p = E.p as Project, media = E.media as Record<string, Media>, [lang, setLang] = useKept<string>('lang', 'auto'), [n, bump] = useState(0), ids = useMemo(() => [...new Set(voices(p, media).map((v) => v.media))], [p, media]), need = ids.filter((i) => !had.has(`${i}|${lang}`))
  const { job, start, stop } = useKit((r, kind) => { if (kind !== 'spoken') return; for (const i of Object.keys(r.w)) had.set(`${i}|${lang}`, { w: r.w[i], b: r.b[i], u: r.u[i] }); bump((x) => x + 1) })
  const said = useMemo<Said>(() => { const s: Said = { w: {}, b: {}, u: {} }; for (const i of ids) { const h = had.get(`${i}|${lang}`); if (h) { s.w[i] = h.w; s.b[i] = h.b; s.u[i] = h.u } } return s }, [ids, lang, n])
  return { said, ids, need, job, stop, lang, setLang, ready: !!ids.length && !need.length, listen: () => void start('spoken', { ids: need, lang }) }
}
type Hears = ReturnType<typeof useSaid>
const Hear = ({ h, what }: { h: Hears; what: string }) => <div className="kt-hear">{!h.ids.length ? <Empty>{tr('Nobody is heard on this timeline yet. Add a clip or a recording with speech.')}</Empty> : <><p>{tr(what)}</p><p className="kt-hint">{tr('Fulato Studio listens on this PC. A file is listened to once and nothing is sent away.')}</p><div className="flex gap-2 flex-wrap justify-center"><Sel label="Spoken language" v={h.lang} set={h.setLang} l={TALK} /><Btn l="Listen Now" main first off={!!h.job} on={h.listen} /></div></>}</div>
const foot = (h: Hears, rest: React.ReactNode) => (h.job ? <Going job={h.job} stop={h.stop} /> : rest)

// ── transcript, filler words, breaths ──
type Clean = { words: string; fill: boolean; stut: boolean; breath: boolean; sound: boolean; pause: boolean; gap: number }
const CLEAN: Clean = { words: FILLERS, fill: true, stut: true, breath: false, sound: true, pause: false, gap: 0.8 }
export function TalkWin({ E, close }: P) {
  const p = E.p as Project, media = E.media as Record<string, Media>, h = useSaid(E), [o, set] = useKept<Clean>('clean', CLEAN), [own, setOwn] = useState<Record<string, boolean>>({}), [q, setQ] = useState(''), last = useRef(-1)
  const all = useMemo(() => bitsOf(p, media, h.said, o.gap), [p, media, h.said, o.gap]), bad = useMemo(() => new Set(split(o.words).map(bare)), [o.words]), stut = useMemo(() => stutters(all), [all])
  const kind = (x: Bit): keyof Clean | '' => (x.k === 'breath' ? 'breath' : x.k === 'sound' ? 'sound' : x.k === 'pause' ? 'pause' : bad.has(bare(x.w)) ? 'fill' : stut.has(x.id) ? 'stut' : ''), n: Record<string, number> = {}; for (const x of all) { const k = kind(x); if (k) n[k] = (n[k] || 0) + 1 }
  const off = (x: Bit) => own[x.id] ?? (kind(x) ? !!o[kind(x) as keyof Clean] : false), gone = new Set(all.filter(off).map((x) => x.id)), cuts = cutsFor(all, gone), secs = cuts.reduce((s, [a, b]) => s + b - a, 0), find = bare(q), hits = find ? all.filter((x) => x.k === 'word' && bare(x.w).startsWith(find)) : []
  const tap = (i: number, e: React.MouseEvent) => { const v = !off(all[i]); if (e.shiftKey && last.current >= 0) { const [a, b] = [Math.min(i, last.current), Math.max(i, last.current)]; setOwn({ ...own, ...Object.fromEntries(all.slice(a, b + 1).map((x) => [x.id, v])) }) } else setOwn({ ...own, [all[i].id]: v }); last.current = i; E.seek(all[i].a + 0.01) }
  const cut = () => { const cur = E.pRef.current as Project, l = all.filter((x) => gone.has(x.id)); E.commit(takeOut(unsay(cur, l), media, cuts)); setOwn({}); last.current = -1; toast(`${tr('Parts cut')}: ${cuts.length}, ${secs.toFixed(1)} s ${tr('shorter')}`) }
  // a new paragraph after a long pause, so a long talk stays readable (and quick to draw)
  const paras: number[][] = []; all.forEach((x, i) => { const g = paras[paras.length - 1], z = all[i - 1]; if (!g || (z && (z.k === 'pause' || (g.length > 90 && /[.!?।]$/.test(z.w))))) paras.push([i]); else g.push(i) })
  const box = (k: 'fill' | 'stut' | 'breath' | 'sound' | 'pause', l: string) => <label className="kt-tick"><input type="checkbox" checked={o[k]} onChange={(e) => { set({ [k]: e.target.checked } as any); setOwn(Object.fromEntries(Object.entries(own).filter(([id]) => { const x = all.find((b) => b.id === id); return x && kind(x) !== k }))) }} /><span>{tr(l)}</span><b>{n[k] || 0}</b></label>
  return <Win title="Transcript and Filler Words" size="is-xl" close={close} foot={foot(h, h.ready && <><span className="pr-sum">{cuts.length ? `${tr('Parts')}: ${cuts.length}, ${secs.toFixed(1)} s` : tr('Nothing is marked.')}</span><Btn l="Unmark All" off={!gone.size} on={() => { setOwn({}); set({ fill: false, stut: false, breath: false, sound: false, pause: false }) }} /><Btn l="Cut What Is Marked" main off={!cuts.length} on={cut} /></>)}>
    {!h.ready ? <Hear h={h} what="Read the film as text, then cut filler words, breaths and pauses in one step." /> : <div className="kt-two is-talk"><div className="kt-talk" dir="auto">{paras.map((g) => <p key={all[g[0]].id}><time>{hms(all[g[0]].a)}</time>{g.map((i) => { const x = all[i], k = kind(x), s = x.k === 'word' ? x.w.trim() : x.k === 'pause' ? `${(x.b - x.a).toFixed(1)} s` : x.k === 'breath' ? tr('breath') : tr('sound'); return <span key={x.id}><button type="button" data-k={x.k === 'word' ? k || undefined : x.k} data-hit={find && x.k === 'word' && bare(x.w).startsWith(find) ? true : undefined} aria-pressed={gone.has(x.id)} onClick={(e) => tap(i, e)}>{s}</button> </span> })}</p>)}{!all.length && <Empty>{tr('No words were found.')}</Empty>}</div>
      <div className="is-form"><h4 className="pr-h">{tr('Mark by itself')}</h4>{box('fill', 'Filler words')}{box('stut', 'Repeated words')}{box('sound', 'Sounds that are no words')}{box('breath', 'Breaths')}{box('pause', 'Pauses')}
        <Row l="Pauses from"><Slide label="Pauses from" v={o.gap} min={0.3} max={3} step={0.1} set={(v) => set({ gap: v })} say={(v) => `${v.toFixed(1)} s`} /></Row>
        <label className="kt-field"><span>{tr('Filler words')}</span><Text long label="Filler words" max={1500} v={o.words} set={(v) => set({ words: v })} /></label>
        <label className="kt-field"><span>{tr('Find a word')}</span><span className="flex gap-2"><input type="search" dir="auto" value={q} aria-label={tr('Find a word')} onChange={(e) => setQ(e.target.value)} /><Btn l={`${tr('Mark')} ${hits.length}`} off={!hits.length} on={() => setOwn({ ...own, ...Object.fromEntries(hits.map((x) => [x.id, true])) })} /></span></label>
        <p className="kt-hint">{tr('Click a word to mark it or to keep it. Hold Shift to take everything up to there. Music runs on under the cuts.')}</p></div></div>}
  </Win>
}

// ── short clips out of a long film ──
export type Pickd = { a: number; b: number; score: number; text: string; why: string[] }
/** The parts of a talk that stand on their own best. */
export function bestParts(l: Line[], secs: number, count: number): Pickd[] {
  if (!l.length) return []
  const all = l.flatMap((x) => x.l), pace = all.length / Math.max(1, l.reduce((s, x) => s + x.b - x.a, 0)), got: Pickd[] = []
  for (let i = 0; i < l.length; i++) {
    let best: Pickd | null = null, n = 0, talk = 0, hook = 0, num = 0
    for (let j = i; j < l.length; j++) {
      const len = l[j].b - l[i].a; if (len > secs * 1.12) break; talk += l[j].b - l[j].a; n += l[j].l.length; for (const w of l[j].l) { const s = bare(w.w); if (HOOKS.has(s)) hook++; if (/\p{N}/u.test(s)) num++ } if (len < Math.min(secs * 0.7, l[l.length - 1].b - l[0].a)) continue
      const first = l[i], why: string[] = []; let v = 30; const ask0 = /[?？]/.test(first.text), h0 = first.l.slice(0, 12).some((w) => HOOKS.has(bare(w.w)))
      if (ask0) { v += 14; why.push('Opens with a question') } if (h0) { v += 12; why.push('Strong first words') } if (first.l.length <= 12) v += 5; if (!i || first.a - l[i - 1].b > 0.45) v += 6
      if (/[.!?।]["')]*$/.test(l[j].text)) { v += 9; why.push('Ends with a full sentence') } if (j === l.length - 1 || l[j + 1].a - l[j].b > 0.45) v += 5
      const fast = n / Math.max(1, len) / Math.max(0.1, pace); if (fast > 1.02) { v += 7; why.push('Lively') } v += Math.min(1, talk / len) * 8 + Math.min(10, (hook / n) * 160) + Math.min(5, num * 1.5); if (num > 1) why.push('Has numbers')
      if (!best || v > best.score) best = { a: Math.max(0, l[i].a - 0.12), b: l[j].b + 0.25, score: Math.min(99, Math.round(v)), text: l.slice(i, j + 1).map((x) => x.text).join(' '), why }
    }
    if (best) got.push(best)
  }
  const out: Pickd[] = []; for (const x of got.sort((a, b) => b.score - a.score || a.a - b.a)) if (out.length < count && !out.some((y) => Math.min(x.b, y.b) - Math.max(x.a, y.a) > 2)) out.push(x); return out
}
const SHAPES: Record<string, [number, number]> = { '9:16': [1080, 1920], '1:1': [1080, 1080], '4:5': [1080, 1350], '16:9': [1920, 1080] }
/** Captions made from words that were heard: up to n words at a time. */
export function capsFrom(l: Bit[], n: number, style: Partial<Txt>, y: number): Txt[] {
  const g: Bit[][] = []; for (const x of l) { if (x.k !== 'word') continue; const z = g[g.length - 1], q = z?.[z.length - 1]; if (!z || z.length >= n || x.a - q!.b > 0.7 || /[.!?।]$/.test(q!.w)) g.push([x]); else z.push(x) }
  return g.map((z, i) => { const a = z[0].a, e = z[z.length - 1].b + 0.15, nx = g[i + 1]?.[0].a ?? 1e9; return { id: uid(), text: z.map((x) => x.w.trim()).join(' '), start: +a.toFixed(3), dur: +Math.max(0.3, Math.min(e, nx) - a).toFixed(3), x: 0.5, y, size: 72, color: '#ffffff', bg: '', font: 'bold', anim: 'words', stroke: true, ...style, cap: true } as Txt }).slice(0, 480)
}
export function ShortsWin({ E, close }: P) {
  const p = E.p as Project, media = E.media as Record<string, Media>, h = useSaid(E), [o, set] = useKept('shorts', { secs: 45, count: 5, shape: '9:16', caps: true, face: true, style: 'yellow' }), bits = useMemo(() => bitsOf(p, media, h.said, 99), [p, media, h.said]), l = useMemo(() => bestParts(sentences(bits), o.secs, o.count), [bits, o.secs, o.count])
  const [no, setNo] = useState<Record<number, boolean>>({}), [names, setNames] = useState<Record<number, string>>({}), [busy, setBusy] = useState(''), key = l.map((x) => x.a).join(), use = l.filter((x) => !no[x.a]), stop = useRef(false)
  useEffect(() => { if (!l.length) return; let on = true; void ask<any>('titles', { texts: l.map((x) => x.text) }).then((r) => on && r && setNames((was) => ({ ...Object.fromEntries(l.map((x, i) => [x.a, r.l[i]])), ...was }))); return () => { on = false } }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  const make = async () => {
    stop.current = false; let done = 0
    for (const x of use) { if (stop.current) break; const nm = (names[x.a] || x.text.split(' ').slice(0, 6).join(' ')).slice(0, 36); setBusy(`${done + 1} / ${use.length}: ${nm}`)
      try {
        const [w, hh] = SHAPES[o.shape]; let q = only(E.pRef.current as Project, media, x.a, x.b); q = { ...q, w, h: hh }
        if (o.face && (w !== p.w || hh !== p.h)) { const seen = new Map<string, any>(); const clips = []; for (const c of q.clips) { const m = media[c.media]; if (!m || m.kind === 'audio' || stop.current) { clips.push(c); continue } const k = `${c.media}|${Math.round(c.in / 6)}`; if (!seen.has(k)) seen.set(k, await kit('focus', { media: c.media, a: c.in, b: Math.min(c.out, c.in + 8), w, h: hh }).catch(() => null)); const f = seen.get(k); clips.push({ ...c, fit: 'cover' as const, bgblur: false, ...(f ? { fx: f.fx, fy: f.fy } : {}) }) } q = { ...q, clips } }
        if (o.caps) { const st = CAP_STYLES.find(([k]) => k === o.style)?.[2] || {}; q = { ...q, texts: [...q.texts.filter((t) => !t.cap), ...capsFrom(bits.filter((b) => b.a >= x.a - 0.01 && b.b <= x.b + 0.05).map((b) => ({ ...b, a: b.a - x.a, b: b.b - x.a })), 3, st, hh > w ? 0.72 : 0.82)] } }
        const { id: _i, name: _n, ...body } = q; await E.makeTl(nm, { ...body, aspect: o.shape, export: { ...q.export }, marks: [], cover: null, io: null }, true); done++
      } catch (e) { oops(e); break } }
    setBusy(''); if (done) { toast(`${tr('Clips made')}: ${done}. ${tr('Open them from the list of timelines.')}`); close() }
  }
  return <Win title="Short Clips from a Long Video" size="is-xl" close={close} foot={busy ? <><span className="pr-sum" role="status">{busy}</span><Btn l="Stop" on={() => { stop.current = true }} /></> : foot(h, h.ready && <><span className="pr-sum">{tr('Each clip becomes a timeline of its own. This film stays as it is.')}</span><Btn l={`${tr('Make the Clips')} (${use.length})`} main off={!use.length} on={() => void make()} /></>)}>
    {!h.ready ? <Hear h={h} what="Finds the parts of a long talk that stand on their own, and makes a short clip of each." /> : <>
      <div className="kt-opts"><Row l="Length"><Pick label="Length" v={o.secs} l={[[30, '30 s'], [45, '45 s'], [60, '60 s'], [90, '90 s']]} set={(v) => set({ secs: v })} /></Row><Row l="Shape"><Pick label="Shape" v={o.shape} l={Object.keys(SHAPES).map((k) => [k, k] as [string, string])} set={(v) => set({ shape: v })} /></Row><Row l="How many"><Num label="How many" v={o.count} min={1} max={20} set={(v) => set({ count: Math.max(1, Math.min(20, v || 1)) })} /></Row>
        <Row l="In each clip"><Check v={o.face} set={(v) => set({ face: v })} l="Keep the face in view" /><Check v={o.caps} set={(v) => set({ caps: v })} l="Captions" />{o.caps && <Sel label="Caption style" v={o.style} l={CAP_STYLES.map(([k, n]) => [k, n] as [string, string])} set={(v) => set({ style: v })} />}</Row></div>
      {l.length ? <div className="kt-parts">{l.map((x) => <div key={x.a} data-off={no[x.a] || undefined}><input type="checkbox" checked={!no[x.a]} aria-label={tr('Use this part')} onChange={(e) => setNo({ ...no, [x.a]: !e.target.checked })} /><b title={tr('How well this part stands on its own, out of 100')}>{x.score}</b><div className="min-w-0"><Text label="Title" max={60} v={names[x.a] || ''} set={(v) => setNames({ ...names, [x.a]: v })} /><p dir="auto">{x.text}</p><small>{hms(x.a)} – {hms(x.b)} · {Math.round(x.b - x.a)} s{x.why.length ? ` · ${x.why.map((w) => tr(w)).join(', ')}` : ''}</small></div><button type="button" className="nle-icon" title={tr('Watch it')} aria-label={tr('Watch it')} onClick={() => { close(); E.playSpan(x.a, x.b) }}><Play size={15} /></button></div>)}</div> : <Empty>{tr('There is too little speech for a clip of this length. Choose a shorter one.')}</Empty>}</>}
  </Win>
}

// ── pictures that follow the words ──
const wordsOfMedia = (id: string, m: Media) => { const x: any = getLib().meta[id] || {}; return [m.name.replace(/\.\w+$/, ''), x.name, x.about, x.note, x.scene, x.prop, ...(x.tags || [])].filter(Boolean).join(' ').toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter((w) => w.length > 2 && !SMALL.has(w)) }
const like = (a: string, b: string) => a === b || (Math.min(a.length, b.length) > 3 && (a.startsWith(b.slice(0, Math.max(4, b.length - 2))) || b.startsWith(a.slice(0, Math.max(4, a.length - 2)))))
export type Match = { a: number; b: number; text: string; keys: string[]; ids: string[] }
export function matches(l: Line[], pool: [string, string[]][]): Match[] {
  const many = new Map<string, number>(); for (const x of l) for (const w of new Set(x.l.map((q) => bare(q.w)))) many.set(w, (many.get(w) || 0) + 1)
  return l.map((x) => { const keys = [...new Set(x.l.map((q) => bare(q.w)))].filter((w) => w.length > 2 && !SMALL.has(w)).sort((a, b) => b.length / Math.sqrt(many.get(b) || 1) - a.length / Math.sqrt(many.get(a) || 1)), ids = pool.map(([id, w]) => [id, keys.reduce((s, k) => s + (w.some((q) => like(q, k)) ? 1 + k.length / 20 : 0), 0)] as [string, number]).filter((q) => q[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 6).map((q) => q[0]); return { a: x.a, b: x.b, text: x.text, keys: keys.slice(0, 4), ids } })
}
export function BrollWin({ E, close }: P) {
  const p = E.p as Project, media = E.media as Record<string, Media>, h = useSaid(E), [o, set] = useKept('broll', { most: 4, every: 8, move: true, all: false }), talk = new Set(voices(p, media).map((v) => v.media)), pool = useMemo(() => Object.entries(media).filter(([id, m]) => m.kind !== 'audio' && !m.lost && !talk.has(id)).map(([id, m]) => [id, wordsOfMedia(id, m)] as [string, string[]]), [media, p]) // eslint-disable-line react-hooks/exhaustive-deps
  const lines = useMemo(() => sentences(bitsOf(p, media, h.said, 99)), [p, media, h.said]), l = useMemo(() => matches(lines, pool), [lines, pool]), [ch, setCh] = useState<Record<number, string>>({}), busyAt = (a: number, b: number) => p.overlays.some((x) => x.start < b && x.start + x.dur > a && media[x.media]?.kind !== 'audio')
  const auto = useMemo(() => { const out: Record<number, string> = {}, used = new Map<string, number>(); let at = -99; for (const x of l) { if (x.a - at < o.every || busyAt(x.a, Math.min(x.b, x.a + o.most))) continue; const id = [...x.ids].sort((a, b) => (used.get(a) || 0) - (used.get(b) || 0))[0]; if (id) { out[x.a] = id; used.set(id, (used.get(id) || 0) + 1); at = x.a } } return out }, [l, o.every, o.most, p.overlays]) // eslint-disable-line react-hooks/exhaustive-deps
  const of = (x: Match) => ch[x.a] ?? auto[x.a] ?? '', got = l.filter(of), show = o.all ? l : l.filter((x) => x.ids.length || of(x))
  const add = () => { let q = E.pRef.current as Project; for (const x of got) { const id = of(x), m = media[id] as any, end = Math.min(x.b + 0.2, x.a + o.most, total(p)), d = Math.min(end - x.a, m.kind === 'video' ? m.duration : 99); if (d < 0.3) continue; const ar = (m.w || 16) / (m.h || 9), ov = { ...topOvl(id, x.a, d, m.kind === 'video' ? Math.max(0, (m.duration - d) / 3) : 0), w: +Math.max(1, (p.h * ar) / p.w).toFixed(4), anim: o.move ? 'fade' : 'none', row: lane(q, x.a, x.a + d) } as any; q = { ...q, overlays: [...q.overlays, ov] } } E.commit(q); toast(`${tr('Pictures placed over the speech')}: ${got.length}`); close() }
  return <Win title="Automatic B-Roll" size="is-xl" close={close} foot={foot(h, h.ready && <><span className="pr-sum">{tr('Chosen')}: {got.length}</span><Btn l="Put Them on the Timeline" main off={!got.length} on={add} /></>)}>
    {!h.ready ? <Hear h={h} what="Reads what is said and proposes pictures and clips from your Media Pool that fit the words." /> : <><div className="kt-opts"><Row l="Longest picture"><Slide label="Longest picture" v={o.most} min={1} max={10} step={0.5} set={(v) => set({ most: v })} say={(v) => `${v} s`} /></Row><Row l="At most every"><Slide label="At most every" v={o.every} min={0} max={30} step={1} set={(v) => set({ every: v })} say={(v) => `${v} s`} /></Row><Row l="Options"><Check v={o.move} set={(v) => set({ move: v })} l="Fade in" /><Check v={o.all} set={(v) => set({ all: v })} l="Show every sentence" /></Row></div>
      <p className="kt-hint">{tr('Files are found by their names, tags and notes. Sentences without a match can be searched in the stock library.')}</p>
      {show.length ? <div className="kt-parts is-broll">{show.map((x) => { const v = of(x), ids = [...new Set([...x.ids, ...(v ? [v] : [])])]; return <div key={x.a}><time>{hms(x.a)}</time><div className="min-w-0"><p dir="auto">{x.text}</p><small>{x.keys.join(', ')}</small></div><div className="kt-thumbs" role="radiogroup" aria-label={tr('Picture')}>{ids.map((id) => <button key={id} type="button" role="radio" aria-checked={v === id} title={media[id]?.name} aria-label={media[id]?.name} onClick={() => setCh({ ...ch, [x.a]: v === id ? '' : id })}><img src={thumb(id)} alt="" loading="lazy" /></button>)}<Btn l="Search Stock" on={() => float('stock', { q: x.keys.slice(0, 2).join(' '), at: x.a, dur: Math.min(o.most, x.b - x.a) })} /></div></div> })}</div> : <Empty>{tr('No file in the Media Pool fits what is said. Name or tag your files, or show every sentence and search the stock library.')}</Empty>}</>}
  </Win>
}

// ── bleep ──
export function BleepWin({ E, close }: P) {
  const p = E.p as Project, media = E.media as Record<string, Media>, h = useSaid(E), [o, set] = useKept('bleep', { words: RUDE, how: 'tone', hz: 1000, vol: 0.35, mouth: false, caps: true, wide: 0.04 }), [no, setNo] = useState<Record<string, boolean>>({}), [open, setOpen] = useState(false), [busy, setBusy] = useState('')
  const all = useMemo(() => bitsOf(p, media, h.said, 99).filter((x) => x.k === 'word'), [p, media, h.said]), bad = useMemo(() => split(o.words), [o.words]), l = all.filter((x) => { const s = bare(x.w); return bad.some((w) => (w.endsWith('*') ? s.startsWith(bare(w)) : s === bare(w))) }), use = l.filter((x) => !no[x.id])
  const go = async () => {
    setBusy(tr('Covering the words')); try {
      const at = use.map((x) => [Math.max(0, x.a - o.wide), x.b + o.wide] as [number, number]); let q = hush(E.pRef.current as Project, media, at)
      if (o.how === 'tone') { const r = await kit<any>('beep', { hz: o.hz }), { id, ...m } = r.media; E.addMedia(r.media); void m; for (const [a, b] of at) q = lay(q, id, a, 0, Math.min(19, b - a), { volume: o.vol, fadeIn: 0.004, fadeOut: 0.004 }) }
      if (o.caps) q = { ...q, texts: q.texts.map((t) => { if (!t.cap) return t; const mine = use.filter((x) => x.a < t.start + t.dur && x.b > t.start).map((x) => bare(x.w)), s = t.text.split(/(\s+)/).map((w) => (mine.includes(bare(w)) ? w.replace(/[\p{L}\p{M}\p{N}]+/u, veil) : w)).join(''); return s === t.text ? t : { ...t, text: s } }) }
      let lost = 0; if (o.mouth) for (const [k, x] of use.entries()) {
        setBusy(`${tr('Finding the mouth')} ${k + 1} / ${use.length}`); const s0 = starts(p), i = p.clips.findIndex((c, j) => c.volume >= 0 && media[c.media]?.kind === 'video' && x.a >= s0[j] - 0.01 && x.a < s0[j] + clipLen(c)); const c = p.clips[i]; if (!c) { lost++; continue }
        const a = x.a - o.wide, b = x.b + o.wide, r = await kit<any>('mouth', { media: c.media, a: c.in + (a - s0[i]) * c.speed, b: c.in + (b - s0[i]) * c.speed }).catch(() => null), f = r?.found?.[0]; if (!f) { lost++; continue }
        const s1 = starts(q), y = q.clips.find((d, j) => d.media === c.media && x.a >= s1[j] - 0.01 && x.a < s1[j] + clipLen(d)); if (!y) { lost++; continue } q = hideIn(q, y.id, media[y.media], [{ ...f, a: y.in + (a - s1[q.clips.indexOf(y)]) * y.speed + 0.12, b: y.in + (b - s1[q.clips.indexOf(y)]) * y.speed - 0.12 }], { how: 'pixel', size: 0.5, col: '#000000', grow: 0 }) }
      E.commit(q); toast(`${tr('Words covered')}: ${use.length}${lost ? `. ${tr('Without a mouth in the picture')}: ${lost}` : ''}`); close()
    } catch (e) { oops(e) } finally { setBusy('') }
  }
  return <Win title="Bleep Words" size="is-l" close={close} foot={busy ? <span className="pr-sum" role="status">{busy}</span> : foot(h, h.ready && <><span className="pr-sum">{tr('Words')}: {use.length}</span><Btn l="Cover Them" main off={!use.length} on={() => void go()} /></>)}>
    {!h.ready ? <Hear h={h} what="Finds the words on your list in everything that is said and covers them." /> : <>
      <Row l="Cover with"><Pick label="Cover with" v={o.how} l={[['tone', 'Tone'], ['mute', 'Silence']]} set={(v) => set({ how: v })} />{o.how === 'tone' && <Sel label="Tone" v={o.hz} l={[[1000, '1 kHz'], [800, '800 Hz'], [440, '440 Hz']]} set={(v) => set({ hz: +v })} />}</Row>
      {o.how === 'tone' && <Row l="Volume"><Slide label="Volume" v={o.vol} min={0.05} max={1} set={(v) => set({ vol: v })} /></Row>}
      <Row l="Also"><Check v={o.mouth} set={(v) => set({ mouth: v })} l="Mosaic over the mouth" /><Check v={o.caps} set={(v) => set({ caps: v })} l="Cover them in the captions" /></Row>
      <Row l="Words" note="One word after the other, with commas. A star at the end takes every ending."><div className="w-full">{open ? <Text long label="Words" max={3000} v={o.words} set={(v) => set({ words: v })} /> : <div className="flex gap-2 items-center"><span className="kt-hint">{bad.length} {tr('words')}</span><Btn l="Show and Edit" on={() => setOpen(true)} /></div>}</div></Row>
      <h4 className="pr-h">{tr('Found')}</h4>{l.length ? <div className="kt-list">{l.map((x) => <div key={x.id}><input type="checkbox" checked={!no[x.id]} aria-label={veil(x.w.trim())} onChange={(e) => setNo({ ...no, [x.id]: !e.target.checked })} /><time>{hms(x.a)}</time><span className="flex-1" dir="auto">{open ? x.w : veil(bare(x.w))}</span><Btn l="Listen" on={() => E.playSpan(Math.max(0, x.a - 0.6), x.b + 0.4)} /></div>)}</div> : <Empty>{tr('None of these words is said.')}</Empty>}</>}
  </Win>
}

// ── captions that move ──
const LOOKS: [string, string, Partial<Txt>][] = [
  ['pill', 'Pill', { color: '#ffffff', bg: '#111318', hl: '', hbg: '', said: '', rd: 1, stroke: false, anim: 'pop', wm: 'pop', font: 'sans' }], ['pill-light', 'Light pill', { color: '#111318', bg: '#ffffff', hl: '', hbg: '', said: '', rd: 1, stroke: false, anim: 'pop', wm: 'pop', font: 'sans' }],
  ['word-pill', 'Word pill', { color: '#ffffff', bg: '', hl: '#111318', hbg: '#ffd60a', said: '', rd: 1, stroke: true, anim: 'words', wm: 'pop', font: 'bold' }], ['card', 'Word in a card', { color: '#d6d9e0', bg: '#111318', hl: '#ffffff', hbg: '#2f6fed', said: '', rd: 0.55, stroke: false, anim: 'words', wm: 'none', font: 'sans' }],
  ['sing', 'Karaoke', { color: '#ffffff', bg: '', hl: '#ffd60a', hbg: '', said: '#ffd60a', rd: 0, stroke: true, anim: 'words', wm: 'none', font: 'bold' }], ['jump', 'Bounce', { color: '#ffffff', bg: '', hl: '#ffd60a', hbg: '', said: '', rd: 0, stroke: true, anim: 'words', wm: 'bounce', font: 'bold' }]]
const Sample = ({ s }: { s: Partial<Txt> }) => <span className="kt-cap" style={{ fontFamily: fontCss(s.font || 'bold'), color: s.color, background: s.bg || undefined, borderRadius: `${(s.rd ?? 0.2) * 0.75}em`, padding: s.bg ? '.12em .7em' : 0, textShadow: s.stroke ? '0 1px 3px #000' : undefined }}>{['Your', 'words'].map((w, i) => <i key={w} style={i ? undefined : { color: s.hl || undefined, background: s.hbg || undefined, borderRadius: `${(s.rd ?? 0.2) * 0.6}em`, padding: s.hbg ? '0 .35em' : 0 }}>{w}</i>)}</span>
const COLS = ['#ffd60a', '#5ac8fa', '#ff8a65', '#7ee787', '#d2a8ff', '#ff9eb5', '#ffffff', '#f2cc60'], isEmo = /\s*\p{Extended_Pictographic}[\p{Extended_Pictographic}\u200d\ufe0f\u{1f3fb}-\u{1f3ff}]*/gu
export const emojiOf = (s: string): string => { for (const w of s.split(/\s+/)) { const e = EMOJI.get(bare(w)); if (e) return e } return '' }
export function CapsWin({ E, arg, close }: P) {
  const p = E.p as Project, media = E.media as Record<string, Media>, h = useSaid(E), [tab, setTab] = useState<string>(arg || 'look'), [o, set] = useKept('caps', { n: 3, rd: -1, where: 'end', gap: 1 }), caps = p.texts.filter((t) => t.cap && !t.tr).sort((a, b) => a.start - b.start), bits = useMemo(() => bitsOf(p, media, h.said, 99).filter((x) => x.k === 'word'), [p, media, h.said])
  const look = (s: Partial<Txt>) => { const q = E.pRef.current as Project; E.commit({ ...q, texts: q.texts.map((t) => (t.cap && !t.tr ? { ...t, tfx: undefined, loop: '', out: '', ...s } : t)) }) }, one = caps[0]
  const write = () => { const q = E.pRef.current as Project, { id: _a, text: _b, start: _c, dur: _d, path: _e, ...s } = (one || { ...LOOKS[2][2], y: q.h > q.w ? 0.74 : 0.84 }) as any; E.commit({ ...q, texts: [...q.texts.filter((t) => !t.cap), ...capsFrom(bits, o.n, s, s.y ?? 0.8)].slice(0, 500) }) }
  // ── emoji ──
  const emo = useMemo(() => { let last = -99; return caps.flatMap((t) => { const e = emojiOf(t.text); if (!e || t.text.match(isEmo) || t.start - last < o.gap) return []; last = t.start; return [[t.id, e] as [string, string]] }) }, [p.texts, o.gap]) // eslint-disable-line react-hooks/exhaustive-deps
  const addE = () => { const m = new Map(emo), q = E.pRef.current as Project; E.commit({ ...q, texts: q.texts.map((t) => { const e = m.get(t.id); return e ? { ...t, text: o.where === 'top' ? `${e}\n${t.text}` : `${t.text} ${e}` } : t }) }); toast(`${tr('Emoji added')}: ${m.size}`) }, noE = () => { const q = E.pRef.current as Project; E.commit({ ...q, texts: q.texts.map((t) => (t.cap ? { ...t, text: t.text.replace(isEmo, '').replace(/\n+/g, '\n').trim() || t.text } : t)) }) }
  // ── speakers ──
  const spk = prodOf(p).spk || [], put = (n: typeof spk, texts = (E.pRef.current as Project).texts) => E.commit(withProd({ ...(E.pRef.current as Project), texts }, { spk: n })), whoOf = (t: Txt) => spk.find((x) => x.col.toLowerCase() === (t.color || '').toLowerCase())?.id || ''
  const [count, setCount] = useState(2), whoL = useRef<Txt[]>([]), J = useKit((r, k) => { if (k !== 'who') return; const n = Math.max(0, ...r.l) + 1, q = E.pRef.current as Project, was = prodOf(q).spk || [], list = Array.from({ length: Math.max(n, was.length) }, (_, i) => was[i] || { id: uid(), name: `${tr('Speaker')} ${i + 1}`, col: COLS[i % COLS.length] }), of = new Map(whoL.current.map((t, i) => [t.id, list[r.l[i]]?.col])); put(list, q.texts.map((t) => (of.get(t.id) ? { ...t, color: of.get(t.id)! } : t))); toast(`${n} ${tr('voices told apart. Correct single lines in the list.')}`) })
  const apart = () => { const v = voices(p, media), l = caps.flatMap((t) => { const m = t.start + t.dur / 2, x = v.find((q) => m >= q.start && m < q.start + q.dur); return x ? [[t, [x.media, x.in + (t.start - x.start) * x.sp, x.in + (t.start + t.dur - x.start) * x.sp]] as const] : [] }); if (!l.length) return toast(tr('No captions lie over speech.'), false); whoL.current = l.map((q) => q[0]); void J.start('who', { l: l.map((q) => q[1]), n: count }) }
  const paint = (id: string, col: string) => { const s = spk.find((x) => x.id === id); if (!s) return; const q = E.pRef.current as Project; put(spk.map((x) => (x.id === id ? { ...x, col } : x)), q.texts.map((t) => (t.cap && t.color?.toLowerCase() === s.col.toLowerCase() ? { ...t, color: col } : t))) }
  return <Win title="Animated Captions" size="is-l" close={close} foot={J.job ? <Going job={J.job} stop={J.stop} /> : h.job ? <Going job={h.job} stop={h.stop} /> : tab === 'emoji' ? <><Btn l="Take All Out" off={!caps.some((t) => t.text.match(isEmo))} on={noE} /><span className="flex-1" /><Btn l={`${tr('Add')} ${emo.length}`} main off={!emo.length} on={addE} /></> : tab === 'who' ? <><span className="pr-sum">{tr('How many people speak?')}</span><Num label="How many people speak?" v={count} min={2} max={8} set={(v) => setCount(Math.max(2, Math.min(8, v || 2)))} /><Btn l="Tell the Voices Apart" main off={!caps.length} on={apart} /></> : <><span className="flex-1" /><Btn l="Done" main on={close} /></>}>
    <Tabs label="Part" v={tab} set={setTab} l={[['look', 'Look'], ['emoji', 'Emoji', emo.length], ['who', 'Speakers', spk.length]]} />
    {!caps.length && <div className="kt-hear"><p>{tr('This timeline has no captions yet.')}</p>{h.ready ? <Btn l="Write Captions" main on={write} /> : <><Sel label="Spoken language" v={h.lang} set={h.setLang} l={TALK} /><Btn l="Listen Now" main off={!h.ids.length || !!h.job} on={h.listen} /></>}</div>}
    {tab === 'look' ? <><div className="kt-looks">{LOOKS.map(([k, l, s]) => <button key={k} type="button" disabled={!caps.length} aria-pressed={!!one && one.anim === s.anim && (one.hbg || '') === s.hbg && (one.bg || '') === s.bg && one.color === s.color && (one.wm || '') === s.wm} onClick={() => look(s)}><Sample s={s} /><small>{tr(l)}</small></button>)}</div>
      {!!one && <><Row l="Round corners"><Slide label="Round corners" v={o.rd < 0 ? one.rd ?? 0.2 : o.rd} set={(v) => set({ rd: v })} say={(v) => `${Math.round(v * 100)}%`} off={!one.bg && !one.hbg} /><Btn l="Apply" off={o.rd < 0 || (!one.bg && !one.hbg)} on={() => { look({ rd: o.rd }); set({ rd: -1 }) }} /></Row><div className="kt-hues"><Hue label="Text" v={one.color} set={(v) => look({ color: v })} />{!!one.hl && <Hue label="Spoken word" v={one.hl} set={(v) => look({ hl: v })} />}{!!one.hbg && <Hue label="Box of the word" v={one.hbg} set={(v) => look({ hbg: v })} />}{!!one.bg && <Hue label="Box" v={one.bg.slice(0, 7)} set={(v) => look({ bg: v })} />}</div>
        <Row l="Words at a time" note="Writes the captions again from the speech, in this look. Changes made by hand are lost; Undo brings them back."><Num label="Words at a time" v={o.n} min={1} max={12} set={(v) => set({ n: Math.max(1, Math.min(12, v || 1)) })} />{h.ready ? <Btn l="Write Again" on={write} /> : <Btn l="Listen Now" off={!h.ids.length || !!h.job} on={h.listen} />}</Row></>}
      <p className="kt-hint">{tr('More looks are under Captions, Styles. Single captions can be changed in the Inspector.')}</p></>
      : tab === 'emoji' ? <><Row l="Place"><Pick label="Place" v={o.where} l={[['end', 'After the words'], ['top', 'Above the words']]} set={(v) => set({ where: v })} /></Row><Row l="At most every"><Slide label="At most every" v={o.gap} min={0} max={15} step={1} set={(v) => set({ gap: v })} say={(v) => `${v} s`} /></Row>{emo.length ? <div className="kt-list">{emo.slice(0, 200).map(([id, e]) => { const t = caps.find((x) => x.id === id)!; return <div key={id}><time>{hms(t.start)}</time><span className="flex-1 truncate" dir="auto">{t.text}</span><b className="text-lg">{e}</b></div> })}</div> : !!caps.length && <Empty>{tr('No caption has a word that an emoji fits, or they have one already.')}</Empty>}</>
      : <><div className="kt-list">{spk.map((x) => <div key={x.id}><Hue label="" v={x.col} set={(v) => paint(x.id, v)} /><Text label="Name" max={40} v={x.name} set={(v) => put(spk.map((y) => (y.id === x.id ? { ...y, name: v || y.name } : y)))} /><span className="flex-1" /><small>{caps.filter((t) => whoOf(t) === x.id).length} {tr('captions')}</small><Drop l="Remove" on={() => put(spk.filter((y) => y.id !== x.id))} /></div>)}</div><Btn l="Add a Speaker" off={spk.length > 7} on={() => put([...spk, { id: uid(), name: `${tr('Speaker')} ${spk.length + 1}`, col: COLS.find((c) => !spk.some((x) => x.col === c)) || '#ffffff' }])} />
        {!!caps.length && !!spk.length && <div className="kt-list is-long">{caps.slice(0, 400).map((t) => <div key={t.id}><i style={{ background: t.color }} /><time>{hms(t.start)}</time><span className="flex-1 truncate" dir="auto">{t.text}</span><Sel label="Speaker" v={whoOf(t)} l={[['', 'Nobody'], ...spk.map((x) => [x.id, x.name] as [string, string])]} set={(v) => { const c = spk.find((x) => x.id === v)?.col || '#ffffff', q = E.pRef.current as Project; E.commit({ ...q, texts: q.texts.map((y) => (y.id === t.id ? { ...y, color: c } : y)) }) }} /></div>)}</div>}</>}
  </Win>
}

// ── dubbing ──
type DubL = { a: number; b: number; src: string; to: string }
export function DubWin({ E, close }: P) {
  const p = E.p as Project, media = E.media as Record<string, Media>, h = useSaid(E), caps = p.texts.filter((t) => t.cap && !t.tr).sort((a, b) => a.start - b.start), [o, set] = useKept('dub', { to: 'en', man: false, bg: 0.12, keep: false, lips: false }), [l, setL] = useState<DubL[]>([]), [busy, setBusy] = useState(''), [ad, setAd] = useState<Record<string, boolean>>({}), [ear, setEar] = useState(-1), snd = useRef<HTMLAudioElement | null>(null)
  useEffect(() => { void ask<any>('adapters').then((r) => r && setAd(Object.fromEntries(r.l.map((x: any) => [x.id, x.ready])))); return () => { snd.current?.pause() } }, [])
  const src = useMemo<DubL[]>(() => (h.ready ? sentences(bitsOf(p, media, h.said, 99), 18).map((x) => ({ a: x.a, b: x.b, src: x.text, to: '' })) : caps.map((t) => ({ a: t.start, b: t.start + t.dur, src: t.text.replace(isEmo, ''), to: '' }))), [h.ready, h.said, p.id]), list = l.length ? l : src, name = LANGS.find(([k]) => k === o.to)?.[1] // eslint-disable-line react-hooks/exhaustive-deps
  const translate = async () => { setBusy(tr('Translating')); try { const r = await post('/api/video/studio/translate-lines', { lines: src.map((x) => x.src), target: o.to, name }); setL(src.map((x, i) => ({ ...x, to: r.lines[i] || '' }))) } catch (e) { oops(e) } finally { setBusy('') } }
  const listen = async (i: number) => { snd.current?.pause(); if (ear === i) return setEar(-1); setEar(i); try { const r = await kit<any>('dubline', { lang: o.to, text: list[i].to, man: o.man }), a = new Audio(`data:audio/wav;base64,${r.wav}`); snd.current = a; a.onended = () => setEar(-1); await a.play() } catch (e) { setEar(-1); oops(e) } }
  const job = async (id: string, body: any) => { let r = (await kit<any>('adapt', { id, ...body })).job; for (;;) { await new Promise((f) => setTimeout(f, 800)); r = (await api<any>('/api/video/studio/library/job')).job || {}; if (r.status === 'done') return r.result.media; if (r.status !== 'running') throw new Error(r.error || 'Stopped.') } }
  const make = async () => {
    const use = list.filter((x) => x.to.trim()); if (!use.length) return; try {
      setBusy(tr('Speaking the lines')); const cur0 = E.pRef.current as Project, main = voices(cur0, media)[0]; let q: Project = cur0, adds: { id: string; start: number; d: number }[] = []
      if (o.keep && ad.voice && main) for (const [i, x] of use.entries()) { setBusy(`${tr('Keeping the voice')} ${i + 1} / ${use.length}`); const m = await job('voice', { audio: main.media, text: x.to, lang: o.to }); E.addMedia(m); adds.push({ id: m.id, start: x.a, d: m.duration }) }
      else { const r = await post('/api/video/studio/tools/dub', { lines: use.map((x) => ({ text: x.to, start: x.a, end: x.b })), target: o.to, name, man: o.man, ready: true }); E.addMedia(r.media); adds = [{ id: r.media.id, start: 0, d: r.media.duration }] }
      const heardIds = new Set(voices(q, media).map((v) => v.id)), low = <X extends { id: string; volume: number }>(x: X) => (heardIds.has(x.id) ? { ...x, volume: o.bg } : x); q = { ...q, clips: q.clips.map(low), overlays: q.overlays.map(low), audio: q.audio.map(low) }; for (const x of adds) q = lay(q, x.id, x.start, 0, x.d)
      if (o.lips && ad.lips) { const clips = [...q.clips], st = starts(q); for (let i = 0; i < clips.length; i++) { const c = clips[i]; if (media[c.media]?.kind !== 'video' || c.speed !== 1) continue; const x = adds.find((y) => y.start < st[i] + clipLen(c) && y.start + y.d > st[i]); if (!x) continue; setBusy(`${tr('Moving the lips')} ${i + 1} / ${clips.length}`); const m = await job('lips', { video: c.media, audio: x.id, a: c.in, b: c.out }); E.addMedia(m); clips[i] = { ...c, media: m.id, in: 0, out: Math.min(m.duration, c.out - c.in), volume: 0 } } q = { ...q, clips } }
      E.commit(q); toast(`${tr('The film now speaks')} ${name}`); close()
    } catch (e) { oops(e) } finally { setBusy('') }
  }
  const done = l.filter((x) => x.to.trim()).length
  return <Win title="Translate the Voice" size="is-xl" close={close} foot={busy ? <span className="pr-sum" role="status">{busy}</span> : foot(h, <><span className="pr-sum">{l.length ? `${done} / ${l.length} ${tr('lines translated')}` : `${list.length} ${tr('lines')}`}</span><Btn l={l.length ? 'Translate Again' : 'Translate'} main={!l.length} off={!list.length} on={() => void translate()} /><Btn l="Speak and Add" main={!!l.length} off={!done} on={() => void make()} /></>)}>
    <div className="kt-opts"><Row l="Into"><Sel label="Into" v={o.to} l={LANGS.filter(([k]) => DUB_LANGS.includes(k))} set={(v) => { set({ to: v }); setL([]) }} /><Pick label="Voice" v={o.man ? 1 : 0} l={[[0, 'Woman'], [1, 'Man']]} set={(v) => set({ man: !!v })} /></Row><Row l="Original voice"><Slide label="Original voice" v={o.bg} max={0.6} set={(v) => set({ bg: v })} /></Row>
      <Row l="Keep the speaker's voice"><label className="fm-check"><input type="checkbox" disabled={!ad.voice} checked={o.keep && !!ad.voice} onChange={(e) => set({ keep: e.target.checked })} /><span>{tr(ad.voice ? 'With the connected program' : 'Needs a program that can copy a voice.')}</span></label>{!ad.voice && <Btn l="Connect One" on={() => E.ask('links', 'voice')} />}</Row>
      <Row l="Move the lips"><label className="fm-check"><input type="checkbox" disabled={!ad.lips} checked={o.lips && !!ad.lips} onChange={(e) => set({ lips: e.target.checked })} /><span>{tr(ad.lips ? 'With the connected program' : 'Needs a lip-sync program.')}</span></label>{!ad.lips && <Btn l="Connect One" on={() => E.ask('links', 'lips')} />}</Row></div>
    {!h.ready && !caps.length ? <Hear h={h} what="Translate what is said, correct the lines, listen to each one, then let the film speak them." /> : <div className="kt-dub">{list.map((x, i) => <div key={i}><time>{hms(x.a)}</time><p dir="auto">{x.src}</p><Text label="Translation" ph="Translation" max={400} v={x.to} set={(v) => setL(list.map((y, k) => (k === i ? { ...y, to: v } : y)))} /><button type="button" className="nle-icon" disabled={!x.to.trim()} title={tr(ear === i ? 'Stop' : 'Listen')} aria-label={tr(ear === i ? 'Stop' : 'Listen')} onClick={() => void listen(i)}>{ear === i ? <Square size={13} /> : <Play size={14} />}</button></div>)}</div>}
  </Win>
}
