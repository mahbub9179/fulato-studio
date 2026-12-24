import D0 from '../../../../fulato_studio/deliver.json'
import { clipLen, starts } from '../../Editor'
import type { Media, Project } from '../host'
import { ioOf } from '../menu/ops'
import { setOf } from '../menu/prefs'
import { aiUses, prodOf, roleOf, tracksOf } from '../prod/data'

/** Everything the Deliver page and Quick Export offer comes from this file; the engine checks jobs against the same one. */
export type Preset = { id: string; name: string; icon?: string; text?: string; color?: string; quick?: boolean; shape?: 'wide' | 'tall'; job: Partial<Job> }
export const D = D0 as unknown as {
  containers: Record<string, { name: string; ext: string; video: string[]; audio: string[]; subs: string; chapters: boolean }>; sound: Record<string, string>; video: Record<string, string>; audio: Record<string, string>
  profiles: Record<string, Record<string, string>>; encoders: Record<string, Record<string, string>>; encoderNames: Record<string, string>; fps: number[]; kbps: number[]; rates: Record<string, number[]>; bits: Record<string, number[]>; alpha: Record<string, string[]>
  space: Record<string, string>; gamma: Record<string, string>; levels: Record<string, string>; scale: Record<string, string>; loudness: Record<string, { name: string; i: number; tp: number }>
  names: Record<string, string>; sizes: [number, number, string][]; bpp: Record<string, any>; presets: Preset[]; youtube: { visibility: string[]; category: string[] }; tiktok: { visibility: string[] }
}
export type Meta = { upload?: boolean; title?: string; description?: string; caption?: string; visibility?: string; category?: string; thumb?: string; comments?: boolean }
/** One export's settings. Zero and empty mean "same as the project" or "automatic". */
export type Job = {
  pre: string; on: boolean; aon: boolean; fmt: string; codec: string; prof: string; enc: string; w: number; h: number; vert: boolean; fps: number; kbps: number; gop: number; cs: string; gm: string; lv: string; net: boolean; alpha: boolean; scale: string; q: 'draft' | 'looks' | 'delivery'; proxy: boolean
  ac: string; akbps: number; sr: number; bits: number; trk: string; mono: boolean; disc: boolean; norm: { i: number; tp: number } | null; std: string; aim: { i: number; tp: number }
  name: string; src: boolean; uniq: '' | 'prefix' | 'suffix'; dir: string; sub: string; srt: string; ch: string; hnd: number; each: boolean; whole: boolean; site: string; meta: Meta; shapes?: string[]; cov?: boolean; burn?: { k: string; at: string; text?: string }[]; size?: number; part?: [number, number]
  /** broadcast and film: exact American speed, drop-frame timecode, fields, shutter, rate control, premultiplied alpha, no titles, speakers, roles of the tracks, the reviewer of a screener */
  ntsc?: boolean; df?: boolean; scan?: '' | 'tff' | 'bff' | 'pull'; shut?: number; rc?: '' | 'cbr' | '2p'; premul?: boolean; txl?: boolean; chn?: number; roles?: Record<string, string>; scr?: { name: string; mail: string; code: string } | null
  /** the file may not be larger than so many MB; the film is drawn in parts of so many seconds, and finished parts are kept when an export stops; one row of a table: words and media */
  mb?: number; chunk?: number; fill?: Record<string, string>; swap?: Record<string, string>
}
/** Codecs whose size can be chosen. */
export const sized = (j: Job) => j.on && !['prores', 'dnxhr', 'gif', 'png', 'dpx', 'tiff', 'exr', 'jpg'].includes(j.codec) && j.fmt !== 'seq'
/** Codecs that can hold two half pictures in a frame. */
export const SCANS = ['h264', 'prores']
export const SHAPES: [string, string][] = [['16:9', 'Wide'], ['9:16', 'Tall'], ['1:1', 'Square'], ['4:5', 'Portrait']]
export const shapeOf = (w: number, h: number) => SHAPES.find(([k]) => { const [a, b] = k.split(':').map(Number); return Math.abs(w / h - a / b) < 0.01 })?.[0] || ''
export const hasCaps = (p: Project) => p.texts.some((x: any) => x.cap)
/** The size a project is exported in when nothing else is chosen. */
export const ownSize = (p: Project): [number, number] => { const [w, h] = String(setOf(p).res || `${p.w}x${p.h}`).split('x').map(Number); return [w || p.w, h || p.h] }
/** A new export: the defaults come from Project Settings. */
export function fresh(p: Project): Job {
  const s = setOf(p)
  return { pre: 'custom', on: true, aon: true, fmt: 'mp4', codec: 'h264', prof: '', enc: 'auto', w: 0, h: 0, vert: false, fps: 0, kbps: 0, gop: 0, cs: '', gm: '', lv: '', net: true, alpha: false, scale: s.ofit || 'fill', q: 'looks', proxy: false,
    ac: 'aac', akbps: 320, sr: +s.sr || 48000, bits: 24, trk: 'main', mono: false, disc: false, norm: null, std: s.std || 'youtube', aim: { i: +s.lufs, tp: +s.tp },
    name: '', src: false, uniq: '', dir: '', sub: '', srt: hasCaps(p) ? s.subfmt || 'burn' : '', ch: '', chunk: 60, hnd: 0, each: false, whole: false, site: '', meta: {} }
}
/** Settings that do not go together are changed to what does (the engine does the same). */
export function fit(j: Job): Job {
  const c = D.containers[j.fmt] || D.containers.mp4, n = { ...j }
  if (!c.video.includes(n.codec)) n.codec = c.video[0]
  const pr = D.profiles[n.codec]; if (!pr?.[n.prof] && !(pr && n.prof in pr)) n.prof = n.codec === 'prores' || n.codec === 'dnxhr' ? 'hq' : ''
  const l = n.on ? c.audio : Object.keys(D.sound); if (!l.length) n.aon = !n.on; else if (!l.includes(n.ac)) n.ac = l[0]
  if (!n.on) n.aon = true
  if (!D.rates[n.ac].includes(n.sr)) n.sr = 48000
  if (D.bits[n.ac] && !D.bits[n.ac].includes(n.bits)) n.bits = 24
  if (!D.alpha[n.fmt]?.includes(n.codec)) n.alpha = false
  if (n.enc !== 'auto' && !D.encoders[n.codec]?.[n.enc]) n.enc = 'auto'
  if (n.srt === 'embed' && !(n.on && c.subs)) n.srt = 'srt'
  if (!n.on && n.srt === 'burn') n.srt = ''
  if (n.mb && !sized(n)) n.mb = 0
  if (n.scan && !SCANS.includes(n.codec)) n.scan = ''
  if (n.ac === 'mp3' && (n.chn || 2) > 2) n.chn = 2
  return n
}
const big = (p: Project) => Math.min(...ownSize(p)) >= 2160
export function withPreset(p: Project, id: string, was: Job): Job {
  const x = D.presets.find((q) => q.id === id); if (!x) return was
  const keep = { name: was.name, dir: was.dir, sub: was.sub, shapes: was.shapes, cov: was.cov, burn: was.burn, size: was.size, src: was.src, uniq: was.uniq, each: was.each, whole: was.whole, hnd: was.hnd, srt: was.srt, ch: was.ch, chunk: was.chunk }
  if (id === 'custom') return { ...was, pre: 'custom', site: '' }
  const [w, h] = ownSize(p), n: Job = { ...fresh(p), ...keep, ...x.job, pre: id }
  if (x.shape === 'wide' && Math.abs(w / h - 16 / 9) > 0.01) [n.w, n.h] = big(p) ? [3840, 2160] : [1920, 1080]
  if (x.shape === 'tall') { n.vert = true; if (Math.abs(w / h - 9 / 16) > 0.01) [n.w, n.h] = [1080, 1920] }
  if (n.norm) n.aim = n.norm
  if (n.site === 'youtube') n.meta = { title: p.name, visibility: 'Private', category: D.youtube.category[0], thumb: '' }
  if (n.site === 'tiktok') n.meta = { visibility: 'Public', comments: true }
  if (n.site === 'vimeo') n.meta = { title: p.name }
  return fit(n)
}
export const sizeOf = (p: Project, j: Job): [number, number] => (j.w && j.h ? [j.w, j.h] : ownSize(p))
export const sizeName = (w: number, h: number) => { const n = D.sizes.find(([a, b]) => a === w && b === h)?.[2]; return `${w} x ${h}${n ? ` ${n}` : ''}` }
export const fpsOf = (p: Project, j: Job) => j.fps || p.fps || 30
export const codecName = (j: Job) => (!j.on ? D.audio[j.ac] : j.codec === 'prores' || j.codec === 'dnxhr' ? `${D.video[j.codec]} ${j.alpha && j.codec === 'prores' ? '4444' : D.profiles[j.codec][j.prof] || ''}` : D.names[j.codec] || D.video[j.codec])
/** Hours:minutes:seconds:frames. */
export const frames = (t: number, fps: number) => { const f = Math.max(0, Math.round(t * fps)), q = (n: number) => String(n).padStart(2, '0'), r = Math.round(fps), s = Math.floor(f / r); return `${q(Math.floor(s / 3600))}:${q(Math.floor(s / 60) % 60)}:${q(s % 60)}:${q(f % r)}` }
export const hms = (t: number) => { const s = Math.max(0, Math.round(t)), q = (n: number) => String(n).padStart(2, '0'); return `${q(Math.floor(s / 3600))}:${q(Math.floor(s / 60) % 60)}:${q(s % 60)}` }
export const bytes = (n: number) => (n >= 1e9 ? `${(n / 1e9).toFixed(n >= 1e10 ? 0 : 1)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e8 ? 0 : 1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`)
/** About how big the file will be. A fixed bit rate gives nearly the real size, "automatic" depends on the picture. */
export function guess(p: Project, j: Job, secs: number): number {
  let b = 0; const f = fpsOf(p, j)
  if (j.on) { let [w, h] = sizeOf(p, j), r = f; if (j.fmt === 'gif') { const k = 640 / Math.max(w, h); w *= k; h *= k; r = Math.min(15, f) }
    const v = D.bpp[j.codec], q = { draft: 0.55, looks: 1, delivery: 1.6 }[j.q]; b += j.kbps && !['prores', 'dnxhr', 'gif'].includes(j.codec) && j.fmt !== 'seq' ? j.kbps * 1000 : (typeof v === 'number' ? v * (j.fmt === 'seq' || j.fmt === 'gif' ? 1 : q) : v[j.prof] || 3.5) * w * h * r }
  if (j.aon && (!j.on || D.containers[j.fmt].audio.length)) b += j.ac === 'pcm' ? j.sr * j.bits * (j.chn || 2) : j.ac === 'flac' ? j.sr * j.bits * 1.2 : j.akbps * 1000
  return j.mb && sized(j) ? Math.min(j.mb * 1e6, (b * secs) / 8) : (b * secs) / 8
}
/** The part of the film that is exported: In to Out when they are set, else everything. */
export const partOf = (p: Project, j: Job, dur: number): [number, number] => { const io = j.whole ? null : ioOf(p); return io ? [Math.max(0, io[0]), Math.min(dur, io[1])] : [0, dur] }
/** The jobs these settings make: one, or one for every clip. */
export function jobsOf(p: Project, media: Record<string, Media>, j: Job, dur: number): Job[] {
  const l = parts(p, media, j, dur), own = shapeOf(...sizeOf(p, j)), more = j.on ? (j.shapes || []).filter((k) => k !== own) : [], short = Math.min(...sizeOf(p, j))
  return [...l, ...more.flatMap((k) => { const [a, b] = k.split(':').map(Number), m = short / Math.min(a, b); return l.map((x) => ({ ...x, name: `${x.name} ${k.replace(':', 'x')}`, w: Math.round((a * m) / 2) * 2, h: Math.round((b * m) / 2) * 2, vert: b > a })) })].map(({ shapes: _s, ...x }) => x as Job)
}
function parts(p: Project, media: Record<string, Media>, j: Job, dur: number): Job[] {
  const ai = prodOf(p).aitag === false ? [] : [...new Set(aiUses(p, media).map((x) => x.what))], base = (j.name.trim() || p.name).slice(0, 90), n = { ...fit(j), name: base, ...(ai.length ? { note: `AI was used in this film: ${ai.join(', ')}.`.slice(0, 300) } : {}), norm: j.norm ? j.aim : null, ...(/^r/.test(j.trk) ? { roles: Object.fromEntries(tracksOf(p).map((x) => [x.k, roleOf(p, media, x.k)])) } : {}) }, [a, b] = partOf(p, j, dur)
  if (!j.each) return [{ ...n, part: a > 0.001 || b < dur - 0.001 ? [a, b] : undefined }]
  const st = starts(p)
  return p.clips.flatMap((c, i) => { const x = Math.max(a, st[i]), y = Math.min(b, st[i + 1] ?? st[i] + clipLen(c)); return y - x < 0.1 || (c as any).off ? [] : [{ ...n, name: j.src ? base : `${base} ${String(i + 1).padStart(2, '0')} ${(media[c.media]?.name || 'clip').replace(/\.\w+$/, '')}`.slice(0, 110), part: [x, y] as [number, number] }] })
}
/** The picture that stands for a part of the film. */
export function coverOf(p: Project, media: Record<string, Media>, at: number): string {
  const st = starts(p); let i = -1; st.forEach((t, k) => { if (t <= at + 0.02) i = k }); const c = p.clips[Math.max(0, i)]; return c && media[c.media]?.kind !== 'audio' ? c.media : ''
}
