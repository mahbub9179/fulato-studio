import { type Mode, type Project, type Media, type Sel, type Flags, tc, FPS } from './model'
import type { Vw } from '../studio/menu/menus'
import type { Peek } from './library'
import type { AiState } from './SmartTools'
import {
  Columns2, Grid3x3, Scan as ScanIcon, Blend, Activity, SkipBack, StepBack, Pause, Play, StepForward, SkipForward, Undo2, Redo2, Repeat, Camera, Loader2,
  Maximize,
} from 'lucide-react'
import { Frame } from '../studio/deliver/Frame'
import { Stage } from './stage'
import { Scopes, VuMeter } from './sound'

type ViewerPanelValues = {
  stageBox: React.RefObject<HTMLElement | null>; mob: boolean; own: boolean; mode: Mode; pro: boolean; dualOn: boolean; setPanel: (k: string, v: boolean) => void;
  aspect: string; grid: boolean; setGrid: React.Dispatch<React.SetStateAction<boolean>>; safe: boolean; setSafe: (v: boolean) => void; compare: boolean;
  setCompare: React.Dispatch<React.SetStateAction<boolean>>; scopes: boolean; setScopes: React.Dispatch<React.SetStateAction<boolean>>; pz: number | "fit";
  setPz: React.Dispatch<React.SetStateAction<number | "fit">>; t: number; dur: number; vw: Vw; shown: Project | null; media: Record<string, Media>; playing: boolean;
  shuttle: number; sel: Sel; setSel: (s: Sel) => void; undress: (f: (n: Project, b?: Project) => void) => (n: Project, b?: Project) => void;
  setP: React.Dispatch<React.SetStateAction<Project | null>>; commit: (next: Project, before?: Project, force?: boolean, placed?: boolean) => void; vflags: Flags;
  peek: Peek; ai: AiState; slotRef: { [k: string]: (el: HTMLElement | null) => void }; scopeFar: boolean; hide: Record<string, boolean>;
  setPlaying: React.Dispatch<React.SetStateAction<boolean>>; seek: (v: number) => void; tRef: React.RefObject<number>; playToggle: () => void; undo: () => void;
  past: React.RefObject<Project[]>; redo: () => void; future: React.RefObject<Project[]>; loop: boolean; setLoop: React.Dispatch<React.SetStateAction<boolean>>;
  snapshot: () => Promise<void>; busy: string; hasBig: boolean; proxyOn: boolean; setProxyOn: React.Dispatch<React.SetStateAction<boolean>>; proxyMaking: boolean;
}
/** The viewer with its bar above (zoom, grid, scopes) and the play buttons below. */
export function ViewerPanel({ c }: { c: ViewerPanelValues }) {
  const {
    stageBox, mob, own, mode, pro, dualOn, setPanel, aspect, grid, setGrid, safe, setSafe, compare, setCompare, scopes, setScopes, pz, setPz, t, dur, vw, shown, media,
    playing, shuttle, sel, setSel, undress, setP, commit, vflags, peek, ai, slotRef, scopeFar, hide, setPlaying, seek, tRef, playToggle, undo, past, redo, future, loop,
    setLoop, snapshot, busy, hasBig, proxyOn, setProxyOn, proxyMaking,
  } = c
  return (
    <section ref={stageBox} className={`nle-panel flex-1 min-w-0 ${mob && own ? 'min-h-[180px]' : 'min-h-[220px]'} flex-col overflow-hidden ${mode === 'photo' ? 'hidden' : 'flex'}`}>
      <div className="nle-progbar flex items-center gap-2 px-3 h-11 border-b border-[var(--nle-line)] shrink-0 overflow-x-auto scroll-thin">
        {pro && !mob && (mode === 'edit' || mode === 'effects') && <button className="nle-icon shrink-0" aria-pressed={dualOn} title={mode === 'edit' ? 'Two viewers: the source beside the timeline' : 'Two viewers: the chosen node beside the finished picture'} aria-label="Two viewers" onClick={() => setPanel('DV', !dualOn)}><Columns2 size={15} /></button>}
        <span className="text-[13px] font-medium whitespace-nowrap">{mode === 'effects' ? 'MediaOut' : mode === 'edit' && dualOn ? 'Timeline' : 'Program'} <span className="nle-tbl text-[var(--nle-t3)] font-normal">· {aspect}</span></span>
        <div className="flex-1" />
        {pro && <><button className="hud-btn !h-7 whitespace-nowrap" aria-pressed={grid} onClick={() => setGrid(!grid)} title="Rule-of-thirds grid and centre lines" aria-label="Grid">
          <Grid3x3 size={13} /><span className="nle-tbl">Grid</span></button>
        <button className="hud-btn !h-7 whitespace-nowrap" aria-pressed={safe} onClick={() => setSafe(!safe)} title="Show safe areas: titles inside the yellow line; on phones keep clear of the red app-button area" aria-label="Safe zone">
          <ScanIcon size={13} /><span className="nle-tbl">Safe Zone</span></button></>}
        <button className="hud-btn !h-7 whitespace-nowrap" aria-pressed={compare} onClick={() => setCompare(!compare)} title="Before / after the color grade, split down the middle (\\)" aria-label="Before and after">
          <Blend size={13} /><span className="nle-tbl">Before/After</span></button>
        {pro && <button className="hud-btn !h-7 whitespace-nowrap" aria-pressed={scopes} onClick={() => { localStorage.setItem('nle.scopes', scopes ? '0' : '1'); setScopes(!scopes) }}
          title="Scopes: waveform, RGB parade, vectorscope and histogram of the picture" aria-label="Scopes"><Activity size={13} /><span className="nle-tbl">Scopes</span></button>}
        <select aria-label="Preview zoom" className="nle-tbw field !h-7 !min-h-0 !py-0 !w-20 !text-xs" value={String(pz)} onChange={(e) => setPz(e.target.value === 'fit' ? 'fit' : (+e.target.value as 0.5 | 1))}>
          <option value="fit">Fit</option><option value="0.25">25%</option><option value="0.5">50%</option><option value="1">100%</option><option value="2">200%</option>{pz !== 'fit' && ![0.25, 0.5, 1, 2].includes(pz) && <option value={String(pz)}>{Math.round(pz * 100)}%</option>}
        </select>
        {!dualOn && <span className="nle-tbw tc text-[12px] text-[var(--nle-t2)] pl-1 whitespace-nowrap">{tc(t)} <span className="nle-tbt text-[var(--nle-t3)]">/ {tc(dur)}</span></span>}
      </div>
      <div className="flex-1 min-h-0 flex">
        <div data-monitor className="relative flex-1 min-w-0 min-h-0 flex" style={vw.cb ? { filter: `url(#fl-cb-${vw.cb})` } : undefined}>{vw.cb && <span className="fv-cb">{({ prot: 'Protanopia', deut: 'Deuteranopia', trit: 'Tritanopia' } as any)[vw.cb]}</span>}<Frame on={mode === 'deliver'} p={shown!}>{(fp, tight) => <Stage p={fp} tight={tight} media={media} t={t} playing={playing && shuttle === 1} sel={sel} setSel={setSel} setP={undress(setP)} commit={undress(commit)} grid={grid} pz={pz} flags={vflags} vw={vw} compare={compare} peek={peek}
          scan={ai?.status === 'running' ? ai.step || 'Working…' : ''} />}</Frame><div ref={slotRef.O} className="absolute inset-0 pointer-events-none z-[20]" /></div>
        {pro && scopes && !mob && mode !== 'color' && !scopeFar && <Scopes box={stageBox} t={t} playing={playing} />}
        {pro && !mob && mode !== 'audio' && mode !== 'deliver' && !hide.V && (mode !== 'edit' || !!hide.T) && <VuMeter on={playing} />}
      </div>
      {!mob && mode === 'deliver' && <div ref={slotRef.G} className="shrink-0" />}
      <div className="flex items-center gap-1 h-12 px-2 border-t border-[var(--nle-line)] shrink-0">
        <div className="flex-1 min-w-0 flex items-center gap-0.5">{dualOn && <span className="tc text-[11.5px] text-[var(--nle-t2)] whitespace-nowrap pl-1.5">{tc(t)}</span>}{mob && <>
          <span className="tc text-[11px] text-[var(--nle-t2)] whitespace-nowrap">{tc(t).slice(3, 8)} <span className="text-[var(--nle-t3)]">/ {tc(dur).slice(3, 8)}</span></span></>}</div>
        <button className="nle-icon" title="Go to start (Home)" onClick={() => { setPlaying(false); seek(0) }}><SkipBack size={16} /></button>
        {!mob && <button className="nle-icon" title="Previous frame (←)" onClick={() => { setPlaying(false); seek(tRef.current - 1 / FPS) }}><StepBack size={16} /></button>}
        <button className="nle-icon mx-1 !text-[var(--nle-t1)]" title="Play / pause (Space)" onClick={playToggle}>{playing ? <Pause size={17} /> : <Play size={17} className="ml-0.5" />}</button>
        {!mob && <button className="nle-icon" title="Next frame (→)" onClick={() => { setPlaying(false); seek(tRef.current + 1 / FPS) }}><StepForward size={16} /></button>}
        <button className="nle-icon" title="Go to end (End)" onClick={() => { setPlaying(false); seek(dur) }}><SkipForward size={16} /></button>
        <div className="flex-1 flex justify-end gap-0.5">
          {mob && <><button className="nle-icon" title="Undo" onClick={undo} disabled={!past.current.length}><Undo2 size={15} /></button>
            <button className="nle-icon" title="Redo" onClick={redo} disabled={!future.current.length}><Redo2 size={15} /></button></>}
          {!mob && <button className="nle-icon" aria-pressed={loop} title="Loop playback" onClick={() => setLoop(!loop)}><Repeat size={15} /></button>}
          {!mob && <button className="nle-icon" title="Snapshot: save this frame to the Media Pool" onClick={snapshot} disabled={!!busy}><Camera size={15} /></button>}
          {pro && hasBig && <button className={'hud-btn !h-7 !px-2 !text-[11px] ' + (proxyOn ? '!text-[var(--nle-acc-hi)]' : '')} aria-pressed={proxyOn}
            title={proxyOn ? 'Proxy on: big videos play from a small copy while you edit. Export always uses the originals.' : 'Proxy off: big videos play at full size.'}
            onClick={() => { localStorage.setItem('nle.proxy', proxyOn ? '0' : '1'); setProxyOn(!proxyOn) }}>
            {proxyMaking ? <Loader2 size={12} className="animate-spin" /> : null}Proxy</button>}
          <button className="nle-icon" title="Full screen preview (Esc to leave)" onClick={() => stageBox.current?.requestFullscreen?.().catch(() => {})}><Maximize size={15} /></button>
        </div>
      </div>
      {!mob && mode === 'deliver' && <div ref={slotRef.C} className="shrink-0" />}
    </section>
  )
}
