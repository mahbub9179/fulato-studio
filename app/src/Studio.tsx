import { ask } from './ConfirmDialog'
import { HomeButton, BackTo } from './HomeButton'
import { AnimatePresence, motion } from 'framer-motion'
import {
  AudioLines, Captions, Clapperboard, Columns2, Crop, Film, FolderOpen, LayoutGrid, List, Activity, Plus,
  Scissors, Search, Trash2, Wand2, XCircle, Folder, MoreHorizontal, Pencil, FolderInput, RotateCcw, ArrowDownUp, HardDrive, Lock,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api, getSession, isStandaloneConn, mediaUrl, post, toast, useStore, videoUrl, type VideoJob } from './api'
import { later } from './later'
import type { StudioTemplate } from './edit/library'
import { Scan, Wave, Working } from './Working'
import { loadPrefs, pref } from './studio/menu/prefs'
import { EDITION } from './edition'
import { AiBar, onLive } from './studio/together'

type Proj = { id: string; name: string; duration: number; updated: number; created?: number; thumb?: string; clips?: number; w?: number; h?: number; folder?: string; trashed?: number; locked?: boolean }
// The editor is loaded in a quiet moment after the start page, or at once when a project is opened.
const editor = () => import('./Editor')
const Editor = later<React.ComponentProps<typeof import('./Editor').default>>(editor, 'default', <div className="ca-wait" role="status">Opening the project…</div>)
const TemplateArt = later<{ t: StudioTemplate; h: number }>(() => import('./edit/library'), 'TemplateArt')
const err = (e: any) => toast(String(e?.message || e), false)
const secs = (n?: number) => (n ? `${Math.floor(n / 60)}:${String(Math.round(n % 60)).padStart(2, '0')}` : '0:00')
const STEP = (s: string) => (s.startsWith('[1/3]') ? 1 : s.startsWith('[2/3]') ? 2 : s.startsWith('[3/3]') ? 3 : 0)
const PCT = (s: string) => { const m = /(\d{1,3})\s*%/.exec(s || ''); return m ? +m[1] : -1 }
const clean = (s: string) => (s || '').replace(/^\[\d\/3\]\s*/, '')
const ago = (t?: number) => {
  if (!t) return ''
  const d = Date.now() / 1000 - t
  return d < 60 ? 'just now' : d < 3600 ? `${Math.floor(d / 60)} min ago` : d < 86400 ? `${Math.floor(d / 3600)} h ago` : `${Math.floor(d / 86400)} d ago`
}
const ratio = (w?: number, h?: number) => (!w || !h ? '' : w === h ? '1:1' : w > h ? '16:9' : w * 5 === h * 4 ? '4:5' : '9:16')
const SHAPES: [string, string][] = [
  ['9:16', 'Reels, Shorts'], ['16:9', 'YouTube'],
  ['1:1', 'Square'], ['4:5', 'Portrait'],
]
const QUICK: [string, string, string, React.ReactNode, 'smart'][] = [
  ['Auto captions', 'Any language', 'Listens to the speech and writes timed captions', <Captions size={18} key="a" />, 'smart'],
  ['Clean voice', 'Remove noise', 'Removes hum, hiss and background noise', <AudioLines size={18} key="b" />, 'smart'],
  ['Auto reframe', 'Change the shape', 'Keeps the subject in the picture in any shape', <Crop size={18} key="c" />, 'smart'],
  ['Cut to the beat', 'Music sync', 'Moves every cut onto the beat of your music', <Activity size={18} key="d" />, 'smart'],
]
type View = 'home' | 'projects' | 'ai' | 'trash' | 'storage' | (string & {})

/** Upload one file to the editor's media library on the PC. */
async function uploadMedia(f: File, onPct?: (n: number) => void): Promise<{ id: string; w: number; h: number }> {
  const conn = useStore.getState().conn
  if (!conn) throw new Error('Not connected to Fulato Studio on the PC.')
  if (isStandaloneConn(conn)) return (await (await import('./phoneStudioApi')).upload(f, f.name)).media
  const r: any = await new Promise((ok, no) => {
    const x = new XMLHttpRequest()
    x.open('POST', conn.base + '/api/video/studio/upload')
    x.setRequestHeader('X-Token', conn.token); x.setRequestHeader('X-Session', getSession())
    x.setRequestHeader('X-Filename', encodeURIComponent(f.name)); x.setRequestHeader('Content-Type', 'application/octet-stream')
    x.upload.onprogress = (e) => e.lengthComputable && onPct?.((e.loaded / e.total) * 100)
    x.onload = () => { try { const j = JSON.parse(x.responseText); x.status < 300 ? ok(j) : no(new Error(j.error || 'Upload failed')) } catch { no(new Error('Upload failed')) } }
    x.onerror = () => no(new Error('Upload failed'))
    x.send(f)
  })
  return r.media
}

/** Video Studio home: start a manual edit (timeline editor). Automatic editing is switched off for now. */
export default function Studio({ onClose }: { onClose: () => void }) {
  const live = useStore((s) => s.video)
  const phone = isStandaloneConn(useStore((s) => s.conn))
  const [jobs, setJobs] = useState<VideoJob[]>([])
  const [open, setOpen] = useState('')
  const [editing, setEditing] = useState('')
  const [startTab, setStartTab] = useState<'media' | 'smart'>('media')
  const [projects, setProjects] = useState<Proj[]>([])
  const [view, setView] = useState<View>('home')
  const [q, setQ] = useState('')
  const [up, setUp] = useState<{ name: string; pct: number } | null>(null)
  const [tpls, setTpls] = useState<StudioTemplate[]>([])
  const pick = useRef<HTMLInputElement>(null)
  const pickFor = useRef<'media' | 'smart'>('media')
  const [listed, setListed] = useState(false), again = useRef(0)
  const loadProjects = (): Promise<Proj[]> => api('/api/video/studio/projects').then((r) => { setProjects(r.projects); setListed(true); again.current = 0; return r.projects as Proj[] })
    .catch(() => { if (again.current++ < 5) setTimeout(loadProjects, 1500 * again.current); else setListed(true); return [] as Proj[] })
  useEffect(() => { if (editing) try { localStorage.setItem('nle.last', editing) } catch { /* not remembered */ } }, [editing])
  const newProject = (body: Record<string, any>, tab: 'media' | 'smart' = 'media') =>
    post('/api/video/studio/projects', body).then((r) => { setStartTab(tab); setEditing(r.project.id); loadProjects() }).catch(err)

  useEffect(() => {
    api('/api/video/jobs').then((r) => setJobs(r.jobs)).catch(err); loadTrash()
    void Promise.all([loadProjects(), loadPrefs()]).then(([l]) => {  // Preferences > Open the last project when the studio opens
      if (!pref('last') || !l.length) return
      const id = localStorage.getItem('nle.last'); setEditing((x) => x || (l.find((p) => p.id === id) || [...l].sort((a, b) => b.updated - a.updated)[0]).id)
    })
    api('/api/video/studio/templates').then((r) => setTpls(r.templates)).catch(() => {})
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('[data-editor]')) setOpen((o) => { if (!o) onClose(); return '' }) }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])
  useEffect(() => { let id = 0; const off = onLive((m) => { if (m.type === 'studio_new' || m.type === 'studio_edit') { clearTimeout(id); id = window.setTimeout(loadProjects, 400) } }); return () => { off(); clearTimeout(id) } }, [])
  useEffect(() => {  // Fulato Studio: a link from an AI app opens its project
    const id = EDITION.alone && new URLSearchParams(location.search).get('project'); if (id && /^[0-9a-f]{6,16}$/.test(id)) { setEditing(id); history.replaceState(null, '', location.pathname) }
    else if (EDITION.alone && (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming)?.type === 'reload') { const o = sessionStorage.getItem('fulato.open'); if (o) setEditing(o) }  // loaded again, by hand or after an update: back to the same project
  }, [])
  const opened = useRef(false)
  useEffect(() => { if (editing) { opened.current = true; sessionStorage.setItem('fulato.open', editing) } else if (opened.current) sessionStorage.removeItem('fulato.open') }, [editing])
  useEffect(() => {  // live updates from the engine
    if (live) setJobs((js) => [live, ...js.filter((j) => j.id !== live.id)].sort((a, b) => b.created - a.created))
  }, [live])
  const removeJob = async (j: VideoJob) => {
    if (!await ask({ title: `Delete the edit "${j.name}"${(j.version || 1) > 1 ? ` v${j.version}` : ''}?`, text: 'The edited video goes to the Recycle Bin. Your original video is not touched.', yes: 'Delete', danger: true })) return
    api(`/api/video/${j.id}`, { method: 'DELETE' }).then(() => { setJobs((js) => js.filter((x) => x.id !== j.id)); setOpen((o) => (o === j.id ? '' : o)); toast('Edit deleted') }).catch(err)
  }
  const [trashed, setTrashed] = useState<Proj[]>([])
  const [meta, setMeta] = useState<{ pr: Proj; what: 'name' | 'folder' } | null>(null)
  const loadTrash = () => api('/api/video/studio/projects?trash=1').then((r) => setTrashed(r.projects)).catch(() => {})
  /** Delete = to the trash, kept 30 days; Delete forever only from the trash. */
  const removeProject = (pr: Proj) => post(`/api/video/studio/projects/${pr.id}/trash`, {}).then(() => { loadProjects(); loadTrash(); toast(`"${pr.name}" is in the trash for 30 days`) }).catch(err)
  const restoreProject = (pr: Proj) => post(`/api/video/studio/projects/${pr.id}/untrash`, {}).then(() => { loadProjects(); loadTrash(); toast(`"${pr.name}" is back`) }).catch(err)
  const deleteForever = async (pr: Proj) => await ask({ title: `Delete "${pr.name}" for good?`, text: 'This cannot be undone. Your video files are not deleted.', yes: 'Delete', danger: true })
    && api(`/api/video/studio/projects/${pr.id}`, { method: 'DELETE' }).then(loadTrash).catch(err)
  const saveMeta = (pr: Proj, body: { name?: string; folder?: string }) => post(`/api/video/studio/projects/${pr.id}/meta`, body).then(() => { setMeta(null); loadProjects() }).catch(err)
  const folders = [...new Set(projects.map((p) => p.folder || '').filter(Boolean))].sort((a, b) => a.localeCompare(b))
  const cardActs = { onRename: (pr: Proj) => setMeta({ pr, what: 'name' }), onMove: (pr: Proj) => setMeta({ pr, what: 'folder' }) }
  /** Manual edit from a file: upload it, make a project with it, open the editor. */
  const startWith = async (files: File[], tab: 'media' | 'smart' = 'media') => {
    const got: { id: string; w: number; h: number }[] = []
    for (const f of files) {
      const name = files.length > 1 ? `${f.name} (${files.indexOf(f) + 1} of ${files.length})` : f.name
      setUp({ name, pct: phone ? -1 : 0 })
      try { got.push(await uploadMedia(f, (pct) => setUp({ name, pct }))) } catch (e) { err(e) }
    }
    if (got.length) {  // the project takes the shape of the first picture
      const m = got.find((x) => x.w && x.h), r = m ? m.w / m.h : 0
      await newProject({ aspect: r > 1.2 ? '16:9' : r > 0.9 ? '1:1' : '9:16', media: got.map((x) => x.id) }, tab)
    }
    setUp(null)
  }
  const job = jobs.find((j) => j.id === open)
  const s = q.trim().toLowerCase()
  const projs = projects.filter((p) => !s || p.name.toLowerCase().includes(s) || (p.folder || '').toLowerCase().includes(s))
  const edits = jobs.filter((j) => !s || (j.name || '').toLowerCase().includes(s) || (j.request || '').toLowerCase().includes(s))
  const nav: [View, string, React.ReactNode][] = [['home', 'Start', <LayoutGrid size={17} key="h" />], ['projects', 'All projects', <Folder size={17} key="p" />], ['ai', 'AI edits', <Wand2 size={17} key="a" />], ['trash', 'Trash', <Trash2 size={17} key="t" />], ['storage', 'Storage', <HardDrive size={17} key="s" />], ...EDITION.pages.map((x) => [x.key, x.label, x.icon] as [View, string, React.ReactNode])]
  useEffect(() => { const id = setTimeout(() => void editor().catch(() => {}), 1200); return () => clearTimeout(id) }, [])
  const Extra = EDITION.pages.find((x) => x.key === view)?.Page

  return (
    <motion.div className="nle fixed inset-0 z-50 flex flex-col pt-safe pb-safe" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <input ref={pick} type="file" multiple accept="video/*,image/*,audio/*" className="hidden" onChange={(e) => { startWith([...(e.target.files || [])], pickFor.current); e.target.value = '' }} />
      <header className="flex items-center gap-2 sm:gap-3 px-2 sm:px-4 h-14 sm:h-16 border-b border-[var(--nle-line)] shrink-0">
        {!EDITION.alone && <HomeButton onClick={onClose} />}
        {job && <BackTo onClick={() => setOpen('')} label="Studio" />}
        <div className="flex items-center gap-2.5">
          {EDITION.alone ? <img src="./logo.svg" alt="" className="w-9 h-9 -my-1" /> : <Clapperboard size={20} className="text-[var(--nle-acc-hi)] hidden sm:block" />}
          <span className="font-semibold text-[16px] hidden sm:inline">{EDITION.name}</span>
        </div>
        <div className="flex-1 flex justify-center px-2">
          {!job && <div className="relative w-full max-w-xl">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--nle-t3)]" />
            <input className="field !h-10 !pl-10 !rounded-xl" placeholder="Search projects and edits…" value={q} onChange={(e) => { setQ(e.target.value); if (e.target.value && view === 'home') setView('projects') }} aria-label="Search projects" />
          </div>}
        </div>
        <div className="w-24 hidden sm:block" />
      </header>

      <div className="flex-1 min-h-0 flex">
        <aside className="hidden lg:flex w-[260px] shrink-0 border-r border-[var(--nle-line)] flex-col p-5 gap-2">
          <button className="btn !h-11 !rounded-xl text-[14px] justify-center mb-3" onClick={() => newProject({ aspect: '9:16' })}><Plus size={17} />New project</button>
          {nav.map(([k, l, ic]) => (
            <button key={k} onClick={() => { setOpen(''); setView(k) }} aria-current={!job && view === k ? 'page' : undefined}
              className={`h-11 px-3.5 rounded-xl flex items-center gap-3 text-[14px] transition ${!job && view === k ? 'bg-[rgba(242,169,59,.16)] text-[var(--nle-acc-hi)]' : 'text-[var(--nle-t2)] hover:bg-[var(--nle-card)] hover:text-white'}`}>
              {ic}{l}{k === 'ai' && jobs.length > 0 && <span className="ml-auto text-[11px] opacity-70">{jobs.length}</span>}{k === 'projects' && projects.length > 0 && <span className="ml-auto text-[11px] opacity-70">{projects.length}</span>}{k === 'trash' && trashed.length > 0 && <span className="ml-auto text-[11px] opacity-70">{trashed.length}</span>}
            </button>))}
        </aside>

        <main className="flex-1 min-w-0 overflow-y-auto scroll-thin">
          <AnimatePresence mode="wait">
            {job ? (
              <motion.div key="job" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="p-4 sm:p-8">
                <JobView job={job} onHand={() => newProject({ job: job.id })} onDelete={() => removeJob(job)} />
              </motion.div>
            ) : view === 'home' ? (
              <motion.div key="home" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="p-4 sm:p-8 space-y-7 sm:space-y-9 max-w-[1500px] mx-auto">
                <div className={`grid gap-4 sm:gap-6 ${projs.length ? 'lg:grid-cols-2' : ''}`}>
                  <StartPanel up={up} phone={phone} onPick={() => { pickFor.current = 'media'; pick.current?.click() }} onDrop={(f) => startWith(f)} onShape={(k) => newProject({ aspect: k })} />
                  {projs[0] && <Continue pr={projs[0]} onOpen={() => { setStartTab('media'); setEditing(projs[0].id) }} />}
                </div>
                {(projs.length > 1 || edits.length > 0) && <Recent projects={projs.slice(1, 13)} jobs={edits} onOpenProject={(id) => { setStartTab('media'); setEditing(id) }} onDeleteProject={removeProject} onOpenJob={setOpen} onDeleteJob={removeJob} acts={cardActs} />}
                {tpls.length > 0 && <Templates list={tpls} onPick={(t) => newProject({ template: t.id })} />}
                {!phone && <section>
                  <h2 className="text-[16px] font-semibold mb-3">Smart tools</h2>
                  <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">{QUICK.map(([t, sub, note, ic, tab]) => (
                    <button key={t} onClick={() => { pickFor.current = tab; pick.current?.click() }} disabled={!!up}
                      className="text-left rounded-xl bg-[var(--nle-panel)] border border-[var(--nle-line)] hover:border-[color:#3a3f55] hover:bg-[color:#181b25] p-5 transition disabled:opacity-50">
                      <div className="flex items-start gap-3">
                        <div className="w-10 h-10 rounded-lg grid place-items-center bg-[var(--nle-card)] border border-[var(--nle-line)] text-[var(--nle-t2)] shrink-0">{ic}</div>
                        <div className="min-w-0"><div className="text-[14px] font-semibold">{t}</div><div className="text-[12px] text-[var(--nle-t3)]">{sub}</div></div>
                      </div>
                      <div className="text-[13px] text-[var(--nle-t2)] mt-3">{note}</div>
                    </button>))}</div>
                  <div className="text-[11px] text-[var(--nle-t3)] mt-2">Pick a video; it opens in the editor with Smart Tools ready.</div>
                </section>}
              </motion.div>
            ) : (
              <motion.div key={view} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="p-4 sm:p-8 max-w-[1500px] mx-auto">
                {Extra ? <Extra /> : view === 'storage' ? <StorageView projects={[...projects, ...trashed]} phone={phone} />
                  : view === 'trash' ? <TrashView list={trashed.filter((p) => !s || p.name.toLowerCase().includes(s))} onRestore={restoreProject} onForever={deleteForever} />
                  : view === 'projects' ? <ProjectsView loading={!listed} projects={projs} folders={folders} onOpen={(id) => { setStartTab('media'); setEditing(id) }} onDelete={removeProject} acts={cardActs} onNew={() => newProject({ aspect: '9:16' })} />
                    : <Recent only="ai" projects={projs} jobs={edits} onOpenProject={(id) => { setStartTab('media'); setEditing(id) }} onDeleteProject={removeProject} onOpenJob={setOpen} onDeleteJob={removeJob} />}
              </motion.div>
            )}
          </AnimatePresence>
        </main>
      </div>
      {!job && <nav aria-label="Video Studio" className="lg:hidden shrink-0 grid grid-flow-col auto-cols-fr border-t border-[var(--nle-line)] bg-[var(--nle-panel)]">
        {nav.filter(([k]) => k !== 'ai' || jobs.length > 0).map(([k, l, ic]) => (
          <button key={k} onClick={() => setView(k)} aria-current={view === k ? 'page' : undefined}
            className={`h-14 flex flex-col items-center justify-center gap-1 text-[12px] ${view === k ? 'text-white [&_svg]:text-[var(--nle-acc-hi)] font-semibold' : 'text-[var(--nle-t2)]'}`}>{ic}{k === 'projects' ? 'Projects' : l}</button>))}
      </nav>}
      {meta && <MetaDialog pr={meta.pr} what={meta.what} folders={folders} onSave={(b) => saveMeta(meta.pr, b)} onClose={() => setMeta(null)} />}
      {editing && <div data-editor><Editor key={editing} pid={editing} startTab={startTab} onOpen={setEditing} onClose={() => { setEditing(''); loadProjects() }} onHome={EDITION.alone ? undefined : onClose} /></div>}
      <AiBar open={editing} onOpen={(id) => { setStartTab('media'); setEditing(id) }} />
    </motion.div>
  )
}

/** Start from a template: project starters by kind, each drawn with its real styles; one click opens it ready to edit. */
function Templates({ list, onPick }: { list: StudioTemplate[]; onPick: (t: StudioTemplate) => void }) {
  const cats = ['All', ...new Set(list.map((t) => t.cat))]
  const [cat, setCat] = useState('All')
  const [busy, setBusy] = useState('')
  const shown = list.filter((t) => cat === 'All' || t.cat === cat)
  return (
    <section>
      <div className="flex items-center gap-2 mb-3 overflow-x-auto no-scrollbar [&>button]:shrink-0">
        <h2 className="text-[16px] font-semibold mr-2">Templates</h2>
        {cats.map((c) => <button key={c} onClick={() => setCat(c)} className={`h-7 px-3 rounded-full text-[12px] border transition ${cat === c ? 'bg-[var(--nle-acc)] border-transparent text-white' : 'border-[var(--nle-line)] text-[var(--nle-t2)] hover:text-white'}`}>{c}</button>)}
      </div>
      <div className="flex gap-4 overflow-x-auto scroll-thin pb-2">{shown.map((t) => (
        <button key={t.id} disabled={!!busy} onClick={() => { setBusy(t.id); onPick(t); setTimeout(() => setBusy(''), 4000) }} title={`Open “${t.name}” as a new project (${t.aspect}, ${t.dur} s); every text can be changed`}
          className="group shrink-0 text-left rounded-xl p-2 bg-[var(--nle-panel)] border border-[var(--nle-line)] hover:border-[var(--nle-acc-hi)] transition disabled:opacity-60">
          <span className="block relative transition group-hover:scale-[1.02]"><TemplateArt t={t} h={170} />
            {busy === t.id && <span className="absolute inset-0 grid place-items-center bg-black/50 rounded-lg text-[12px]">Opening…</span>}</span>
          <span className="flex items-center gap-2 mt-2 px-0.5"><span className="text-[13px] font-medium truncate flex-1">{t.name}</span><span className="text-[11px] text-[var(--nle-t3)]">{t.aspect}</span></span>
        </button>))}</div>
    </section>
  )
}

/** A frame drawn in its true shape, so 9:16 and 16:9 are told apart at a glance. */
function Frame({ shape }: { shape: string }) {
  const [w, h] = shape.split(':').map(Number), k = 34 / Math.max(w, h)
  return <span className="grid place-items-center h-9"><span className="block rounded-[3px] border-2 border-current" style={{ width: w * k, height: h * k }} /></span>
}
/** Start: choose files (they open in the editor), or an empty project in one of four shapes. */
function StartPanel({ up, phone, onPick, onDrop, onShape }: { up: { name: string; pct: number } | null; phone: boolean; onPick: () => void; onDrop: (f: File[]) => void; onShape: (s: string) => void }) {
  const [drag, setDrag] = useState(false)
  return (
    <section onDragOver={(e) => { e.preventDefault(); setDrag(true) }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false) }}
      onDrop={(e) => { e.preventDefault(); setDrag(false); const f = [...e.dataTransfer.files]; if (f.length && !up) onDrop(f) }}
      className={`rounded-2xl border bg-[var(--nle-panel)] p-4 sm:p-6 flex flex-col transition-colors ${drag ? 'border-[var(--nle-acc-hi)]' : 'border-[var(--nle-line)]'}`}>
      <h1 className="text-[22px] sm:text-[26px] font-semibold leading-tight text-balance">New video</h1>
      {up ? <div className="mt-4"><Working compact title={`Adding ${up.name}`} step={phone ? 'Copying it into the editor on this phone' : 'Sending it to the editor on this PC'} pct={up.pct < 0 ? undefined : up.pct} /></div> : <>
        <button onClick={onPick} className="mt-4 w-full min-h-[64px] rounded-xl bg-[var(--nle-acc)] hover:bg-[var(--nle-acc-hi)] active:scale-[.99] transition text-[#1c1304] flex items-center gap-3.5 px-4 text-left">
          <Plus size={24} className="shrink-0" />
          <span className="min-w-0"><span className="block text-[16px] font-semibold">Choose videos or photos</span>
            <span className="block text-[13px] text-[#1c1304]/80">{drag ? 'Let go to add them' : phone ? 'They stay on this phone' : 'Or drop them here'}</span></span>
        </button>
        <div className="mt-5 text-[13px] text-[var(--nle-t2)]">Start empty</div>
        <div className="mt-2 grid grid-cols-4 gap-2 sm:gap-3">{SHAPES.map(([k, l]) => (
          <button key={k} onClick={() => onShape(k)} aria-label={`Empty ${k} project, ${l}`}
            className="rounded-xl bg-[var(--nle-card)] border border-transparent hover:border-[var(--nle-acc-hi)] active:scale-[.98] transition pt-3 pb-2.5 flex flex-col items-center gap-1.5 text-[var(--nle-t2)] hover:text-white">
            <Frame shape={k} /><span className="text-[14px] font-semibold text-[var(--nle-t1)] tabular-nums">{k}</span><span className="text-[12px] leading-tight text-center">{l}</span>
          </button>))}</div>
      </>}
    </section>
  )
}
/** The project worked on last, one tap from going on with it. */
function Continue({ pr, onOpen }: { pr: Proj; onOpen: () => void }) {
  return (
    <button onClick={onOpen} className="group relative w-full rounded-2xl overflow-hidden bg-black border border-[var(--nle-line)] text-left min-h-[210px] sm:min-h-[280px] flex flex-col justify-end active:scale-[.995] transition">
      {pr.thumb ? <img src={mediaUrl(`/api/video/studio/media/${pr.thumb}/thumb`)} alt="" onError={(e) => { e.currentTarget.style.visibility = 'hidden' }} className="absolute inset-0 w-full h-full object-cover opacity-90 group-hover:opacity-100 transition-opacity" />
        : <span className="absolute inset-0 grid place-items-center pb-16 text-[var(--nle-t3)]"><Frame shape={ratio(pr.w, pr.h) || '9:16'} /></span>}
      <span className="relative flex items-center gap-3 p-4 bg-[color:rgba(12,13,17,.86)]">
        <span className="min-w-0 flex-1"><span className="block text-[16px] font-semibold truncate">{pr.name}</span>
          <span className="block text-[13px] text-[var(--nle-t2)] truncate">{secs(pr.duration)} · {ratio(pr.w, pr.h)} · edited {ago(pr.updated)}</span></span>
        <span className="h-10 px-4 rounded-lg bg-white text-black text-[14px] font-semibold grid place-items-center shrink-0">Continue</span>
      </span>
    </button>
  )
}

type CardActs = { onRename: (p: Proj) => void; onMove: (p: Proj) => void }
function Recent({ projects, jobs, onOpenProject, onDeleteProject, onOpenJob, onDeleteJob, only, onNew, acts }: {
  projects: Proj[]; jobs: VideoJob[]; onOpenProject: (id: string) => void; onDeleteProject: (p: Proj) => void; acts?: CardActs
  onOpenJob: (id: string) => void; onDeleteJob: (j: VideoJob) => void; only?: 'timeline' | 'ai'; onNew?: () => void
}) {
  const [f, setF] = useState<'all' | 'timeline' | 'ai'>(only || 'all')
  const [grid, setGrid] = useState(true)
  useEffect(() => { if (only) setF(only) }, [only])
  const items = [
    ...(f !== 'ai' ? projects.map((p) => ({ k: 'p' + p.id, t: p.updated, el: <ProjectCard key={'p' + p.id} pr={p} list={!grid} acts={acts} onOpen={() => onOpenProject(p.id)} onDelete={() => onDeleteProject(p)} /> })) : []),
    ...(f !== 'timeline' ? jobs.map((j) => ({ k: 'j' + j.id, t: j.finished || j.created, el: <JobCard key={'j' + j.id} j={j} list={!grid} onOpen={() => onOpenJob(j.id)} onDelete={() => onDeleteJob(j)} /> })) : []),
  ].sort((a, b) => (b.t || 0) - (a.t || 0))
  return (
    <section>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <h2 className="text-[16px] font-semibold mr-2">{only === 'ai' ? 'AI edits' : only === 'timeline' ? 'All projects' : 'Recent projects'}</h2>
        {!only && jobs.length > 0 && ([['all', 'All'], ['timeline', 'Timeline edits'], ['ai', 'AI edits']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setF(k)} className={`h-8 px-3.5 rounded-full text-[13px] border transition ${f === k ? 'bg-[var(--nle-acc)] border-transparent text-white' : 'border-[var(--nle-line)] text-[var(--nle-t2)] hover:text-white'}`}>{l}</button>))}
        <div className="flex-1" />
        {onNew && <button className="btn !h-8 text-[13px]" onClick={onNew}><Plus size={15} />New project</button>}
        <div className="flex rounded-lg border border-[var(--nle-line)] p-0.5">
          <button className="nle-icon" aria-pressed={grid} title="Grid" onClick={() => setGrid(true)}><LayoutGrid size={15} /></button>
          <button className="nle-icon" aria-pressed={!grid} title="List" onClick={() => setGrid(false)}><List size={15} /></button>
        </div>
      </div>
      {!items.length ? <div className="rounded-xl border border-dashed border-[var(--nle-line)] p-10 text-center text-[13px] text-[var(--nle-t3)]">
        {f === 'ai' ? 'No AI edits yet.' : 'No projects yet. Drop a video above or start a blank project.'}</div>
        : <div className={grid ? 'grid grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-3 sm:gap-5' : 'grid gap-2'}>{items.map((x) => x.el)}</div>}
    </section>
  )
}

// ── cards ────────────────────────────────────────────────────────────────────
/** A card's menu: rename, move to a folder, move to the trash. */
function CardMenu({ pr, acts, onDelete, className }: { pr: Proj; acts?: CardActs; onDelete: () => void; className: string }) {
  const [open, setOpen] = useState(false)
  const item = 'w-full flex items-center gap-2 px-3 py-2 rounded-lg text-left text-[13px] hover:bg-white/5'
  return <div className={className} onMouseLeave={() => setOpen(false)}>
    <button className="p-1.5 rounded-lg bg-black/70 text-slate-300 hover:text-white" title="More" aria-expanded={open} onClick={(e) => { e.stopPropagation(); setOpen((o) => !o) }}><MoreHorizontal size={14} /></button>
    {open && <div className="absolute right-0 top-8 z-20 w-48 rounded-xl bg-[color:#1c1f2a] ring-1 ring-[#262a38] p-1 shadow-2xl">
      {acts && <button className={item} onClick={() => { setOpen(false); acts.onRename(pr) }}><Pencil size={14} />Rename</button>}
      {acts && <button className={item} onClick={() => { setOpen(false); acts.onMove(pr) }}><FolderInput size={14} />Move to folder</button>}
      <button className={item + ' text-rose-300'} onClick={() => { setOpen(false); onDelete() }}><Trash2 size={14} />Move to trash</button>
    </div>}
  </div>
}

/** All projects: folders, sort and the cards. */
const SORTS: [string, string, (a: Proj, b: Proj) => number][] = [
  ['edited', 'Last edited', (a, b) => (b.updated || 0) - (a.updated || 0)], ['name', 'Name A to Z', (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })],
  ['new', 'Newest first', (a, b) => (b.created || 0) - (a.created || 0)], ['old', 'Oldest first', (a, b) => (a.created || 0) - (b.created || 0)],
  ['long', 'Longest first', (a, b) => (b.duration || 0) - (a.duration || 0)],
]
function ProjectsView({ loading, projects, folders, onOpen, onDelete, acts, onNew }: {
  loading?: boolean; projects: Proj[]; folders: string[]; onOpen: (id: string) => void; onDelete: (p: Proj) => void; acts: CardActs; onNew: () => void
}) {
  const [folder, setFolder] = useState<string | null>(null)  // null = all, '' = not in a folder
  const [sort, setSort] = useState(() => localStorage.getItem('studio.sort') || 'edited')
  const [grid, setGrid] = useState(true)
  useEffect(() => { if (folder && !folders.includes(folder)) setFolder(null) }, [folders.join('|')])
  const by = (SORTS.find(([k]) => k === sort) || SORTS[0])[2]
  const list = projects.filter((p) => folder === null || (p.folder || '') === folder).sort(by)
  const chip = (on: boolean) => `h-8 px-3.5 rounded-full text-[13px] border transition inline-flex items-center gap-1.5 ${on ? 'bg-[var(--nle-acc)] border-transparent text-white' : 'border-[var(--nle-line)] text-[var(--nle-t2)] hover:text-white'}`
  return (
    <section>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <h2 className="text-[20px] font-semibold mr-2">All projects</h2>
        <div className="flex-1" />
        <label className="flex items-center gap-1.5 text-[13px] text-[var(--nle-t2)]"><ArrowDownUp size={14} />
          <select className="field !h-8 !py-0 !text-[13px] !w-auto" value={sort} onChange={(e) => { setSort(e.target.value); localStorage.setItem('studio.sort', e.target.value) }} aria-label="Sort projects">
            {SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <button className="btn !h-8 text-[13px]" onClick={onNew}><Plus size={15} />New project</button>
        <div className="flex rounded-lg border border-[var(--nle-line)] p-0.5">
          <button className="nle-icon" aria-pressed={grid} title="Grid" onClick={() => setGrid(true)}><LayoutGrid size={15} /></button>
          <button className="nle-icon" aria-pressed={!grid} title="List" onClick={() => setGrid(false)}><List size={15} /></button>
        </div>
      </div>
      {folders.length > 0 && <div className="flex flex-wrap gap-2 mb-4">
        <button className={chip(folder === null)} onClick={() => setFolder(null)}>All</button>
        {folders.map((f) => <button key={f} className={chip(folder === f)} onClick={() => setFolder(f)}><Folder size={13} />{f}
          <span className="opacity-60 text-[11px]">{projects.filter((p) => p.folder === f).length}</span></button>)}
        <button className={chip(folder === '')} onClick={() => setFolder('')}>Not in a folder</button>
      </div>}
      {!list.length ? <div className="rounded-xl border border-dashed border-[var(--nle-line)] p-10 text-center text-[13px] text-[var(--nle-t3)]">{loading ? 'Loading your projects…' : 'No projects here.'}</div>
        : <div className={grid ? 'grid grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-3 sm:gap-5' : 'grid gap-2'}>{list.map((p) => (
          <ProjectCard key={p.id} pr={p} list={!grid} acts={acts} onOpen={() => onOpen(p.id)} onDelete={() => onDelete(p)} />))}</div>}
    </section>
  )
}

/** Storage: what each project takes on this PC, and clearing files the editor makes again when needed. */
type Use = { edit: number; cache: number; made: number; originals: number; export: number }
const bytes = (n: number) => (n < 1e3 ? `${n} B` : n < 1e6 ? `${(n / 1e3).toFixed(0)} KB` : n < 1e9 ? `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB` : `${(n / 1e9).toFixed(2)} GB`)
function StorageView({ projects, phone }: { projects: Proj[]; phone: boolean }) {
  const [d, setD] = useState<{ projects: Record<string, Use>; cache: number; proxies: number } | null>(null)
  const [prox, setProx] = useState(false)
  const [busy, setBusy] = useState('')
  const load = () => api('/api/video/studio/storage').then(setD).catch(err)
  useEffect(() => { load() }, [])
  const clear = async (pid = '') => {
    setBusy(pid || 'all')
    try { const r = await post('/api/video/studio/storage/clear', { project: pid, proxies: !pid && prox }); toast(`${bytes(r.freed)} freed`); await load() } catch (e) { err(e) } finally { setBusy('') }
  }
  const rows = projects.map((p) => ({ p, u: d?.projects[p.id] })).filter((r) => r.u).sort((a, b) => tot(b.u!) - tot(a.u!))
  function tot(u: Use) { return u.edit + u.cache + u.made }
  const sum = (k: keyof Use) => rows.reduce((n, r) => n + (r.u?.[k] || 0), 0)
  const tile = (label: string, n: number, note: string) => <div className="rounded-xl bg-[var(--nle-panel)] border border-[var(--nle-line)] p-4">
    <div className="text-[12px] text-[var(--nle-t3)]">{label}</div><div className="text-[22px] font-semibold mt-0.5">{bytes(n)}</div><div className="text-[12px] text-[var(--nle-t3)] mt-1">{note}</div></div>
  return (
    <section>
      <h2 className="text-[20px] font-semibold">Storage</h2>
      <div className="text-[13px] text-[var(--nle-t3)] mb-4">What your projects take on {phone ? 'this phone' : 'this PC'}. {phone ? 'Clearing removes only copies that no project uses; the originals in your gallery stay.' : 'Clearing the cache never touches your own files, your edits or your exports.'}</div>
      {!d ? <div className="text-[13px] text-[var(--nle-t3)]">Counting…</div> : <>
        <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3 mb-4">
          {phone ? tile('Files no project uses', d.cache, 'Videos and photos you added that no project (or earlier version) needs') : tile('Cache', d.cache, 'Previews, sound copies, thumbnails: made again when needed')}
          {phone && tile('Your videos and photos', sum('originals'), 'The copies your projects use')}
          {tile('Made by the editor', sum('made'), 'Reversed, frozen and nested clips your projects use')}
          {tile('Edits and history', sum('edit'), 'The projects themselves and their earlier versions')}
          {!phone && tile('Editing proxies', d.proxies, 'Small copies of big videos for smooth playback')}
        </div>
        <div className="flex flex-wrap items-center gap-3 mb-5">
          <button className="btn btn-primary !h-9 text-[13px]" disabled={!!busy || (!d.cache && !(prox && d.proxies))} onClick={() => clear()}><Trash2 size={14} />{busy === 'all' ? 'Clearing…' : phone ? 'Remove unused files' : 'Clear all cache'}</button>
          {!phone && <label className="flex items-center gap-2 text-[13px] text-[var(--nle-t2)]"><input type="checkbox" checked={prox} onChange={(e) => setProx(e.target.checked)} />Also remove editing proxies (made again when a big video is opened)</label>}
        </div>
        <div className="grid gap-1.5">{rows.map(({ p, u }) => (
          <div key={p.id} className="flex items-center gap-3 px-3 py-2 rounded-xl bg-[var(--nle-panel)] border border-[var(--nle-line)]">
            <div className="min-w-0 flex-1"><div className="text-[14px] truncate" title={p.name}>{p.name}{p.trashed ? <span className="ml-2 text-[11px] text-amber-300/80">in the trash</span> : null}</div>
              <div className="text-[12px] text-[var(--nle-t3)]">{!phone && `cache ${bytes(u!.cache)} · `}made {bytes(u!.made)} · edit {bytes(u!.edit)} · uses {bytes(u!.originals)} of your files{u!.export ? ` · export ${bytes(u!.export)}` : ''}</div></div>
            <div className="text-[14px] font-medium tabular-nums w-20 text-right">{bytes(tot(u!))}</div>
            {!phone && <button className="btn !h-8 text-[12px]" disabled={!u!.cache || !!busy} onClick={() => clear(p.id)}>{busy === p.id ? 'Clearing…' : 'Clear cache'}</button>}
          </div>))}</div>
      </>}
    </section>
  )
}

/** The trash: projects kept 30 days; bring one back or delete it for good. */
function TrashView({ list, onRestore, onForever }: { list: Proj[]; onRestore: (p: Proj) => void; onForever: (p: Proj) => void }) {
  const left = (p: Proj) => Math.max(0, Math.ceil(30 - (Date.now() / 1000 - (p.trashed || 0)) / 86400))
  return (
    <section>
      <h2 className="text-[20px] font-semibold">Trash</h2>
      <div className="text-[13px] text-[var(--nle-t3)] mb-4">Projects stay here for 30 days, then they are deleted. Your video files are never deleted.</div>
      {!list.length ? <div className="rounded-xl border border-dashed border-[var(--nle-line)] p-10 text-center text-[13px] text-[var(--nle-t3)]">The trash is empty.</div>
        : <div className="grid gap-2">{list.map((p) => (
          <div key={p.id} className="flex flex-wrap items-center gap-3 p-2 rounded-xl bg-[var(--nle-panel)] border border-[var(--nle-line)]">
            <div className="w-24 h-14 rounded-lg overflow-hidden bg-black shrink-0 opacity-70">{p.thumb ? <img src={mediaUrl(`/api/video/studio/media/${p.thumb}/thumb`)} alt="" onError={(e) => { e.currentTarget.style.visibility = 'hidden' }} className="w-full h-full object-cover" loading="lazy" /> : null}</div>
            <div className="min-w-0 flex-1"><div className="text-[14px] truncate" title={p.name}>{p.name}</div>
              <div className="text-[12px] text-[var(--nle-t3)]">{secs(p.duration)} · {p.clips || 0} clip{p.clips === 1 ? '' : 's'} · deleted for good in {left(p)} day{left(p) === 1 ? '' : 's'}</div></div>
            <button className="btn !h-8 text-[13px]" onClick={() => onRestore(p)}><RotateCcw size={14} />Restore</button>
            <button className="btn !h-8 text-[13px] hover:!text-rose-300" onClick={() => onForever(p)}><Trash2 size={14} />Delete forever</button>
          </div>))}</div>}
    </section>
  )
}

/** Rename a project, or move it to a folder (an existing one or a new name). */
function MetaDialog({ pr, what, folders, onSave, onClose }: { pr: Proj; what: 'name' | 'folder'; folders: string[]; onSave: (b: { name?: string; folder?: string }) => void; onClose: () => void }) {
  const [v, setV] = useState(what === 'name' ? pr.name : pr.folder || '')
  const max = what === 'name' ? 40 : 30
  const ok = what === 'folder' || v.trim().length > 0
  const go = () => ok && onSave(what === 'name' ? { name: v.trim() } : { folder: v.trim() })
  return <div className="fixed inset-0 z-[70] grid grid-cols-[minmax(0,1fr)] place-items-center bg-black/60 p-4" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
    <form className="w-[min(420px,100%)] rounded-2xl bg-[color:#171a23] ring-1 ring-[#262a38] p-5 shadow-2xl" onSubmit={(e) => { e.preventDefault(); go() }}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }}>
      <div className="text-[16px] font-semibold mb-1">{what === 'name' ? 'Rename project' : 'Move to folder'}</div>
      <div className="text-[12px] text-[var(--nle-t3)] mb-3 break-words" title={pr.name}>{what === 'name' ? `Up to ${max} letters.` : `“${pr.name}”: pick a folder or type a new name. Leave it empty for no folder.`}</div>
      <input autoFocus className="field" maxLength={max} value={v} onChange={(e) => setV(e.target.value)} list={what === 'folder' ? 'studio-folders' : undefined}
        placeholder={what === 'name' ? 'Project name' : 'Folder name'} aria-label={what === 'name' ? 'Project name' : 'Folder name'} />
      {what === 'folder' && <datalist id="studio-folders">{folders.map((f) => <option key={f} value={f} />)}</datalist>}
      {what === 'folder' && folders.length > 0 && <div className="flex flex-wrap gap-1.5 mt-2">{folders.map((f) => (
        <button type="button" key={f} className={`h-7 px-2.5 rounded-full text-[12px] border ${v === f ? 'bg-[var(--nle-acc)] border-transparent text-white' : 'border-[var(--nle-line)] text-[var(--nle-t2)]'}`} onClick={() => setV(f)}><Folder size={12} className="inline mr-1" />{f}</button>))}</div>}
      <div className="flex justify-end gap-2 mt-4">
        <button type="button" className="btn !h-9 text-[13px]" onClick={onClose}>Cancel</button>
        <button type="submit" className="btn btn-primary !h-9 text-[13px]" disabled={!ok}>{what === 'name' ? 'Rename' : v.trim() ? 'Move' : 'Take out of folder'}</button>
      </div>
    </form>
  </div>
}

function ProjectCard({ pr, onOpen, onDelete, list, acts }: { pr: Proj; onOpen: () => void; onDelete: () => void; list?: boolean; acts?: CardActs }) {
  const r = ratio(pr.w, pr.h)
  const img = pr.thumb ? <img src={mediaUrl(`/api/video/studio/media/${pr.thumb}/thumb`)} alt="" onError={(e) => { e.currentTarget.style.visibility = 'hidden' }} className="w-full h-full object-cover group-hover:scale-[1.03] transition duration-500" loading="lazy" />
    : <div className="w-full h-full grid place-items-center">{pr.locked ? <Lock size={20} className="text-[var(--nle-t3)]" /> : <Scissors size={20} className="text-[var(--nle-t3)]" />}</div>
  const meta = `${pr.w && pr.h ? `${Math.min(pr.w, pr.h)}p` : ''}${pr.w ? ' · ' : ''}${pr.clips || 0} ${pr.clips === 1 ? 'clip' : 'clips'} · Edited ${ago(pr.updated)}`
  if (list) return (
    <div className="group flex items-center gap-3 p-2 rounded-xl bg-[var(--nle-panel)] border border-[var(--nle-line)] hover:border-[color:#3a3f55]">
      <button onClick={onOpen} className="flex items-center gap-3 flex-1 min-w-0 text-left">
        <div className="w-24 h-14 rounded-lg overflow-hidden bg-black shrink-0">{img}</div>
        <div className="min-w-0"><div className="text-[14px] truncate" title={pr.name}>{pr.locked && <Lock size={12} className="inline -mt-0.5 mr-1.5" aria-label="Locked with a password" />}{pr.name}</div><div className="text-[12px] text-[var(--nle-t3)]">{secs(pr.duration)} · {r} · {pr.folder ? `${pr.folder} · ` : ''}{meta}</div></div>
      </button>
      <CardMenu pr={pr} acts={acts} onDelete={onDelete} className="relative" />
    </div>)
  return (
    <div className="group relative rounded-xl overflow-hidden bg-[var(--nle-panel)] border border-[var(--nle-line)] hover:border-[color:#3a3f55] transition">
      <button onClick={onOpen} className="w-full text-left">
        <div className="aspect-video bg-black relative overflow-hidden">
          {img}
          <span className="absolute bottom-2 left-2 text-[11px] tc text-white bg-black/70 rounded px-1.5 py-0.5">{secs(pr.duration)}</span>
          {r && <span className="absolute bottom-2 right-2 text-[11px] text-white bg-black/70 rounded px-1.5 py-0.5">{r}</span>}
        </div>
        <div className="p-3.5"><div className="text-[14px] font-medium truncate" title={pr.name}>{pr.locked && <Lock size={13} className="inline -mt-0.5 mr-1.5" aria-label="Locked with a password" />}{pr.name}</div><div className="text-[12px] text-[var(--nle-t3)] mt-0.5 truncate">{pr.folder && <><Folder size={11} className="inline -mt-0.5 mr-1" />{pr.folder} · </>}{meta}</div></div>
      </button>
      <CardMenu pr={pr} acts={acts} onDelete={onDelete} className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition" />
    </div>
  )
}

function JobCard({ j, onOpen, onDelete, list }: { j: VideoJob; onOpen: () => void; onDelete: () => void; list?: boolean }) {
  const busy = j.status === 'running' || j.status === 'queued'
  const [broken, setBroken] = useState(false)
  const sub = busy ? (j.status === 'queued' ? 'Waiting…' : clean(j.step) || 'Editing…') : `AI edit · ${j.request || ago(j.finished || j.created)}`
  const pic = (
    <>
      {broken && <div className="absolute inset-0 grid place-items-center"><Film size={20} className="text-[var(--nle-t3)]" /></div>}
      <video onError={() => setBroken(true)} src={videoUrl(j.id, j.status === 'done' ? 'file' : 'source', Math.round(j.finished || 0)) + '#t=1'} preload="metadata" muted playsInline
        className={`w-full h-full object-cover transition duration-500 group-hover:scale-[1.03] ${busy ? 'blur-[2px] brightness-50' : ''}`} />
      {busy && <><Scan /><div className="absolute inset-0 grid place-items-center"><Wave size={34} /></div></>}
      {j.status === 'error' && <div className="absolute inset-0 bg-rose-950/50 grid place-items-center text-xs text-rose-200">Failed</div>}
    </>
  )
  if (list) return (
    <div className="group flex items-center gap-3 p-2 rounded-xl bg-[var(--nle-panel)] border border-[var(--nle-line)] hover:border-[color:#3a3f55]">
      <button onClick={onOpen} className="flex items-center gap-3 flex-1 min-w-0 text-left">
        <div className="w-24 h-14 rounded-lg overflow-hidden bg-black shrink-0 relative">{pic}</div>
        <div className="min-w-0"><div className="text-[14px] truncate">{j.name}</div><div className="text-[12px] text-[var(--nle-t3)] truncate">{sub}</div></div>
      </button>
      {!busy && <button className="nle-icon hover:!text-rose-300" title="Delete this edit" onClick={onDelete}><Trash2 size={15} /></button>}
    </div>)
  return (
    <div className="group relative rounded-xl overflow-hidden bg-[var(--nle-panel)] border border-[var(--nle-line)] hover:border-[color:#3a3f55] transition">
      <button onClick={onOpen} className="w-full text-left">
        <div className="aspect-video bg-black relative overflow-hidden">
          {pic}
          {!busy && j.status === 'done' && <span className="absolute bottom-2 left-2 text-[11px] tc text-white bg-black/70 rounded px-1.5 py-0.5">{secs(j.duration_out)}</span>}
          <span className="absolute top-2 left-2 text-[11px] text-white bg-indigo-500/80 rounded px-1.5 py-0.5 flex items-center gap-1"><Wand2 size={10} />AI</span>
          {busy && <div className="absolute bottom-0 inset-x-0 h-1 bg-white/10"><div className="h-full bg-indigo-400 vs-bar transition-all" style={{ width: `${PCT(j.step) >= 0 ? PCT(j.step) : STEP(j.step) * 30}%` }} /></div>}
        </div>
        <div className="p-3.5"><div className="text-[14px] font-medium truncate">{j.name}{(j.version || 1) > 1 && <span className="text-[var(--nle-t3)]"> · v{j.version}</span>}</div><div className="text-[12px] text-[var(--nle-t3)] mt-0.5 truncate">{sub}</div></div>
      </button>
      {!busy && <button className="absolute top-2 right-2 p-1.5 rounded-lg bg-black/70 text-slate-300 hover:text-rose-300 opacity-0 group-hover:opacity-100 focus:opacity-100 transition" title="Delete this edit" onClick={onDelete}><Trash2 size={13} /></button>}
    </div>
  )
}

// ── one edit ─────────────────────────────────────────────────────────────────
function JobView({ job, onHand, onDelete }: { job: VideoJob; onHand: () => void; onDelete: () => void }) {
  const [view, setView] = useState<'after' | 'before' | 'both'>('after')
  const busy = job.status === 'running' || job.status === 'queued'
  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <div className="text-xl font-semibold text-white truncate">{job.name}</div>
          <div className="text-xs text-slate-500 mt-0.5">
            {job.request ? `“${job.request}”` : 'Automatic edit'} · v{job.version || 1}{job.status === 'done' && ` · ${secs(job.duration_in)} → ${secs(job.duration_out)}`}
          </div>
        </div>
        {job.status === 'done' && <>
          <Seg v={view} set={setView} />
          <button className="h-9 px-3.5 rounded-xl text-sm flex items-center gap-1.5 bg-white text-black hover:bg-slate-200" onClick={onHand}><Scissors size={15} />Open in timeline</button>
          <button className="hud-btn" title="Show the file in its folder" onClick={() => post(`/api/video/${job.id}/open`, {}).catch(err)}><FolderOpen size={15} /></button>
        </>}
        {!busy && <button className="hud-btn text-rose-300" title="Delete this edit" onClick={onDelete}><Trash2 size={15} /></button>}
        {busy && <button className="hud-btn" onClick={() => post(`/api/video/${job.id}/cancel`, {}).catch(err)}><XCircle size={15} />Stop</button>}
      </div>
      {job.status === 'done' ? <Player job={job} view={view} />
        : busy ? <Making job={job} />
          : <div className="rounded-2xl border border-rose-400/25 bg-rose-500/[.06] p-6">
            <div className="text-rose-200 font-medium">{job.status === 'cancelled' ? 'Stopped' : 'This edit did not finish'}</div>
            <div className="text-sm text-slate-400 mt-1 break-words">{job.error || 'It was stopped before the end.'}</div>
          </div>}
    </div>
  )
}

function Making({ job }: { job: VideoJob }) {
  const n = STEP(job.step || ''), pct = PCT(job.step || '')
  return (
    <div className="space-y-4">
      <div className="relative aspect-video max-h-[52vh] mx-auto rounded-2xl overflow-hidden ring-1 ring-[color:rgba(255,255,255,0.1)] bg-black">
        <video src={videoUrl(job.id, 'source')} autoPlay muted loop playsInline className="w-full h-full object-contain blur-[3px] brightness-[.45] scale-105" />
        <Scan label={job.status === 'queued' ? 'Waiting for the edit before this one' : clean(job.step) || 'Getting ready'} />
      </div>
      <Working title={job.status === 'queued' ? 'In the queue' : 'Editing your video'} step={clean(job.step)} pct={n === 3 ? pct : -1}
        steps={['Listening to the speech', 'Planning the cuts', 'Rendering']} at={job.status === 'queued' ? 0 : Math.max(1, n)}>
        <div className="text-[11px] text-slate-500 mt-4">You can close this window. The finished video opens here by itself.</div>
      </Working>
    </div>
  )
}

function Seg({ v, set }: { v: string; set: (x: any) => void }) {
  const o = [['after', 'Edited'], ['before', 'Original'], ['both', 'Compare']]
  return (
    <div className="flex rounded-xl bg-white/5 p-0.5">
      {o.map(([id, l]) => (
        <button key={id} onClick={() => set(id)} className={`px-3 h-8 text-xs rounded-lg flex items-center gap-1 transition ${v === id ? 'bg-white/15 text-white' : 'text-slate-400 hover:text-white'}`}>
          {id === 'both' && <Columns2 size={13} />}{l}
        </button>
      ))}
    </div>
  )
}

function Player({ job, view }: { job: VideoJob; view: string }) {
  const v = Math.round(job.finished || 0)
  const cls = `w-full rounded-2xl bg-black ring-1 ring-[color:rgba(255,255,255,0.1)] object-contain shadow-2xl shadow-black/50 ${view === 'both' ? 'max-h-[56vh]' : 'max-h-[60vh]'}`
  if (view === 'both') return (
    <div className="grid grid-cols-2 gap-3">
      <div><div className="text-xs text-slate-500 mb-1.5">Original</div><video className={cls} src={videoUrl(job.id, 'source', v)} controls /></div>
      <div><div className="text-xs text-cyan-300 mb-1.5">Edited</div><video className={cls} src={videoUrl(job.id, 'file', v)} controls autoPlay /></div>
    </div>
  )
  return <motion.video key={view + job.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} className={cls} controls autoPlay src={videoUrl(job.id, view === 'before' ? 'source' : 'file', v)} />
}
