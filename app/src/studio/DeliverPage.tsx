import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { toast } from '../api'
import { VuMeter } from '../Editor'
import { Extras } from './deliver/Extras'
import { D, fit, fresh, jobsOf, partOf, sizeOf, type Job } from './deliver/jobs'
import { MiniTimeline } from './deliver/MiniTimeline'
import { doQueue, queueNow, useQueue } from './deliver/queue'
import { RenderQueue } from './deliver/RenderQueue'
import { RenderSettings, type Own } from './deliver/RenderSettings'
import DeliverPhone from './DeliverPhone'
import type { Host } from './host'
import { tr } from './menu/i18n'
import { Parts } from './Pages'
import { setView } from './view'

/** The Deliver page: what to make on the left, how it will look in the middle, what is being made on the right. */
export default function DeliverPage({ h }: { h: Host }) {
  const q = useQueue(h.mob ? '' : h.pid)
  if (h.mob || q.old) return <DeliverPhone h={h} />
  return <Page h={h} />
}
function Page({ h }: { h: Host }) {
  const { p, pid } = h, saved = p.dlv as { cur?: Partial<Job>; own?: Own[] } | undefined, q = useQueue(pid)
  const [j, setJ] = useState<Job>(() => fit({ ...fresh(p), ...(saved?.cur || {}) })), [tab, setTab] = useState<'video' | 'audio' | 'file'>('video'), [ed, setEd] = useState(''), before = useRef<Job | null>(null), now = useRef(j); now.current = j
  const own = saved?.own || [], n = q.l.findIndex((x) => x.id === ed), late = useRef<any>(0), keep = (c: Job, o = own) => { h.setP((x: any) => ({ ...x, dlv: { cur: c, own: o } })); clearTimeout(late.current); late.current = setTimeout(() => { late.current = 0; h.saveNow().catch(() => {}) }, 700) }
  const save = useRef(h.saveNow); save.current = h.saveNow; useEffect(() => () => { if (late.current) { clearTimeout(late.current); save.current().catch(() => {}) } }, [])
  const replace = (c: Job) => { setJ(c); if (!ed) keep(c) }, set = (c: Partial<Job>) => replace(fit({ ...now.current, ...c }))
  const leave = () => { setEd(''); if (before.current) { setJ(before.current); if (!before.current.on) setTab('audio'); before.current = null } }
  useEffect(() => { if (ed && n < 0 && q.got) leave() }, [ed, n, q.got])
  // the viewer shows the shape of the file, and the meters belong to the Audio tab
  const [w, k] = sizeOf(p, j), scale = j.scale; useEffect(() => { setView({ out: j.on ? { w, h: k, scale } : null }); return () => setView({ out: null }) }, [w, k, scale, j.on])
  // while a job renders, the viewer goes along with it, until the owner moves the playhead
  const run = q.l.find((x) => x.st === 'running'), last = useRef<{ id: string; t: number; off: boolean; home: number }>({ id: '', t: 0, off: false, home: 0 })
  useEffect(() => {
    if (!run || !run.frame || !run.s.on || h.playing) return
    const t = Math.min(h.dur, (run.s.part?.[0] || 0) + run.frame / (run.fps || 30)); if (last.current.id !== run.id) last.current = { id: run.id, t: h.tRef.current, off: false, home: last.current.id && !last.current.off ? last.current.home : h.tRef.current }
    if (last.current.off || Math.abs(h.tRef.current - last.current.t) > 0.08) { last.current.off = true; return }
    h.seek(t); last.current.t = h.tRef.current = t
  }, [run?.id, run?.frame])
  useEffect(() => { const l = last.current; if (q.busy || !l.id) return; if (!l.off && Math.abs(h.tRef.current - l.t) < 0.08) h.seek(l.home); last.current = { id: '', t: 0, off: false, home: 0 } }, [q.busy])
  const add = async () => { const l = jobsOf(p, h.media, j, h.dur); await h.saveNow(); if (await doQueue(pid, 'add', { jobs: l })) toast(l.length > 1 ? `${l.length} ${tr('jobs added to the Render Queue')}` : tr('Added to the Render Queue')) }
  const done = async () => { const l = jobsOf(p, h.media, { ...j, each: false }, h.dur); await h.saveNow(); if (await doQueue(pid, 'edit', { id: ed, job: l[0] })) { toast(`${tr('Job')} ${n + 1} ${tr('updated')}`); leave() } }
  const edit = (id: string) => { if (ed === id) return leave(); const x = queueNow().l.find((y) => y.id === id); if (!x) return; if (!before.current) before.current = j; setEd(id); const r = { ...fresh(p), ...x.s, ...x.raw, dir: x.s.dir || '', part: undefined } as Job; const [a, b] = x.s.part || [0, h.dur], full = a < 0.01 && b > h.dur - 0.05
    setJ(fit({ ...r, aim: r.norm || r.aim, whole: full })); if (!full) h.setP((y: any) => ({ ...y, io: [a, b] })); if (!r.on) setTab('audio') }
  const { G, C } = h.slots, [a, b] = partOf(p, j, h.dur)
  return <><Parts h={h} names={['Settings', 'Queue', '']} left={<RenderSettings h={h} j={j} set={set} replace={replace} tab={tab} setTab={setTab} own={own} setOwn={(o) => keep(now.current, o)} editing={ed ? { n: n + 1, done: () => void done(), stop: leave } : null} add={() => void add()} extra={<Extras h={h} j={j} set={set} />} />}
    right={<RenderQueue h={h} editing={ed} edit={(x) => edit(x.id)} />} />
    {G && createPortal(<div className="dv-line2" data-on={!!run || undefined} aria-hidden><i style={{ transform: `scaleX(${run ? (run.pct || 0) / 100 : 0})` }} /></div>, G)}
    {C && createPortal(<>{tab === 'audio' && <VuMeter on={h.playing} flat />}<MiniTimeline h={h} j={j} set={set} /></>, C)}
    <span hidden data-range={`${a},${b}`} data-preset={D.presets.find((x) => x.id === j.pre)?.name || ''} /></>
}
