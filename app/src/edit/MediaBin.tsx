/** The media bin: files of the project, recording, multicam and nested sequences. */
import { HoverPic } from '../studio/kit/HoverPic'
import { Loader2, Plus, Scissors, Search, Type, Layers, AudioLines, Clapperboard, Monitor, Camera, Film, Star, ChevronDown } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, toast } from '../api'
import { micOf } from '../studio/menu/prefs'
import { type Media, err, fmt, MEDIA_DND } from './model'
import { phoneOnly, say, sendFile, live } from './files'
import { useFav, CatPanel } from './library'
import { type Pack, usePacks, SoundPack } from './packs'

function Recorder({ onFile, onText }: { onFile: (f: File) => void; onText?: () => void }) {
  const [, tick] = useState(0)
  const cur = live.cur
  useEffect(() => { if (!cur) return; const h = setInterval(() => tick((x) => x + 1), 500); return () => clearInterval(h) }, [cur])
  const start = async (kind: 'Camera' | 'Screen') => {
    const streams: MediaStream[] = []
    try {
      if (kind === 'Camera') streams.push(await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: micOf() }))
      else {
        const scr = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true }); streams.push(scr)
        if (!scr.getAudioTracks().length) { try { streams.push(await navigator.mediaDevices.getUserMedia({ audio: micOf({ echoCancellation: true }) })) } catch { /* the screen without sound */ } }
      }
    } catch { streams.forEach((x) => x.getTracks().forEach((y) => y.stop())); return toast(kind === 'Camera' ? 'The camera is not available. Allow it and try again.' : 'Screen recording did not start.', false) }
    const mix = new MediaStream([...streams[0].getVideoTracks(), ...streams.flatMap((x) => x.getAudioTracks()).slice(0, 1)])
    const mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((x) => MediaRecorder.isTypeSupported(x))
    const r = new MediaRecorder(mix, mime ? { mimeType: mime, videoBitsPerSecond: 8_000_000 } : undefined), chunks: Blob[] = []
    r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data) }
    r.onstop = () => {
      streams.forEach((x) => x.getTracks().forEach((y) => y.stop())); live.cur = null; tick((x) => x + 1)
      if (chunks.length) onFile(new File(chunks, `${kind} ${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.webm`, { type: 'video/webm' }))
    }
    mix.getVideoTracks()[0].onended = () => { if (r.state !== 'inactive') r.stop() }  // the browser's own "Stop sharing"
    r.start(1000); live.cur = { kind, at: Date.now(), r }; tick((x) => x + 1)
  }
  if (cur) return (
    <button className="w-full h-9 rounded-lg flex items-center justify-center gap-2 text-[13px] bg-rose-600/90 hover:bg-rose-600 text-white" onClick={() => cur.r.stop()}>
      <span className="w-2.5 h-2.5 rounded-sm bg-white" />Stop {cur.kind.toLowerCase()} recording · {fmt((Date.now() - cur.at) / 1000)}</button>)
  return (
    <div className="nle-acts">
      {onText && <button className="nle-act" title="Add text at the playhead" onClick={onText}><Type size={16} />Text</button>}
      <button className="nle-act" title="Record from the camera into Media" onClick={() => start('Camera')}><Camera size={16} />Camera</button>
      {!!navigator.mediaDevices?.getDisplayMedia && <button className="nle-act" title="Record the screen (a window, a tab or the whole screen) into Media" onClick={() => start('Screen')}><Monitor size={16} />Screen</button>}
    </div>)
}
/** Two to nine videos of one scene, lined up by their sound into one multicam clip. */
function MulticamPicker({ media, onMake, busy }: { media: Record<string, Media>; onMake: (ids: string[]) => void; busy: boolean }) {
  const [open, setOpen] = useState(false), [pick, setPick] = useState<string[]>([])
  const vids = Object.entries(media).filter(([, m]) => m.kind === 'video' && m.has_audio)
  return (
    <div className="nle-fold">
      <button className="nle-fold-h" aria-expanded={open} title="Multicam: line up two to 25 videos of one scene by their sound" onClick={() => setOpen(!open)}>
        <span className="nle-fold-ic"><Clapperboard size={14} /></span><span className="nle-fold-t">Multicam</span>
        <ChevronDown size={13} className={open ? 'rotate-180 transition-transform' : 'transition-transform'} /></button>
      {open && <div className="px-1.5 pb-1.5">
        {vids.length < 2 ? <div className="p-2 text-[11px] text-[var(--nle-t3)]">Import two or more videos with sound of the same scene.</div> : <>
          <div className="px-1 pb-1 text-[11px] text-[var(--nle-t3)]">Tick the angles in order. The first one is shown first.</div>
          <div className="max-h-44 overflow-y-auto scroll-thin">{vids.map(([id, m]) => {
            const k = pick.indexOf(id)
            return <label key={id} className="flex items-center gap-2 px-2 h-8 rounded-md text-[12px] hover:bg-[var(--nle-card)] cursor-pointer">
              <input type="checkbox" checked={k >= 0} disabled={k < 0 && pick.length >= 25} onChange={() => setPick(k >= 0 ? pick.filter((x) => x !== id) : [...pick, id])} />
              <span className="truncate flex-1">{m.name}</span><span className="tc text-[11px] text-[var(--nle-t3)]">{k >= 0 ? `Angle ${k + 1}` : fmt(m.duration)}</span></label>
          })}</div>
          <button className="btn btn-primary !h-8 w-full justify-center text-[12px] mt-1.5" disabled={busy || pick.length < 2} onClick={() => { onMake(pick); setPick([]); setOpen(false) }}>
            Line up {pick.length >= 2 ? pick.length + ' angles' : ''} and add</button></>}
      </div>}
    </div>)
}
/** Other projects of this account, to put one in as a clip (a nested sequence). */
function NestPicker({ pid, onNest, busy }: { pid?: string; onNest: (src: string, name: string) => void; busy: boolean }) {
  const [open, setOpen] = useState(false)
  const [list, setList] = useState<{ id: string; name: string; duration: number; updated: number }[] | null>(null)
  useEffect(() => { if (open) api('/api/video/studio/projects').then((r) => setList((r.projects || []).filter((x: any) => x.id !== pid))).catch(() => setList([])) }, [open, pid])
  return (
    <div className="nle-fold">
      <button className="nle-fold-h" aria-expanded={open} title="Use another project as a clip" onClick={() => setOpen(!open)}>
        <span className="nle-fold-ic"><Layers size={14} /></span><span className="nle-fold-t">Add a project</span>
        <ChevronDown size={13} className={open ? 'rotate-180 transition-transform' : 'transition-transform'} /></button>
      {open && <div className="px-1.5 pb-1.5 max-h-52 overflow-y-auto scroll-thin">
        {list === null ? <div className="p-2 text-[11px] text-[var(--nle-t3)]">Loading…</div>
          : !list.length ? <div className="p-2 text-[11px] text-[var(--nle-t3)]">No other projects yet.</div>
          : list.map((x) => <button key={x.id} disabled={busy || !x.duration} title={x.duration ? `Put “${x.name}” in at the playhead, as one clip` : 'That project is empty'}
              className="w-full flex items-center gap-2 px-2 h-8 rounded-md text-[12px] hover:bg-[var(--nle-card)] disabled:opacity-50" onClick={() => onNest(x.id, x.name)}>
              <Film size={13} className="shrink-0 text-[var(--nle-t3)]" /><span className="truncate flex-1 text-left">{x.name}</span><span className="tc text-[11px] text-[var(--nle-t3)]">{fmt(x.duration || 0)}</span></button>)}
      </div>}
    </div>)
}
export function MediaBin({ media, setMedia, onAdd, onOverlay, onText, onSource, only, pid, onNest, onMulticam, busy: working }: {
  pid?: string; onNest?: (src: string, name: string) => void; busy?: string; onMulticam?: (ids: string[]) => void
  media: Record<string, Media>; setMedia: (f: (m: Record<string, Media>) => Record<string, Media>) => void
  onAdd: (mid: string, m: Media) => void; onOverlay: (mid: string, m: Media) => void; onText: () => void; only?: 'audio'; onSource?: (mid: string) => void
}) {
  const [busy, setBusy] = useState('')
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<'new' | 'name' | 'long'>('new')
  const [cat, setCat] = useState(only ? (Object.values(media).some((m) => m.kind === 'audio') ? 'mine' : 'sfx') : 'all')
  const [fav, star] = useFav(only ? 'audio' : 'media')
  const music = usePacks('music').packs, sounds = usePacks('sounds').packs
  const sum = (ps: Pack[]) => ps.reduce((n, k) => n + k.count, 0)
  const got = (r: any) => { const { id, ...m } = r.media; setMedia((x) => ({ ...x, [id]: m })); return [id, m] as [string, Media] }
  const upload = async (files: FileList | File[] | null) => {
    for (const f of Array.from(files || [])) {
      setBusy(f.name)
      try {
        got(await sendFile(f, f.name))
      } catch (e) { err(e) }
    }
    setBusy('')
  }
  const all = Object.entries(media).filter(([, m]) => !m.blank && (!only || m.kind === 'audio'))
  const fits = (k: string, mid: string, m: Media) => k === 'all' || k === 'mine' || (k === 'fav' ? fav.includes(mid) : m.kind === k)
  const count = (k: string) => all.filter(([mid, m]) => fits(k, mid, m)).length
  const cats: [string, React.ReactNode, number?][] = only
    ? [['mine', 'My audio', count('mine')], ['fav', 'Favorites', count('fav')],
      ['-sfx', 'Sound effects'], ['sfx', 'All sounds', sum(sounds)], ...sounds.map((k) => ['s:' + k.id, k.name] as [string, string]),
      ['-music', 'Music'], ['m:', 'All music', sum(music)], ...music.map((k) => ['m:' + k.id, k.name] as [string, string])]
    : [['all', 'All', count('all')], ['fav', 'Favorites', count('fav')], ['video', 'Videos', count('video')], ['image', 'Pictures', count('image')], ['audio', 'Audio', count('audio')]]
  const list = all.sort((a: any, b: any) => sort === 'name' ? a[1].name.localeCompare(b[1].name) : sort === 'long' ? b[1].duration - a[1].duration : (b[1].added || 0) - (a[1].added || 0))
    .filter(([mid, m]) => fits(cat, mid, m) && (!q.trim() || m.name.toLowerCase().includes(q.trim().toLowerCase())))
  return (
    <CatPanel cats={cats} cat={cat} setCat={setCat} label={only ? 'Audio' : 'Media'} onDrop={upload}>
      {cat === 'sfx' || cat.startsWith('s:') ? <SoundPack key={cat} pid={cat === 'sfx' ? undefined : cat.slice(2)} setMedia={setMedia} onAdd={onAdd} q={q} setQ={setQ} /> : cat.startsWith('m:') ? <SoundPack key={cat} kind="music" pid={cat.slice(2) || undefined} setMedia={setMedia} onAdd={onAdd} q={q} setQ={setQ} /> : <div className="space-y-2.5">
        <div className="grid grid-cols-2 gap-2">
          <label className={`nle-import ${only ? '' : 'col-span-2'}`}>
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}Import
            <input type="file" multiple accept={only === 'audio' ? 'audio/*' : phoneOnly() ? 'video/*,audio/*,image/*' : 'video/*,audio/*,image/*,.json,.lottie'} className="hidden" onChange={(e) => { upload(e.target.files); e.target.value = '' }} />
          </label>
          {only && <button className="nle-act" onClick={onText}><Type size={15} />Text</button>}
        </div>
        {!only && <Recorder onText={onText} onFile={(f) => upload([f])} />}
        {!only && onNest && <NestPicker pid={pid} onNest={onNest} busy={!!working} />}
        {!only && onMulticam && <MulticamPicker media={media} onMake={onMulticam} busy={!!working} />}
        <div className="flex gap-1.5 items-center">
          <label className="nle-search flex-1 min-w-0"><Search size={13} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search media" /></label>
          <select aria-label="Sort media" title="Sort" className="field !w-[88px] shrink-0" value={sort} onChange={(e) => setSort(e.target.value as any)}>
            <option value="new">Newest</option><option value="name">Name</option><option value="long">Longest</option></select>
        </div>
        {busy && <div className="text-[11px] text-[var(--nle-t2)] truncate">Adding {busy}…</div>}
        {!list.length && <div className="text-[12px] text-[var(--nle-t3)] leading-relaxed py-4 text-center">{cat === 'fav' ? say('Click the ☆ on an item to keep it here.', 'Tap the ☆ on an item to keep it here.') : q.trim() ? 'Nothing matches your search.' : all.length && cat !== 'all' && cat !== 'mine' ? 'Nothing of this kind yet.' : only ? 'No music or sounds yet. Import one, or open Sound effects.' : say('Import or drop videos, music or pictures here. Double-click or drag one onto the timeline.', 'Import videos, music or pictures here. Tap + on one to put it on the timeline.')}</div>}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(80px,1fr))] gap-x-2 gap-y-2.5">
          {list.map(([mid, m]) => (
            <div key={mid} data-mid={mid} draggable onDragStart={(e) => { e.dataTransfer.setData(MEDIA_DND, mid); e.dataTransfer.effectAllowed = 'copy' }}
              onDoubleClick={() => onAdd(mid, m)} title={`${m.name}: double-click or drag to the timeline`} className="nle-lib group cursor-grab">
              <div className="relative aspect-video rounded overflow-hidden bg-[var(--nle-card)] border border-[var(--nle-line)] group-hover:border-[var(--nle-acc-hi)] grid place-items-center">
                {m.kind === 'audio' ? <AudioLines size={22} className="text-teal-300" /> : <HoverPic id={mid} m={m} />}
                {m.kind !== 'image' && <span className="absolute left-1 bottom-1 px-1 rounded bg-[color:rgba(0,0,0,0.7)] text-white text-[11px] tc">{fmt(m.duration).replace(/\.\d$/, '')}</span>}
                <button className="absolute bottom-1 right-1 w-6 h-6 rounded-md grid place-items-center bg-[color:rgba(0,0,0,0.7)] text-white opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-[var(--nle-acc)] hover:text-[var(--nle-ink)]"
                  title="Insert at the playhead" aria-label={`Insert ${m.name}`} onClick={(e) => { e.stopPropagation(); onAdd(mid, m) }}><Plus size={13} /></button>
                {/* the middle stays free: people double-click there */}
                {onSource && m.kind !== 'image' && <button className={`absolute top-1 ${m.kind === 'audio' ? 'left-1' : 'left-[26px]'} w-5 h-5 rounded-md grid place-items-center bg-[color:rgba(0,0,0,0.7)] text-white opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-[var(--nle-acc)] hover:text-[var(--nle-ink)]`}
                  title="Choose a part, then how to add it" aria-label={`Choose a part of ${m.name}`} onClick={(e) => { e.stopPropagation(); onSource(mid) }}><Scissors size={11} /></button>}
                {m.kind !== 'audio' && <button className="absolute top-1 left-1 w-5 h-5 rounded-md grid place-items-center bg-[color:rgba(0,0,0,0.7)] text-white opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-violet-600"
                  title="Put on top (overlay, logo, picture-in-picture)" aria-label={`Put ${m.name} on top`} onClick={(e) => { e.stopPropagation(); onOverlay(mid, m) }}><Layers size={11} /></button>}
              </div>
              <button className="nle-lib-star" aria-pressed={fav.includes(mid)} title={fav.includes(mid) ? 'Remove from favourites' : 'Add to favourites'} onClick={() => star(mid)}><Star size={11} fill={fav.includes(mid) ? 'currentColor' : 'none'} /></button>
              <div className="nle-lib-name flex items-center gap-1"><span className="truncate flex-1">{m.name}</span>
                {m.kind !== 'audio' && m.w > 0 && <span className="text-[11px] text-[var(--nle-t3)] shrink-0">{Math.min(m.w, m.h) >= 2160 ? '4K' : `${Math.min(m.w, m.h) >= 1080 ? 1080 : Math.min(m.w, m.h) >= 720 ? 720 : Math.min(m.w, m.h)}p`}</span>}</div>
            </div>
          ))}
        </div>
      </div>}
    </CatPanel>
  )
}
