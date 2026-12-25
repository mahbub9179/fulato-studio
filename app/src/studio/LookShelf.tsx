import { useEffect, useRef, useState } from 'react'
import { Bookmark, Download, FileUp, Loader2, Palette, Trash2 } from 'lucide-react'
import { isStandaloneConn, post, toast, useStore } from '../api'
import { clipLen, clipOpts, starts } from '../Editor'
import { isGraded } from '../grade'
import { Slider } from '../ui'
import { still } from './frame'
import { saveFile } from './Gallery'
import { LOOK_END, dropLook, importLook, lookFile, renameLook, saveLook, useLooks, withLook, type Look } from './looks'
import type { Host } from './host'
import type { Work } from './work'

/** The shot at the playhead's clip with one of the looks on it. */
function Pic({ h, id, one }: { h: Host; id: string; one: Look }) {
  const box = useRef<HTMLCanvasElement>(null), i = h.p.clips.findIndex((c) => c.id === id), c = h.p.clips[i], m = c && h.media[c.media]
  useEffect(() => {
    if (!c || !m || m.kind === 'audio') return; let on = true
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return; io.disconnect()
      setTimeout(async () => {
        if (!on) return; const at = Math.min(clipLen(c) / 2, 1.5), s = starts(h.p)[i], x = { ...c, look: one.look, gfx: one.gfx || c.gfx }
        const r = await still(c.media, m.kind, c.in + at * c.speed, clipOpts(h.p, h.media, x, s, s + at, false), 220, h.p.w / h.p.h)
        if (on && r && box.current) { box.current.width = r.width; box.current.height = r.height; box.current.getContext('2d')!.drawImage(r, 0, 0) }
      }, 200)
    })
    if (box.current) io.observe(box.current); return () => { on = false; io.disconnect() }
  }, [c?.media, c?.in, c?.lut?.id, c?.lut?.amt, one])
  return <canvas ref={box} className="st-shot" style={{ aspectRatio: '16/10', objectFit: 'cover' }} />
}

/** Color looks of the person: save, use, rename, share as a file, and match a reference. */
export function Looks({ h, w }: { h: Host; w: Work }) {
  const l = useLooks(), [name, setName] = useState(''), [cur, setCur] = useState(''), [busy, setBusy] = useState(false), c = w.clip
  const one = l?.find((x) => x.id === cur), has = !!c && (isGraded(c.look) || !!c.look?.filter || !!c.look?.preset || !!c.gfx?.n.length)
  const err = (e: any) => toast(e.message, false)
  const save = async () => { if (!c) return; setBusy(true); try { const it = await saveLook(name.trim() || 'My look', c.look, c.gfx); setCur(it.id); setName(''); toast(`Look “${it.name}” saved`) } catch (e) { err(e) } setBusy(false) }
  const use = (x: Look) => { if (!c) return toast('Add a clip to the timeline first.', false); const p = w.ed.p(); w.ed.now({ ...p, clips: p.clips.map((y) => (y.id === c.id ? { ...y, ...withLook(y, x) } : y)) }) }
  return <><div className="st-bar"><input className="field flex-1 min-w-0" placeholder="Name of the look" aria-label="Name of the look" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && has && save()} /><button className="hud-btn" disabled={busy || !has} onClick={save} title={has ? 'Keep the grade of this clip for all projects' : 'Change the colors of this clip first'}><Bookmark size={13} />Save</button>
    <label className="nle-icon cursor-pointer" title={`Add a look from a file (${LOOK_END})`}><FileUp size={14} /><input type="file" accept=".json" aria-label="Add a look from a file" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) try { setCur((await importLook(f)).id) } catch (x) { err(x) } }} /></label></div>
    {one && <div className="st-bar"><input className="field flex-1 min-w-0" key={one.id + one.name} aria-label="Rename the look" defaultValue={one.name} onBlur={(e) => { const n = e.target.value.trim(); if (n && n !== one.name) renameLook(one.id, n).catch(err) }} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
      <button className="hud-btn" onClick={() => use(one)}>Use</button><button className="nle-icon" title="Save it as a file" aria-label="Save it as a file" onClick={() => saveFile(lookFile(one), one.name.replace(/[\\/:*?"<>|]/g, ' ').trim() + LOOK_END)}><Download size={14} /></button><button className="nle-icon" title="Delete this look" aria-label="Delete this look" onClick={() => dropLook(one.id).then(() => setCur('')).catch(err)}><Trash2 size={14} /></button></div>}
    <div className="st-grid2">{(l || []).map((x) => <button key={x.id} data-look={x.name} aria-pressed={cur === x.id} onClick={() => setCur(x.id)} onDoubleClick={() => use(x)} title={`${x.name}. Double-click to use it.`}>{c ? <Pic h={h} id={c.id} one={x} /> : <i />}<span>{x.name}</span></button>)}</div>
    {l && !l.length && <div className="st-none"><Palette size={20} /><b>No looks yet</b><span>Save the grade of a clip here. It is then there in every project.</span></div>}
    {!isStandaloneConn(useStore.getState().conn as any) && <Match h={h} w={w} />}</>
}

/** The colors of a picture or video from Media, on this clip or on every clip. */
function Match({ h, w }: { h: Host; w: Work }) {
  const l = Object.entries(h.media).filter(([, m]) => m.kind === 'video' || m.kind === 'image'), [ref, setRef] = useState(''), [k, setK] = useState(1), [busy, setBusy] = useState(false), c = w.clip
  const go = async (every: boolean) => {
    const clips = (every ? h.p.clips : c ? [c] : []).filter((x) => x.media !== ref && ['video', 'image'].includes(h.media[x.media]?.kind)).map(({ id, media, in: a, out, look }) => ({ id, media, in: a, out, look }))
    if (!clips.length) return toast('Pick another clip or another reference.', false)
    setBusy(true)
    try {
      const { looks } = await post('/api/video/studio/match_look', { ref, clips, strength: k }) as any, p = w.ed.p()
      w.ed.now({ ...p, clips: p.clips.map((x) => (looks[x.id] ? { ...x, look: looks[x.id] } : x)) }); toast(clips.length > 1 ? `Colors matched on ${clips.length} clips` : 'Colors matched')
    } catch (e: any) { toast(e.message, false) }
    setBusy(false)
  }
  return <><div className="st-sub px-2">Match the colors of a reference</div><div className="st-bar"><select className="field flex-1 min-w-0" aria-label="Reference picture or video" value={ref} onChange={(e) => setRef(e.target.value)}><option value="">Choose from Media...</option>{l.map(([id, m]) => <option key={id} value={id}>{m.name}</option>)}</select></div>
    <div className="px-2"><Slider label="Strength" value={k} def={1} min={0} max={1} onChange={setK} onCommit={() => {}} /></div>
    <div className="st-bar"><button className="hud-btn" disabled={!ref || busy || !c} onClick={() => go(false)}>{busy ? <Loader2 size={13} className="animate-spin" /> : <Palette size={13} />}This clip</button><button className="hud-btn" disabled={!ref || busy} onClick={() => go(true)}>Every clip</button></div>
    <p className="st-desc px-2">Brightness, contrast, warmth and the strength of the colors are measured in both and set in the inspector, where you can change them.</p></>
}
