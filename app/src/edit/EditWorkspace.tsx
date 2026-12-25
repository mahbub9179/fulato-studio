import { type Mode, type Sel, type Project, type ToolKind, type Media, type Flags, type Lane, Clip, type ITab, TOOLS, tfOf, TF0 } from './model'
import type { Vw } from '../studio/menu/menus'
import { type KeyMap, keyLabel } from '../studio/menu/keys'
import { type MenuItem, CtxMenu } from './Inspector'
import {
  Scissors, ArrowLeftToLine, ArrowRightToLine, Trash2, Type, Mic, MoveHorizontal, Minus, Plus, Undo2, Redo2, MoreHorizontal, MousePointer2,
  UnfoldHorizontal, ChevronsRight, Gauge, Slice, Columns2, ArrowLeftRight, ChevronsLeftRight, Hand, ZoomIn, LayoutGrid, BetweenVerticalStart, Replace,
  Snowflake, Rewind, FlipVertical2, Crop, Flag, ListOrdered, Magnet, Rows3, AlignHorizontalJustifyStart, Lock, FastForward, Link2, Unlink2,
  SeparatorVertical, ListX, FoldHorizontal, Copy, ClipboardPaste, CopyPlus, AudioLines, Power, FlipHorizontal2, RotateCw, Scan as ScanIcon, Paintbrush,
  PaintBucket, ArrowUpToLine, Crosshair, ChevronLeft, ChevronRight, Captions, Clapperboard, Activity,
} from 'lucide-react'
import { toast } from '../api'
import { TOUCH } from './files'
import { Timeline, MarkerList } from './Timeline'
import { type AiState, beatMarks, beatOpts, songOf } from './capstyles'
import { holdTime } from '../studio/kit/lock'
import { holdPlace, ToolBox, BoxItem } from './tools'
import { VuMeter } from './sound'
import { kept } from '../studio/menu/ops'
import { setView } from '../studio/view'

type EditWorkspaceValues = {
  own: boolean; mode: Mode; hide: Record<string, boolean>; mob: boolean; resizeTl: (e: React.PointerEvent) => void;
  setTlH: React.Dispatch<React.SetStateAction<number>>; creator: boolean; split: (s?: Sel, now?: number) => void; trimTo: (side: 'l' | 'r') => void; remove: () => void;
  sel: Sel; addText: () => void; recOn: boolean; voice: () => Promise<void>; busy: string; zoomFit: () => void; zoomBy: (k: number) => void; undo: () => void;
  past: React.RefObject<Project[]>; redo: () => void; future: React.RefObject<Project[]>; link: boolean;
  setMenu: React.Dispatch<React.SetStateAction<{ x: number; y: number } | null>>; tool: ToolKind; kl: (id: string, _d?: string) => string;
  setTool: React.Dispatch<React.SetStateAction<ToolKind>>; box: boolean; setBox: React.Dispatch<React.SetStateAction<boolean>>; fromSource: (how: string) => void;
  freeze: () => Promise<void>; reverse: () => Promise<void>; mirror: () => void; crop: () => void; addMark: () => void;
  markList: { x: number; y: number; focus?: string } | null; setMarkList: React.Dispatch<React.SetStateAction<{ x: number; y: number; focus?: string } | null>>;
  openMarks: (focus?: string) => void; snap: boolean; setSnap: React.Dispatch<React.SetStateAction<boolean>>; vw: Vw; posFrom: React.RefObject<Project | null>;
  setVw: (v: Vw) => void; posLock: boolean; setPosLock: React.Dispatch<React.SetStateAction<boolean>>; dyn: boolean; toggleDyn: () => void;
  setLink: React.Dispatch<React.SetStateAction<boolean>>; zoom: number; setZoom: React.Dispatch<React.SetStateAction<number>>; p: Project;
  beats: { media: string; bpm: number; beats: number[] } | null; media: Record<string, Media>; t: number; playing: boolean; setSel: (s: Sel) => void;
  setPlaying: React.Dispatch<React.SetStateAction<boolean>>; seek: (v: number) => void; setP: React.Dispatch<React.SetStateAction<Project | null>>;
  commit: (next: Project, before?: Project, force?: boolean, placed?: boolean) => void; flags: Flags; setFlags: (f: Flags) => void; razor: (s: Sel, at: number) => void;
  dropMedia: (mid: string, lane: Lane, at: number) => void; tlV: number; ids: Set<string>; pickMore: (s: NonNullable<Sel>, range: boolean) => void;
  pickBox: (l: string[]) => void; mixOn: boolean; mixFar: boolean; slotRef: { [k: string]: (el: HTMLElement | null) => void }; pro: boolean; keyMap: KeyMap;
  pickClip: () => Clip | null; noClip: () => void;
  more: { /** Pull the end (or the start) of the selected item to the playhead, as far as its file goes. */ extend: () => void; /** Delete, and move what comes later on the same track up to close the gap. */ ripple: () => void; gaps: () => void; nudge: (dir: 1 | -1) => void; cut: (dir: 1 | -1) => void; /** What the playhead is on: the clip first, then overlays, texts and sounds, one after another. */ pick: () => void; splitAll: () => void };
  copySel: () => boolean; paste: () => void; duplicate: () => void; setItab: React.Dispatch<React.SetStateAction<ITab>>;
  setSheet: React.Dispatch<React.SetStateAction<"" | "insp" | "left">>; detachAudio: (c: Clip) => void; mapClip: (c: Clip, f: (y: Clip) => Clip) => void;
  copyAttrs: (c: Clip) => void; pasteAttrs: (c: Clip | null, group?: string, from?: Partial<Clip>, label?: string) => void;
  attrs: React.RefObject<Partial<Clip> | null>; swapSel: (dir: 1 | -1) => void; pickMode: (m: Mode) => void; menu: { x: number; y: number } | null;
  menuItems: () => MenuItem[]; ai: AiState; runAi: (tool: string, args: Record<string, any>) => Promise<void>;
}
/** The lower half of the Edit page: the toolbar, the timeline with its meter, the box with every tool and the list of markers. */
export function EditWorkspace({ c }: { c: EditWorkspaceValues }) {
  const {
    own, mode, hide, mob, resizeTl, setTlH, creator, split, trimTo, remove, sel, addText, recOn, voice, busy, zoomFit, zoomBy, undo, past, redo, future, link, setMenu,
    tool, kl, setTool, box, setBox, fromSource, freeze, reverse, mirror, crop, addMark, markList, setMarkList, openMarks, snap, setSnap, vw, posFrom, setVw, posLock,
    setPosLock, dyn, toggleDyn, setLink, zoom, setZoom, p, beats, media, t, playing, setSel, setPlaying, seek, setP, commit, flags, setFlags, razor, dropMedia, tlV, ids,
    pickMore, pickBox, mixOn, mixFar, slotRef, pro, keyMap, pickClip, noClip, more, copySel, paste, duplicate, setItab, setSheet, detachAudio, mapClip, copyAttrs,
    pasteAttrs, attrs, swapSel, pickMode, menu, menuItems, ai, runAi,
  } = c
  return (
    <>{!own && mode !== 'photo' && <div hidden={hide.T || (mode === 'deliver' && !mob)} className="border-t border-[var(--nle-line)] shrink-0 bg-[var(--nle-panel)] relative">
      <div role="separator" aria-orientation="horizontal" aria-label="Resize the timeline" title="Drag to make the timeline taller or shorter (double-click to reset)" tabIndex={0}
        className="absolute -top-1.5 inset-x-0 h-3 cursor-row-resize z-10 group" onPointerDown={resizeTl} onDoubleClick={() => { setTlH(300); localStorage.setItem('fulato.tlH', '300') }}
        onKeyDown={(e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); setTlH((h) => { const n = Math.max(200, Math.min(640, h + (e.key === 'ArrowUp' ? 20 : -20))); localStorage.setItem('fulato.tlH', String(n)); return n }) } }}>
        <div className="mx-auto mt-1 w-12 h-1 rounded-full bg-[var(--nle-line)] group-hover:bg-[var(--nle-acc-hi)]" /></div>
      <div className="nle-tbar" hidden={hide.K} role="toolbar" aria-label="Timeline tools">
        {creator ? <>
        <button className="nle-split" title="Split at the playhead (S)" onClick={() => split()}><Scissors size={15} />Split{!TOUCH && <kbd>S</kbd>}</button>
        <button className="nle-alltools" title="Take away everything up to the playhead (Q)" onClick={() => trimTo('l')}><ArrowLeftToLine size={15} />Cut start</button>
        <button className="nle-alltools" title="Take away everything after the playhead (W)" onClick={() => trimTo('r')}><ArrowRightToLine size={15} />Cut end</button>
        <button className="nle-alltools" title="Delete the selected item (Del)" onClick={remove} disabled={!sel}><Trash2 size={15} />Delete</button>
        <span className="nle-sep" />
        <button className="nle-alltools" title="Add text at the playhead (T)" onClick={addText}><Type size={15} />Text</button>
        <button className={`nle-alltools ${recOn ? '!text-rose-400' : ''}`} aria-pressed={recOn} title={recOn ? 'Stop recording' : 'Record your voice from the playhead'} onClick={voice} disabled={!!busy && !recOn}><Mic size={15} />{recOn ? 'Stop' : 'Voice'}</button>
        <div className="flex-1 min-w-4" />
        <button className="nle-icon" title="Zoom to fit the whole video" onClick={zoomFit}><MoveHorizontal size={16} /></button>
        <button className="nle-icon" title="Zoom out" onClick={() => zoomBy(1 / 1.4)}><Minus size={15} /></button>
        <button className="nle-icon" title="Zoom in" onClick={() => zoomBy(1.4)}><Plus size={15} /></button>
        </> : <>
        {!mob && <><button className="nle-icon" title="Undo (Ctrl+Z)" onClick={undo} disabled={!past.current.length}><Undo2 size={16} /></button>
        <button className="nle-icon" title="Redo (Ctrl+Y)" onClick={redo} disabled={!future.current.length}><Redo2 size={16} /></button>
        <span className="nle-sep" /></>}
        <button className="nle-split" title={link ? 'Split every track at the playhead (S)' : 'Split at the playhead (S)'} onClick={() => split()}><Scissors size={15} />Split{!TOUCH && <kbd>S</kbd>}</button>
        {mob && <button className="nle-icon shrink-0" title="More: copy, paste, compound clip, presets" aria-label="More for the selected item" disabled={!sel} onClick={() => setMenu({ x: 0, y: 9999 })}><MoreHorizontal size={18} /></button>}
        <span className="nle-sep" />
        <div className="nle-tgroup" role="radiogroup" aria-label="Edit tool">
          {TOOLS.filter(([k]) => !mob || (k !== 'hand' && k !== 'zoom')).map(([k, name, key, what]) => {
            const Ic = { select: MousePointer2, trim: UnfoldHorizontal, track: ChevronsRight, stretch: Gauge, razor: Slice, roll: Columns2, slip: ArrowLeftRight, slide: ChevronsLeftRight, hand: Hand, zoom: ZoomIn }[k]
            return <button key={k} role="radio" aria-checked={tool === k} aria-label={name} className="nle-icon" title={`${name}${kl(k, key) ? ` (${kl(k, key)})` : ''}: ${what}`} onClick={() => setTool(k)}><Ic size={16} /></button>
          })}
        </div>
        <button className="nle-alltools" data-toolbox aria-expanded={box} aria-haspopup="dialog" title="Every tool, with its name and key (F2)" onClick={() => setBox(!box)}><LayoutGrid size={15} />All tools</button>
        <span className="nle-sep" />
        <button className="nle-icon" title="Delete left: trim the start up to the playhead (Q)" onClick={() => trimTo('l')}><ArrowLeftToLine size={16} /></button>
        <button className="nle-icon" title="Delete right: trim the end from the playhead (W)" onClick={() => trimTo('r')}><ArrowRightToLine size={16} /></button>
        <button className="nle-icon" title="Delete the selected item (Del)" onClick={remove} disabled={!sel}><Trash2 size={16} /></button>
        {!mob && mode === 'edit' && <span className="tb-wide"><span className="nle-sep" />
          <button className="nle-icon" title="Insert the marked part of the source at the playhead; what follows moves on" aria-label="Insert from the source" onClick={() => fromSource('insert')}><BetweenVerticalStart size={16} /></button>
          <button className="nle-icon" title="Overwrite: the marked part of the source replaces what is at the playhead" aria-label="Overwrite from the source" onClick={() => fromSource('overwrite')}><Replace size={16} /></button></span>}
        <span className="nle-sep" />
        <button className="nle-icon" title="Freeze frame: hold this frame for 2 seconds" onClick={freeze} disabled={!!busy}><Snowflake size={16} /></button>
        <button className="nle-icon" title="Reverse: play the clip backwards" onClick={reverse} disabled={!!busy}><Rewind size={16} /></button>
        <button className="nle-icon" title="Mirror: flip the clip left to right" onClick={mirror}><FlipVertical2 size={16} /></button>
        <button className="nle-icon" title="Crop and mask" onClick={crop}><Crop size={16} /></button>
        <button className="nle-icon" title="Add text at the playhead (T)" onClick={addText}><Type size={16} /></button>
        <button className={`nle-icon ${recOn ? '!text-rose-400' : ''}`} aria-pressed={recOn} title={recOn ? 'Stop recording' : 'Record a voice-over from the playhead (the video plays while you talk)'} onClick={voice} disabled={!!busy && !recOn}><Mic size={16} /></button>
        <span className="nle-sep" />
        <button className="nle-icon" title="Add a marker at the playhead (M). Shift+M goes to the next one" onClick={addMark}><Flag size={16} /></button>
        <button className="nle-icon" data-marks-btn aria-pressed={!!markList} title="All markers: rename, color, notes, chapters" onClick={() => (markList ? setMarkList(null) : openMarks())}><ListOrdered size={16} /></button>
        <button className="nle-icon" data-beat title="Cut to the beat: moves every cut onto the beat of the music" disabled={ai?.status === 'running'} onClick={() => { const m = songOf(p); if (!m) toast('Put music on the timeline first', false); else if (p.clips.length < 2) toast('Split the video into a few clips first', false); else void runAi('beats', { media: m, ...beatOpts() }) }}><Activity size={16} /></button>
        <div className="flex-1 min-w-4" />
        <button className="nle-icon" aria-pressed={snap} title="Snap to the playhead, clip edges and markers" onClick={() => setSnap(!snap)}><Magnet size={16} /></button>
        <button className="nle-icon" aria-pressed={vw.tl === 'lock'} title={vw.tl === 'lock' ? 'Track-locked: a cut leaves a gap and nothing else moves. Click for the magnetic timeline' : 'Magnetic: later clips close the gap. Click for the track-locked timeline'} onClick={() => { posFrom.current = null; setVw({ ...vw, tl: vw.tl === 'lock' ? 'mag' : 'lock' }) }}>{vw.tl === 'lock' ? <Rows3 size={16} /> : <AlignHorizontalJustifyStart size={16} />}</button>
        <button className="nle-icon" aria-pressed={posLock} title="Position lock: clips can be trimmed but not moved" onClick={() => { posFrom.current = null; setPosLock(!posLock) }}><Lock size={15} /></button>
        <button className="nle-icon" aria-pressed={dyn} title="Dynamic trim (Shift+W): play from a cut and stop where the cut should be" onClick={toggleDyn}><FastForward size={16} /></button>
        <button className="nle-icon" aria-pressed={link} title={link ? 'Track linkage on: Split cuts every track at the playhead' : 'Track linkage off: Split cuts only the selected item'} onClick={() => setLink(!link)}>{link ? <Link2 size={16} /> : <Unlink2 size={16} />}</button>
        <button className="nle-icon" title="Zoom to fit the whole video" onClick={zoomFit}><MoveHorizontal size={16} /></button>
        <span className="tb-zoom"><span className="nle-sep" />
        <button className="nle-icon" title="Zoom out" onClick={() => zoomBy(1 / 1.4)}><Minus size={15} /></button>
        <input aria-label="Timeline zoom" type="range" min={Math.log(6)} max={Math.log(300)} step={0.01} value={Math.log(zoom)} onChange={(e) => setZoom(Math.exp(+e.target.value))} className="w-28 shrink-0" />
        <button className="nle-icon" title="Zoom in" onClick={() => zoomBy(1.4)}><Plus size={15} /></button></span>
        </>}
      </div>
      <div className="flex min-w-0"><div className="flex-1 min-w-0 relative"><Timeline marks={beatMarks(p, beats)} p={p} media={media} t={t} playing={playing} zoom={zoom} sel={sel} setSel={setSel} seek={(v) => { setPlaying(false); seek(v) }} setP={vw.tl === 'lock' && !posLock && tool !== 'trim' ? ((n) => setP((c) => (c && typeof n !== 'function' && n ? holdTime((posFrom.current ||= c), n, media) : (n as any)))) : posLock ? ((n) => setP((c) => (c && typeof n !== 'function' && n ? holdPlace((posFrom.current ||= c), n) : (n as any)))) : setP} commit={vw.tl === 'lock' && !posLock ? ((n, b) => { const from = b || posFrom.current || p; posFrom.current = null; if (tool === 'trim') commit(n, b); else commit(holdTime(from, n, media), b, false, true) }) : posLock ? ((n, b) => { const from = b || posFrom.current || p; posFrom.current = null; commit(holdPlace(from, n), b) }) : commit}
        tool={tool} flags={flags} setFlags={setFlags} snap={snap} onRazor={razor} zoomBy={zoomBy} onDrop={dropMedia} height={mob ? 200 : tlV} onMenu={(x, y) => setMenu({ x, y })} onMark={openMarks} ids={ids} onPick={pickMore} onBox={pickBox} vw={vw} /></div>
        {mixOn && !mixFar && <div ref={slotRef.M} className="tl-mix" style={{ height: tlV }} />}
        {pro && !mob && mode === 'edit' && !hide.V && <div className="tl-vu" style={{ height: tlV }}><b>Master</b><VuMeter on={playing} /></div>}</div>
      {box && <ToolBox close={() => setBox(false)} groups={(() => {
        const k = (id: string) => (keyMap[id] || []).slice(0, 1).map(keyLabel).join(''), z = 17, c = pickClip(), vid = !!c && media[c.media]?.kind === 'video', free = !!sel && sel.kind !== 'clip' && sel.kind !== 'trans'
        const on = (f: (c: Clip) => void) => () => { const x = pickClip(); if (x) f(x); else noClip() }
        return [
          ['Pointer', TOOLS.map(([id, n]) => [{ select: <MousePointer2 size={z} />, trim: <UnfoldHorizontal size={z} />, track: <ChevronsRight size={z} />, razor: <Slice size={z} />, stretch: <Gauge size={z} />, roll: <Columns2 size={z} />, slip: <ArrowLeftRight size={z} />, slide: <ChevronsLeftRight size={z} />, hand: <Hand size={z} />, zoom: <ZoomIn size={z} /> }[id], n, k(id), () => setTool(id), false, tool === id] as BoxItem)],
          ['Cut', [
            [<Scissors size={z} />, 'Split', k('split'), () => split()], [<SeparatorVertical size={z} />, 'Split all tracks', k('splitAll'), more.splitAll],
            [<ArrowLeftToLine size={z} />, 'Trim start', k('trimL'), () => trimTo('l')], [<ArrowRightToLine size={z} />, 'Trim end', k('trimR'), () => trimTo('r')],
            [<MoveHorizontal size={z} />, 'Extend to playhead', k('extend'), more.extend, !sel], [<Trash2 size={z} />, 'Delete', k('del'), remove, !sel],
            [<ListX size={z} />, 'Ripple delete', k('ripple'), more.ripple, !sel], [<FoldHorizontal size={z} />, 'Close gaps', k('gaps'), more.gaps, !free]]],
          ['Clip', [
            [<Copy size={z} />, 'Copy', k('copy'), copySel, !sel], [<ClipboardPaste size={z} />, 'Paste', k('paste'), paste, !kept()], [<CopyPlus size={z} />, 'Duplicate', k('dup'), duplicate, !sel || sel.kind === 'trans'],
            [<Gauge size={z} />, 'Speed', '', on((x) => { setSel({ kind: 'clip', id: x.id }); setItab('speed'); setSheet('insp') }), !c], [<Rewind size={z} />, 'Reverse', '', reverse, !vid || !!busy], [<Snowflake size={z} />, 'Freeze frame', '', freeze, !vid || !!busy],
            [<AudioLines size={z} />, 'Separate audio', '', on(detachAudio), !vid || !media[c!.media]?.has_audio || c!.volume === 0 || c!.speed !== 1 || !!c!.ramp], [<Power size={z} />, c?.off ? 'Turn clip on' : 'Turn clip off', '', on((x) => mapClip(x, (y) => ({ ...y, off: !y.off }))), !c]]],
          ['Picture', [
            [<Crop size={z} />, 'Crop and mask', '', () => { crop(); setSheet('insp') }, !c], [<FlipVertical2 size={z} />, 'Mirror', '', mirror, !c], [<FlipHorizontal2 size={z} />, 'Flip', '', on((x) => mapClip(x, (y) => ({ ...y, tf: { ...tfOf(y), fv: !tfOf(y).fv } }))), !c],
            [<RotateCw size={z} />, 'Rotate 90°', '', on((x) => mapClip(x, (y) => ({ ...y, tf: { ...tfOf(y), r: (tfOf(y).r + 90) % 360 } }))), !c],
            [<ScanIcon size={z} />, c?.fit === 'contain' ? 'Fill the frame' : 'Fit in frame', '', on((x) => mapClip(x, (y) => ({ ...y, fit: y.fit === 'contain' ? 'cover' : 'contain' }))), !c],
            [<Paintbrush size={z} />, 'Copy look', k('attrC'), on(copyAttrs), !c], [<PaintBucket size={z} />, 'Paste look', k('attrV'), on((x) => pasteAttrs(x)), !c || !attrs.current],
            [<Undo2 size={z} />, 'Reset picture', '', on((x) => mapClip(x, (y) => ({ ...y, tf: { ...TF0, key: tfOf(y).key, keyStrength: tfOf(y).keyStrength }, kf: undefined }))), !c]]],
          ['Timeline', [
            [<ArrowUpToLine size={z} className="-rotate-90" />, 'Previous cut', k('cutP'), () => more.cut(-1)], [<ArrowUpToLine size={z} className="rotate-90" />, 'Next cut', k('cutN'), () => more.cut(1)], [<Crosshair size={z} />, 'Select at playhead', k('pick'), more.pick],
            [<ChevronLeft size={z} />, 'One frame earlier', k('nudgeL'), () => more.nudge(-1), !free], [<ChevronRight size={z} />, 'One frame later', k('nudgeR'), () => more.nudge(1), !free],
            [<ChevronLeft size={z} />, 'Swap back', k('swapL'), () => swapSel(-1), !c], [<ChevronRight size={z} />, 'Swap on', k('swapR'), () => swapSel(1), !c], [<FastForward size={z} />, 'Dynamic trim', k('dyn'), toggleDyn, false, dyn], [<Lock size={z} />, 'Position lock', '', () => { posFrom.current = null; setPosLock(!posLock) }, false, posLock],
            [<Captions size={z} />, 'Script cut', '', () => { setView({ want: 'script' }); pickMode('cut') }, !Object.keys(media).length], [<Clapperboard size={z} />, 'Angles', '', () => { setView({ want: 'angles' }); pickMode('cut') }, !p.clips.some((x) => x.mc)],
            [<Flag size={z} />, 'Marker', k('mark'), addMark], [<Type size={z} />, 'Text', k('text'), addText], [<Mic size={z} />, 'Record voice', '', voice, !!busy && !recOn]]],
        ] as [string, BoxItem[]][]
      })()} />}
      {menu && sel && <CtxMenu x={menu.x} y={menu.y} close={() => setMenu(null)} items={menuItems()} />}
      {markList && <MarkerList at={markList} p={p} t={t} commit={commit} seek={(v) => { setPlaying(false); seek(v) }} close={() => setMarkList(null)} onAdd={addMark} />}
    </div>}</>
  )
}
