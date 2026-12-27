/** Video Studio on a phone without a PC: answers the same `/api/video/…` calls as the engine (fulato_studio/studio.py), so the
 *  same Studio and Editor screens run on both. Projects and media stay in this phone's own storage; nothing is uploaded. */
import { LUT_TABLES, readCube } from './grade'
import TPL_DATA from '../../fulato_studio/studio_templates.json'
import { post, useStore } from './api'
import { setStudioUrl } from './standalone'

export type PMedia = {
  id: string; owner: string; name: string; kind: 'video' | 'image' | 'audio'; dur: number; w: number; h: number; sound: boolean; thumb: string; blob: Blob
  added?: number; made?: boolean
}
export type PExport = {
  status?: 'running' | 'done' | 'error' | 'cancelled'; pct?: number; step?: string; output?: string; error?: string; cover?: string
  started?: number; finished?: number; batch?: { i: number; of: number; files: string[]; aspect?: string }; native?: boolean; gallery?: boolean
}
export type PProject = {
  id: string; owner: string; name: string; w: number; h: number; fps: number; bg: string; clips: any[]; texts: any[]; audio: any[]; overlays: any[]
  adjust?: any[]; marks?: any[]; tracks?: any; cover?: number | null; master?: { lufs?: number }; mix?: any; folder?: string; trashed?: number
  created: number; updated: number; export: PExport
}
type Version = { key: string; pid: string; id: string; at: number; label: string; body: any }

export const SIZES: Record<string, [number, number]> = { '9:16': [1080, 1920], '16:9': [1920, 1080], '1:1': [1080, 1080], '4:5': [1080, 1350] }
export const hex = (n: number) => [...crypto.getRandomValues(new Uint8Array(Math.ceil(n / 2)))].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, n)
const now = () => Date.now() / 1000
const DAY = 86400
const owner = () => { const id = useStore.getState().user?.id; if (!id) throw new Error('Please sign in'); return String(id) }

// ------------------------------------------------------------------ storage
const opened: Record<string, Promise<IDBDatabase>> = {}
const open = (name: string, up: (d: IDBDatabase) => void) => (opened[name] ??= new Promise((ok, no) => {
  const r = indexedDB.open(name, 1)
  r.onupgradeneeded = () => up(r.result)
  r.onsuccess = () => ok(r.result)
  r.onerror = () => { delete opened[name]; no(r.error) }
}))
/** Media files, in the same place the first phone editor kept them. */
const mediaDb = () => open('fulato-phone-studio', (d) => { for (const s of ['projects', 'media']) d.createObjectStore(s, { keyPath: 'id' }).createIndex('owner', 'owner') })
const editDb = () => open('fulato-studio', (d) => {
  d.createObjectStore('projects', { keyPath: 'id' }).createIndex('owner', 'owner')
  d.createObjectStore('history', { keyPath: 'key' }).createIndex('pid', 'pid')
})
async function run<T>(db: Promise<IDBDatabase>, store: string, mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const tx = (await db).transaction(store, mode), r = f(tx.objectStore(store))
  return new Promise((ok, no) => {
    tx.oncomplete = () => ok(r.result as T)
    tx.onerror = tx.onabort = () => no(new Error(/quota/i.test(String(tx.error?.name)) ? 'The phone is out of storage. Free some space and try again.' : 'Could not save on this phone.'))
  })
}
type PLut = { id: string; owner: string; name: string; size: number; px: Uint8Array }
const lutDb = () => open('fulato-luts', (d) => { d.createObjectStore('luts', { keyPath: 'id' }).createIndex('owner', 'owner') })
const luts = new Map<string, PLut>()
// 3D models and stills that belong to a person, not to one project
type PShelf = { id: string; owner: string; kind: string; name: string; ext: string; at: number; album?: string; blob: Blob }
const shelfDb = () => open('fulato-shelf', (d) => { d.createObjectStore('items', { keyPath: 'id' }).createIndex('owner', 'owner') })
const shelfUrls = new Map<string, string>()
const shelfShow = ({ id, name, ext, at, album }: PShelf) => ({ id, name, ext, at, album })
async function shelfOf(kind: string) {
  const l = (await run<PShelf[]>(shelfDb(), 'items', 'readonly', (s) => s.index('owner').getAll(owner()))).filter((x) => x.kind === kind).sort((a, b) => b.at - a.at)
  for (const x of l) if (!shelfUrls.has(x.id)) shelfUrls.set(x.id, URL.createObjectURL(x.blob))
  return l
}
export async function toShelf(kind: string, blob: Blob, name: string) {
  await ready()
  if (!blob.size || blob.size > (kind === 'model' ? 80 : 3) * 1024 ** 2) throw new Error('The file is empty or too large.')
  const x: PShelf = { id: hex(12), owner: owner(), kind, name: name.replace(/\.\w+$/, '').slice(0, 60) || kind, ext: (/\.(\w+)$/.exec(name)?.[1] || '').toLowerCase(), at: Date.now() / 1000, blob }
  await run(shelfDb(), 'items', 'readwrite', (s) => s.put(x)); shelfUrls.set(x.id, URL.createObjectURL(blob)); return shelfShow(x)
}
/** Bins, albums, tags and photo edits of this account: one small file on the phone, in the shape the engine uses. */
async function library(b?: any) {
  const id = 'lib-' + owner(), at = await run<PShelf | undefined>(shelfDb(), 'items', 'readonly', (s) => s.get(id)), d: any = { bins: [], smart: [], albums: [], meta: {}, ...(at ? JSON.parse(await at.blob.text()) : {}) }
  if (!b) return d
  for (const k of ['bins', 'smart', 'albums']) if (Array.isArray(b[k])) d[k] = b[k].slice(0, 300)
  for (const [k, v] of Object.entries(b.meta || {}) as [string, any][]) { if (!media.has(k)) continue; const q = v && Object.fromEntries(Object.entries({ ...d.meta[k], ...v }).filter(([, x]) => x !== '' && x !== undefined && x !== null && !(Array.isArray(x) && !x.length))); if (q && Object.keys(q).length) d.meta[k] = q; else delete d.meta[k] }
  await run(shelfDb(), 'items', 'readwrite', (s) => s.put({ id, owner: owner(), kind: 'library', name: 'library', ext: 'json', at: Date.now() / 1000, blob: new Blob([JSON.stringify(d)]) })); return d
}
/** Keeps a .cube colour table on this phone. */
export async function addLut(f: File): Promise<{ lut: { id: string; name: string; size: number } }> {
  await ready()
  if (f.size > 12 * 1024 ** 2) throw new Error('The LUT file is larger than 12 MB.')
  const { n, px } = readCube(await f.text()), l: PLut = { id: hex(10), owner: owner(), name: f.name.replace(/\.\w+$/, '').slice(0, 60) || 'LUT', size: n, px }
  await run(lutDb(), 'luts', 'readwrite', (s) => s.put(l)); luts.set(l.id, l); LUT_TABLES.set(l.id, l2t(l))
  return { lut: { id: l.id, name: l.name, size: l.size } }
}
const l2t = (l: PLut) => ({ n: l.size, px: l.px })
const putProject = (p: PProject) => run(editDb(), 'projects', 'readwrite', (s) => s.put(p))
const versions = async (pid: string) => (await run<Version[]>(editDb(), 'history', 'readonly', (s) => s.index('pid').getAll(pid))).sort((a, b) => b.at - a.at)

// ------------------------------------------------------------------ media: kept in a map, so addresses can be made at once
const media = new Map<string, PMedia>()
const urls = new Map<string, string>()
let loadedFor = ''
let loading: Promise<void> | null = null
async function ready() {
  const me = owner()
  if (loadedFor === me) return
  await (loading ??= (async () => {
    urls.forEach((u) => URL.revokeObjectURL(u)); urls.clear(); media.clear()
    for (const m of await run<PMedia[]>(mediaDb(), 'media', 'readonly', (s) => s.index('owner').getAll(me))) media.set(m.id, m)
    luts.clear(); LUT_TABLES.clear()
    for (const l of await run<PLut[]>(lutDb(), 'luts', 'readonly', (s) => s.index('owner').getAll(me))) { luts.set(l.id, l); LUT_TABLES.set(l.id, l2t(l)) }
    await bringOld(me)
    loadedFor = me
  })().finally(() => { loading = null }))
}
export const getMedia = (id: string) => media.get(id)
export const fileUrl = (id: string) => {
  const m = media.get(id)
  if (!m) return ''
  if (!urls.has(id)) urls.set(id, URL.createObjectURL(m.blob))
  return urls.get(id)!
}
let packUrl: ((pack: string, file: string) => string) | null = null
/** Set by phonePacks: addresses of the sticker files kept on this phone. */
export const setPackUrl = (f: (pack: string, file: string) => string) => { packUrl = f }
/** Something the Studio made before under this name, so it is not made or kept twice. */
export const findMade = (name: string) => [...media.values()].find((m) => m.made && m.name === name)
setStudioUrl((path) => {
  const k = path.match(/^\/api\/video\/studio\/packs\/([^/]+)\/file\/([^/?]+)/)
  if (k) return packUrl?.(k[1], decodeURIComponent(k[2])) || ''
  const m = path.match(/^\/api\/video\/studio\/media\/([^/?]+)\/(\w+)/)
  const h = path.match(/^\/api\/video\/studio\/shelf\/\w+\/([^/?]+)/); if (h) return shelfUrls.get(h[1]) || ''
  if (!m) return ''
  return m[2] === 'thumb' ? media.get(m[1])?.thumb || '' : fileUrl(m[1])
})
/** A media record the way the engine describes it. */
const shape = (m: PMedia) => ({ name: m.name, kind: m.kind, duration: m.dur, w: m.w, h: m.h, has_audio: m.sound, added: m.added || 0, owner: m.owner, proxy: '' })
const small = (src: CanvasImageSource, w: number, h: number) => {
  const c = document.createElement('canvas'), k = Math.min(1, 480 / Math.max(w, h))
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k))
  c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height)
  return c.toDataURL('image/webp', 0.75)
}
const EXT: Record<string, PMedia['kind']> = {
  mp4: 'video', mov: 'video', m4v: 'video', mkv: 'video', webm: 'video', mp3: 'audio', m4a: 'audio', wav: 'audio', aac: 'audio', ogg: 'audio', opus: 'audio', flac: 'audio',
  jpg: 'image', jpeg: 'image', png: 'image', webp: 'image', gif: 'image', heic: 'image', avif: 'image',
}
/** Reads a file (length, size, first picture) and keeps a copy on this phone. */
export async function addMedia(f: Blob, name: string, made = false): Promise<PMedia> {
  await ready()
  const kind = (/^(video|image|audio)\//.exec(f.type)?.[1] as PMedia['kind'] | undefined) || EXT[name.split('.').pop()!.toLowerCase()]
  if (!kind) throw new Error(`"${name}" is not a video, picture or sound file.`)
  const m: PMedia = { id: hex(12), owner: owner(), name, kind, dur: 0, w: 0, h: 0, sound: false, thumb: '', blob: f, added: now(), ...(made ? { made } : {}) }
  if (kind === 'image') {
    const b = await createImageBitmap(f).catch(() => { throw new Error(`"${name}" can't be opened on this phone.`) })
    m.w = b.width; m.h = b.height; m.thumb = small(b, b.width, b.height); b.close()
  } else {
    const { Input, BlobSource, ALL_FORMATS, VideoSampleSink } = await import('mediabunny')
    const input = new Input({ source: new BlobSource(f), formats: ALL_FORMATS })
    try {
      const v = kind === 'video' ? await input.getPrimaryVideoTrack() : null, a = await input.getPrimaryAudioTrack()
      if (kind === 'video' && !v) { if (!a) throw new Error('empty'); m.kind = 'audio' }  // a video file with sound only
      if (v && !(await v.canDecode())) throw new Error('codec')
      m.sound = !!a && (await a.canDecode())
      if (!v && !m.sound) throw new Error('codec')
      m.dur = +(await (v || a)!.computeDuration()).toFixed(3)
      if (v) {
        const s = await new VideoSampleSink(v).getSample((await v.getFirstTimestamp()) + Math.min(0.5, m.dur / 2))
        if (s) {
          m.w = s.displayWidth; m.h = s.displayHeight
          const c = document.createElement('canvas'), k = Math.min(1, 960 / Math.max(m.w, m.h)); c.width = Math.round(m.w * k); c.height = Math.round(m.h * k)
          s.draw(c.getContext('2d')!, 0, 0, c.width, c.height); s.close(); m.thumb = small(c, c.width, c.height)
        }
      }
    } catch { throw new Error(`"${name}" uses a format this phone can't open.`) } finally { input.dispose() }
    if (!(m.dur > 0.05)) throw new Error(`"${name}" is empty.`)
  }
  await run(mediaDb(), 'media', 'readwrite', (s) => s.put(m))
  navigator.storage?.persist?.().catch(() => {})
  media.set(m.id, m)
  return m
}
const asked = (m: PMedia) => ({ media: { id: m.id, ...shape(m) } })
/** The upload call of the Studio and the Editor on a phone: the file is copied into this phone's own storage. */
export const upload = async (f: Blob, name: string) => asked(await addMedia(f, name))

// ------------------------------------------------------------------ projects made with the first, small phone editor
async function bringOld(me: string) {
  const key = `studio.brought.${me}`
  if (localStorage.getItem(key)) return
  const old = await run<any[]>(mediaDb(), 'projects', 'readonly', (s) => s.index('owner').getAll(me))
  for (const o of old) {
    const id = String(o.id).replace(/[^0-9a-f]/g, '').slice(0, 10).padEnd(10, '0')
    if (await run(editDb(), 'projects', 'readonly', (s) => s.get(id))) continue
    const k = 1080 / Math.min(o.w, o.h), at = (o.updated || Date.now()) / 1000
    await putProject({
      id, owner: me, name: String(o.name || 'My video').slice(0, 40), w: Math.round(o.w * k), h: Math.round(o.h * k), fps: 30, bg: '#000000',
      clips: (o.clips || []).map((c: any, i: number) => {
        const l = c.look || {}, a: Record<string, number> = {}
        if (l.bright && l.bright !== 1) a.exposure = +((l.bright - 1) / 0.45).toFixed(3)
        if (l.contrast && l.contrast !== 1) a.contrast = +(l.contrast - 1).toFixed(3)
        if (l.sat !== undefined && l.sat !== 1) a.saturation = +(l.sat - 1).toFixed(3)
        if (l.warm) a.temperature = l.warm
        return {
          id: hex(8), media: c.media, in: c.in, out: c.out, speed: c.speed || 1, volume: c.volume ?? 1, fit: c.fit === 'fill' ? 'cover' : 'contain', bgblur: c.fit !== 'fill',
          ...(Object.keys(a).length ? { look: { adjust: a } } : {}), ...(c.fade && i > 0 ? { trans: { kind: 'black', dur: 0.9 } } : {}),
        }
      }),
      texts: (o.texts || []).map((x: any) => ({
        id: hex(8), text: x.text, start: x.start, dur: Math.max(0.2, x.end - x.start), x: x.x, y: x.y, size: Math.round(x.size * 1080), color: x.color,
        bg: x.box ? '#000000' : '', font: 'bold', anim: 'none', stroke: !x.box,
      })),
      audio: o.music ? [{ id: hex(8), media: o.music.media, start: 0, in: o.music.in || 0, out: o.music.dur, volume: o.music.volume ?? 1 }] : [],
      overlays: [], created: at, updated: at, export: {},
    })
  }
  localStorage.setItem(key, '1')
}

// ------------------------------------------------------------------ timeline maths (fulato_studio/studio.py)
/** Transitions that do not put both clips on screen together. */
const NO_OVERLAP = ['none', 'black', 'white']
export function clipStarts(clips: any[]): number[] {
  let t = 0
  return clips.map((c, i) => {
    if (i > 0 && c.trans && !NO_OVERLAP.includes(c.trans.kind)) t -= c.trans.dur
    const s = t; t += (c.out - c.in) / c.speed
    return s
  })
}
export function duration(p: { clips: any[]; texts: any[]; audio: any[]; overlays?: any[] }): number {
  const st = clipStarts(p.clips), n = p.clips.length - 1, l = p.clips[n]
  return +Math.max(0, l ? st[n] + (l.out - l.in) / l.speed : 0, ...p.texts.map((x) => x.start + x.dur), ...p.audio.map((a) => a.start + a.out - a.in),
    ...(p.overlays || []).map((o) => o.start + o.dur)).toFixed(3)
}

// ------------------------------------------------------------------ projects
const exporting = new Map<string, { state: PExport; stop: AbortController }>()
export async function getProject(pid: string): Promise<PProject> {
  const p = await run<PProject | undefined>(editDb(), 'projects', 'readonly', (s) => s.get(pid))
  if (!p || p.owner !== owner()) throw new Error('That project is not on this phone.')
  const e = exporting.get(pid)
  if (e) p.export = { ...e.state }
  else if (p.export?.status === 'running') p.export = { ...p.export, status: 'error', error: 'Fulato Studio was closed before the export finished. Export again.' }
  return p
}
const forget = async (pid: string) => {
  await run(editDb(), 'projects', 'readwrite', (s) => s.delete(pid))
  for (const v of await versions(pid)) await run(editDb(), 'history', 'readwrite', (s) => s.delete(v.key))
}
const all = async () => {
  const list = await run<PProject[]>(editDb(), 'projects', 'readonly', (s) => s.index('owner').getAll(owner()))
  const gone = (p: PProject) => !!p.trashed && now() - p.trashed > 30 * DAY
  for (const p of list) if (gone(p)) await forget(p.id)
  return list.filter((p) => !gone(p))
}
const listItem = (p: PProject) => ({
  id: p.id, name: p.name, w: p.w, h: p.h, updated: p.updated, created: p.created, export: exporting.get(p.id)?.state || p.export, trashed: p.trashed, folder: p.folder || '',
  duration: duration(p), clips: p.clips.length, thumb: p.clips.find((c) => media.get(c.media)?.thumb)?.media || '',
})
type Tpl = { id: string; name: string; aspect: string; dur: number; bg: string[]; texts: any[] }
const templates = () => Object.entries(TPL_DATA as Record<string, any>).filter(([k]) => !k.startsWith('_')).map(([id, v]) => ({ id, ...v })) as Tpl[]
/** A template's background: two colours with a soft dark edge. */
async function tplBack(t: Tpl) {
  const [w, h] = SIZES[t.aspect] || SIZES['9:16'], name = `${t.id}-${w}x${h}.png`
  const had = [...media.values()].find((m) => m.name === name && m.made)
  if (had) return had
  const c = document.createElement('canvas'); c.width = w; c.height = h
  const x = c.getContext('2d')!, g = x.createLinearGradient(0, 0, w, h)
  const col = (v: string) => '#' + String(v).replace(/^0x/, '').padStart(6, '0')
  g.addColorStop(0, col(t.bg?.[0] || '0x111827')); g.addColorStop(1, col(t.bg?.[1] || '0x334155')); x.fillStyle = g; x.fillRect(0, 0, w, h)
  const v = x.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.hypot(w, h) / 2)
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.35)'); x.fillStyle = v; x.fillRect(0, 0, w, h)
  const b = await new Promise<Blob>((ok, no) => c.toBlob((q) => (q ? ok(q) : no(new Error('Could not make the background.'))), 'image/png'))
  return addMedia(b, name, true)
}
async function create(b: any): Promise<PProject> {
  const tpl = b.template ? templates().find((t) => t.id === b.template) : undefined
  if (b.template && !tpl) throw new Error('That template does not exist.')
  const [w, h] = SIZES[tpl?.aspect || b.aspect] || SIZES['9:16'], names = new Set((await all()).map((p) => p.name))
  let n = 1
  while (names.has(`Fulato ${n}`)) n++
  const p: PProject = {
    id: hex(10), owner: owner(), name: String(b.name || tpl?.name || '').trim().slice(0, 40) || `Fulato ${n}`, w, h, fps: 30, bg: '#000000',
    clips: [], texts: [], audio: [], overlays: [], created: now(), updated: now(), export: {},
  }
  for (const id of b.media || []) {
    const m = media.get(id)
    if (!m) continue
    if (m.kind === 'audio') p.audio.push({ id: hex(8), media: id, start: 0, in: 0, out: m.dur, volume: 1 })
    else p.clips.push({ id: hex(8), media: id, in: 0, out: m.kind === 'video' ? m.dur : 3, speed: 1, volume: 1, fit: 'cover' })
  }
  if (tpl) {
    const dur = tpl.dur || 5
    p.clips = [{ id: hex(8), media: (await tplBack(tpl)).id, in: 0, out: dur, speed: 1, volume: 1, fit: 'cover' }]
    p.texts = tpl.texts.map((t) => ({ x: 0.5, y: 0.5, size: 60, color: '#ffffff', bg: '', font: 'bold', anim: 'pop', stroke: true, ...t, id: hex(6), start: t.start || 0, dur: t.dur || dur - (t.start || 0) }))
  }
  await putProject(p)
  return p
}
const PARTS = ['name', 'w', 'h', 'bg', 'clips', 'texts', 'audio', 'overlays', 'adjust', 'marks', 'tracks', 'cover', 'master'] as const
const bodyOf = (p: any) => Object.fromEntries(PARTS.filter((k) => p[k] !== undefined).map((k) => [k, p[k]])) as any
const num = (v: any, lo: number, hi: number, d: number) => { const n = Number(v); return v === null || v === undefined || Number.isNaN(n) ? d : Math.max(lo, Math.min(hi, n)) }
/** Keeps the project as it was: one version every 2 minutes of editing, the last 40. */
async function snapshot(p: PProject, label = '', force = false) {
  if (!p.clips.length && !p.texts.length && !p.audio.length && !p.overlays?.length) return
  const list = await versions(p.id)
  if (!force && list[0] && now() - list[0].at < 120) return
  const id = String(Date.now())
  const v: Version = { key: `${p.id}:${id}`, pid: p.id, id, at: now(), label, body: bodyOf(p) }
  await run(editDb(), 'history', 'readwrite', (s) => s.put(v))
  for (const o of list.slice(39)) await run(editDb(), 'history', 'readwrite', (s) => s.delete(o.key))
}
async function save(pid: string, b: any): Promise<PProject> {
  const cur = await getProject(pid)
  await snapshot(cur)
  const next = { ...cur, ...bodyOf(b) } as PProject
  next.name = String(next.name || '').trim().slice(0, 40) || cur.name
  next.w = Math.round(num(next.w, 16, 4096, cur.w) / 2) * 2; next.h = Math.round(num(next.h, 16, 4096, cur.h) / 2) * 2
  for (const k of ['clips', 'texts', 'audio', 'overlays'] as const) if (!Array.isArray(next[k])) next[k] = []
  next.clips = next.clips.filter((c) => media.has(c.media)).map((c) => {
    const m = media.get(c.media)!, top = m.kind === 'image' ? 3600 : m.dur, a = num(c.in, 0, top, 0)
    return { ...c, in: a, out: Math.max(a + 0.05, num(c.out, 0, top, top)), speed: num(c.speed, 0.1, 10, 1), volume: num(c.volume, 0, 2, 1) }
  })
  next.audio = next.audio.filter((a) => media.has(a.media)); next.overlays = next.overlays.filter((o) => media.has(o.media))
  next.clips.forEach((c, i) => {  // a cross transition can't be longer than either clip
    const l = next.clips[i - 1]
    if (l && c.trans?.dur) c.trans = { ...c.trans, dur: Math.max(0.05, Math.min(c.trans.dur, (c.out - c.in) / c.speed - 0.02, (l.out - l.in) / l.speed - 0.02)) }
  })
  next.updated = now()
  await putProject(next)
  return next
}
const idle = (pid: string) => { if (exporting.has(pid)) throw new Error('This video is exporting. Stop the export first.') }

// ------------------------------------------------------------------ what is used, and clearing what is not
const usedBy = (p: any): string[] => [
  ...(p.clips || []).flatMap((c: any) => [c.media, c.orig, ...(c.sub ? usedBy({ ...c.subx, clips: c.sub }) : []), ...((c.mc?.angles || []) as any[]).map((a) => a.media)]),
  ...(p.audio || []).map((a: any) => a.media), ...(p.overlays || []).map((o: any) => o.media)].filter(Boolean)
const size = (ids: Iterable<string>) => [...new Set(ids)].reduce((n, id) => n + (media.get(id)?.blob.size || 0), 0)
async function storage() {
  const list = await all(), projects: Record<string, any> = {}, keep = new Set<string>()
  for (const p of list) {
    const vs = await versions(p.id), cur = usedBy(p)
    for (const id of [...cur, ...vs.flatMap((v) => usedBy(v.body))]) keep.add(id)
    projects[p.id] = {
      edit: JSON.stringify(bodyOf(p)).length + vs.reduce((n, v) => n + JSON.stringify(v.body).length, 0), cache: 0,
      made: size(cur.filter((id) => media.get(id)?.made)), originals: size(cur.filter((id) => !media.get(id)?.made)), export: 0,
    }
  }
  const spare = [...media.keys()].filter((id) => !keep.has(id))
  return { projects, cache: size(spare), proxies: 0, packs: 0, spare }
}
async function dropMedia(ids: string[]) {
  const freed = size(ids)
  for (const id of ids) {
    await run(mediaDb(), 'media', 'readwrite', (s) => s.delete(id)); media.delete(id)
    const u = urls.get(id); if (u) { URL.revokeObjectURL(u); urls.delete(id) }
  }
  return freed
}

// ------------------------------------------------------------------ export
const tell = (pid: string, e: PExport) => useStore.getState().set({ studioEvt: { project: pid, export: { ...e }, t: Date.now() } })
async function startExport(pid: string, b: any, aspects?: string[]): Promise<PExport> {
  if (exporting.size) throw new Error(exporting.has(pid) ? 'This video is already exporting.' : 'Another video is exporting. Wait for it to finish.')
  const p = await getProject(pid)
  if (duration(p) <= 0) throw new Error('The timeline is empty.')
  const R = await import('./phoneRender'), why = R.cantExport(b.opts?.fmt || 'mp4')
  if (why) throw new Error(why)
  const shapes = (aspects || []).filter((a, i, l) => SIZES[a] && l.indexOf(a) === i), stop = new AbortController()
  const state: PExport = { status: 'running', pct: 0, step: 'Getting ready', started: now(), ...(shapes.length ? { batch: { i: 1, of: shapes.length, files: [], aspect: shapes[0] } } : {}) }
  exporting.set(pid, { state, stop })
  const set = (c: Partial<PExport>) => { Object.assign(state, c); tell(pid, state) }
  void (async () => {
    let last: PExport = {}
    try {
      for (let i = 0; i < Math.max(1, shapes.length); i++) {
        if (shapes.length) set({ pct: 0, batch: { ...state.batch!, i: i + 1, aspect: shapes[i] } })
        const q = shapes.length ? { ...p, w: SIZES[shapes[i]][0], h: SIZES[shapes[i]][1] } : p
        const d = await R.exportProject(q, { ...b, tag: shapes[i]?.replace(':', 'x') }, (pct, step) => {
          if (Math.floor(pct * 2) !== Math.floor((state.pct || 0) * 2) || step !== state.step) set({ pct: +pct.toFixed(1), step })
        }, stop.signal)
        if (shapes.length && i < shapes.length - 1) state.batch!.files.push(d.name)
        Object.assign(state, { output: d.name, cover: d.cover, native: d.native, gallery: d.gallery })
      }
      last = { status: 'done', pct: 100, step: '', finished: now() }
    } catch (e: any) {
      last = e?.name === 'AbortError' ? { status: 'cancelled', step: '', finished: now() } : { status: 'error', step: '', error: String(e?.message || e), finished: now() }
    }
    exporting.delete(pid); Object.assign(state, last)
    const cur = await getProject(pid).catch(() => null)
    if (cur) await putProject({ ...cur, export: { ...state } }).catch(() => {})
    tell(pid, state)
  })()
  return { ...state }
}
export const NEEDS_PC = 'This tool needs Fulato Studio on a PC: it uses a large AI model that does not fit on a phone.'
const ais = new Map<string, any>()

// ------------------------------------------------------------------ the calls
export async function studioApi(url: URL, method: string, b: any): Promise<any> {
  await ready()
  const s = url.pathname.replace(/^\/api\/video\/?/, '').split('/').map(decodeURIComponent)
  if (s[0] === 'jobs') return { jobs: [] }
  if (s[0] !== 'studio') throw new Error('Automatic edits need Fulato Studio on a PC.')
  const [, a, id, act, sub, last] = s, put = method === 'POST'
  if (a === 'templates') return { templates: templates() }
  if (a === 'projects' && !id) {
    if (put) return { project: await create(b) }
    const trash = url.searchParams.get('trash') === '1'
    return { projects: (await all()).filter((p) => !!p.trashed === trash).sort((x, y) => (trash ? (y.trashed || 0) - (x.trashed || 0) : y.updated - x.updated)).map(listItem) }
  }
  if (a === 'projects') return projectCall(id, act, sub, last, method, b)
  if (a === 'media') {
    if (!id && !put) return { media: Object.fromEntries([...media.values()].map((m) => [m.id, shape(m)])) }
    if (act === 'proxy') return { proxy: '' }
    if (id && method === 'DELETE') {
      if (!(await storage()).spare.includes(id)) throw new Error('A project (or an earlier version of one) uses this file.')
      return { freed: await dropMedia([id]) }
    }
  }
  if (a === 'storage') {
    if (id === 'clear') return { freed: await dropMedia((await storage()).spare) }
    const { spare: _, ...r } = await storage(); return r
  }
  if (a === 'derive') { const M = await import('./phoneMake'); return asked(await M.derive(b.media, String(b.op), +b.at || 0, +b.to || 0)) }
  if (a === 'match') return { adjust: await (await import('./phoneMake')).match(b) }
  if (a === 'packs') {
    const P = await import('./phonePacks')
    return !id ? { packs: await P.catalog() } : act === 'use' ? asked(await P.use(id, String(b.file))) : { pack: await P.install(id) }
  }
  if (a === 'cutout') return (await import('./phoneAi')).cutoutState(id === 'install')
  if (a === 'tools' && !id) return { voices: await (await import('./phoneAi')).voices() }
  if (a === 'tools' && id === 'speak') return asked(await (await import('./phoneAi')).speak(b))
  if (a === 'track') return (await import('./phoneAi')).track(b)
  if (a === 'multicam') return (await import('./phoneAi')).multicam(b.media || [])
  if (a === 'translate-lines') return translateLines(b)
  if (a === 'shelf') {
    const l = await shelfOf(id), it = l.find((x) => x.id === act)
    if (!act) return { items: l.map(shelfShow) }
    if (!it) throw new Error('Not found.')
    if (method === 'DELETE') { await run(shelfDb(), 'items', 'readwrite', (s) => s.delete(it.id)); shelfUrls.delete(it.id); return { ok: true } }
    if (b.name) it.name = String(b.name).slice(0, 60); if ('album' in b) it.album = String(b.album || '').slice(0, 40)
    await run(shelfDb(), 'items', 'readwrite', (s) => s.put(it)); return { item: shelfShow(it) }
  }
  if (a === 'library' && !id) return library(put ? b : undefined)
  if (a === 'luts') {
    if (id && method === 'DELETE') { if (luts.get(id)?.owner !== owner()) throw new Error('LUT not found.'); await run(lutDb(), 'luts', 'readwrite', (s) => s.delete(id)); luts.delete(id); LUT_TABLES.delete(id); return { ok: true } }
    return { luts: [...luts.values()].map((l) => ({ id: l.id, name: l.name, size: l.size })) }
  }
  throw new Error(NEEDS_PC)
}
/** Every line translated, in small groups so a model keeps them apart. */
async function translateLines(b: any): Promise<{ lines: string[]; by: string }> {
  const lines = (b.lines || []).map((x: any) => String(x).replace(/\s+/g, ' ').trim()) as string[], out: string[] = []
  let by = ''
  const ask = async (text: string) => { const r = await post('/api/translate', { text, target: b.target, target_name: b.name }); by = r.model || by; return String(r.translation || '') }
  for (let i = 0; i < lines.length; i += 20) {
    const part = lines.slice(i, i + 20), got = new Map<number, string>()
    if (part.length > 1) for (const l of (await ask(part.map((x, k) => `[${k + 1}] ${x}`).join('\n'))).split('\n')) { const m = /^\s*\[(\d+)\]\s*(.*)$/.exec(l); if (m) got.set(+m[1] - 1, m[2].trim()) }
    for (let k = 0; k < part.length; k++) out.push(part[k] ? got.get(k) || (await ask(part[k])).trim() : '')
  }
  return { lines: out, by }
}
async function projectCall(id: string, act: string | undefined, sub: string | undefined, last: string | undefined, method: string, b: any): Promise<any> {
  const put = method === 'POST'
  if (!act) {
    if (method === 'DELETE') { idle(id); if (!(await getProject(id)).trashed) throw new Error('Move it to the trash first.'); await forget(id); return { ok: true } }
    if (put) return { project: await save(id, b) }
    return { project: await getProject(id), media: Object.fromEntries([...media.values()].map((m) => [m.id, shape(m)])) }
  }
  if (act === 'cancel') { exporting.get(id)?.stop.abort(); return { ok: true } }
  const p = await getProject(id)
  if (act === 'meta') {
    if (b.name !== undefined) { const n = String(b.name).trim().slice(0, 40); if (!n) throw new Error('Type a name.'); p.name = n }
    if (b.folder !== undefined) p.folder = String(b.folder).trim().slice(0, 30)
    await putProject(p); return { project: p }
  }
  if (act === 'trash') { idle(id); p.trashed = now(); await putProject(p); return { ok: true } }
  if (act === 'untrash') { delete p.trashed; await putProject(p); return { ok: true } }
  if (act === 'history') {
    const list = await versions(id)
    if (!sub) return { versions: list.map((v) => ({ id: v.id, at: v.at, label: v.label, name: v.body.name, clips: v.body.clips.length, texts: v.body.texts.length, audio: v.body.audio.length, dur: duration(v.body) })) }
    const v = list.find((x) => x.id === sub)
    if (v && !last && !put) return { project: v.body }  // only to look at
    if (!v || last !== 'restore') throw new Error('That version is gone.')
    await snapshot(p, 'Before going back', true)
    const n = { ...p, ...v.body, updated: now() }
    await putProject(n); return { project: n }
  }
  if (act === 'export') return { export: await startExport(id, b) }
  if (act === 'versions') return { export: await startExport(id, b, b.aspects) }
  if (act === 'reveal') { await (await import('./phoneRender')).shareLast(); return { ok: true } }
  if (act === 'speech') return { regions: await (await import('./phoneAudio')).speechRegions(p) }
  if (act === 'nest') {
    if (b.source === id) throw new Error("A project can't be put inside itself.")
    const q = await getProject(b.source)
    if (!q.clips.length && !q.texts.length && !q.overlays?.length) throw new Error('That project is empty.')
    const m = await addMedia(await (await import('./phoneRender')).renderBlob(q), `${q.name.replace(/[<>:"/\\|?*]+/g, '').slice(0, 30) || 'project'} sequence.mp4`, true)
    return { ...asked(m), seq: { id: q.id, name: q.name.slice(0, 40), at: +q.updated.toFixed(3) } }
  }
  if (act === 'compound') {
    const clips = b.inside ? p.clips.find((c) => c.id === b.inside)?.sub : p.clips.filter((c) => (b.ids || []).includes(c.id)).map((c, i) => (i ? c : { ...c, trans: undefined }))
    if (!clips?.length) throw new Error('Those clips are not on the timeline any more.')
    const q: PProject = { ...p, clips, texts: [], audio: [], overlays: [], adjust: [], cover: null, tracks: undefined, master: undefined }
    const made: any = asked(await addMedia(await (await import('./phoneRender')).renderBlob(q), 'Compound clip.mp4', true)); if (b.inside) return made
    const cid = Math.random().toString(16).slice(2, 10), k = p.clips.findIndex((c) => c.id === clips[0].id), sub = p.clips.slice(k, k + clips.length)
    return { ...made, id: cid, lists: { clips: [...p.clips.slice(0, k), { id: cid, media: made.media.id, in: 0, out: made.media.duration, speed: 1, volume: 1, fit: 'cover', trans: sub[0].trans, sub }, ...p.clips.slice(k + sub.length)] } }
  }
  if (act === 'ai') {
    if (!put) return { ai: ais.get(id) || { status: '' } }
    if (ais.get(id)?.status === 'running') throw new Error('Another AI tool is still working on this project.')
    const ai: any = { tool: b.tool, status: 'running', step: b.tool === 'beats' ? 'Finding the beat…' : 'Getting ready…' }, step = (s: string) => { ai.step = s }
    const jobs: Record<string, () => Promise<any>> = {
      beats: async () => ({ media: b.media, ...(await (await import('./phoneMake')).beats(b.media)) }),
      captions: async () => (await import('./phoneListen')).captions(p, b, step),
      reframe: async () => (await import('./phoneAi')).reframe(p, step),
    }
    if (!jobs[b.tool]) throw new Error(NEEDS_PC)
    ais.set(id, ai)
    void jobs[b.tool]().then((result) => Object.assign(ai, { status: 'done', result }), (e) => Object.assign(ai, { status: 'error', error: String(e?.message || e) }))
    return { ai: { ...ai } }
  }
  throw new Error(NEEDS_PC)
}
