import type { Clip, Media, Project, Sel } from '../Editor'
import type { LiveOpts } from '../gfx/live'
import type { GNode, Graph } from '../gfx/graph'
import type { Ed, Target } from './edit'

/** Everything a page needs to work on one graph. */
export type Work = {
  ed: Ed; p: Project; media: Record<string, Media>; setMedia: (f: (m: Record<string, Media>) => Record<string, Media>) => void
  /** film time, and the time inside what is being worked on */ t: number; local: number; dur: number; fps: number
  target: Target; setTarget: (t: Target) => void; g: Graph
  sel: string[]; setSel: (ids: string[]) => void
  /** the chosen node, with its shared settings */ node?: GNode
  /** changes the chosen node: while dragging, or at once */ live: (c: Partial<GNode>) => void; now: (c: Partial<GNode>) => void
  /** the clip or overlay seen on the viewer */ pic: string; clip?: Clip; start: number
  optsOf: () => LiveOpts | null; aspect: number
  seek: (t: number) => void; playing: boolean; setSelItem: (s: Sel) => void; selItem: Sel; mob: boolean
}
