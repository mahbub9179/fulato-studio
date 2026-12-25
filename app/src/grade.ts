/**
 * Color grading. One shader draws the grade in the live preview, in small pictures, on the phone and in exports,
 * so a film has the same colors everywhere. The looks and their values are in fulato_studio/looks.json.
 */

export const ADJ_KEYS = ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'temperature', 'tint', 'vibrance', 'saturation'] as const
export type AdjKey = typeof ADJ_KEYS[number]
export type Zone = 'shadows' | 'midtones' | 'highlights'
export type WheelV = { hue: number; amount: number; level: number }
export type CurveCh = 'master' | 'red' | 'green' | 'blue'
export type HueCh = 'hueVsHue' | 'hueVsSaturation' | 'hueVsLuma'
export type Grade = {
  preset?: string; intensity?: number
  /** A Fulato filter recipe (fulato_studio/filters.json) and its strength 0..1. */
  filter?: string; famt?: number
  adjust?: Partial<Record<AdjKey, number>>
  wheels?: Partial<Record<Zone, WheelV>>
  curves?: Partial<Record<CurveCh, Pt[]>>
  hueCurves?: Partial<Record<HueCh, Pt[]>>
  details?: Record<string, number>
  effects?: Record<string, number>
}
import FILTER_DATA from '../../fulato_studio/filters.json'
export type FilterRecipe = { name: string; cats: string[]; adjust?: Partial<Record<AdjKey, number>>; wheels?: Partial<Record<Zone, [number, number]>>; details?: Record<string, number> }
export const FILTERS: [string, FilterRecipe][] = Object.entries(FILTER_DATA as Record<string, any>).filter(([k]) => !k.startsWith('_')) as [string, FilterRecipe][]
const ADJ_LIM: Record<string, number> = { exposure: 2 }
/** The clip's look with its filter recipe added on top (same maths as studio._with_filter for the export). */
export function withFilter(g: Grade): Grade {
  const r = g.filter ? FILTERS.find(([id]) => id === g.filter)?.[1] : undefined
  if (!r) return g
  const k = Math.max(0, Math.min(1, g.famt ?? 1)), adjust: Partial<Record<AdjKey, number>> = { ...(g.adjust || {}) }
  for (const [a, v] of Object.entries(r.adjust || {}) as [AdjKey, number][]) { const lim = ADJ_LIM[a] || 1; adjust[a] = Math.max(-lim, Math.min(lim, (adjust[a] || 0) + v * k)) }
  const wheels = { ...(g.wheels || {}) }
  for (const [z, [hue, amt]] of Object.entries(r.wheels || {}) as [Zone, [number, number]][]) if (!wheels[z]?.amount) wheels[z] = { hue, amount: amt * k, level: wheels[z]?.level || 0 }
  const details = { ...(g.details || {}) }
  for (const [d, v] of Object.entries(r.details || {})) details[d] = Math.max(details[d] || 0, v * k)
  return { ...g, adjust, wheels, details }
}
export const DETAIL_ID: Record<string, number> = { vignette: 0, vignetteMidpoint: 0.5, vignetteRoundness: 0, vignetteFeather: 0.65, grain: 0, grainSize: 0.25, grainRoughness: 0.5 }

import LOOK_DATA from '../../fulato_studio/looks.json'
type LookRow = { name: string; css?: string; cats?: string[]; film?: boolean; adjust?: Partial<Record<AdjKey, number>>; details?: Record<string, number> }
const OLD = LOOK_DATA._old as Record<string, string>
export const LOOKS: [string, LookRow][] = Object.entries(LOOK_DATA as Record<string, any>).filter(([k]) => !k.startsWith('_')) as [string, LookRow][]
const LOOK_OF = Object.fromEntries(LOOKS)
/** The look a project means: one made with an earlier version uses the names of that time. */
export const lookId = (id?: string) => (id ? OLD[id] || id : id)
/** The looks that are color only. Those with a texture of film, tape or print are in the Effects library. */
export const COLOR_PRESETS = LOOKS.filter(([, l]) => !l.film).map(([id, l]) => [id, l.name, l.adjust || {}, l.details] as [string, string, Partial<Record<AdjKey, number>>, Record<string, number> | undefined])
/** The 8 colour-mixer channels and where they sit on the hue circle. */
export const HSL_CH: [string, string, number][] = [
  ['red', 'Red', 0], ['orange', 'Orange', 30], ['yellow', 'Yellow', 60], ['green', 'Green', 120],
  ['aqua', 'Aqua', 180], ['blue', 'Blue', 240], ['purple', 'Purple', 270], ['magenta', 'Magenta', 300],
]
/** Mixer value (−1..1 for each of the 8 channels) ↔ hue curve points. Hue ±1 = ±30°. */
export const HUE_SCALE: Record<HueCh, number> = { hueVsHue: 30, hueVsSaturation: 1, hueVsLuma: 0.5 }
export function mixerGet(g: Grade, ch: HueCh): number[] {
  const pts = g.hueCurves?.[ch] || []
  return HSL_CH.map(([, , h]) => (pts.find((p) => Math.abs(p[0] - h) < 0.5)?.[1] || 0) / HUE_SCALE[ch])
}
export function mixerSet(g: Grade, ch: HueCh, vals: number[]): Grade {
  const hc = { ...(g.hueCurves || {}) }
  if (vals.every((v) => Math.abs(v) < 1e-4)) delete hc[ch]
  else hc[ch] = HSL_CH.map(([, , h], i) => [h, +(vals[i] * HUE_SCALE[ch]).toFixed(4)] as Pt)
  return { ...g, hueCurves: Object.keys(hc).length ? hc : undefined }
}

import { CURVE_N, curveTable, hueTable, type Pt } from './gfx/curve'
export { CURVE_N, curveTable, type Pt }
const enc = (v: number, s: number) => Math.min(255, Math.max(1, Math.round(v * (127 / s) + 128)))

export function isGraded(g?: Grade) {
  if (!g) return false
  return Object.values(g.adjust || {}).some(Boolean) || Object.values(g.wheels || {}).some((w) => w && (w.amount || w.level)) ||
    Object.values(g.curves || {}).some((c) => c && c.length > 2 || (c && c.some(([x, y]) => Math.abs(x - y) > 1e-3))) ||
    Object.values(g.hueCurves || {}).some((c) => c && c.length >= 3) || !!g.details?.vignette || !!g.details?.grain
}

// ── WebGL renderer ──
const VS = 'attribute vec2 p;varying vec2 v_uv;void main(){v_uv=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}'
const FS = `precision highp float;
varying vec2 v_uv;
uniform sampler2D u_src; uniform sampler2D u_adv;
uniform vec2 u_res; uniform vec2 u_uvScale; uniform vec2 u_uvOffset;
uniform float u_exposure,u_contrast,u_highlights,u_shadows,u_whites,u_blacks,u_temperature,u_tint,u_vibrance,u_saturation;
uniform vec3 u_sw,u_mw,u_hw; uniform float u_rgbOn,u_hueOn,u_intensity,u_split;
uniform vec4 u_key;
uniform sampler2D u_lut; uniform vec2 u_lutOn;
vec3 lutAt(vec3 c){float n=u_lutOn.x;vec3 p=clamp(c,0.,1.)*(n-1.);float b0=floor(p.b),b1=min(b0+1.,n-1.);
 vec2 q=vec2((p.r+.5)/(n*n),(p.g+.5)/n);return mix(texture2D(u_lut,q+vec2(b0/n,0.)).rgb,texture2D(u_lut,q+vec2(b1/n,0.)).rgb,p.b-b0);}
uniform float u_vig,u_vigMid,u_vigRound,u_vigFeather,u_grain,u_grainSize,u_grainRough,u_seed;
float lumaOf(vec3 c){return dot(c,vec3(0.2126,0.7152,0.0722));}
float colorSaturation(vec3 c){return max(max(c.r,c.g),c.b)-min(min(c.r,c.g),c.b);}
vec3 rgbToHsv(vec3 c){float mx=max(max(c.r,c.g),c.b),mn=min(min(c.r,c.g),c.b),d=mx-mn,h=0.;
 if(d>.00001){if(mx==c.r)h=mod((c.g-c.b)/d,6.);else if(mx==c.g)h=(c.b-c.r)/d+2.;else h=(c.r-c.g)/d+4.;h=fract(h/6.);}
 return vec3(h,mx>.00001?d/mx:0.,mx);}
vec3 hsvToRgb(vec3 c){vec3 b=abs(fract(c.xxx+vec3(0.,.6666667,.3333333))*6.-3.);return c.z*mix(vec3(1.),clamp(b-1.,0.,1.),c.y);}
vec4 curveAt(float x,float row){float p=clamp(x,0.,1.)*255.;float lo=floor(p);float hi=min(lo+1.,255.);float y=(row+.5)/2.;
 return mix(texture2D(u_adv,vec2((lo+.5)/256.,y)),texture2D(u_adv,vec2((hi+.5)/256.,y)),p-lo);}
vec4 hueAt(float x){float p=fract(x)*256.;float lo=floor(p);float hi=lo+1.;
 return mix(texture2D(u_adv,vec2((lo+.5)/256.,.75)),texture2D(u_adv,vec2((mod(hi,256.)+.5)/256.,.75)),p-lo);}
float dec(float v){return (v*255.-128.)/127.;}
// how much a brightness belongs to the dark, middle and light parts; together they are 1
float bell(float d,float w){d/=w;return exp(-d*d);}
vec3 zones(float y,float w){y=clamp(y,0.,1.);float d=bell(y,w),l=bell(1.-y,w),m=max(0.,1.-d-l);return vec3(d,m,l)/(d+m+l);}
// a push towards a hue that leaves the brightness alone
vec3 towards(float h){vec3 d=hsvToRgb(vec3(h,1.,1.));d-=lumaOf(d);vec3 a=abs(d);return d/max(a.r,max(a.g,a.b));}
vec3 primary(vec3 c){
 c*=exp2(u_exposure);
 float y=clamp(lumaOf(c),0.,1.);c+=.35*(u_shadows*bell(y,.36)+u_highlights*bell(1.-y,.36));
 vec2 ends=vec2(.18*u_blacks,1.-.18*u_whites);c=(c-ends.x)/(ends.y-ends.x);
 c+=u_temperature*vec3(.08,0.,-.08)+u_tint*vec3(.04,-.08,.04);
 c=.5+(c-.5)*(1.+u_contrast);
 // vibrance: pale colors get more than strong ones, and skin (an orange that is not very strong) gets about half
 y=lumaOf(c);vec3 hsv=rgbToHsv(clamp(c,0.,1.));float s=clamp(colorSaturation(c),0.,1.);
 float skin=bell(hsv.x-.065,.05)*smoothstep(.08,.25,hsv.y)*smoothstep(.15,.5,y);
 float more=(1.+u_vibrance*(1.-.7*s)*(1.-.45*skin))*(1.+u_saturation);
 return y+(c-y)*max(0.,more);}
vec3 advanced(vec3 c){
 vec3 z=zones(lumaOf(c),.38);
 c+=.18*(z.x*u_sw.y*towards(u_sw.x)+z.y*u_mw.y*towards(u_mw.x)+z.z*u_hw.y*towards(u_hw.x))+.25*dot(z,vec3(u_sw.z,u_mw.z,u_hw.z));
 if(u_rgbOn>.5){for(int i=0;i<3;i++){float m=curveAt(i==0?c.r:i==1?c.g:c.b,0.).a;vec4 o=curveAt(m,0.);if(i==0)c.r=o.r;else if(i==1)c.g=o.g;else c.b=o.b;}}
 if(u_hueOn>.5){float y=lumaOf(c);vec3 hsv=rgbToHsv(clamp(c,0.,1.)),q=hueAt(hsv.x).rgb;
  c=hsvToRgb(vec3(fract(hsv.x+.5*dec(q.r)),clamp(hsv.y*(1.+dec(q.g)),0.,1.),hsv.z));c+=y+dec(q.b)-lumaOf(c);}
 return c;}
// grain: soft spots of the chosen size, with fine dust over it; strongest in the middle tones
float speck(vec2 p){vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z)*2.-1.;}
float spots(vec2 p){vec2 i=floor(p),f=smoothstep(0.,1.,fract(p));return mix(mix(speck(i),speck(i+vec2(1.,0.)),f.x),mix(speck(i+vec2(0.,1.)),speck(i+1.),f.x),f.y);}
void main(){
 vec2 uv=(v_uv-u_uvOffset)/u_uvScale;
 if(uv.x<0.||uv.y<0.||uv.x>1.||uv.y>1.){gl_FragColor=vec4(0.);return;}
 vec4 sc=texture2D(u_src,uv);
 if(u_key.a>0.){vec3 kd=sc.rgb-u_key.rgb;vec2 uvd=vec2(dot(kd,vec3(-.1687,-.3313,.5)),dot(kd,vec3(.5,-.4187,-.0813)));
  sc.a*=clamp((length(uvd)*.7071-u_key.a)/.08,0.,1.);}
 if(u_lutOn.y>0.)sc.rgb=mix(sc.rgb,lutAt(sc.rgb),u_lutOn.y);
 if(v_uv.x<u_split){gl_FragColor=sc;return;}
 vec3 color=mix(sc.rgb,clamp(advanced(primary(sc.rgb)),0.,1.),u_intensity);
 if(u_grain>0.){vec2 g=gl_FragCoord.xy+vec2(37.,91.)*u_seed;float size=1.+5.*u_grainSize,y=clamp(lumaOf(color),0.,1.);
  float n=spots(g/size)*(1.25-.5*u_grainRough)+.6*u_grainRough*speck(g+7.);color+=n*u_grain*(.025+.055*bell(y-.55,.33));}
 // vignette: the distance from the middle, from round to nearly square, dark from the chosen place outwards
 if(u_vig>0.){vec2 e=abs(v_uv*2.-1.)*max(u_res/u_res.yx,1.);float k=exp2(2.-u_vigRound);
  float far=pow(pow(e.x,k)+pow(e.y,k),1./k),from=.22+.86*u_vigMid;color*=1.-.75*min(u_vig,1.)*smoothstep(from,from+.08+.64*u_vigFeather,far);}
 gl_FragColor=vec4(clamp(color,0.,1.),sc.a);}`

/** Colour tables (.cube) the user imported on this phone: n slices of n × n side by side, ready for the shader. */
export const LUT_TABLES = new Map<string, { n: number; px: Uint8Array }>()
/** Reads a .cube file. Big tables are made smaller (33 steps), which looks the same and fits every phone. */
export function readCube(text: string): { n: number; px: Uint8Array } {
  let size = 0; const v: number[] = []
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim()
    if (/^LUT_3D_SIZE/i.test(t)) size = parseInt(t.split(/\s+/)[1])
    else if (/^[-.\d]/.test(t)) { const q = t.split(/\s+/).map(Number); if (q.length !== 3 || q.some((x) => !isFinite(x))) throw new Error('This .cube file has a broken row.'); v.push(...q) }
  }
  if (!(size >= 2 && size <= 65) || v.length !== size ** 3 * 3) throw new Error('Only 3D .cube LUTs are supported (LUT_3D_SIZE 2 to 65).')
  const n = Math.min(33, size), px = new Uint8Array(n * n * n * 4), at = (r: number, g: number, b: number, c: number) => v[((b * size + g) * size + r) * 3 + c]
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
    const [x, y, z] = [r, g, b].map((q) => (q * (size - 1)) / (n - 1)), [i, j, k] = [x, y, z].map((q) => Math.min(size - 2, Math.floor(q))), o = (g * n * n + b * n + r) * 4
    for (let c = 0; c < 3; c++) {
      let s = 0
      for (let m = 0; m < 8; m++) s += at(i + (m & 1), j + ((m >> 1) & 1), k + (m >> 2), c) * (m & 1 ? x - i : 1 - x + i) * ((m >> 1) & 1 ? y - j : 1 - y + j) * (m >> 2 ? z - k : 1 - z + k)
      px[o + c] = Math.max(0, Math.min(255, Math.round(s * 255)))
    }
    px[o + 3] = 255
  }
  return { n, px }
}

export class Grader {
  lut: WebGLTexture
  lutId = ''
  gl: WebGLRenderingContext
  prog: WebGLProgram
  src: WebGLTexture
  adv: WebGLTexture
  loc: Record<string, WebGLUniformLocation | null> = {}
  advKey = ''
  /** the graphics card was taken away: this one never draws again, a new canvas is needed */
  lost = false
  constructor(public canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl', { premultipliedAlpha: false, preserveDrawingBuffer: true })
    if (!gl) throw new Error('WebGL is not available')
    this.gl = gl; this.lost = gl.isContextLost()
    canvas.addEventListener('webglcontextlost', () => { this.lost = true })
    const sh = (type: number, s: string) => { const o = gl.createShader(type)!; gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o) || 'shader'); return o }
    const p = gl.createProgram()!
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p)
    this.prog = p; gl.useProgram(p)
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    const a = gl.getAttribLocation(p, 'p'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0)
    const tex = () => { const t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t }
    this.src = tex(); this.lut = tex(); this.adv = tex()
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    for (const n of ['u_src', 'u_adv', 'u_res', 'u_uvScale', 'u_uvOffset', ...ADJ_KEYS.map((k) => 'u_' + k), 'u_sw', 'u_mw', 'u_hw', 'u_rgbOn', 'u_hueOn', 'u_intensity', 'u_split',
      'u_vig', 'u_vigMid', 'u_vigRound', 'u_vigFeather', 'u_grain', 'u_grainSize', 'u_grainRough', 'u_seed', 'u_key', 'u_lut', 'u_lutOn']) this.loc[n] = gl.getUniformLocation(p, n)
    gl.uniform1i(this.loc.u_src, 0); gl.uniform1i(this.loc.u_adv, 1); gl.uniform1i(this.loc.u_lut, 2)
  }
  private curves(g: Grade) {
    const key = JSON.stringify([g.curves, g.hueCurves])
    if (key === this.advKey) return
    this.advKey = key
    const px = new Uint8Array(256 * 2 * 4)
    const [r, gg, b, m] = (['red', 'green', 'blue', 'master'] as CurveCh[]).map((c) => curveTable(g.curves?.[c]))
    const hh = hueTable(g.hueCurves?.hueVsHue, -180, 180), hs = hueTable(g.hueCurves?.hueVsSaturation, -1, 1), hl = hueTable(g.hueCurves?.hueVsLuma, -1, 1)
    for (let i = 0; i < 256; i++) {
      px.set([r[i] * 255, gg[i] * 255, b[i] * 255, m[i] * 255].map(Math.round), i * 4)
      px.set([enc(hh[i], 180), enc(hs[i], 1), enc(hl[i], 1), 255], (256 + i) * 4)
    }
    const gl = this.gl
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.adv)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, px)
  }
  /** Draw `el` graded into the canvas, fitted like CSS object-fit/object-position. */
  draw(el: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement, g: Grade, o: { fit?: 'cover' | 'contain' | 'stretch'; fx?: number; fy?: number; split?: number; seed?: number; key?: string; keyStrength?: number; lut?: { id: string; amt: number } } = {}) {
    const gl = this.gl, cv = this.canvas
    const sw = (el as HTMLVideoElement).videoWidth || (el as HTMLImageElement).naturalWidth || el.width, sh = (el as HTMLVideoElement).videoHeight || (el as HTMLImageElement).naturalHeight || el.height
    if (!sw || !sh || !cv.width || !cv.height || this.lost) return false
    gl.viewport(0, 0, cv.width, cv.height)
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.src)
    try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, el) } catch { return false }
    this.curves(g)
    const table = o.lut ? LUT_TABLES.get(o.lut.id) : undefined
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.lut)
    if (table && this.lutId !== o.lut!.id) { this.lutId = o.lut!.id; gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, table.n * table.n, table.n, 0, gl.RGBA, gl.UNSIGNED_BYTE, table.px) }
    gl.uniform2f(this.loc.u_lutOn, table?.n || 2, table ? o.lut!.amt : 0)
    const k = (o.fit === 'contain' ? Math.min : Math.max)(cv.width / sw, cv.height / sh)
    const sx = o.fit === 'stretch' ? 1 : (sw * k) / cv.width, sy = o.fit === 'stretch' ? 1 : (sh * k) / cv.height
    const u = this.loc, a = g.adjust || {}, d = { ...DETAIL_ID, ...(g.details || {}) }
    gl.uniform2f(u.u_res, cv.width, cv.height); gl.uniform2f(u.u_uvScale, sx, sy)
    gl.uniform2f(u.u_uvOffset, (1 - sx) * (o.fx ?? 0.5), (1 - sy) * (o.fy ?? 0.5))
    for (const key of ADJ_KEYS) gl.uniform1f(u['u_' + key], a[key] || 0)
    const wv = (z: Zone) => { const w = g.wheels?.[z]; return [((w?.hue || 0) % 360) / 360, w?.amount || 0, w?.level || 0] as const }
    gl.uniform3f(u.u_sw, ...wv('shadows')); gl.uniform3f(u.u_mw, ...wv('midtones')); gl.uniform3f(u.u_hw, ...wv('highlights'))
    gl.uniform1f(u.u_rgbOn, g.curves && Object.keys(g.curves).length ? 1 : 0)
    gl.uniform1f(u.u_hueOn, g.hueCurves && Object.keys(g.hueCurves).length ? 1 : 0)
    gl.uniform1f(u.u_intensity, g.intensity ?? 1); gl.uniform1f(u.u_split, o.split ?? 0)
    gl.uniform1f(u.u_vig, d.vignette); gl.uniform1f(u.u_vigMid, d.vignetteMidpoint); gl.uniform1f(u.u_vigRound, d.vignetteRoundness); gl.uniform1f(u.u_vigFeather, d.vignetteFeather)
    gl.uniform1f(u.u_grain, d.grain); gl.uniform1f(u.u_grainSize, d.grainSize); gl.uniform1f(u.u_grainRough, d.grainRoughness); gl.uniform1f(u.u_seed, o.seed ?? 0)
    const kc = o.key ? parseInt(o.key.replace('#', ''), 16) : 0  // one colour made see-through (green screen), as ffmpeg's chromakey does it
    gl.uniform4f(u.u_key, (kc >> 16) / 255, ((kc >> 8) & 255) / 255, (kc & 255) / 255, o.key ? Math.max(0.01, o.keyStrength ?? 0.15) : 0)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    return true
  }
}

/** One shared off-screen grader for preset thumbnails. */
let thumbG: Grader | null = null
export function gradeThumb(img: HTMLImageElement, g: Grade, w = 160, h = 90): string {
  try {
    if (!thumbG) thumbG = new Grader(document.createElement('canvas'))
    thumbG.canvas.width = w; thumbG.canvas.height = h
    thumbG.draw(img, g, { fit: 'cover' })
    return thumbG.canvas.toDataURL('image/jpeg', 0.8)
  } catch { return '' }
}

/** A quick stand-in for a look, for small pictures. */
export const PRESET_CSS: Record<string, string> = Object.fromEntries(LOOKS.map(([id, l]) => [id, l.css || '']))
/** The clip's look with its filter and colour preset worked in, or null when nothing is graded. */
export function gradeOf(l?: Grade): Grade | null {
  if (!l) return null
  l = withFilter(l)
  const pre = LOOK_OF[lookId(l.preset) || '']
  const g: Grade = pre ? { ...l, adjust: { ...pre.adjust, ...(l.adjust || {}) }, details: { ...pre.details, ...(l.details || {}) } } : l
  return isGraded(g) ? g : null
}
