/** Who else has this project open. Fulato Studio on the PC is the meeting point, so it works for every browser and phone that is signed in to it. */
import { useEffect, useState } from 'react'
import { api, post } from '../../api'

export type Here = { others: { name: string; same: boolean }[]; newer: string }
const NONE: Here = { others: [], newer: '' }, boot = Math.floor(Date.now() / 1000) % 1e8
/** One name for each browser tab; it stays the same when the page is loaded again. */
const me = (() => { const n = Math.random().toString(36).slice(2, 12).padEnd(6, '0'); try { const o = sessionStorage.getItem('fulato.win') || n; sessionStorage.setItem('fulato.win', o); return o } catch { return n } })()
/** Asks every twenty seconds. It tells how often this window saved and read the film: a save of another window after both means it was changed there. */
export function useHere(pid: string, saves: number, loads: number): Here {
  const [h, setH] = useState<Here>(NONE)
  useEffect(() => {
    let off = false, id: any = 0
    const ask = async () => { try { const r = await post('/api/video/studio/prod/here', { project: pid, win: me, saves, loads: boot + loads }); if (!off) setH({ others: r.others || [], newer: r.newer || '' }) } catch { if (!off) setH(NONE) } if (!off) id = setTimeout(ask, document.hidden ? 60000 : 20000) }
    id = setTimeout(ask, 400); return () => { off = true; clearTimeout(id) }
  }, [pid, saves, loads])
  // a window that is closed says goodbye too; keepalive lets the message out after the page is gone
  useEffect(() => { const bye = () => { void api('/api/video/studio/prod/here', { method: 'POST', body: JSON.stringify({ project: pid, win: me, bye: true }), keepalive: true }).catch(() => {}) }; window.addEventListener('pagehide', bye); return () => window.removeEventListener('pagehide', bye) }, [pid])
  useEffect(() => () => { void post('/api/video/studio/prod/here', { project: pid, win: me, bye: true }).catch(() => {}) }, [pid])
  return h
}
