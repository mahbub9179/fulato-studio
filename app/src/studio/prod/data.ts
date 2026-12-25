/** What a project knows about its making: story beats, templates, cut stages, notes, roles of the sound tracks. Plain data and plain functions. */
import { save } from '../saveFile'
import { useEffect, useRef, useState } from 'react'
import { api, post, toast } from '../../api'
import { clipLen, starts, total, uid } from '../../Editor'
import type { Clip, Media, Project } from '../host'
import { getLib } from '../lib'
import { drops, tcf } from '../tc'

export type Role = 'dx' | 'mx' | 'fx' | 'ad'
export type Line = { id: string; k: 'scene' | 'line'; who?: string; text: string; tag?: string; note?: string; pick?: boolean; takes?: { media: string; in: number; out: number; fit: number; said: string }[]; use?: number }
export type Note = { id: string; t: number; text: string; role: string; who?: string; done?: boolean; at: number }
export type Credit = { id: string; sec: 'main' | 'cast' | 'crew' | 'thanks' | 'legal'; role: string; name: string; note?: string }
export type Snap = { id: string; name: string; stage: string; at: number }
export type Scene = { id: string; secs: number; find: string; head: string; say: string; move: string; media?: string; note?: string }
export type Board = { topic: string; mood: string; voice: string; captions: boolean; music: boolean; pictures: 'mine' | 'free'; scenes: Scene[] }
export type Prod = {
  board?: Board
  stage?: string; lock?: { at: number; snap?: string } | null; ver?: number; snaps?: Snap[]; notes?: Note[]; miles?: Record<string, { due?: string; done?: string }>; round?: number; rounds?: { n: number; at: number; note: string }[]; secs?: number
  client?: string; scope?: string; credits?: Credit[]; roll?: Record<string, any>; script?: Line[]; bp?: string; target?: number; roles?: Record<string, Role>; backup?: Record<string, boolean>
  screener?: Record<string, any>; ab?: { a: string; b: string; show: 'a' | 'b' } | null; eye?: Record<string, { i?: [number, number]; o?: [number, number] }>; aitag?: boolean; pal?: { id: string; name: string; l: string[] }[]; lang?: Record<string, any>; rights?: Record<string, any>; check?: Record<string, any>
  /** the words of the teleprompter, line by line; names and colors of the speakers; the table a template is filled from */ tele?: string[]; spk?: { id: string; name: string; col: string }[]; tpl?: Record<string, any>
}
export const prodOf = (p: Project): Prod => ((p as any).prod || {}) as Prod
export const withProd = (p: Project, c: Partial<Prod>): Project => ({ ...p, prod: { ...prodOf(p), ...c } }) as Project

// ── words with a fixed meaning ──
export const BEATS: [string, string][] = [['Setup', '#3b82f6'], ['Rising Action', '#06b6d4'], ['Turning Point', '#f5b301'], ['Climax', '#ef4444'], ['Resolution', '#22c55e'], ['Payoff', '#84cc16'], ['Reaction Hold', '#a855f7'], ['Dramatic Silence', '#94a3b8']]
const C = Object.fromEntries(BEATS) as Record<string, string>
export const STAGES = ['Assembly', "Editor's Cut", "Director's Cut", "Producers' Cut", 'Picture Lock', 'Online / Finishing']
export const MILES = ['Assembly', 'Rough Cut', 'Fine Cut', 'Client Review', 'Picture Lock', 'Final Delivery']
/** Kinds of shots: the name that is kept, and its short form. The first five are also what "Analyze" finds by itself. */
export const SHOTS: [string, string][] = [['Close-up', 'CU'], ['Medium', 'MS'], ['Wide', 'WS'], ['Aerial', 'AER'], ['Detail', 'DET'], ['Extreme wide', 'EWS'], ['Medium close-up', 'MCU'], ['Extreme close-up', 'ECU'], ['Over the shoulder', 'OTS'], ['Two-shot', '2S'], ['POV', 'POV'], ['Insert', 'INS'], ['Cutaway', 'CUT']]
export const TAGS = ['Goal', 'Obstacle', 'Turning Point', 'Reaction']
export const WHO = ['Director', 'Producer', 'Client', 'Editor']
export const ROLES: [Role, string][] = [['dx', 'Dialogue'], ['mx', 'Music'], ['fx', 'Effects'], ['ad', 'Audio description']]

// ── templates: [share of the length, name, color] ──
type Beat = [number, string, string]
export type Tpl = { id: string; name: string; secs: number; pace: number; beats: Beat[]; note: string }
export const GENRES: Tpl[] = [
  { id: 'drama', name: 'Drama', secs: 600, pace: 5, note: 'Long shots, held reactions, silence before the turn.', beats: [[0, 'Setup', C.Setup], [0.12, 'What they want', C['Rising Action']], [0.25, 'Turning Point 1', C['Turning Point']], [0.5, 'No way back', C['Rising Action']], [0.62, 'Reaction Hold', C['Reaction Hold']], [0.75, 'Turning Point 2', C['Turning Point']], [0.84, 'Dramatic Silence', C['Dramatic Silence']], [0.87, 'Climax', C.Climax], [0.94, 'Resolution', C.Resolution]] },
  { id: 'thriller', name: 'Thriller', secs: 600, pace: 3.5, note: 'A question early, shorter shots as the danger grows.', beats: [[0, 'Hook: the danger', C.Climax], [0.08, 'Setup', C.Setup], [0.22, 'First clue', C['Rising Action']], [0.4, 'False safety', C['Dramatic Silence']], [0.5, 'Twist', C['Turning Point']], [0.75, 'Chase', C['Rising Action']], [0.88, 'Climax', C.Climax], [0.95, 'Payoff', C.Payoff]] },
  { id: 'horror', name: 'Horror', secs: 480, pace: 4, note: 'Quiet, wait longer than is comfortable, then the scare.', beats: [[0, 'Normal life', C.Setup], [0.15, 'Something is wrong', C['Rising Action']], [0.32, 'Silence', C['Dramatic Silence']], [0.35, 'First scare', C.Climax], [0.55, 'They know', C['Turning Point']], [0.78, 'Silence', C['Dramatic Silence']], [0.81, 'Final scare', C.Climax], [0.93, 'After', C.Resolution]] },
  { id: 'action', name: 'Action', secs: 300, pace: 2, note: 'Fast cuts, a breath between two set pieces.', beats: [[0, 'Cold start', C.Climax], [0.1, 'The mission', C.Setup], [0.3, 'Set piece 1', C['Rising Action']], [0.45, 'Breath', C['Reaction Hold']], [0.55, 'Set piece 2', C['Rising Action']], [0.72, 'All is lost', C['Turning Point']], [0.8, 'Climax', C.Climax], [0.95, 'Payoff', C.Payoff]] },
  { id: 'comedy', name: 'Comedy', secs: 300, pace: 3, note: 'Set up, pause, punchline, then hold on the face.', beats: [[0, 'Setup', C.Setup], [0.15, 'First joke', C.Payoff], [0.18, 'Reaction Hold', C['Reaction Hold']], [0.4, 'It gets worse', C['Rising Action']], [0.7, 'Disaster', C.Climax], [0.88, 'Callback', C.Payoff], [0.94, 'Last laugh', C.Resolution]] },
  { id: 'docu', name: 'Documentary', secs: 1200, pace: 6, note: 'A question, the people, the turn, what it means.', beats: [[0, 'The question', C.Setup], [0.1, 'Meet the people', C.Setup], [0.3, 'Evidence', C['Rising Action']], [0.5, 'The other side', C['Turning Point']], [0.75, 'What nobody said', C.Climax], [0.9, 'What it means', C.Resolution]] },
  { id: 'trailer', name: 'Trailer', secs: 120, pace: 1.6, note: 'Three small acts, title near the end, one last sting.', beats: [[0, 'Act 1: the world', C.Setup], [0.28, 'Hit: things change', C['Turning Point']], [0.32, 'Act 2: the trouble', C['Rising Action']], [0.6, 'Silence', C['Dramatic Silence']], [0.63, 'Act 3: montage', C.Climax], [0.88, 'Title', C.Payoff], [0.95, 'Last sting', C.Climax]] },
  ...[6, 15, 30, 60].map((s): Tpl => ({ id: `ad${s}`, name: `Commercial ${s}s`, secs: s, pace: s < 10 ? 1.5 : 2, note: s < 10 ? 'One idea, one picture, the brand.' : 'Hook, problem, product, proof, what to do now.', beats: s < 10 ? [[0, 'Hook', C.Climax], [0.35, 'Product', C.Payoff], [0.75, 'Logo', C.Resolution]] : [[0, 'Hook', C.Climax], [0.15, 'Problem', C.Setup], [0.35, 'Product', C['Turning Point']], [0.6, 'Proof', C['Rising Action']], [0.84, 'Call to action', C.Payoff]] })),
]
/** Whole ways of working: shape, frame rate, sections, target length and the names of the sound tracks. */
export type Print = Tpl & { res?: string; fps: number; tracks: [string, Role][] }
const TR: [string, Role][] = [['Dialogue', 'dx'], ['Music', 'mx'], ['Effects', 'fx'], ['Ambience', 'fx']]
export const PRINTS: Print[] = [
  { id: 'feature', name: 'Feature Film', secs: 6600, pace: 5, res: '4096x1716', fps: 24, tracks: TR, note: 'Wide 2.39:1, 24 fps, 110 minutes, a marker for every reel and act.', beats: [[0, 'Reel 1 · Act 1', C.Setup], [0.17, 'Reel 2', C['Rising Action']], [0.25, 'Act 2', C['Turning Point']], [0.34, 'Reel 3', C['Rising Action']], [0.5, 'Reel 4 · Midpoint', C['Turning Point']], [0.67, 'Reel 5', C['Rising Action']], [0.75, 'Act 3', C['Turning Point']], [0.84, 'Reel 6 · Climax', C.Climax], [0.95, 'Resolution', C.Resolution]] },
  { id: 'tv', name: 'Episodic TV', secs: 2640, pace: 4, res: '1920x1080', fps: 25, tracks: TR, note: 'Cold open, act breaks, and a clock that counts to exactly 44 minutes.', beats: [[0, 'Cold open', C.Climax], [0.06, 'Titles', C.Setup], [0.08, 'Act 1', C.Setup], [0.3, 'Break 1', C['Dramatic Silence']], [0.302, 'Act 2', C['Rising Action']], [0.54, 'Break 2', C['Dramatic Silence']], [0.542, 'Act 3', C['Turning Point']], [0.78, 'Break 3', C['Dramatic Silence']], [0.782, 'Act 4', C.Climax], [0.97, 'Tag', C.Payoff]] },
  { ...GENRES[5], id: 'pdocu', secs: 3120, res: '1920x1080', fps: 25, tracks: [['Interviews', 'dx'], ['Narration', 'dx'], ['Music', 'mx'], ['Ambience', 'fx']], note: 'Interviews first: the paper edit opens, 52 minutes, 25 fps.' },
  { ...GENRES[6], id: 'ptrailer', res: '1920x1080', fps: 24, tracks: [['Dialogue', 'dx'], ['Music', 'mx'], ['Hits and risers', 'fx'], ['Whooshes', 'fx']], note: 'Three small acts in two minutes, tracks for hits and risers.' },
  { ...GENRES.find((g) => g.id === 'ad60')!, id: 'pad', name: 'Commercial / Corporate', res: '1920x1080', fps: 25, tracks: TR, note: 'A 60 second master. Then make the 30, 15 and 6 second cutdowns from it.' },
  { id: 'social', name: 'Social / YouTube', secs: 45, pace: 1.8, res: '1080x1920', fps: 30, tracks: [['Voice', 'dx'], ['Music', 'mx'], ['Effects', 'fx']], note: 'Upright 9:16, a hook in the first 3 seconds, big captions.', beats: [[0, 'Hook (first 3 seconds)', C.Climax], [0.08, 'Promise', C.Setup], [0.25, 'Point 1', C['Rising Action']], [0.5, 'Point 2', C['Rising Action']], [0.72, 'Payoff', C.Payoff], [0.9, 'Follow or loop', C.Resolution]] },
  { id: 'reel', name: 'Showreel', secs: 60, pace: 2, res: '1920x1080', fps: 25, tracks: [['Music', 'mx'], ['Sound', 'dx'], ['Effects', 'fx']], note: 'Your best work in one minute: picked and best rated clips, short and around their middle.', beats: [[0, 'Name card', C.Setup], [0.05, 'Best shot first', C.Climax], [0.3, 'Range of work', C['Rising Action']], [0.6, 'Build up', C['Turning Point']], [0.85, 'Second best shot last', C.Payoff], [0.94, 'Contact', C.Resolution]] },
]
/** The clips of a showreel: picked takes first, then the best rated, each short and around its middle, never the same take twice in a row. */
export function reelParts(media: Record<string, Media>, secs: number, pace: number): [string, number, number][] {
  const meta = getLib().meta, l = Object.keys(media).filter((k) => media[k].kind === 'video' && !media[k].lost && media[k].duration >= 0.5 && meta[k]?.flag !== 'reject' && (meta[k]?.flag === 'pick' || (meta[k]?.rate || 0) >= 4)).sort((a, b) => +(meta[b]?.flag === 'pick') - +(meta[a]?.flag === 'pick') || (meta[b]?.rate || 0) - (meta[a]?.rate || 0) || media[a].name.localeCompare(media[b].name))
  const parts = l.flatMap((k) => (meta[k]?.subs?.length ? meta[k]!.subs!.map((s) => [k, s.in, s.out]) : [[k, 0, media[k].duration]]) as [string, number, number][]), out: [string, number, number][] = []
  // the first round takes one part of every take, the next rounds the parts that are left
  const turn = new Map<string, number>(), order = parts.map((x) => { const n = turn.get(x[0]) || 0; turn.set(x[0], n + 1); return { x, n } }).sort((a, b) => a.n - b.n).map((q) => q.x)
  let left = secs
  for (const [k, a, b] of order) { if (left < 0.2) break; const d = Math.min(pace, b - a, left), at = a + (b - a - d) / 2; if (d < 0.2) continue; out.push([k, +at.toFixed(3), +(at + d).toFixed(3)]); left -= d }
  return out
}
const TNOTE = 'From the template '
/** Puts the sections of a template on the timeline as markers. Markers of an earlier template go, the user's own stay. */
export function template(p: Project, t: Tpl, secs: number, bpm = 0): Project {
  const own = (p.marks || []).filter((m) => !m.note?.startsWith(TNOTE)), note = TNOTE + t.name, l = t.beats.map(([s, name, color]) => ({ id: uid(), t: +(s * secs).toFixed(3), name, color, note }))
  if (bpm > 0) { const bar = 240 / bpm; for (let i = 1; i * bar < secs && l.length < 320; i++) if (!l.some((x) => Math.abs(x.t - i * bar) < 0.15)) l.push({ id: uid(), t: +(i * bar).toFixed(3), name: `Bar ${i + 1}`, color: '#64748b', note }) }
  return withProd({ ...p, marks: [...own, ...l].sort((a, b) => a.t - b.t).slice(0, 500) }, { bp: t.id, target: secs })
}
/** A shorter version of the film: the weakest clips go first, the rest are cut around their middle until the length fits. */
export function cutdown(p: Project, secs: number, media: Record<string, Media>): Project {
  const meta = getLib().meta, st = starts(p), fps = p.fps || 30, rate = (c: Clip) => (meta[c.media]?.flag === 'pick' ? 6 : meta[c.media]?.rate || 0) + (c.flag ? 3 : 0), least = secs <= 6 ? 0.8 : secs <= 15 ? 1 : 1.4
  const keep = p.clips.map((c, i) => ({ c, i, d: clipLen(c), at: st[i] })), most = Math.max(1, Math.floor(secs / least))
  while (keep.length > most) { let k = keep.length > 2 ? 1 : 0; for (let j = 1; j < keep.length - 1; j++) if (rate(keep[j].c) < rate(keep[k].c) || (rate(keep[j].c) === rate(keep[k].c) && keep[j].d < keep[k].d)) k = j; keep.splice(k, 1) }
  // everyone gets the same share, but nobody more than they have
  let left = secs, l = [...keep].sort((a, b) => a.d - b.d); const want = new Map<number, number>()
  l.forEach((x, j) => { const d = Math.min(x.d, left / (l.length - j)); want.set(x.i, Math.max(2 / fps, Math.round(d * fps) / fps)); left -= d })
  let at = 0; const map: { a: number; b: number; to: number }[] = []
  const clips = keep.map(({ c, i, d, at: old }) => {
    const w = want.get(i)!, off = c.ramp ? 0 : ((d - w) / 2) * c.speed, a = +(c.in + off).toFixed(3); map.push({ a: old + off / c.speed, b: old + off / c.speed + w, to: at }); at += w
    return { ...c, id: uid(), in: media[c.media]?.kind === 'image' ? c.in : a, out: +((media[c.media]?.kind === 'image' ? c.in : a) + w * c.speed).toFixed(3), trans: undefined, fadeIn: 0.04, fadeOut: 0.04, ...(off > 0 ? { kf: undefined } : {}) } as Clip
  })
  const to = (t: number) => { const m = map.find((x) => t >= x.a - 0.01 && t < x.b); return m ? m.to + t - m.a : null }
  const free = <X extends { start: number }>(q: X[], len: (x: X) => number, cut: (x: X, d: number) => X) => q.flatMap((x) => { const s = to(x.start); return s === null || at - s < 0.3 ? [] : [cut({ ...x, id: uid(), start: +s.toFixed(3) }, Math.min(len(x), at - s))] })
  return withProd({ ...p, clips, marks: [], texts: free(p.texts, (x) => x.dur, (x, d) => ({ ...x, dur: +d.toFixed(3) })), overlays: free(p.overlays, (x) => x.dur, (x, d) => ({ ...x, dur: +d.toFixed(3) })), adjust: (p.adjust || []).filter((x) => x.dur > total(p) * 0.8).map((x) => ({ ...x, start: 0, dur: at })),
    audio: p.audio.flatMap((x) => { const d = x.out - x.in, long = d > secs * 0.8, s = long ? 0 : to(x.start); return s === null ? [] : [{ ...x, id: uid(), start: +s.toFixed(3), out: +(x.in + Math.min(d, at - s)).toFixed(3), fadeOut: long ? Math.min(1, at / 5) : x.fadeOut }] }), io: null, cover: null }, { target: secs, lock: null, snaps: [], ab: null, bp: `ad${secs}` })
}

// ── the sound tracks and what they carry ──
export const tracksOf = (p: Project): { k: string; name: string }[] => {
  const s = (p.mix?.s || {}) as any, rows = Math.max(0, ...p.audio.map((a) => (a.row || 0) + 1))
  return [{ k: 'V', name: s.V?.name || 'V1 Video' }, ...(p.overlays.length ? [{ k: 'O', name: s.O?.name || 'Overlays' }] : []), ...Array.from({ length: rows }, (_, i) => ({ k: `A${i}`, name: s[`A${i}`]?.name || `A${i + 1}` }))]
}
/** What a track carries when nobody said it: by its name, its files and how long they are. */
export function roleOf(p: Project, media: Record<string, Media>, k: string): Role {
  const said = prodOf(p).roles?.[k]; if (said) return said; if (k === 'V' || k === 'O') return 'dx'
  const row = +k.slice(1), l = p.audio.filter((a) => (a.row || 0) === row), n = `${(p.mix?.s as any)?.[k]?.name || ''} ${l.map((a) => media[a.media]?.name || '').join(' ')}`.toLowerCase()
  if (/music|song|beat|score|instrumental|melody/.test(n) || l.some((a) => a.duck)) return 'mx'
  if (/whoosh|impact|riser|hit|foley|sfx|effect|ambien|room tone|2-pop/.test(n)) return 'fx'
  if (/voice|dialog|dub|adr|speech|narrat|interview/.test(n)) return 'dx'
  return l.length && l.every((a) => a.out - a.in > 45) ? 'mx' : l.length && l.every((a) => a.out - a.in < 4) ? 'fx' : 'dx'
}

// ── where AI helped ──
const AI: Record<string, string> = { upscale: 'Upscaled by AI', voice: 'AI voice', dub: 'AI dubbing', stems: 'Sound separated by AI', remove: 'Object removed by AI', expand: 'Picture extended by AI', video: 'Made by AI', cutout: 'Background removed by AI', image: 'Made by AI' }
export function aiUses(p: Project, media: Record<string, Media>): { id: string; what: string; name: string; at: number }[] {
  const st = starts(p), out: { id: string; what: string; name: string; at: number }[] = [], add = (x: any, at: number) => {
    const m = media[x.media] as any, say = new Set<string>(); if (m?.ai) say.add(AI[m.ai] || 'Made by AI'); if (x.voice?.vclean) say.add('Voice cleaned by AI'); if (x.auto || x.tf?.auto) say.add('Background removed by AI')
    if ((x.gfx?.n || []).some((n: any) => /depth|face|person|smask|relight/.test(n.k))) say.add('AI mask'); for (const s of say) out.push({ id: x.id, what: s, name: m?.name || 'Clip', at })
  }
  p.clips.forEach((c, i) => add(c, st[i])); p.overlays.forEach((o) => add(o, o.start)); p.audio.forEach((a) => add(a, a.start))
  const w = p.texts.filter((t) => (t as any).words?.length || (t.cap && t.tr)); if (p.texts.some((t) => t.cap)) out.push({ id: p.texts.find((t) => t.cap)!.id, what: w.length ? 'Subtitles translated or heard by AI' : 'Subtitles (heard by AI when made from the sound)', name: `${p.texts.filter((t) => t.cap).length} subtitles`, at: p.texts.find((t) => t.cap)!.start })
  return out.sort((a, b) => a.at - b.at)
}

// ── time ──
/** The timecode of the project: drop-frame when its settings say so. */
export { tcf } from '../tc'
export const dropOf = (p: Project) => (p as any).set?.tcm === 'df' && drops(p.fps || 30)
export const tcOf = (p: Project, t: number) => tcf(t, p.fps || 30, dropOf(p))
export const hms = (s: number) => { const v = Math.max(0, Math.round(s)), h = Math.floor(v / 3600), m = Math.floor(v / 60) % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}` : `${m}:${String(v % 60).padStart(2, '0')}` }
/** Title_v01_20261223 */
export const verName = (p: Project, n: number, d = new Date()) => `${p.name.trim().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'Film'}_v${String(n).padStart(2, '0')}_${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`
export const fileOf = (s: string) => s.replace(/[<>:"/\\|?*]+/g, '').trim() || 'project'
export const csv = (rows: (string | number)[][]) => '\ufeff' + rows.map((r) => r.map((x) => { const s = String(x ?? ''), v = typeof x === 'string' && /^[=+\-@]/.test(s) ? `'${s}` : s; return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v }).join(',')).join('\r\n')

// ── the engine ──
export const PROD = '/api/video/studio/prod/'
export const oops = (e: any) => { const m = String(e?.message || e); toast(/^not found$|404/i.test(m) ? 'This needs the newest Fulato Studio engine. Close Fulato Studio and open it again.' : m, false) }
export async function pdf(title: string, text: string, name: string) {
  const r = await post(PROD + 'pdf', { title, text }), b = Uint8Array.from(atob(r.pdf), (c) => c.charCodeAt(0)); save(new Blob([b], { type: 'application/pdf' }), name)
}
/** A long job on the PC: its progress, its result, and stopping it. */
export function useJob(done: (r: any, kind: string) => void, base = PROD) {
  const [job, setJob] = useState<any>(null), id = useRef<any>(0), last = useRef(done); last.current = done
  const poll = () => { api<any>('/api/video/studio/library/job').then((r) => { const j = r.job || {}; setJob(j); if (j.status === 'running') id.current = setTimeout(poll, 500); else if (j.status === 'error') { setJob(null); toast(j.error, false) } else if (j.status === 'done') { setJob(null); last.current(j.result, j.kind) } else setJob(null) }).catch((e) => { setJob(null); oops(e) }) }
  useEffect(() => () => clearTimeout(id.current), [])
  return { job: job?.status === 'running' ? job : null, start: async (what: string, body: any) => { try { setJob({ status: 'running', pct: 0, step: '' }); const r = await post(base + what, body); setJob(r.job); poll() } catch (e) { setJob(null); oops(e) } }, stop: () => void post('/api/video/studio/library/stop', {}).catch(oops) }
}
/** The timing of the picture: Picture Lock holds this. Color, sound, titles and notes stay free. */
export const timing = (p: Project) => JSON.stringify([p.clips.map((c) => [c.sub ? c.id : c.media, +c.in.toFixed(3), +c.out.toFixed(3), +c.speed.toFixed(4), c.off ? 1 : 0, (c as any).trans?.dur && (c as any).trans.kind !== 'none' ? (c as any).trans.dur : 0]), p.overlays.map((o) => [o.media, +o.start.toFixed(3), +o.dur.toFixed(3), +(o.in || 0).toFixed(3)])])
/** What belongs to a cut: everything a swap of two cuts exchanges. */
const CUT = ['clips', 'texts', 'audio', 'overlays', 'adjust', 'marks', 'tracks', 'mix', 'master', 'io', 'groups', 'gtl', 'gshare'] as const
/** Keeps the project as it is now as a version that stays. Gives the list of versions, the new one first. */
export const keepVersion = async (E: any, label: string) => { await E.saveNow(); return (await post(PROD + 'snapshot', { project: E.pid, label, pin: true })).versions as any[] }
/** Puts the other of the two cuts on the timeline and keeps the one that was there. */
export async function swapCuts(E: any) {
  const ab = prodOf(E.pRef.current).ab; if (!ab) return
  const t = E.tRef.current, now = (await keepVersion(E, `Cut ${ab.show.toUpperCase()}`))[0].id, q = (await api<any>(`/api/video/studio/projects/${E.pid}/history/${ab.show === 'a' ? ab.b : ab.a}`)).project, next: any = { ...E.pRef.current }
  for (const k of CUT) if (k in q) next[k] = q[k]; else delete next[k]
  const show = ab.show === 'a' ? 'b' : 'a'; E.commit(withProd(next, { ab: { ...ab, [ab.show]: now, show } as any }), undefined, true, true); E.seek(Math.min(t, total(next))); toast(`Cut ${show.toUpperCase()}`)
}
