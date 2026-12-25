import { useMemo, useState } from 'react'
import { seenEnd, total, type Aud } from '../../Editor'
import { toast } from '../../api'
import { tr } from '../menu/i18n'
import { pref } from '../menu/prefs'
import { Btn, Check, Win } from '../menu/Win'
import { bytes, codecName, D, fit, fpsOf, frames, fresh, guess, hasCaps, jobsOf, partOf, sizeName, sizeOf, withPreset } from './jobs'
import { doQueue, queueNow } from './queue'
import { Warn } from '../prod/look'
import { Mark } from './RenderSettings'

/** Quick Export: one choice, the facts of the file, and go. */
export function QuickExport({ E, close }: { E: any; close: () => void }) {
  const p = E.p, dur = total(p), l = D.presets.filter((x) => x.quick), [id, setId] = useState(l[0].id), [on, setOn] = useState(true), [aon, setAon] = useState(true), [sub, setSub] = useState(hasCaps(p)), [prx, setPrx] = useState(false), [busy, setBusy] = useState(false)
  const j = useMemo(() => { const f = fresh(p), n = withPreset(p, id, f); return fit({ ...n, on, aon: aon || !on, proxy: prx, srt: sub ? (on ? f.srt || 'burn' : 'srt') : '', ...(on ? {} : { ac: id === 'prores' ? 'pcm' : 'aac' }) }) }, [p, id, on, aon, sub, prx])
  const [a, b] = partOf(p, j, dur), fps = fpsOf(p, j), site = D.presets.find((x) => x.id === j.site), linked = site && (pref<any>('acc') || {})[j.site]
  const rows: [string, string][] = [['Duration', frames(b - a, on ? fps : p.fps || 30)], ['Resolution', on ? sizeName(...sizeOf(p, j)) : tr('No picture')], ['Frame rate', on ? `${fps} fps` : '–'], ['Codec', codecName(j)], ['Est. File Size', bytes(guess(p, j, b - a))]]
  // music that is longer than the pictures: the most common surprise in a finished film
  const seen = seenEnd(p), black = on && seen > 0 && b > seen + 0.5
  const stopThere = () => E.commit({ ...p, audio: (p.audio as Aud[]).filter((x) => x.start < seen - 0.05).map((x) => { const len = x.out - x.in, left = seen - x.start; return len <= left ? x : { ...x, out: +(x.in + left).toFixed(3), fadeOut: Math.max(x.fadeOut || 0, Math.min(1, left / 2)) } }) })
  const go = async () => {
    setBusy(true); await E.saveNow()
    const had = new Set(queueNow().pid === E.pid ? queueNow().l.map((x) => x.id) : []), ok = await doQueue(E.pid, 'add', { jobs: jobsOf(p, E.media, { ...j, meta: { ...j.meta, upload: !!linked } }, dur) })
    const mine = queueNow().l.slice(-1)[0]; if (ok && mine && !had.has(mine.id) && (await doQueue(E.pid, 'start', { ids: [mine.id] }))) { close(); toast(tr('Export started. The Render Queue on the Deliver page shows its progress.')) }
    setBusy(false)
  }
  return <Win title="Quick Export" close={close} onEnter={() => void go()} foot={<><button type="button" className="dv-text" onClick={() => { close(); E.setMode('deliver') }}>{tr('More settings in Deliver')}</button><button type="button" className="dv-text" onClick={() => { close(); E.ask('thumb') }}>{tr('Make a Thumbnail...')}</button><span className="flex-1" /><Warn p={p} media={E.media} ask={() => E.ask('check')} /><Btn l="Cancel" on={close} /><Btn l={busy ? 'Starting…' : 'Export'} main off={busy || (!on && !aon)} on={() => void go()} /></>}>
    <div className="dv-cards" role="radiogroup" aria-label={tr('Export presets')} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (!busy) void go(); return } const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!d) return; e.preventDefault(); const i = (l.findIndex((x) => x.id === id) + d + l.length) % l.length; setId(l[i].id); (e.currentTarget.children[i] as HTMLElement).focus() }}>{l.map((x, i) => <button key={x.id} type="button" role="radio" data-first={!i || undefined} tabIndex={x.id === id ? 0 : -1} aria-checked={x.id === id} onClick={() => setId(x.id)}><span><Mark x={x} size={34} /></span><b>{tr(x.name)}</b></button>)}</div>
    <dl className="dv-facts">{rows.map(([k, v]) => <div key={k}><dt>{tr(k)}</dt><dd>{v}</dd></div>)}</dl>
    {black && <p className="fm-p dv-site">{`${tr('The pictures end at')} ${frames(seen, fps)}, ${tr('the sound goes on. The rest will be black.')} `}<button type="button" onClick={stopThere}>{tr('End the sound with the pictures')}</button></p>}
    <div className="dv-ticks"><Check l="Export Video" v={on} set={(v) => { setOn(v); if (!v) setAon(true) }} /><Check l="Export Audio" v={aon} set={(v) => { setAon(v); if (!v) setOn(true) }} /><span title={hasCaps(p) ? undefined : tr('This timeline has no subtitles.')} data-off={!hasCaps(p) || undefined}><Check l="Export Subtitles" v={sub} set={(v) => hasCaps(p) && setSub(v)} /></span><Check l="Use Proxy Media" v={prx} set={setPrx} /></div>
    {site && <p className="fm-p dv-site">{linked ? `${tr('When it is ready, its card in the Render Queue opens the upload page of')} ${site.name}.` : <>{site.name}: {tr('this account is not switched on, so only the file is made.')} <button type="button" onClick={() => E.ask('prefs', 'accounts')}>{tr('Open Internet Accounts')}</button></>}</p>}
  </Win>
}
