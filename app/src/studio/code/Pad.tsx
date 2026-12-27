/** The field for code: colors, suggestions, find and replace, its own undo for every file, and a slider or color field for what the caret stands on. */
import { ArrowDown, ArrowUp, ChevronRight, Replace, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { colorize, langOf } from '../colorize'
import { COLOR, EASES, FULATO, fill, heldAt, hexOf, inForm, tidy, tips, zoneAt, type Tip } from './know'

type Step = { t: string; a: number; b: number }
export type History = Map<string, { l: Step[]; i: number; key: string; at: number }>
export type PadDo = 'undo' | 'redo' | 'find' | 'replace' | 'comment' | 'up' | 'down' | 'copyDown' | 'drop' | 'next' | 'tidy' | 'suggest'
export type Pad = { go: (line: number, col?: number, len?: number) => void; write: (s: string) => void; run: (d: PadDo) => void }
type Hit = [number, number, string, string?]
const LH = 19, PAIR: Record<string, string> = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'", '`': '`' }
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const lineOf = (t: string, at: number) => { let n = 1; for (let i = t.indexOf('\n'); i >= 0 && i < at; i = t.indexOf('\n', i + 1)) n++; return n }

/** The bracket that belongs to the one at the caret. */
function partner(t: string, at: number): [number, number] | null {
  for (const p of [at, at - 1]) {
    const c = t[p], open = '([{'.indexOf(c), shut = ')]}'.indexOf(c)
    if (!c || (open < 0 && shut < 0)) continue
    const a = '([{'[Math.max(open, shut)], b = ')]}'[Math.max(open, shut)], d = open >= 0 ? 1 : -1
    for (let i = p, n = 0, k = 0; i >= 0 && i < t.length && k < 60_000; i += d, k++) { if (t[i] === a) n += d; else if (t[i] === b) n -= d; if (!n) return [Math.min(p, i), Math.max(p, i)] }
  }
  return null
}
/** The text before the caret, with the word that was taken added to what is imported from "fulato". */
function imported(head: string, rest: string, x: Tip): string {
  if (!FULATO.includes(x) || new RegExp(`import[^;]*\\b${x.text}\\b[^;]*from`).test(head)) return head
  const m = head.match(/import\s*\{([^}]*?)\s*,?\s*\}\s*from\s*["']fulato["']/)
  if (m) { const i = m.index! + m[0].indexOf('{') + 1 + m[1].length; return head.slice(0, i) + (m[1].trim() ? ', ' : ' ') + x.text + head.slice(i) }
  return /["']fulato["']/.test(head + rest) ? head : `import { ${x.text} } from "fulato"\n${head}`
}
const wordAt = (t: string, a: number): [number, number] => { let i = a, j = a; while (i && /[\w$-]/.test(t[i - 1])) i--; while (j < t.length && /[\w$-]/.test(t[j])) j++; return [i, j] }

export function Pad({ ref, file, text, set, save, marks, files = [], hist, onAt, foot, tall }: {
  ref: React.Ref<Pad>; file: string; text: string; set: (t: string) => void; save: () => void; marks: Map<number, string>; files?: string[]; hist: History
  onAt?: (x: { line: number; to: number; selected: string; at: number }) => void; foot?: React.ReactNode; tall?: boolean
}) {
  const area = useRef<HTMLTextAreaElement>(null), box = useRef<HTMLDivElement>(null), pre = useRef<HTMLPreElement>(null), leave = useRef(false), want = useRef<{ a: number; b: number; see?: boolean } | null>(null), stops = useRef<[number, number][]>([])
  const [hot, setHot] = useState(0), [sel, setSel] = useState([0, 0]), [tip, setTip] = useState<{ from: number; l: Tip[]; i: number; x: number; y: number; up: boolean } | null>(null)
  const [find, setFind] = useState<{ q: string; to: string; case: boolean; word: boolean; regex: boolean; more: boolean } | null>(null), field = useRef<HTMLInputElement>(null)
  const lang = langOf(file), n = useMemo(() => text.split('\n').length, [text]), html = useMemo(() => colorize(text, lang) + '\n', [text, lang]), live = useRef(text); live.current = text

  // ── undo: every file has its own, also for what an AI app or a field changed ──
  const past = () => { let h = hist.get(file); if (!h) hist.set(file, (h = { l: [{ t: live.current, a: 0, b: 0 }], i: 0, key: '', at: 0 })); return h }
  useEffect(() => { const h = past(); if (h.l[h.i].t !== text) { h.l = [...h.l.slice(0, h.i + 1), { t: text, a: 0, b: 0 }].slice(-300); h.i = h.l.length - 1; h.key = '' } }, [file, text])  // eslint-disable-line react-hooks/exhaustive-deps
  const keep = (t: string, a: number, b: number, key: string) => {
    const h = past(), now = Date.now(), e = area.current
    if (key && key === h.key && now - h.at < 900 && h.i > 0) { h.l = [...h.l.slice(0, h.i), { t, a, b }] } else { if (e) h.l[h.i] = { ...h.l[h.i], a: sel[0], b: sel[1] }; h.l = [...h.l.slice(0, h.i + 1), { t, a, b }].slice(-300); h.i = h.l.length - 1 }
    h.key = key; h.at = now
  }
  /** New text, and where the caret stands then. */
  const put = (t: string, a: number, b = a, key = '', see = true) => { if (t === live.current) { area.current?.setSelectionRange(a, b); return } keep(t, a, b, key); want.current = { a, b, see }; live.current = t; setHot(0); set(t); setSel([a, b]) }
  const back = (d: 1 | -1) => { const h = past(), s = h.l[h.i + d]; if (!s) return; h.i += d; h.key = ''; want.current = { a: s.a, b: s.b, see: true }; live.current = s.t; stops.current = []; setTip(null); set(s.t); setSel([s.a, s.b]) }
  const swap = (from: number, to: number, s: string, a = from + s.length, b = a, key = '') => put(live.current.slice(0, from) + s + live.current.slice(to), a, b, key)
  useLayoutEffect(() => { const w = want.current, e = area.current; if (!w || !e || e.value !== live.current) return; want.current = null; e.setSelectionRange(w.a, w.b); if (w.see) show(w.b) }, [text])  // eslint-disable-line react-hooks/exhaustive-deps

  // ── places in the picture ──
  const spot = (at: number) => { // measured in the colored text, so it is right in every script
    const p = pre.current, b = p?.parentElement; if (!p || !b) return null
    const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT); let k = at, x = w.nextNode() as Text | null
    while (x && k > x.length) { k -= x.length; x = w.nextNode() as Text | null }
    const line = lineOf(live.current, at), y = (line - 1) * LH + 10; if (!x) return { x: 4, y }
    const r = document.createRange(); r.setStart(x, k); r.setEnd(x, k); const q = r.getClientRects()[0], o = b.getBoundingClientRect(); return { x: q && at && live.current[at - 1] !== '\n' ? q.left - o.left : 4, y }
  }
  const show = (at: number) => { const b = box.current, s = spot(at); if (!b || !s) return; const g = 52; if (s.y < b.scrollTop + 10) b.scrollTop = Math.max(0, s.y - 60); else if (s.y + LH > b.scrollTop + b.clientHeight - 24) b.scrollTop = s.y - b.clientHeight + 70; if (s.x < b.scrollLeft) b.scrollLeft = Math.max(0, s.x - 40); else if (s.x > b.scrollLeft + b.clientWidth - g - 20) b.scrollLeft = s.x - b.clientWidth + g + 60 }
  const go: Pad['go'] = (line, col = 0, len = 0) => { const e = area.current, b = box.current; if (!e || !b || !line) return; const l = live.current.split('\n'), a = l.slice(0, line - 1).join('\n').length + (line > 1 ? 1 : 0) + col; e.focus({ preventScroll: true }); e.setSelectionRange(a, a + len); setSel([a, a + len]); setHot(line); b.scrollTo({ top: Math.max(0, (line - 5) * LH), left: 0 }); if (len) show(a + len) }

  // ── suggestions ──
  const suggest = (asked: boolean, t = live.current, at = area.current?.selectionStart || 0) => {
    const r = tips(t, at, file, files, asked), w = t.slice(r.from, at)
    if (!r.l.length || (r.l.length === 1 && (r.l[0].put || r.l[0].text) === w)) return setTip(null)
    requestAnimationFrame(() => { const s = spot(r.from), b = box.current; if (!s || !b) return; const up = s.y - b.scrollTop > b.clientHeight * 0.6; setTip({ from: r.from, l: r.l, i: 0, x: Math.max(0, Math.min(s.x, b.scrollLeft + b.clientWidth - 330)), y: s.y, up }) })
  }
  const take = (x: Tip) => {
    const e = area.current!, at = e.selectionStart, t = live.current, from = tip!.from, lead = t.slice(t.lastIndexOf('\n', from - 1) + 1, from).match(/^[ \t]*/)![0]
    let p = x.put || x.text; if (/^[\w.]+\(/.test(p) && t[at] === '(') p = p.slice(0, p.indexOf('('))
    if (/: \$0;$/.test(p) && /^\s*:/.test(t.slice(at))) p = x.text
    const f = fill(p, lead), end = t.length - at; setTip(null)
    const left = f.stops.map(([a, b]) => [end + f.text.length - a, end + f.text.length - b] as [number, number])  // counted from the end: that does not move while an earlier place is filled in
    stops.current = left.slice(1); const own = /\.[tj]sx$/.test(file) ? imported(t.slice(0, from), t.slice(at), x) : t.slice(0, from), base = own.length
    put(own + f.text + t.slice(at), base + f.stops[0][0], base + f.stops[0][1]); e.focus({ preventScroll: true })
    if (/\/$/.test(x.text)) suggest(true)
  }

  // ── commands ──
  const rows = () => { const e = area.current!, t = live.current, a = t.lastIndexOf('\n', e.selectionStart - 1) + 1, to = e.selectionEnd > e.selectionStart && t[e.selectionEnd - 1] === '\n' ? e.selectionEnd - 1 : e.selectionEnd, z = t.indexOf('\n', to); return { a, b: z < 0 ? t.length : z, s: e.selectionStart, e: e.selectionEnd, t } }
  const run: Pad['run'] = (d) => {
    const e = area.current; if (!e) return; const r = rows(), { t } = r, part = t.slice(r.a, r.b)
    if (d !== 'find' && d !== 'replace') e.focus({ preventScroll: true })
    if (d === 'undo') back(-1); else if (d === 'redo') back(1); else if (d === 'suggest') suggest(true)
    else if (d === 'find' || d === 'replace') { const w = t.slice(r.s, r.e); setFind((o) => ({ to: '', case: false, word: false, regex: false, ...o, q: w && !w.includes('\n') ? w : o?.q || '', more: d === 'replace' || !!o?.more })); setTimeout(() => field.current?.select()) }
    else if (d === 'up' && r.a > 0) { const p = t.lastIndexOf('\n', r.a - 2) + 1, over = t.slice(p, r.a - 1), k = r.a - p; put(t.slice(0, p) + part + '\n' + over + t.slice(r.b), r.s - k, r.e - k) }
    else if (d === 'down' && r.b < t.length) { const q = t.indexOf('\n', r.b + 1), z = q < 0 ? t.length : q, under = t.slice(r.b + 1, z), k = under.length + 1; put(t.slice(0, r.a) + under + '\n' + part + t.slice(z), r.s + k, r.e + k) }
    else if (d === 'copyDown') put(t.slice(0, r.b) + '\n' + part + t.slice(r.b), r.s + part.length + 1, r.e + part.length + 1)
    else if (d === 'drop') { const last = r.b >= t.length, a = last ? Math.max(0, r.a - 1) : r.a; put(t.slice(0, a) + t.slice(last ? r.b : r.b + 1), a) }
    else if (d === 'tidy') { const s = tidy(t, file), l = lineOf(t, r.s) - 1; if (s !== t) put(s, s.split('\n').slice(0, l).join('\n').length + (l ? 1 : 0)) }
    else if (d === 'next') { const [a, b] = r.s === r.e ? wordAt(t, r.s) : [r.s, r.e], w = t.slice(a, b); if (!w) return; if (r.s === r.e) { e.setSelectionRange(a, b); setSel([a, b]); return } let i = t.indexOf(w, b); if (i < 0) i = t.indexOf(w); e.setSelectionRange(i, i + w.length); setSel([i, i + w.length]); show(i) }
    else if (d === 'comment') {
      const z = zoneAt(t, r.a, file), [o, c] = z === 'js' ? ['//', ''] : z === 'css' ? ['/*', '*/'] : z === 'html' || z === 'tag' ? ['<!--', '-->'] : ['', '']; if (!o) return
      const l = part.split('\n'), full = l.filter((x) => x.trim()), off = full.length > 0 && full.every((x) => x.trim().startsWith(o)), pad = Math.min(...full.map((x) => x.match(/^\s*/)![0].length))
      const next = l.map((x) => (!x.trim() ? x : off ? x.replace(o + ' ', '').replace(x.includes(o + ' ') ? '' : o, '').replace(c ? new RegExp(` ?${c.replace(/[*/]/g, '\\$&')}\\s*$`) : /$^/, '') : x.slice(0, pad) + o + ' ' + x.slice(pad) + (c && ' ' + c))).join('\n')
      put(t.slice(0, r.a) + next + t.slice(r.b), r.s === r.e ? Math.max(r.a, Math.min(r.a + next.length, r.s + (next.length - part.length) * (c && !off ? 0 : 1) + (c && !off ? o.length + 1 : 0))) : r.a, r.s === r.e ? undefined : r.a + next.length)
    }
  }
  const self: Pad = { go, run, write: (s) => { const e = area.current; if (e) { e.focus({ preventScroll: true }); swap(e.selectionStart, e.selectionEnd, s) } } }
  useLayoutEffect(() => { if (typeof ref === 'function') { ref(self); return () => { ref(null) } } if (ref) (ref as React.RefObject<Pad | null>).current = self })
  useEffect(() => { setHot(0); setTip(null); stops.current = []; setSel([0, 0]); box.current?.scrollTo(0, 0) }, [file])

  const key = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    e.stopPropagation(); const t = e.currentTarget, v = live.current, a = t.selectionStart, b = t.selectionEnd, mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), stop = () => e.preventDefault()
    if (e.nativeEvent.isComposing) return
    if (tip) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { stop(); return setTip({ ...tip, i: (tip.i + (e.key === 'ArrowDown' ? 1 : tip.l.length - 1)) % tip.l.length }) }
      if ((e.key === 'Enter' || e.key === 'Tab') && !mod && !e.shiftKey) { stop(); return take(tip.l[tip.i]) }
      if (e.key === 'Escape') { stop(); return setTip(null) }
    }
    const does = (d: PadDo) => { stop(); setTip(null); run(d) }
    if (mod && !e.altKey) {
      if (k === 's') { stop(); return save() } if (k === 'z') return does(e.shiftKey ? 'redo' : 'undo'); if (k === 'y') return does('redo'); if (k === 'f' && !e.shiftKey) return does('find'); if (k === 'h') return does('replace')
      if (k === '/' || e.code === 'Slash') return does('comment'); if (k === 'd') return does('next'); if (k === 'k' && e.shiftKey) return does('drop'); if (e.code === 'Space') return does('suggest')
    }
    if (e.altKey && !mod) { if (e.key === 'ArrowUp') return does('up'); if (e.key === 'ArrowDown') return does(e.shiftKey ? 'copyDown' : 'down'); if (e.shiftKey && k === 'f') return does('tidy') }
    if (e.key === 'Escape') { leave.current = true; stops.current = []; if (find) setFind(null); return }
    if (e.key === 'Tab' && !leave.current && !e.ctrlKey && !e.altKey) {
      stop()
      if (!e.shiftKey && stops.current.length) { const [x, y] = stops.current.shift()!, l = v.length; if (l - x >= 0) { t.setSelectionRange(l - x, l - y); setSel([l - x, l - y]); return show(l - y) } }
      if (a === b && !e.shiftKey) return swap(a, b, '  ')
      const from = v.lastIndexOf('\n', a - 1) + 1, part = v.slice(from, b), next = part.split('\n').map((x) => (e.shiftKey ? x.replace(/^ {1,2}|^\t/, '') : x && '  ' + x)).join('\n'); if (next === part) return
      const one = Math.max(from, a - (part.length - next.length)); return swap(from, b, next, a === b ? one : from, a === b ? one : from + next.length)
    }
    leave.current = false
    if (mod || e.altKey) return
    if (e.key === 'Enter' && a === b) {
      const line = v.slice(v.lastIndexOf('\n', a - 1) + 1, a), pad = line.match(/^[ \t]*/)![0], more = /[{([>]\s*$/.test(line) && !/\/>\s*$|<\/[^>]+>\s*$|=>\s*$/.test(line), shut = more && /^\s*(?:[})\]]|<\/)/.test(v.slice(a).split('\n')[0])
      if (pad || more) { stop(); const s = '\n' + pad + (more ? '  ' : ''); return swap(a, b, s + (shut ? '\n' + pad : ''), a + s.length) }
      return
    }
    if (e.key === 'Backspace' && a === b && a && PAIR[v[a - 1]] === v[a] && v[a]) { stop(); return swap(a - 1, a + 1, '') }
    if (e.key.length !== 1 || !lang) return
    if (a === b && v[a] === e.key && /[)\]}"'`]/.test(e.key) && !(/["'`]/.test(e.key) && v[a - 1] === '\\')) { stop(); t.setSelectionRange(a + 1, a + 1); setSel([a + 1, a + 1]); return setTip(null) }
    const c = PAIR[e.key]
    if (c && (a !== b ? !v.slice(a, b).includes('\n') || c !== e.key : (!v[a] || /[\s)\]};,>]/.test(v[a])) && !(c === e.key && /[\w"'`]/.test(v[a - 1] || '')) && zoneAt(v, a, file) !== 'html')) { stop(); setTip(null); return swap(a, b, e.key + v.slice(a, b) + c, a + 1, a + 1 + b - a) }
    if (e.key === '>' && a === b && (zoneAt(v, a, file) === 'tag' || /\.[tj]sx$/.test(file))) { // the end of a tag writes its closing one
      const m = v.slice(Math.max(0, a - 400), a).match(/<([A-Za-z][\w.]*)(?:\s[^<>]*)?$/); if (m && !v.slice(0, a).endsWith('/') && !v.slice(0, a).endsWith('=') && !/^(?:img|br|input|link|meta|hr|source|path|circle|rect|line)$/i.test(m[1]) && !v.slice(a).startsWith(`</${m[1]}>`)) { stop(); return swap(a, b, `></${m[1]}>`, a + 1) } }
  }
  const typed = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const t = e.target.value, a = e.target.selectionStart, how = e.nativeEvent as InputEvent, one = how.inputType?.startsWith('insertText') || how.inputType === 'insertCompositionText'
    keep(t, a, a, one ? (/\s/.test(how.data || '') ? 'space' : 'type') : how.inputType?.startsWith('deleteContent') ? 'delete' : ''); live.current = t; setHot(0); set(t); setSel([a, a])
    if (one && !how.isComposing && /[\w$.<\-/]$/.test(how.data || '')) suggest(false, t, a); else if (tip && how.inputType?.startsWith('delete')) suggest(false, t, a); else setTip(null)
  }
  const moved = () => { const e = area.current; if (!e || want.current) return; const a = e.selectionStart, b = e.selectionEnd; if (a !== sel[0] || b !== sel[1]) { setSel([a, b]); if (tip && (a !== b || a < tip.from)) setTip(null) } }
  const line = useMemo(() => lineOf(text, sel[0]), [text, sel[0]]), say = useRef(onAt); say.current = onAt
  useEffect(() => { say.current?.({ line, to: sel[1] > sel[0] ? lineOf(live.current, sel[1]) : line, selected: live.current.slice(sel[0], sel[1]), at: sel[0] }) }, [line, sel[0], sel[1], file])
  useEffect(() => { // the browser's own undo knows nothing of this one
    const e = area.current; if (!e) return
    const f = (x: InputEvent) => { if (x.inputType === 'historyUndo') { x.preventDefault(); run('undo') } else if (x.inputType === 'historyRedo') { x.preventDefault(); run('redo') } }
    e.addEventListener('beforeinput', f); return () => e.removeEventListener('beforeinput', f)
  })

  // ── what is marked in the text ──
  const hits = useMemo(() => { if (!find?.q) return []; try { const r = find.regex ? find.q : find.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), re = new RegExp(find.word ? `(?<![\\w])(?:${r})(?![\\w])` : r, find.case ? 'gm' : 'gim'), out: [number, number][] = []; for (const m of text.matchAll(re)) { if (m[0]) out.push([m.index!, m.index! + m[0].length]); if (out.length > 5000) break } return out } catch { return null } }, [find, text])
  const here = hits?.findIndex((x) => x[0] === sel[0] && x[1] === sel[1]) ?? -1
  const over = useMemo(() => {
    const all: Hit[] = [], w = sel[1] > sel[0] && sel[1] - sel[0] < 60 ? text.slice(sel[0], sel[1]) : ''
    for (const [a, b] of hits || []) all.push([a, b, a === sel[0] && b === sel[1] ? 'hit is-on' : 'hit'])
    const p = sel[0] === sel[1] ? partner(text, sel[0]) : null; if (p) for (const i of p) all.push([i, i + 1, 'pair'])
    if (!find && /^[\w$-]{2,}$/.test(w)) for (let i = text.indexOf(w); i >= 0 && all.length < 800; i = text.indexOf(w, i + w.length)) if (i !== sel[0]) all.push([i, i + w.length, 'same'])
    if (text.length < 200_000) for (const m of text.matchAll(COLOR)) all.push([m.index!, m.index! + m[0].length, 'tint', m[0]])
    let out = '', at = 0
    for (const [a, b, k, c] of all.sort((x, y) => x[0] - y[0])) { if (a < at) continue; out += esc(text.slice(at, a)) + `<mark class="is-${k}"${c && CSS.supports('color', c) ? ` style="--c:${c.replace(/[^\w#(),.% /]/g, '')}"` : ''}>${esc(text.slice(a, b))}</mark>`; at = b }
    return out + esc(text.slice(at)) + '\n'
  }, [text, hits, find, sel[0], sel[1]])
  const jump = (d: 1 | -1) => { if (!hits?.length) return; let i = here >= 0 ? here + d : d > 0 ? hits.findIndex((x) => x[0] >= sel[0]) : hits.filter((x) => x[0] < sel[0]).length - 1; if (i < 0 || i >= hits.length) i = d > 0 ? 0 : hits.length - 1; const [a, b] = hits[i]; area.current?.setSelectionRange(a, b); setSel([a, b]); setHot(0); show(b) }
  const one = (m: string) => { if (!find?.regex) return find!.to; try { return m.replace(new RegExp(find.q, find.case ? '' : 'i'), find.to) } catch { return m } }
  const change = (all: boolean) => {
    if (!find || !hits?.length) return
    if (all) { let out = '', at = 0; for (const [a, b] of hits) { out += text.slice(at, a) + one(text.slice(a, b)); at = b } return put(out + text.slice(at), Math.min(sel[0], out.length)) }
    if (here < 0) return jump(1); const [a, b] = hits[here], s = one(text.slice(a, b)); swap(a, b, s, a, a + s.length); const nx = hits[here + 1]; if (nx) { const d = s.length - (b - a); want.current = { a: nx[0] + d, b: nx[1] + d, see: true }; setSel([nx[0] + d, nx[1] + d]) }
  }

  // ── what the caret stands on, by hand ──
  const held = useMemo(() => (sel[1] - sel[0] < 40 && lang ? heldAt(text, sel[0]) : null), [text, sel[0], sel[1], lang]), span = useRef<{ from: number; r: [number, number, number] } | null>(null)
  const adjust = (s: string) => { if (held && s !== held.text) { const t = live.current.slice(0, held.from) + s + live.current.slice(held.to); keep(t, held.from, held.from, 'by-hand'); live.current = t; want.current = { a: held.from, b: held.from }; set(t); setSel([held.from, held.from]) } }
  const range = (v: number): [number, number, number] => { if (span.current?.from !== held!.from) { const dec = held!.text.includes('.') || Math.abs(v) < 1, m = Math.abs(v); span.current = { from: held!.from, r: v >= 0 && m <= 1 && dec ? [0, 1, 0.01] : [v < 0 ? v * 2 : 0, Math.max(v < 0 ? -v : v * 2, 10), dec ? 0.1 : 1] } } return span.current.r }
  const num = (v: number) => String(+v.toFixed(3)), val = held?.kind === 'number' ? +held.text : 0, r = held?.kind === 'number' ? range(val) : null
  const flag = (k: 'case' | 'word' | 'regex', l: string, t: string) => <button type="button" className="cd-flag" aria-pressed={find![k]} title={t} aria-label={t} onClick={() => setFind({ ...find!, [k]: !find![k] })}>{l}</button>
  return <div className="cd-edit" data-tall={tall || undefined}>
    {find && <form className="cd-find" role="search" onSubmit={(e) => e.preventDefault()} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') { setFind(null); area.current?.focus({ preventScroll: true }) } if (e.key === 'Enter' && e.target instanceof HTMLInputElement) { e.preventDefault(); if (e.target === field.current) jump(e.shiftKey ? -1 : 1); else change(false) } }}>
      <button type="button" className="nle-icon" aria-expanded={find.more} aria-label="Replace" title="Replace (Ctrl+H)" onClick={() => setFind({ ...find, more: !find.more })}><ChevronRight size={14} /></button>
      <input ref={field} className="field" placeholder="Find" aria-label="Find in this file" value={find.q} onChange={(e) => setFind({ ...find, q: e.target.value })} />
      {flag('case', 'Aa', 'Same capital letters')}{flag('word', 'ab', 'Whole words')}{flag('regex', '.*', 'Search pattern (regular expression)')}
      <small role="status">{!hits ? 'Not a pattern' : !find.q ? '' : hits.length ? `${here >= 0 ? here + 1 : '–'} of ${hits.length}` : 'Nothing'}</small>
      <button type="button" className="nle-icon" title="The one before (Shift+Enter)" aria-label="The one before" onClick={() => jump(-1)}><ArrowUp size={14} /></button><button type="button" className="nle-icon" title="The next one (Enter)" aria-label="The next one" onClick={() => jump(1)}><ArrowDown size={14} /></button><button type="button" className="nle-icon" title="Close" aria-label="Close" onClick={() => { setFind(null); area.current?.focus({ preventScroll: true }) }}><X size={14} /></button>
      {find.more && <div><input className="field" placeholder="Replace with" aria-label="Replace with" value={find.to} onChange={(e) => setFind({ ...find, to: e.target.value })} /><button type="button" className="btn" onClick={() => change(false)}><Replace size={13} />Replace</button><button type="button" className="btn" onClick={() => change(true)}>All</button></div>}</form>}
    <div className="cd-pad" ref={box} style={{ '--lh': `${LH}px` } as React.CSSProperties}><div className="cd-in">
      <div className="cd-no" aria-hidden>{Array.from({ length: n }, (_, i) => <span key={i} data-k={marks.get(i + 1)} data-hot={hot === i + 1 || line === i + 1 || undefined}>{i + 1}</span>)}</div>
      <div className="cd-text">{hot > 0 && hot <= n && <i className="cd-hot" style={{ top: (hot - 1) * LH + 10 }} />}<pre aria-hidden className="cd-marks" dangerouslySetInnerHTML={{ __html: over }} /><pre ref={pre} aria-hidden dangerouslySetInnerHTML={{ __html: html }} />
        <textarea ref={area} wrap="off" spellCheck={false} autoCapitalize="off" autoCorrect="off" aria-label={file ? `Code of ${file}` : 'Code'} aria-autocomplete="list" aria-expanded={!!tip} aria-controls="cd-tips" aria-activedescendant={tip ? `cd-tip-${tip.i}` : undefined} title="" value={text} onKeyDown={key} onSelect={moved} onBlur={() => setTimeout(() => setTip(null), 150)} onChange={typed} />
        {tip && <div id="cd-tips" role="listbox" aria-label="Suggestions" className="cd-tips" style={{ left: tip.x, top: tip.up ? undefined : tip.y + LH + 2, bottom: tip.up ? `calc(100% - ${tip.y - 2}px)` : undefined }}><ul>{tip.l.map((x, i) => <li key={x.text} id={`cd-tip-${i}`} role="option" aria-selected={i === tip.i} ref={i === tip.i ? (e) => e?.scrollIntoView({ block: 'nearest' }) : undefined} onMouseDown={(e) => { e.preventDefault(); take(x) }}><b data-k={x.kind}>{{ fn: 'ƒ', word: 'a', prop: '=', value: 'v', tag: '<>', file: '/', piece: '+' }[x.kind]}</b><span>{x.text}</span></li>)}</ul>{tip.l[tip.i].note && <p>{tip.l[tip.i].note}</p>}</div>}</div>
    </div></div>
    <div className="cd-bar"><span>{line}:{sel[0] - text.lastIndexOf('\n', sel[0] - 1)}{sel[1] > sel[0] ? ` (${sel[1] - sel[0]})` : ''}</span>
      {held?.kind === 'color' && <label className="cd-held"><input type="color" aria-label="Color" value={hexOf(held.text)} onChange={(e) => adjust(inForm(held.text, e.target.value))} /><code>{held.text}</code></label>}
      {held?.kind === 'number' && r && <label className="cd-held"><input type="range" aria-label="Number" min={r[0]} max={r[1]} step={r[2]} value={val} onChange={(e) => adjust(num(+e.target.value))} onPointerUp={() => { span.current = null }} /><code>{held.text}</code></label>}
      {held?.kind === 'ease' && <label className="cd-held"><select className="field" aria-label="Ease" value={held.text} onChange={(e) => adjust(e.target.value)}>{[...new Set([held.text, ...EASES])].map((x) => <option key={x}>{x}</option>)}</select></label>}
      {foot}</div>
  </div>
}
