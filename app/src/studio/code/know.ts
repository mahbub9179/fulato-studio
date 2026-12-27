/** What the code editor can suggest: the studio's own words for scenes, CSS, HTML, the files of the scene and what is written already. */
import { langOf } from '../colorize'

export type Tip = { text: string; put?: string; kind: 'fn' | 'word' | 'prop' | 'value' | 'tag' | 'file' | 'piece'; note?: string }
export type Zone = 'html' | 'tag' | 'css' | 'js' | 'json' | ''
const fn = (text: string, put: string, note: string): Tip => ({ text, put, kind: 'fn', note })
const piece = (text: string, put: string, note: string): Tip => ({ text, put, kind: 'piece', note })
const words = (kind: Tip['kind'], s: string): Tip[] => s.split(' ').map((text) => ({ text, kind }))

/** "fulato": everything a React scene can import. ${…} are the places to fill in, one after another with Tab. */
export const FULATO: Tip[] = [
  fn('useCurrentFrame', 'useCurrentFrame()', 'The number of the picture being drawn'), fn('useVideoConfig', 'useVideoConfig()', '{ fps, width, height, durationInFrames }'),
  fn('interpolate', 'interpolate(${frame}, [${0, 20}], [${0, 1}], { extrapolateRight: "clamp" })', 'A number that follows another one'), fn('interpolateColors', 'interpolateColors(${frame}, [${0, 20}], ["${#ffffff}", "${#ff5a5f}"])', 'A color that follows a number'),
  fn('spring', 'spring({ frame: ${frame}, fps, config: { damping: ${200} } })', 'Moves from 0 to 1 like a spring'), fn('Easing', 'Easing.${out(Easing.cubic)}', 'Curves for interpolate'), fn('random', 'random("${seed}")', 'A chance that is the same in every render'), fn('noise', 'noise("${seed}", ${frame / 30}, 0)', 'A soft, moving chance from -1 to 1'),
  { text: 'Sequence', put: '<Sequence from={${0}} durationInFrames={${60}}>\n  $0\n</Sequence>', kind: 'tag', note: 'Shows its content only in this time; inside, the frames begin at 0' }, { text: 'Series', put: '<Series>\n  <Series.Sequence durationInFrames={${60}}>$0</Series.Sequence>\n</Series>', kind: 'tag', note: 'One part after another' },
  { text: 'Loop', put: '<Loop durationInFrames={${60}}>$0</Loop>', kind: 'tag', note: 'Repeats its content' }, { text: 'Freeze', put: '<Freeze frame={${0}}>$0</Freeze>', kind: 'tag', note: 'Holds one picture' }, { text: 'AbsoluteFill', put: '<AbsoluteFill style={{ ${background: "#0f1115"} }}>\n  $0\n</AbsoluteFill>', kind: 'tag', note: 'A layer as large as the scene' },
  { text: 'Transitions', put: '<Transitions how="${fade}" frames={${15}}>\n  $0\n</Transitions>', kind: 'tag', note: 'fade slide push wipe iris zoom blur flip' }, { text: 'Mark', put: '<Mark how="${underline}" progress={${1}}>$0</Mark>', kind: 'tag', note: 'Hand-drawn: underline circle box highlight strike bracket' }, { text: 'Trail', put: '<Trail>$0</Trail>', kind: 'tag', note: 'A trail and blur behind what moves' },
  fn('fitText', 'fitText({ text: ${text}, withinWidth: ${900}, fontFamily: "Inter" })', 'The size at which a text fills a width'), fn('useSound', 'useSound("assets/${song.mp3}")', 'Loudness and eight bands of a sound, for pictures that move with it'), fn('asset', 'asset("${picture.png}")', 'The address of a file in assets'),
]
const MOTION: Tip[] = [
  fn('motion.timeline', 'motion.timeline({ paused: true })', 'The timeline of a page'), fn('tl.from', 'tl.from("${#title}", { ${y: 60, opacity: 0}, duration: ${0.6}, ease: "power3.out" }, ${0.2})', 'Starts elsewhere, ends as styled'), fn('tl.to', 'tl.to("${#title}", { ${opacity: 0}, duration: ${0.3} }, ${3.5})', 'Goes from now to these values'),
  fn('tl.fromTo', 'tl.fromTo("${#title}", { ${y: 60, opacity: 0} }, { ${y: 0, opacity: 1}, duration: ${0.6}, ease: "power3.out" }, ${0.2})', 'From these values to those'), fn('tl.set', 'tl.set("${#title}", { ${opacity: 1} }, ${0})', 'At once, without a movement'), fn('tl.add', 'tl.add("${part}", ${1})', 'A name for a moment'),
  fn('SplitText', 'new SplitText("${#title}", { type: "chars,words" })', 'Letters and words that move alone'),
]
export const EASES = ['none', ...['power1', 'power2', 'power3', 'power4', 'sine', 'expo', 'circ', 'back', 'elastic', 'bounce'].flatMap((e) => ['out', 'in', 'inOut'].map((d) => `${e}.${d}`))]
const TWEEN = words('prop', 'x y xPercent yPercent scale scaleX scaleY rotation rotationX rotationY z transformPerspective skewX skewY opacity duration delay ease stagger repeat yoyo keyframes onUpdate filter clipPath backgroundColor color borderRadius drawSVG morphSVG motionPath scrambleText transformOrigin')
const JS_WORDS = words('word', 'const let function return if else for while of in new class extends import from export default true false null undefined async await switch case break continue try catch throw typeof instanceof')
const JS_CALLS: Tip[] = [fn('console.log', 'console.log(${value})', 'Shows in the Console below'), fn('Math.sin', 'Math.sin(${x})', ''), fn('Math.round', 'Math.round(${x})', ''), fn('Math.min', 'Math.min(${a}, ${b})', ''), fn('Math.max', 'Math.max(${a}, ${b})', ''), fn('Array.from', 'Array.from({ length: ${5} }, (_, i) => ${i})', 'A list of so many'),
  fn('document.querySelector', 'document.querySelector("${#title}")', ''), fn('document.querySelectorAll', 'document.querySelectorAll("${.card}")', '')]
const PIECES_JS: Tip[] = [
  piece('fade in', 'const opacity = interpolate(frame, [${0}, ${20}], [0, 1], { extrapolateRight: "clamp" })\n', 'React: from unseen to seen'), piece('pop in', 'const scale = spring({ frame: frame - ${0}, fps, config: { damping: 12 } })\n', 'React: grows with a small bounce'), piece('count up', 'const n = Math.round(interpolate(frame, [0, ${45}], [0, ${1200}], { extrapolateRight: "clamp" }))\n', 'React: a number that counts'),
  piece('letters one by one', 'const split = new SplitText("${#title}", { type: "chars" })\ntl.from(split.chars, { y: 40, opacity: 0, duration: 0.5, ease: "power3.out", stagger: ${0.03} }, ${0.2})\n', 'Page: each letter comes a little later'), piece('list one by one', 'tl.from("${.item}", { x: -40, opacity: 0, duration: 0.5, ease: "power3.out", stagger: ${0.12} }, ${0.3})\n', 'Page: each line comes a little later'),
  piece('slow drift', 'tl.fromTo("${#bg}", { scale: 1 }, { scale: 1.06, duration: ${4}, ease: "none" }, 0)\n', 'Page: a background that is never still'), piece('component', 'function ${Card}({ title }: { title: string }) {\n  return <div>{title}$0</div>\n}\n', 'React: a part of its own'),
]
const PIECES_HTML: Tip[] = [
  piece('timed part', '<div class="clip" data-start="${0}" data-duration="${3}">\n  $0\n</div>', 'Seen only in this time'), piece('video', '<video id="${clip1}" src="assets/${file.mp4}" data-start="${0}" data-duration="${4}" muted playsinline></video>', 'A video of the scene'), piece('sound', '<audio id="${sound1}" src="assets/${song.mp3}" data-start="${0}" data-volume="${1}"></audio>', 'A sound of the scene'),
  piece('picture', '<img src="assets/${picture.png}" alt="">', ''), piece('title', '<h1 id="${title}">$0</h1>', ''),
]
const PIECES_CSS: Tip[] = [piece('center', 'display: grid;\nplace-items: center;\n', 'Puts the content in the middle'), piece('fill', 'position: absolute;\ninset: 0;\n', 'As large as what is around it'), piece('glass', 'background: rgb(255 255 255 / ${.12});\nbackdrop-filter: blur(${18}px);\nborder: 1px solid rgb(255 255 255 / .25);\nborder-radius: ${24}px;\n', 'Frosted glass'), piece('gradient text', 'background: linear-gradient(90deg, ${#ffd166}, ${#ff5a5f});\nbackground-clip: text;\ncolor: transparent;\n', '')]
const TAGS = 'div span h1 h2 h3 p img video audio svg path circle rect line g text canvas section ul li style script template br b i strong em'.split(' ').map((t): Tip => ({ text: t, kind: 'tag', put: /^(img|br|path|circle|rect|line)$/.test(t) ? `${t} $0>` : `${t}>$0</${t}>` }))
const ATTRS = 'id class style src alt data-start data-duration data-composition-id data-composition-src data-variable-values data-width data-height data-fps data-volume data-has-audio muted playsinline viewBox width height fill stroke d cx cy r x y'.split(' ').map((t): Tip => ({ text: t, kind: 'prop', put: /^(muted|playsinline)$/.test(t) ? t : `${t}="$0"` }))
const VALUES: Record<string, string> = { display: 'flex grid block inline-block none', position: 'absolute relative fixed static', 'align-items': 'center flex-start flex-end stretch baseline', 'justify-content': 'center space-between space-around flex-start flex-end', 'flex-direction': 'row column row-reverse column-reverse', 'text-align': 'center left right', 'font-weight': '400 500 600 700 800 900', overflow: 'hidden visible', 'object-fit': 'cover contain fill', 'mix-blend-mode': 'normal multiply screen overlay soft-light color-dodge difference', 'white-space': 'nowrap pre normal', 'text-transform': 'uppercase lowercase capitalize none', 'transform-origin': 'center left right top bottom', 'background-clip': 'text border-box', 'place-items': 'center start end' }
export const FONTS = ['Inter', 'Noto Serif', 'Noto Serif Bengali', 'Noto Sans Bengali', 'Baloo Da 2', 'Galada']
let props: Tip[] | null = null
const cssProps = () => (props ||= [...new Set(Object.keys(document.body.style).concat(Object.getOwnPropertyNames(Object.getPrototypeOf(document.body.style))).filter((k) => /^[a-z][A-Za-z]+$/.test(k) && !/^(css|length|parent|item|get|set|remove|constructor|webkit|moz)/.test(k)).map((k) => k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())))].sort().map((text) => ({ text, kind: 'prop' as const, put: `${text}: $0;` })))

/** What kind of code stands at this place: an HTML file has CSS and JavaScript in it too. */
export function zoneAt(t: string, at: number, file: string): Zone {
  const l = langOf(file); if (l !== 'html') return l
  const b = t.slice(0, at), open = Math.max(b.lastIndexOf('<script'), b.lastIndexOf('<style'))
  if (open >= 0) { const js = b.startsWith('<script', open), body = b.indexOf('>', open); if (body >= 0 && b.indexOf(js ? '</script' : '</style', body) < 0) return js ? 'js' : 'css' }
  return b.lastIndexOf('<') > b.lastIndexOf('>') ? 'tag' : 'html'
}

/** What fits here. `from` is where the word that will be replaced begins. */
export function tips(t: string, at: number, file: string, files: string[], asked: boolean): { from: number; l: Tip[] } {
  const none = { from: at, l: [] }, z = zoneAt(t, at, file), line = t.slice(t.lastIndexOf('\n', at - 1) + 1, at)
  const path = line.match(/(?:from\s+|import\s+|src=|asset\(|url\(|useSound\()\s*["']([^"']*)$/)
  if (path) {
    const own = /(?:from|import)\s+["'][^"']*$/.test(line), here = file.includes('/') ? '../'.repeat(file.split('/').length - 1) : './', as = /asset\(\s*["'][^"']*$/.test(line)
    const l: Tip[] = own ? [...['fulato', 'react', 'motion', 'three'].map((text): Tip => ({ text, kind: 'file' })), ...files.filter((f) => /\.(tsx?|jsx?|css|json)$/.test(f) && f !== file && f !== 'scene.tsx').map((f): Tip => ({ text: here + f.replace(/\.(tsx?|jsx?)$/, ''), kind: 'file' }))] : files.filter((f) => /\.(png|jpe?g|webp|svg|gif|avif|mp4|webm|mp3|wav|m4a|ogg|js|css)$/i.test(f)).map((f): Tip => ({ text: as ? f.replace(/^assets\//, '') : f, kind: 'file' }))
    return { from: at - path[1].length, l: pick(l, path[1], true) }
  }
  const w = line.match(z === 'js' ? /[\w$.]+$/ : /[\w$-]+$/)?.[0] || '', from = at - w.length, q = line.slice(0, line.length - w.length)
  if (!w && !asked && !(z === 'tag' && q.endsWith('<'))) return none
  const text = /(["'`])[^"'`]*$/.test(q.replace(/(["'`])(?:(?!\1).)*\1/g, '')) && z !== 'css'
  if (/ease:\s*["'][^"']*$/.test(line)) { const v = line.match(/["']([^"']*)$/)![1]; return { from: at - v.length, l: pick(EASES.map((e): Tip => ({ text: e, kind: 'value' })), v, true) } }
  if (/font-?family["']?\s*[:=]\s*[^;,]*$/i.test(line)) return { from, l: pick(FONTS.map((f): Tip => ({ text: f, kind: 'value', put: text || !/[ ]/.test(f) ? f : `"${f}"` })), w, true) }
  if (text) return none
  const said = w.length > 1 || asked ? [...new Set(t.match(/[A-Za-z_$][\w$-]{3,}/g) || [])].filter((x) => x !== w).slice(0, 4000).map((x): Tip => ({ text: x, kind: 'word' })) : []
  if (z === 'css') {
    const v = line.match(/([\w-]+)\s*:\s*[^;{}]*$/)
    if (v) return { from, l: pick([...(VALUES[v[1]]?.split(' ') || ['inherit', 'none', 'auto']).map((x): Tip => ({ text: x, kind: 'value' })), ...said.filter((x) => x.text.startsWith('--'))], w, asked) }
    return { from, l: pick([...PIECES_CSS, ...cssProps(), ...said], w, asked) }
  }
  if (z === 'tag') return q.endsWith('<') || q.endsWith('</') ? { from, l: pick(q.endsWith('</') ? TAGS.map((x) => ({ ...x, put: x.text + '>' })) : TAGS, w, true) } : { from, l: pick(ATTRS, w, asked) }
  if (z === 'html') return { from, l: pick(PIECES_HTML, w, asked) }
  if (z === 'js') {
    const jsx = q.endsWith('<'), react = /\.[tj]sx$/.test(file)
    if (jsx) return { from: from - 1, l: pick([...FULATO.filter((x) => x.kind === 'tag'), ...(t.match(/function ([A-Z]\w*)|const ([A-Z]\w*)|import ([A-Z]\w*)/g) || []).map((x): Tip => { const n = x.split(' ')[1]; return { text: n, put: `<${n} $0/>`, kind: 'tag' } }), ...TAGS.map((x) => ({ ...x, put: '<' + x.put! }))], w, true) }
    const obj = /\b(?:tl|motion)\.\w+\([^)]*$/.test(t.slice(Math.max(0, at - 300), at)) && /[{,]\s*$/.test(q)
    return { from, l: pick([...(obj ? TWEEN.map((x) => ({ ...x, put: `${x.text}: ` })) : []), ...(react ? FULATO : MOTION), ...(react ? PIECES_JS.filter((x) => !x.note!.startsWith('Page')) : PIECES_JS.filter((x) => !x.note!.startsWith('React'))), ...JS_CALLS, ...JS_WORDS, ...said], w, asked) }
  }
  return { from, l: pick(said, w, asked) }
}
/** Best first: the same beginning, then the beginning of a part of the word, then the letters in their order. */
function pick(l: Tip[], w: string, all: boolean): Tip[] {
  const q = w.toLowerCase(), seen = new Set<string>()
  const rank = (s: string) => { const x = s.toLowerCase(); if (!q) return 3; if (x === q) return 0; if (x.startsWith(q)) return 1; if (x.split(/[\s./-]+/).some((y) => y.startsWith(q))) return 2; if (q.length < 3) return 9; let i = 0; for (const c of x) if (c === q[i]) i++; return i === q.length ? 4 : 9 }
  if (!q && !all) return []
  return l.map((x, i) => ({ x, i, r: rank(x.text) })).filter((x) => x.r < 9 && !seen.has(x.x.text) && seen.add(x.x.text)).sort((a, b) => a.r - b.r || a.i - b.i).slice(0, 40).map((x) => x.x)
}
/** The text of a suggestion, and the places in it that wait to be filled in: [from, to] each. */
export function fill(put: string, indent: string): { text: string; stops: [number, number][] } {
  const stops: [number, number][] = []; let text = '', last: [number, number] | null = null
  for (const m of put.replace(/\n(?!$)/g, '\n' + indent).matchAll(/\$\{([^}]*)\}|\$0|[\s\S]/g)) { if (m[1] !== undefined) { stops.push([text.length, text.length + m[1].length]); text += m[1] } else if (m[0] === '$0') last = [text.length, text.length]; else text += m[0] }
  stops.push(last || [text.length, text.length])
  return { text, stops }
}

export type Mark = { name: string; line: number; deep: number }
/** The parts of a file, to jump to: functions, ids, compositions, style rules, items of the film. */
export function outline(t: string, file: string): Mark[] {
  const out: Mark[] = [], l = langOf(file), film = file === 'film.json'; let list = ''
  t.split('\n').forEach((s, i) => {
    const add = (name: string, deep = 0) => out.push({ name, line: i + 1, deep })
    if (film) { const h = s.match(/^ {2}"(\w+)"/); if (h) { list = h[1]; add(list) } else if (/^ {4}\{/.test(s)) { const n = s.match(/"(?:text|file|name)":\s*"([^"]{1,60})/); if (n) add(n[1], 1) } return }
    const f = s.match(/^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function|class)\s+(\w+)/) || s.match(/^\s*(?:export\s+)?const\s+(\w+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|\w+)\s*(?::[^=]+)?=>/)
    if (f && l !== 'css') return add(f[1])
    if (l === 'html') { const h = s.match(/<(\w+)[^>]*\sid="([^"]+)"/); if (h) return add(`#${h[2]}`, 0); if (/<(style|script)\b(?![^>]*src)/.test(s)) return add(s.includes('<style') ? 'Styles' : 'Script') }
    if (l === 'css' || l === 'html') { const r = s.match(/^\s*([.#@]?[\w.#:>*, ()[\]="-]+?)\s*\{/); if (r && !/^(if|for|while|else|function)\b/.test(r[1])) add(r[1].trim(), 1) }
  })
  return out.slice(0, 1500)
}

/** Lines with the right indent, by the brackets and tags around them. Text in templates and comments is not touched. */
export function tidy(t: string, file: string): string {
  if (/\.json$/i.test(file)) { try { return JSON.stringify(JSON.parse(t), null, 2) + '\n' } catch { return t } }
  if (!langOf(file)) return t
  let deep = 0, inside: '' | '`' | '*' | '!' = ''
  const VOID = /^(?:area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr|!doctype)$/i, tagged = /\.(html?|svg|[tj]sx)$/i.test(file)
  return t.replace(/\t/g, '  ').split('\n').map((raw) => {
    if (inside === '`') { const k = (raw.replace(/\\./g, '').match(/`/g) || []).length; if (k % 2) inside = ''; return raw }
    if (inside) { const end = inside === '*' ? '*/' : '-->'; if (raw.includes(end)) inside = ''; return raw }
    const s = raw.trim(); if (!s) return ''
    if (/^\/\*/.test(s) && !s.includes('*/')) { inside = '*'; return '  '.repeat(deep) + s } if (/^<!--/.test(s) && !s.includes('-->')) { inside = '!'; return '  '.repeat(deep) + s }
    let c = s.replace(/\\./g, '').replace(/"[^"]*"|'[^']*'|`[^`]*`/g, '""').replace(/\/\*.*?\*\/|<!--.*?-->/g, '').replace(/(^|[^:])\/\/.*$/, '$1')
    if ((c.match(/`/g) || []).length % 2) { inside = '`'; c = c.slice(0, c.indexOf('`')) }
    let d = 0, low = 0
    const step = (n: number) => { d += n; low = Math.min(low, d) }
    if (tagged) c = c.replace(/=>/g, '').replace(/<(\/?)([\w.!]*)((?:[^<>{]|\{[^{}]*\}|\{\{[^{}]*\}\})*?)(\/?)>/g, (_, close, name, _a, self) => { if (self || VOID.test(name)) return ''; step(close ? -1 : 1); return '' })
    for (const x of c) if ('{(['.includes(x)) step(1); else if ('})]'.includes(x)) step(-1)
    const out = '  '.repeat(Math.max(0, deep + low)) + s; deep = Math.max(0, deep + d); return out
  }).join('\n')
}

/** What the caret stands on, to be changed by hand: a color, a number or an ease. */
export type Held = { kind: 'color' | 'number' | 'ease'; from: number; to: number; text: string }
export const COLOR = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![\w-])|rgba?\(\s*\d+[\s,]+\d+[\s,]+\d+[^)]*\)/g
export function heldAt(t: string, at: number): Held | null {
  const a = t.lastIndexOf('\n', at - 1) + 1, e = t.indexOf('\n', at), s = t.slice(a, e < 0 ? undefined : e), p = at - a
  const see = (re: RegExp, kind: Held['kind'], g = 0) => { for (const m of s.matchAll(re)) { const i = m.index! + (g ? m[0].indexOf(m[g]) : 0), v = m[g]; if (p >= i && p <= i + v.length) return { kind, from: a + i, to: a + i + v.length, text: v } } return null }
  return see(COLOR, 'color') || see(/ease["']?\s*:\s*["']([\w.]+)["']/g, 'ease', 1) || see(/(?<![\w#$.])-?(?:\d+\.?\d*|\.\d+)(?=$|px|%|em|rem|s\b|ms\b|deg|vw|vh|fr|[^\w.])/g, 'number')
}
/** The color as #rrggbb for a color field, and back in the form it was written in. */
export const hexOf = (c: string) => { if (c[0] === '#') { const h = c.slice(1); return '#' + (h.length === 3 ? [...h].map((x) => x + x).join('') : h.slice(0, 6)).toLowerCase() } return '#' + (c.match(/\d+(?:\.\d+)?/g) || []).slice(0, 3).map((x) => Math.min(255, Math.round(+x)).toString(16).padStart(2, '0')).join('') }
export const inForm = (was: string, hex: string) => { if (was[0] === '#') return hex + (was.length === 9 ? was.slice(7) : ''); let i = 0; const v = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)); return was.replace(/\d+(?:\.\d+)?/g, (x) => (i < 3 ? String(v[i++]) : x)) }
