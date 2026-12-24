/** The buttons at the top of each page that open and close its panels, and the bar with the pages at the bottom. */
import { AudioLines, Blend, Copy, Crosshair, Diamond, FastForward, Gauge, GalleryHorizontalEnd, HardDrive, House, Images, Layers, LibraryBig, ListVideo, Mic, Move, Palette, Pipette, Scan, Settings, SlidersHorizontal, SlidersVertical, Smartphone, Sparkles, Spline, Tag, Type, type LucideIcon } from 'lucide-react'
import type { LTab, Mode } from '../Editor'
import { emit } from './menu/bus'
import { tr, useLang } from './menu/i18n'
import { PAGE_NAMES } from './menu/menus'
import { putTab, useView } from './view'
import './shell.css'

type Btn = { l: string; ic: LucideIcon; on: boolean; go: () => void; tip?: string }
export type StripCtx = { mode: Mode; hide: Record<string, boolean | undefined>; setHide: (k: string, v: boolean) => void; ltab: LTab; setLtab: (t: LTab) => void; mixer: boolean; setMixer: (v: boolean) => void }

function buttons(c: StripCtx, tabs: Record<string, string>): { l: Btn[]; r: Btn[] } {
  /** A button for a panel, or for one tab of it: pressed while that is what you see, and pressing it again puts the panel away. */
  const pane = (k: string, l: string, ic: LucideIcon, is = true, show?: () => void, tip?: string): Btn => ({ l, ic, tip, on: !c.hide[k] && is, go: () => { if (!c.hide[k] && is) return c.setHide(k, true); c.setHide(k, false); show?.() } })
  const tab = (k: string, part: string, val: string, def: string, l: string, ic: LucideIcon, tip?: string) => pane(k, l, ic, (tabs[part] ?? def) === val, () => putTab(part, val), tip)
  const lib = (t: LTab, l: string, ic: LucideIcon) => pane('L', l, ic, c.ltab === t, () => c.setLtab(t))
  const flag = (part: string, l: string, ic: LucideIcon, tip?: string, def = ''): Btn => { const on = (tabs[part] ?? def) === '1'; return { l, ic, tip, on, go: () => putTab(part, on ? '' : '1') } }
  switch (c.mode) {
    case 'media': return { l: [pane('L', 'Media Storage', HardDrive), tab('R', 'media', 'tools', 'info', 'Clone Tool', Copy, 'Copy a card or folder and check every file'), pane('B', 'Media Pool', GalleryHorizontalEnd)], r: [tab('R', 'media', 'info', 'info', 'Metadata', Tag), tab('R', 'media', 'attr', 'info', 'Inspector', SlidersHorizontal, 'Clip attributes of the chosen file')] }
    case 'cut': return { l: [lib('media', 'Media Pool', GalleryHorizontalEnd), flag('cut.bin', 'Sync Bin', Scan, 'What the other cameras saw at this moment'), lib('trans', 'Transitions', Blend), lib('text', 'Titles', Type), lib('effects', 'Effects', Sparkles)],
      r: [{ l: 'Fast Review', ic: FastForward, on: tabs['cut.fast'] === '1', go: () => emit('cut', 'fast'), tip: 'Plays every clip in about four seconds' }, { l: 'Smart Reframe', ic: Smartphone, on: false, go: () => emit('open', ['reframe']), tip: 'A new shape that keeps the subject in the picture' }] }
    case 'edit': return { l: [lib('media', 'Media Pool', GalleryHorizontalEnd), lib('effects', 'Effects Library', LibraryBig)], r: [{ l: 'Mixer', ic: SlidersVertical, on: c.mixer, go: () => c.setMixer(!c.mixer) }, pane('R', 'Inspector', SlidersHorizontal)] }
    case 'effects': { const cat = tabs.fxcat ?? 'all', other = cat === 'pool' || cat === 'tmpl'
      return { l: [tab('L', 'fxcat', 'pool', 'all', 'Media Pool', GalleryHorizontalEnd), pane('L', 'Effects', Sparkles, !other, () => putTab('fxcat', 'all')), tab('L', 'fxcat', 'tmpl', 'all', 'Templates', Layers)],
        r: [...([['curve', 'Spline', Spline], ['sheet', 'Keyframes', Diamond]] as const).map(([k, l, ic]) => ({ l, ic, on: !c.hide.B && tabs.fx === k, go: () => { putTab('fx', !c.hide.B && tabs.fx === k ? 'graph' : k); c.setHide('B', false) } })), pane('R', 'Inspector', SlidersHorizontal)] } }
    case 'color': { const pal = (k: string, l: string, ic: LucideIcon, tip: string): Btn => { const on = !c.hide.B && tabs.palB === k; return { l, ic, tip, on, go: () => { if (on) return putTab('palB', 'curves'); c.setHide('B', false); emit('color', { do: 'open', k }) } } }
      return { l: [tab('L', 'color', 'stills', 'stills', 'Gallery', Images), tab('L', 'color', 'luts', 'stills', 'LUTs', Palette), tab('L', 'color', 'vers', 'stills', 'Color Grades', ListVideo)], r: [pal('track', 'Tracker', Crosshair, 'Follow something in the picture'), pal('qual', 'Keying', Pipette, 'Choose a part of the picture by its color'), pal('size', 'Sizing', Move, 'Move, size and turn the picture')] } }
    case 'audio': return { l: [lib('media', 'Media Pool', GalleryHorizontalEnd), lib('audio', 'Sound Library', AudioLines)], r: [pane('R', 'Mixer', SlidersVertical), { ...flag('au.loud', 'Meters', Gauge, 'Loudness and true peak', '1'), on: !c.hide.R && (tabs['au.loud'] ?? '1') === '1', go: () => { const on = !c.hide.R && (tabs['au.loud'] ?? '1') === '1'; if (!on) c.setHide('R', false); putTab('au.loud', on ? '' : '1') } }, flag('au.adr', 'ADR', Mic, 'Speak lines again to the picture, take by take'), { ...flag('au.win', 'Inspector', SlidersHorizontal, 'EQ, dynamics and effects of the chosen clip or track'), go: () => emit('audio', { do: 'inspect' }) }] }
    case 'deliver': return { l: [pane('L', 'Render Settings', SlidersHorizontal)], r: [pane('R', 'Render Queue', ListVideo)] }
    default: return { l: [], r: [] }
  }
}
export function Strip({ side, c }: { side: 'l' | 'r'; c: StripCtx }) {
  const l = buttons(c, useView().tabs || {})[side]; useLang()
  if (!l.length) return null
  return <div className="ps" role="toolbar" aria-label={side === 'l' ? tr('Panels on the left') : tr('Panels on the right')}>{l.map((b) => <button key={b.l} type="button" className="ps-b" aria-pressed={b.on} title={b.tip ? `${tr(b.l)}: ${tr(b.tip)}` : tr(b.l)} onClick={b.go}><b.ic size={15} strokeWidth={1.8} /><span>{tr(b.l)}</span></button>)}</div>
}
export function PageBar({ mode, pick, pages, busy }: { mode: Mode; pick: (m: Mode) => void; pages: [Mode, LucideIcon, string][]; busy?: boolean }) {
  useLang()
  return <footer className="pb">
    <span className="pb-app">Fulato Studio</span>
    <nav role="tablist" aria-label={tr('Pages')} className="nle-pagebar">{pages.map(([k, Ic, d]) => <button key={k} role="tab" aria-selected={mode === k} title={tr(d)} onClick={() => pick(k)}><Ic size={17} strokeWidth={1.7} /><span>{tr(PAGE_NAMES[k])}</span></button>)}</nav>
    <span className="pb-r"><button type="button" className="nle-icon" title={tr('Home: Project Manager')} aria-label={tr('Project Manager')} disabled={busy} onClick={() => emit('open', ['pm'])}><House size={17} /></button><button type="button" className="nle-icon" title={`${tr('Project Settings')} (Shift+9)`} aria-label={tr('Project Settings')} onClick={() => emit('open', ['pset'])}><Settings size={17} /></button></span>
  </footer>
}
