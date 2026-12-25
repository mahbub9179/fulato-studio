/** Free pictures, films, sounds and cutouts from open libraries. The window floats, so a find can be dragged onto the timeline. */
import { useEffect, useRef, useState } from 'react'
import { ExternalLink, Music, Plus, Search } from 'lucide-react'
import { toast } from '../../api'
import type { Media, Project } from '../host'
import { topOvl } from '../cuts'
import { tr } from '../menu/i18n'
import { useBus } from '../menu/bus'
import { Btn, Pick } from '../menu/Win'
import { hms, withProd } from '../prod/data'
import { rightsOf } from '../prod/Legal'
import { Empty, Going, Sel } from '../prod/ui'
import { ask, kit, lane, oops, useKit } from './data'
import { Float } from './Float'
import { STOCK_DND, useKept } from './store'

type Lib = { id: string; name: string; kinds: string[]; site: string; key: boolean; ready: boolean }
type Item = { id: string; name: string; thumb: string; w: number; h: number; secs: number; by: string; lic: string; page: string; kind: string; who: string }
const KIND: [string, string][] = [['image', 'Pictures'], ['video', 'Films'], ['audio', 'Sounds'], ['cutout', 'Cutouts']]
export function StockWin({ E, arg, close }: { E: any; arg?: { q?: string; at?: number; dur?: number }; close: () => void }) {
  const [o, set] = useKept('stock', { kind: 'image', who: 'openverse' }), [libs, setLibs] = useState<Lib[]>([]), [q, setQ] = useState(arg?.q || ''), [l, setL] = useState<Item[] | null>(null), [page, setPage] = useState(1), [more, setMore] = useState(false), [busy, setBusy] = useState(false), [key, setKey] = useState<string | null>(null), aim = useRef<{ how: 'at' | 'drop' | 'pool'; lane?: string; at: number; dur?: number }>({ how: 'at', at: 0 }), lib = libs.find((x) => x.id === o.who)
  useEffect(() => { void ask<any>('stockstate').then((r) => r && setLibs(r.l)) }, [])
  const J = useKit((r, k) => { if (k !== 'stock') return; const { id, ...m } = r.media as Media & { id: string }; E.addMedia(r.media); const c = r.credit, a = aim.current
    setTimeout(() => { let p = E.pRef.current as Project; const R = rightsOf(p); if (c && !R[id]) p = withProd(p, { rights: { ...R, [id]: { type: /cc0|public|pdm/i.test(c.lic) ? 'Public Domain' : /^(cc|by)/i.test(c.lic) ? 'Creative Commons' : 'Royalty-Free', holder: c.by || '', title: c.name, note: `${c.who}, ${c.lic}. ${c.page || ''}`.slice(0, 400) } } } as any)
      if (a.how === 'drop') { E.commit(p); setTimeout(() => E.dropAt(id, a.lane, a.at), 30) }
      else if (a.how === 'pool') E.commit(p)
      else if ((m as any).kind === 'audio') E.commit({ ...p, audio: [...p.audio, { id: Math.random().toString(16).slice(2, 10), media: id, start: +a.at.toFixed(3), in: 0, out: (m as any).duration, volume: 1, row: freeA(p, a.at, (m as any).duration) }] })
      else { const x = m as any, d = a.dur || (x.kind === 'video' ? x.duration : 3), dur = x.kind === 'video' ? Math.min(d, x.duration) : d, w = o.kind === 'cutout' ? 0.4 : Math.max(1, (p.h * (x.w || 16)) / (x.h || 9) / p.w); E.commit({ ...p, overlays: [...p.overlays, { ...topOvl(id, a.at, dur, 0), w: +w.toFixed(4), row: lane(p, a.at, a.at + dur) } as any] }) }
      toast(`${c.name}. ${tr('The source and license are noted under Production, Rights.')}`) }, 30) })
  const go = async (n = 1) => { if (!q.trim()) return; if (lib && !lib.ready) { setKey(''); return } setBusy(true); try { const r = await kit<any>('stock', { who: o.who, kind: o.kind, q, page: n }); setL(n > 1 ? [...(l || []), ...r.l] : r.l); setMore(r.more); setPage(n) } catch (e) { oops(e); if (n === 1) setL([]) } finally { setBusy(false) } }
  useEffect(() => { if (arg?.q && libs.length) void go() }, [libs.length, arg?.q]) // eslint-disable-line react-hooks/exhaustive-deps
  const add = (id: string, a: typeof aim.current) => { if (J.job) return toast(tr('One download at a time.'), false); aim.current = a; void J.start('stockadd', { id }) }
  useBus({ stock: (a: [string, string, number]) => !String(a[0]).startsWith('local-') && add(a[0], { how: 'drop', lane: a[1], at: a[2] }) })
  const pickKind = (k: string) => { const w = libs.find((x) => x.id === o.who)?.kinds.includes(k) ? o.who : libs.find((x) => x.kinds.includes(k) && x.ready)?.id || libs.find((x) => x.kinds.includes(k))?.id || o.who; set({ kind: k, who: w }); setL(null) }
  return <Float id="stock" title="Stock Library" close={close} w={460} h={560} out={false} foot={J.job ? <Going job={J.job} stop={J.stop} /> : <span className="kt-hint">{tr('Drag a find onto the timeline, or press + to put it at the playhead. Check the license before you publish.')}</span>}>
    <div className="kt-find"><Pick label="Kind" v={o.kind} l={KIND} set={pickKind} /><form onSubmit={(e) => { e.preventDefault(); void go() }}><Search size={14} /><input type="search" value={q} aria-label={tr('What are you looking for?')} placeholder={tr('What are you looking for?')} onChange={(e) => setQ(e.target.value)} /><button type="submit" className="fm-btn is-main" disabled={busy || !q.trim()}>{tr(busy ? 'Searching…' : 'Search')}</button></form>
      <div className="flex gap-2 items-center flex-wrap"><Sel label="Library" v={o.who} l={libs.filter((x) => x.kinds.includes(o.kind)).map((x) => [x.id, x.ready ? x.name : `${x.name} (${tr('needs a free key')})`] as [string, string])} set={(v) => { set({ who: v }); setL(null); setKey(null) }} />{lib?.key && <Btn l={lib.ready ? 'Change Key' : 'Add Key'} on={() => setKey(key === null ? '' : null)} />}</div>
      {lib?.key && key !== null && <div className="kt-key"><p className="kt-hint">{tr('The key is free. Get it from the library, paste it here, and it is kept encrypted on this PC.')} <a className="pr-link" href={`https://www.${lib.site}`} target="_blank" rel="noreferrer noopener">{lib.site}</a></p><span className="flex gap-2"><input type="password" autoComplete="off" aria-label={tr('Key')} value={key} onChange={(e) => setKey(e.target.value)} /><Btn l="Save" main on={() => void ask<any>('stockkey', { who: lib.id, key }).then((r) => { if (r) { setLibs(r.l); setKey(null) } })} /></span></div>}</div>
    {l && (l.length ? <div className={o.kind === 'audio' ? 'kt-list' : 'kt-stock'}>{l.map((x) => { const drag = { draggable: true, onDragStart: (e: React.DragEvent) => { e.dataTransfer.setData(STOCK_DND, x.id); e.dataTransfer.effectAllowed = 'copy' } }, plus = <button type="button" className="nle-icon" title={tr('Add at the playhead')} aria-label={`${tr('Add at the playhead')}: ${x.name}`} onClick={() => add(x.id, { how: 'at', at: arg?.at ?? E.tRef.current, dur: arg?.dur })}><Plus size={15} /></button>, sub = [x.by, x.lic].filter(Boolean).join(' · ')
      return o.kind === 'audio' ? <div key={x.id} {...drag}><Music size={14} /><b title={x.name}>{x.name}</b><small>{x.secs ? hms(x.secs) : ''}</small><small className="kt-lic" title={sub}>{x.lic}</small>{x.page && <a className="nle-icon" href={x.page} target="_blank" rel="noreferrer noopener" title={tr('Source')} aria-label={tr('Source')}><ExternalLink size={13} /></a>}{plus}</div>
        : <figure key={x.id} {...drag} data-cut={o.kind === 'cutout' || undefined}>{x.thumb ? <img src={x.thumb} alt={x.name} loading="lazy" referrerPolicy="no-referrer" /> : <span>{x.name}</span>}{!!x.secs && <time>{hms(x.secs)}</time>}{plus}<figcaption title={`${x.name}\n${sub}`}>{x.page ? <a href={x.page} target="_blank" rel="noreferrer noopener">{sub || x.name}</a> : sub || x.name}</figcaption></figure> })}</div> : !busy && <Empty>{tr('Nothing was found. Try another word, best in English, or another library.')}</Empty>)}
    {l && more && <div className="flex justify-center py-3"><Btn l="More" off={busy} on={() => void go(page + 1)} /></div>}
    {!l && !busy && <p className="kt-hint">{tr(o.kind === 'cutout' ? 'Pictures with a transparent background, to lay over the film.' : 'Openverse and Wikimedia Commons work at once. Pexels and Pixabay need a free key of your own.')}</p>}
  </Float>
}
const freeA = (p: Project, a: number, d: number) => { for (let r = 0; ; r++) if (!p.audio.some((x) => (x.row || 0) === r && x.start < a + d && x.start + x.out - x.in > a)) return r }
