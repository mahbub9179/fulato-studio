import { useEffect, useSyncExternalStore } from 'react'
import type { Target } from './edit'

/** What the pages show on the viewer besides the finished picture. Kept out of the project: it is never saved. */
export type View = {
  /** the node being worked on (`pic` = the clip or overlay it is seen on), and how to show it */
  node?: { pic: string; id: string; m: 'out' | 'key' | 'high'; target: Target }
  /** the tool drawn on the picture: window handles, color picker, brush, tracker box, a point setting, a list of points */
  tool?: '' | 'win' | 'pick' | 'paint' | 'point' | 'pts' | 'anchor'
  /** a tool of the Cut page asked for from elsewhere */
  want?: 'script' | 'angles'
  /** the chosen 3D object */
  obj?: string
  win?: number; param?: string
  /** what the next click with the color picker does */
  picked?: (c: [number, number, number], add: 'set' | 'add' | 'sub', at: [number, number]) => void
  brush?: { m: 'paint' | 'erase' | 'clone' | 'blur' | 'restore'; s: number; c: string; op: number; soft: number; str: number; dx?: number; dy?: number; whole: boolean; /** what a pen pressed harder changes */ pr?: 'size' | 'soft' | 'off' }
  /** Deliver: the size of the file, and how the picture is brought to it */
  out?: { w: number; h: number; scale: string } | null
  /** a still wiped over the picture */
  wipe?: { url: string; m: 'v' | 'h' | 'd' | 'mix'; at: number } | null
  /** which tab each part of a page is on: the buttons at the top of the page show and change it too */
  tabs?: Record<string, string>
}
let v: View = {}
const subs = new Set<() => void>()
export const getView = () => v
export const setView = (x: Partial<View>) => { v = { ...v, ...x }; subs.forEach((f) => f()) }
export const putTab = (k: string, x: string) => { if (v.tabs?.[k] !== x) setView({ tabs: { ...v.tabs, [k]: x } }) }
export const useView = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f) }, getView)
/** A tab that the page strip can change as well. */
export function useTab<T extends string>(k: string, first: T): [T, (x: T) => void] {
  const x = useView().tabs?.[k] as T | undefined
  useEffect(() => { if (getView().tabs?.[k] === undefined) putTab(k, first) }, [k]) // eslint-disable-line react-hooks/exhaustive-deps
  return [x ?? first, (y) => putTab(k, y)]
}
