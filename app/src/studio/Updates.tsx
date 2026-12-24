/** New versions: what is there, install it now, go back, or switch it off. In the window of the menu and on the page Connect AI. */
import { useEffect, useState } from 'react'
import { toast } from '../api'
import { updateDo, updateState, waitForStart, type UpdateState } from '../updater'
import { tr } from './menu/i18n'

export function useUpdate(lookNow: boolean) {
  const [r, setR] = useState<UpdateState | null>(null), [bad, setBad] = useState(''), [now, setNow] = useState('')
  const go = (p: Promise<UpdateState>) => p.then((x) => { setR(x); setBad('') }).catch((e) => setBad(String(e?.message || e)))
  const look = () => { setR(null); void go(updateDo('look')) }
  useEffect(() => {
    if (lookNow) look(); else void go(updateState())
    const t = setInterval(() => { void updateState().then((x) => setR((o) => (o ? x : o))).catch(() => {}) }, 3000)
    return () => clearInterval(t)
  }, [])
  const put = async (what: 'install' | 'back') => {
    if (!r) return
    try {
      await updateDo(what); setNow(tr('The studio starts again. This page comes back by itself, in a few minutes at most.'))
      if (await waitForStart(r.version) !== r.version) return location.reload()
      setNow(''); void go(updateState()); toast(tr('The version stayed the same. The reason is written here.'), false)
    } catch (e) { setNow(''); setBad(String((e as Error)?.message || e)) }
  }
  const say = bad || now || (!r ? tr('Looking for a new version…') : r.step ? `${tr(r.step)}, ${r.pct} %` : r.ready ? `${tr('Version')} ${r.ready} ${tr('is loaded and checked. It goes in by itself when nobody works with the studio, or now.')}`
    : r.error ? r.error : r.new ? `${tr('A new version is there:')} ${r.new}.` : `${tr(lookNow ? 'You have the newest version:' : 'You have version')} ${r.version}.`)
  return { r, now, say, look, put, auto: (on: boolean) => void go(updateDo('auto', on)) }
}
export function UpdateText({ u }: { u: ReturnType<typeof useUpdate> }) {
  const { r, now } = u
  return <><p className="fm-p" role="status">{u.say}</p>
    {r?.skipped && !now && <p className="fm-p">{tr('Version')} {r.skipped.version} {tr('was not kept.')} {r.skipped.why}</p>}
    {r?.notes && !now && <pre className="up-notes">{r.notes}</pre>}
    {r && !now && <label className="cr-check"><input type="checkbox" checked={r.auto} onChange={(e) => u.auto(e.target.checked)} />{tr('Install new versions by themselves')}</label>}
    <p className="fm-p up-small">{tr('Projects, settings and media stay as they are. The version before is kept, so you can go back.')}</p></>
}
