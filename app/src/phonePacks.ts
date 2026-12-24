/** The Studio's sound, music and sticker library on a phone. Sounds and music are made here from recipes the moment they are
 *  played or added, and stay on the phone when the person downloads them; sticker packs come from the internet when asked, each
 *  file checked by SHA-256 (fulato_studio/asset_packs.json). */
import * as M from 'mediabunny'
import SOUNDS from '../../fulato_studio/studio_sounds.json'
import PACKS from '../../fulato_studio/asset_packs.json'
import { addMedia, findMade, setPackUrl, type PMedia } from './phoneStudioApi'

type SoundPack = { id: string; name: string; kind: string; items: any[][] }
type Sticker = { name: string; url: string; sha256: string; bytes: number }
const sounds = SOUNDS as unknown as SoundPack[], stickers = Object.entries(PACKS as Record<string, any>).filter(([k]) => !k.startsWith('_')) as [string, { name: string; kind: string; licence: string; credit: string; files: Sticker[] }][]
const slug = (n: string) => n.toLowerCase().replaceAll(' ', '-')

// ------------------------------------------------------------------ stickers, kept on this phone
let dbP: Promise<IDBDatabase> | null = null
const db = () => (dbP ??= new Promise((ok, no) => { const r = indexedDB.open('fulato-packs', 1); r.onupgradeneeded = () => r.result.createObjectStore('files'); r.onsuccess = () => ok(r.result); r.onerror = () => { dbP = null; no(r.error) } }))
async function store<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const tx = (await db()).transaction('files', mode), r = f(tx.objectStore('files'))
  return new Promise((ok, no) => { tx.oncomplete = () => ok(r.result as T); tx.onerror = tx.onabort = () => no(new Error('The phone is out of storage. Free some space and try again.')) })
}
const pics = new Map<string, Blob>(), urls = new Map<string, string>()
/** Every file kept on this phone ("pack/file"). Sticker pictures are also held ready in `pics`; sounds are read when needed. */
const kept = new Set<string>()
const isSound = (id: string) => sounds.some((s) => s.id === id)
let read: Promise<void> | null = null
const ready = () => (read ??= (async () => {
  const keys = await store<string[]>('readonly', (s) => s.getAllKeys())
  for (const k of keys) { if (!isSound(k.split('/')[0])) pics.set(k, await store<Blob>('readonly', (s) => s.get(k))); kept.add(k) }
})().catch((e) => { read = null; throw e }))
setPackUrl((pid, file) => { const k = `${pid}/${file}`; if (!pics.has(k)) return ''; if (!urls.has(k)) urls.set(k, URL.createObjectURL(pics.get(k)!)); return urls.get(k)! })

/** How long a sound or a track is, and about how much room it takes here (short sounds are 48 kHz mono WAV, tracks 160 kb/s). */
const secs = (it: any[]): number => (typeof it[1] === 'number' ? it[1] : 0)
const bytes = (it: any[]) => (typeof it[1] === 'number' ? it[1] * 96_000 : 900_000)
const one = (id: string) => {
  const s = sounds.find((p) => p.id === id)
  if (s) {
    const items = s.items.map((it) => { const file = `${slug(it[0])}.m4a`; return { name: it[0] as string, file, dur: secs(it), kept: kept.has(`${id}/${file}`) } })
    return { id, name: s.name, kind: s.kind, licence: 'Free to use', credit: `Original ${s.kind} made by Fulato`, count: items.length, installed: items.every((x) => x.kept), items,
      size: Math.round(s.items.reduce((n, it) => n + bytes(it), 0)) }
  }
  const [, p] = stickers.find(([k]) => k === id) || [], have = p?.files.filter((f) => pics.has(`${id}/${slug(f.name)}.png`)) || []
  if (!p) throw new Error('Pack not found.')
  return { id, name: p.name, kind: p.kind, licence: p.licence, credit: p.credit, count: p.files.length, installed: have.length === p.files.length, size: p.files.reduce((n, f) => n + f.bytes, 0), items: have.map((f) => ({ name: f.name, file: `${slug(f.name)}.png` })) }
}
// the sounds are listed even when the phone's storage cannot be opened: they can still be made and played
export async function catalog() { await ready().catch(() => {}); return [...sounds.map((s) => one(s.id)), ...stickers.map(([k]) => one(k))] }
/** Keep one sound or track on this phone: from then on it opens at once, without being made again. */
export async function keep(id: string, file: string) {
  await ready()
  const key = `${id}/${file}`
  if (kept.has(key)) return
  const b = await soundFile(id, file)
  await store('readwrite', (s) => s.put(b, key)); kept.add(key)
}
/** Let a downloaded sound pack go again (projects keep their own copies). */
export async function remove(id: string) {
  await ready()
  if (!isSound(id)) throw new Error('Pack not found.')
  for (const k of [...kept].filter((x) => x.startsWith(id + '/'))) { await store('readwrite', (s) => s.delete(k)); kept.delete(k) }
  return one(id)
}
export async function install(id: string, step?: (done: number, all: number) => void) {
  await ready()
  void navigator.storage?.persist?.().catch(() => false)  // ask the phone not to clear downloads when space runs low
  if (isSound(id)) {
    const l = one(id).items as { file: string }[]
    for (let i = 0; i < l.length; i++) { step?.(i, l.length); await keep(id, l[i].file) }
    return one(id)
  }
  const p = stickers.find(([k]) => k === id)?.[1]
  for (const f of p?.files || []) {
    const key = `${id}/${slug(f.name)}.png`
    if (pics.has(key)) continue
    if (!f.url.startsWith('https://raw.githubusercontent.com/microsoft/fluentui-emoji/')) throw new Error('This pack points somewhere unexpected.')
    const r = await fetch(f.url).catch(() => null)
    if (!r?.ok) throw new Error(`Download failed (${f.name}). Check the internet connection.`)
    const d = await r.arrayBuffer(), sum = [...new Uint8Array(await crypto.subtle.digest('SHA-256', d))].map((b) => b.toString(16).padStart(2, '0')).join('')
    if (sum !== f.sha256) throw new Error(`“${f.name}” did not match its checksum, so it was not kept.`)
    const b = new Blob([d], { type: 'image/png' })
    await store('readwrite', (s) => s.put(b, key)); pics.set(key, b); kept.add(key)
  }
  return one(id)
}

// ------------------------------------------------------------------ sounds and music
let hand: Worker | null = null, turn = 0, rest = 0
const jobs = new Map<number, { ok: (v: { rate: number; ch: Float32Array<ArrayBuffer>[] }) => void; no: (e: Error) => void }>()
function make(q: { src?: string; dur?: number; spec?: any }): Promise<{ rate: number; ch: Float32Array<ArrayBuffer>[] }> {
  if (!hand) {
    hand = new Worker(new URL('./synth.worker.ts', import.meta.url), { type: 'module' })
    hand.onmessage = ({ data: d }) => { const j = jobs.get(d.id); jobs.delete(d.id); if (d.error) j?.no(new Error(d.error)); else j?.ok(d); if (!jobs.size) { clearTimeout(rest); rest = window.setTimeout(() => { hand?.terminate(); hand = null }, 60_000) } }
    hand.onerror = () => { jobs.forEach((j) => j.no(new Error('This sound could not be made on this phone.'))); jobs.clear(); hand?.terminate(); hand = null }
  }
  clearTimeout(rest)
  const id = ++turn
  return new Promise((ok, no) => { jobs.set(id, { ok, no }); hand!.postMessage({ id, ...q }) })
}
const done = new Map<string, Promise<Blob>>()
/** Short sounds stay uncompressed: a click is over before an M4A encoder has warmed up. */
const short = (it: any[]) => typeof it[1] === 'number' && it[1] < 10
/** A sound as a WAV, or a track as a small M4A (or Opus) file; the last few stay ready. */
export function soundFile(id: string, file: string): Promise<Blob> {
  const it = sounds.find((p) => p.id === id)?.items.find(([n]) => `${slug(n)}.m4a` === file), key = `${id}/${file}`
  if (!it) return Promise.reject(new Error('Item not found.'))
  let j = done.get(key)
  if (!j) {
    j = (async () => {
      const own = kept.has(key) && await store<Blob>('readonly', (s) => s.get(key)).catch(() => null)
      if (own) return own
      const { rate, ch } = await make(typeof it[1] === 'number' ? { dur: it[1], src: it[2] } : { spec: it[1] })
      const b = new AudioBuffer({ length: ch[0].length, numberOfChannels: ch.length, sampleRate: rate }); ch.forEach((c, i) => b.copyToChannel(c, i))
      const codec = short(it) ? null : await M.getFirstEncodableAudioCodec(['aac', 'opus'], { numberOfChannels: ch.length, sampleRate: rate, bitrate: 160_000 }), mem = new M.BufferTarget()
      const out = new M.Output({ format: codec === 'aac' ? new M.Mp4OutputFormat() : codec ? new M.WebMOutputFormat() : new M.WavOutputFormat(), target: mem }), src = new M.AudioBufferSource(codec ? { codec, bitrate: 160_000 } : { codec: 'pcm-s16' })
      out.addAudioTrack(src); await out.start(); await src.add(b); await out.finalize()
      return new Blob([mem.buffer!], { type: codec === 'aac' ? 'audio/mp4' : codec ? 'audio/webm' : 'audio/wav' })
    })()
    done.set(key, j); j.catch(() => done.delete(key))
    if (done.size > 12) done.delete(done.keys().next().value!)
  }
  return j
}
export async function use(id: string, file: string): Promise<PMedia> {
  await ready()
  const it = sounds.find((p) => p.id === id)?.items.find(([n]) => `${slug(n)}.m4a` === file), name = it && short(it) ? file.replace(/m4a$/, 'wav') : file, had = findMade(name)
  if (had) return had
  const p = pics.get(`${id}/${file}`)
  if (!p && !sounds.some((s) => s.id === id)) throw new Error('Download the pack first.')
  return addMedia(p || (await soundFile(id, file)), name, true)
}
let heard: [string, string] = ['', '']
/** An address to listen to a sound or a track; the one before it is let go. */
export async function soundUrl(id: string, file: string): Promise<string> {
  const b = await soundFile(id, file), k = `${id}/${file}`
  if (heard[0] !== k) { URL.revokeObjectURL(heard[1]); heard = [k, URL.createObjectURL(b)] }
  return heard[1]
}
