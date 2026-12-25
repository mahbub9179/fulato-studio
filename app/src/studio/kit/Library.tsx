/** My Libraries: folders of this computer, set up once and there in every project. The files stay where they are. */
import { useEffect, useRef, useState } from 'react'
import { Loader2, Music, Pencil, Plus, Search, Tag, Trash2 } from 'lucide-react'
import { mediaUrl } from '../../api'
import { topOvl } from '../cuts'
import type { Project } from '../host'
import { useBus } from '../menu/bus'
import { tr } from '../menu/i18n'
import { FolderPick } from '../menu/Settings'
import { Btn, Pick } from '../menu/Win'
import { hms } from '../prod/data'
import { Empty, Sel } from '../prod/ui'
import { ask, lane } from './data'
import { Float } from './Float'
import { STOCK_DND, useKept } from './store'

type Lib = { id: string; dir: string; name: string; tags: string[]; files: number; kinds: Record<string, number>; reading: number; gone: boolean }
type Item = { id: string; name: string; kind: string; library: string; folder?: string; seconds?: number; size?: string; tags?: string[] }
type Aim = { how: 'at' | 'drop'; lane?: string; at: number }
const KIND: [string, string][] = [['', 'Everything'], ['video', 'Films'], ['picture', 'Pictures'], ['music', 'Music'], ['sound', 'Sounds']]
const NAMES = ['Memes', 'Sound Effects', 'Music', 'B-Roll', 'Brand Assets']
const words = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean)
const freeA = (p: Project, a: number, d: number) => { for (let r = 0; ; r++) if (!p.audio.some((x) => (x.row || 0) === r && x.start < a + d && x.start + x.out - x.in > a)) return r }

function One({ x, set, gone }: { x: Lib; set: (b: any) => void; gone: () => void }) {
  const [edit, setEdit] = useState(false), [name, setName] = useState(x.name), [tags, setTags] = useState(x.tags.join(', '))
  if (edit) return <form className="kt-lib" onSubmit={(e) => { e.preventDefault(); set({ name, tags: words(tags) }); setEdit(false) }}><input type="text" value={name} maxLength={60} aria-label={tr('Name')} onChange={(e) => setName(e.target.value)} /><input type="text" value={tags} aria-label={tr('Tags, with commas between them')} placeholder={tr('Tags, with commas between them')} onChange={(e) => setTags(e.target.value)} /><button type="submit" className="fm-btn is-main">{tr('Save')}</button></form>
  return <div className="kt-lib" data-lib={x.id}><b title={x.dir}>{x.name}</b><small>{x.gone ? tr('The folder is not there.') : <>{x.files} {tr(x.files === 1 ? 'file' : 'files')}{x.reading > 0 && <> · <Loader2 size={11} className="animate-spin" /> {tr('reading')} {x.reading}</>}</>}{x.tags.length > 0 && ` · ${x.tags.join(', ')}`}</small>
    <button type="button" className="nle-icon" title={tr('Name and tags')} aria-label={`${tr('Name and tags')}: ${x.name}`} onClick={() => setEdit(true)}><Pencil size={13} /></button>
    <button type="button" className="nle-icon" title={tr('Take off the list. The folder and its files stay.')} aria-label={`${tr('Take off the list')}: ${x.name}`} onClick={gone}><Trash2 size={13} /></button></div>
}

export function LibWin({ E, close }: { E: any; close: () => void }) {
  const [o, set] = useKept('mylib', { kind: '', lib: '' }), [libs, setLibs] = useState<Lib[] | null>(null), [q, setQ] = useState(''), [l, setL] = useState<Item[]>([]), [all, setAll] = useState(0), [page, setPage] = useState(1), [busy, setBusy] = useState(false)
  const [add, setAdd] = useState(false), [name, setName] = useState(''), [own, setOwn] = useState<{ id: string; v: string } | null>(null), turn = useRef(0)
  const state = (r: any) => { if (r) setLibs(r.l) }, load = () => ask<any>('libs').then(state), reading = !!libs?.some((x) => x.reading)
  useEffect(() => { void load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const go = async (n = 1) => { const me = ++turn.current; setBusy(true); const r = await ask<any>('libfind', { q, kind: o.kind, lib: o.lib, page: n }); if (me !== turn.current) return; setBusy(false); if (r) { setL(n > 1 ? [...l, ...r.found] : r.found); setAll(r.all || 0); setPage(n) } }
  const many = libs?.length || 0
  useEffect(() => { if (!many) { setL([]); return } const t = setTimeout(() => void go(), 220); return () => clearTimeout(t) }, [q, o.kind, o.lib, many]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!reading) return; const t = setInterval(() => void load(), 1500); return () => { clearInterval(t); void go() } }, [reading]) // eslint-disable-line react-hooks/exhaustive-deps
  const take = async (id: string, a: Aim) => { const r = await ask<any>('libtake', { id }); if (!r) return; const { id: mid, ...m } = r.media; E.addMedia(r.media)
    setTimeout(() => { const p = E.pRef.current as Project
      if (a.how === 'drop') E.dropAt(mid, a.lane, a.at)
      else if (m.kind === 'audio') E.commit({ ...p, audio: [...p.audio, { id: Math.random().toString(16).slice(2, 10), media: mid, start: +a.at.toFixed(3), in: 0, out: m.duration, volume: 1, row: freeA(p, a.at, m.duration) }] })
      else { const dur = m.kind === 'video' ? m.duration : 3, w = Math.max(1, (p.h * (m.w || 16)) / (m.h || 9) / p.w); E.commit({ ...p, overlays: [...p.overlays, { ...topOvl(mid, a.at, dur, 0), w: +w.toFixed(4), row: lane(p, a.at, a.at + dur) } as any] }) } }, 30) }
  useBus({ stock: (a: [string, string, number]) => { if (String(a[0]).startsWith('local-')) void take(a[0], { how: 'drop', lane: a[1], at: a[2] }) } })
  const tagged = () => { if (!own) return; const { id, v } = own; setOwn(null); void ask<any>('libtag', { id, tags: words(v) }).then((r) => r && setL((l) => l.map((x) => (x.id === id ? { ...x, tags: r.tags } : x)))) }
  return <Float id="mylib" title="My Libraries" close={close} w={480} h={580} out={false} foot={<span className="kt-hint">{tr('Files stay where they are. Drag one onto the timeline, or press + to put it at the playhead. Your AI finds them too.')}</span>}>
    <div className="kt-find">{(libs || []).map((x) => <One key={x.id + x.name + x.tags} x={x} set={(b) => void ask<any>('libset', { id: x.id, ...b }).then(state)} gone={() => void ask<any>('libgone', { id: x.id }).then((r) => { state(r); if (o.lib === x.id) set({ lib: '' }); void go() })} />)}
      {add ? <div className="kt-lib is-new"><div className="flex gap-1 flex-wrap">{NAMES.map((n) => <button type="button" key={n} className="fm-btn" aria-pressed={name === n} onClick={() => setName(name === n ? '' : n)}>{tr(n)}</button>)}</div><FolderPick at="" close={() => setAdd(false)} done={(dir) => void ask<any>('libadd', { dir, name }).then((r) => { if (r) { state(r); setAdd(false); setName('') } })} /></div>
        : <Btn l="Add a Folder…" on={() => setAdd(true)} />}
      {many > 0 && <><Pick label="Kind" v={o.kind} l={KIND} set={(kind) => set({ kind })} /><div className="flex gap-2 items-center"><label className="kt-q"><Search size={14} /><input type="search" value={q} aria-label={tr('Search by name, folder or tag')} placeholder={tr('Search by name, folder or tag')} onChange={(e) => setQ(e.target.value)} /></label>{many > 1 && <Sel label="Library" v={o.lib} l={[['', tr('All libraries')], ...(libs || []).map((x) => [x.id, x.name] as [string, string])]} set={(lib) => set({ lib })} />}</div></>}</div>
    {libs && !many && !add && <Empty>{tr('Add the folders with your memes, sounds, music, B-roll or brand files once. They are then there in every project.')}</Empty>}
    {many > 0 && (l.length ? <div className="kt-list is-lib">{l.map((x) => <div key={x.id} data-local={x.id} draggable onDragStart={(e) => { e.dataTransfer.setData(STOCK_DND, x.id); e.dataTransfer.effectAllowed = 'copy' }}>
      {x.kind === 'audio' ? <span className="kt-pic"><Music size={14} /></span> : <span className="kt-pic"><img src={mediaUrl(`/api/video/studio/kit/lib/${x.id}`)} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.visibility = 'hidden' }} /></span>}
      {own?.id === x.id ? <input type="text" autoFocus value={own.v} aria-label={`${tr('Tags, with commas between them')}: ${x.name}`} placeholder={tr('Tags, with commas between them')} onChange={(e) => setOwn({ id: x.id, v: e.target.value })} onBlur={tagged} onKeyDown={(e) => { if (e.key === 'Enter') tagged(); if (e.key === 'Escape') { e.stopPropagation(); setOwn(null) } }} /> : <b title={[x.library, x.folder, x.name].filter(Boolean).join(' / ')}>{x.name}<i>{[x.library, x.folder, ...(x.tags || []).map((t) => '#' + t)].filter(Boolean).join(' · ')}</i></b>}
      <small>{x.seconds ? hms(x.seconds) : ''}</small>
      <button type="button" className="nle-icon" title={tr('Tags')} aria-label={`${tr('Tags')}: ${x.name}`} onClick={() => setOwn({ id: x.id, v: (x.tags || []).join(', ') })}><Tag size={13} /></button>
      <button type="button" className="nle-icon" title={tr('Add at the playhead')} aria-label={`${tr('Add at the playhead')}: ${x.name}`} onClick={() => void take(x.id, { how: 'at', at: E.tRef.current })}><Plus size={15} /></button></div>)}</div> : !busy && <Empty>{tr('Nothing fits. Try another word, or look in all libraries.')}</Empty>)}
    {l.length < all && l.length > 0 && <div className="flex justify-center py-3"><Btn l="More" off={busy} on={() => void go(page + 1)} /></div>}
  </Float>
}

