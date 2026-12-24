import type { Clip, Media, Mode, Ovl, Project, Sel } from '../Editor'
/** What the editor hands to the studio's pages. */
export type Host = {
  page: Mode; slots: Record<string, HTMLElement | null>; pid: string; p: Project; media: Record<string, Media>; setMedia: React.Dispatch<React.SetStateAction<Record<string, Media>>>
  t: number; dur: number; playing: boolean; sel: Sel; setSel: (s: Sel) => void; setP: (p: any) => void; commit: (next: Project, before?: Project) => void
  pRef: React.MutableRefObject<Project | null>; tRef: React.MutableRefObject<number>; mob: boolean; stage: React.RefObject<HTMLElement | null>
  seek: (t: number) => void; busy: string; setBusy: (x: string) => void; derive: (mid: string, op: string, at: number, label: string, to?: number) => Promise<[string, Media] | null | undefined>
  addMedia: (mid: string, m: Media, extra?: Partial<Clip>) => void; addOverlay: (mid: string, m: Media) => void; split: () => void
  doExport: (quality: string, range?: [number, number], opts?: any, shapes?: string[]) => void; placePart: (mid: string, a: number, b: number, how: any) => boolean
  setMode: (m: Mode) => void; play: () => void; rate: (r: number) => void; openSource: (id: string, at?: number) => void; exporting: boolean; zoomFit: () => void; saveNow: () => Promise<void>
  /** the small mixer beside the timeline of the Cut and Edit pages */ mixer?: boolean; /** the sound track a voice recording goes to */ arm?: number | null; setArm?: (v: number | null) => void; recording?: boolean; setMixer?: (v: boolean) => void; setDual?: (v: boolean) => void
}
export type { Clip, Media, Mode, Ovl, Project, Sel }
