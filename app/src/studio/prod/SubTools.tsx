/** Subtitles: reading speed and line rules, sounds for hard of hearing viewers, several languages. */
import { useMemo, useState } from 'react'
import { LANGS } from '../langs'
import { post, toast } from '../../api'
import { rowFlags, setRowFlags, uid } from '../../Editor'
import type { Media, Project } from '../host'
import { save } from '../interchange'
import { tr } from '../menu/i18n'
import { Btn, Pick, Row, Win } from '../menu/Win'
import { Faults, type Fault } from './Check'
import { csv, fileOf, oops, prodOf, roleOf, tcOf, tracksOf, withProd } from './data'
import { capsOf, lint, mend, RULES, toScc, toVtt } from './subs'
import { Drop, Empty, Sel, Tabs, type P } from './ui'

type Set1 = { start: number; dur: number; text: string }[]
type Lang = { on?: string; sets?: Record<string, Set1>; a?: Record<string, string> }
const LANG = LANGS
const nameOf = (k: string) => LANG.find(([x]) => x === k)?.[1] || k
/** Shows the subtitles of another language and lets only the sound of that language be heard. The ones that were there are kept. */
export function speak(p: Project, to: string): Project {
  const g: Lang = (prodOf(p).lang as any) || {}, from = g.on || 'en', caps = capsOf(p).filter((x) => !x.tr), look = caps[0], sets = { ...(g.sets || {}) }; if (from === to) return p
  if (caps.length) sets[from] = caps.map((x) => ({ start: x.start, dur: x.dur, text: x.text })); const l = sets[to] || []; delete sets[to]
  const base = look ? { ...look, words: undefined } : { x: 0.5, y: 0.86, size: 54, color: '#ffffff', bg: '#000000b3', font: 'sans', anim: 'none', stroke: false, cap: true }
  let tracks = p.tracks as any; const a = g.a || {}; for (const k of Object.keys(a)) { const row = +k.slice(1), quiet = a[k] !== to; if (!!rowFlags(tracks, 'A', row).mute !== quiet) tracks = setRowFlags(tracks, 'A', row, { mute: quiet }) }
  return withProd({ ...p, tracks, texts: [...p.texts.filter((x) => !x.cap), ...l.map((x) => ({ ...base, ...x, id: uid() }) as any)] }, { lang: { ...g, on: to, sets } as any })
}
const SOUNDS = ['[music]', '[soft music]', '[music stops]', '[door closes]', '[phone rings]', '[footsteps]', '[applause]', '[laughter]', '[sighs]', '[thunder]', '[wind]', '[silence]']
export function SubsWin({ E, arg, close }: P) {
  const p = E.p as Project, media = E.media as Record<string, Media>, ck = prodOf(p).check || {}, [tab, setTab] = useState<string>(arg || 'rules'), set0 = ck.rules || 'stream', r = RULES[set0].r, skip = useMemo(() => new Set<string>(ck.subs || []), [ck.subs]), caps = capsOf(p), l = useMemo(() => lint(p, r, skip), [p, set0, skip]), can = l.filter((x) => x.fix).length
  const put = (c: any) => E.commit(withProd(E.pRef.current, { check: { ...prodOf(E.pRef.current).check, ...c } })), as = (x: (typeof l)[number]): Fault => ({ key: `${x.id}:${x.k}`, t: x.at, d: 0, k: x.k, lv: x.bad ? 'bad' : 'warn', name: x.name, note: `${(p.texts.find((t) => t.id === x.id)?.text || '').replace(/\n/g, ' / ').slice(0, 42)} · ${x.note}`, id: x.id, fix: x.fix ? (q) => mend(q, r, x) : undefined })
  const all = () => { let q = E.pRef.current as Project; for (let i = 0; i < 3; i++) q = mend(q, r); const left = lint(q, r, skip).length; E.commit(q); toast(left ? `${l.length - left > 0 ? l.length - left : 0} ${tr('mended')}, ${left} ${tr('need a person')}` : tr('All subtitles follow the rules now')) }
  // ── sounds ──
  const [who, setWho] = useState(''), t0 = E.tRef.current as number, here = caps.find((x) => t0 >= x.start - 0.01 && t0 < x.start + x.dur), say = (s: string) => {
    const q = E.pRef.current as Project, st = here ? capsOf(q).find((x) => x.id === here.id) : null; if (st) return E.commit({ ...q, texts: q.texts.map((x) => (x.id === st.id ? { ...x, text: `${s} ${x.text}` } : x)) })
    const nx = capsOf(q).find((x) => x.start > t0), look = capsOf(q)[0]; E.commit({ ...q, texts: [...q.texts, { ...(look || { x: 0.5, y: 0.86, size: 54, color: '#ffffff', bg: '#000000b3', font: 'sans', anim: 'none', stroke: false, cap: true }), words: undefined, id: uid(), text: s, start: +t0.toFixed(3), dur: +Math.max(0.5, Math.min(2, nx ? nx.start - t0 - 0.07 : 2)).toFixed(3) } as any] })
  }
  const auto = () => {
    const q = E.pRef.current as Project, cs = capsOf(q), add: any[] = [], look = cs[0]; if (!look) return; const free = (t: number) => ![...cs, ...add].some((x) => t < x.start + x.dur + 0.1 && t + 0.9 > x.start)
    q.audio.filter((a) => !a.off && a.volume > 0).sort((a, b) => a.start - b.start).forEach((a) => { const role = roleOf(q, media, `A${a.row || 0}`), n = (media[a.media]?.name || '').replace(/\.\w+$/, '').replace(/^\d+[-_ ]*/, '').replace(/[-_]+/g, ' ').replace(/\s*\d+$/, '').trim().toLowerCase(); if (role === 'dx' || role === 'ad' || /room tone|2-pop/.test(n)) return; const t = [0, 0.5, 1, 1.5, 2, 3, 4].map((d) => a.start + d).find((x) => x < a.start + a.out - a.in && free(x)); if (t === undefined) return; const nx = cs.find((x) => x.start > t); add.push({ ...look, words: undefined, id: uid(), text: role === 'mx' ? '[music]' : `[${n.slice(0, 40) || 'sound'}]`, start: +t.toFixed(3), dur: +Math.max(0.8, Math.min(2, nx ? nx.start - t - 0.1 : 2)).toFixed(3) }) })
    if (!add.length) return toast(tr('No music or effect has room for a description. Say what each track carries under Languages.'), false); E.commit({ ...q, texts: [...q.texts, ...add].slice(0, 500) }); toast(`${add.length} ${tr('sounds described')}`)
  }, plain = () => { const q = E.pRef.current as Project; E.commit({ ...q, texts: q.texts.flatMap((x) => { if (!x.cap) return [x]; const s = x.text.replace(/\[[^\]]+\]\s*/g, '').replace(/^[\p{Lu}][\p{Lu}\p{L} .'-]{0,24}:\s+/gmu, '').trim(); return s ? [{ ...x, text: s }] : [] }) }) }
  // ── languages ──
  const g: Lang = (prodOf(p).lang as any) || {}, on = g.on || 'en', langs = [...new Set([on, ...Object.keys(g.sets || {}), ...Object.values(g.a || {})])], [to, setTo] = useState('bn'), [busy, setBusy] = useState(false), lang = (c: Partial<Lang>) => E.commit(withProd(E.pRef.current, { lang: { ...g, ...c } as any }))
  const translate = async () => { const c = caps.filter((x) => !x.tr); setBusy(true); try { const r2 = await post('/api/video/studio/translate-lines', { lines: c.map((x) => x.text), target: to, name: nameOf(to) }); const q = E.pRef.current as Project, g2: Lang = (prodOf(q).lang as any) || {}; E.commit(withProd(q, { lang: { ...g2, on: g2.on || 'en', sets: { ...(g2.sets || {}), [to]: c.map((x, i) => ({ start: x.start, dur: x.dur, text: r2.lines[i] || '' })).filter((x) => x.text) } } as any })); toast(`${nameOf(to)}: ${c.length} ${tr('subtitles')}. ${tr('Read them before you publish.')}`) } catch (e) { oops(e) } finally { setBusy(false) } }
  const n = fileOf(p.name), out = (k: string) => { if (k === 'vtt') save(toVtt(p), n + '.vtt'); else { const s = toScc(p); save(s.text, n + '.scc'); if (s.lost || s.late) toast(`${s.lost ? `${s.lost} ${tr('letters do not exist in this format')}. ` : ''}${s.late ? `${s.late} ${tr('subtitles come a little late: the format needs time to send them.')}` : ''}`, false) } }, latin = !caps.some((x) => /[^\u0000-\u024f\u2000-\u206f♪™]/.test(x.text))
  const foot = tab === 'rules' ? <>{l.length > 0 && <Btn l="Save CSV" on={() => save(csv([['Timecode', 'Finding', 'Details', 'Subtitle'], ...l.map((x) => [tcOf(p, x.at), x.name, x.note, p.texts.find((t) => t.id === x.id)?.text || ''])]), `${n} subtitle check.csv`)} />}<span className="flex-1" /><Btn l="Mend What Can Be Mended" main off={!can} on={all} /></>
    : tab === 'sdh' ? <><Btn l="Take All Sounds Out" off={!caps.some((x) => /\[[^\]]+\]/.test(x.text))} on={plain} /><span className="flex-1" /><Btn l="Describe Music and Effects" main off={!caps.length || !p.audio.length} on={auto} /></>
    : <><Btn l="Save VTT" off={!caps.length} on={() => out('vtt')} /><Btn l="Save SCC" off={!caps.length || !latin} why={latin ? undefined : 'SCC can only hold Latin letters.'} on={() => out('scc')} /></>
  return <Win title="Subtitle Tools" size="is-l" close={close} foot={foot}>
    <Tabs label="Part" v={tab} set={setTab} l={[['rules', 'Rules', l.length], ['sdh', 'Sounds and Speakers'], ['lang', 'Languages']]} />
    {!caps.length && tab !== 'lang' ? <Empty>{tr('This timeline has no subtitles yet. Make them under Captions, or import an .srt, .vtt or .scc file.')}</Empty> : tab === 'rules' ? <>
      <Row l="Check for" note={`${r.cps} ${tr('letters a second')}, ${r.chars} ${tr('letters a line')}, ${r.lines} ${tr('lines')}, ${r.min.toFixed(2)}–${r.max} s`}><Pick label="Check for" v={set0} set={(v) => put({ rules: v })} l={Object.entries(RULES).map(([k, x]) => [k, x.name] as [string, string])} /></Row>
      {l.length ? <Faults l={l.map(as)} code={(t) => tcOf(p, t)} go={(f) => { E.seek(f.t + 0.02); if (f.id) E.pickAny2('text', f.id) }} fix={(f) => E.commit(f.fix!(E.pRef.current))} skip={(f) => put({ subs: [...skip, f.key].slice(-400) })} /> : <Empty>{tr('All subtitles follow the rules.')}</Empty>}
      {skip.size > 0 && <p className="fm-p">{tr('Put aside')}: {skip.size}. <button type="button" className="fm-link" onClick={() => put({ subs: [] })}>{tr('Show them again')}</button></p>}</>
    : tab === 'sdh' ? <><p className="fm-p">{here ? `${tr('It goes in front of')} "${here.text.replace(/\n/g, ' ').slice(0, 50)}".` : tr('No subtitle is at the playhead: a new one is made there.')}</p>
      <Row l="Sound"><div className="pr-badges">{SOUNDS.map((s) => <button key={s} type="button" onClick={() => say(s)}>{s}</button>)}</div></Row>
      <Row l="Speaker"><form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (who.trim() && here) say(`${who.trim().toUpperCase()}:`) }}><input type="text" list="pr-who" value={who} aria-label={tr('Speaker')} placeholder={tr('Name')} onChange={(e) => setWho(e.target.value)} /><datalist id="pr-who">{[...new Set((prodOf(p).credits || []).filter((c) => c.sec === 'cast').map((c) => c.role))].map((x) => <option key={x} value={x} />)}</datalist><Btn l="Add the Name" off={!who.trim() || !here} on={() => say(`${who.trim().toUpperCase()}:`)} /></form></Row></>
    : <><Row l="Now showing"><Pick label="Now showing" v={on} set={(v) => { E.commit(speak(E.pRef.current, v)); toast(nameOf(v)) }} l={langs.map((k) => [k, nameOf(k)] as [string, string])} /></Row>
      <Row l="These subtitles are in" note="Say it once, so the right file gets the right name."><Sel label="These subtitles are in" v={on} set={(v) => { const s = { ...(g.sets || {}) }; if (s[v]) return toast(tr('There already are subtitles in this language.'), false); lang({ on: v }) }} l={LANG} /></Row>
      <Row l="Add a language" note="Translated on this PC by the language model Fulato Studio uses."><Sel label="Add a language" v={to} set={setTo} l={LANG.filter(([k]) => k !== on)} /><Btn l={busy ? 'Translating…' : 'Translate'} off={busy || !caps.length} on={() => void translate()} /></Row>
      {Object.entries(g.sets || {}).map(([k, s]) => <div key={k} className="pr-line"><b>{nameOf(k)}</b><span>{s.length} {tr('subtitles')}</span><Drop l="Remove" on={() => { const x = { ...g.sets }; delete x[k]; lang({ sets: x }) }} /></div>)}
      {tracksOf(p).some((x) => x.k[0] === 'A') && <><h4 className="pr-h">{tr('Sound tracks')}</h4><p className="fm-p">{tr('A track with a language is only heard while that language is shown. Music and effects need none.')}</p>{tracksOf(p).filter((x) => x.k[0] === 'A').map((x) => <Row key={x.k} l={x.name}><Sel label={x.name} v={g.a?.[x.k] || ''} set={(v) => { const a = { ...(g.a || {}) }; if (v) a[x.k] = v; else delete a[x.k]; lang({ a }) }} l={[['', 'Every language'], ...LANG]} /><Pick tight label={tr('Carries')} v={roleOf(p, media, x.k)} set={(v) => E.commit(withProd(E.pRef.current, { roles: { ...prodOf(p).roles, [x.k]: v as any } }))} l={[['dx', 'Voice'], ['mx', 'Music'], ['fx', 'Effects'], ['ad', 'Audio description']]} /></Row>)}</>}</>}
  </Win>
}
