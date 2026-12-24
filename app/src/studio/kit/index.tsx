/** The windows of the creator tools, loaded when the first one opens. */
import { lazy, Suspense } from 'react'
import type { P } from '../prod/ui'

const w = (f: () => Promise<any>, n: string) => lazy(async () => ({ default: (await f())[n] as React.ComponentType<any> }))
const more = () => import('./Packs'), pics = () => import('./Graphics'), rec = () => import('./Record'), words = () => import('./Words'), priv = () => import('./Private'), brand = () => import('./Brand'), fix = () => import('./Fix'), auto = () => import('./Auto'), pal = () => import('./Palette')
const ALL: Record<string, React.LazyExoticComponent<any>> = { graphic: w(pics, 'GraphicWin'), device: w(pics, 'DeviceWin'), record: w(rec, 'RecordWin'), room: w(rec, 'RoomWin'), live: w(rec, 'LiveWin'),
  talk: w(words, 'TalkWin'), shorts: w(words, 'ShortsWin'), broll: w(words, 'BrollWin'), bleep: w(words, 'BleepWin'), caps: w(words, 'CapsWin'), dub: w(words, 'DubWin'),
  hide: w(priv, 'PrivateWin'), eyes: w(priv, 'EyesWin'), beat: w(() => import('./Beat'), 'BeatWin'),
  brand: w(brand, 'BrandWin'), fonts: w(brand, 'FontsWin'), thumb: w(() => import('./Thumb'), 'ThumbWin'),
  fix: w(fix, 'FixWin'), small: w(fix, 'SmallWin'), files: w(fix, 'FilesWin'), bench: w(fix, 'BenchWin'),
  after: w(auto, 'AfterWin'), watch: w(auto, 'WatchWin'), bulk: w(auto, 'BulkWin'), shapes: w(auto, 'ShapesWin'),
  shader: w(() => import('./Code'), 'ShaderWin'), packs: w(more, 'PacksWin'), links: w(more, 'LinksWin'),
  cmds: w(pal, 'PaletteWin'), macros: w(pal, 'MacroWin'), history: w(() => import('./Hist'), 'HistWin'), phone: w(() => import('./Phone'), 'PhoneWin') }
export const KITS = Object.keys(ALL)
export default function Kit({ k, ...x }: P & { k: string }) { const C = ALL[k] as any; return <Suspense fallback={null}><C {...x} /></Suspense> }
