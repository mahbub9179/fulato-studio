/** Dates of a production, in words. */
import { tr } from '../menu/i18n'
import { MILES, type Prod } from './data'

export const day = (s: string) => Math.ceil((new Date(s + 'T23:59:59').getTime() - Date.now()) / 864e5) - 1
export const nextMile = (pr: Prod) => MILES.map((m) => [m, pr.miles?.[m]] as const).filter(([, x]) => x?.due && !x.done).sort((a, b) => a[1]!.due!.localeCompare(b[1]!.due!))[0]
export const dueText = (due: string) => { const n = day(due); return n < 0 ? `${-n} ${tr(n === -1 ? 'day late' : 'days late')}` : n === 0 ? tr('today') : `${n} ${tr(n === 1 ? 'day left' : 'days left')}` }
