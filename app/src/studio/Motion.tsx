import { ArrowLeft, Loader2, Plus, Search, Shapes, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { api, mediaUrl, post, toast } from '../api'
import { Field, type Value } from '../Field'
import { useBus } from './menu/bus'

type Block = { name: string; title: string; about: string; seconds: number; groups: string[]; over: boolean; video: string }
type Made = { scene: string; seconds: number; size: string; blocks: Record<string, Value[]> }
const LOOK = 24

/** The library of moving graphics, inside the editor: choose one, write your own words, and it lies on a track of its own at the playhead. */
export default function Motion({ pid, t }: { pid: string; t: number }) {
  const [open, setOpen] = useState(false), [list, setList] = useState<Block[] | null>(null), [groups, setGroups] = useState<string[]>([]), [group, setGroup] = useState(''), [q, setQ] = useState(''), [many, setMany] = useState(LOOK), [err, setErr] = useState('')
  const [b, setB] = useState<Block | null>(null), [made, setMade] = useState<Made | null>(null), [vals, setVals] = useState<Record<string, Record<string, any>>>({}), [over, setOver] = useState(true), [pics, setPics] = useState<{ at: number; src: string }[]>([]), [busy, setBusy] = useState('')
  useBus({ motion: () => setOpen(true) })
  const box = useRef<HTMLDialogElement>(null), at = useRef(0), turn = useRef(0)
  useEffect(() => { const d = box.current; if (open && d && !d.open) { at.current = t; d.showModal() } }, [open])
  useEffect(() => { if (open && !list) api<{ blocks: Block[]; groups: string[] }>('/api/scenes/library').then((r) => { setList(r.blocks); setGroups(r.groups); setErr('') }).catch((e) => setErr(String(e.message || e))) }, [open])
  const shown = useMemo(() => { const w = q.toLowerCase().split(/\s+/).filter(Boolean); return (list || []).filter((x) => (!group || x.groups.includes(group)) && w.every((y) => `${x.name} ${x.title} ${x.about} ${x.groups.join(' ')}`.toLowerCase().includes(y))) }, [list, group, q])
  useEffect(() => setMany(LOOK), [group, q])
  const drop = (id?: string) => { if (id) void api(`/api/scenes/${id}`, { method: 'DELETE' }).catch(() => {}) }  // tried and not used: no leftovers
  const back = () => { turn.current++; drop(made?.scene); setB(null); setMade(null); setPics([]); setVals({}); setBusy('') }
  const close = () => { back(); box.current?.close(); setOpen(false) }
  const pick = async (x: Block) => {
    const my = ++turn.current; setB(x); setOver(x.over); setMade(null); setPics([]); setVals({}); setBusy('open')
    try {
      const pr = (await api(`/api/video/studio/projects/${pid}`)).project, r = pr.w / pr.h, shape = r > 1.4 ? '16:9' : r > 0.95 ? '1:1' : r > 0.7 ? '4:5' : '9:16'
      const s = await post('/api/scenes', { name: x.title, blocks: [x.name], aspect: shape, see_through: x.over })
      if (my !== turn.current) return drop(s.scene)
      const full = await api<Made>(`/api/scenes/${s.scene}`); if (my !== turn.current) return
      setMade({ ...full, scene: s.scene })
      if (!x.video) await look(s.scene, my)
    } catch (e: any) { if (my === turn.current) { toast(String(e.message || e), false); setB(null) } } finally { if (my === turn.current) setBusy('') }
  }
  const look = async (id: string, my = turn.current) => { setBusy('look'); const r = await post(`/api/scenes/${id}/look`, {}); if (my === turn.current) setPics(r.frames) }
  const keep = async () => { if (made && Object.keys(vals).length) await post(`/api/scenes/${made.scene}`, { values: vals }) }
  const see = async () => { const my = turn.current; try { setBusy('look'); await keep(); await look(made!.scene, my) } catch (e: any) { toast(String(e.message || e), false) } finally { if (my === turn.current) setBusy('') } }
  const put = async () => {
    const my = turn.current; setBusy('put')
    try {
      await keep(); if (over !== b!.over) await post(`/api/scenes/${made!.scene}`, { see_through: over })
      await post(`/api/scenes/${made!.scene}/place`, { project: pid, start: at.current, low: b!.groups.includes('Names') || b!.groups.includes('Captions') })
      if (my !== turn.current) return
      setMade(null); setB(null); setPics([]); setVals({}); box.current?.close(); setOpen(false); toast(`“${b!.title}” is on a track of its own. You can move, trim and resize it.`)
    } catch (e: any) { toast(String(e.message || e), false) } finally { if (my === turn.current) setBusy('') }
  }
  return <>
    <button className="hud-btn mo-btn" title="Motion graphics: titles, charts, phones, 3D" onClick={() => setOpen(true)}><Shapes size={15} /><span>Motion</span></button>
    <dialog ref={box} className="mo" aria-label="Motion graphics" onCancel={(e) => { e.preventDefault(); if (busy !== 'put') b ? back() : close() }} onKeyDown={(e) => e.stopPropagation()}>
      {open && <>
        <header>{b ? <button className="ca-mini" disabled={busy === 'put'} onClick={back}><ArrowLeft size={14} />All motion graphics</button> : <h2>Motion graphics</h2>}
          {!b && <div className="sc-find"><Search size={16} /><input className="field" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search: chart, phone, map, title…" aria-label="Search motion graphics" /></div>}
          <button className="rv-x" aria-label="Close" disabled={busy === 'put'} onClick={close}><X size={18} /></button></header>
        {!b ? <><nav aria-label="Groups"><button className="ca-mini" aria-pressed={!group} onClick={() => setGroup('')}>All{list ? ` ${list.length}` : ''}</button>{groups.map((g) => <button key={g} className="ca-mini" aria-pressed={group === g} onClick={() => setGroup(group === g ? '' : g)}>{g}</button>)}</nav>
          <div className="mo-list">{err ? <p className="ca-note is-bad" role="alert">{err}</p> : !list ? <p className="ca-note"><Loader2 size={15} className="animate-spin" /> Loading the library…</p> : <>
            <ul>{shown.slice(0, many).map((x) => <li key={x.name}><button onClick={() => pick(x)} title={x.about}><Play x={x} /><b>{x.title}</b><small>{[x.over ? 'Over your video' : 'Full picture', x.seconds ? `${Math.round(x.seconds * 10) / 10} s` : ''].filter(Boolean).join(', ')}</small></button></li>)}</ul>
            {!shown.length && <p className="ca-note">Nothing found. Try another word.</p>}
            {shown.length > many && <button className="btn mo-more" onClick={() => setMany(many + LOOK * 2)}>Show more ({shown.length - many} left)</button>}
            <p className="ca-sub">Every graphic is made for the studio, fits any shape, and works without the internet.</p></>}</div></>
          : <div className="mo-one">
            <div className="mo-see">{pics.length ? <div className="sc-frames">{pics.map((p) => <figure key={p.at} style={{ aspectRatio: made?.size.replace('x', '/') }}><img src={p.src} alt={`At ${p.at} seconds`} /><figcaption>{p.at} s</figcaption></figure>)}</div>
              : b.video ? <video src={mediaUrl(b.video)} autoPlay muted loop playsInline /> : <p className="ca-note mo-wait"><Loader2 size={15} className="animate-spin" />Drawing it…</p>}<p>{b.about}</p></div>
            <div className="mo-form"><h3>{b.title}</h3>
              {!made ? <p className="ca-note mo-wait"><Loader2 size={15} className="animate-spin" />Getting it ready…</p> : Object.values(made.blocks).some((v) => v.length) ? Object.entries(made.blocks).map(([k, vs]) => <div className="sc-form" key={k}>{vs.map((v) => <Field key={v.id} v={v} now={vals[k]?.[v.id] ?? v.value} set={(n) => setVals((o) => ({ ...o, [k]: { ...o[k], [v.id]: n } }))} />)}</div>) : <p className="ca-sub">This one has no words or colors to change.</p>}
              <label className="ca-switch"><input type="checkbox" checked={over} onChange={(e) => setOver(e.target.checked)} />See the video through it</label></div>
            <footer><button className="btn" disabled={!made || !!busy} onClick={see}>{busy === 'look' && <Loader2 size={15} className="animate-spin" />}Look at it</button>
              <button className="btn btn-primary" disabled={!made || !!busy} onClick={put}>{busy === 'put' ? <Loader2 size={15} className="animate-spin" /> : <Plus size={15} />}{busy === 'put' ? 'Making it…' : 'Put on the video'}</button></footer>
          </div>}</>}
    </dialog></>
}

/** The moving preview plays only while it can be seen. */
function Play({ x }: { x: Block }) {
  const v = useRef<HTMLVideoElement>(null), [bad, setBad] = useState(false)
  useEffect(() => {
    const e = v.current; if (!e) return
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
    const o = new IntersectionObserver(([i]) => { if (i.isIntersecting) { if (!e.src) e.src = mediaUrl(x.video) + (calm ? '#t=1' : ''); if (!calm) void e.play().catch(() => {}) } else e.pause() }, { rootMargin: '120px' })
    o.observe(e); return () => o.disconnect()
  }, [])
  return <span className="mo-pic">{x.video && !bad ? <video ref={v} muted loop playsInline preload="none" onError={() => setBad(true)} /> : <em>{x.title}</em>}</span>
}
