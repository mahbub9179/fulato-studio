import { type StripCtx, Strip as PageStrip } from '../studio/Strip'
import { type Project, type Flags, type Sel, rowFlags, err } from './model'
import { type ExpOpts, HistoryMenu, ExportMenu } from './ExportMenu'
import { HomeButton, BackTo } from '../HomeButton'
import { Undo2, Redo2, Loader2, XCircle, Check, Upload } from 'lucide-react'
import { ProSwitch } from '../studio/Creator'
import { toast, post } from '../api'
import { say, phoneOnly } from './files'
import { EDITION } from '../edition'
import { tr } from '../studio/menu/i18n'
import { emit } from '../studio/menu/bus'

type TopBarValues = {
  cinema: boolean; onHome: (() => void) | undefined; onClose: () => void; mob: boolean; setBurger: React.Dispatch<React.SetStateAction<HTMLElement | null>>;
  creator: boolean; pro: boolean; stripC: StripCtx; undo: () => void; past: React.RefObject<Project[]>; redo: () => void; future: React.RefObject<Project[]>;
  nameBox: React.JSX.Element; setPro: (v: boolean) => void; busy: string; recOn: boolean; arm: number | null; flags: Flags; pid: string;
  commit: (next: Project, before?: Project, force?: boolean, placed?: boolean) => void; p: Project; insideOn: boolean; t: number; multi: string[]; sel: Sel;
  setPlaying: React.Dispatch<React.SetStateAction<boolean>>; seek: (v: number) => void; saveNow: () => Promise<void>; exporting: boolean;
  closeCompound: (keep: boolean) => Promise<void>; doExport: (quality: string, range?: [number, number], opts?: ExpOpts, shapes?: string[]) => Promise<void>;
  dur: number; selSpan: () => [number, number] | null;
}
/** The bar at the top: back, name, the buttons of the page, history and export. */
export function TopBar({ c }: { c: TopBarValues }) {
  const {
    cinema, onHome, onClose, mob, setBurger, creator, pro, stripC, undo, past, redo, future, nameBox, setPro, busy, recOn, arm, flags, pid, commit, p, insideOn, t, multi,
    sel, setPlaying, seek, saveNow, exporting, closeCompound, doExport, dur, selSpan,
  } = c
  return (
    <>{!cinema && <header className="nle-head relative z-[700] grid grid-cols-[minmax(0,1fr)_auto_minmax(max-content,1fr)] items-center gap-3 px-2 h-12 bg-[var(--nle-panel)] border-b border-[var(--nle-line)] shrink-0">
      <div className="flex items-center gap-3 min-w-0">
      <div className="flex items-center gap-1 shrink-0">
        {onHome && <HomeButton title="Home (your work is saved)" onClick={() => { onClose(); onHome() }} />}
        <BackTo onClick={onClose} label="Projects" title="Back to your projects" />
        {mob && <span ref={setBurger} className={creator ? 'hidden' : 'contents'} />}
      </div>
      {pro && !mob && <PageStrip side="l" c={stripC} />}
      {creator && !mob && <div className="cr-undo"><button className="nle-icon" title="Undo (Ctrl+Z)" onClick={undo} disabled={!past.current.length}><Undo2 size={17} /></button>
        <button className="nle-icon" title="Redo (Ctrl+Y)" onClick={redo} disabled={!future.current.length}><Redo2 size={17} /></button></div>}
      {mob && nameBox}
      </div>
      {mob ? <span /> : nameBox}
      <div className="flex items-center gap-2 justify-end min-w-0">
      {pro && !mob && <PageStrip side="r" c={stripC} />}
      <ProSwitch on={pro} set={setPro} />
      {busy && <span role="status" title={busy} className="nh-busy relative hidden md:inline-flex shrink-0 items-center gap-1.5 h-7 pl-2.5 pr-3 max-w-[240px] rounded-full overflow-hidden text-[12px] text-[var(--nle-t1)] bg-[var(--nle-panel)] border border-[var(--nle-line)]">
        <Loader2 size={13} className="animate-spin shrink-0 text-[var(--nle-acc-hi)]" /><span className="truncate">{busy}</span>
        <span className="absolute left-0 right-0 bottom-0 h-[2px] overflow-hidden"><i className="block h-full w-1/3 bg-[var(--nle-acc-hi)] animate-[fx-busy_1.2s_ease-in-out_infinite]" /></span></span>}
      {recOn && <span className="inline-flex items-center gap-1.5 text-[12px] text-rose-300"><span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />Recording{arm !== null && ` on ${rowFlags(flags, 'A', arm).name || `Audio ${arm + 1}`}`}</span>}
      <div className="nh-hist hidden md:flex items-center shrink-0">
        <HistoryMenu pid={pid} onRestore={(q) => { commit(q, p); toast(`Went back to that version. ${say('Ctrl+Z', 'Undo')} brings your edit back.`) }} />
      </div>
      {EDITION.Review && !insideOn && <EDITION.Review pid={pid} t={t} ids={multi.length ? multi : sel ? [sel.id] : []} seek={(v) => { setPlaying(false); seek(v) }} save={saveNow} pro={pro} />}
      {mob && pro && <span className="md:hidden"><HistoryMenu pid={pid} onRestore={(q) => { commit(q, p); toast(`Went back to that version. ${say('Ctrl+Z', 'Undo')} brings your edit back.`) }} /></span>}
      {exporting
        ? <button className="hud-btn" onClick={() => post(`/api/video/studio/projects/${pid}/cancel`, {}).catch(err)}><XCircle size={15} />Stop export</button>
        : insideOn ? <div className="flex items-center gap-1.5">
          <span className="hidden md:inline text-[12px] text-[var(--nle-acc-hi)]">Inside a compound clip</span>
          <button className="hud-btn" disabled={!!busy} onClick={() => closeCompound(false)} title="Leave without the changes">Discard</button>
          <button className="btn btn-primary !h-9 !px-4 text-sm" disabled={!!busy} onClick={() => closeCompound(true)}><Check size={15} />Done</button></div>
        : !mob && !phoneOnly() ? <button className="btn btn-primary nh-quick !h-8 !px-3.5 text-[12px] shrink-0" title={tr('Quick Export')} onClick={() => (p.clips.length || p.audio.length || p.overlays?.length || p.texts.length ? emit('open', ['quick']) : toast('Add a clip to the timeline first.', false))}><Upload size={14} />{tr('Quick Export')}</button>
        : <ExportMenu onPick={doExport} t={t} dur={dur} span={selSpan()} cover={p.cover} setCover={(v) => commit({ ...p, cover: v })}
          lufs={p.master?.lufs} setLufs={(v) => commit({ ...p, master: v ? { lufs: v } : {} })} short={Math.min(p.w, p.h)} aspect={p.w * 16 === p.h * 9 ? '9:16' : p.w * 9 === p.h * 16 ? '16:9' : p.w === p.h ? '1:1' : p.w * 5 === p.h * 4 ? '4:5' : ''} />}
      </div>
    </header>}</>
  )
}
