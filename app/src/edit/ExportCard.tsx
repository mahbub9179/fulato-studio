import type { Exp } from '../Editor'
import { type Mode, err } from './model'
import { AnimatePresence, motion } from 'framer-motion'
import { Working } from '../Working'
import { Load, busiest } from '../studio/Load'
import { CircleCheck, X, Share2, FolderOpen } from 'lucide-react'
import { HealthBox } from '../studio/deliver/Health'
import { post } from '../api'
import { phoneOnly } from './files'

type ExportCardValues = {
  mob: boolean; mode: Mode; exporting: boolean; exCard: boolean; ex: Exp; t: number; setPlaying: React.Dispatch<React.SetStateAction<boolean>>;
  seek: (v: number) => void; setExCard: React.Dispatch<React.SetStateAction<boolean>>; pid: string;
}
/** The card that shows a running export, and the finished file with what the check found. */
export function ExportCard({ c }: { c: ExportCardValues }) {
  const {
    mob, mode, exporting, exCard, ex, t, setPlaying, seek, setExCard, pid,
  } = c
  return (
    <AnimatePresence>{(mob || mode !== 'deliver') && (exporting || (exCard && (ex.status === 'done' || ex.status === 'error'))) && (
      <motion.div key="exp" initial={{ opacity: 0, y: -12, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -12 }}
        className={`nle-excard fixed right-3 sm:right-5 ${mob ? 'top-16' : 'top-[86px]'} z-[80] w-[min(380px,calc(100vw-24px))]`}>
        {exporting ? <Working compact title={ex.batch ? `Exporting ${ex.batch.aspect || ''} · ${ex.batch.i} of ${ex.batch.of}` : 'Exporting your video'} step={ex.step || 'Getting ready'} pct={ex.pct ?? 0}
          steps={['Prepare', 'Render frames', 'Encode']} at={(ex.pct || 0) < 3 ? 1 : (ex.pct || 0) < 92 ? 2 : 3}><Load use={ex.use} /></Working>
          : ex.status === 'done' ? (
            <div className="rounded-2xl bg-[color:#14161d] ring-1 ring-emerald-400/30 p-4">
              <div className="flex items-start gap-3">
                <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 14 }}
                  className="w-10 h-10 rounded-full grid place-items-center bg-emerald-400/15 text-emerald-300 shrink-0"><CircleCheck size={22} /></motion.div>
                <div className="min-w-0 flex-1">
                  <div className="text-white font-medium">{/\.m4a$/i.test(ex.output || '') ? 'Your sound is ready' : /\.gif$/i.test(ex.output || '') ? 'Your GIF is ready' : 'Your video is ready'}</div>
                  {ex.batch && ex.batch.of > 1 ? <div className="text-[11px] text-slate-400 space-y-0.5 mt-0.5">{[...ex.batch.files, ex.output || ''].map((f) => (
                    <div key={f} className="truncate" title={f}>{f.split(/[\\/]/).pop()}</div>))}</div>
                    : <div className="text-[11px] text-slate-400 truncate" title={ex.output}>{(ex.output || '').split(/[\\/]/).pop()}{ex.cover ? " + cover picture" : ""}</div>}
                  {busiest(ex.peak) && <div className="text-[11px] text-slate-500 mt-1">{busiest(ex.peak)}</div>}
                  {ex.health && <HealthBox x={ex.health} go={(t) => { setPlaying(false); seek(t) }} />}
                </div>
                <button className="p-1 text-slate-500 hover:text-white" onClick={() => setExCard(false)}><X size={15} /></button>
              </div>
              <button className="mt-3 w-full h-9 rounded-xl bg-white text-black text-sm flex items-center justify-center gap-1.5 hover:bg-slate-200"
                onClick={() => post(`/api/video/studio/projects/${pid}/reveal`, {}).catch(err)}>{phoneOnly() ? <><Share2 size={15} />Share</> : <><FolderOpen size={15} />Show in folder</>}</button>
            </div>
          ) : (
            <div className="rounded-2xl bg-[color:#1a0d12] ring-1 ring-rose-400/30 p-4 flex gap-3">
              <div className="min-w-0 flex-1"><div className="text-rose-200 font-medium">Export did not finish</div><div className="text-[11px] text-slate-400 break-words mt-0.5">{ex.error}</div></div>
              <button className="p-1 text-slate-500 hover:text-white self-start" onClick={() => setExCard(false)}><X size={15} /></button>
            </div>
          )}
      </motion.div>
    )}</AnimatePresence>
  )
}
