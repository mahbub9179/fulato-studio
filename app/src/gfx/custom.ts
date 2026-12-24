/** A person's own shader: GLSL with `vec4 fx(vec2 uv)`, a `mainImage` function as shader sites use, or simple WGSL, which is rewritten as GLSL here. */
const T: Record<string, string> = { f32: 'float', i32: 'int', u32: 'uint', bool: 'bool', vec2f: 'vec2', vec3f: 'vec3', vec4f: 'vec4', 'vec2<f32>': 'vec2', 'vec3<f32>': 'vec3', 'vec4<f32>': 'vec4', 'vec2<i32>': 'ivec2', mat2x2f: 'mat2', mat3x3f: 'mat3', mat4x4f: 'mat4', 'mat2x2<f32>': 'mat2', 'mat3x3<f32>': 'mat3', 'mat4x4<f32>': 'mat4' }
const ty = (s: string) => T[s.replace(/\s+/g, '')] || s.trim()
export const isWGSL = (s: string) => /\bfn\s+\w+\s*\(/.test(s)
export function fromWGSL(src: string): string {
  let s = src.replace(/@\w+(\([^)]*\))?\s*/g, '')
  s = s.replace(/\bfn\s+(\w+)\s*\(([^)]*)\)\s*(?:->\s*([\w<>\s]+?))?\s*\{/g, (_, n, a, r) => `${r ? ty(r) : 'void'} ${n}(${a.split(',').filter((x: string) => x.trim()).map((x: string) => { const [k, t] = x.split(':'); return `${ty(t || 'f32')} ${k.trim()}` }).join(',')}){`)
  // a value without a type gets the type its text shows: a constructor's own, otherwise a plain number
  s = s.replace(/\b(let|var|const)\s+(\w+)\s*(?::\s*([\w<>]+))?\s*=\s*([^;]+);/g, (_, _k, n, t, v) => { const m = /^\s*(vec[234]f|vec[234]<f32>|mat\dx\df|i32|u32|bool)\s*\(/.exec(v), sw = /\.([xyzwrgba]{2,4})\s*$/.exec(v); return `${t ? ty(t) : m ? ty(m[1]) : /^\s*A\(/.test(v) ? 'vec4' : /^\s*(true|false)\s*$/.test(v) ? 'bool' : sw ? `vec${sw[1].length}` : 'float'} ${n}=${v};` })
  return s.replace(/\b(vec[234]<f32>|vec2<i32>|mat\dx\d<f32>|vec[234]f|mat\dx\df|f32|i32|u32)\b(?=\s*\()/g, (x) => ty(x)).replace(/\bselect\(([^,]+),([^,]+),([^()]+)\)/g, '(($3)?($2):($1))').replace(/\binverseSqrt\b/g, 'inversesqrt').replace(/\batan2\b/g, 'atan').replace(/\bfract\b/g, 'fract')
}
export const START = `uniform float wave;   // 0..3 = 1
uniform float speed;  // 0..10 = 4
uniform float color;  // 0..1 = 0.3
uniform vec3 tint;

vec4 fx(vec2 uv) {
  float x = sin(uv.y * 40. + T * speed) * .01 * wave;
  vec4 c = A(uv + vec2(x, 0.));
  c.rgb = mix(c.rgb, c.rgb * tint * 1.6, color);
  return c;
}`
/** What a shader asks for with `uniform float glow; // 0..3 = 1`: the first four numbers are the sliders, a vec3 is the color, pictures and times are given. */
export type Bind = { k: 'a' | 'b' | 'c' | 'd' | 'col'; name: string; lo: number; hi: number; d: number }
const bare = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, (x) => x.replace(/[^\n]/g, ' '))
export function bindings(src: string): { l: Bind[]; def: string } {
  const l: Bind[] = [], def: string[] = []; if (isWGSL(src)) return { l, def: '' }
  for (const m of bare(src).matchAll(/^[ \t]*uniform\s+(?:(?:low|medium|high)p\s+)?(\w+)\s+([^;]+);[ \t]*(?:\/\/([^\n]*))?/gm)) for (const raw of m[2].split(',')) {
    const name = raw.trim().match(/^\w+/)?.[0]; if (!name || /^i(Time|Resolution|Channel0)$/.test(name)) continue
    const r = /(-?[\d.]+)\s*\.\.\s*(-?[\d.]+)/.exec(m[3] || ''), lo = r ? parseFloat(r[1]) : 0, hi = r ? parseFloat(r[2]) : 1, d = parseFloat(/=\s*(-?[\d.]+)/.exec(m[3] || '')?.[1] || String((lo + hi) / 2)), F = (x: number) => (Number.isFinite(x) ? x : 0).toFixed(5)
    if (/^sampler/.test(m[1])) def.push(`#define ${name} tA`); else if (m[1] === 'vec2') def.push(`#define ${name} R`)
    else if (m[1] === 'vec3' || m[1] === 'vec4') { def.push(`#define ${name} ${m[1] === 'vec3' ? 'p_col' : 'vec4(p_col,1.)'}`); if (!l.some((x) => x.k === 'col')) l.push({ k: 'col', name, lo: 0, hi: 1, d: 0 }) }
    else if (m[1] === 'float' && /^(u_?)?time$/i.test(name)) def.push(`#define ${name} T`)
    else {
      const k = (['a', 'b', 'c', 'd'] as const).find((q) => !l.some((x) => x.k === q)), v = k ? `mix(${F(lo)},${F(hi)},p_${k})` : F(d)
      if (k) l.push({ k, name, lo, hi, d: hi === lo ? 0 : Math.max(0, Math.min(1, (d - lo) / (hi - lo))) }); def.push(`#define ${name} ${m[1] === 'bool' ? `(${v}>.5)` : m[1] === 'int' ? `int(floor(${v}+.5))` : `(${v})`}`)
    }
  }
  return { l, def: def.join('\n') }
}
export function shaderOf(src: string): string {
  let s = isWGSL(src) ? fromWGSL(src) : src
  s = s.replace(/^\s*#version.*$/gm, '').replace(/^\s*precision\s+\w+\s+\w+\s*;/gm, '').replace(/\buniform\s+[^;]+;/g, (x) => x.replace(/[^\n]/g, ''))
  const site = /\bvoid\s+mainImage\s*\(/.test(s)
  return `#define iTime T\n#define iResolution vec3(R,1.)\n#define iChannel0 tA\n${bindings(src).def}\n#line 1\n${s}\n${site ? 'vec4 fx(vec2 uv){vec4 c=vec4(0.);mainImage(c,vec2(uv.x,1.-uv.y)*R);c=clamp(c,0.,1.);return vec4(c.rgb,1.);}' : ''}`
}
