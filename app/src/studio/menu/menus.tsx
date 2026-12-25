/** The menus of the Video Studio, as data. `E` is the open editor (Editor.tsx): every line runs one of its functions or changes its state. */
import { setMono, useMono } from '../../sound/live'
import { BEATS, oops, prodOf, swapCuts } from '../prod/data'
import { toast } from '../../api'
import type { Mode, Project } from '../host'
import { ioOf, kept, stepName } from './ops'
import { showOf } from '../kit/data'
import { float } from '../kit/store'
import { tr } from './i18n'
import { pref, layouts } from './prefs'
import type { Item, Menu } from './MenuBar'

/** Page names in one place: change them here and they change in the page bar, the menus and the shortcuts. */
export const PAGE_NAMES: Record<Mode, string> = { media: 'Media', photo: 'Photo', cut: 'Cut', edit: 'Edit', effects: 'Effects', color: 'Color', audio: 'Audio', deliver: 'Deliver' }
export const PAGE_ID: Record<Mode, string> = { media: 'pgMedia', photo: '', cut: 'pgCut', edit: 'pgEdit', effects: 'pgFusion', color: 'pgColor', audio: 'pgFair', deliver: 'pgDel' }
export const FLAG_COLORS: [string, string][] = [['#3b82f6', 'Blue'], ['#22d3ee', 'Cyan'], ['#22c55e', 'Green'], ['#eab308', 'Yellow'], ['#ef4444', 'Red']]
export const CLIP_COLORS: [string, string][] = [['#f97316', 'Orange'], ['#f59e0b', 'Apricot'], ['#eab308', 'Yellow'], ['#84cc16', 'Lime'], ['#6b8e23', 'Olive'], ['#22c55e', 'Green'], ['#14b8a6', 'Teal'], ['#1e40af', 'Navy'], ['#3b82f6', 'Blue'], ['#a855f7', 'Purple'], ['#8b5cf6', 'Violet'], ['#ec4899', 'Pink'], ['#d2b48c', 'Tan'], ['#d6d3c4', 'Beige'], ['#92400e', 'Brown'], ['#7c4a32', 'Chocolate']]
/** View switches of the viewer and the timeline, kept for the next time. */
export type Vw = { mon: boolean; onion: boolean; eye: boolean; title: boolean; action: boolean; app: boolean; rulers: boolean; over: boolean; mode: 'transform' | 'crop' | 'zoom'; rgb: boolean; shadow: boolean; thumbs: 'strip' | 'ends' | 'none'; wave: boolean; follow: boolean; linksel: boolean; burn: boolean; skip: boolean; stopDrop: boolean; /** the main track closes up (mag) or keeps its times (lock) */ tl: 'mag' | 'lock'; /** color vision being simulated */ cb: '' | 'prot' | 'deut' | 'trit' }
export const VW0: Vw = { title: false, action: false, app: false, rulers: false, over: true, mode: 'transform', rgb: false, shadow: false, thumbs: 'strip', wave: true, follow: false, linksel: true, burn: true, skip: true, stopDrop: false, mon: false, onion: false, eye: false, tl: 'mag', cb: '' }

const need = 'Select a clip or another item on the timeline first.', needClip = 'Select a video clip first, or put the playhead on one.', empty = 'Add a clip to the timeline first.'
const later = (what: string, instead: string) => () => toast(`${what} ${instead}`, false)

export function buildMenus(E: any): Menu[] {
  const p = E.p as Project, n = E.ids.size as number, some = n > 0, clip = E.pickClip(), has = p.clips.length > 0, vw = E.vw as Vw, st = E.set, io = (p as any).io as [number | null, number | null] | null, kind = clip ? E.media[clip.media]?.kind : ''
  /** a line with a shortcut */
  const K = (id: string, l: string, more: Partial<Exclude<Item, '-'>> = {}): Item => ({ id, l, run: () => E.run(id), ...more })
  const V = (k: keyof Vw, l: string, more: Partial<Exclude<Item, '-'>> = {}): Item => ({ l, on: !!vw[k], run: () => E.setVw({ [k]: !vw[k] }), ...more })
  const S = (k: string, v: any, l: string): Item => ({ l, on: st[k] === v, run: () => E.setPs({ [k]: v }, `${l}`) })
  const page = (m: Mode, arg: any) => () => E.go(m, arg)
  const files = { l: 'Media...', id: 'import', run: () => E.run('import') } as Item
  const colorOff = { off: !has, why: empty }

  return [
    { l: 'Fulato Studio', items: () => [
      { l: 'About Fulato Studio', run: () => E.ask('about') }, { l: 'Check for Updates', run: () => E.ask('update') }, '-',
      K('prefs', 'Preferences...'),
      { l: 'Keyboard Customization...', id: 'keys', sub: () => [K('keys', 'Customize shortcuts...'), '-', ...([['default', 'Default'], ['premiere', 'Premiere Pro'], ['fcp', 'Final Cut Pro'], ['avid', 'Avid'], ['classic', 'Fulato Studio Classic']] as const).map(([k, l]) => ({ l, on: (pref('keyset') || 'default') === k, run: () => E.setKeyset(k) }) as Item)] }, '-',
      { l: 'Hide Fulato Studio', run: () => E.hideApp() }, K('quit', 'Quit Fulato Studio'),
    ] },
    { l: 'File', items: () => [
      { l: 'New Project', run: () => E.ask('new', { kind: 'project' }) }, K('newBin', 'New Bin'), K('newTl', 'New Timeline'), '-',
      K('save', 'Save Project'), K('saveAs', 'Save Project As...'), { l: 'Revert to Last Saved', off: !E.dirty, why: 'Nothing was changed since you opened this project.', run: () => E.ask('revert') }, '-',
      K('pm', 'Project Manager'), K('pset', 'Project Settings...'), '-',
      { l: 'Import', sub: () => [files, '-', { l: 'Timeline (XML, FCPXML)...', run: () => E.importCut('.xml,.fcpxml') }, { l: 'Timeline (EDL)...', run: () => E.importCut('.edl') }, { l: 'Timeline (OTIO)...', run: () => E.importCut('.otio') }, { l: 'Timeline (AAF)...', off: true, why: 'AAF can be written here, but not read. In the other editor choose FCPXML, XML, EDL or OTIO.' }, '-', { l: 'LUTs (.cube)...', run: () => E.importLut() }, { l: 'Subtitles (SRT, VTT, SCC)...', run: () => E.importSubs() }, { l: 'Project file (.fulato)...', run: () => E.importProject() }] },
      { l: 'Export', sub: () => [{ l: 'Timeline XML (FCPXML)...', ...colorOff, run: () => E.exportCut('fcpxml') }, { l: 'Timeline EDL...', ...colorOff, run: () => E.exportCut('edl') }, { l: 'Timeline OTIO...', ...colorOff, run: () => E.exportCut('otio') }, { l: 'Timeline AAF...', ...colorOff, run: () => E.ask('hand', 'sound') }, '-', { l: 'LUT of this grade (.cube)...', ...colorOff, run: page('color', { do: 'lutfile' }) }, { l: 'Subtitles (SRT)...', off: !p.texts.some((x) => x.cap), why: 'There are no subtitles yet.', run: () => E.exportCut('srt') }, { l: 'Subtitles (VTT, SCC)...', off: !p.texts.some((x) => x.cap), why: 'There are no subtitles yet.', run: () => E.ask('subs', 'lang') }, { l: 'Project file (.fulato)...', run: () => E.exportCut('project') }, { l: 'Current frame as a picture...', ...colorOff, run: () => E.snapshotFile() }] }, '-',
      K('quick', 'Quick Export...', colorOff), { l: 'Media Management...', run: page('media', { do: 'tools' }) }, '-', { l: 'Close Window', run: () => E.close() },
    ] },
    { l: 'Edit', items: () => [
      K('undo', 'Undo', { off: !E.past.length, why: 'Nothing to undo.' }), K('redo', 'Redo', { off: !E.future.length, why: 'Nothing to redo.' }),
      { l: 'History', sub: () => { const l = [...E.past, p] as Project[], out: Item[] = []; for (let i = l.length - 1; i > 0 && out.length < 12; i--) { const k = i; out.push({ l: stepName(l[i - 1], l[i]), raw: true, on: i === l.length - 1, run: () => E.backTo(k) }) } return [...(out.length ? out : [{ l: 'No changes yet', off: true, why: 'Nothing was changed since you opened this project.' } as Item]), '-', { l: 'Open History...', run: () => E.ask('history') }] } },
      { l: 'Macros', sub: () => [...(E.macros().length ? [...(E.macros().slice(0, 14).map((m: any) => ({ l: m.name, raw: true, off: !some && !clip, why: need, run: () => E.runMacro(m) })) as Item[]), '-' as Item] : []), { l: E.macroOn ? 'Stop Recording' : 'Record a Macro', run: () => E.recMacro() }, { l: 'All Macros...', run: () => E.ask('macros') }] }, '-',
      K('cut', 'Cut', { off: !some, why: need }), K('copy', 'Copy', { off: !some, why: need }), K('paste', 'Paste'), K('pasteIns', 'Paste Insert', { off: !kept(), why: 'Copy something first.' }), K('attrs', 'Paste Attributes...', { off: !kept(), why: 'Copy a clip first.' }), '-',
      K('del', 'Delete Selected', { off: !some && E.sel?.kind !== 'trans', why: need }), K('ripple', 'Ripple Delete', { off: !some, why: need }), K('dup', 'Duplicate Timeline Clip', { off: !some, why: need }), '-',
      K('selAll', 'Select All'), K('desel', 'Deselect All', { off: !some && !E.sel, why: 'Nothing is selected.' }), K('pick', 'Select Item at Playhead'), '-',
      { l: 'Insert / Overwrite', sub: () => [K('insert', 'Insert'), K('overwrite', 'Overwrite'), K('replace', 'Replace'), K('fitfill', 'Fit to Fill'), K('ontop', 'Place on Top'), K('append', 'Append at End')] },
      { l: 'Open in Source Viewer', ...(clip ? {} : { off: true, why: needClip }), run: () => E.openSource(clip.media) },
    ] },
    { l: 'Trim', items: () => [
      K('select', 'Selection Mode', { on: E.tool === 'select' }), K('trim', 'Trim Edit Mode', { on: E.tool === 'trim' }), K('dyn', 'Dynamic Trim Mode', { on: E.dyn }), K('razor', 'Blade Edit Mode', { on: E.tool === 'razor' }), '-',
      { l: 'Select Edit Point', off: p.clips.length < 2, why: 'There is no cut between two clips yet.', run: () => E.pickCut() },
      { l: 'Ripple', sub: () => [K('trimL', 'Start to Playhead'), K('trimR', 'End to Playhead')] },
      K('trimL', 'Trim Start', colorOff), K('trimR', 'Trim End', colorOff), K('extend', 'Extend Edit', { off: !some, why: need }), { l: 'Split Edit (J-Cut, L-Cut)...', off: p.clips.length < 2, why: 'There is no cut between two clips yet.', run: () => E.ask('split') }, '-',
      { l: 'Edit Tools', sub: () => [K('roll', 'Roll', { on: E.tool === 'roll' }), K('slip', 'Slip', { on: E.tool === 'slip' }), K('slide', 'Slide', { on: E.tool === 'slide' }), K('stretch', 'Rate Stretch', { on: E.tool === 'stretch' }), K('track', 'Track Forward', { on: E.tool === 'track' })] },
      { l: 'Slip Eye Opposite Eye', off: true, why: 'This works on stereoscopic 3D clips only. This project has no left and right eye footage.' },
      { l: 'Nudge', sub: () => [K('nudgeL', 'One Frame Left'), K('nudgeR', 'One Frame Right'), '-', K('nudgeLL', 'Fast Nudge Left'), K('nudgeRR', 'Fast Nudge Right')] },
    ] },
    { l: 'Timeline', items: () => [
      { l: 'Create New Timeline...', id: 'newTl', run: () => E.run('newTl') }, { l: 'Duplicate Timeline', run: () => E.dupTimeline() }, { l: 'Switch Timeline', sub: () => E.timelines() }, '-',
      { l: 'Detect Scene Cuts', off: kind !== 'video', why: needClip, run: () => E.sceneCuts(clip) }, '-',
      K('addTr', 'Add Transition', { off: p.clips.length < 2, why: 'A transition needs two clips next to each other.' }), K('addTrV', 'Add Video Only Transition', { off: p.clips.length < 2, why: 'A transition needs two clips next to each other.' }), K('addTrA', 'Add Audio Only Transition', { off: p.clips.length < 2, why: 'A transition needs two clips next to each other.' }), '-',
      K('split', 'Split Clip', colorOff), K('splitAll', 'Split All Tracks', colorOff), K('join', 'Join Clips', { off: !some, why: need }), K('enable', 'Enable / Disable Clip', { off: !some && !clip, why: need, on: undefined }), K('gaps', 'Close Gaps', { off: !some && !p.clips.some((x: any) => x.gap), why: 'There are no gaps on the main track. Select a text, overlay or sound to close the gaps of its track.' }), '-',
      { l: 'Create Subtitles from Audio...', ...colorOff, run: () => E.ask('subs') }, { l: 'Audio Transcription...', ...colorOff, run: () => E.script() },
      { l: 'Auto Align Clips', off: !some, why: need, sub: () => [{ l: 'Based on Waveform', run: () => E.align('wave') }, { l: 'Based on Timecode', run: () => E.align('tc') }] },
      { l: 'Cross-Cut Two Scenes...', off: p.clips.length < 2, why: 'Put at least two clips on the timeline first.', run: () => E.ask('weave', 'cross') }, { l: 'Make a Montage...', off: p.clips.length < 2, why: 'Put at least two clips on the timeline first.', run: () => E.ask('weave', 'montage') }, { l: 'Clean Up Video Tracks', run: () => E.cleanTracks() }, '-',
      { l: 'Timeline Mode', sub: () => [{ l: 'Magnetic', on: vw.tl !== 'lock', run: () => E.setVw({ tl: 'mag' }) }, { l: 'Track-Locked', on: vw.tl === 'lock', run: () => E.setVw({ tl: 'lock' }) }] },
      V('follow', 'Selection Follows Playhead'), K('snap', 'Snapping', { on: E.snap }), V('linksel', 'Linked Selection'), { l: 'Position Lock', on: E.posLock, run: () => E.togglePosLock() },
    ] },
    { l: 'Clip', items: () => {
      const x = E.pickAny(), col = x?.x.col, busy = !!E.busy
      return [
        { l: 'New Compound Clip...', off: busy || !clip || E.inside, why: busy ? 'Something is still being made. Wait until it is done.' : needClip, run: () => E.newCompound() }, { l: 'New Effects Clip...', run: () => E.newFusion(E.sel?.kind === 'clip' ? clip : undefined) }, { l: 'New Adjustment Clip...', run: () => E.addAdjust() }, '-',
        { l: 'Decompose in Place', off: !clip?.sub?.length || busy, why: 'Choose a compound clip first.', run: () => E.breakApart(clip) }, { l: 'Open Compound Clip', off: !clip?.sub?.length || busy || E.inside, why: 'Choose a compound clip first.', run: () => E.openCompound(clip) }, '-',
        { l: 'Clip Attributes...', off: !clip, why: needClip, run: () => E.attributes(clip) }, { l: 'Clip Color', off: !x, why: need, sub: () => [{ l: 'None', on: !col, run: () => E.mark({ col: undefined }) }, ...CLIP_COLORS.map(([c, l]) => ({ l, dot: c, on: col === c, run: () => E.mark({ col: c }) }) as Item)] }, '-',
        K('retime', 'Retime Controls', { off: kind !== 'video', why: needClip }), K('speed', 'Change Clip Speed...', { off: kind !== 'video', why: needClip }), { l: 'Slow Motion Calculator...', run: () => E.ask('slow') }, K('clipDur', 'Change Clip Duration...', { off: !x, why: need }), K('freeze', 'Freeze Frame', { off: kind !== 'video' || busy, why: needClip }), { l: 'Reverse Clip', off: kind !== 'video' || busy, why: needClip, run: () => E.reverse() }, '-',
        { l: 'Audio Normalization...', off: !E.heard(), why: 'Choose a clip or sound with audio.', run: () => E.ask('norm') }, { l: 'Auto Sync Audio', off: !some, why: need, sub: () => [{ l: 'Based on Waveform', run: () => E.align('wave') }, { l: 'Based on Waveform, Mute Camera Sound', run: () => E.align('wave', true) }, { l: 'Based on Timecode', run: () => E.align('tc') }] }, K('linkClips', 'Link Clips', { off: n < 2 && !x?.x.lk, why: 'Choose two or more items: hold Ctrl and click them.', on: !!x?.x.lk }), '-',
        { l: 'Render Cache', off: !clip, why: needClip, sub: () => [{ l: 'Keep Rendered Frames of This Clip', on: !!(clip as any)?.rc, run: () => E.mark({ rc: !(clip as any)?.rc || undefined }, true) }, { l: 'Clear Frames of This Clip', run: () => E.clearCache(clip.id) }] },
        { l: 'Render in Place...', off: busy || !clip || E.inside, why: needClip, run: () => E.ask('inplace') }, { l: 'Reveal in Media Pool', off: !x?.x.media, why: needClip, run: () => E.reveal(x!.x.media) },
      ]
    } },
    { l: 'Mark', items: () => {
      const near = E.markNear(), x = E.pickAny()
      return [
        K('markIn', 'Mark In'), K('markOut', 'Mark Out'), K('markClip', 'Mark Clip', { off: !clip, why: needClip }), K('markSel', 'Mark Selection', { off: !some, why: need }), '-',
        K('clrIn', 'Clear In', { off: !io || io[0] === null, why: 'There is no In point.' }), K('clrOut', 'Clear Out', { off: !io || io[1] === null, why: 'There is no Out point.' }), K('clrIO', 'Clear In and Out', { off: !io, why: 'There is no In or Out point.' }), '-',
        K('mark', 'Add Marker'), K('markMod', 'Add Marker and Modify'), { l: 'Add Story Beat', sub: () => BEATS.map(([l, dot]) => ({ l, dot, run: () => E.beat(l, dot) }) as Item) }, K('markDel', 'Delete Marker', { off: !near, why: 'Put the playhead on a marker first.' }), { l: 'Convert In/Out to Duration Marker', off: !ioOf(p), why: 'Set an In and an Out point first (I and O).', run: () => E.ioMarker() }, { l: 'All Markers...', run: () => E.openMarks() }, '-',
        { l: 'Go To', sub: () => [K('goIn', 'In', { off: !io || io[0] === null, why: 'There is no In point.' }), K('goOut', 'Out', { off: !io || io[1] === null, why: 'There is no Out point.' }), '-', K('home', 'First Frame'), K('end', 'Last Frame'), K('cutP', 'Previous Edit'), K('cutN', 'Next Edit'), K('markP', 'Previous Marker'), K('markN', 'Next Marker'), '-', K('goTime', 'Timecode...')] }, '-',
        K('subclip', 'Create SubClip', { off: !clip, why: needClip }),
        { l: 'Flag', off: !x, why: need, sub: () => [...FLAG_COLORS.map(([c, l]) => ({ l, dot: c, on: x?.x.flag === c, run: () => E.mark({ flag: x?.x.flag === c ? undefined : c }) }) as Item), '-', { l: 'Clear Flag', off: !x?.x.flag, why: 'This clip has no flag.', run: () => E.mark({ flag: undefined }) }] },
      ]
    } },
    { l: 'View', items: () => [
      { l: 'Zoom', sub: () => [K('zoomIn', 'Zoom In (Timeline)'), K('zoomOut', 'Zoom Out (Timeline)'), K('zoomFit', 'Fit the Whole Timeline'), '-', ...(['fit', 0.25, 0.5, 1, 2] as const).map((z) => ({ l: z === 'fit' ? 'Viewer: Fit' : `${tr('Viewer')}: ${z * 100}%`, on: E.pz === z, run: () => E.setPz(z) }) as Item)] }, '-',
      K('full', 'Full Screen Viewer'), K('enhanced', 'Enhanced Viewer', { on: E.big === 'enhanced' }), K('cinema', 'Cinema Viewer', { on: E.big === 'cinema' }), '-',
      { l: 'Viewer Overlay', sub: () => [K('overlay', 'Enable Viewer Overlay', { on: vw.over }), '-', ...([['transform', 'Transform'], ['crop', 'Crop'], ['zoom', 'Dynamic Zoom']] as const).map(([k, l]) => ({ l, on: vw.over && vw.mode === k, run: () => E.setVw({ over: true, mode: k }) }) as Item)] },
      { l: 'Show Safe Area', sub: () => [V('title', 'Title Safe'), V('action', 'Action Safe'), V('app', 'App Buttons and Captions')] },
      { l: 'Show Guides', on: E.grid, run: () => E.setGrid(!E.grid) }, V('rulers', 'Show Rulers'), { l: 'Show Reference Wipe', on: !!E.wipe, run: () => E.refWipe() }, V('rgb', 'Show Picker RGB Value'), V('shadow', 'Show Playhead Shadow'), V('onion', 'Show Onion Skin of the Clip Before'), V('eye', 'Show Eye Trace'), '-',
      { l: 'Color Vision', sub: () => ([['', 'Normal'], ['prot', 'Protanopia (no red)'], ['deut', 'Deuteranopia (no green)'], ['trit', 'Tritanopia (no blue)']] as const).map(([k, l]) => ({ l, on: (vw.cb || '') === k, run: () => E.setVw({ cb: k }) }) as Item) },
      { l: 'Split Screen', sub: () => E.splitItems() },
      { l: 'Timeline Thumbnail View', sub: () => [...([['strip', 'Filmstrip'], ['ends', 'First Frame Only'], ['none', 'None']] as const).map(([k, l]) => ({ l, on: vw.thumbs === k, run: () => E.setVw({ thumbs: k }) }) as Item), '-', V('wave', 'Audio Waveforms')] }, { l: 'Run Through Files with the Mouse', on: E.hover, run: () => E.setHover(!E.hover) }, '-',
      K('bypass', 'Bypass Color Grades & Effects', { on: E.bypass }), K('compare', 'Before / After', { on: E.compare }),
    ] },
    { l: 'Playback', items: () => [
      K('play', 'Play / Stop', { on: E.playing }), K('loop', 'Loop', { on: E.loop }), { l: 'Mono Check', on: useMono.getState().on, run: () => setMono(!useMono.getState().on) },
      { l: 'Play Around / To', sub: () => [K('around', 'Play Around Current Frame'), { l: 'Play Around In', off: !io || io[0] === null, why: 'There is no In point.', run: () => E.playSpan((io![0] || 0) - 2, (io![0] || 0) + 2) }, { l: 'Play Around Out', off: !io || io[1] === null, why: 'There is no Out point.', run: () => E.playSpan((io![1] || 0) - 2, (io![1] || 0) + 2) }, { l: 'Play to In', off: !io || io[0] === null, why: 'There is no In point.', run: () => E.playSpan((io![0] || 0) - 2, io![0] || 0) }, { l: 'Play to Out', off: !io || io[1] === null, why: 'There is no Out point.', run: () => E.playSpan((io![1] || 0) - 2, io![1] || 0) }, K('playIO', 'Play In to Out')] }, '-',
      { l: 'Proxy Handling', sub: () => [{ l: 'Prefer Proxies', on: E.proxyOn, run: () => E.setProxy(true) }, { l: 'Disable All Proxies', on: !E.proxyOn, run: () => E.setProxy(false) }, '-', { l: 'Make Proxies for Every Video', run: () => E.allProxies() }] },
      { l: 'Timeline Proxy Resolution', sub: () => [S('proxy', 'full', 'Full'), S('proxy', 'half', 'Half'), S('proxy', 'quarter', 'Quarter')] },
      { l: 'Render Cache', sub: () => [S('fucache', 'none', 'None'), S('fucache', 'smart', 'Smart'), S('fucache', 'user', 'User')] },
      { l: 'Effects Memory Cache', sub: () => { const c = E.cacheInfo(); return [{ l: `${c.n} ${tr('frames kept')}, ${c.mb} / ${c.max} MB`, raw: true, off: true, why: 'This line only shows how much is kept.' }, '-', ...[512, 1024, 2048, 4096].map((m) => ({ l: `${tr('Up to')} ${m >= 1024 ? m / 1024 + ' GB' : m + ' MB'}`, raw: true, on: pref('fmem') === m, run: () => E.setMem(m) }) as Item), '-', { l: 'Clear Memory Cache', run: () => E.clearCache() }] } },
      { l: 'Delete Render Cache', sub: () => [{ l: 'All...', run: () => E.ask('dropcache') }, { l: 'Selected Clips', off: !clip, why: needClip, run: () => E.clearCache(clip.id) }] }, '-',
      V('skip', 'Skip Frames to Keep Time'), V('stopDrop', 'Stop on Dropped Frames'),
    ] },
    { l: 'Effects', items: () => {
      const T = (l: string, l2: [string, string][]): Item => ({ l, sub: l2.map(([k, n2]) => ({ l: n2, off: !has, why: empty, run: page('effects', { do: 'add', k }) })) }), fu = E.mode === 'effects'
      return [
        { l: 'Effects Settings...', run: () => E.ask('pset', 'fusion') }, '-',
        { l: 'Bins', on: fu && !E.hide.L, run: () => (fu ? E.panel('L') : E.go('effects', {})) }, { l: 'Spline Editor', run: page('effects', { do: 'tab', k: 'curve' }) }, { l: 'Keyframes', run: page('effects', { do: 'tab', k: 'sheet' }) }, { l: 'Nodes', run: page('effects', { do: 'tab', k: 'graph' }) }, { l: 'Inspector', on: fu && !E.hide.R, run: () => (fu ? E.panel('R') : E.go('effects', {})) }, '-',
        { l: 'Tool', sub: () => [T('Color', [['corr', 'Color'], ['cst', 'Color Space'], ['lut', 'LUT'], ['split', 'Split Tone'], ['duo', 'Duotone'], ['inv', 'Invert']]), T('Composite', [['merge', 'Merge'], ['media', 'Picture or Video'], ['lay', 'Layer Mixer'], ['par', 'Parallel Mixer'], ['chan', 'Channel'], ['comb', 'Combiner']]), T('Blur', [['gblur', 'Gaussian Blur'], ['dblur', 'Directional Blur'], ['rblur', 'Radial Blur'], ['zblur', 'Zoom Blur'], ['lblur', 'Lens Blur'], ['sharp', 'Sharpen'], ['glow', 'Glow']]), T('Mask', [['rect', 'Rectangle'], ['ell', 'Ellipse'], ['poly', 'Free Shape'], ['ckey', 'Chroma Keyer'], ['lkey', 'Luma Keyer'], ['matte', 'Matte Control']]), T('Generator', [['text', 'Text+'], ['colgen', 'Background'], ['noise', 'Fast Noise'], ['grad', 'Gradient'], ['paint', 'Paint']]), T('Transform', [['xform', 'Transform'], ['cropn', 'Crop'], ['pin', 'Corner Pin'], ['disp', 'Displace']]), T('3D', [['scene', '3D Scene'], ['parts', 'Particles']])] },
        { l: 'Macro', sub: () => [{ l: 'Save Chosen Nodes as Macro', run: page('effects', { do: 'macro' }) }, { l: 'Make a Group of the Chosen Nodes', run: page('effects', { do: 'group' }) }, { l: 'My Macros', run: page('effects', { do: 'mine' }) }] },
        { l: 'Script', sub: () => [{ l: 'Run a Fulato Script (.txt)...', run: () => E.runScript() }, { l: 'Open the Console', id: 'console', run: () => E.run('console') }, '-', { l: 'Lua / Python Script...', off: true, why: 'Lua and Python scripts of other programs could change files on your PC. The Console and .txt scripts can run every menu command instead.' }] }, '-',
        { l: 'Arrange Tools', sub: () => [{ l: 'Clean Up Nodes', off: !has, why: empty, run: page('effects', { do: 'tidy' }) }, { l: 'Show All Nodes', off: !has, why: empty, run: page('effects', { do: 'fit' }) }] }, { l: 'Clean Up Nodes', off: !has, why: empty, run: page('effects', { do: 'tidy' }) }, '-',
        { l: 'Memory Cache...', run: () => E.ask('prefs', 'mem') }, { l: 'Reset Composition', off: !has, why: empty, run: page('effects', { do: 'reset' }) },
      ]
    } },
    { l: 'Color', items: () => {
      const C = (l: string, arg: any, id?: string): Item => ({ l, id, off: !has, why: empty, run: page('color', arg) })
      return [
        { l: 'Nodes', sub: () => [C('Add Serial', { do: 'node', k: 'ser' }, 'nSer'), C('Add Parallel', { do: 'node', k: 'par' }, 'nPar'), C('Add Layer', { do: 'node', k: 'lay' }, 'nLay'), C('Add Outside', { do: 'node', k: 'out' }, 'nOut'), '-', C('Append Node', { do: 'node', k: 'end' }), C('Enable / Disable Selected Nodes', { do: 'node', k: 'off' }), C('Clean Up Node Graph', { do: 'tidy' })] },
        { l: 'Reset', sub: () => [C('All Grades and Nodes', { do: 'reset', k: 'all' }), C('Selected Node Grade', { do: 'reset', k: 'node' }), C('Grades, Keep Nodes', { do: 'reset', k: 'keep' })] }, '-',
        C('Auto Color', { do: 'auto' }, 'autoColor'), C('Shot Match to the Clip Before', { do: 'match' }), C('Grab Still', { do: 'still' }, 'still'), { l: 'Apply Grade', sub: () => [C('From the Chosen Still', { do: 'apply' }), C('From One Clip Prior', { do: 'prior', k: 1 }), C('From Two Clips Prior', { do: 'prior', k: 2 }), C('To Every Clip', { do: 'every' })] }, '-',
        { l: 'Versions', sub: () => { const vs = ((clip as any)?.vers || []) as { id: string; name: string }[], cur = (clip as any)?.ver || vs[0]?.id; return [C('Add Version', { do: 'ver', k: 'new' }), { ...(C('Next Version', { do: 'ver', k: 1 }) as any), off: vs.length < 2, why: 'This clip has only one version.' }, { ...(C('Previous Version', { do: 'ver', k: -1 }) as any), off: vs.length < 2, why: 'This clip has only one version.' }, ...(vs.length ? ['-' as Item, ...vs.map((v) => ({ l: v.name, raw: true, on: v.id === cur, run: page('color', { do: 'ver', k: v.id }) }) as Item)] : [])] } },
        { l: 'Color Management', sub: () => [S('cm', 'yrgb', 'Standard (Rec.709)'), S('cm', 'managed', 'Managed Wide Gamut'), S('cm', 'aces', 'ACES'), '-', { l: 'Color Management Settings...', run: () => E.ask('pset', 'color') }] },
        C('Looks and Color Match...', { do: 'side', k: 'looks' }),
        { l: 'LUTs', sub: () => [C('Open the LUT Browser', { do: 'side', k: 'luts' }), { l: 'Import LUT (.cube)...', run: () => E.importLut() }, C('Save This Grade as a LUT', { do: 'lutkeep' }), C('Export This Grade as a File...', { do: 'lutfile' })] },
        { l: 'Memories', sub: () => { const m = E.memories(); return [...['A', 'B', 'C', 'D'].map((k) => ({ l: `${tr('Load Memory')} ${k}`, off: !m[k] || !has, why: 'This memory is empty. Save a grade in it first.', run: page('color', { do: 'mem', k }) }) as Item), '-', ...['A', 'B', 'C', 'D'].map((k) => C(`${tr('Save Memory')} ${k}`, { do: 'memsave', k }))] } }, '-',
        { l: 'Split Screen', sub: () => E.splitItems() }, C('Lightbox', { do: 'light' }, 'lightbox'), C('Tracker', { do: 'open', k: 'track' }), { l: 'Color Palette of the Scene...', off: !has, why: empty, run: () => E.ask('palette') }, { l: 'Magic Mask', off: !clip, why: needClip, run: E.magic },
      ]
    } },
    { l: 'Audio', items: () => [
      { l: 'Audio Timeline Tools', sub: () => [K('select', 'Selection Mode', { on: E.tool === 'select' }), K('razor', 'Blade', { on: E.tool === 'razor' }), K('stretch', 'Rate Stretch', { on: E.tool === 'stretch' }), '-', { l: 'Elastic Wave', run: page('audio', { do: 'ela' }) }, { l: 'Next Sound', run: page('audio', { do: 'jump', k: 1 }) }, { l: 'Previous Sound', run: page('audio', { do: 'jump', k: -1 }) }] },
      { l: 'Track Management...', run: () => E.ask('tracks') }, '-', { l: 'Bus Format...', run: () => E.ask('buses') }, { l: 'Bus Assign...', run: () => E.ask('buses', 'assign') }, { l: 'Link Group...', run: () => E.ask('buses', 'link') }, '-',
      { l: 'ADR...', run: page('audio', { do: 'adr' }) }, { l: 'Room Tone...', run: () => E.ask('dlg', 'tone') }, { l: 'Checkerboard Dialogue...', ...colorOff, run: () => E.ask('dlg', 'check') }, { l: '2-Pop and Leader...', ...colorOff, run: () => E.ask('dlg', 'pop') }, { l: 'Bars and Phrases of the Music...', run: () => E.ask('dlg', 'bars') }, { l: 'Sound Library', run: () => E.soundLib() },
      { l: 'Immersive Audio', sub: () => [{ l: 'Dolby Atmos...', off: true, why: 'Dolby Atmos needs a licence from Dolby. A 5.1 or 7.1 file is possible: choose it under Audio on the Deliver page.' }, { l: '3D Audio Format...', run: () => E.ask('pset', 'fairlight') }] },
      { l: 'Audio Interface', sub: () => [{ l: 'Microphone and Speakers...', run: () => E.ask('prefs', 'io') }, { l: 'Audio Plugins (VST3, AU)...', run: () => E.ask('prefs', 'plugins') }] }, '-',
      { l: 'Normalize Audio Levels...', off: !E.heard() && !p.audio.length, why: 'Choose a clip or sound with audio.', run: () => E.ask('norm') }, { l: 'Bounce Mix to Track...', ...colorOff, run: () => E.ask('bounce') }, { l: 'Loudness Meter Settings...', run: () => E.ask('pset', 'fairlight') }, { l: 'Batch Fade Settings...', run: () => E.ask('fades') },
    ] },
    { l: 'Creator', items: () => {
      const W = (k: string, l: string, arg?: any, more: Partial<Exclude<Item, '-'>> = {}): Item => ({ l, run: () => E.ask(k, arg), ...more }), shown = showOf(p, E.sel), pcOnly = E.phone ? { off: true, why: 'This works on the PC.' } : {}
      return [
        { l: 'Record', sub: () => [W('record', 'Screen and Camera...'), { l: 'Teleprompter', run: () => float('tele') }, W('room', 'Guest Room...', undefined, pcOnly), W('live', 'Live Input...', undefined, pcOnly)] }, { l: 'My Libraries', run: () => float('mylib'), ...pcOnly }, { l: 'Stock Library', run: () => float('stock') }, '-',
        { l: 'Add Graphic', sub: () => [W('graphic', 'Chart from Numbers...', 'chart'), W('graphic', 'Route on a Map...', 'map'), W('graphic', 'Typed Code...', 'code'), W('graphic', 'Sound Bars...', 'spec'), W('graphic', 'Notes and Spotlight...', 'note'), W('graphic', 'Tracked Card...', 'card'), '-', W('device', 'Device Frame...', undefined, { off: !clip, why: needClip })] }, W('graphic', 'Edit Graphic...', 'edit', { off: !shown, why: 'Choose a graphic on the timeline first.' }), '-',
        W('talk', 'Transcript and Filler Words...', undefined, colorOff), W('caps', 'Animated Captions...', undefined, colorOff), W('shorts', 'Short Clips from a Long Video...', undefined, colorOff), W('broll', 'Automatic B-Roll...', undefined, colorOff), W('dub', 'Translate the Voice...', undefined, colorOff), W('bleep', 'Bleep Words...', undefined, colorOff), '-',
        W('hide', 'Hide Faces and Private Things...', undefined, colorOff), W('eyes', 'Eye Contact...', undefined, colorOff), W('beat', 'Beat-Sync Montage...', undefined, colorOff), '-',
        W('brand', 'Brand Kit...'), W('fonts', 'Fonts...'), W('thumb', 'Thumbnail Studio...'), W('small', 'GIF and Animated WebP...'), '-',
        { l: 'Repair Recordings', sub: () => [W('fix', 'Uneven Frames...', 'even', pcOnly), W('fix', 'Clock Drift...', 'clock', pcOnly), W('fix', 'Seamless Loop...', 'loop', colorOff)] },
        W('shader', 'Effect Code...', undefined, colorOff), W('packs', 'Add-on Packs...', undefined, pcOnly), W('links', 'Connections...', undefined, pcOnly), '-',
        { l: 'Automation', sub: () => [W('shapes', 'Every Shape at Once...', undefined, E.phone ? pcOnly : colorOff), W('bulk', 'Films from a Table...', undefined, E.phone ? pcOnly : colorOff), '-', W('watch', 'Watch Folders...', undefined, pcOnly), W('after', 'After an Export...', undefined, pcOnly)] },
        { l: 'Files and Storage', sub: () => [W('files', 'Check the Files...', 'whole', pcOnly), W('files', 'Storage...', 'space'), W('files', 'Find Renamed Files...', 'lost', pcOnly), W('bench', 'Render Speed of This PC...', undefined, pcOnly)] },
      ]
    } },
    { l: 'Production', items: () => {
      const pr = prodOf(p), two = p.clips.length < 2, W = (k: string, l: string, arg?: any, more: Partial<Exclude<Item, '-'>> = {}): Item => ({ l, run: () => E.ask(k, arg), ...more })
      return [
        W('paper', 'Script and Paper Edit...'), W('story', 'Formats and Story Templates...'), W('story', 'Make Cutdowns (60, 30, 15, 6 s)...', 'cut', colorOff), W('shots', 'Shot Log...'), W('shots', 'Rename Many Clips...', 'name'), W('shots', 'Stringout and Selects Reel...', 'reel'), W('takes', 'Split-Screen Performance...', undefined, { off: !p.clips.length, why: empty }), W('credits', 'Credits and Billing...'), '-',
        W('cutpoint', 'Compare the Cut...', undefined, { off: two, why: 'There is no cut between two clips yet.' }), W('stages', 'Cut Stages and Versions...'), { l: 'Picture Lock', on: !!pr.lock, ...(pr.lock ? {} : colorOff), run: () => E.ask('stages') }, W('stages', 'Change List...', 'list'), W('stages', 'Compare Cut A and Cut B...', 'ab'), { l: 'Swap Cut A and Cut B', off: !pr.ab, why: 'Choose a second cut first: Compare Cut A and Cut B.', run: () => void swapCuts(E).catch(oops) }, W('stages', 'Project Password...', 'key'), '-',
        W('plan', 'Milestones and Revisions...'), W('plan', 'Review Notes...', 'notes'), W('plan', 'Screeners...', 'screen'), W('plan', 'Working Time and Breaks...', 'time'), W('plan', 'Client Summary...', 'paper'), '-',
        W('subs', 'Check Subtitles...', 'rules'), W('subs', 'Sounds and Speakers for SDH...', 'sdh'), W('subs', 'Languages...', 'lang'), W('check', 'Quality Check...', 'film', colorOff), W('check', 'Check a Finished File...', 'file'), W('rights', 'Rights and Releases...'), W('rights', 'Music Cue Sheet...', 'cue'), W('rights', 'Where AI Helped...', 'ai'), '-',
        W('hand', 'Visual Effects Plates...', 'vfx', colorOff), W('hand', 'Turnover to Sound...', 'sound', colorOff), W('hand', 'Masters, Textless, M&E...', 'master', colorOff), W('hand', 'Cinema and Streaming Packages...', 'pack'), W('hand', 'Camera RAW Files...', 'raw'), W('hand', 'Make Copies in Another Format...', 'copies'), W('hand', 'Archive the Film...', 'archive', colorOff), W('hand', 'Folders and Backup...', 'folders'),
      ]
    } },
    { l: 'Workspace', items: () => {
      const lay = layouts()
      return [
        { l: 'Switch to Page', sub: () => (Object.keys(PAGE_NAMES) as Mode[]).map((m) => ({ l: PAGE_NAMES[m], id: PAGE_ID[m] || undefined, on: E.mode === m, run: () => E.setMode(m) }) as Item) },
        { l: 'Show Panel in Workspace', sub: () => E.panels().map(([k, l, on]: [string, string, boolean]) => ({ l, on, run: () => E.panel(k) }) as Item) },
        { l: 'Tear Off a Panel', ...(E.phone ? { off: true, why: 'This works on the PC.' } : {}), sub: () => ([['pool', 'Media Pool'], ['viewer', 'Viewer'], ['scopes', 'Scopes'], ['mixer', 'Mixer'], ['console', 'Console']] as const).map(([k, l]) => ({ l, on: E.torn(k), run: () => E.tearOff(k) }) as Item) }, { l: 'Phone Preview...', ...(E.phone ? { off: true, why: 'This works on the PC.' } : {}), run: () => E.ask('phone') },
        { l: 'Dual Screen', sub: () => [{ l: 'On', on: E.feed === 'dual', run: () => E.openFeed('dual') }, { l: 'Off', on: E.feed !== 'dual', run: () => E.openFeed('') }] },
        { l: 'Layout Presets', sub: () => [{ l: 'Save Layout as Preset...', run: () => E.ask('layout') }, '-', { l: 'Default', run: () => E.useLayout(null) }, { l: 'Big Viewer', run: () => E.useLayout({ hide: { L: true, R: true }, tlH: 220 }) }, { l: 'Big Timeline', run: () => E.useLayout({ hide: {}, tlH: 480 }) }, ...(lay.length ? ['-' as Item, ...lay.map((x) => ({ l: x.name, raw: true, run: () => E.useLayout(x.v) }) as Item), { l: 'Delete Preset', sub: lay.map((x) => ({ l: x.name, raw: true, run: () => E.dropLayout(x.name) })) } as Item] : [])] },
        { l: 'Reset UI Layout', run: () => E.useLayout(null, true) }, V('mon', 'Performance Monitor'), '-',
        { l: 'Full Screen Window', on: E.fullWin, run: () => E.fullWindow() }, { l: 'Video Clean Feed', on: E.feed === 'clean', run: () => E.openFeed(E.feed === 'clean' ? '' : 'clean') }, { l: 'Data Burn-In...', on: !!(p as any).burn?.length, run: () => E.ask('burn') }, '-', K('console', 'Console'),
        { l: 'Workflow Integrations', sub: () => [{ l: 'Internet Accounts...', run: () => E.ask('prefs', 'accounts') }, { l: 'Control Panels...', run: () => E.ask('prefs', 'panels') }, { l: 'Open the Exact Preview', ...(E.phone ? { off: true, why: 'This works on the PC.' } : {}), run: () => E.exactPreview() }] },
      ]
    } },
    { l: 'Help', items: () => [
      K('palette', 'Command Palette...'), { l: 'Shortcut Trainer', on: E.trainer, run: () => E.setTrainer(!E.trainer) }, '-', { l: 'Reference Manual', id: 'toolbox', key: '', run: () => E.ask('manual') }, { l: 'Search Every Command...', run: () => E.ask('manual', 'search') }, { l: 'Tutorials & Documentation', run: () => E.docs() }, { l: 'Technical Support', run: () => E.docs('issues') }, '-',
      { l: 'Create Diagnostics Log on Desktop', run: () => E.diagnostics() }, { l: 'Check for Updates...', run: () => E.ask('update') }, { l: 'How Many People Use It...', run: () => E.ask('users') }, '-',
      { l: 'Deactivate License', off: true, why: 'Free Edition: there is no license to deactivate.' },
    ] },
  ]
}
