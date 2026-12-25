import { Code2, PlugZap } from 'lucide-react'
import type { ComponentType, ReactNode } from 'react'
import { later } from './later'

/** Fulato Studio: the studio is the whole app, with two pages more: scenes made from code, and the AI apps. */
export type StudioPage = { key: string; label: string; icon: ReactNode; Page: ComponentType }
export type ReviewPart = ComponentType<{ pid: string; t: number; ids: string[]; seek: (t: number) => void; save?: () => Promise<unknown>; pro?: boolean }>
const Motion = later<{ pid: string; t: number }>(() => import('./studio/Motion')), Review = later<any>(() => import('./studio/Review'))
/** What this edition adds to the editor's top bar. */
const Tools: ReviewPart = (x) => <>{x.pro && <Motion pid={x.pid} t={x.t} />}<Review {...x} /></>
export const EDITION: { alone: boolean; name: string; pages: StudioPage[]; Review?: ReviewPart } = {
  alone: true, name: 'Fulato Studio', Review: Tools, pages: [{ key: 'scenes', label: 'Scenes', icon: <Code2 size={17} />, Page: later(() => import('./Scenes')) }, { key: 'connect', label: 'Connect AI', icon: <PlugZap size={17} />, Page: later(() => import('./ConnectAI')) }],
}
