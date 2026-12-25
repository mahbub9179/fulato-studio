import type { Exp } from '../Editor'
import { type Mode, err } from './model'
import { AnimatePresence, motion } from 'framer-motion'
import { Working } from '../Working'
import { useState } from 'react'
import { Load, busiest } from '../studio/Load'
import { Flower } from '../studio/Flower'
import { Minus, X, Share2, FolderOpen } from 'lucide-react'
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
  const [more, setMore] = useState(false), pct = ex.pct ?? 0, many = ex.batch && ex.batch.of > 1 ? ` ${ex.batch.i} of ${ex.batch.of}` : ''
  return (
    <AnimatePresence>{(mob || mode !== 'deliver') && (exporting || (exCard && (ex.status === 'done' || ex.status === 'error'))) && (
      <motion.div key="exp" initial={{ opacity: 0, y: -12, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -12 }}
        className={`nle-excard fixed right-3 sm:right-5 ${mob ? 'top-16' : 'top-[86px]'} z-[80] w-[min(380px,calc(100vw-24px))]`}>
        {exporting && !more ? <button className="nle-exchip" aria-expanded={false} title={`${ex.step || 'Getting ready'}. Press for more.`} onClick={() => setMore(true)}><Flower size={34} pct={pct} /><span>Exporting{many}</span><b>{Math.round(pct)}%</b></button>
          : exporting ? <div className="nle-exchip-more"><button className="nle-exless" aria-expanded={true} aria-label="Make it small" title="Make it small" onClick={() => setMore(false)}><Minus size={14} /></button><Working compact title={ex.batch ? `Exporting ${ex.batch.aspect || ''} · ${ex.batch.i} of ${ex.batch.of}` : 'Exporting your video'} step={ex.step || 'Getting ready'} pct={ex.pct ?? 0}
          steps={['Prepare', 'Render frames', 'Encode']} at={(ex.pct || 0) < 3 ? 1 : (ex.pct || 0) < 92 ? 2 : 3}><Load use={ex.use} /></Working></div>
          : ex.status === 'done' ? (
            <div className="rounded-2xl bg-[color:#14161d] ring-1 ring-emerald-400/30 p-4">
              <div className="flex items-start gap-3">
                <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 14 }}
                  className="shrink-0"><Flower mood="glad" size={40} /></motion.div>
                <div className="min-w-0 flex-1">
                  <div className="text-white font-medium">{/\.m4a$/i.test(ex.output || '') ? 'Your sound is ready' : /\.gif$/i.test(ex.output || '') ? 'Your GIF is ready' : 'Your video is ready'}</div>
                  {ex.batch && ex.batch.of > 1 ? <div className="text-[11px] text-slate-400 space-y-0.5 mt-0.5">{[...ex.batch.files, ex.output || ''].map((f) => (
                    <div key={f} className="truncate" title={f}>{f.split(/[\\/]/).pop()}</div>))}</div>
                    : <div className="text-[11px] text-slate-400 truncate" title={ex.output}>{(ex.output || '').split(/[\\/]/).pop()}{ex.cover ? " + cover picture" : ""}</div>}
                  {ex.enc && <div className="text-[11px] text-slate-500 mt-1">{`Video encoder: ${ex.enc}.`}{ex.kept ? ` ${ex.kept} seconds were kept from the export that was stopped.` : ''}</div>}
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
