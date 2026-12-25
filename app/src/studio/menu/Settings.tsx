/** Project Settings and Preferences. Both windows are drawn from fulato_studio/studioset.json: a new setting needs a line there and nothing here. */
import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, CircleCheck, ExternalLink, Folder, FolderPlus, Loader2, Plus, RefreshCw, Search, X } from 'lucide-react'
import DELIVER from '../../../../fulato_studio/deliver.json'
import { api, post, toast } from '../../api'
import { TRANS } from '../../Editor'
import { LANGS, tr } from './i18n'
import { KEY_ACTIONS, keyLabel, loadKeys } from './keys'
import { keySheet, KNOBS, learnMidi, midiInputs, padNames } from './midi'
import { PDEF, SETS, setOf, setPrefs, UDEF, usePrefs, type SetItem, type SetPage } from './prefs'
import { Btn, Win } from './Win'
import { kit } from '../kit/data'
import { emit } from './bus'

type Rec = Record<string, any>
type Ctx = { v: Rec; set: (c: Rec) => void; sys: any; E: any }
const err = (e: any) => toast(String(e?.message || e), false)
const LOUD = (DELIVER as any).loudness as Record<string, { name: string; i: number; tp: number }>
export const SITES = [{ id: 'youtube', name: 'YouTube', url: 'https://studio.youtube.com', col: '#ff3d3d' }, { id: 'tiktok', name: 'TikTok', url: 'https://www.tiktok.com/upload', col: '#25f4ee' }, { id: 'vimeo', name: 'Vimeo', url: 'https://vimeo.com/upload', col: '#1ab7ea' }] as const

/** Choosing a folder of the PC that runs Fulato Studio (a browser cannot give a folder's path). */
export function FolderPick({ at, done, close }: { at: string; done: (p: string) => void; close: () => void }) {
  const [d, setD] = useState<any>(null), [name, setName] = useState<string | null>(null)
  const go = (path: string, make?: string): Promise<void> => post('/api/video/studio/folders', { path, ...(make ? { make } : {}) }).then((r) => { setD(r); setName(null) }).catch((e) => { if (!d && path) return go(''); err(e); if (!d) close() })
  useEffect(() => { void go(at) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="fm-folder" role="group" aria-label={tr('Choose a folder')}>
    <div className="fm-folder-h"><button type="button" className="nle-icon" aria-label={tr('Up one folder')} title={tr('Up one folder')} disabled={!d || d.up === null || d.up === undefined} onClick={() => void go(d.up)}><ChevronLeft size={16} /></button><b title={d?.path}>{d?.path || tr('This PC')}</b>
      <button type="button" className="nle-icon" aria-label={tr('New folder')} title={tr('New folder')} disabled={!d?.path} onClick={() => setName('')}><FolderPlus size={15} /></button></div>
    {name !== null && <div className="fm-row-c fm-folder-n"><input type="text" autoFocus aria-label={tr('Name of the new folder')} placeholder={tr('Name of the new folder')} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) void go(d.path, name.trim()) }} /><Btn l="Make" off={!name.trim()} on={() => void go(d.path, name.trim())} /></div>}
    <div className="fm-folder-l scroll-thin">{!d ? <p className="fm-p">{tr('Loading…')}</p> : d.dirs.length ? d.dirs.map((x: any) => <button type="button" key={x.path} onClick={() => void go(x.path)}><Folder size={14} /><span>{x.name}</span></button>) : <p className="fm-p">{tr('No folders inside.')}</p>}</div>
    <div className="fm-folder-f"><small>{d?.free ? `${Math.round(d.free / 1024 ** 3)} GB ${tr('free')}` : ''}</small><Btn l="Cancel" on={close} /><Btn l="Use This Folder" main off={!d?.path} on={() => done(d.path)} /></div></div>
}
function Dir({ i, c }: { i: SetItem; c: Ctx }) {
  const [open, setOpen] = useState(false), v = String(c.v[i.k] || '')
  return <><span className="fm-path" title={v}>{v || tr(i.ph || 'Not chosen')}</span><Btn l="Choose…" on={() => setOpen(!open)} />{v && <Btn l="Clear" on={() => c.set({ [i.k]: '' })} />}
    {open && <FolderPick at={v} close={() => setOpen(false)} done={(p) => { c.set({ [i.k]: p }); setOpen(false) }} />}</>
}
function Dirs({ i, c }: { i: SetItem; c: Ctx }) {
  const [open, setOpen] = useState(false), l = (c.v[i.k] || []) as string[]
  return <div className="fm-dirs">{l.map((p) => <div key={p}><Folder size={14} /><span title={p}>{p}</span><button type="button" className="nle-icon" aria-label={`${tr('Remove')} ${p}`} title={tr('Remove')} onClick={() => c.set({ [i.k]: l.filter((x) => x !== p) })}><X size={14} /></button></div>)}
    {!l.length && <small>{tr('No folder added yet.')}</small>}<button type="button" className="fm-btn" onClick={() => setOpen(!open)}><Plus size={14} />{tr('Add Folder')}</button>
    {open && <FolderPick at="" close={() => setOpen(false)} done={(p) => { if (!l.includes(p)) c.set({ [i.k]: [...l, p] }); setOpen(false) }} />}</div>
}
function Res({ i, c }: { i: SetItem; c: Ctx }) {
  const v = String(c.v[i.k]), known = i.o!.some(([k]) => k === v), [own, setOwn] = useState(!known), [w, h] = v.split('x'), put = (a: string, b: string) => c.set({ [i.k]: `${a.replace(/\D/g, '').slice(0, 4)}x${b.replace(/\D/g, '').slice(0, 4)}` })
  return <><select aria-label={tr(i.l)} value={own ? '+' : v} onChange={(e) => { if (e.target.value === '+') return setOwn(true); setOwn(false); c.set({ [i.k]: e.target.value }) }}>{i.o!.map(([k, l]) => <option key={k} value={k}>{tr(l)}</option>)}<option value="+">{tr('Custom')}</option></select>
    {own && <span className="fm-num"><input type="text" inputMode="numeric" aria-label={tr('Width')} value={w} onChange={(e) => put(e.target.value, h)} /><small>x</small><input type="text" inputMode="numeric" aria-label={tr('Height')} value={h} onChange={(e) => put(w, e.target.value)} /><small>{tr('pixels')}</small></span>}
    {badRes(v) && <small className="is-bad">{tr('Each side from 64 to 7680 pixels, and not longer than five times the other.')}</small>}</>
}
const badRes = (v: string) => { const [w, h] = v.split('x').map(Number); return !(w >= 64 && h >= 64 && w <= 7680 && h <= 7680 && w / h >= 0.2 && w / h <= 5) }
function Device({ i, c, kind }: { i: SetItem; c: Ctx; kind: 'audioinput' | 'audiooutput' }) {
  const [l, setL] = useState<MediaDeviceInfo[]>([]), look = () => navigator.mediaDevices?.enumerateDevices?.().then((x) => setL(x.filter((d) => d.kind === kind && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications'))).catch(() => {})
  useEffect(() => { void look(); navigator.mediaDevices?.addEventListener?.('devicechange', look); return () => navigator.mediaDevices?.removeEventListener?.('devicechange', look) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const named = l.some((d) => d.label), v = String(c.v[i.k] || ''), out = kind === 'audiooutput', can = !out || 'setSinkId' in HTMLMediaElement.prototype
  return <><select aria-label={tr(i.l)} disabled={!can} value={v} onChange={(e) => c.set({ [i.k]: e.target.value })}><option value="">{tr('System default')}</option>{l.filter((d) => d.label).map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label}</option>)}{v && !l.some((d) => d.deviceId === v) && <option value={v}>{tr('A device that is not connected now')}</option>}</select>
    {!can ? <small>{tr('This browser always plays through the system speakers.')}</small> : !named && <><Btn l="Show Device Names" on={() => { navigator.mediaDevices.getUserMedia({ audio: true }).then((s) => { s.getTracks().forEach((t) => t.stop()); void look() }).catch(() => toast('The microphone is not allowed for this page.', false)) }} /><small>{tr('The browser shows the names after you allow the microphone once.')}</small></>}</>
}
function Monitor({ i, c }: { i: SetItem; c: Ctx }) {
  const [l, setL] = useState<any[]>([]), can = 'getScreenDetails' in window, v = String(c.v[i.k] || ''), key = (s: any) => [s.availLeft, s.availTop, s.availWidth, s.availHeight].join(',')
  const look = () => (window as any).getScreenDetails().then((d: any) => setL(d.screens)).catch(() => toast('The browser did not allow it to see the monitors.', false))
  return <><select aria-label={tr(i.l)} value={v} onChange={(e) => c.set({ [i.k]: e.target.value })}><option value="">{tr('A window you place yourself')}</option>{l.map((s, n) => <option key={n} value={key(s)}>{s.label || `${tr('Monitor')} ${n + 1}`} ({s.width} x {s.height}{s.isPrimary ? `, ${tr('main')}` : ''})</option>)}{v && !l.some((s) => key(s) === v) && <option value={v}>{tr('The monitor chosen before')}</option>}</select>{can && !l.length && <Btn l="Find Monitors" on={look} />}</>
}
function Midi({ i, c }: { i: SetItem; c: Ctx }) {
  const m = (c.v[i.k] || {}) as Record<string, string>, [ins, setIns] = useState<string[] | null>(null), [wait, setWait] = useState(''), [bad, setBad] = useState('')
  useEffect(() => { let on = true; midiInputs((l) => { if (on) setIns(l) }).catch((e) => { if (on) { setIns([]); setBad(e.message) } }); return () => { on = false } }, [])
  useEffect(() => { if (!wait) return; return learnMidi((key) => { const n = { ...m }; for (const k of Object.keys(n)) if (n[k] === wait || k === key) delete n[k]; n[key] = wait; c.set({ [i.k]: n }); setWait('') }) }, [wait]) // eslint-disable-line react-hooks/exhaustive-deps
  const [pads, setPads] = useState<string[]>([]), [more, setMore] = useState<string[]>([]); useEffect(() => { const f = () => setPads(padNames()); f(); addEventListener('gamepadconnected', f); addEventListener('gamepaddisconnected', f); return () => { removeEventListener('gamepadconnected', f); removeEventListener('gamepaddisconnected', f) } }, [])
  const shown = KEY_ACTIONS.filter((a) => FIRST.includes(a[0]) || more.includes(a[0]) || Object.values(m).includes(a[0])), sheet = () => { const k = loadKeys(), u = URL.createObjectURL(new Blob([keySheet(KEY_ACTIONS.map(([id, l, g]) => [g, l, (k[id] || []).map(keyLabel).join('  '), id]))], { type: 'text/csv' })), e = document.createElement('a'); e.href = u; e.download = 'Fulato shortcuts.csv'; e.click(); setTimeout(() => URL.revokeObjectURL(u), 4000) }
  const of = (a: string) => Object.keys(m).find((k) => m[k] === a), row = (a: string, l: string) => { const k = of(a); return <div key={a}><span>{tr(l)}</span>{k && <button type="button" className="fm-btn" aria-label={`${tr('Clear')} ${tr(l)}`} onClick={() => { const n = { ...m }; delete n[k]; c.set({ [i.k]: n }) }}>{tr('Clear')}</button>}<button type="button" className="fm-key" data-wait={wait === a || undefined} onClick={() => setWait(wait === a ? '' : a)}>{wait === a ? tr('Move the control…') : k ? <kbd>{k.replace(/^c(\d+)\.(\d+)$/, `${tr('Knob')} $2`).replace(/^n(\d+)\.(\d+)$/, `${tr('Button')} $2`).replace(/^p(\d+)\.a(\d+)$/, `${tr('Stick')} $2`).replace(/^p(\d+)\.b(\d+)$/, `${tr('Pad button')} $2`)}</kbd> : <small>{tr('Learn')}</small>}</button></div> }
  return <div className="fm-midi"><p className="fm-p" role="status">{pads.length ? `${tr('Connected')}: ${[...pads, ...(ins || [])].join(', ')}` : bad ? tr(bad) : ins === null ? tr('Looking for control panels…') : ins.length ? `${tr('Connected')}: ${ins.join(', ')}` : tr('No control panel is connected. Plug one in with USB and it appears here. Press a button on a game controller to wake it.')}</p>
    <div className="fm-keys"><h4>{tr('Knobs and faders')}</h4>{KNOBS.map(([k, l]) => row(k, l))}</div><div className="fm-keys"><h4>{tr('Buttons')}</h4>{shown.map(([k, l]) => row(k, l))}</div>
    <div className="fm-row-c"><select aria-label={tr('Add another action')} value="" onChange={(e) => { if (e.target.value) { setMore([...more, e.target.value]); setWait(e.target.value) } }}><option value="">{tr('Add another action…')}</option>{[...new Set(KEY_ACTIONS.map((a) => a[2]))].map((g) => <optgroup key={g} label={tr(g)}>{KEY_ACTIONS.filter((a) => a[2] === g && !shown.includes(a)).map((a) => <option key={a[0]} value={a[0]}>{tr(a[1])}</option>)}</optgroup>)}</select></div>
    <div className="fm-keys"><h4>{tr('Stream Deck, Loupedeck, TourBox')}</h4><p className="fm-p">{tr('These panels send keys. Give an action a key of its own in Keyboard Customization (F13 to F24 are free on every PC), and put the same key on the panel. The list has every action with its keys.')}</p><Btn l="Save the Shortcut List" on={sheet} /></div></div>
}
const FIRST = ['play', 'back', 'stop', 'fwd', 'frameL', 'frameR', 'home', 'end', 'split', 'del', 'undo', 'redo', 'markIn', 'markOut', 'mark', 'autoColor', 'still', 'nSer']
function Accounts({ i, c }: { i: SetItem; c: Ctx }) {
  const v = (c.v[i.k] || {}) as Record<string, { on?: boolean; name?: string }>, put = (id: string, x: any) => c.set({ [i.k]: { ...v, [id]: { ...v[id], ...x } } })
  return <div className="fm-acc">{SITES.map((s) => <section key={s.id}><i style={{ background: s.col }} aria-hidden /><div><b>{s.name}</b><small>{v[s.id]?.on ? tr('Its upload page opens when an export for it is ready.') : tr('Off')}</small></div>
    <label className="fm-switch"><input type="checkbox" role="switch" checked={!!v[s.id]?.on} aria-label={`${tr('Use')} ${s.name}`} onChange={(e) => put(s.id, { on: e.target.checked })} /><i /></label>
    {v[s.id]?.on && <div className="fm-acc-n"><input type="text" maxLength={60} aria-label={`${s.name} ${tr('channel')}`} placeholder={tr('Channel name (a note for you)')} value={v[s.id]?.name || ''} onChange={(e) => put(s.id, { name: e.target.value })} /><a className="fm-btn" href={s.url} target="_blank" rel="noreferrer">{tr('Open')}<ExternalLink size={13} /></a></div>}</section>)}
    <p className="fm-p">{tr('Fulato Studio never asks for your password. You sign in on the site itself, in your own browser, and choose the finished file there.')}</p></div>
}
type Voices = { id: string; name: string; site: string; keys: string; langs: string; ready: boolean; ai: boolean }
/** Keys for voices of a paid service. They are saved on their own, at once, and never come back to this page. */
function VoiceKeys() {
  const [l, setL] = useState<Voices[] | null>(null), [sealed, setSealed] = useState(true), [open, setOpen] = useState(''), [key, setKey] = useState(''), [busy, setBusy] = useState(''), [bad, setBad] = useState('')
  useEffect(() => { kit<{ sealed: boolean; l: Voices[] }>('voicekeys').then((r) => { setL(r.l); setSealed(r.sealed) }).catch(err) }, [])
  const save = async (who: string, body: any, says: string) => { setBusy(who); setBad(''); try { setL((await kit<{ l: Voices[] }>('voicekey', { who, ...body })).l); setKey(''); setOpen(''); emit('voicekeys', null); toast(tr(says)) } catch (e: any) { setBad(String(e?.message || e)) } finally { setBusy('') } }
  return <div className="fm-acc is-keys"><p className="fm-p">{tr('The voices of the studio are free, need no account and work without the internet. If you have an account with one of these services, its voices can be in the list too. The service bills you for what you make.')}</p>
    {!l ? <p className="fm-p">{tr('Loading…')}</p> : l.map((s) => <section key={s.id}><i style={{ background: s.ready ? '#4cc38a' : '#5b606b' }} aria-hidden /><div><b>{s.name}</b><small>{s.ready ? tr('Connected. Its voices are in Text to speech.') : tr(s.langs)}</small></div>
      {s.ready ? <Btn l="Remove Key" off={!!busy} on={() => void save(s.id, { key: '' }, 'Key removed')} /> : <Btn l={open === s.id ? 'Cancel' : 'Add Key…'} off={!!busy} on={() => { setOpen(open === s.id ? '' : s.id); setKey(''); setBad('') }} />}
      {open === s.id && !s.ready && <form className="fm-acc-n" onSubmit={(e) => { e.preventDefault(); if (key.trim()) void save(s.id, { key }, 'Key saved') }}><input type="password" autoFocus autoComplete="off" spellCheck={false} maxLength={300} aria-label={`${s.name} ${tr('key')}`} placeholder={tr('Paste your key')} value={key} onChange={(e) => setKey(e.target.value)} />
        <button type="submit" className="fm-btn is-main" disabled={!key.trim() || !!busy}>{tr(busy === s.id ? 'Checking…' : 'Check and Save')}</button><a className="fm-btn" href={s.keys} target="_blank" rel="noreferrer">{tr('Get a Key')}<ExternalLink size={13} /></a></form>}
      {open === s.id && bad && <small className="is-bad fm-acc-w" role="alert">{tr(bad)}</small>}
      {s.ready && <label className="fm-check fm-acc-w"><input type="checkbox" checked={s.ai} disabled={!!busy} onChange={(e) => void save(s.id, { ai: e.target.checked }, 'Saved')} /><span>{tr('Connected AI apps may use these voices when you ask for one')}</span></label>}</section>)}
    <p className="fm-p">{tr(sealed ? 'A key stays on this computer, encrypted, and is sent only to its own service.' : 'A key stays on this computer and is sent only to its own service. This system has no keychain, so it is not encrypted.')} {tr('Your text goes there only when you choose one of its voices.')}</p></div>
}
function Plugins({ c }: { c: Ctx }) {
  const [l, setL] = useState<any[] | null>(null), [busy, setBusy] = useState(false), scan = () => { setBusy(true); post('/api/video/studio/vst', { dirs: c.v.vst || [] }).then((r) => setL(r.plugins || r)).catch((e) => { setL([]); err(e) }).finally(() => setBusy(false)) }
  useEffect(scan, [JSON.stringify(c.v.vst)]) // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="fm-dirs"><div className="fm-row-c"><button type="button" className="fm-btn" disabled={busy} onClick={scan}>{busy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}{tr('Rescan')}</button><small>{l ? `${l.length} ${tr('found')}` : ''}</small></div>
    {!!l?.length && <div className="fm-list-box scroll-thin">{l.map((x) => <div key={x.path}><span title={x.path}>{x.name}</span><small>{x.kind}</small></div>)}</div>}
    <small>{tr('Fulato Studio lists the plugins that are on this PC. Their own windows cannot run inside Fulato Studio yet; the 40 effects of the mixer are built in.')}</small></div>
}
function Sync({ c }: { c: Ctx }) {
  const [s, setS] = useState<any>(null), saved = setOf(c.E.p), same = saved.sync && saved.syncdir === c.v.syncdir, look = (pull = false) => post(`/api/video/studio/projects/${c.E.pid}/sync`, { pull }).then((r) => { setS(r); if (r.project) { c.E.take(r.project); toast('The newer copy is open now') } }).catch((e) => setS({ state: 'error', err: String(e?.message || e) }))
  useEffect(() => { if (same) void look() }, [same])
  if (!same) return <small>{tr('Save these settings first. The first copy is made at once.')}</small>
  const t: Record<string, string> = { ok: 'Up to date', wait: 'The first copy is made at the next save.', newer: 'The folder has a newer version, saved on another PC.', off: 'Off', error: 'The copy could not be made.' }
  return <><span className={`fm-state is-${s?.state || 'wait'}`} role="status">{s?.state === 'ok' && <CircleCheck size={14} />}{s ? tr(t[s.state] || s.state) : tr('Checking…')}{s?.at ? ` (${new Date(s.at * 1000).toLocaleString()})` : ''}</span><Btn l="Check Now" on={() => void look()} />{s?.state === 'newer' && <Btn l="Open the Newer Version" main on={() => void look(true)} />}{s?.err && <small className="is-bad">{s.err}</small>}</>
}
function Field({ i, c }: { i: SetItem; c: Ctx }) {
  const v = c.v[i.k], put = (x: any) => c.set({ [i.k]: x }), l = tr(i.l), num = (s: string) => { const n = parseFloat(s); return Number.isFinite(n) ? n : v }
  switch (i.t) {
    case 'res': return <Res i={i} c={c} />
    case 'sel': return <select aria-label={l} value={String(v)} onChange={(e) => put(i.o!.find(([k]) => String(k) === e.target.value)![0])}>{i.o!.map(([k, n]) => <option key={String(k)} value={String(k)}>{tr(n)}</option>)}</select>
    case 'tkind': return <select aria-label={l} value={String(v)} onChange={(e) => put(e.target.value)}>{TRANS.filter(([k]) => k !== 'none').map(([k, n]) => <option key={k} value={k}>{tr(n)}</option>)}</select>
    case 'lang': return <select aria-label={l} value={String(v)} onChange={(e) => put(e.target.value)}>{LANGS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
    case 'radio': return <div className="fm-radios" role="radiogroup" aria-label={l}>{i.o!.map(([k, n]) => <label key={String(k)} className="fm-check"><input type="radio" name={`set-${i.k}`} checked={v === k} onChange={() => put(k)} /><span>{tr(n)}</span></label>)}</div>
    case 'bool': return <label className="fm-switch"><input type="checkbox" role="switch" aria-label={l} checked={!!v} onChange={(e) => put(e.target.checked)} /><i /></label>
    case 'col': return <><input type="color" aria-label={l} value={v} onChange={(e) => put(e.target.value)} /><small className="is-in">{String(v).toUpperCase()}</small></>
    case 'num': return <span className="fm-num"><input type="number" onFocus={(e) => e.target.select()} aria-label={l} min={i.min} max={i.max} step={i.step} value={v} onChange={(e) => put(e.target.value === '' ? '' : num(e.target.value))} onBlur={() => put(Math.max(i.min!, Math.min(i.max!, v === '' ? i.d : v)))} />{i.u && <small>{tr(i.u)}</small>}</span>
    case 'range': return <span className="fm-range"><input type="range" aria-label={l} min={i.min} max={i.max} step={i.step} value={v} onChange={(e) => put(+e.target.value)} /><output>{v} {i.u}</output></span>
    case 'ram': { const all = Math.floor(c.sys?.ram || 0); return !all ? <small>{tr('Loading…')}</small> : <span className="fm-range"><input type="range" aria-label={l} min={2} max={all} step={1} value={v || all} onChange={(e) => put(+e.target.value >= all ? 0 : +e.target.value)} /><output>{v || all} GB</output><small>{tr('of')} {c.sys.ram} GB {tr('in this PC')}{v ? '' : `. ${tr('No limit')}`}</small></span> }
    case 'gpus': { const g = (c.sys?.gpus || []) as { name: string; vram: number }[], l0 = (v || []) as string[], on = (n: string) => !l0.length || l0.includes(n)
      return !c.sys ? <small>{tr('Loading…')}</small> : !g.length ? <small>{tr('No graphics card found. The processor does the work.')}</small> : <div className="fm-checks">{g.map((x) => <label key={x.name} className="fm-check"><input type="checkbox" checked={on(x.name)} onChange={(e) => { const n = g.map((y) => y.name).filter((y) => (y === x.name ? e.target.checked : on(y))); if (!n.length) return toast('At least one graphics card stays on.', false); put(n.length === g.length ? [] : n) }} /><span>{x.name}{x.vram ? ` (${x.vram} GB)` : ''}</span></label>)}</div> }
    case 'dir': return <Dir i={i} c={c} />
    case 'dirs': return <Dirs i={i} c={c} />
    case 'mic': return <Device i={i} c={c} kind="audioinput" />
    case 'spk': return <Device i={i} c={c} kind="audiooutput" />
    case 'mon': return <Monitor i={i} c={c} />
    case 'midi': return <Midi i={i} c={c} />
    case 'acc': return <Accounts i={i} c={c} />
    case 'voices': return <VoiceKeys />
    case 'vst': return <Plugins c={c} />
    case 'sync': return <Sync c={c} />
  }
  return null
}
const BIG = ['dirs', 'midi', 'acc', 'vst', 'voices']
function Pages({ pages, at, q, c }: { pages: SetPage[]; at: string; q: string; c: Ctx }) {
  const s = q.trim().toLowerCase(), has = (...x: (string | undefined)[]) => x.some((y) => y && (y.toLowerCase().includes(s) || tr(y).toLowerCase().includes(s)))
  const l = pages.filter((p) => (s ? true : p.id === at)).map((p) => ({ ...p, groups: p.groups.map((g) => ({ ...g, items: g.items.filter((i) => (!i.if || i.if[1].includes(c.v[i.if[0]])) && (!s || has(i.l, i.note, g.name, p.name, ...(i.o || []).map((o) => o[1])))) })).filter((g) => g.items.length) })).filter((p) => p.groups.length)
  if (!l.length) return <p className="fm-p">{tr('No setting with these words.')}</p>
  return <>{l.map((p) => <section key={p.id} className="fm-page">{s && <h3>{tr(p.name)}</h3>}{p.groups.map((g) => <fieldset key={g.name}><legend>{tr(g.name)}</legend>{g.items.map((i) => <div key={i.k} className={`fm-row ${BIG.includes(i.t) || !i.l ? 'is-wide' : ''}`} data-set={i.k}>{i.l && <span className="fm-row-l">{tr(i.l)}</span>}<div className="fm-row-c"><Field i={i} c={c} />{i.note && <small>{tr(i.note)}</small>}</div></div>)}</fieldset>)}</section>)}</>
}
/** Choosing a loudness standard fills in its numbers; changing a number makes it Custom. */
const loud = (c: Rec): Rec => (c.std && c.std !== 'custom' && LOUD[c.std] ? { ...c, lufs: LOUD[c.std].i, tp: LOUD[c.std].tp } : 'lufs' in c || 'tp' in c ? { ...c, std: 'custom' } : c)
const Find = ({ q, set }: { q: string; set: (x: string) => void }) => <label className="fm-search is-head"><Search size={14} /><input type="search" aria-label={tr('Search settings')} placeholder={tr('Search settings')} value={q} onChange={(e) => set(e.target.value)} /></label>
const Side = ({ pages, at, set, label }: { pages: SetPage[]; at: string; set: (x: string) => void; label: string }) => <nav className="fm-side" aria-label={tr(label)}>{pages.map((p) => <button key={p.id} type="button" data-first={p.id === at || undefined} aria-current={p.id === at || undefined} onClick={() => set(p.id)}>{tr(p.name)}</button>)}</nav>
const useSys = () => { const [s, set] = useState<any>(null); useEffect(() => { api<any>('/api/video/studio/system').then(set).catch(() => set({ ram: 0, gpus: [] })) }, []); return s }

export function ProjectSettings({ E, arg, close }: { E: any; arg?: any; close: () => void }) {
  const start = useMemo(() => setOf(E.p), []), [v, setV] = useState<Rec>(start), [at, setAt] = useState<string>(SETS.project.some((p) => p.id === arg) ? arg : 'master'), [q, setQ] = useState(''), bad = badRes(String(v.res)), page = SETS.project.find((p) => p.id === at)!
  const changed = Object.keys(v).filter((k) => JSON.stringify(v[k]) !== JSON.stringify(start[k]))
  const save = () => { if (bad) return; if (changed.length) { E.setPs(Object.fromEntries(changed.map((k) => [k, v[k]])), ''); toast('Project settings saved') } close() }
  const c: Ctx = { v, set: (x) => setV((o) => ({ ...o, ...loud(x) })), sys: null, E }
  return <Win title="Project Settings" sub={E.p.name} close={close} size="is-xl" head={<Find q={q} set={setQ} />} side={<Side pages={SETS.project} at={q ? '' : at} set={(x) => { setQ(''); setAt(x) }} label="Project Settings" />}
    foot={<><Btn l="Reset This Page" on={() => c.set(Object.fromEntries(page.groups.flatMap((g) => g.items).filter((i) => i.d !== undefined).map((i) => [i.k, PDEF[i.k]])))} /><span className="flex-1" /><Btn l="Cancel" on={close} /><Btn l="Save" main off={bad} on={save} /></>}><Pages pages={SETS.project} at={at} q={q} c={c} /></Win>
}
export function Preferences({ E, arg, close }: { E: any; arg?: any; close: () => void }) {
  const now = usePrefs(), start = useMemo(() => ({ ...UDEF, ...now }), []), sys = useSys(), [v, setV] = useState<Rec>(start), [tab, setTab] = useState<'system' | 'user'>(SETS.user.some((p) => p.id === arg) ? 'user' : 'system'), pages = SETS[tab], [at, setAt] = useState<string>(arg && [...SETS.system, ...SETS.user].some((p) => p.id === arg) ? arg : 'mem'), [q, setQ] = useState(''), [busy, setBusy] = useState(false)
  const changed = Object.keys(v).filter((k) => JSON.stringify(v[k]) !== JSON.stringify(start[k])), c: Ctx = { v, set: (x) => setV((o) => ({ ...o, ...x })), sys, E }, page = pages.find((p) => p.id === at) || pages[0]
  const save = async () => { if (!changed.length) return close(); setBusy(true); const ok = await setPrefs(Object.fromEntries(changed.map((k) => [k, v[k]])), false); setBusy(false); if (ok) { toast('Preferences saved'); close() } }
  const pick = (t: 'system' | 'user') => { setTab(t); setAt(SETS[t][0].id); setQ('') }
  return <Win title="Preferences" close={close} size="is-xl" head={<><div className="fm-tabs" role="tablist">{(['system', 'user'] as const).map((k) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => pick(k)}>{tr(k === 'system' ? 'System' : 'User')}</button>)}</div><Find q={q} set={setQ} /></>}
    side={<Side pages={pages} at={q ? '' : page.id} set={(x) => { setQ(''); setAt(x) }} label="Preferences" />}
    foot={<><Btn l="Reset This Page" on={() => c.set(Object.fromEntries(page.groups.flatMap((g) => g.items).filter((i) => i.d !== undefined).map((i) => [i.k, UDEF[i.k]])))} /><span className="flex-1" /><Btn l="Cancel" on={close} /><Btn l={busy ? 'Saving…' : 'Save'} main off={busy} on={() => void save()} /></>}><Pages pages={q ? [...SETS.system, ...SETS.user] : pages} at={page.id} q={q} c={c} /></Win>
}
