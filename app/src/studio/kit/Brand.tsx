/** Brand kits (logo, colors, fonts, lower thirds, intro and outro) and the fonts themselves. */
import { useEffect, useMemo, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { toast } from '../../api'
import { clipLen, sendFile, uid, type Txt } from '../../Editor'
import { fontCss, loadFonts, missing, takeFonts, useFonts } from '../../fonts'
import { fontsOf, swapFont } from './fontuse'
import { FontPick } from '../FontPick'
import type { Clip, Media, Project } from '../host'
import { topOvl } from '../cuts'
import { askName } from '../menu/ask'
import { pickFile } from '../menu/Host'
import { tr } from '../menu/i18n'
import { Btn, Check, Pick, Row, Win } from '../menu/Win'
import { Drop, Empty, Sel, Tabs, Text, thumb, type P } from '../prod/ui'
import { ask, lane, oops } from './data'
import { useKept } from './store'
import { Slide } from './ui'

export type Brand = { id: string; name: string; logo?: string; pos: string; size: number; op: number; cols: string[]; head: string; body: string; low: string; intro?: string; outro?: string; site?: string }
const NEW = (name: string): Brand => ({ id: uid(), name, pos: 'tr', size: 0.12, op: 0.9, cols: ['#f2a93b', '#ffffff', '#15171c'], head: 'bold', body: 'sans', low: 'bar' })
const POS: [string, string][] = [['tl', 'Top left'], ['tr', 'Top right'], ['bl', 'Bottom left'], ['br', 'Bottom right']], LOW: [string, string][] = [['bar', 'Bar'], ['box', 'Box'], ['line', 'Two lines'], ['plain', 'Plain']]
const light = (h: string) => { const n = parseInt(h.slice(1), 16); return ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114 > 150 }
/** The parts of a lower third in the colors and fonts of a brand. */
export function lowerThird(b: Brand, name: string, role: string, start: number, dur: number, row = 0): Txt[] {
  const [c0, c1 = '#ffffff', c2 = '#15171c'] = b.cols, base = { start: +start.toFixed(3), dur, x: 0.07, al: 'l', anim: 'slide', out: 'fade', stroke: false } as any
  const one = (o: any, i: number): Txt => ({ ...base, id: uid(), row: row + i, ...o }) as Txt, on = light(c0) ? '#111111' : '#ffffff'
  if (b.low === 'bar') return [one({ text: name, y: 0.8, size: 58, font: b.head, color: on, bg: c0 }, 0), ...(role ? [one({ text: role, y: 0.875, size: 34, font: b.body, color: light(c2) ? '#111111' : '#ffffff', bg: c2 }, 1)] : [])]
  if (b.low === 'box') return [one({ text: role ? `${name}\n${role}` : name, y: 0.82, size: 46, font: b.head, color: light(c2) ? '#111111' : '#ffffff', bg: c2, rd: 0.25 }, 0)]
  if (b.low === 'line') return [one({ text: name, y: 0.8, size: 60, font: b.head, color: c0, bg: '' }, 0), ...(role ? [one({ text: role, y: 0.87, size: 36, font: b.body, color: c1, bg: '' }, 1)] : [])]
  return [one({ text: role ? `${name}  |  ${role}` : name, y: 0.85, size: 44, font: b.body, color: c1, bg: '' }, 0)]
}
/** Moves everything after the start, or takes that move back. */
const shift = (p: Project, d: number): Project => { const s = <T extends { start: number }>(l: T[]) => l.map((x) => ({ ...x, start: Math.max(0, +(x.start + d).toFixed(3)) })); return { ...p, texts: s(p.texts), audio: s(p.audio), overlays: s(p.overlays), adjust: s(p.adjust || []), marks: (p as any).marks?.map((m: any) => ({ ...m, t: Math.max(0, m.t + d) })) } as Project }
type What = { logo: boolean; style: boolean; caps: boolean; ends: boolean }
export function applyBrand(p0: Project, media: Record<string, Media>, b: Brand, w: What): Project {
  let p = p0; const clip = (id: string, m: Media): Clip => ({ id, media: (m as any).id, in: 0, out: m.kind === 'image' ? 3 : m.duration, speed: 1, volume: 1, fit: 'cover' }) as Clip, of = (id?: string) => (id && media[id] ? ({ ...media[id], id } as any as Media) : null)
  if (w.ends) {
    const was = p.clips.find((c) => c.id === 'brandintro'); if (was) p = shift({ ...p, clips: p.clips.filter((c) => c !== was) }, -clipLen(was)); p = { ...p, clips: p.clips.filter((c) => c.id !== 'brandoutro') }
    const a = of(b.intro), z = of(b.outro); if (a) { const c = clip('brandintro', a); p = { ...shift(p, clipLen(c)), clips: [c, ...p.clips] } } if (z) p = { ...p, clips: [...p.clips, clip('brandoutro', z)] }
  }
  if (w.style || w.caps) p = { ...p, texts: p.texts.map((t) => (t.cap ? (w.caps ? { ...t, font: b.body, ...(t.hl ? { hl: b.cols[0] } : {}), ...(t.hbg ? { hbg: b.cols[0] } : {}) } : t) : w.style ? { ...t, font: t.size >= 56 ? b.head : b.body, ...(t.bg ? { bg: b.cols[0], color: light(b.cols[0]) ? '#111111' : '#ffffff' } : { color: b.cols[1] || t.color }) } : t)) as Txt[] }
  if (w.logo && b.logo && media[b.logo]) {
    const m = media[b.logo] as any, end = p.clips.reduce((s, c) => s + clipLen(c), 0) || 5, a = p.clips[0]?.id === 'brandintro' ? clipLen(p.clips[0]) : 0, last = p.clips[p.clips.length - 1], z = last?.id === 'brandoutro' ? end - clipLen(last) : end, ar = (m.w || 1) / (m.h || 1), h = (b.size * p.w) / ar / p.h, gx = 0.03 * Math.min(1, p.h / p.w), gy = 0.03 * Math.min(1, p.w / p.h)
    p = { ...p, overlays: p.overlays.filter((o) => o.id !== 'brandlogo') }; p = { ...p, overlays: [...p.overlays, { ...topOvl(b.logo, a, Math.max(0.5, z - a), 0), id: 'brandlogo', w: b.size, opacity: b.op, x: b.pos[1] === 'l' ? gx + b.size / 2 : 1 - gx - b.size / 2, y: b.pos[0] === 't' ? gy + h / 2 : 1 - gy - h / 2, row: lane(p, a, z) } as any] }
  }
  return p
}
export function BrandWin({ E, close }: P) {
  const media = E.media as Record<string, Media>, [all, setAll] = useKept<{ cur: string; l: Brand[] }>('brands', { cur: '', l: [] }), b = all.l.find((x) => x.id === all.cur) || all.l[0], [w, setW] = useKept<What>('brandwhat', { logo: true, style: true, caps: true, ends: true }), [who, setWho] = useState({ name: '', role: '' }), f = useFonts()
  useEffect(() => { void loadFonts() }, []); const put = (c: Partial<Brand>) => b && setAll({ l: all.l.map((x) => (x.id === b.id ? { ...x, ...c } : x)) }), lost = b ? missing([b.head, b.body], f) : []
  const add = async () => { const n = await askName(tr('Name of the client or channel')); if (n) { const x = NEW(n); setAll({ cur: x.id, l: [...all.l, x] }) } }
  const file = async (k: 'logo' | 'intro' | 'outro') => { const [x] = await pickFile(k === 'logo' ? 'image/*' : 'video/*,image/*'); if (!x) return; try { const r = await sendFile(x, x.name); E.addMedia(r.media); put({ [k]: r.media.id }) } catch (e) { oops(e) } }
  const Slot = ({ k, l }: { k: 'logo' | 'intro' | 'outro'; l: string }) => { const id = b![k], kinds = k === 'logo' ? ['image'] : ['video', 'image'], pool = Object.entries(media).filter(([, m]) => kinds.includes(m.kind) && !m.lost).reverse().filter(([i], n) => n < 80 || i === id); return <span className="kt-slot">{id && media[id] ? <img src={thumb(id)} alt="" /> : <i />}<Sel label={l} v={id || ''} l={[['', id && !media[id] ? 'The file is gone' : 'None'], ...pool.map(([i, m]) => [i, m.name] as [string, string])]} set={(v) => put({ [k]: v || undefined })} /><Btn l="Import..." on={() => void file(k)} /></span> }
  const go = () => { E.commit(applyBrand(E.pRef.current, media, b!, w)); toast(`${b!.name}: ${tr('applied to this film')}`); close() }
  const lower = () => { const p = E.pRef.current as Project, t = E.tRef.current as number; let row = 0; while (p.texts.some((x) => (x.row || 0) >= row && (x.row || 0) < row + 2 && x.start < t + 4 && x.start + x.dur > t)) row++; const l = lowerThird(b!, who.name.trim() || tr('Name'), who.role.trim(), t, 4, row); E.commit({ ...p, texts: [...p.texts, ...l] }); E.setSel({ kind: 'text', id: l[0].id }); toast(tr('Lower third added at the playhead')) }
  return <Win title="Brand Kit" size="is-l" close={close} foot={b ? <><Btn l="Delete Kit" on={() => { const l = all.l.filter((x) => x.id !== b.id); setAll({ cur: l[0]?.id || '', l }) }} /><span className="flex-1" /><Btn l="Apply to This Film" main off={!Object.values(w).some(Boolean)} on={go} /></> : <Btn l="New Kit..." main first on={() => void add()} />}>
    {!b ? <Empty>{tr('Keep the logo, colors, fonts, intro and outro of a client or a channel together, and put them on any film with one click.')}</Empty> : <>
      <Row l="Kit"><span className="kt-slot"><Sel label="Kit" v={b.id} l={all.l.map((x) => [x.id, x.name] as [string, string])} set={(v) => setAll({ cur: v })} /><Btn l="New..." on={() => void add()} /></span></Row>
      <Row l="Name"><Text label="Name" v={b.name} max={60} set={(v) => v.trim() && put({ name: v.trim() })} /></Row>
      <Row l="Colors" note="These colors are offered in every color field of the editor."><span className="kt-cols">{b.cols.map((c, i) => <span key={i}><input type="color" aria-label={`${tr('Color')} ${i + 1}`} value={c} onChange={(e) => put({ cols: b.cols.map((x, k) => (k === i ? e.target.value : x)) })} />{b.cols.length > 1 && <Drop l="Remove this color" on={() => put({ cols: b.cols.filter((_, k) => k !== i) })} />}</span>)}{b.cols.length < 10 && <button type="button" className="nle-icon" title={tr('Add a color')} aria-label={tr('Add a color')} onClick={() => put({ cols: [...b.cols, '#888888'] })}><Plus size={15} /></button>}</span></Row>
      <Row l="Title font"><span className="kt-slot"><FontPick label="Title font" v={b.head} set={(v) => put({ head: v })} /><b className="kt-sample" style={{ fontFamily: fontCss(b.head) }}>{b.name}</b></span></Row>
      <Row l="Text font" note={lost.length ? `${tr('Not on this PC')}: ${lost.join(', ')}` : undefined}><span className="kt-slot"><FontPick label="Text font" v={b.body} set={(v) => put({ body: v })} /><b className="kt-sample" style={{ fontFamily: fontCss(b.body), fontWeight: 400 }}>{b.name}</b></span></Row>
      <Row l="Logo"><Slot k="logo" l="Logo" /></Row>
      {b.logo && <><Row l="Logo place"><Sel label="Logo place" v={b.pos} l={POS} set={(v) => put({ pos: v })} /></Row><Row l="Logo size"><Slide label="Logo size" v={b.size} min={0.03} max={0.5} set={(v) => put({ size: v })} /></Row><Row l="Logo opacity"><Slide label="Logo opacity" v={b.op} min={0.1} set={(v) => put({ op: v })} /></Row></>}
      <Row l="Intro"><Slot k="intro" l="Intro" /></Row><Row l="Outro"><Slot k="outro" l="Outro" /></Row>
      <Row l="Lower third"><Pick label="Lower third" v={b.low} l={LOW} set={(v) => put({ low: v })} /></Row>
      <Row l=" "><span className="kt-slot"><input type="text" aria-label={tr('Name')} placeholder={tr('Name')} maxLength={80} value={who.name} onChange={(e) => setWho({ ...who, name: e.target.value })} /><input type="text" aria-label={tr('Role')} placeholder={tr('Role')} maxLength={80} value={who.role} onChange={(e) => setWho({ ...who, role: e.target.value })} /><Btn l="Add at the Playhead" on={lower} /></span></Row>
      <Row l="Apply" wide><div className="kt-checks"><Check v={w.logo} set={(v) => setW({ logo: v })} l="Logo over the whole film" /><Check v={w.style} set={(v) => setW({ style: v })} l="Colors and fonts of the titles" /><Check v={w.caps} set={(v) => setW({ caps: v })} l="Font and highlight of the captions" /><Check v={w.ends} set={(v) => setW({ ends: v })} l="Intro and outro" /></div></Row></>}
  </Win>
}

// ── fonts ──
export function FontsWin({ E, arg, close }: P) {
  const f = useFonts(), p = E.p as Project, [tab, setTab] = useState<string>(arg === 'missing' ? 'film' : 'mine'), [q, setQ] = useState(''), [say, setSay] = useState(''), [net, setNet] = useState(''), [busy, setBusy] = useState(''), [to, setTo] = useState<Record<string, string>>({}), used = useMemo(() => fontsOf(p), [p]), lost = missing(used.keys(), f)
  useEffect(() => { void loadFonts(true) }, [])
  const take = (r: any) => { if (r?.mine) takeFonts(r) }, text = say || 'Aa Bb 123 हिन्दी'
  const add = async (l: File[]) => { for (const x of l) { setBusy(x.name); try { const data = await new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = no; r.readAsDataURL(x) }); take(await ask<any>('fontadd', { name: x.name, data })) } catch (e) { oops(e) } } setBusy(''); void loadFonts(true) }
  const google = async (n: string) => { setBusy(n); const r = await ask<any>('fontnet', { family: n }); setBusy(''); if (r) { await loadFonts(true); toast(`${n}: ${tr('added')}`); setNet('') } }
  const hit = (n: string) => n.toLowerCase().includes(q.trim().toLowerCase())
  return <Win title="Fonts" size="is-l" close={close} foot={<><span className="pr-sum">{busy && `${tr('Adding')} ${busy}…`}</span><Btn l="Add Font Files..." main={tab === 'mine'} off={!!busy} on={() => void pickFile('.ttf,.otf,.woff,.woff2,.ttc', true).then(add)} /></>}>
    <div onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault() }} onDrop={(e) => { const l = [...e.dataTransfer.files].filter((x) => /\.(ttf|otf|woff2?|ttc)$/i.test(x.name)); if (l.length) { e.preventDefault(); e.stopPropagation(); void add(l) } }}>
    <Tabs label="Fonts" v={tab} set={setTab} l={[['mine', 'My fonts', f.mine.length], ['pc', 'Fonts of this PC'], ['net', 'Google Fonts'], ['film', 'In this film', lost.length]]} />
    {(tab === 'mine' || tab === 'pc') && <div className="kt-two-f"><input type="search" aria-label={tr('Search')} placeholder={tr('Search')} value={q} onChange={(e) => setQ(e.target.value)} /><input type="text" aria-label={tr('Sample text')} placeholder={tr('Sample text')} maxLength={60} value={say} onChange={(e) => setSay(e.target.value)} /></div>}
    {tab === 'mine' && (f.mine.length ? <div className="kt-list is-fonts">{f.mine.filter((x) => hit(x.family)).map((x) => <div key={x.id}><b style={{ fontFamily: fontCss(x.family), fontWeight: x.weight, fontStyle: x.italic ? 'italic' : undefined }}>{text}</b><span>{x.family} {x.style}</span>{!x.embed && <small title={tr('The maker of this font does not allow it to be passed on, so an archive leaves it out.')}>{tr('Not for archives')}</small>}<button type="button" className="nle-icon" title={tr('Remove')} aria-label={`${tr('Remove')} ${x.family} ${x.style}`} onClick={() => void ask('fontgone', { id: x.id }).then(take).then(() => loadFonts(true))}><Trash2 size={14} /></button></div>)}</div> : <Empty>{tr('Drop TTF, OTF or WOFF files here. They can then be used in every title, caption and graphic, in the preview and in the export.')}</Empty>)}
    {tab === 'pc' && <div className="kt-list is-fonts">{f.pc.filter(hit).slice(0, 400).map((x) => <div key={x}><b style={{ fontFamily: fontCss(x) }}>{text}</b><span>{x}</span></div>)}</div>}
    {tab === 'net' && <><Row l="Name of the font" note="The font is fetched once from Google Fonts and then kept on this PC. Only its name is sent."><span className="kt-slot"><input type="text" aria-label={tr('Name of the font')} placeholder="Poppins" maxLength={40} value={net} onChange={(e) => setNet(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && net.trim()) void google(net.trim()) }} /><Btn l="Get" main off={!net.trim() || !!busy} on={() => void google(net.trim())} /></span></Row><div className="kt-checks">{['Inter', 'Poppins', 'Montserrat', 'Bebas Neue', 'Anton', 'Oswald', 'Playfair Display', 'Roboto Mono', 'Hind Siliguri', 'Noto Sans Bengali', 'Baloo Da 2', 'Archivo Black'].map((n) => <Btn key={n} l={n} off={!!busy || f.mine.some((x) => x.family === n)} on={() => void google(n)} />)}</div></>}
    {tab === 'film' && (used.size ? <div className="kt-list is-fonts">{[...used].map(([n, k]) => { const gone = lost.includes(n); return <div key={n}><b style={{ fontFamily: fontCss(n) }}>{n}</b><span>{tr('Used')}: {k}</span>{gone ? <><small className="is-bad">{tr('Not on this PC')}</small><FontPick label="Use instead" v={to[n] || 'sans'} set={(v) => setTo({ ...to, [n]: v })} /><Btn l="Replace" on={() => { E.commit(swapFont(E.pRef.current, n, to[n] || 'sans')); toast(`${n}: ${tr('replaced')}`) }} /><Btn l="Look on Google Fonts" off={!!busy} on={() => void google(n)} /></> : <small>{tr('Ready')}</small>}</div> })}</div> : <Empty>{tr('This film uses only the built-in fonts, which are on every PC.')}</Empty>)}
    </div></Win>
}
