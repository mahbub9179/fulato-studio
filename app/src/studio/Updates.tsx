/** New versions: what is there, install it now, go back, or switch it off. In the window of the menu and on the page Connect AI. */
import { useEffect, useState } from 'react'
import { toast } from '../api'
import { updateDo, updateState, updateUsers, waitForStart, type UpdateState, type Users } from '../updater'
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
/** About how many studios are used, from the public counters of GitHub. Nobody is followed. */
export function useUsers() {
  const [r, setR] = useState<Users | null>(null), [bad, setBad] = useState('')
  const look = () => { setR(null); setBad(''); updateUsers().then(setR).catch((e) => setBad(String(e?.message || e))) }
  useEffect(look, [])
  return { r, bad, look }
}
export function UserNumbers({ u: { r, bad } }: { u: ReturnType<typeof useUsers> }) {
  const day = (s: string, add = 0) => new Date(Date.parse(s) + add * 864e5).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }), num = (n: number) => n.toLocaleString('en-US')
  return <>{!r ? <p className="fm-p" role="status">{bad || tr('Asking GitHub…')}</p> : <>
      <dl className="fm-users">
        {[...r.days].reverse().slice(0, 7).map((d) => <div key={d.from}><dt>{day(d.from)}{d.days > 1 && ` – ${day(d.from, d.days - 1)}`}</dt><dd>{num(d.studios)} {tr(d.days > 1 ? 'studios a day' : d.studios === 1 ? 'studio' : 'studios')}</dd></div>)}
        <div><dt>{tr('Looks for a new version so far')}</dt><dd>{num(r.looks)}</dd></div>
        <div><dt>{tr('Zip files loaded so far')}</dt><dd>{num(r.downloads)}</dd></div>
        <div><dt>{tr('Stars on GitHub')}</dt><dd>{num(r.stars)}</dd></div>
      </dl>
      {!r.days.length && <p className="fm-p">{tr('Counting starts today. From tomorrow on, the number of studios used in a day is here too.')}</p>}
      <p className="fm-p up-small">{tr('A studio looks for a new version once a day, and GitHub counts that. Studios without internet or with updates switched off are missing, and versions up to 1.2.0 are counted at every start. No names, no addresses, nobody is followed.')}</p></>}</>
}
