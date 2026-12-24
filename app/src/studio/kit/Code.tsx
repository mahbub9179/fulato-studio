/** The code editor for a person's own effects: it draws while the code is written, says which line is wrong, and saves to My effects. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { engine } from '../../gfx/engine'
import { bindings, START } from '../../gfx/custom'
import { chain, type GNode } from '../../gfx/graph'
import { toast } from '../../api'
import type { Project } from '../host'
import { getG, patchNode, type Target } from '../edit'
import { mine, keepMine } from '../NodeGraph'
import { tr } from '../menu/i18n'
import { Btn, Pick, Row, Win } from '../menu/Win'
import { askName } from '../menu/ask'
import { Num, Sel, type P } from '../prod/ui'
import { pickText } from './data'
import { putShader, putTransition } from './addon'
import { keep, kept } from './store'
import { Hue, Slide, Stage, useFilm } from './ui'

const EXAMPLES: [string, string, 0 | 1][] = [
  ['Wave', START, 0],
  ['Neon edges', `uniform float edge;   // 0..4 = 1.6
uniform float keep;   // 0..1 = 0.35
uniform vec3 tint;

float lum(vec2 p) { return dot(A(p).rgb, vec3(.3, .59, .11)); }
vec4 fx(vec2 uv) {
  vec2 px = 1.5 / R;
  float x = lum(uv + vec2(px.x, 0.)) - lum(uv - vec2(px.x, 0.));
  float y = lum(uv + vec2(0., px.y)) - lum(uv - vec2(0., px.y));
  vec4 c = A(uv);
  c.rgb = c.rgb * keep + tint * length(vec2(x, y)) * edge * 2. * c.a;
  return c;
}`, 0],
  ['Mirror tiles', `uniform float tiles;  // 1..12 = 4
uniform float drift;  // 0..1 = 0.2

vec4 fx(vec2 uv) {
  vec2 p = (uv - .5) * tiles + vec2(T * drift, 0.);
  p = abs(fract(p * .5) * 2. - 1.);
  return A(p);
}`, 0],
  ['Slide and stretch', `uniform float push;   // 0..1 = 0   goes up to the cut and down again
uniform float run;    // 0..1 = 0   from the start to the end

vec4 fx(vec2 uv) {
  vec4 sum = vec4(0.);
  for (int i = 0; i < 16; i++) {
    float k = (float(i) / 15. - .5) * push * .5;
    sum += A(vec2(uv.x + k, uv.y));
  }
  return sum / 16.;
}`, 1],
  ['Burn through', `uniform float push;   // 0..1 = 0   goes up to the cut and down again
uniform float run;    // 0..1 = 0   from the start to the end
uniform float grain;  // 2..20 = 7
uniform vec3 fire;

float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  vec4 h = fract(sin(vec4(dot(i, vec2(127.1, 311.7)), dot(i + vec2(1., 0.), vec2(127.1, 311.7)), dot(i + vec2(0., 1.), vec2(127.1, 311.7)), dot(i + 1., vec2(127.1, 311.7)))) * 43758.5);
  return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y); }
vec4 fx(vec2 uv) {
  vec4 c = A(uv);
  float d = n2(uv * grain) * .7 + n2(uv * grain * 3.) * .3, b = smoothstep(d - .15, d + .02, push * 1.2);
  c.rgb = mix(c.rgb, fire * (1.1 + push * .4), b);
  return c;
}`, 1],
]
type Bad = { line: number; say: string; warn?: boolean }
/** The lines of the graphics driver's report. */
export const reading = (s: string): Bad[] => s.replace(/\0/g, '').split('\n').map((x) => x.trim()).filter(Boolean).map((x) => { const m = /^(ERROR|WARNING):\s*\d+:(\d+):\s*(.*)$/.exec(x); return m ? { line: +m[2], say: m[3], warn: m[1] === 'WARNING' } : { line: 0, say: x } })
const fmt = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(2))

export function ShaderWin({ E, arg, close }: P) {
  const p = E.p as Project, had = useRef(arg?.n ? { t: arg.t as Target, n: getG(p, arg.t).n.find((x) => x.id === arg.n) } : null).current, from = useRef<any>(had?.n ? { src: (had.n.p.src || []).join('\n'), p: had.n.p, name: had.n.name } : arg?.src ? arg : kept().code || {}).current
  const [src, setSrc] = useState<string>(from.src?.trim() ? from.src : START), [v, setV] = useState<Record<string, any>>(() => { const o: Record<string, any> = { a: 0.5, b: 0.5, c: 0.5, d: 0.5, col: '#f2a541' }; if (!from.src?.trim()) for (const b of bindings(START).l) if (b.k !== 'col') o[b.k] = b.d; for (const k of Object.keys(o)) if (from.p?.[k] !== undefined) o[k] = from.p[k]; return o })
  const [mode, setMode] = useState<0 | 1>(from.tr ? 1 : 0), [dur, setDur] = useState<number>(from.tr || 0.6), [bad, setBad] = useState<Bad[]>([]), good = useRef(''), names = useRef<ReturnType<typeof bindings>['l'] | null>(null), [at, setAt] = useState(1), name = useRef<string>(from.name || 'My shader')
  const area = useRef<HTMLTextAreaElement>(null), rail = useRef<HTMLDivElement>(null), t0 = E.tRef.current as number, film = useFilm(p, E.media, had && had.t.s === 'clip' ? t0 : t0, 720), out = useRef(document.createElement('canvas')), last = useRef({ src, v, mode, dur }); last.current = { src, v, mode, dur }
  const bind = useMemo(() => bindings(src).l, [src]), lines = src.split('\n').length, errs = bad.filter((x) => !x.warn).length
  const old = !bind.length, shown = old ? (['a', 'b', 'c', 'd'] as const).filter((k) => new RegExp(`\\bp_${k}\\b`).test(src)).map((k) => ({ k, name: `Slider ${k.toUpperCase()}`, lo: 0, hi: 1, d: 0.5 })) : bind.filter((x) => x.k !== 'col'), hue = old ? /\bp_col\b/.test(src) : bind.some((x) => x.k === 'col')
  useEffect(() => { const i = setTimeout(() => { const e = engine(); if (!e) return setBad([{ line: 0, say: tr('This browser cannot draw effects.') }]); const r = e.tryShader(src), l = r ? reading(r) : []; setBad(l); if (r) return; good.current = src; const b = bindings(src).l, was = names.current; names.current = b; if (was) { const c = Object.fromEntries(b.flatMap((x) => (x.k !== 'col' && !was.some((y) => y.k === x.k && y.name === x.name) ? [[x.k, +x.d.toFixed(4)]] : []))); if (Object.keys(c).length) setV((o) => ({ ...o, ...c })) } }, 260); return () => clearTimeout(i) }, [src])
  useEffect(() => () => { const l = last.current; if (!had && !arg?.src && l.src.length < 20000) keep('code', { src: l.src, p: l.v, tr: l.mode ? l.dur : undefined }) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const load = (s: string, tr1: 0 | 1) => { setSrc(s); setMode(tr1); const o = { ...v }; for (const b of bindings(s).l) if (b.k !== 'col') o[b.k] = +b.d.toFixed(4); setV(o); area.current?.scrollTo(0, 0) }
  const draw = (g: CanvasRenderingContext2D, w: number, h: number, t: number) => {
    const e = engine(), c = out.current; if (!film) return; if (!e || !good.current) return void g.drawImage(film, 0, 0, w, h); if (c.width !== w || c.height !== h) { c.width = w; c.height = h }
    const k = Math.min(1, t / dur), q = mode ? { ...v, a: 1 - Math.abs(k * 2 - 1), b: k } : v, n: GNode = { id: 'try', k: 'glsl', x: 0, y: 0, p: { ...q, src: good.current.split('\n') } }; let ok = false
    try { ok = e.draw(c, film, [{ g: chain([n]), t, dur: mode ? dur : 6 }], { t, dur: mode ? dur : 6, fps: (p as any).fps || 30 } as any) } catch { ok = false } g.drawImage(ok ? c : film, 0, 0, w, h)
  }
  const go = (line: number) => { const a = area.current; if (!a || !line) return; const l = src.split('\n'), s = l.slice(0, line - 1).reduce((n, x) => n + x.length + 1, 0); a.focus(); a.setSelectionRange(s, s + (l[line - 1]?.length || 0)); a.scrollTop = Math.max(0, (line - 6) * 19) }
  const key = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const a = e.currentTarget; if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); a.setRangeText('  ', a.selectionStart, a.selectionEnd, 'end'); setSrc(a.value) }
    if (e.key === 'Enter' && !e.ctrlKey) { const l = src.slice(0, a.selectionStart).split('\n').pop()!, pad = /^\s*/.exec(l)![0] + (/\{\s*$/.test(l) ? '  ' : ''); if (pad) { e.preventDefault(); a.setRangeText('\n' + pad, a.selectionStart, a.selectionEnd, 'end'); setSrc(a.value) } }
  }
  const body = () => ({ src: src.split('\n').map((x) => x.slice(0, 1000)), p: v })
  const file = async () => { const f = await pickText('.glsl,.frag,.fs,.wgsl,.txt'); if (!f) return; name.current = f.name.replace(/\.\w+$/, ''); load(f.text.slice(0, 20000), mode) }
  const save = async () => { const n = await askName(tr('Name of your effect'), name.current); if (!n) return; name.current = n; const b = body(), g = chain([{ id: 'n', k: 'glsl', x: 0, y: 0, name: n, p: { ...b.p, src: b.src } }]); g.l = []; keepMine([{ name: n, g, ...(mode ? { tr: dur } : {}) }, ...mine().filter((m) => m.name !== n)].slice(0, 80)); toast(`${tr('Saved to My effects')}: ${n}`) }
  const use = () => {
    const b = body(); if (had?.n) { E.commit(patchNode(E.pRef.current, had.t, had.n.id, (n) => ({ p: { ...n.p, ...b.p, src: b.src } }))); toast(tr('Effect changed')); return close() }
    if (mode ? putTransition(E, { name: name.current, ...b, dur }) : putShader(E, { name: name.current, ...b })) { toast(tr(mode ? 'Transition put on the cut' : 'Effect added to the clip')); close() }
  }
  return <Win title="Effect Code" size="is-xl" close={close} foot={<><Btn l="Open File..." on={() => void file()} /><Btn l="Save to My Effects..." off={errs > 0} on={() => void save()} /><span className="flex-1" /><Btn l="Cancel" on={close} /><Btn l={had?.n ? 'Save' : mode ? 'Put on the Cut' : 'Add to Clip'} main off={errs > 0 || src.length > 20000} on={use} /></>}>
    <div className="kt-two is-code"><div className="kt-codeside">
      <Stage p={p} dur={mode ? dur : 6} draw={draw} label="Preview" />
      {!had?.n && <Row l="Works as"><Pick label="Works as" v={mode} l={[[0, 'Effect'], [1, 'Transition']]} set={setMode} /></Row>}
      {!!mode && !had?.n && <Row l="Length" note="The first slider goes up to the cut and down again, the second runs from 0 to 1."><Num label="Length" u="s" v={dur} min={0.1} max={5} step={0.1} set={(n) => Number.isFinite(n) && setDur(Math.max(0.1, Math.min(5, n)))} /></Row>}
      {shown.map((x, i) => mode && i < 2 && !had?.n ? null : <Row key={x.k} l={x.name}><Slide label={x.name} v={v[x.k]} set={(n) => setV({ ...v, [x.k]: n })} say={(n) => fmt(x.lo + (x.hi - x.lo) * n)} /></Row>)}
      {hue && <Row l="Color"><Hue label={bind.find((x) => x.k === 'col')?.name || 'Color'} v={v.col} set={(col) => setV({ ...v, col })} /></Row>}
    </div>
    <div className="kt-code"><header><Sel label="Start from" v="" l={[['', 'Start from…'], ...EXAMPLES.map(([n], i) => [String(i), n] as [string, string])]} set={(k) => k && load(EXAMPLES[+k][1], EXAMPLES[+k][2])} /><span className="flex-1" /><small>{tr('Line')} {at} / {lines}</small></header>
      <div className="kt-code-b"><div ref={rail} aria-hidden="true">{Array.from({ length: lines }, (_, i) => <i key={i} data-bad={bad.some((x) => x.line === i + 1 && !x.warn) || undefined}>{i + 1}</i>)}</div>
        <textarea ref={area} data-first aria-label={tr('Code')} aria-invalid={errs > 0} spellCheck={false} autoCapitalize="off" autoComplete="off" wrap="off" maxLength={20000} value={src} onChange={(e) => setSrc(e.target.value)} onKeyDown={key} onScroll={(e) => { rail.current!.style.transform = `translateY(${-e.currentTarget.scrollTop}px)` }} onSelect={(e) => setAt(src.slice(0, e.currentTarget.selectionStart).split('\n').length)} /></div>
      <div className="kt-console" role="log" aria-label={tr('Messages')}>{bad.length ? bad.slice(0, 30).map((x, i) => <button key={i} type="button" data-warn={x.warn || undefined} disabled={!x.line} onClick={() => go(x.line)}><b>{x.line ? `${tr('Line')} ${x.line}` : tr('Note')}</b><span>{x.say}</span></button>) : <p>{tr('It works. GLSL, shader site code with mainImage, and simple WGSL can be used.')}</p>}</div>
      <details className="kt-help"><summary>{tr('What the code can use')}</summary><dl><dt>A(uv)</dt><dd>{tr('The picture at a place, 0 to 1 from the top left')}</dd><dt>T, R</dt><dd>{tr('The seconds, and the size in pixels')}</dd><dt>uniform float glow; // 0..4 = 1</dt><dd>{tr('Makes a slider, up to four of them')}</dd><dt>uniform vec3 tint;</dt><dd>{tr('Makes a color')}</dd></dl></details>
    </div></div>
  </Win>
}
