/** Shortcut trainer: a click on a tool with the mouse shows, for a moment, the keys that do the same. */
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { KEY_ACTIONS } from '../menu/keys'
import { tr } from '../menu/i18n'
import { did } from './macro'
import { useKept } from './store'

const T: [RegExp, string][] = [[/^undo/i, 'undo'], [/^redo/i, 'redo'], [/^split every track/i, 'splitAll'], [/^split at/i, 'split'], [/^delete left/i, 'trimL'], [/^delete right/i, 'trimR'], [/^delete the selected/i, 'del'], [/^freeze frame/i, 'freeze'], [/^add text at/i, 'text'], [/^add a marker/i, 'mark'], [/^snap to/i, 'snap'], [/^dynamic trim/i, 'dyn'], [/^zoom to fit the whole/i, 'zoomFit'], [/^zoom out$/i, 'zoomOut'], [/^zoom in$/i, 'zoomIn'], [/^play \/ pause/i, 'play'],
  [/^go to start/i, 'home'], [/^go to end/i, 'end'], [/^next frame/i, 'frameR'], [/^previous frame/i, 'frameL'], [/^loop playback/i, 'loop'], [/^full screen preview/i, 'full'], [/^before \/ after/i, 'compare'], [/^every tool,/i, 'toolbox'], [/^insert the marked/i, 'insert'], [/^overwrite:/i, 'overwrite'], [/^quick export/i, 'quick'],
  [/^selection/i, 'select'], [/^razor|^blade/i, 'razor'], [/^roll/i, 'roll'], [/^slip/i, 'slip'], [/^slide\b/i, 'slide'], [/^trim edit/i, 'trim'], [/^rate stretch/i, 'stretch'], [/^track forward/i, 'track'], [/^hand/i, 'hand'], [/^zoom tool/i, 'zoom']]
const PG: Record<string, string> = { media: 'pgMedia', cut: 'pgCut', edit: 'pgEdit', effects: 'pgFusion', color: 'pgColor', audio: 'pgFair', deliver: 'pgDel' }
export function actOf(b: HTMLElement, mode: string): string {
  if (b.closest('.nle-pagebar')) return PG[mode] || ''
  if (b.closest('.fm-list,.fm-bar,.fm-win,.kt-float')) return ''
  const n = (b.getAttribute('title') || b.getAttribute('aria-label') || '').trim(); return T.find(([r]) => r.test(n))?.[1] || ''
}
export default function Trainer({ E }: { E: any }) {
  const [on] = useKept('trainer', false), [say, setSay] = useState<{ l: string; k: string; n: number } | null>(null), e = useRef(E), h = useRef<any>(0); e.current = E
  useEffect(() => {
    const f = (x: MouseEvent) => {
      const b = (x.target as HTMLElement).closest?.<HTMLElement>('.nle button'); if (!b || (b as HTMLButtonElement).disabled) return
      const id = actOf(b, ''), a = KEY_ACTIONS.find((q) => q[0] === id); if (a) did(a[0], a[1])  // a macro that is being recorded wants to know too
      if (!on || x.detail === 0) return
      setTimeout(() => { const i = id || actOf(b, e.current.mode), q = KEY_ACTIONS.find((y) => y[0] === i), k = i && e.current.keyOf(i); if (!q || !k) return; clearTimeout(h.current); setSay({ l: q[1], k, n: Date.now() }); h.current = setTimeout(() => setSay(null), 2600) }, b.closest('.nle-pagebar') ? 80 : 0)
    }
    addEventListener('click', f, true); return () => { removeEventListener('click', f, true); clearTimeout(h.current) }
  }, [on])
  return say && createPortal(<div key={say.n} className="nle fm-root kt-train" role="status"><span>{tr(say.l)}</span><kbd>{say.k}</kbd></div>, document.body)
}
/** The picture as people with another color vision see it (Machado, Oliveira and Fernandes 2009, full strength). */
const CV: Record<string, string> = { prot: '0.152286 1.052583 -0.204868 0 0 0.114503 0.786281 0.099216 0 0 -0.003882 -0.048116 1.051998 0 0 0 0 0 1 0', deut: '0.367322 0.860646 -0.227968 0 0 0.280085 0.672501 0.047413 0 0 -0.011820 0.042940 0.968881 0 0 0 0 0 1 0', trit: '1.255528 -0.076749 -0.178779 0 0 -0.078411 0.930809 0.147602 0 0 0.004733 0.691367 0.303900 0 0 0 0 0 1 0' }
export const ColorVision = () => createPortal(<svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden><defs>{Object.entries(CV).map(([k, v]) => <filter key={k} id={`fl-cb-${k}`} colorInterpolationFilters="linearRGB" x="0" y="0" width="100%" height="100%"><feColorMatrix type="matrix" values={v} /></filter>)}</defs></svg>, document.body)
