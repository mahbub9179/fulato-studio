/**
 * Colour grading for the live preview.
 *
 * The grade is stored in the HyperFrames `data-color-grading` vocabulary (adjust, wheels, curves,
 * hueCurves, details), so the export renders it with HyperFrames' own shader. The preview runs the
 * same formulas here in WebGL. The formulas and the curve spline are ported from HyperFrames
 * (Apache-2.0, see CREDITS.md) so the preview matches the export.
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

/** Colour presets from HyperFrames (pure colour ones; stylised looks live in the Effects library). */
export const COLOR_PRESETS: [string, string, Partial<Record<AdjKey, number>>, Record<string, number>?][] = [
  ['neutral', 'Neutral', {}],
  ['warm-daylight', 'Warm Daylight', { exposure: 0.06, contrast: 0.07, highlights: -0.06, shadows: 0.08, temperature: 0.18, saturation: 0.08 }],
  ['clean-studio', 'Clean Studio', { contrast: 0.08, highlights: -0.08, shadows: 0.06, temperature: -0.08, tint: 0.03, saturation: 0.04 }],
  ['skin-soft', 'Skin Soft', { exposure: 0.04, contrast: -0.03, highlights: -0.12, shadows: 0.12, temperature: 0.08, tint: 0.02, saturation: 0.04 }],
  ['food-pop', 'Food Pop', { exposure: 0.06, contrast: 0.1, shadows: 0.06, temperature: 0.14, vibrance: 0.1, saturation: 0.18 }],
  ['night-lift', 'Night Lift', { exposure: 0.08, contrast: 0.08, highlights: -0.18, shadows: 0.2, blacks: -0.08, saturation: 0.04 }, { vignette: 0.12 }],
  ['muted-editorial', 'Muted Editorial', { exposure: -0.02, contrast: 0.08, highlights: -0.08, shadows: 0.06, blacks: -0.05, temperature: -0.03, saturation: -0.12 }, { vignette: 0.1 }],
  ['soft-boost', 'Soft Boost', { exposure: 0.06, contrast: -0.04, highlights: -0.14, shadows: 0.16, vibrance: 0.08, saturation: 0.1 }],
  ['bright-pop', 'Bright Pop', { exposure: 0.12, contrast: 0.12, whites: 0.08, blacks: -0.04, vibrance: 0.08, saturation: 0.14 }],
  ['deep-contrast', 'Deep Contrast', { exposure: -0.03, contrast: 0.2, highlights: -0.08, shadows: -0.08, blacks: -0.12, saturation: 0.06 }],
  ['mono-clean', 'Mono Clean', { contrast: 0.12, highlights: -0.04, shadows: 0.04, blacks: -0.08, saturation: -1 }],
  ['vintage-wash', 'Vintage Wash', { exposure: 0.03, contrast: -0.12, highlights: -0.1, shadows: 0.16, whites: -0.04, blacks: 0.08, temperature: 0.13, vibrance: -0.08, saturation: -0.08 }, { vignette: 0.18 }],
  ['mono-fade', 'Mono Fade', { contrast: -0.04, highlights: -0.06, shadows: 0.1, blacks: 0.12, saturation: -1 }, { vignette: 0.08 }],
]

/** The color part of the film looks; their texture (grain, tape, dots) is drawn by the picture engine: FILM in gfx/steps.ts. */
const FILM_ADJ: Record<string, [Partial<Record<AdjKey, number>>, Record<string, number>?]> = {
  'creator-camcorder': [{ contrast: 0.08, highlights: -0.05, shadows: 0.02, whites: 0.03, blacks: -0.04, temperature: -0.03, tint: -0.015, vibrance: -0.03, saturation: -0.06 }, { vignette: 0.06 }],
  'vhs-playback': [{ contrast: -0.04, saturation: -0.08 }],
  'home-movie-8mm': [{ exposure: 0.03, contrast: -0.12, highlights: -0.1, shadows: 0.16, whites: -0.04, blacks: 0.08, temperature: 0.13, vibrance: -0.08, saturation: -0.08 }, { vignette: 0.28 }],
  'editorial-halftone': [{ contrast: 0.04, saturation: 0.04 }],
  'two-ink-print': [{ contrast: 0.08, highlights: -0.06, shadows: 0.04 }],
}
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
float grainHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453123);}
vec3 rgbToHsv(vec3 c){float mx=max(max(c.r,c.g),c.b),mn=min(min(c.r,c.g),c.b),d=mx-mn,h=0.;
 if(d>.00001){if(mx==c.r)h=mod((c.g-c.b)/d,6.);else if(mx==c.g)h=(c.b-c.r)/d+2.;else h=(c.r-c.g)/d+4.;h=fract(h/6.);}
 return vec3(h,mx>.00001?d/mx:0.,mx);}
vec3 hsvToRgb(vec3 c){vec3 b=abs(fract(c.xxx+vec3(0.,.6666667,.3333333))*6.-3.);return c.z*mix(vec3(1.),clamp(b-1.,0.,1.),c.y);}
vec4 curveAt(float x,float row){float p=clamp(x,0.,1.)*255.;float lo=floor(p);float hi=min(lo+1.,255.);float y=(row+.5)/2.;
 return mix(texture2D(u_adv,vec2((lo+.5)/256.,y)),texture2D(u_adv,vec2((hi+.5)/256.,y)),p-lo);}
vec4 hueAt(float x){float p=fract(x)*256.;float lo=floor(p);float hi=lo+1.;
 return mix(texture2D(u_adv,vec2((lo+.5)/256.,.75)),texture2D(u_adv,vec2((mod(hi,256.)+.5)/256.,.75)),p-lo);}
float dec(float v){return (v*255.-128.)/127.;}
vec3 wheelDir(float h){vec3 d=hsvToRgb(vec3(fract(h),1.,1.));d-=vec3(lumaOf(d));return d/max(max(max(abs(d.r),abs(d.g)),abs(d.b)),.0001);}
vec3 primary(vec3 color){
 color*=pow(2.,u_exposure);float y=lumaOf(color);
 color+=u_shadows*.35*(1.-smoothstep(0.,.65,y));color+=u_highlights*.35*smoothstep(.35,1.,y);
 float bp=clamp(u_blacks*.18,-.18,.18),wp=clamp(1.-u_whites*.18,.82,1.18);color=(color-bp)/max(wp-bp,.2);
 color.r+=u_temperature*.08+u_tint*.04;color.b-=u_temperature*.08-u_tint*.04;color.g-=u_tint*.08;
 color=(color-.5)*max(0.,1.+u_contrast)+.5;
 float sl=lumaOf(color),cs=clamp(colorSaturation(color),0.,1.);
 float skin=smoothstep(.02,.18,color.r-color.g)*smoothstep(0.,.16,color.g-color.b)*smoothstep(.18,.82,sl);
 float vw=(1.-cs*.72)*mix(1.,.55,skin);
 color=mix(vec3(sl),color,max(0.,1.+u_vibrance*vw));color=mix(vec3(sl),color,max(0.,1.+u_saturation));return color;}
vec3 advanced(vec3 color){
 float l=lumaOf(color),s=1.-smoothstep(0.,.6,l),h=smoothstep(.4,1.,l),m=max(0.,1.-s-h),t=max(s+m+h,.0001);vec3 w=vec3(s,m,h)/t;
 color+=wheelDir(u_sw.x)*u_sw.y*w.x*.18;color+=wheelDir(u_mw.x)*u_mw.y*w.y*.18;color+=wheelDir(u_hw.x)*u_hw.y*w.z*.18;
 color+=u_sw.z*w.x*.25;color+=u_mw.z*w.y*.25;color+=u_hw.z*w.z*.25;
 if(u_rgbOn>.5){vec3 ms=vec3(curveAt(color.r,0.).a,curveAt(color.g,0.).a,curveAt(color.b,0.).a);
  color=vec3(curveAt(ms.r,0.).r,curveAt(ms.g,0.).g,curveAt(ms.b,0.).b);}
 if(u_hueOn>.5){vec3 hsv=rgbToHsv(clamp(color,0.,1.));vec3 c=hueAt(hsv.x).rgb;float ol=lumaOf(color);
  hsv.x=fract(hsv.x+dec(c.r)*.5);hsv.y=clamp(hsv.y*max(0.,1.+dec(c.g)),0.,1.);vec3 sh=hsvToRgb(hsv);sh+=vec3(ol-lumaOf(sh)+dec(c.b));color=sh;}
 return color;}
void main(){
 vec2 uv=(v_uv-u_uvOffset)/u_uvScale;
 if(uv.x<0.||uv.y<0.||uv.x>1.||uv.y>1.){gl_FragColor=vec4(0.);return;}
 vec4 sc=texture2D(u_src,uv);
 if(u_key.a>0.){vec3 kd=sc.rgb-u_key.rgb;vec2 uvd=vec2(dot(kd,vec3(-.1687,-.3313,.5)),dot(kd,vec3(.5,-.4187,-.0813)));
  sc.a*=clamp((length(uvd)*.7071-u_key.a)/.08,0.,1.);}
 if(u_lutOn.y>0.)sc.rgb=mix(sc.rgb,lutAt(sc.rgb),u_lutOn.y);
 if(v_uv.x<u_split){gl_FragColor=sc;return;}
 vec3 color=mix(sc.rgb,clamp(advanced(primary(sc.rgb)),0.,1.),u_intensity);
 if(u_grain>0.){float ps=mix(1.,6.,clamp(u_grainSize,0.,1.));vec2 gc=floor(gl_FragCoord.xy/ps)+vec2(u_seed,u_seed*1.37);
  float gb=grainHash(gc)-grainHash(gc+vec2(19.19,73.31));float gf=grainHash(gl_FragCoord.xy+vec2(u_seed*2.11,u_seed*.71))-.5;
  float g=mix(gb*.7,gb+gf*.35,clamp(u_grainRough,0.,1.));float gl=lumaOf(color);
  float gm=smoothstep(.02,.55,gl)*(1.-smoothstep(.88,1.,gl));color+=g*u_grain*mix(.025,.08,gm);}
 vec2 asp=u_res.x>u_res.y?vec2(u_res.x/u_res.y,1.):vec2(1.,u_res.y/u_res.x);
 vec2 vu=abs((v_uv-.5)*2.)*asp;float vp=mix(8.,1.8,clamp(u_vigRound*.5+.5,0.,1.));
 float vd=pow(pow(vu.x,vp)+pow(vu.y,vp),1./vp);float vm=mix(.22,1.08,clamp(u_vigMid,0.,1.)),vf=mix(.08,.72,clamp(u_vigFeather,0.,1.));
 color*=1.-smoothstep(vm,vm+vf,vd)*clamp(u_vig,0.,1.)*.75;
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
  constructor(public canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl', { premultipliedAlpha: false, preserveDrawingBuffer: true })
    if (!gl) throw new Error('WebGL is not available')
    this.gl = gl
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
    if (!sw || !sh || !cv.width || !cv.height) return false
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

/** Film looks that the preview shows with CSS (the plain export uses the renderer's own version of them). */
export const PRESET_CSS: Record<string, string> = {
  'warm-daylight': 'sepia(.18) saturate(1.15) brightness(1.03)', 'clean-studio': 'contrast(1.05) brightness(1.04)',
  'skin-soft': 'contrast(.95) brightness(1.05) saturate(.95)', 'food-pop': 'saturate(1.45) contrast(1.08)',
  'night-lift': 'brightness(1.2) contrast(.9) hue-rotate(-8deg)', 'muted-editorial': 'saturate(.7) contrast(.95)',
  'vintage-wash': 'sepia(.35) contrast(.9) brightness(1.05)', 'mono-clean': 'grayscale(1) contrast(1.1)',
  'mono-fade': 'grayscale(1) contrast(.85) brightness(1.1)', 'soft-boost': 'saturate(1.15) brightness(1.04)',
  'bright-pop': 'saturate(1.35) brightness(1.08) contrast(1.05)', 'deep-contrast': 'contrast(1.35) saturate(1.1)',
  'creator-camcorder': 'saturate(1.2) contrast(1.1) sepia(.1)', 'vhs-playback': 'saturate(1.3) contrast(1.2) hue-rotate(-6deg) blur(.6px)',
  'home-movie-8mm': 'sepia(.45) contrast(1.1) saturate(1.1)', 'editorial-halftone': 'grayscale(.6) contrast(1.4)', 'two-ink-print': 'grayscale(1) contrast(1.8) sepia(.5)',
}
/** The clip's look with its filter and colour preset worked in, or null when nothing is graded. */
export function gradeOf(l?: Grade): Grade | null {
  if (!l) return null
  l = withFilter(l)
  const row = COLOR_PRESETS.find(([id]) => id === l!.preset), pre = row ? [row[2], row[3]] : FILM_ADJ[l.preset || '']
  const g: Grade = pre ? { ...l, adjust: { ...pre[0], ...(l.adjust || {}) }, details: { ...(pre[1] || {}), ...(l.details || {}) } } : l
  return isGraded(g) ? g : null
}
