/** The shot log: what every take is, and timelines made from it. */
import { useMemo, useState } from 'react'
import { Flag } from 'lucide-react'
import { toast } from '../../api'
import { fmt } from '../../Editor'
import type { Clip, Media, Project } from '../host'
import { newClip } from '../cuts'
import { save } from '../interchange'
import { SHOT_SIZES, setLib, tagAll, useLib, usedIn, type Meta } from '../lib'
import { Stars } from '../MediaPage'
import { tr } from '../menu/i18n'
import { Btn, Check, Pick, Row, Win } from '../menu/Win'
import { csv, fileOf, hms, oops, pdf, SHOTS, TAGS } from './data'
import { Empty, Num, Sel, Tabs, Text, thumb, type P } from './ui'

const short = (n?: string) => SHOTS.find(([k]) => k === n)?.[1] || ''
/** Scene 2 before scene 10, shot A before shot B. */
const nat = (a = '', b = '') => (!a !== !b ? (a ? -1 : 1) : a.localeCompare(b, undefined, { numeric: true }))
const order = (meta: Record<string, Meta>, media: Record<string, Media>) => (a: string, b: string) => { const x = meta[a] || {}, y = meta[b] || {}; return nat(x.scene, y.scene) || nat(x.shot, y.shot) || nat(x.take, y.take) || nat(x.cam, y.cam) || nat(media[a]?.name, media[b]?.name) }
/** Fills a name pattern: {scene} {shot} {take} {cam} {type} {reel} {name} {n}. Empty parts leave no double signs behind. */
export function nameBy(pattern: string, x: Meta, name: string, n: number, digits = 2): string {
  const v: Record<string, string> = { scene: x.scene || '', shot: x.shot || '', take: x.take || '', cam: x.cam || '', type: short(x.size), reel: x.reel || '', name: name.replace(/\.\w{2,4}$/, ''), n: String(n).padStart(digits, '0') }
  return pattern.replace(/([A-Za-z]*)\{(\w+)\}/g, (_, a, k) => (k in v ? (v[k] ? a + v[k] : '') : '')).replace(/[_\-. ]*([_\-. ])/g, '$1').replace(/^[_\-. ]+|[_\-. ]+$/g, '').slice(0, 120)
}
export function ShotLog({ E, arg, close }: P) {
  const p = E.p as Project, media = E.media as Record<string, Media>, { meta } = useLib(), used = useMemo(() => usedIn(p), [p]), [show, setShow] = useState('all'), [find, setFind] = useState(''), [tab, setTab] = useState<string>(arg || 'log'), [ids, setIds] = useState<string[]>([])
  const list = useMemo(() => { const q = find.trim().toLowerCase(); return Object.keys(media).filter((k) => media[k].kind !== 'audio').filter((k) => { const x = meta[k] || {}; return (show === 'all' || (show === 'used' ? used.has(k) : show === 'pick' ? x.flag === 'pick' || (x.rate || 0) >= 4 : !x.scene && !x.size)) && (!q || [x.name, media[k].name, x.scene, x.shot, x.size, short(x.size), x.line, x.prop, x.ward, x.light, x.beat, x.note].some((s) => s?.toLowerCase().includes(q))) }).sort(order(meta, media)) }, [media, meta, show, find, used])
  const sel = ids.filter((x) => media[x]), one = sel.length === 1 ? sel[0] : '', x = (one && meta[one]) || {}, same = (k: keyof Meta) => (sel.length ? (sel.every((s) => (meta[s]?.[k] || '') === (meta[sel[0]]?.[k] || '')) ? (meta[sel[0]]?.[k] as string) || '' : '') : ''), set = (c: Partial<Meta>) => tagAll(sel, c)
  const pick = (id: string, e: React.MouseEvent) => setIds((l) => (e.shiftKey && l.length ? list.slice(Math.min(list.indexOf(l[l.length - 1]), list.indexOf(id)), Math.max(list.indexOf(l[l.length - 1]), list.indexOf(id)) + 1) : e.ctrlKey || e.metaKey ? (l.includes(id) ? l.filter((q) => q !== id) : [...l, id]) : [id]))
  // ── timelines from the log ──
  const [scene, setScene] = useState(''), [gap, setGap] = useState(true), scenes = [...new Set(Object.keys(media).map((k) => meta[k]?.scene || '').filter(Boolean))].sort(nat)
  const takes = Object.keys(media).filter((k) => media[k].kind === 'video' && (scene ? meta[k]?.scene === scene : true)).sort(order(meta, media)), good = takes.filter((k) => meta[k]?.flag !== 'reject' && (meta[k]?.flag === 'pick' || (meta[k]?.rate || 0) >= 4 || meta[k]?.subs?.length))
  const build = async (what: 'all' | 'good') => {
    const src = what === 'all' ? takes : good; let at = 0; const clips: Clip[] = [], marks: any[] = []
    for (const k of src) { const m = meta[k] || {}, l = what === 'good' && m.subs?.length ? m.subs.map((s) => [s.in, s.out]) : [[0, media[k].duration]]; for (const [a, b] of l) { if (b - a < 0.05) continue; clips.push(newClip(k, a, b, p, media[k])); if (gap) marks.push({ id: `${k}${marks.length}`.slice(-12), t: +at.toFixed(3), name: nameBy('{scene}/{shot} T{take} {type}', m, media[k].name, 1) || media[k].name, color: m.flag === 'pick' ? '#22c55e' : '#3b82f6' }); at += b - a } }
    if (!clips.length) return; try { await E.makeTl(`${what === 'all' ? 'Stringout' : 'Selects'}${scene ? ` scene ${scene}` : ''}`.slice(0, 40), { clips, marks, texts: [], audio: [], overlays: [], adjust: [], io: null }) } catch (e) { oops(e) }
  }
  // ── names ──
  const [pat, setPat] = useState('S{scene}_{shot}_T{take}_{cam}'), [from, setFrom] = useState(1), many = sel.length ? sel : list, names = many.map((k, i) => [k, nameBy(pat, meta[k] || {}, media[k].name, (from || 1) + i)] as [string, string]), twice = new Set(names.map((n) => n[1]).filter((n, i, l) => l.indexOf(n) !== i))
  const rename = () => { setLib({ meta: Object.fromEntries(names.filter(([, n]) => n).map(([k, n]) => [k, { name: n }])) }); toast(`${names.filter(([, n]) => n).length} ${tr('names changed in the Media Pool. The files on the disk keep theirs.')}`) }
  // ── the log on paper ──
  const HEAD = ['Name', 'Scene', 'Shot', 'Take', 'Type', 'Length', 'Rating', 'Flag', 'Line', 'Props', 'Wardrobe', 'Light', 'Beat', 'Reel', 'Notes'], rows = list.map((k) => { const m = meta[k] || {}; return [m.name || media[k].name, m.scene || '', m.shot || '', m.take || '', m.size || '', hms(media[k].duration), m.rate ? '*'.repeat(m.rate) : '', m.flag || '', m.line || '', m.prop || '', m.ward || '', m.light || '', m.beat || '', m.reel || '', m.note || ''] })
  const sheet = async (k: string) => { if (k === 'csv') save(csv([HEAD, ...rows]), `${fileOf(p.name)} shot log.csv`); else await pdf(`${p.name}: shot log`, `# ${p.name}: shot log\n\n` + rows.map((r) => `## ${r[1] ? `${r[1]} / ${r[2]} / ${r[3]}: ` : ''}${r[0]}\n\n${r.slice(4).map((v, i) => (v ? `- ${HEAD[i + 4]}: ${v}` : '')).filter(Boolean).join('\n')}`).join('\n\n'), `${fileOf(p.name)} shot log.pdf`).catch(oops) }
  return <Win title="Shot Log" close={close} size="is-xl" sub={`${list.length} ${tr('takes')}`} foot={tab === 'log' ? <><Btn l="Save as CSV" off={!list.length} on={() => void sheet('csv')} /><Btn l="Save as PDF" off={!list.length} on={() => void sheet('pdf')} /></> : tab === 'name' ? <Btn l="Rename" main off={!names.some((n) => n[1])} on={rename} /> : <><Btn l="Make Stringout" main off={!takes.length} on={() => void build('all')} /><Btn l="Make Selects Reel" off={!good.length} on={() => void build('good')} /></>}>
    <Tabs label="Part" v={tab} set={setTab} l={[['log', 'Takes'], ['name', 'Rename Many'], ['reel', 'Stringout and Selects']]} />
    {tab === 'reel' ? <><Row l="Scene"><Sel label="Scene" v={scene} set={setScene} l={[['', 'Every scene'], ...scenes.map((s) => [s, s] as [string, string])]} /></Row><Row l="Marks"><Check l="A marker with scene, shot and take at every clip" v={gap} set={setGap} /></Row>
      <div className="pr-sum"><div><b>{takes.length}</b><small>{tr('takes in the stringout')}</small></div><div><b>{hms(takes.reduce((s, k) => s + media[k].duration, 0))}</b><small>{tr('of footage')}</small></div><div><b>{good.length}</b><small>{tr('picked, 4 stars or with subclips')}</small></div></div>
      <p className="fm-p">{tr('The stringout holds every take in the order scene, shot, take. The selects reel holds the good ones; where a take has subclips, only those parts. Both become new timelines.')}</p></>
      : tab === 'name' ? <><Row l="Pattern"><div className="pr-in"><Text label="Pattern" v={pat} set={setPat} max={80} /><Num label="First number" v={from} set={setFrom} min={0} max={9999} /></div></Row><div className="pr-badges mb-3">{['{scene}', '{shot}', '{take}', '{cam}', '{type}', '{reel}', '{name}', '{n}'].map((k) => <button key={k} type="button" onClick={() => setPat(`${pat}${pat && !/[_ -]$/.test(pat) ? '_' : ''}${k}`)}>{k}</button>)}</div>
        <p className="fm-p">{sel.length ? `${sel.length} ${tr('chosen takes')}` : tr('Every take of the list. Choose some under Takes to rename only those.')}{twice.size > 0 && ` ${tr('Some names come out the same: add {n} to number them.')}`}</p>
        <table className="pr-t"><thead><tr><th>{tr('Now')}</th><th>{tr('New name')}</th></tr></thead><tbody>{names.slice(0, 200).map(([k, n]) => <tr key={k}><td className="is-name">{meta[k]?.name || media[k].name}</td><td>{n || <i>{tr('no scene or shot written yet')}</i>}</td></tr>)}</tbody></table></>
        : <><div className="pr-bar"><Pick tight label="Show" v={show} set={setShow} l={[['all', 'All'], ['used', 'In this timeline'], ['pick', 'Good takes'], ['todo', 'Not logged']]} /><input type="search" className="fm-search" placeholder={tr('Search')} aria-label={tr('Search')} value={find} onChange={(e) => setFind(e.target.value)} /></div>
          <div className="pr-shot"><div>{!list.length ? <Empty>{tr(Object.keys(media).length ? 'No take fits this filter.' : 'Add videos to the Media Pool first.')}</Empty> : <table className="pr-t"><thead><tr><th aria-label={tr('Picture')} /><th>{tr('Name')}</th><th>{tr('Scene')}</th><th>{tr('Shot')}</th><th>{tr('Take')}</th><th>{tr('Type')}</th><th>{tr('Length')}</th></tr></thead><tbody>
            {list.map((k) => { const m = meta[k] || {}; return <tr key={k} aria-selected={sel.includes(k)} tabIndex={0} onClick={(e) => pick(k, e)} onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); pick(k, e as any) } }}><td><img src={thumb(k)} alt="" loading="lazy" /></td><td className="is-name">{m.flag === 'pick' && <Flag size={11} className="inline mr-1" fill="currentColor" />}{m.name || media[k].name}</td><td className="is-n">{m.scene}</td><td className="is-n">{m.shot}</td><td className="is-n">{m.take}</td><td title={m.size}>{short(m.size)}</td><td className="is-n">{media[k].kind === 'image' ? '' : fmt(media[k].duration)}</td></tr> })}</tbody></table>}</div>
            <div className="is-form">{!sel.length ? <Empty>{tr('Choose a take to write its log. Ctrl and Shift choose several.')}</Empty> : <>
              <h4 className="pr-h">{one ? x.name || media[one].name : `${sel.length} ${tr('takes')}`}</h4>
              <Row l="Scene, shot, take"><div className="pr-in"><Text label="Scene" ph="Scene" max={40} v={same('scene')} set={(scene) => set({ scene })} /><Text label="Shot" ph="Shot" max={40} v={same('shot')} set={(shot) => set({ shot })} /><Text label="Take" ph="Take" max={20} v={same('take')} set={(take) => set({ take })} /></div></Row>
              <Row l="Shot type"><Sel label="Shot type" v={same('size')} set={(size) => set({ size })} l={[['', 'Not set'], ...SHOT_SIZES.map((s) => [s, `${s} (${short(s)})`] as [string, string])]} /></Row>
              <Row l="Performance"><Stars v={(sel.length === 1 ? x.rate : 0) || 0} set={(rate) => set({ rate })} /><Pick tight label="Flag" v={same('flag')} set={(flag) => set({ flag })} l={[['pick', 'Pick'], ['', 'None'], ['reject', 'Reject']]} /></Row>
              <Row l="Dramatic tag"><Sel label="Dramatic tag" v={same('beat')} set={(beat) => set({ beat })} l={[['', 'No tag'], ...TAGS.map((t) => [t, t] as [string, string])]} /></Row>
              <Row l="What is said"><Text long label="What is said" ph="Other wording than the script" max={400} v={same('line')} set={(line) => set({ line })} /></Row>
              <h4 className="pr-h">{tr('Continuity')}</h4>
              <Row l="Props"><Text label="Props" ph="Cup in the left hand" max={300} v={same('prop')} set={(prop) => set({ prop })} /></Row><Row l="Wardrobe"><Text label="Wardrobe" ph="Jacket open" max={300} v={same('ward')} set={(ward) => set({ ward })} /></Row><Row l="Light"><Text label="Light" ph="Sun from the right" max={200} v={same('light')} set={(light) => set({ light })} /></Row>
              <Row l="Camera, reel"><div className="pr-in"><Text label="Camera" ph="Camera" max={60} v={same('cam')} set={(cam) => set({ cam })} /><Text label="Reel" ph="Reel" max={32} v={same('reel')} set={(reel) => set({ reel })} /></div></Row><Row l="Notes"><Text long label="Notes" max={600} v={same('note')} set={(note) => set({ note })} /></Row></>}</div></div></>}
  </Win>
}
