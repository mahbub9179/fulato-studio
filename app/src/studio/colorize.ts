/** Colors for code: HTML, CSS, JavaScript, TypeScript, JSX and JSON. Gives safe HTML with a span around every word of a kind. */
export type Lang = 'html' | 'css' | 'js' | 'json' | ''
export const langOf = (f: string): Lang => (/\.(html?|svg)$/i.test(f) ? 'html' : /\.css$/i.test(f) ? 'css' : /\.json$/i.test(f) ? 'json' : /\.(m?js|jsx|tsx?|glsl|wgsl)$/i.test(f) ? 'js' : '')
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const put = (k: string, s: string) => `<span class="k-${k}">${esc(s)}</span>`
/** One pass with one expression; the name of the group that was found is the color. */
const run = (s: string, re: RegExp, own?: (k: string, m: string) => string | undefined) => {
  let out = '', at = 0
  for (const m of s.matchAll(re)) { const k = Object.keys(m.groups!).find((x) => m.groups![x] !== undefined)!; out += esc(s.slice(at, m.index)) + (own?.(k, m[0]) ?? put(k, m[0])); at = m.index! + m[0].length }
  return out + esc(s.slice(at))
}
const TEXT = String.raw`"(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?`, NUM = String.raw`(?<![\w$])-?(?:0x[\da-fA-F]+|\d+\.?\d*(?:e[+-]?\d+)?|\.\d+)`
const JS = new RegExp(String.raw`(?<note>\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|(?<text>${TEXT}|${'`'}(?:[^${'`'}\\]|\\[\s\S])*${'`'}?)|(?<tag><\/?[A-Za-z][\w.]*(?=[\s>/])|<\/?>|(?<=[\w"'}\s])\/>)|(?<word>(?<![\w$.])(?:abstract|as|async|await|break|case|catch|class|const|continue|default|delete|do|else|enum|export|extends|finally|for|from|function|if|implements|import|in|instanceof|interface|let|new|of|return|static|super|switch|this|throw|try|type|typeof|var|void|while|yield)(?![\w$]))|(?<fixed>(?<![\w$.])(?:true|false|null|undefined|NaN|Infinity)(?![\w$]))|(?<num>${NUM})|(?<call>[A-Za-z_$][\w$]*(?=\())|(?<prop>(?<=[\s{,(])[A-Za-z_$][\w$-]*(?=\s*[:=](?![=>])))`, 'g')
const CSS = new RegExp(String.raw`(?<note>\/\*[\s\S]*?(?:\*\/|$))|(?<text>${TEXT})|(?<word>@[\w-]+|!important)|(?<num>#[\da-fA-F]{3,8}(?![\w-])|${NUM}(?:%|[a-z]+)?)|(?<prop>(?<![\w-])-?-?[a-zA-Z][\w-]*(?=\s*:[^{}]*[;}\n]))|(?<call>[\w-]+(?=\())|(?<tag>[.#][A-Za-z_-][\w-]*)`, 'g')
const JSON_ = new RegExp(String.raw`(?<prop>"(?:[^"\\\n]|\\.)*"(?=\s*:))|(?<text>"(?:[^"\\\n]|\\.)*"?)|(?<fixed>\b(?:true|false|null)\b)|(?<num>${NUM})`, 'g')
const HTML = /(?<note><!--[\s\S]*?(?:-->|$))|(?<script><script\b[^>]*>[\s\S]*?(?=<\/script|$))|(?<style><style\b[^>]*>[\s\S]*?(?=<\/style|$))|(?<tag><[!/]?[A-Za-z][^>]*>?)|(?<fixed>&[#\w]+;)/g
const TAG = new RegExp(String.raw`(?<tag>^<[!/]?[\w:-]+|\/?>$)|(?<text>${TEXT})|(?<prop>[\w:@-]+(?=\s*=)|(?<=\s)[\w:@-]+)`, 'g')
const inStyle = (m: string) => run(m, TAG)
export function colorize(s: string, l: Lang): string {
  if (!l || s.length > 300_000) return esc(s)
  if (l === 'js') return run(s, JS)
  if (l === 'css') return run(s, CSS)
  if (l === 'json') return run(s, JSON_)
  return run(s, HTML, (k, m) => { if (k === 'tag') return inStyle(m); if (k !== 'script' && k !== 'style') return undefined; const i = m.indexOf('>') + 1 || m.length; return inStyle(m.slice(0, i)) + run(m.slice(i), k === 'style' ? CSS : JS) })
}
