/** The windows of the Production menu, loaded when the first one opens. */
import { lazy, Suspense } from 'react'
import type { P } from './ui'

const w = (f: () => Promise<any>, n: string) => lazy(async () => ({ default: (await f())[n] as React.ComponentType<any> }))
const story = () => import('./Story'), cuts = () => import('./Cuts'), shots = () => import('./Shots'), stages = () => import('./Stages'), trims = () => import('./Trims'), sound = () => import('./Sound'), names = () => import('./Credits'), looks = () => import('./Looks'), check = () => import('./Check'), subs = () => import('./SubTools'), hand = () => import('./Turnover'), legal = () => import('./Legal'), plan = () => import('./Plan'), board = () => import('./Board')
const ALL: Record<string, React.LazyExoticComponent<any>> = { board: w(board, 'BoardWin'), paper: w(story, 'ScriptWin'), story: w(story, 'StoryWin'), shots: w(shots, 'ShotLog'), cutpoint: w(cuts, 'EditPoint'), stages: w(stages, 'StagesWin'), split: w(trims, 'SplitWin'), weave: w(trims, 'WeaveWin'), dlg: w(sound, 'SoundWin'), credits: w(names, 'CreditsWin'), palette: w(looks, 'PaletteWin'), takes: w(looks, 'TakesWin'), check: w(check, 'CheckWin'), subs: w(subs, 'SubsWin'), hand: w(hand, 'TurnoverWin'), rights: w(legal, 'RightsWin'), plan: w(plan, 'PlanWin'), slow: w(plan, 'SlowWin') }
export const PRODS = Object.keys(ALL)
export default function Prod({ k, ...x }: P & { k: string }) { const C = ALL[k] as any; return <Suspense fallback={null}><C {...x} /></Suspense> }
