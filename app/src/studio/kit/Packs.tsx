/** Add-on packs, the OpenFX plugins of this PC, and the outside programs Fulato Studio can work with. */
import './kit.css'
import { useEffect, useRef, useState } from 'react'
import { RefreshCw, Trash2 } from 'lucide-react'
import { api, toast, useStore, isStandaloneConn } from '../../api'
import type { Txt } from '../../Editor'
import type { Project } from '../host'
import { mine } from '../NodeGraph'
import { useLooks } from '../looks'
import type { Lut } from '../lutpics'
import { tr } from '../menu/i18n'
import { Btn, Check, Row, Win } from '../menu/Win'
import { pickFile } from '../menu/Host'
import { Empty, Going, Sel, Tabs, Text, type P } from '../prod/ui'
import { ask, under, useKit } from './data'
import { KIND_OF, putItem, setPacks, usePacks, type Item, type Pack } from './addon'

const b64 = (f: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = no; r.readAsDataURL(f) })
const STYLE = ['size', 'color', 'bg', 'font', 'anim', 'out', 'loop', 'stroke', 'tfx', 'arc', 'al', 'hl', 'hbg', 'cap', 'wm', 'rd', 'lo', 'said', 'dz', 'acc', 'lt', 'li', 'le', 'css'] as const
type Ad = { id: string; name: string; what: string; in: string; cmd: string; ready: boolean }

export function PacksWin({ E, arg, close }: P) {
  const l = usePacks(), [tab, setTab] = useState<string>(arg || 'have'), [busy, setBusy] = useState(''), [gone, setGone] = useState(''), [over, setOver] = useState(false), [url, setUrl] = useState('')
  const ENDS = '.zip,.json,.cube,.glsl', fits = (f: File) => /\.(zip|cube|glsl)$|\.fulato-(look|text)\.json$/i.test(f.name)
  const get = async (what: string, b: any) => { setBusy(tr(what === 'packurl' ? 'Downloading…' : 'Installing…')); const old = l || [], r = await ask<{ l: Pack[] }>(what, b); setBusy(''); if (r) { setUrl(''); setPacks(r); const n = r.l[0]; toast(`${n.name} ${n.ver} · ${tr(old.some((x) => x.id === n.id) ? 'Updated' : 'Installed')}`) } }
  const add = async (f?: File) => { if (!f) return; if (!fits(f)) return toast(tr('Choose a pack (.zip), a look, a text design, a LUT or an effect.'), false); if (f.size > 200 << 20) return toast(tr('The pack is larger than 200 MB.'), false); await get('packadd', { data: await b64(f), name: f.name }) }
  const set = async (what: string, b: any) => { const r = await ask<{ l: Pack[] }>(what, b); if (r) setPacks(r); setGone('') }, use = async (k: Pack, x: Item) => { setBusy(x.type === 'scene' ? `${tr('Making the scene…')} ${x.name}` : x.name); const ok = await putItem(E, k, x); setBusy(''); if (ok) { toast(`${x.name} · ${tr('Added')}`); close() } }
  return <Win title="Add-on Packs" size="is-l" close={close} foot={<><span className="pr-sum" role="status">{busy}</span><Btn l="Close" on={close} />{tab === 'have' && <Btn l="Import Pack..." main off={!!busy} on={() => void pickFile(ENDS).then(([f]) => add(f))} />}</>}>
    <Tabs label="Add-on Packs" v={tab} set={setTab} l={[['have', 'Installed', l?.length], ['make', 'Make a Pack'], ['ofx', 'OpenFX']]} />
    {tab === 'have' ? <div className="kt-pane kt-drop" data-over={over || undefined} onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); const g = e.dataTransfer.files[0], a = e.dataTransfer.getData('text/uri-list'); if (g) void add(g); else if (/^https:/.test(a)) void get('packurl', { url: a }) }}>
      <form className="kt-get" onSubmit={(e) => { e.preventDefault(); if (url.trim() && !busy) void get('packurl', { url: url.trim() }) }}><input className="field" type="text" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://github.com/…" aria-label={tr('Address of a pack')} /><Btn l="Get It" off={!url.trim() || !!busy} on={() => void get('packurl', { url: url.trim() })} /></form>
      {!l ? <Empty>{tr('Loading…')}</Empty> : !l.length ? <Empty>{tr('No packs yet. A pack holds looks, LUTs, text designs, effects, sounds or motion scenes. Drop a .zip here, or give the address of a repository on GitHub.')}</Empty> : l.map((k) => <section key={k.id} className="kt-watch" data-off={!k.on || undefined} aria-label={k.name}>
        <header><button type="button" role="switch" aria-checked={k.on} aria-label={`${tr('Switched on')}: ${k.name}`} className="nle-switch" onClick={() => void set('packset', { id: k.id, on: !k.on })}><span /></button><b>{k.name}{k.by && <small> {tr('by')} {k.by}</small>}</b>
          {k.vers.length > 1 ? <Sel label="Version" v={k.use || ''} l={k.vers.map((v) => [v.f, v.ver] as [string, string])} set={(ver) => void set('packset', { id: k.id, ver })} /> : <small className="kt-ver">{k.ver}</small>}
          {k.url && <button type="button" className="nle-icon" disabled={!!busy} title={`${tr('Get it again from')} ${k.url}`} aria-label={`${tr('Get it again')}: ${k.name}`} onClick={() => void get('packurl', { url: k.url })}><RefreshCw size={15} /></button>}
          {gone === k.id ? <><Btn l="Keep" on={() => setGone('')} /><Btn l="Remove" main on={() => void set('packgone', { id: k.id })} /></> : <button type="button" className="nle-icon" title={tr('Remove')} aria-label={`${tr('Remove')}: ${k.name}`} onClick={() => setGone(k.id)}><Trash2 size={15} /></button>}</header>
        {k.about && <p className="kt-hint">{k.about}</p>}
        <div className="kt-list" role="list">{k.items.map((x) => <div key={x.id} role="listitem"><small className="kt-what">{tr(KIND_OF[x.type][0])}</small><b>{x.name}</b><Btn l={KIND_OF[x.type][1]} off={!k.on || !!busy} on={() => void use(k, x)} /></div>)}</div>
      </section>)}
      {!!l?.length && <p className="kt-hint">{tr('Effects that are switched on are also under My effects on the Effects page. What is already in a film stays when a pack is removed.')}</p>}
    </div> : tab === 'make' ? <Make E={E} /> : <Ofx E={E} />}
  </Win>
}

function Make({ E }: { E: any }) {
  const p = E.p as Project, my = useRef(mine()).current, texts = p.texts.filter((t, i) => p.texts.findIndex((x) => STYLE.every((k) => (x as any)[k] === (t as any)[k])) === i).slice(0, 30), [no, setNo] = useState<string[]>([]), [yes, setYes] = useState<string[]>([]), [m, setM] = useState({ name: '', by: '', version: '1.0', about: '' }), [out, setOut] = useState(''), [busy, setBusy] = useState(false)
  const looks = useLooks() || [], [luts, setLuts] = useState<Lut[]>([]), [scenes, setScenes] = useState<{ id: string; name: string }[]>([])
  useEffect(() => { if (isStandaloneConn(useStore.getState().conn as any)) return; void api('/api/video/studio/luts').then((r: any) => setLuts((r.luts || []).filter((x: Lut) => !x.ours))).catch(() => {}); void api('/api/scenes').then((r: any) => setScenes((r.scenes || []).slice(0, 60))).catch(() => {}) }, [])
  const more: [string, string, { id: string; name: string }[]][] = [['k', 'Looks', looks], ['u', 'LUTs', luts], ['s', 'Scenes', scenes]]
  const on = (k: string) => !no.includes(k), flip = (k: string) => setNo(on(k) ? [...no, k] : no.filter((x) => x !== k)), n = my.filter((x) => on('e' + x.name)).length + texts.filter((t) => on('t' + t.id)).length + yes.length
  const go = async () => {
    const items = [...my.filter((x) => on('e' + x.name)).map((x) => { const g = x.g.n[0]; return x.g.n.length === 1 && g.k === 'glsl' && !g.kf ? { type: x.tr ? 'transition' : 'shader', name: x.name, src: (g.p.src || []).join('\n'), p: g.p, dur: x.tr } : { type: 'graph', name: x.name, graph: x.g } }), ...texts.filter((t) => on('t' + t.id)).map((t) => ({ type: 'text', name: t.text.slice(0, 40), style: Object.fromEntries(STYLE.flatMap((k) => ((t as any)[k] === undefined ? [] : [[k, (t as any)[k]]]))) })), ...looks.filter((x) => yes.includes('k' + x.id)).map((x) => ({ type: 'look', name: x.name, look: x.look, gfx: x.gfx })), ...luts.filter((x) => yes.includes('u' + x.id)).map((x) => ({ type: 'lut', name: x.name, id: x.id })), ...scenes.filter((x) => yes.includes('s' + x.id)).map((x) => ({ type: 'scene', name: x.name, id: x.id }))]
    setBusy(true); const r = await ask<{ out: string; n: number }>('packmake', { ...m, items }); setBusy(false); if (r) setOut(r.out)
  }
  if (!my.length && !texts.length && !more.some((x) => x[2].length)) return <div className="kt-pane"><Empty>{tr('Save a look or an effect, style a text in this film, or make a scene. All of them can go into a pack.')}</Empty></div>
  return <div className="kt-pane"><div className="kt-opts"><Row l="Name"><Text label="Name" max={60} v={m.name} set={(name) => setM({ ...m, name })} /></Row><Row l="Made by"><Text label="Made by" max={60} v={m.by} set={(by) => setM({ ...m, by })} /></Row><Row l="Version"><Text label="Version" max={20} v={m.version} set={(version) => setM({ ...m, version })} /></Row><Row l="About"><Text label="About" max={300} v={m.about} set={(about) => setM({ ...m, about })} /></Row></div>
    {!!my.length && <><h4 className="pr-h">{tr('My effects')}</h4><div className="kt-ticks">{my.map((x) => <Check key={x.name} l={x.name} v={on('e' + x.name)} set={() => flip('e' + x.name)} />)}</div></>}
    {!!texts.length && <><h4 className="pr-h">{tr('Text styles of this film')}</h4><div className="kt-ticks">{texts.map((t: Txt) => <Check key={t.id} l={t.text.slice(0, 40) || '—'} v={on('t' + t.id)} set={() => flip('t' + t.id)} />)}</div></>}
    {more.filter((x) => x[2].length).map(([k, n, l]) => <div key={k}><h4 className="pr-h">{tr(n)}</h4><div className="kt-ticks">{l.map((x) => <Check key={x.id} l={x.name} v={yes.includes(k + x.id)} set={() => setYes(yes.includes(k + x.id) ? yes.filter((y) => y !== k + x.id) : [...yes, k + x.id])} />)}</div></div>)}
    <div className="kt-foot"><span className="kt-hint flex-1">{out ? `${tr('Saved')}: ${out}` : tr('The pack is saved with your exports. Give it to anyone who uses Fulato Studio.')}</span><Btn l="Make the Pack" main off={!m.name.trim() || !n || busy} on={() => void go()} /></div></div>
}

function Ofx({ E }: { E: any }) {
  const p = E.p as Project, [l, setL] = useState<{ name: string }[] | null>(null), [ad, setAd] = useState<boolean | null>(null), c = E.sel?.kind === 'clip' ? p.clips.find((x) => x.id === E.sel.id) : under(p, E.tRef.current).c, m = c && E.media[c.media], can = !!c && m?.kind === 'video'
  useEffect(() => { void ask<{ l: { name: string }[] }>('ofx').then((r) => setL(r?.l || [])); void ask<{ l: Ad[] }>('adapters').then((r) => setAd(!!r?.l.find((x) => x.id === 'ofx')?.ready)) }, [])
  const { job, start, stop } = useKit((r) => { const n = r.media, q = E.pRef.current as Project; if (!n || !c) return; E.setMedia((x: any) => ({ ...x, [n.id]: n })); E.commit({ ...q, clips: q.clips.map((x) => (x.id === c.id ? { ...x, media: n.id, in: 0, out: Math.min(n.duration, c.out - c.in) } : x)) }); toast(tr('The plugin worked on the clip')) })
  return <div className="kt-pane">{ad === false && <div className="kt-line kt-need"><p className="kt-hint">{tr('OpenFX plugins are programs and need a host that runs them. Connect one, for example a script for Natron.')}</p><Btn l="Connect..." on={() => E.ask('links', 'ofx')} /></div>}
    {!l ? <Empty>{tr('Loading…')}</Empty> : !l.length ? <Empty>{tr('No OpenFX plugins were found on this PC.')}</Empty> : <div className="kt-list is-long" role="list">{l.map((x) => <div key={x.name} role="listitem"><b>{x.name}</b><Btn l="Run on the Clip" off={!ad || !can || !!job} why={!ad ? 'Connect a host first.' : 'Choose a video clip first.'} on={() => void start('adapt', { id: 'ofx', plugin: x.name, video: c!.media, a: c!.in, b: c!.out })} /></div>)}</div>}
    {job && <Going job={job} stop={stop} />}</div>
}

const FILL: Record<string, string> = { video: 'the clip', audio: 'the voice', out: 'where the result goes', strength: '0 to 1', text: 'the words', lang: 'the language', file: 'the finished film', to: 'the place', plugin: 'the plugin file', source: 'the NDI name', url: 'the stream address' }
/** The outside programs: one line each, with the places Fulato Studio fills in. */
export function LinksWin({ arg, close }: P) {
  const [l, setL] = useState<Ad[] | null>(null), [bad, setBad] = useState(''), box = useRef<HTMLDivElement>(null)
  useEffect(() => { void ask<{ l: Ad[] }>('adapters').then((r) => setL(r?.l || [])) }, []); useEffect(() => { if (l && arg) box.current?.querySelector(`[data-ad="${arg}"]`)?.scrollIntoView({ block: 'nearest' }) }, [!l]) // eslint-disable-line react-hooks/exhaustive-deps
  const save = async (id: string, line: string) => { setBad(''); const r = await ask<{ l: Ad[] }>('adapterset', { id, line }); if (r) { setL(r.l); toast(tr(line ? 'Connected' : 'Taken away')) } else setBad(id) }
  return <Win title="Connections" size="is-l" close={close} foot={<><span className="pr-sum">{tr('Nothing is installed for you. Write the program and its options as you would in a terminal.')}</span><Btn l="Done" main on={close} /></>}>
    <div ref={box}>{!l ? <Empty>{tr('Loading…')}</Empty> : l.map((x) => <section key={x.id} data-ad={x.id} className="kt-watch" aria-label={tr(x.name)} data-pick={arg === x.id || undefined}>
      <header><b>{tr(x.name)}</b>{x.ready ? <em className="kt-ready">{tr('Ready')}</em> : <small className="kt-ver">{tr(x.cmd ? 'The program was not found' : 'Not connected')}</small>}</header><p className="kt-hint">{tr(x.what)}</p>
      <Row l="Command"><Text label={`Command: ${x.name}`} max={600} ph={`program ${x.in}`} v={x.cmd} set={(v) => void save(x.id, v.trim())} />{bad === x.id && <small className="is-bad">{tr('This was not saved.')}</small>}</Row>
      <p className="kt-fill">{[...x.in.matchAll(/\{(\w+)\}/g)].map(([a, k]) => <span key={k}><code>{a}</code>{tr(FILL[k] || k)}</span>)}</p></section>)}</div>
  </Win>
}
