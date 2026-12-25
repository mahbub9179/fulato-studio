/** Earlier versions of a project, and the export menu. */
import { Download, Loader2, History as HistoryIcon } from 'lucide-react'
import { useState } from 'react'
import { api, post, toast } from '../api'
import { type Project, fmt } from './model'

/** Export settings (studio.export_opts): format, size by the short side, frames a second, video bitrate. */
export type ExpOpts = { fmt: 'mp4' | 'hevc' | 'webm' | 'gif' | 'audio'; res: 'project' | '720' | '1440' | '2160'; fps: number; rate: string }
const EXP0: ExpOpts = { fmt: 'mp4', res: 'project', fps: 30, rate: '' }
function ExportSettings({ o, set, short }: { o: ExpOpts; set: (o: ExpOpts) => void; short: number }) {
  const seg = <T extends string | number>(items: [T, string][], v: T, put: (v: T) => void, cols = items.length) => (
    <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${cols},minmax(0,1fr))` }}>{items.map(([k, l]) => (
      <button key={String(k)} className="nle-seg !h-7 !text-[11px] !px-0" aria-pressed={v === k} onClick={() => put(k)}>{l}</button>))}</div>)
  const vid = o.fmt !== 'audio' && o.fmt !== 'gif'
  return <div className="space-y-1.5">
    <div className="text-[11px] text-slate-400">Format</div>
    {seg<ExpOpts['fmt']>([['mp4', 'MP4'], ['hevc', 'HEVC'], ['webm', 'WebM'], ['gif', 'GIF'], ['audio', 'Sound']], o.fmt, (fmt) => set({ ...o, fmt }))}
    {vid && <><div className="text-[11px] text-slate-400">Size</div>
      {seg<ExpOpts['res']>([['720', '720p'], ['project', `${short}p`], ['1440', '1440p'], ['2160', '4K']], o.res, (res) => set({ ...o, res }))}
      <div className="text-[11px] text-slate-400">Frames a second</div>
      {seg<number>([[24, '24'], [25, '25'], [30, '30'], [50, '50'], [60, '60']], o.fps, (fps) => set({ ...o, fps }))}
      {o.fmt !== 'webm' && <><div className="text-[11px] text-slate-400">Video bitrate</div>
        {seg<string>([['', 'Auto'], ['4M', '4 Mb'], ['8M', '8 Mb'], ['16M', '16 Mb'], ['40M', '40 Mb']], o.rate, (rate) => set({ ...o, rate }))}</>}</>}
    <div className="text-[11px] text-slate-500 leading-snug">{o.fmt === 'hevc' ? 'HEVC (H.265): about half the size at the same quality; plays on phones and new PCs.'
      : o.fmt === 'webm' ? 'WebM (VP9) for the web.' : o.fmt === 'gif' ? 'A looping GIF, 640 px wide, 15 frames a second, no sound.'
        : o.fmt === 'audio' ? 'Only the mixed sound, as an .m4a file.' : 'MP4 (H.264): plays everywhere.'}</div>
  </div>
}
type Version = { id: string; at: number; label: string; name: string; clips: number; texts: number; audio: number; dur: number }
function ago(at: number) {
  const s = Math.max(0, Date.now() / 1000 - at)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  const d = new Date(at * 1000), today = new Date().toDateString() === d.toDateString()
  return today ? `Today ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : d.toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}
export function HistoryMenu({ pid, onRestore }: { pid: string; onRestore: (p: Project) => void }) {
  const [open, setOpen] = useState(false)
  const [list, setList] = useState<Version[] | null>(null)
  const [sure, setSure] = useState('')
  const load = () => api<{ versions: Version[] }>(`/api/video/studio/projects/${pid}/history`).then((r) => setList(r.versions)).catch((e) => { setList([]); toast(String(e?.message || e)) })
  const back = async (v: Version) => {
    try {
      const r = await post(`/api/video/studio/projects/${pid}/history/${v.id}/restore`, {})
      setOpen(false); setSure(''); onRestore(r.project)
    } catch (e) { toast(String((e as Error)?.message || e)) }
  }
  return <div className="relative">
    <button className="nle-icon" title="Version history" aria-expanded={open} onClick={() => { setOpen((o) => !o); setSure(''); if (!open) { setList(null); load() } }}><HistoryIcon size={15} /></button>
    {open && <div className="nle-hist absolute right-0 top-9 z-30 w-80 max-h-[70vh] overflow-y-auto scroll-thin rounded-xl bg-[color:#1c1f2a] ring-1 ring-[#262a38] p-1.5 shadow-2xl" onMouseLeave={() => { setOpen(false); setSure('') }}>
      <div className="px-2.5 pt-1.5 pb-2 text-[12px] text-[var(--nle-t1)]">Version history<div className="text-[10.5px] text-slate-500">A version is kept every 2 minutes while you edit (the last 40).</div></div>
      {list === null ? <div className="px-3 py-4 text-[12px] text-slate-400 flex items-center gap-2"><Loader2 size={13} className="animate-spin" />Loading</div>
        : !list.length ? <div className="px-3 py-4 text-[12px] text-slate-400">No earlier versions yet. Keep editing; they appear here.</div>
          : list.map((v) => (
            <div key={v.id} className="flex items-center gap-2 px-2.5 py-2 rounded-lg hover:bg-white/5">
              <div className="min-w-0 flex-1">
                <div className="text-[12.5px] text-white">{ago(v.at)}{v.label && <span className="ml-1.5 text-[10.5px] text-amber-300/90">{v.label}</span>}</div>
                <div className="text-[11px] text-slate-400 truncate">{v.clips} clip{v.clips === 1 ? '' : 's'} · {v.texts} text{v.texts === 1 ? '' : 's'}{v.audio ? ` · ${v.audio} sound` : ''} · {fmt(v.dur)}</div>
              </div>
              {sure === v.id
                ? <button className="btn btn-primary !h-7 !px-2.5 !text-[11.5px]" onClick={() => back(v)}>Go back</button>
                : <button className="hud-btn !h-7 !px-2.5 !text-[11.5px]" title="Open this version (your current edit is kept in the list)" onClick={() => setSure(v.id)}>Restore</button>}
            </div>))}
    </div>}
  </div>
}
const SHAPES: [string, string][] = [['9:16', 'Tall 9:16'], ['1:1', 'Square 1:1'], ['16:9', 'Wide 16:9'], ['4:5', 'Post 4:5']]
export function ExportMenu({ onPick, t, dur, span, cover, setCover, lufs, setLufs, short, aspect }: {
  onPick: (q: string, range?: [number, number], opts?: ExpOpts, shapes?: string[]) => void; short: number; aspect: string; t: number; dur: number; span: [number, number] | null; cover?: number | null; setCover: (v: number | null) => void
  lufs?: number; setLufs: (v: number | undefined) => void
}) {
  const [open, setOpen] = useState(false)
  const [part, setPart] = useState<'all' | 'sel' | 'range'>('all')
  const [more, setMore] = useState<string[]>([])  // other shapes to export in the same go
  const shapes = more.length ? [aspect, ...SHAPES.map(([k]) => k).filter((k) => k !== aspect && more.includes(k))] : undefined
  const [opts, setOpts0] = useState<ExpOpts>(() => { try { return { ...EXP0, ...JSON.parse(localStorage.getItem('nle.exportOpts') || '{}') } } catch { return EXP0 } })
  const setOpts = (o: ExpOpts) => { setOpts0(o); localStorage.setItem('nle.exportOpts', JSON.stringify(o)) }
  const [rg, setRg] = useState<[number, number]>([0, dur])
  const r: [number, number] = [Math.min(rg[0], dur), Math.min(rg[1] || dur, dur)]
  const range = part === 'sel' && span ? span : part === 'range' ? r : undefined
  const bad = part === 'sel' ? !span : part === 'range' && r[1] - r[0] < 0.2
  return (
    <div className="relative">
      <button className="btn btn-primary !h-9 !px-4 text-sm" onClick={() => setOpen((v) => !v)}><Download size={15} />Export</button>
      {open && (
        <div className="absolute right-0 top-11 z-20 w-72 max-h-[calc(100vh-90px)] overflow-y-auto scroll-thin rounded-xl bg-[color:#1c1f2a] ring-1 ring-[#262a38] p-1.5 shadow-2xl" onMouseLeave={() => setOpen(false)}>
          {[['draft', 'Fast draft', 'Quick check'], ['looks', 'High quality', 'For sharing (recommended)'], ['delivery', 'Best quality', 'Largest file, slowest']].map(([q, l, d]) => (
            <button key={q} disabled={bad} className="w-full text-left px-3 py-2 rounded-lg hover:bg-white/5 disabled:opacity-40" onClick={() => { setOpen(false); onPick(q, range, opts, shapes) }}>
              <div className="text-sm text-[var(--nle-t1)]">{l}</div><div className="text-[11px] text-slate-500">{d}</div>
            </button>
          ))}
          <div className="mt-1 pt-2 px-3 pb-2 border-t border-white/10">
            <div className="text-[12px] text-[var(--nle-t1)] mb-1.5">Settings</div>
            <ExportSettings o={opts} set={setOpts} short={short} />
          </div>
          <div className="pt-2 px-3 pb-2 border-t border-white/10">
            <div className="text-[12px] text-[var(--nle-t1)] mb-1">Also export as</div>
            <div className="grid grid-cols-3 gap-1">{SHAPES.filter(([k]) => k !== aspect).map(([k, l]) => (
              <button key={k} className="nle-seg !h-7 !text-[11px] !px-0" aria-pressed={more.includes(k)} title={`Also make a ${l} copy: the same edit reframed, exported right after`}
                onClick={() => setMore((m) => m.includes(k) ? m.filter((x) => x !== k) : [...m, k])}>{l}</button>))}</div>
            {shapes && <div className="text-[10.5px] text-slate-500 mt-1">{shapes.length} videos, one after another: {shapes.join(' · ')}</div>}
          </div>
          <div className="pt-2 px-3 pb-2 border-t border-white/10">
            <div className="text-[12px] text-[var(--nle-t1)] mb-1.5">What to export</div>
            <div className="grid grid-cols-3 gap-1">{([['all', 'All'], ['sel', 'Selection'], ['range', 'A range']] as const).map(([k, l]) => (
              <button key={k} className="nle-seg !h-7 !text-[11px]" aria-pressed={part === k} onClick={() => setPart(k)}>{l}</button>))}</div>
            {part === 'sel' && <div className="text-[11px] text-slate-500 mt-1.5">{span ? `${fmt(span[0])} to ${fmt(span[1])} (the selected item)` : 'Select a clip, text or sound on the timeline first.'}</div>}
            {part === 'range' && <div className="mt-1.5 space-y-1">
              <div className="text-[11px] text-slate-500">{fmt(r[0])} to {fmt(r[1])} · {(r[1] - r[0]).toFixed(1)} s</div>
              <div className="flex gap-1.5">
                <button className="hud-btn !h-7 flex-1 justify-center !text-[11px]" onClick={() => setRg([+t.toFixed(3), Math.max(r[1], t + 0.2)])}>Start at playhead</button>
                <button className="hud-btn !h-7 flex-1 justify-center !text-[11px]" onClick={() => setRg([Math.min(r[0], Math.max(0, t - 0.2)), +t.toFixed(3)])}>End at playhead</button>
              </div></div>}
          </div>
          <div className="pt-2 px-3 pb-2 border-t border-white/10">
            <div className="text-[12px] text-[var(--nle-t1)] mb-1.5">Sound loudness</div>
            <div className="grid grid-cols-4 gap-1">{([[undefined, 'As is'], [-14.5, '−14.5'], [-16, '−16'], [-23, '−23']] as const).map(([k, l]) => (
              <button key={l} className="nle-seg !h-7 !text-[11px]" aria-pressed={lufs === k || (k === -14.5 && lufs === -14)} onClick={() => setLufs(k)}>{l}</button>))}</div>
            <div className="text-[11px] text-slate-500 mt-1.5">{lufs === -14.5 ? '−14.5 LUFS: YouTube, TikTok, Instagram, Spotify.' : lufs === -16 ? '−16 LUFS: podcasts and Apple.' : lufs === -23 ? '−23 LUFS: TV broadcast.' : 'Sound is kept as mixed. Pick a target to bring the whole video to one loudness.'}</div>
          </div>
          <div className="pt-2 px-3 pb-1 border-t border-white/10">
            <div className="text-[12px] text-[var(--nle-t1)]">Cover picture</div>
            <div className="text-[11px] text-slate-500 mb-1.5">{cover == null ? 'None. Saved as a .jpg beside the video.' : `Frame at ${fmt(cover)}, saved as a .jpg beside the video.`}</div>
            <div className="flex gap-1.5">
              <button className="hud-btn !h-7 flex-1 justify-center" onClick={() => setCover(+t.toFixed(3))}>Use playhead</button>
              {cover != null && <button className="hud-btn !h-7" onClick={() => setCover(null)}>Clear</button>}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
