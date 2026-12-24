/** Picture work done by the phone's graphics chip: skin retouch and slimming (the same maths as fulato_studio/studio_fix.py), and new
 *  pictures between two video frames for smooth slow motion. */
import type { Face } from './ondevice'

const VS = `#version 300 es
out vec2 uv; void main(){ vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2)); uv=p; gl_Position=vec4(p*2.-1.,0.,1.); }`
const HEAD = `#version 300 es
precision highp float; precision highp sampler2D; in vec2 uv; out vec4 o;
`
type Tex = { t: WebGLTexture; f: WebGLFramebuffer | null; w: number; h: number }
class Gl {
  c: HTMLCanvasElement; g: WebGL2RenderingContext
  private progs = new Map<string, WebGLProgram>()
  constructor(public W: number, public H: number) {
    this.c = document.createElement('canvas'); this.c.width = W; this.c.height = H
    const g = this.c.getContext('webgl2', { premultipliedAlpha: false, antialias: false, preserveDrawingBuffer: true })
    if (!g || (!g.getExtension('EXT_color_buffer_float') && !g.getExtension('EXT_color_buffer_half_float'))) throw new Error("This phone's graphics chip can't run this tool.")
    if (Math.max(W, H) > g.getParameter(g.MAX_TEXTURE_SIZE)) throw new Error("This picture is too big for this phone's graphics chip.")
    this.g = g
  }
  tex(w: number, h: number, target = true): Tex {
    const g = this.g, t = g.createTexture()!
    g.bindTexture(g.TEXTURE_2D, t)
    for (const [k, v] of [[g.TEXTURE_MIN_FILTER, g.LINEAR], [g.TEXTURE_MAG_FILTER, g.LINEAR], [g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE]]) g.texParameteri(g.TEXTURE_2D, k, v)
    if (!target) return { t, f: null, w, h }
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA16F, w, h, 0, g.RGBA, g.HALF_FLOAT, null)
    const f = g.createFramebuffer()!
    g.bindFramebuffer(g.FRAMEBUFFER, f); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, t, 0)
    return { t, f, w, h }
  }
  picture(x: Tex, src: TexImageSource) { const g = this.g; g.bindTexture(g.TEXTURE_2D, x.t); g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, g.RGBA, g.UNSIGNED_BYTE, src) }
  data(x: Tex, d: Float32Array, ch: 1 | 2) { const g = this.g; g.bindTexture(g.TEXTURE_2D, x.t); g.texImage2D(g.TEXTURE_2D, 0, ch === 1 ? g.R16F : g.RG16F, x.w, x.h, 0, ch === 1 ? g.RED : g.RG, g.FLOAT, d) }
  /** Runs one shader over the whole of `to` (or the canvas). */
  draw(fs: string, to: Tex | null, tx: Record<string, Tex>, un: Record<string, number | number[]> = {}) {
    const g = this.g
    let p = this.progs.get(fs)
    if (!p) {
      p = g.createProgram()!
      for (const [k, s] of [[g.VERTEX_SHADER, VS], [g.FRAGMENT_SHADER, HEAD + fs]] as [number, string][]) { const q = g.createShader(k)!; g.shaderSource(q, s); g.compileShader(q); g.attachShader(p, q) }
      g.linkProgram(p)
      if (!g.getProgramParameter(p, g.LINK_STATUS)) throw new Error(`This phone's graphics chip can't run this tool. ${g.getProgramInfoLog(p) || ''}`.trim())
      this.progs.set(fs, p)
    }
    g.useProgram(p); g.bindFramebuffer(g.FRAMEBUFFER, to?.f ?? null); g.viewport(0, 0, to?.w ?? this.W, to?.h ?? this.H)
    Object.entries(tx).forEach(([k, v], i) => { g.activeTexture(g.TEXTURE0 + i); g.bindTexture(g.TEXTURE_2D, v.t); g.uniform1i(g.getUniformLocation(p!, k), i) })
    g.activeTexture(g.TEXTURE0)
    for (const [k, v] of Object.entries(un)) {
      const at = g.getUniformLocation(p, k)
      if (typeof v === 'number') g.uniform1f(at, v); else if (v.length === 2) g.uniform2fv(at, v); else g.uniform4fv(at, v)
    }
    g.drawArrays(g.TRIANGLES, 0, 3)
  }
  close() { this.g.getExtension('WEBGL_lose_context')?.loseContext(); this.c.width = 0 }
}
const BOX = 'uniform sampler2D a; uniform vec2 d; uniform float r; void main(){ vec4 s=vec4(0.); int n=int(r); for(int i=-n;i<=n;i++) s+=texture(a,uv+d*float(i)); o=s/float(2*n+1); }'

// ------------------------------------------------------------------ skin
export type SkinOpts = { smooth: number; bright: number; where: 'f' | 's' | 'c'; slim: number; body: number }
const MAXF = 6
/** Which points are skin: skin colours, near a face or on the person when asked, and never the eyes or the mouth. */
const SKIN = `uniform sampler2D a, person; uniform float n, mode, asp; uniform vec4 box[${MAXF}], eyes[${MAXF}], mouth[${MAXF}];
float soft(float v,float lo,float hi,float w){ return clamp((v-lo)/w,0.,1.)*clamp((hi-v)/w,0.,1.); }
float blob(vec2 c, vec2 r, float e){ vec2 q=(uv-c)/r; return 1.-smoothstep(e,1.,length(q)); }
void main(){ vec3 c=texture(a,uv).rgb; float y=dot(c,vec3(.299,.587,.114)), cr=(c.r-y)*.713+.5, cb=(c.b-y)*.564+.5;
 float s=soft(cr,.53,.70,.03)*soft(cb,.33,.52,.03)*clamp((y-.12)/.1,0.,1.), near=0., hole=0.;
 for(int i=0;i<int(n);i++){ vec4 b=box[i]; near=max(near,blob(b.xy,b.zw*vec2(.62,.66),.8));
  vec2 e=vec2(b.z*.17,b.z*.1*asp); hole=max(hole,max(blob(eyes[i].xy,e,.6),blob(eyes[i].zw,e,.6))); hole=max(hole,blob(mouth[i].xy,vec2(mouth[i].z*.75,b.w*.1),.6)); }
 if(mode==1.) s*=near; else if(mode==2.) s*=max(near,texture(person,uv).r);
 o=vec4(s*(1.-hole*.9)); }`
const LAST = `uniform sampler2D a, skin, A, B, wide; uniform float smoothing, bright, n, slim, body, bcx, bhw; uniform vec4 box[${MAXF}], eyes[${MAXF}];
void main(){ vec2 p=vec2(uv.x,1.-uv.y); float dx=0., zone=0.;
 for(int i=0;i<int(n);i++){ vec4 b=box[i]; float cx=b.x, top=(eyes[i].y+eyes[i].w)*.5, chin=b.y+b.w*.5, hw=b.z*.5, fh=max(chin-top,1e-3), u=(p.x-cx)/(hw*1.15);
  float vy=clamp((p.y-top)/fh,0.,1.)*clamp((chin+fh*.35-p.y)/(fh*.35),0.,1.); dx+=slim*.38*hw*u*exp(-u*u*.9)*vy;
  zone=max(zone,exp(-pow((p.x-cx)/(hw*1.6),2.)-pow((p.y-(top+chin)*.5)/(fh*1.5),2.))); }
 if(body>0.){ float u=(p.x-bcx)/bhw; dx+=body*.32*bhw*u*exp(-u*u*.5)*texture(wide,p).r*(1.-zone*.85); }
 p.x+=dx; vec4 c4=texture(a,p); vec3 c=c4.rgb; float s=texture(skin,p).r, w=smoothing>0.?s*(.35+.6*smoothing):0.;
 vec3 r=mix(c,texture(A,p).rgb*c+texture(B,p).rgb,w); r+=s*bright*.16*(1.-r)*vec3(1.,.96,.9); o=vec4(clamp(r,0.,1.),c4.a); }`
export class Skin {
  private g: Gl; private src: Tex; private who: Tex; private wide: Tex; private s: Tex[]; private q: Tex[]; private hw: number; private hh: number
  constructor(private W: number, private H: number) {
    const g = (this.g = new Gl(W, H)); this.hw = Math.max(2, W >> 1); this.hh = Math.max(2, H >> 1)
    this.src = g.tex(W, H, false); this.who = g.tex(320, 320, false); g.data(this.who, new Float32Array(320 * 320), 1)
    this.wide = g.tex(320, 320, false); g.data(this.wide, new Float32Array(320 * 320), 1)
    this.s = [0, 1].map(() => g.tex(this.hw, this.hh)); this.q = [0, 1, 2, 3, 4, 5].map(() => g.tex(this.hw, this.hh))
  }
  private box(t: Tex, tmp: Tex, r: number) { this.g.draw(BOX, tmp, { a: t }, { d: [1 / t.w, 0], r }); this.g.draw(BOX, t, { a: tmp }, { d: [0, 1 / t.h], r }) }
  run(pic: HTMLCanvasElement, op: SkinOpts, faces: Face[], person: Float32Array | null): HTMLCanvasElement {
    const { g, src, who, s, q, W, H } = this, asp = W / H, l = faces.slice(0, MAXF), pad = (f: (x: Face) => number[]) => Array.from({ length: MAXF }, (_, i) => (l[i] ? f(l[i]) : [0, 0, 1, 1])).flat()
    const box = pad((f) => [f.x + f.w / 2, f.y + f.h / 2, f.w, f.h]), eyes = pad((f) => [...f.p[0], ...f.p[1]]), mouth = pad((f) => [(f.p[3][0] + f.p[4][0]) / 2, (f.p[3][1] + f.p[4][1]) / 2, Math.abs(f.p[4][0] - f.p[3][0]), 1])
    g.picture(src, pic)
    let bcx = 0.5, bhw = 0.3
    if (person) {
      g.data(who, person, 1)
      if (op.body > 0) { const w = person.slice(), t = new Float32Array(w.length); for (let i = 0; i < 2; i++) mean(w, 320, 320, 14, t); g.data(this.wide, w, 1) }  // the push fades out around the person, so nothing tears
      let n = 0, m = 0, v = 0
      for (let i = 0; i < person.length; i++) { n += person[i]; m += person[i] * ((i % 320) + 0.5) }
      if (n > 1) { m /= n; for (let i = 0; i < person.length; i++) v += person[i] * ((i % 320) + 0.5 - m) ** 2; bcx = m / 320; bhw = Math.max(0.02, (Math.sqrt(v / n) * 1.7) / 320) }
    }
    const n = l.length, k = Math.max(1, Math.round(H / 360))
    g.draw(SKIN, s[0], { a: src, person: who }, { n, mode: op.where === 'c' ? 0 : op.where === 'f' ? 1 : 2, asp, box, eyes, mouth })
    this.box(s[0], s[1], k); this.box(s[0], s[1], k)
    if (op.smooth > 0) {  // guided filter at half size: flat areas get smooth, edges keep their contrast
      const r = Math.max(2, Math.round(H / 180)), eps = (0.04 + 0.1 * op.smooth) ** 2
      g.draw('uniform sampler2D a; void main(){ o=texture(a,uv); }', q[0], { a: src }); g.draw('uniform sampler2D a; void main(){ vec4 c=texture(a,uv); o=c*c; }', q[1], { a: src })
      this.box(q[0], q[2], r); this.box(q[1], q[2], r)
      g.draw('uniform sampler2D m, v; uniform float e; void main(){ vec4 a=texture(m,uv), b=max(texture(v,uv)-a*a,0.); o=b/(b+e); }', q[3], { m: q[0], v: q[1] }, { e: eps })
      g.draw('uniform sampler2D m, A; void main(){ vec4 a=texture(m,uv); o=a-texture(A,uv)*a; }', q[4], { m: q[0], A: q[3] })
      this.box(q[3], q[2], r); this.box(q[4], q[2], r)
    }
    g.draw(LAST, null, { a: src, skin: s[0], A: q[3], B: q[4], wide: this.wide }, { smoothing: op.smooth, bright: op.bright, n, slim: op.slim, body: person ? op.body : 0, bcx, bhw, box, eyes })
    return g.c
  }
  close() { this.g.close() }
}

// ------------------------------------------------------------------ in-between frames
type Lum = { w: number; h: number; d: Float32Array }
const half = (a: Lum): Lum => {
  const w = a.w >> 1, h = a.h >> 1, d = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * 2 * a.w + x * 2; d[y * w + x] = (a.d[i] + a.d[i + 1] + a.d[i + a.w] + a.d[i + a.w + 1]) / 4 }
  return { w, h, d }
}
/** Average over a (2r+1) square, by running sums. */
function mean(a: Float32Array, w: number, h: number, r: number, tmp: Float32Array) {
  for (let y = 0; y < h; y++) { let s = 0; const o = y * w; for (let i = -r; i <= r; i++) s += a[o + Math.max(0, Math.min(w - 1, i))]; for (let x = 0; x < w; x++) { tmp[o + x] = s; s += a[o + Math.min(w - 1, x + r + 1)] - a[o + Math.max(0, x - r)] } }
  const k = 1 / (2 * r + 1) ** 2
  for (let x = 0; x < w; x++) { let s = 0; for (let i = -r; i <= r; i++) s += tmp[Math.max(0, Math.min(h - 1, i)) * w + x]; for (let y = 0; y < h; y++) { a[y * w + x] = s * k; s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x] } }
}
/** How every point of `a` moved to get to `b` (Lucas-Kanade, coarse to fine), in points of the biggest size. */
export function motion(a: Lum[], b: Lum[]): Float32Array {
  let u = new Float32Array(0), v = u, pw = 0, ph = 0
  for (let l = a.length - 1; l >= 0; l--) {
    const { w, h, d: A } = a[l], B = b[l].d, n = w * h, U = new Float32Array(n), V = new Float32Array(n), t = new Float32Array(n)
    if (pw) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const q = Math.min(ph - 1, y >> 1) * pw + Math.min(pw - 1, x >> 1); U[y * w + x] = u[q] * 2; V[y * w + x] = v[q] * 2 }
    if (pw) { mean(U, w, h, 1, t); mean(V, w, h, 1, t) }
    const xx = new Float32Array(n), xy = new Float32Array(n), yy = new Float32Array(n), xt = new Float32Array(n), yt = new Float32Array(n), W = new Float32Array(n)
    for (let k = 0; k < 4; k++) {
      for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
        const X = Math.max(0, Math.min(w - 1.001, x + U[i])), Y = Math.max(0, Math.min(h - 1.001, y + V[i])), x0 = X | 0, y0 = Y | 0, fx = X - x0, fy = Y - y0, q = y0 * w + x0
        W[i] = (B[q] * (1 - fx) + B[q + 1] * fx) * (1 - fy) + (B[q + w] * (1 - fx) + B[q + w + 1] * fx) * fy
      }
      for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
        const l_ = x ? i - 1 : i, r_ = x < w - 1 ? i + 1 : i, u_ = y ? i - w : i, d_ = y < h - 1 ? i + w : i
        const gx = (A[r_] - A[l_] + W[r_] - W[l_]) / 4, gy = (A[d_] - A[u_] + W[d_] - W[u_]) / 4, gt = W[i] - A[i]
        xx[i] = gx * gx; xy[i] = gx * gy; yy[i] = gy * gy; xt[i] = gx * gt; yt[i] = gy * gt
      }
      for (const q of [xx, xy, yy, xt, yt]) mean(q, w, h, 3, t)
      for (let i = 0; i < n; i++) {
        const p = xx[i] + 0.6, q = yy[i] + 0.6, r = xy[i], det = p * q - r * r
        U[i] += Math.max(-2, Math.min(2, (-q * xt[i] + r * yt[i]) / det)); V[i] += Math.max(-2, Math.min(2, (r * xt[i] - p * yt[i]) / det))
      }
      mean(U, w, h, 1, t); mean(V, w, h, 1, t)
    }
    u = U; v = V; pw = w; ph = h
  }
  const o = new Float32Array(u.length * 2)
  for (let i = 0; i < u.length; i++) { o[i * 2] = u[i]; o[i * 2 + 1] = v[i] }
  return o
}
/** A picture at time t between two others: both are moved along the motion and mixed; where the motion does not add up (something
 *  was hidden), the nearer picture is used. */
const MIX = `uniform sampler2D A, B, ab, ba; uniform float t; uniform vec2 one;
void main(){ vec2 p=vec2(uv.x,1.-uv.y); vec2 f=texture(ab,p).xy, b=texture(ba,p).xy; vec2 g=(-(1.-t)*t*f+t*t*b)*one, h=((1.-t)*(1.-t)*f-t*(1.-t)*b)*one;
 vec3 ca=texture(A,p).rgb, cb=texture(B,p).rgb; vec3 a0=texture(A,p+g).rgb, b0=texture(B,p+h).rgb;
 float ea=length(texture(ab,p+g).xy+texture(ba,p+g+texture(ab,p+g).xy*one).xy), eb=length(texture(ba,p+h).xy+texture(ab,p+h+texture(ba,p+h).xy*one).xy);
 float wa=(1.-t)*exp(-ea*.7)+1e-4*(1.-t), wb=t*exp(-eb*.7)+1e-4*t; vec3 m=(a0*wa+b0*wb)/max(wa+wb,1e-6);
 vec3 d=abs(ca-cb); float still=exp(-max(d.r,max(d.g,d.b))/.03)*exp(-length(f)*2.); o=vec4(mix(m,mix(ca,cb,t),still),1.); }`
export class Flow {
  private g: Gl; private A: Tex; private B: Tex; private ab: Tex; private ba: Tex; private w: number; private h: number; private c: HTMLCanvasElement; private kept: { of: HTMLCanvasElement; n: number; p: Lum[] } | null = null; private n = 0
  constructor(W: number, H: number) {
    const k = 256 / Math.max(W, H)
    this.w = Math.max(32, Math.round((W * k) / 16) * 16); this.h = Math.max(32, Math.round((H * k) / 16) * 16)
    const g = (this.g = new Gl(W, H))
    this.A = g.tex(W, H, false); this.B = g.tex(W, H, false); this.ab = g.tex(this.w, this.h, false); this.ba = g.tex(this.w, this.h, false)
    this.c = document.createElement('canvas'); this.c.width = this.w; this.c.height = this.h
  }
  private look(s: HTMLCanvasElement): Lum[] {
    const x = this.c.getContext('2d', { willReadFrequently: true })!
    x.imageSmoothingQuality = 'high'; x.drawImage(s, 0, 0, this.w, this.h)
    const d = x.getImageData(0, 0, this.w, this.h).data, f = new Float32Array(this.w * this.h), o: Lum[] = [{ w: this.w, h: this.h, d: f }]
    for (let i = 0; i < f.length; i++) f[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11
    while (o.length < 4 && Math.min(o[o.length - 1].w, o[o.length - 1].h) > 20) o.push(half(o[o.length - 1]))
    return o
  }
  /** The two frames to work between; `b` of one pair is `a` of the next. */
  pair(a: HTMLCanvasElement, b: HTMLCanvasElement) {
    const pa = this.kept && this.kept.of === a && this.kept.n === this.n ? this.kept.p : this.look(a), pb = this.look(b)
    this.kept = { of: b, n: ++this.n, p: pb }
    this.g.picture(this.A, a); this.g.picture(this.B, b); this.g.data(this.ab, motion(pa, pb), 2); this.g.data(this.ba, motion(pb, pa), 2)
  }
  at(t: number) { this.g.draw(MIX, null, { A: this.A, B: this.B, ab: this.ab, ba: this.ba }, { t, one: [1 / this.w, 1 / this.h] }); return this.g.c }
  close() { this.g.close() }
}
