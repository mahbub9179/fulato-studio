import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { post } from '../../api'
import { tr } from '../menu/i18n'
import { Btn, Row, Win } from '../menu/Win'
import { PROD } from './data'

/** Asks for the password of a project before it opens. It goes to the engine once and is kept nowhere. */
export function openLocked(pid: string): Promise<boolean> {
  return new Promise((done) => { const root = createRoot(document.createElement('div')), end = (v: boolean) => { root.unmount(); done(v) }; root.render(<Key pid={pid} end={end} />) })
}
function Key({ pid, end }: { pid: string; end: (v: boolean) => void }) {
  const [v, setV] = useState(''), [bad, setBad] = useState(''), [busy, setBusy] = useState(false)
  const go = async () => { if (!v || busy) return; setBusy(true); try { await post(PROD + 'unlock', { project: pid, password: v }); end(true) } catch (e: any) { setBad(String(e?.message || e)); setV(''); setBusy(false) } }
  return <Win title="This Project Is Locked" close={() => end(false)} size="is-s" onEnter={() => void go()} foot={<><Btn l="Cancel" on={() => end(false)} /><Btn l="Open" main off={!v || busy} on={() => void go()} /></>}>
    <Row l="Password"><input type="password" data-first autoComplete="off" aria-label={tr('Password')} aria-invalid={!!bad} value={v} onChange={(e) => { setV(e.target.value); setBad('') }} />{bad && <small role="alert" style={{ color: '#ff9a8a' }}>{tr(bad)}</small>}</Row></Win>
}
