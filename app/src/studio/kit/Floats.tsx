/** The windows that stay open beside the editor. */
import { lazy, Suspense } from 'react'
import { unfloat, useFloats } from './store'
const w = (f: () => Promise<any>, n: string) => lazy(async () => ({ default: (await f())[n] as React.ComponentType<any> })), rec = () => import('./Record'), tear = () => import('./Tear')
const ALL: Record<string, React.LazyExoticComponent<any>> = { rec: w(rec, 'RecBar'), tele: w(rec, 'TeleWin'), stock: w(() => import('./Stock'), 'StockWin'), mylib: w(() => import('./Library'), 'LibWin'), pool: w(tear, 'PoolTear'), scopes: w(tear, 'ScopesTear'), console: w(tear, 'ConsoleTear'), viewer: w(tear, 'ViewerTear'), mixer: w(tear, 'MixerTear') }
export default function Floats({ E }: { E: any }) { const l = useFloats((s) => s.l); return <>{l.map((x) => { const C = ALL[x.k] as any; return C ? <Suspense key={x.k} fallback={null}><C E={E} arg={x.arg} close={() => unfloat(x.k)} /></Suspense> : null })}</> }
