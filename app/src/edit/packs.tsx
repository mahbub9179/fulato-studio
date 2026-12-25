/** Free sounds and stickers: packs that are loaded or made only when asked. See fulato_studio/asset_packs.py. */
import { Download, Loader2, Play, Plus, Search, CircleCheck, Star, RefreshCw, Check } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api, mediaUrl, post, toast } from '../api'
import { type Media, type Project, type Sel, err, thumb } from './model'
import { phoneOnly, say, here, file } from './files'
import { useFav, Library, newText, EMOJI, EMOJI_CAT } from './library'

export type Pack = { id: string; name: string; kind: 'stickers' | 'sounds' | 'music'; licence: string; credit: string; count: number; installed: boolean; size: number; items: { name: string; file: string; dur?: number; kept?: boolean }[] }
const packFile = (pid: string, f: string) => mediaUrl(`/api/video/studio/packs/${pid}/file/${encodeURIComponent(f)}`)
/** One list for every panel that shows packs: it opens at once from what is already known, and downloads go on while another panel is open. */
const packs = { list: null as Pack[] | null, busy: '', done: 0, all: 0, bad: '', wait: null as Promise<void> | null, subs: new Set<() => void>() }
const tellPacks = () => packs.subs.forEach((f) => f())
const loadPacks = () => (packs.wait ??= api('/api/video/studio/packs').then((r: any) => { packs.list = r.packs; packs.bad = '' }, (e: any) => { packs.bad = String(e?.message || e) }).finally(() => { packs.wait = null; tellPacks() }))
const putPack = (k: Pack) => { packs.list = (packs.list || []).map((y) => (y.id === k.id ? k : y)) }
async function getPacks(ids: string[]) {
  if (packs.busy) return
  let n = 0, last = ''
  try {
    for (const id of ids) {
      packs.busy = id; packs.done = packs.all = 0; tellPacks()
      const k: Pack = phoneOnly() ? await (await import('../phonePacks')).install(id, (d, a) => { packs.done = d; packs.all = a; tellPacks() }) as any : (await post(`/api/video/studio/packs/${id}`, {})).pack
      putPack(k); n += k.count; last = k.name
    }
    toast(`${ids.length > 1 ? 'All packs' : last}: ${n} items ready`)
  } catch (e) { err(e); void loadPacks() } finally { packs.busy = ''; tellPacks() }
}
export function usePacks(kind: Pack['kind']) {
  const [, up] = useState(0)
  useEffect(() => { const f = () => up((x) => x + 1); packs.subs.add(f); void loadPacks(); return () => { packs.subs.delete(f) } }, [])
  return { packs: (packs.list || []).filter((k) => k.kind === kind), busy: packs.busy, get: (id: string) => getPacks([id]), bad: packs.bad, loading: !packs.list && !packs.bad }
}
async function takePack(pid: string, file: string, setMedia: (f: (m: Record<string, Media>) => Record<string, Media>) => void) {
  const r = await post(`/api/video/studio/packs/${pid}/use`, { file }); const { id, ...m } = r.media
  setMedia((x) => ({ ...x, [id]: m })); return [id, m as Media] as [string, Media]
}
function PackOffers({ packs: list, busy, get }: { packs: Pack[]; busy: string; get: (id: string) => void | Promise<void> }) {
  const left = list.filter((k) => !k.installed)
  if (!left.length) return null
  const all = () => getPacks(left.map((k) => k.id))
  return <div className="space-y-1.5">{left.length > 1 && left[0].kind !== 'stickers' && (
    <button className="btn btn-primary w-full justify-center !h-9 text-[13px]" disabled={!!busy} onClick={all}>
      {busy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}{busy ? `Making ${left.find((k) => k.id === busy)?.name || ''}…` : `Make all ${left.reduce((n, k) => n + k.count, 0)} on ${here()}`}</button>)}
    {left.map((k) => (
    <div key={k.id} className="flex items-center gap-2 rounded-lg border border-[var(--nle-line)] bg-[var(--nle-card)] px-2.5 py-2">
      <div className="flex-1 min-w-0">
        <div className="text-[12px] font-medium truncate">{k.name}</div>
        <div className="text-[10.5px] text-[var(--nle-t3)] truncate" title={k.credit}>{k.count} free{k.size ? ` · ${Math.round(k.size / 1024)} KB` : ` · made on ${here()}`} · {k.licence}</div>
      </div>
      <button className="hud-btn !h-7 !px-2.5 !text-[11px] shrink-0" disabled={!!busy} onClick={() => get(k.id)} title={k.kind !== 'stickers' ? `Make these on ${here()}` : `Download from ${k.credit}`}>
        {busy === k.id ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />}{busy === k.id ? (k.kind !== 'stickers' ? 'Making…' : 'Downloading…') : k.kind !== 'stickers' ? 'Make' : 'Download'}</button>
    </div>))}</div>
}
export const mb = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1000))} KB` : `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`)
/** On a phone: keep a whole group of sounds on it, with progress, and let it go again. */
function PhoneKeep({ list, pid }: { list: Pack[]; pid?: string }) {
  const left = list.filter((k) => !k.installed), on = list.find((k) => k.id === packs.busy), n = left.reduce((x, k) => x + k.items.filter((i) => !i.kept).length, 0)
  if (on) return <div className="fx-progress" role="status">
    <div className="flex items-center gap-2"><Loader2 size={14} className="animate-spin shrink-0" /><span className="flex-1 truncate">Downloading {on.name}</span><span className="tc text-[11px] text-[var(--nle-t2)]">{packs.done}/{packs.all || on.count}</span></div>
    <div className="fx-progress-bar"><i style={{ width: `${100 * packs.done / Math.max(1, packs.all)}%` }} /></div></div>
  if (!left.length) return <div className="flex items-center gap-1.5 text-[11.5px] text-[var(--nle-t2)]"><CircleCheck size={14} className="text-emerald-400 shrink-0" /><span className="flex-1">On this phone. Works without internet.</span>
    {pid && <button className="underline underline-offset-2" onClick={async () => { try { putPack(await (await import('../phonePacks')).remove(pid) as any); tellPacks() } catch (e) { err(e) } }}>Remove</button>}</div>
  if (!pid && list[0]?.kind === 'music') return <div className="text-[11.5px] text-[var(--nle-t3)] leading-snug">Tap a track to listen. Open a mood to download all of it, or tap the arrow on one track.</div>
  return <button className="btn btn-primary w-full justify-center !h-9 text-[13px]" disabled={!!packs.busy} onClick={() => getPacks(left.map((k) => k.id))}>
    <Download size={15} />Download {n === 1 ? 'the last one' : `all ${n}`} · about {mb(left.reduce((x, k) => x + k.size * k.items.filter((i) => !i.kept).length / Math.max(1, k.count), 0))}</button>
}
/** What a sound is for, by its name: the words a sound editor looks under. */
const SND_KIND: [string, string, RegExp][] = [['amb', 'Ambience', /rain|drizzle|storm|waterfall|stream|waves|wind|breeze|air$|cricket|insect|cicada|frog|bird|owl|bees|fire|campfire|room|hum$|spaceship|generator|night/i], ['fol', 'Foley', /tap$|press|click|switch|page|paper|card|footstep|steps|stomp|door|knock|zip|typing|shutter|snap|sword|squeak|table hit|crunch|slap|applause/i],
  ['hard', 'Hard effects', /glass break|crash|shatter|clang|pipe|wood break|rock|ice crack|punch|smack|hammer|explosion|thunder|engine|horn|bell|alarm|siren|laser|blaster|drum/i], ['rise', 'Risers', /ris(e|er)|power up|charge|warp|hyperspace|suspense|arp up|harp up|slide up|zoom in|climb/i], ['hit', 'Impacts', /impact|boom|thud|hit|drop|kick|shake|punch|rumble|smash|stomp/i], ['who', 'Whooshes', /whoosh|swipe|swoosh|flyby|arrow|swing|transition|slide (in|out)|spin|zoom|dash/i]]
/** Sound effects, or one music mood: listen, star, insert at the playhead. Made on this PC or phone when asked. */
export function SoundPack({ setMedia, onAdd, q, setQ, kind = 'sounds', pid }: { setMedia: (f: (m: Record<string, Media>) => Record<string, Media>) => void; onAdd: (mid: string, m: Media) => void; q: string; setQ: (v: string) => void; kind?: 'sounds' | 'music'; pid?: string }) {
  const pk = usePacks(kind), shown = pid ? pk.packs.filter((x) => x.id === pid) : pk.packs, phone = phoneOnly()
  const [playing, setPlaying] = useState(''), [wait, setWait] = useState('')
  const [fav, star] = useFav(kind === 'music' ? 'music' : 'sfx')
  const [cat, setCat] = useState(''), [over, setOver] = useState(() => localStorage.getItem('fulato.sndhover') === '1'), wantId = useRef<any>(0), byCat = SND_KIND.find(([k]) => k === cat)?.[2]
  const [room, setRoom] = useState(40), more = useRef<HTMLDivElement>(null)  // rows are drawn as you scroll, so hundreds of sounds open at once
  const au = useRef<HTMLAudioElement | null>(null)
  useEffect(() => () => { au.current?.pause(); au.current = null }, [])
  useEffect(() => setRoom(40), [q, cat])
  useEffect(() => {
    if (!more.current) return
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) setRoom((n) => n + 40) }, { rootMargin: '300px' })
    io.observe(more.current); return () => io.disconnect()
  })
  if (!shown.length) return pk.bad ? <div className="fx-empty"><div className="fx-empty-t">The sounds did not load</div><div className="fx-empty-n">{pk.bad}</div><button className="hud-btn" onClick={() => void loadPacks()}><RefreshCw size={13} />Try again</button></div>
    : <div className="text-[12px] text-[var(--nle-t3)] py-4 text-center">Loading…</div>
  const fk = (it: { pid: string; file: string }) => (it.pid === 'made-sounds' || it.pid.startsWith('music-') ? it.file : `${it.pid}/${it.file}`)
  const hear = (it: { pid: string; file: string }) => {
    const id = it.pid + '/' + it.file; au.current?.pause(); setWait('')
    if (playing === id) { setPlaying(''); au.current = null; return }
    const a = new Audio(); au.current = a; setPlaying(id); a.onended = () => setPlaying('')
    const go = (src: string) => { if (au.current !== a) return; setWait(''); a.src = src; a.play().catch(() => setPlaying('')) }
    if (phone) { setWait(id); import('../phonePacks').then((P) => P.soundUrl(it.pid, it.file)).then(go, (e) => { setWait(''); setPlaying(''); err(e) }) } else go(packFile(it.pid, it.file))
  }
  const keepOne = async (it: { pid: string; file: string }) => {
    const id = it.pid + '/' + it.file; setWait(id)
    try { await (await import('../phonePacks')).keep(it.pid, it.file); await loadPacks() } catch (e) { err(e) } finally { setWait((x) => (x === id ? '' : x)) }
  }
  const words = q.trim().toLowerCase()
  const all = shown.flatMap((k) => k.items.map((it) => ({ ...it, pid: k.id, pack: k.name })))
  const items = all.filter((it) => (!byCat || byCat.test(it.name)) && (cat !== 'fav' || fav.includes(fk(it)))).filter((it) => !words || it.name.toLowerCase().includes(words) || it.pack.toLowerCase().includes(words)).sort((a, b) => +fav.includes(fk(b)) - +fav.includes(fk(a)))
  const title = pid ? shown[0].name + (kind === 'music' ? ' music' : '') : kind === 'music' ? 'All music' : 'All sounds'
  return <div className="space-y-2.5">
    {phone ? <PhoneKeep list={shown} pid={pid} /> : shown.some((k) => !k.installed) && <><PackOffers {...pk} packs={shown} />{kind === 'music' && <div className="text-[11px] text-[var(--nle-t3)] leading-snug">Original music composed on {here()} by Fulato. Free to use in any video, no credit needed.</div>}</>}{all.length > 0 && <>
      <label className="nle-search"><Search size={13} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={kind === 'music' ? 'Search music' : 'Search sounds'} aria-label={kind === 'music' ? 'Search music' : 'Search sounds'} /></label>
      {kind === 'sounds' && !pid && <div className="nle-sndcat"><select className="nle-select" aria-label="Kind of sound" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">Every kind</option>{SND_KIND.map(([k, l]) => <option key={k} value={k}>{l}</option>)}<option value="fav">Favourites</option></select>{!phone && <label><input type="checkbox" checked={over} onChange={(e) => { setOver(e.target.checked); localStorage.setItem('fulato.sndhover', e.target.checked ? '1' : '') }} />Play on hover</label>}</div>}
      <div className="text-[11px] text-[var(--nle-t3)]">{title} · {items.length} · {say('click', 'tap')} to listen</div>
      <div className="nle-sndlist">{items.slice(0, room).map((it) => {
        const id = it.pid + '/' + it.file, on = playing === id
        return <div key={id} className="nle-sndrow" data-on={on || undefined} onMouseEnter={over && !phone ? () => { clearTimeout(wantId.current); wantId.current = setTimeout(() => { if (playing !== id) hear(it) }, 260) } : undefined} onMouseLeave={over && !phone ? () => { clearTimeout(wantId.current); if (au.current) { au.current.pause(); au.current = null; setPlaying('') } } : undefined}>
          <button className="nle-sndplay" aria-pressed={on} aria-label={`Listen to ${it.name}`} title={`Listen to ${it.name}`} onClick={() => hear(it)}>
            <span className="nle-sndic">{wait === id ? <Loader2 size={14} className="animate-spin" /> : on ? <span className="nle-eq" aria-hidden="true"><i /><i /><i /></span> : <Play size={13} fill="currentColor" />}</span>
            <span className="min-w-0"><b>{it.name}</b><small>{pid ? '' : it.pack}{!pid && it.dur ? ' · ' : ''}{it.dur ? `${it.dur < 10 ? it.dur.toFixed(1) : Math.round(it.dur)} s` : ''}</small></span></button>
          <button className="nle-sndbtn is-star" aria-pressed={fav.includes(fk(it))} title={fav.includes(fk(it)) ? 'Remove from favourites' : 'Add to favourites'} aria-label={`Favourite ${it.name}`} onClick={() => star(fk(it))}><Star size={13} fill={fav.includes(fk(it)) ? 'currentColor' : 'none'} /></button>
          {phone && (it.kept ? <span className="nle-sndbtn is-kept" title="On this phone"><Check size={14} /></span>
            : <button className="nle-sndbtn" title="Download to this phone" aria-label={`Download ${it.name}`} disabled={!!packs.busy || !!wait} onClick={() => keepOne(it)}><Download size={14} /></button>)}
          <button className="nle-sndbtn is-add" title="Insert at the playhead" aria-label={`Insert ${it.name}`}
            onClick={async () => { try { const [mid, m] = await takePack(it.pid, it.file, setMedia); onAdd(mid, m) } catch (e) { err(e) } }}><Plus size={14} /></button>
        </div> })}</div>
      {room < items.length && <div ref={more} className="h-6" />}
      {!items.length && <div className="text-[12px] text-[var(--nle-t3)] py-4 text-center">Nothing matches your search.</div>}
    </>}
  </div>
}
export function StickersPane({ p, commit, at, setSel, media, onOverlay, setMedia }: {
  p: Project; commit: (p: Project) => void; at: number; setSel: (s: Sel) => void; media: Record<string, Media>; onOverlay: (mid: string, m: Media) => void
  setMedia: (f: (m: Record<string, Media>) => Record<string, Media>) => void
}) {
  const pk = usePacks('stickers'), have = pk.packs.filter((k) => k.installed)
  const packed = new Set(have.flatMap((k) => k.items.map((it) => it.file)))
  const pics = Object.entries(media).filter(([, m]) => m.kind === 'image' && !packed.has(m.name))
  return <Library store="stickers" cols={4} cats={[['react', 'Reactions'], ['love', 'Love'], ['party', 'Party'], ['nature', 'Nature'], ['food', 'Food'], ['symbols', 'Symbols'], ['arrows', 'Arrows'], ['faces', 'Faces'], ['hands', 'Hands'], ['animals', 'Animals'], ['sports', 'Sports'], ['gaming', 'Gaming'], ['travel', 'Travel'], ['weather', 'Weather'], ['objects', 'Objects'], ['shapes', 'Shapes'], ['signs', 'Signs'], ['celebrate', 'Celebrate'],
    ...have.map((k) => [k.id, k.name] as [string, string]), ['yours', 'Your pictures']]}
    empty="Import a PNG (for example a logo) in Media to use it here."
    top={<PackOffers {...pk} />}
    foot={have.length > 0 && <div className="text-[10.5px] text-[var(--nle-t3)] pt-2">3D stickers: {have[0].credit}.</div>}
    items={[...have.flatMap((k) => k.items.map((it) => ({
      id: `${k.id}/${it.file}`, name: it.name, cats: [k.id], title: `Add ${it.name} on top`,
      art: <span className="nle-pic nle-pic-emoji"><img src={packFile(k.id, it.file)} alt="" className="!object-contain" loading="lazy" /></span>,
      apply: async () => { try { const [id, m] = await takePack(k.id, it.file, setMedia); onOverlay(id, m) } catch (e) { err(e) } },
    }))), ...EMOJI.map((e) => ({
      id: e, name: e, cats: [EMOJI_CAT[e] || 'symbols'], title: 'Add at the playhead',
      art: <span className="nle-pic nle-pic-emoji">{e}</span>,
      apply: () => newText(p, commit, at, setSel, { text: e, size: 180, font: 'sans', stroke: false, y: 0.45, anim: 'pop', dur: 2.5 }),
    })), ...pics.map(([mid, m]) => ({ id: mid, name: m.name, cats: ['yours'], title: `Add ${m.name} on top`, art: <span className="nle-pic nle-pic-emoji"><img src={thumb(mid)} alt="" className="!object-contain" loading="lazy" /></span>, apply: () => onOverlay(mid, m) }))]} />
}
