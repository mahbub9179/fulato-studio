/** Panels taken out of the editor: each one floats, and can go onto another screen. They are the same panels, working on the same film. */
import { useEffect, useState } from 'react'
import { tr } from '../menu/i18n'
import { ConsoleBody } from '../menu/Dialogs'
import { Float } from './Float'

type T = { E: any; close: () => void }
export const PoolTear = ({ E, close }: T) => <Float id="pool" title="Media Pool" close={close} w={520} h={480}><div className="nle kt-tear is-pool">{E.tear.pool()}</div></Float>
export const ScopesTear = ({ E, close }: T) => <Float id="scopes" title="Scopes" close={close} w={380} h={370}><div className="nle kt-tear is-scopes">{E.tear.scopes()}</div></Float>
export const ConsoleTear = ({ E, close }: T) => <Float id="console" title="Console" close={close} w={460} h={340}><div className="kt-tear is-con"><ConsoleBody E={E} /></div></Float>
export function ViewerTear({ E, close }: T) {
  return <Float id="viewer" title="Viewer" close={close} w={560} h={380}><div className="kt-tear is-view">{E.tear.viewer()}</div>
    <div className="kt-tear-b"><button type="button" className="fm-btn is-main" onClick={() => E.run('play')}>{tr(E.playing ? 'Stop' : 'Play')}</button><button type="button" className="fm-btn" onClick={() => E.run('frameL')}>{tr('One frame back')}</button><button type="button" className="fm-btn" onClick={() => E.run('frameR')}>{tr('One frame forward')}</button></div></Float>
}
export function MixerTear({ E, close }: T) {
  const [box, setBox] = useState<HTMLElement | null>(null), here = E.mode === 'audio' || E.mode === 'deliver' || E.mode === 'photo'
  useEffect(() => { E.tear.mixer(here ? null : box); return () => E.tear.mixer(null) }, [box, here])  // eslint-disable-line react-hooks/exhaustive-deps
  return <Float id="mixer" title="Mixer" close={close} w={520} h={420}><div ref={setBox} className="nle kt-tear is-mix">{here && <p className="fm-p">{tr(E.mode === 'audio' ? 'The mixer is on this page already.' : 'Open the Edit, Cut, Effects or Color page to use the mixer here.')}</p>}</div></Float>
}
