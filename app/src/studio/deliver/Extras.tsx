import { useRef, useState } from 'react'
import { Download, FileUp, GitCompareArrows, Plus, Trash2, X } from 'lucide-react'
import { api, toast } from '../../api'
import { applyCut, diff, readCut, save, toEdl, toFcpxml, toOtio, type Diff } from '../interchange'
import type { Host } from '../host'
import { tr } from '../menu/i18n'
import { prodOf, withProd } from '../prod/data'
import { frames, SHAPES, shapeOf, sizeOf, type Job } from './jobs'
import { F, Fold } from './RenderSettings'

const PLACE: [string, string][] = [['tl', 'Top left'], ['tc', 'Top'], ['tr', 'Top right'], ['bl', 'Bottom left'], ['bc', 'Bottom'], ['br', 'Bottom right']]
const BK: [string, string][] = [['tc', 'Timecode'], ['clip', 'Clip name'], ['name', 'Project name'], ['date', 'Date'], ['text', 'Own text']]
/** The rest of the File tab: more shapes at once, data on the picture, a cover picture, and the cut for other editors. */
export function Extras({ h, j, set }: { h: Host; j: Job; set: (c: Partial<Job>) => void }) {
  const { p, media, pid } = h, file = useRef<HTMLInputElement>(null), [df, setDf] = useState<Diff[] | null>(null), [vers, setVers] = useState<{ id: string; at: number; label?: string }[] | null>(null), burn = j.burn || [], cover = (p as any).cover as number | null | undefined, main = shapeOf(...sizeOf(p, j))
  const out = (k: string) => {
    const n = p.name.replace(/[<>:"/\\|?*]+/g, '') || 'timeline'
    if (k === 'edl') return save(toEdl(p, media), n + '.edl'); if (k === 'xml') return save(toFcpxml(p, media), n + '.fcpxml'); if (k === 'otio') return save(toOtio(p, media), n + '.otio')
    const w = p.texts.filter((x: any) => x.words?.length), l = [...(w.length ? w : p.texts)].sort((a, b) => a.start - b.start), q = (v: number, c = 2) => String(v).padStart(c, '0')
    const f = (t: number) => { const z = Math.round(t * 1000); return `${q(Math.floor(z / 3600000))}:${q(Math.floor(z / 60000) % 60)}:${q(Math.floor(z / 1000) % 60)}${k === 'srt' ? ',' : '.'}${q(z % 1000, 3)}` }
    if (!l.length) return toast(tr('There is no text on the timeline.'), false); save((k === 'vtt' ? 'WEBVTT\n\n' : '') + l.map((x, i) => `${i + 1}\n${f(x.start)} --> ${f(x.start + x.dur)}\n${x.text}\n`).join('\n'), `${n}.${k}`)
  }
  const bring = async (f?: File) => { if (!f) return; try { const r = readCut(await f.text(), f.name, p.fps || 30, media, p); if (!r.found.size) return toast(`None of the ${r.evs.length} clips were found. Add their files to the media first: ${r.missing.slice(0, 3).join(', ')}`, false); h.commit(applyCut(p, r, media)); toast(r.missing.length ? `Timeline opened. Not found: ${r.missing.slice(0, 4).join(', ')}` : `Timeline opened: ${r.evs.length} clips. Undo brings the old one back.`) } catch (e: any) { toast(String(e?.message || e), false) } }
  const open = () => { if (vers) { setVers(null); setDf(null); return } api<any>(`/api/video/studio/projects/${pid}/history`).then((r) => setVers(r.versions)).catch((e) => toast(String(e?.message || e), false)) }
  const cmp = async (id: string) => { try { const r = await api<any>(`/api/video/studio/projects/${pid}/history/${id}`); setDf(diff(r.project, p, media)) } catch { toast(tr('This version could not be read.'), false) } }
  /** Every reviewer has a code of their own, kept in the project. */
  const who = (name: string, mail: string) => {
    name = name.trim(); mail = mail.trim(); if (!name) return j.scr && set({ scr: null }); if (name === j.scr?.name && mail === j.scr.mail) return
    const q = h.pRef.current as any, l = (prodOf(q).screener?.list || []) as { name: string; mail: string; code: string; at: number }[], old = l.find((x) => x.name === name && x.mail === mail), code = old?.code || crypto.randomUUID().slice(0, 13)
    if (!old) h.commit(withProd(q, { screener: { ...prodOf(q).screener, list: [...l.filter((x) => x.code !== j.scr?.code || x.mail), { name, mail, code, at: Date.now() }].slice(-300) } })); set({ scr: { name, mail, code } })
  }
  const one = (i: number, c: any) => set({ burn: burn.map((x, k) => (k === i ? { ...x, ...c } : x)) })
  return <>
    <Fold l="Other Shapes" open={!!j.shapes?.length}><div className="dv-chips">{SHAPES.map(([k, l]) => <button type="button" key={k} disabled={!j.on || k === main} aria-pressed={k === main || !!j.shapes?.includes(k)} title={k === main ? tr('The shape chosen in the Video tab') : l} onClick={() => { const s = j.shapes || []; set({ shapes: s.includes(k) ? s.filter((x) => x !== k) : [...s, k] }) }}>{k}</button>)}</div><p className="dv-note">{tr('One more job for every shape you switch on.')}</p></Fold>
    <Fold l="Data Burn-In" open={!!burn.length}>{burn.map((b, i) => <div className="dv-burn" key={i}><select aria-label={tr('What to show')} value={b.k} onChange={(e) => one(i, { k: e.target.value })}>{BK.map(([k, l]) => <option key={k} value={k}>{tr(l)}</option>)}</select><select aria-label={tr('Where')} value={b.at} onChange={(e) => one(i, { at: e.target.value })}>{PLACE.map(([k, l]) => <option key={k} value={k}>{tr(l)}</option>)}</select><button type="button" className="nle-icon" title={tr('Remove')} aria-label={tr('Remove')} onClick={() => set({ burn: burn.filter((_, k) => k !== i) })}><Trash2 size={13} /></button>{b.k === 'text' && <input type="text" aria-label={tr('Own text')} maxLength={80} value={b.text || ''} onChange={(e) => one(i, { text: e.target.value })} />}</div>)}
      <div className="dv-chips"><button type="button" disabled={!j.on || burn.length > 5} onClick={() => set({ burn: [...burn, { k: burn.length ? 'clip' : 'tc', at: burn.length ? 'bl' : 'bc' }] })}><Plus size={12} />{tr('Add')}</button>{!!(p as any).burn?.length && <button type="button" disabled={!j.on} onClick={() => set({ burn: (p as any).burn.map((x: any) => ({ k: x.k, at: x.at, text: x.t || '' })) })}>{tr('Same as the viewer')}</button>}</div>
      {!!burn.length && <F l="Text size"><select aria-label={tr('Text size')} value={String(j.size || 2.6)} onChange={(e) => set({ size: +e.target.value })}>{[[1.8, 'Small'], [2.6, 'Medium'], [4, 'Large']].map(([k, l]) => <option key={k} value={String(k)}>{tr(l as string)}</option>)}</select></F>}</Fold>
    <Fold l="Screener Copy" open={!!j.scr}><F l="Name"><input type="text" aria-label={tr('Name of the reviewer')} maxLength={60} defaultValue={j.scr?.name || ''} key={'n' + (j.scr?.code || '')} onBlur={(e) => who(e.target.value, j.scr?.mail || '')} /></F><F l="Email"><input type="text" aria-label={tr('Email of the reviewer')} maxLength={80} disabled={!j.scr} defaultValue={j.scr?.mail || ''} key={'m' + (j.scr?.code || '')} onBlur={(e) => who(j.scr?.name || '', e.target.value)} /></F>
      <p className="dv-note">{tr('Writes the name, email and time across the picture, and a faint pattern that is different in every copy. Production > Screeners can read that pattern from a leaked file.')}</p></Fold>
    <Fold l="Cover Picture" open={!!j.cov}><label className="dv-chk" data-off={!j.on || undefined}><input type="checkbox" checked={!!j.cov} disabled={!j.on} onChange={(e) => { if (e.target.checked && cover == null) h.commit({ ...p, cover: +h.tRef.current.toFixed(3) } as any); set({ cov: e.target.checked }) }} /><span>{tr('Save a cover picture beside the video')}</span></label>
      {j.cov && <F l="Frame"><button type="button" className="dv-btn" onClick={() => h.commit({ ...p, cover: +h.tRef.current.toFixed(3) } as any)}>{tr('Use this frame')}</button>{cover != null && <button type="button" className="dv-text tc" title={tr('Go to this frame')} onClick={() => h.seek(cover)}>{frames(cover, p.fps || 30)}</button>}</F>}</Fold>
    <Fold l="Timeline for Other Editors"><div className="dv-chips">{([['edl', 'EDL'], ['xml', 'FCPXML'], ['otio', 'OTIO'], ['srt', 'SRT'], ['vtt', 'VTT']] as const).map(([k, l]) => <button type="button" key={k} onClick={() => out(k)}><Download size={12} />{l}</button>)}</div><p className="dv-note">{tr('Cuts, positions, speed and markers. Color and effects stay in Fulato Studio.')}</p>
      <div className="dv-chips"><button type="button" onClick={() => file.current?.click()}><FileUp size={13} />{tr('Open a timeline file')}</button><button type="button" aria-pressed={!!vers} onClick={open}>{vers ? <X size={13} /> : <GitCompareArrows size={13} />}{tr('Compare versions')}</button></div><input ref={file} type="file" hidden accept=".edl,.fcpxml,.xml,.otio" onChange={(e) => { void bring(e.target.files?.[0]); e.target.value = '' }} />
      {vers && <div className="dl-vers"><select defaultValue="" aria-label={tr('Version to compare')} onChange={(e) => void cmp(e.target.value)}><option value="" disabled>{tr(vers.length ? 'Choose an earlier version' : 'No earlier versions yet')}</option>{vers.map((v) => <option key={v.id} value={v.id}>{new Date(v.at * 1000).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}{v.label ? ` ${v.label}` : ''}</option>)}</select>
        {df && (df.length ? <ul>{df.slice(0, 200).map((d, i) => <li key={i}><button type="button" onClick={() => h.seek(d.at)}><i data-k={d.k}>{d.k}</i><span>{d.name}</span><small>{d.note || frames(d.at, p.fps || 30)}</small></button></li>)}</ul> : <p className="dv-note">{tr('The two cuts are the same.')}</p>)}</div>}</Fold></>
}
