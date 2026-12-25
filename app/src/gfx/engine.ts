/**
 * The picture engine: draws a clip's node graph on the graphics card.
 * One WebGL2 context for the whole page. The preview, fulato_studio/gfx.js (the PC export) and the phone's exporter all call `Engine.draw`,
 * with the frame's time, so the same settings give the same picture everywhere.
 */
import { Again } from './again'
import { rowAt } from './cam'
import { CURVE_N, bake, curveTable, hueTable, type Pt } from './curve'
import { CST_GLSL, gammaIx, gamutMatrix } from './cst'
import { numAt, pathAt, posed, smoothPts, type GNode, type Graph, type Qual, type Vars, type Win } from './graph'
import { BLENDS, GLSL, KIND, withDef, type Kind, type Param } from './nodes'
import { drawText, strokeMask, strokeRuns, type Stroke } from './draw2d'
import { drawShow, type Spec } from './show'
import { drawMock } from './mock'
import { shaderOf } from './custom'

export type Src = TexImageSource & { videoWidth?: number; naturalWidth?: number; width?: any }
/** one graph with its own clock: a clip's graph counts from the clip's start, the timeline's from 0 */
export type Step = { g: Graph; t: number; dur: number; gone?: number }
export type Env = Vars & {
  /** nodes shared between clips: their settings live here */
  share?: Record<string, Partial<GNode>>
  /** a picture or a playing video of the project, for the "Picture or video" node */
  media?: (id: string, node: GNode, t: number) => Src | null
  lut?: (id: string) => { n: number; px: Uint8Array } | undefined
  /** how loud each pitch of a sound file is, for bars that follow it */
  spec?: Spec
  /** draws a 3D scene node; loaded only when a project has one */
  scene?: (e: Engine, n: GNode, p: Record<string, any>, inputs: (HTMLCanvasElement | null)[], w: number, h: number, env: Env) => Src | null
  /** show one node's result, its key in black and white, or the picture where its key is */
  view?: { id: string; m: 'out' | 'key' | 'high' }
  /** when making a LUT: no windows, no neighbours */
  flat?: boolean
}
type Tex = { t: WebGLTexture; f: WebGLFramebuffer; w: number; h: number; busy: boolean }
type Prog = { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> }

const MIXO = 'vec4 fx(vec2 uv){return over(B(uv),A(uv));}'
const MOCK = `uniform vec4 u_scr;uniform float u_rad,u_bg,u_z;uniform vec3 u_c,u_c2;uniform vec2 u_o;vec4 fx(vec2 uv){vec4 d=tx(tS,uv);vec4 g=u_bg<.5?vec4(0.):u_bg<1.5?vec4(mix(u_c,u_c2,sat1((uv.x+uv.y)*.5)),1.):vec4(tx(tL,uv).rgb*.6,1.);
vec2 q=(uv-u_scr.xy)/u_scr.zw,sz=u_scr.zw*R;vec2 e=abs((q-.5)*sz)-sz*.5+u_rad;float m=1.-smoothstep(-.75,.75,length(max(e,0.))+min(max(e.x,e.y),0.)-u_rad);
float ap=(u_scr.z*R.x)/(u_scr.w*R.y),af=R.x/R.y;vec2 k=ap>af?vec2(1.,af/ap):vec2(ap/af,1.);k/=u_z;vec2 s=u_o*(1.-k)+q*k;vec4 p=tx(tA,s);return over(d,over(p*m,g));}`
const VS = '#version 300 es\nout vec2 v;void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);v=p;gl_Position=vec4(p*2.-1.,0.,1.);}'
const HEAD = `#version 300 es
precision highp float;precision highp int;precision highp sampler2D;
in vec2 v;out vec4 outc;
uniform sampler2D tA,tB,tC,tD,tL,tL2,tS,tS2;uniform float HASA,HASB,HASC,HASD,CURVES,WARP,T,DUR,SEED,PX;uniform vec2 R;
`
const SHORT = `
vec4 A(vec2 u){return textureLod(tA,u,0.);}vec4 B(vec2 u){return textureLod(tB,u,0.);}vec4 C(vec2 u){return textureLod(tC,u,0.);}
vec4 L(vec2 u){return textureLod(tL,u,0.);}vec4 L2(vec2 u){return textureLod(tL2,u,0.);}
`
const UT: Record<string, (p: Param) => string> = { n: () => 'float', a: () => 'float', b: () => 'float', s: () => 'float', c: () => 'vec3', p: () => 'vec2', v: (p) => (p.n === 2 ? 'vec2' : p.n === 3 ? 'vec3' : 'vec4') }
const params = (k: Kind) => k.p.filter((p) => UT[p.t]).map((p) => `uniform ${UT[p.t](p)} p_${p.k};`).join('')

const FIT = 'uniform vec4 u_f;uniform float u_flip;vec4 fx(vec2 uv){vec2 q=(uv-u_f.zw)/u_f.xy;vec2 s=step(vec2(0.),q)*step(q,vec2(1.));return A(q)*s.x*s.y;}'
const DOWN = 'vec4 fx(vec2 uv){vec2 e=.5/vec2(textureSize(tA,0));return(A(uv+e)+A(uv-e)+A(uv+vec2(e.x,-e.y))+A(uv+vec2(-e.x,e.y)))*.25;}'
const BLUR = 'uniform vec2 u_d;uniform float u_s;vec4 fx(vec2 uv){vec4 s=A(uv);float w=1.;for(int i=1;i<=12;i++){float x=float(i)*2.-.5;if(x>u_s*3.)break;float a=exp(-.5*(x-.5)*(x-.5)/(u_s*u_s)),b=exp(-.5*(x+.5)*(x+.5)/(u_s*u_s));float g=a+b;vec2 o=u_d*(x-.5+b/g);s+=(A(uv+o)+A(uv-o))*g;w+=2.*g;}return s/w;}'
/** soft blur for enlarging a small blurred copy without visible squares */
const UP = 'vec4 fx(vec2 uv){vec2 z=vec2(textureSize(tA,0)),p=uv*z-.5,f=fract(p),i=floor(p);vec2 w0=(1.-f)*(1.-f)*(1.-f)/6.,w3=f*f*f/6.,w1=2./3.-f*f*(2.-f)*.5,w2=1.-w0-w1-w3;vec2 g0=w0+w1,g1=w2+w3,h0=(i-1.+w1/g0+.5)/z,h1=(i+1.+w3/g1+.5)/z;return(A(vec2(h0.x,h0.y))*g0.x+A(vec2(h1.x,h0.y))*g1.x)*g0.y+(A(vec2(h0.x,h1.y))*g0.x+A(vec2(h1.x,h1.y))*g1.x)*g1.y;}'
const WIN = `uniform float u_t,u_soft,u_in,u_inv,u_op,u_o,u_first;uniform vec4 u_w;uniform float u_r;uniform vec2 u_poly[64];uniform float u_n;
float sd(vec2 uv){vec2 q=rot(-u_r)*((uv-u_w.xy)*asp());vec2 h=max(u_w.zw*.5,1e-4);if(u_t<.5){float k=length(q/h);return(k-1.)*k/max(length(q/(h*h)),1e-3);}if(u_t<1.5)return box(q,h,0.);if(u_t>3.5)return q.y;
 float d=1e9,s=1.;int n=int(u_n);if(n<3)return 1.;for(int i=0,j=n-1;i<64;j=i,i++){if(i>=n)break;vec2 a=u_poly[i]*u_w.zw,b=u_poly[j]*u_w.zw,e=b-a,w=q-a,t=w-e*clamp(dot(w,e)/max(dot(e,e),1e-9),0.,1.);d=min(d,dot(t,t));bvec3 c=bvec3(q.y>=a.y,q.y<b.y,e.x*w.y>e.y*w.x);if(all(c)||all(not(c)))s=-s;}return s*sqrt(d);}
vec4 fx(vec2 uv){float d=sd(uv),e=.75/R.y;float k=1.-smoothstep(-u_in-e,u_soft+e,d);if(u_t>3.5)k=1.-smoothstep(-u_soft-e,u_soft+e,d);if(u_inv>.5)k=1.-k;k*=u_o;float p=A(uv).r;return vec4(vec3(u_first>.5?(u_op>.5&&u_op<1.5?1.-k:k):u_op<.5?max(p,k):u_op<1.5?p*(1.-k):p*k),1.);}`
const QUAL = `uniform float u_m,u_tol,u_ts;uniform vec3 u_a,u_b,u_c;uniform vec3 u_pt[12];uniform float u_n;
float rg(float x,vec3 r){float a=smoothstep(r.x-r.z-1e-4,r.x+1e-4,x),b=1.-smoothstep(r.y-1e-4,r.y+r.z+1e-4,x);return a*b;}
float hr(float h,vec3 r){float w=r.y-r.x;if(w>=.999)return 1.;float c=(r.x+r.y)*.5,d=abs(fract(h-c+.5)-.5);return 1.-smoothstep(w*.5,w*.5+r.z+1e-4,d);}
vec4 fx(vec2 uv){vec3 c=un(A(uv));float k;if(u_m<.5){vec3 h=hsv(max(c,0.));k=hr(h.x,u_a)*rg(h.y,u_b)*rg(luma(c),u_c);}else if(u_m<1.5)k=rg(c.r,u_a)*rg(c.g,u_b)*rg(c.b,u_c);else if(u_m<2.5)k=rg(luma(c),u_c);
 else{k=0.;for(int i=0;i<12;i++){if(float(i)>=u_n)break;vec3 d=c-u_pt[i];float l=luma(d);d=(d-l)*1.6+l*.7;k=max(k,1.-smoothstep(u_tol,u_tol+u_ts+1e-4,length(d)));}}return vec4(vec3(k),1.);}`
const QFIN = 'uniform float u_lo,u_hi,u_inv,u_grow;vec4 fx(vec2 uv){float k=A(uv).r;if(u_grow!=0.){for(int i=0;i<20;i++){float t=float(i)*2.39996,r=sqrt((float(i)+.5)/20.);float q=A(uv+vec2(cos(t),sin(t))*r*abs(u_grow)*PX/R).r;k=u_grow>0.?max(k,q):min(k,q);}}k=sat1((k-u_lo)/max(u_hi-u_lo,.001));if(u_inv>.5)k=1.-k;return vec4(vec3(k),1.);}'
const MUL = 'uniform float u_am;vec4 fx(vec2 uv){vec4 a=A(uv);float x=HASA>.5?(u_am>1.5?a.r:u_am>.5?luma(a.rgb):a.a):1.;return vec4(vec3(x*(HASB>.5?B(uv).r:1.)),1.);}'
const KFIN = 'uniform float u_inv,u_g,u_o;vec4 fx(vec2 uv){float k=HASA>.5?A(uv).r:1.;if(u_inv>.5)k=1.-k;k=pow(sat1(k),1./max(u_g,.05));return vec4(vec3(sat1(k+u_o)),1.);}'
const MIX = 'uniform float u_k,u_bm;vec4 fx(vec2 uv){vec4 a=A(uv),b=B(uv);float k=u_k*(HASC>.5?C(uv).r:1.);if(u_bm>.5)b=blendOver(b,a,u_bm);return mix(a,b,k);}'
const SUM = 'vec4 fx(vec2 uv){vec4 a=A(uv);return vec4(a.rgb+B(uv).rgb-C(uv).rgb,a.a);}'
const LAY = 'uniform float u_bm;vec4 fx(vec2 uv){vec4 a=A(uv),b=B(uv);float k=HASC>.5?C(uv).r:1.;vec4 s=b*k;if(u_bm<.5)return over(s,a*mix(1.,1.,k));return blendOver(s,a,u_bm);}'
const VIEW = 'uniform float u_m;vec4 fx(vec2 uv){vec4 a=A(uv);float k=HASB>.5?B(uv).r:1.;if(u_m<1.5)return vec4(vec3(k),1.);return vec4(mix(vec3(.42)+(luma(a.rgb)-.5)*.12,a.rgb,k),1.);}'
const LUTF = 'uniform float u_n;vec3 at3(vec3 c){float n=u_n;vec3 p=clamp(c,0.,1.)*(n-1.);float b0=floor(p.b),b1=min(b0+1.,n-1.);vec2 q=vec2((p.r+.5)/(n*n),(p.g+.5)/n);return mix(textureLod(tS,q+vec2(b0/n,0.),0.).rgb,textureLod(tS,q+vec2(b1/n,0.),0.).rgb,p.b-b0);}vec4 fx(vec2 uv){vec4 a=A(uv);vec3 c=un(a);return pm(mix(c,at3(c),p_amt),a.a);}'
const PAINT = 'uniform float u_m,u_op;uniform vec3 u_c;uniform vec2 u_o;vec4 fx(vec2 uv){vec4 a=A(uv);float k=tx(tS,uv).a*u_op;if(k<=0.)return a;if(u_m<.5)return over(pm(u_c,k),a);if(u_m<1.5)return a*(1.-k);if(u_m<2.5)return mix(a,at(tA,uv+u_o,1.),k);if(u_m<3.5)return mix(a,L(uv),k);return mix(a,B(uv),k);}'
const IDENT = 'uniform float u_n;vec4 fx(vec2 uv){vec2 q=floor(uv*R);float n=u_n;return vec4(mod(q.x,n)/(n-1.),q.y/(n-1.),floor(q.x/n)/(n-1.),1.);}'
const OUT = 'uniform float u_d;vec4 fx(vec2 uv){vec4 a=A(uv);a=clamp(a,0.,1.);a.rgb=min(a.rgb,vec3(a.a));if(u_d>.5)a.rgb+=(hash(gl_FragCoord.xy+T)-.5)/255.*step(.999,a.a);return a;}'

const PARTS_VS = `#version 300 es
precision highp float;
uniform float T,SEED,p_w,p_s,p_v,p_a,p_sp,p_g,p_wd,p_tb,p_lf,p_dz,p_m,p_al;uniform vec2 R,p_c;uniform vec3 p_col,p_c2;out vec2 q;out vec4 c;flat out float kd;flat out float sd;
float h1(float n){return fract(sin(n*127.1+SEED*17.3)*43758.5453);}
void main(){float i=float(gl_InstanceID);vec2 k=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;float r1=h1(i),r2=h1(i+.37),r3=h1(i+.71),r4=h1(i+.93),r5=h1(i+1.31);
 float lf=p_lf*(.6+.8*r4),ph=T/lf+r5+10.,life=fract(ph),n=floor(ph);float a1=h1(i+n*3.1),a2=h1(i+n*5.7+.5);float t=life*lf;float dz=mix(1.,.25+.75*r3*r3+.0,p_dz);
 bool field=p_m<1.5||p_m>3.5&&p_m<4.5||p_m>6.5&&p_m<7.5;vec2 as=vec2(R.x/R.y,1.);float an=radians(p_a)+(a1-.5)*6.283*p_sp;float sp=(p_m<.5?.14:p_m<1.5?1.6:p_m<2.5?.55:p_m<3.5?.5:p_m<4.5?.03:p_m<5.5?.12:p_m<6.5?.12:p_m<7.5?.0:.3)*p_v*(.5+a2)*dz;
 vec2 o=p_c*as+(vec2(a1,a2)-.5)*as*p_w;vec2 p=o+vec2(cos(an),sin(an))*sp*t+vec2(p_wd*.12*dz*t,.5*p_g*.4*t*t);
 float tw=T*(1.+r2)+r1*40.;p+=vec2(sin(tw*1.3)+sin(tw*.7+r3*9.),cos(tw*1.1)+cos(tw*.6+r4*9.))*.012*p_tb;
 if(p_m<1.5){vec2 q0=vec2(r1,r2);p=vec2(q0.x*as.x,q0.y);float vy=sp;vec2 d=vec2(cos(radians(p_a)),sin(radians(p_a)));p+=(d*vy+vec2(p_wd*.12*dz,0.))*T;p.x+=sin(T*(.6+r3)+r4*9.)*.02*p_tb;p=mod(p+.1,as+.2)-.1;}
 if(p_m>6.5&&p_m<7.5){vec3 w=vec3(r1-.5,r2-.5,fract(r3-T*.06*p_v));float z=max(w.z,.02);p=as*.5*0.+p_c*as+w.xy*as*.35/z;dz=(1.-z);}
 float sz=(p_m<.5?.006:p_m<1.5?.03:p_m<2.5?.004:p_m<3.5?.011:p_m<4.5?.004:p_m<5.5?.016:p_m<6.5?.13:p_m<7.5?.0035:.005)*p_s*mix(.6,1.4,r4)*mix(.5,1.,dz);if(p_m>5.5&&p_m<6.5)sz*=.4+life*1.6;
 vec2 e=k*sz;if(p_m>.5&&p_m<1.5){float a=atan(sin(radians(p_a)),cos(radians(p_a))+p_wd*.08);e=vec2(k.x*sz,k.y*sz*.035);e=mat2(cos(a),sin(a),-sin(a),cos(a))*e;}
 if(p_m>1.5&&p_m<2.5){vec2 vl=vec2(cos(an),sin(an))*sp+vec2(0.,p_g*.4*t);float a=atan(vl.y,vl.x);e=vec2(k.x*sz*(1.+length(vl)*9.),k.y*sz*.6);e=mat2(cos(a),sin(a),-sin(a),cos(a))*e;}
 if(p_m>2.5&&p_m<3.5){float a=T*(2.+r3*6.)+r1*6.;e*=vec2(1.,.55*abs(cos(T*(3.+r2*5.)+r4*6.))+.05);e=mat2(cos(a),sin(a),-sin(a),cos(a))*e;}
 float fd=p_m<1.5?1.:smoothstep(0.,.12,life)*(1.-smoothstep(.65,1.,life));if(p_m>6.5&&p_m<7.5)fd=dz;if(p_m>3.5&&p_m<4.5)fd*=.4+.6*abs(sin(T*1.5+r1*9.));
 vec3 cc=mix(p_col,p_c2,p_m<1.5?r3:life);if(p_m>2.5&&p_m<3.5){vec3 b=abs(fract(vec3(r5)+vec3(0.,.667,.333))*6.-3.);cc*=mix(vec3(1.),clamp(b-1.,0.,1.),.75);}if(p_m>7.5)cc=mix(vec3(1.,.75,.3),vec3(1.,.25,.05),life)*p_col;
 c=vec4(cc,p_al*fd*(p_m>5.5&&p_m<6.5?.16:1.)*mix(.45,1.,dz));q=k;kd=p_m;sd=r1;vec2 u=(p+e)/as;gl_Position=vec4(u*2.-1.,0.,1.);if(i>=1e9)gl_Position=vec4(2.);}`
const PARTS_FS = `#version 300 es
precision highp float;in vec2 q;in vec4 c;flat in float kd;flat in float sd;uniform float p_add,T;out vec4 outc;
float hh(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7))+sd*70.)*43758.5);}float nn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hh(i),hh(i+vec2(1,0)),f.x),mix(hh(i+vec2(0,1)),hh(i+vec2(1,1)),f.x),f.y);}
void main(){float r=length(q),a;if(kd<.5)a=smoothstep(1.,.35,r);else if(kd<1.5)a=(1.-abs(q.y))*smoothstep(1.,.2,abs(q.x))*.6;else if(kd<2.5)a=smoothstep(1.,0.,abs(q.y))*smoothstep(1.,.3,abs(q.x));else if(kd<3.5)a=1.;else if(kd<4.5)a=smoothstep(1.,0.,r);
 else if(kd<5.5){a=smoothstep(1.,.92,r)*(smoothstep(.55,1.,r)*.7+.08);a+=smoothstep(.22,0.,length(q-vec2(-.4,-.45)))*.8;}else if(kd<6.5)a=smoothstep(1.,.0,r)*(.3+1.1*nn(q*2.5+T*.2))*smoothstep(1.,.6,r);else a=smoothstep(1.,.1,r);
 a*=c.a;outc=vec4(c.rgb*a,a*(1.-p_add));}`

const hex = (s: any): [number, number, number] => {
  if (Array.isArray(s)) return s as [number, number, number]
  let h = String(s || '#000').replace('#', ''); if (h.length === 3) h = [...h].map((c) => c + c).join('')
  const v = parseInt(h.slice(0, 6), 16) || 0; return [(v >> 16) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255]
}
const seedOf = (id: string) => { let h = 0; for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 997; return h / 10 }
const sizeOf = (s: any): [number, number] => [s.videoWidth || s.naturalWidth || s.displayWidth || s.width || 0, s.videoHeight || s.naturalHeight || s.displayHeight || s.height || 0]
export const blendIx = (b?: string) => Math.max(0, BLENDS.findIndex((x) => x[0] === (b || 'normal')))

/** The numbers of a node at this moment: defaults, saved settings, keyframes and modifiers. */
export function settings(n: GNode, env: Env): Record<string, any> {
  const sh = n.sh ? env.share?.[n.sh] : undefined, src = sh ? { ...n, ...sh, id: n.id } as GNode : n
  const p = withDef(n.k, src.p || {})
  if (!src.kf && !src.mod) return p
  const keys = new Set([...Object.keys(src.kf || {}), ...Object.keys(src.mod || {})])
  for (const key of keys) {
    const [a, i] = key.split('.')
    if (!(a in p)) continue
    if (i === undefined) p[a] = numAt(src, key, Number(p[a]) || 0, env)
    else { const l = (typeof p[a] === 'string' ? hex(p[a]) : [...p[a]]) as number[]; l[+i] = numAt(src, key, Number(l[+i]) || 0, env); p[a] = l }
  }
  return p
}

export class Engine {
  canvas = document.createElement('canvas')
  gl: WebGL2RenderingContext
  private pool: Tex[] = []
  private progs = new Map<string, Prog | string>()
  private ups = new Map<string, WebGLTexture>()
  private vao: WebGLVertexArrayObject
  private fmt: [number, number, number]
  /** the last shader problem, for the tests and the panel */
  error = ''
  constructor() {
    const gl = this.canvas.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' })
    if (!gl) throw new Error('This browser has no WebGL 2')
    this.gl = gl
    const f = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')
    gl.getExtension('OES_texture_float_linear')
    this.fmt = f ? [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT] : [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE]
    this.vao = gl.createVertexArray()!; gl.bindVertexArray(this.vao)
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE)
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true })
  }
  lost = false

  // ── small parts ──
  private tex(w: number, h: number): Tex {
    w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h))
    const free = this.pool.find((x) => !x.busy && x.w === w && x.h === h)
    if (free) { free.busy = true; return free }
    const gl = this.gl
    // sizes no longer used make room
    const idle = this.pool.filter((x) => !x.busy)
    if (idle.length > 14) for (const x of idle.slice(0, 6)) { gl.deleteTexture(x.t); gl.deleteFramebuffer(x.f); this.pool.splice(this.pool.indexOf(x), 1) }
    const t = gl.createTexture()!, f = gl.createFramebuffer()!
    gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D, t); this.wrap()
    gl.texImage2D(gl.TEXTURE_2D, 0, this.fmt[0], w, h, 0, this.fmt[1], this.fmt[2], null)
    gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0)
    const x = { t, f, w, h, busy: true }; this.pool.push(x); return x
  }
  private wrap() { const gl = this.gl; for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v) }
  private free(...x: (Tex | null | undefined)[]) { for (const t of x) if (t) t.busy = false }
  private prog(id: string, vs: string, fs: () => string): Prog {
    const has = this.progs.get(id)
    if (typeof has === 'string') throw new Error(has)
    if (has) return has
    const gl = this.gl, src = fs()
    const sh = (type: number, s: string) => { const o = gl.createShader(type)!; gl.shaderSource(o, s); gl.compileShader(o); return o }
    const a = sh(gl.VERTEX_SHADER, vs), b = sh(gl.FRAGMENT_SHADER, src), p = gl.createProgram()!
    gl.attachShader(p, a); gl.attachShader(p, b); gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      const m = `${id}: ${gl.getShaderInfoLog(a) || ''}${gl.getShaderInfoLog(b) || gl.getProgramInfoLog(p) || 'shader error'}`
      this.progs.set(id, m); throw new Error(m)
    }
    const u: Prog['u'] = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS)
    for (let i = 0; i < n; i++) { const nm = gl.getActiveUniform(p, i)!.name.replace('[0]', ''); u[nm] = gl.getUniformLocation(p, nm) }
    const r = { p, u }; this.progs.set(id, r); return r
  }
  private small(id: string, body: string, pdecl = '') { return this.prog(id, VS, () => HEAD + pdecl + GLSL + SHORT + body + '\nvoid main(){outc=fx(v);}') }
  private kindProg(k: Kind) {
    return this.prog('k:' + k.id, VS, () => {
      const body = k.own === 'cst' ? CST_GLSL : k.own === 'lut' ? LUTF : k.fx || `${k.col}\nvec4 fx(vec2 uv){vec4 a=A(uv);return pm(max(col(un(a),uv),0.),a.a);}`
      return HEAD + params(k) + GLSL + SHORT + body + '\nvoid main(){vec4 r=fx(v);outc=r;}'
    })
  }
  private userProg(src: string) { return this.prog('u:' + src, VS, () => HEAD + params(KIND.glsl) + GLSL + SHORT + shaderOf(src) + '\nvoid main(){vec4 r=fx(v);outc=vec4(max(r.rgb,0.),clamp(r.a,0.,1.));}') }
  /** Compiles a person's own shader; returns the problem (with its line) or ''. */
  tryShader(src: string): string { try { this.userProg(src); return '' } catch (e) { this.progs.delete('u:' + src); return String((e as Error).message).replace(/^u:[\s\S]*?: (?=ERROR|WARNING|[A-Z])/, '').trim() } }
  private preProg(k: Kind, i: number) {
    return this.prog(`p:${k.id}${i}`, VS, () => HEAD + params(k) + 'vec2 uvP;' + GLSL + SHORT + k.blur![i].pre + '\nvoid main(){uvP=v;outc=pre(A(v));}')
  }
  private run(pr: Prog, to: Tex | null, tx: Record<string, WebGLTexture | null | undefined>, un: Record<string, any>, env: { t: number; dur: number; gone?: number }, seed = 0, wh?: [number, number]) {
    const gl = this.gl, [w, h] = to ? [to.w, to.h] : wh || [this.canvas.width, this.canvas.height]
    gl.useProgram(pr.p); gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.f : null); gl.viewport(0, 0, w, h)
    let i = 0
    for (const [k, t] of Object.entries(tx)) {
      if (!t || !(k in pr.u)) continue
      gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(pr.u[k], i); i++
    }
    // an unset sampler must not read the picture being drawn
    for (const k of ['tA', 'tB', 'tC', 'tD', 'tL', 'tL2', 'tS', 'tS2']) if (k in pr.u && !tx[k]) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, this.blank()); gl.uniform1i(pr.u[k], i); i++ }
    const all: Record<string, any> = { R: [w, h], PX: Math.min(w, h) / 1080, T: env.t + (env.gone || 0), DUR: env.dur, SEED: seed, HASA: tx.tA ? 1 : 0, HASB: tx.tB ? 1 : 0, HASC: tx.tC ? 1 : 0, HASD: tx.tD ? 1 : 0, CURVES: 0, WARP: 0, ...un }  // a program keeps its last values: say 0, or a node without curves would use the last node's
    for (const [k, v] of Object.entries(all)) {
      const l = pr.u[k]; if (l == null) continue
      if (typeof v === 'number') gl.uniform1f(l, v)
      else if (k === 'u_m' && v.length === 9) gl.uniformMatrix3fv(l, true, v)
      else if (k === 'u_poly') gl.uniform2fv(l, v)
      else if (k === 'u_pts') gl.uniform4fv(l, v)
      else if (k === 'u_pt') gl.uniform3fv(l, v)
      else if (v.length === 2) gl.uniform2f(l, v[0], v[1])
      else if (v.length === 3) gl.uniform3f(l, v[0], v[1], v[2])
      else if (v.length === 4) gl.uniform4f(l, v[0], v[1], v[2], v[3])
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  private blankT?: WebGLTexture
  private blank() {
    if (this.blankT) return this.blankT
    const gl = this.gl, t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t); this.wrap()
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); return (this.blankT = t)
  }
  /** Loads a picture, a video frame or numbers; `key` keeps a texture for reuse and `stamp` tells when it changed. */
  private up(key: string, src: Src | { w: number; h: number; px: Float32Array | Uint8Array }, stamp?: string): WebGLTexture {
    const gl = this.gl
    let t = this.ups.get(key)
    if (t && stamp !== undefined && (t as any).stamp === stamp) return t
    if (!t) { t = gl.createTexture()!; this.ups.set(key, t); gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D, t); this.wrap() }
    gl.activeTexture(gl.TEXTURE15); gl.bindTexture(gl.TEXTURE_2D, t)
    if ('px' in src) {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
      if (src.px instanceof Uint8Array) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, src.w, src.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, src.px)
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, src.w, src.h, 0, gl.RGBA, gl.FLOAT, src.px)
    } else {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src)
    }
    ;(t as any).stamp = stamp
    if (this.ups.size > 60) { const k = this.ups.keys().next().value!; if (k !== key) { gl.deleteTexture(this.ups.get(k)!); this.ups.delete(k) } }
    return t
  }
  /** Gaussian blur of `a`, `r` pixels wide. Big ones run on a smaller copy. */
  private blur(a: WebGLTexture, w: number, h: number, r: number, env: Env, pre?: (to: Tex) => void): Tex {
    let cur: Tex | null = null, src = a
    if (pre) { cur = this.tex(w, h); pre(cur); src = cur.t }
    if (r < 0.3) { if (cur) return cur; const c = this.tex(w, h); this.run(this.small('fit', FIT), c, { tA: src }, { u_f: [1, 1, 0, 0] }, env); return c }
    let s = r / 2, cw = w, ch = h
    while (s > 5 && cw > 24 && ch > 24) {
      cw = Math.ceil(cw / 2); ch = Math.ceil(ch / 2); s /= 2
      const d = this.tex(cw, ch); this.run(this.small('down', DOWN), d, { tA: src }, {}, env); this.free(cur); cur = d; src = d.t
    }
    const P = this.small('blur', BLUR)
    const x = this.tex(cw, ch); this.run(P, x, { tA: src }, { u_d: [1 / cw, 0], u_s: Math.max(0.35, s) }, env)
    const y = this.tex(cw, ch); this.run(P, y, { tA: x.t }, { u_d: [0, 1 / ch], u_s: Math.max(0.35, s) }, env)
    this.free(cur, x)
    if (cw === w) return y
    const o = this.tex(w, h); this.run(this.small('up', UP), o, { tA: y.t }, {}, env); this.free(y); return o
  }

  // ── the key of a node: windows × qualifier × matte input ──
  private key(n: GNode, src: GNode, input: WebGLTexture | null, matte: { t: WebGLTexture; m: number } | null, w: number, h: number, env: Env): Tex | null {
    const wins = env.flat ? [] : (src.win || []).filter((x) => !x.off), q = src.q && !src.q.off ? src.q : null
    if (!wins.length && !q && !matte && !src.kinv && !src.ko && (src.kg ?? 1) === 1) return null
    let k: Tex | null = null
    ;(src.win || []).forEach((win, i) => {
      if (win.off || env.flat) return
      const g = (f: 'x' | 'y' | 'w' | 'h' | 'r' | 'soft' | 'in' | 'o', d: number) => numAt(src, `w${i}.${f}`, (win as any)[f] ?? d, env)
      const [dx, dy, sc, rot] = pathAt(win.path, env.t), ww = g('w', 0.5) * sc, hh = g('h', 0.5) * sc
      const poly = win.t === 'poly' || win.t === 'curve' ? pts64(win.t === 'curve' ? smoothPts(win.pts || []) : win.pts || []) : null
      const to = this.tex(w, h)
      this.run(this.small('win', WIN), to, { tA: k?.t }, {
        u_t: win.t === 'circle' ? 0 : win.t === 'rect' ? 1 : win.t === 'grad' ? 4 : 2, u_w: [g('x', 0.5) + dx, g('y', 0.5) + dy, ww, hh], u_r: ((g('r', 0) + rot) * Math.PI) / 180, u_soft: Math.max(0, g('soft', 0.05)), u_in: Math.max(0, g('in', 0)),
        u_inv: win.inv ? 1 : 0, u_op: win.op === 'sub' ? 1 : win.op === 'and' ? 2 : 0, u_o: g('o', 1), u_first: k ? 0 : 1, ...(poly ? { u_poly: poly.a, u_n: poly.n } : {}),
      }, env)
      this.free(k); k = to
    })
    if (q && input) {
      const a = this.tex(w, h), r3 = (v: number[] | undefined, d: number[]) => v || d
      const pts = new Float32Array(36); (q.pts || []).slice(0, 12).forEach((p, i) => pts.set(p, i * 3))
      this.run(this.small('qual', QUAL), a, { tA: input }, { u_m: { hsl: 0, rgb: 1, lum: 2, '3d': 3 }[q.m], u_a: r3(q.m === 'rgb' ? q.r : q.h, [0, 1, 0]), u_b: r3(q.m === 'rgb' ? q.g : q.s, [0, 1, 0]), u_c: r3(q.m === 'rgb' ? q.b : q.l, [0, 1, 0]), u_tol: q.tol ?? 0.12, u_ts: q.soft ?? 0.1, u_pt: pts, u_n: Math.min(12, q.pts?.length || 0) }, env)
      const b = q.blur && !env.flat ? this.blur(a.t, w, h, (q.blur * Math.min(w, h)) / 1080, env) : a
      if (b !== a) this.free(a)
      const c = this.tex(w, h); this.run(this.small('qfin', QFIN), c, { tA: b.t }, { u_lo: q.lo ?? 0, u_hi: q.hi ?? 1, u_inv: q.inv ? 1 : 0, u_grow: env.flat ? 0 : q.grow || 0 }, env); this.free(b)
      if (k) { const m = this.tex(w, h); this.run(this.small('mul', MUL), m, { tA: (k as Tex).t, tB: c.t }, { u_am: 2 }, env); this.free(k, c); k = m } else k = c
    }
    if (matte) { const m = this.tex(w, h); this.run(this.small('mul', MUL), m, { tA: matte.t, tB: (k as Tex | null)?.t }, { u_am: matte.m }, env); this.free(k); k = m }
    if (src.kinv || src.ko || (src.kg ?? 1) !== 1) { const m = this.tex(w, h); this.run(this.small('kfin', KFIN), m, { tA: (k as Tex | null)?.t }, { u_inv: src.kinv ? 1 : 0, u_g: numAt(src, 'kg', src.kg ?? 1, env), u_o: numAt(src, 'ko', src.ko ?? 0, env) }, env); this.free(k); k = m }
    return k
  }

  // ── one graph ──
  private graph(g: Graph, input: Tex, env: Env, depth = 0): Tex {
    if (g.off || depth > 6) return input
    const { w, h } = input, by = new Map(g.n.map((n) => [n.id, n])), into = (id: string) => g.l.filter((e) => e.b === id)
    const outs = new Map<string, Tex>(), keys = new Map<string, Tex>(), left = new Map<string, number>()
    const wanted = env.view && by.has(env.view.id) ? env.view.id : 'out'
    const seen = new Set<string>(), count = (id: string) => { if (seen.has(id)) return; seen.add(id); for (const e of into(id)) { left.set(e.a, (left.get(e.a) || 0) + 1); count(e.a) } }
    count(wanted)
    const done = (id: string) => { const c = (left.get(id) || 1) - 1; left.set(id, c); if (c <= 0 && id !== 'in' && id !== wanted) { const t = outs.get(id); if (t && t !== input && ![...outs].some(([o, x]) => o !== id && x === t && (left.get(o) || 0) > 0)) this.free(t) } }
    /** a parallel mixer needs the picture its branches started from */
    const up0 = (id: string) => { const l: string[] = [id]; for (let i = 0; i < 60; i++) { const e = into(l[l.length - 1]).find((x) => x.i === 0); if (!e) break; l.push(e.a) } return l }
    const walk = new Set<string>()
    const val = (id: string): Tex | null => {
      if (id === 'in') return input
      const has = outs.get(id); if (has) return has
      if (walk.has(id)) return null
      walk.add(id)
      if (id === 'out') { const e = into('out')[0]; return e ? val(e.a) : input }
      const n = by.get(id); if (!n) return null
      const r = this.node(n, by, into(id), val, up0, keys, w, h, env, depth)
      outs.set(id, r)
      for (const e of into(id)) done(e.a)
      return r
    }
    let r = val(wanted) || this.clear(w, h)
    if (env.view && wanted !== 'out' && env.view.m !== 'out') {
      const n = by.get(wanted)!, e = into(wanted).find((x) => x.i === 0), src = (e && val(e.a)) || input
      const v = this.tex(w, h); this.run(this.small('view', VIEW), v, { tA: src.t, tB: keys.get(n.id)?.t }, { u_m: env.view.m === 'key' ? 1 : 2 }, env); if (r !== input) this.free(r); r = v
    }
    for (const t of outs.values()) if (t !== r && t !== input) this.free(t)
    for (const t of keys.values()) this.free(t)
    return r
  }
  private clear(w: number, h: number): Tex { const t = this.tex(w, h), gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, t.f); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); return t }
  private node(n: GNode, by: Map<string, GNode>, links: { a: string; i: number }[], val: (id: string) => Tex | null, up0: (id: string) => string[], keys: Map<string, Tex>, w: number, h: number, env: Env, depth: number): Tex {
    const k = KIND[n.k], src = n.sh && env.share?.[n.sh] ? ({ ...n, ...env.share[n.sh], id: n.id } as GNode) : n
    const inp: (Tex | null)[] = []
    for (const e of links) if (e.i !== 9) inp[e.i] = val(e.a)
    const a = inp[0] || null
    const copy = () => { const c = this.tex(w, h); this.run(this.small('fit', FIT), c, { tA: a?.t }, { u_f: [1, 1, 0, 0] }, env); return c }
    if (!k || src.off || (env.flat && (k.fx && !k.col && k.id !== 'corr' && k.id !== 'fxcol'))) return a ? copy() : this.clear(w, h)
    const p = settings(n, env), seed = seedOf(n.id)
    const matteL = links.find((e) => e.i === 9), matteN = matteL && by.get(matteL.a), matteT = matteL && val(matteL.a)
    const isShape = matteN && (['shape', 'key'].includes(KIND[matteN.k]?.cat) || matteN.k === 'text' || matteN.k === 'parts')
    const matte = matteT ? (matteN && keys.get(matteN.id) && !isShape ? { t: keys.get(matteN.id)!.t, m: 2 } : { t: matteT.t, m: isShape || matteL!.a === 'in' ? 0 : 1 }) : null
    const key = this.key(n, src, a?.t || null, matte, w, h, env)
    if (key) keys.set(n.id, key)
    let r: Tex
    try { r = this.make(n, k, p, inp, links, by, val, up0, keys, w, h, env, seed, depth) } catch (e) { this.error = String((e as Error).message || e); r = a ? copy() : this.clear(w, h) }
    const mix = numAt(src, 'mix', src.mix ?? 1, env), bm = blendIx(src.blend)
    if ((key || mix < 0.999 || bm) && r) {
      const o = this.tex(w, h); this.run(this.small('mix', MIX), o, { tA: a?.t, tB: r.t, tC: key?.t }, { u_k: mix, u_bm: bm }, env); this.free(r); r = o
    }
    return r
  }
  private make(n: GNode, k: Kind, p: Record<string, any>, inp: (Tex | null)[], links: { a: string; i: number }[], by: Map<string, GNode>, val: (id: string) => Tex | null, up0: (id: string) => string[], keys: Map<string, Tex>, w: number, h: number, env: Env, seed: number, depth: number): Tex {
    const a = inp[0], un: Record<string, any> = {}, tx: Record<string, WebGLTexture | undefined> = { tA: a?.t, tB: inp[1]?.t, tC: inp[2]?.t, tD: inp[3]?.t }
    for (const q of k.p) {
      const v = p[q.k]
      if (q.t === 'c') un['p_' + q.k] = hex(v)
      else if (q.t === 's') un['p_' + q.k] = q.o!.length ? Math.max(0, q.o!.findIndex((o) => o[0] === v)) : 0
      else if (q.t === 'b') un['p_' + q.k] = v ? 1 : 0
      else if (UT[q.t]) un['p_' + q.k] = v
    }
    const hold: Tex[] = [], drop = (r: Tex) => { this.free(...hold); return r }
    if (k.own === 'comp') { const c = this.tex(w, h); this.run(this.small('fit', FIT), c, { tA: a?.t }, { u_f: [1, 1, 0, 0] }, env); const r = n.sub ? this.graph(n.sub, c, { ...env, view: undefined }, depth + 1) : c; if (r !== c) this.free(c); return r }
    if (k.own === 'par') {
      const live = links.filter((e) => e.i !== 9 && inp[e.i]).sort((x, y) => x.i - y.i)
      if (!live.length) return this.clear(w, h)
      const ups = live.map((e) => up0(e.a)), base = ups[0].find((id) => ups.every((u) => u.includes(id))) || 'in', bt = val(base) || a!
      let r = this.tex(w, h); this.run(this.small('fit', FIT), r, { tA: inp[live[0].i]!.t }, { u_f: [1, 1, 0, 0] }, env)
      for (const e of live.slice(1)) { const o = this.tex(w, h); this.run(this.small('sum', SUM), o, { tA: r.t, tB: inp[e.i]!.t, tC: bt.t }, {}, env); this.free(r); r = o }
      return r
    }
    if (k.own === 'lay') {
      const live = links.filter((e) => e.i !== 9 && inp[e.i]).sort((x, y) => x.i - y.i)
      if (!live.length) return this.clear(w, h)
      let r = this.tex(w, h); this.run(this.small('fit', FIT), r, { tA: inp[live[0].i]!.t }, { u_f: [1, 1, 0, 0] }, env)
      for (const e of live.slice(1)) { const o = this.tex(w, h); this.run(this.small('lay', LAY), o, { tA: r.t, tB: inp[e.i]!.t, tC: keys.get(e.a)?.t }, { u_bm: blendIx(p.bm) }, env); this.free(r); r = o }
      return r
    }
    const o = this.tex(w, h)
    if (k.own === 'media') {
      const s = p.m ? env.media?.(p.m, n, p.at + env.t * p.spd) : null, [sw, sh] = s ? sizeOf(s) : [0, 0]
      if (!s || !sw) { this.free(o); return this.clear(w, h) }
      const kk = p.fit === 'stretch' ? [1, 1] : (() => { const z = (p.fit === 'contain' ? Math.min : Math.max)(w / sw, h / sh); return [(sw * z) / w, (sh * z) / h] })()
      this.run(this.small('fit', FIT), o, { tA: this.up('m' + n.id, s) }, { u_f: [kk[0], kk[1], (1 - kk[0]) / 2, (1 - kk[1]) / 2] }, env); return o
    }
    if (k.own === 'text') {
      const cv = drawText(n.id, p, w, h)
      this.run(this.small('fit', FIT), o, { tA: this.up('t' + n.id, cv, (cv as any).stamp) }, { u_f: [1, 1, 0, 0] }, env); return o
    }
    if (k.own === 'show') {
      const cv = drawShow(n.id, p, w, h, env.t + (env.gone || 0), env.spec)
      this.run(this.small('mixo', MIXO), o, { tA: a?.t, tB: this.up('g' + n.id, cv, (cv as any).stamp) }, {}, env); return o
    }
    if (k.own === 'mock') {
      const m = drawMock(n.id, p, w, h), bl = p.bg === 'blur' && a ? this.blur(a.t, w, h, (60 * Math.min(w, h)) / 1080, env) : null
      this.run(this.small('mock', MOCK), o, { tA: a?.t, tL: bl?.t, tS: this.up('d' + n.id, m.c, m.c.stamp) }, { u_scr: m.scr, u_rad: m.r, u_bg: p.bg === 'none' ? 0 : p.bg === 'blur' ? 2 : 1, u_c: hex(p.col), u_c2: hex(p.c2), u_o: [p.fx, p.fy], u_z: p.z }, env)
      this.free(bl); return o
    }
    if (k.own === 'user') {
      const src = (Array.isArray(p.src) ? p.src : []).join('\n'); if (!src.trim()) { this.run(this.small('fit', FIT), o, { tA: a?.t }, { u_f: [1, 1, 0, 0] }, env); return o }
      this.run(this.userProg(src), o, tx, un, env, seed); return o
    }
    if (k.own === 'scene') {
      const pics = inp.map((x, i) => (x ? this.toCanvas(x, `${n.id}${i}`, env) : null)), s = env.scene?.(this, n, p, pics, w, h, env)
      if (!s) { this.run(this.small('fit', FIT), o, { tA: a?.t }, { u_f: [1, 1, 0, 0] }, env); return o }
      const t = this.up('s' + n.id, s)
      if (p.bg && (inp[2] || a)) this.run(this.small('mixo', MIXO), o, { tA: (inp[2] || a)!.t, tB: t }, {}, env)
      else this.run(this.small('fit', FIT), o, { tA: t }, { u_f: [1, 1, 0, 0] }, env)
      return o
    }
    if (k.own === 'parts') { this.parts(o, a, un, p, env, seed); return o }
    if (k.own === 'paint') {
      let cur = this.tex(w, h); this.run(this.small('fit', FIT), cur, { tA: a?.t }, { u_f: [1, 1, 0, 0] }, env)
      const orig = cur, gone: Tex[] = []
      strokeRuns((p.st || []) as Stroke[], env.t).forEach((run, i) => {
        const cv = strokeMask(`${n.id}${i}`, run, w, h, env.t), s0 = run[0], m = { paint: 0, erase: 1, clone: 2, blur: 3, restore: 4 }[s0.m] ?? 0
        const bl = m === 3 ? this.blur(cur.t, w, h, ((s0.str ?? 14) * Math.min(w, h)) / 1080, env) : null
        const to = this.tex(w, h); this.run(this.small('paint', PAINT), to, { tA: cur.t, tB: orig.t, tL: bl?.t, tS: this.up(`w${n.id}${i}`, cv, (cv as any).stamp) }, { u_m: m, u_op: s0.op ?? 1, u_c: hex(s0.c || '#ffffff'), u_o: [s0.dx || 0, s0.dy || 0] }, env)
        this.free(bl); if (cur !== orig) gone.push(cur); this.free(...gone.splice(0)); cur = to
      })
      if (cur !== orig) this.free(orig)
      this.free(o); return cur
    }
    if (k.own === 'lut') {
      const l = p.id ? env.lut?.(p.id) : undefined
      if (!l) { this.run(this.small('fit', FIT), o, { tA: a?.t }, { u_f: [1, 1, 0, 0] }, env); return o }
      un.u_n = l.n; tx.tS = this.up('l' + p.id, { w: l.n * l.n, h: l.n, px: l.px }, 'l' + p.id)
    }
    if (k.own === 'cst') { un.p_it = gammaIx(p.it); un.p_ot = gammaIx(p.ot); un.u_m = gamutMatrix(p.ig, p.og) }
    if (k.own === 'curves') {
      const c = p.cv, wp = p.wp
      if (c) { tx.tS = this.up('c' + n.id, { w: CURVE_N, h: 3, px: curvePx(c) }, JSON.stringify(c)); un.CURVES = 1 }
      if (wp) { tx.tS2 = this.up('g' + n.id, { w: 13, h: 6, px: warpPx(wp) }, JSON.stringify(wp)); un.WARP = 1 }
    }
    if (k.id === 'eyec') { const r = rowAt(p.trk, env.t), f = new Float32Array(64); if (r) for (let i = 0; i < 2; i++) { f.set(r.slice(i * 6, i * 6 + 4), i * 8); f.set(r.slice(i * 6 + 4, i * 6 + 6), i * 8 + 4) } un.u_pts = f; un.u_n = r ? 2 : 0 }
    if (k.id === 'face') { const r = rowAt(p.trk, env.t), f = new Float32Array(64); if (r) for (let i = 0; i < 12; i++) f.set([r[i * 2], r[i * 2 + 1]], i * 4); un.u_pts = f; un.u_n = r ? 12 : 0 }
    const pts = k.p.find((q) => q.k === 'pts')
    if (pts) {
      if (k.id === 'poly') { const s = pts64((p.cv ? smoothPts : (x: any) => x)(p.pts || []).map((q: number[]) => [q[0], q[1]])); un.u_poly = s.a; un.u_n = s.n }
      else { const f = new Float32Array(64); (k.id === 'warpg' ? posed(p, env.t) : p.pts || []).slice(0, 16).forEach((q: number[], i: number) => f.set([q[0], q[1], q[2] ?? q[0], q[3] ?? q[1]], i * 4)); un.u_pts = f; un.u_n = Math.min(16, (p.pts || []).length) }
    }
    if (k.blur && a && !env.flat) k.blur.forEach((b, i) => {
      const r = (b.r(p, h) * Math.min(w, h)) / 1080
      if (r <= 0) return
      const x = this.blur(a.t, w, h, r, env, b.pre ? (to) => this.run(this.preProg(k, i), to, tx, un, env, seed) : undefined)
      hold.push(x); tx[i ? 'tL2' : 'tL'] = x.t
    })
    if (env.flat && k.blur) { tx.tL = a?.t; tx.tL2 = a?.t }
    if (k.p.some((q) => q.k === 'mb') && k.id === 'xform' && p.mb > 0) return drop(this.moving(n, k, un, p, tx, o, w, h, env, seed))
    this.run(this.kindProg(k), o, tx, un, env, seed)
    return drop(o)
  }
  /** motion blur for a moving Transform: the average of the places it passes while the shutter is open */
  private moving(n: GNode, k: Kind, un: Record<string, any>, p: Record<string, any>, tx: Record<string, WebGLTexture | undefined>, o: Tex, w: number, h: number, env: Env, seed: number): Tex {
    const N = 12, pr = this.kindProg(k)
    let sum: Tex | null = null
    for (let i = 0; i < N; i++) {
      const q = settings(n, { ...env, t: env.t + ((i / N - 0.5) * p.mb) / env.fps }), u2 = { ...un }
      for (const x of k.p) if (x.t === 'n' || x.t === 'a' || x.t === 'p') u2['p_' + x.k] = q[x.k]
      const one = this.tex(w, h); this.run(pr, one, tx, u2, env, seed)
      if (!sum) sum = one
      else { const s: Tex = this.tex(w, h); this.run(this.small('mix', MIX), s, { tA: sum.t, tB: one.t }, { u_k: 1 / (i + 1), u_bm: 0 }, env); this.free(sum, one); sum = s }
    }
    this.free(o); return sum!
  }
  private parts(o: Tex, a: Tex | null, un: Record<string, any>, p: Record<string, any>, env: Env, seed: number) {
    const gl = this.gl
    this.run(this.small('fit', FIT), o, { tA: a?.t }, { u_f: [1, 1, 0, 0] }, env)
    const pr = this.prog('parts', PARTS_VS, () => PARTS_FS)
    gl.useProgram(pr.p)
    for (const [k, v] of Object.entries({ ...un, T: env.t + (env.gone || 0), SEED: seed, R: [o.w, o.h] } as Record<string, any>)) { const l = pr.u[k]; if (l == null) continue; if (typeof v === 'number') gl.uniform1f(l, v); else if (v.length === 2) gl.uniform2f(l, v[0], v[1]); else gl.uniform3f(l, v[0], v[1], v[2]) }
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, Math.round(Math.max(0, Math.min(6000, p.n)))); gl.disable(gl.BLEND)
  }
  private cans = new Map<string, HTMLCanvasElement>()
  private toCanvas(x: Tex, id: string, env: Env): HTMLCanvasElement {
    this.show(x, x.w, x.h, env, false)
    let c = this.cans.get(id); if (!c) { c = document.createElement('canvas'); this.cans.set(id, c) }
    if (c.width !== x.w || c.height !== x.h) { c.width = x.w; c.height = x.h }
    const g = c.getContext('2d')!; g.clearRect(0, 0, x.w, x.h); g.drawImage(this.canvas, 0, this.canvas.height - x.h, x.w, x.h, 0, 0, x.w, x.h)
    return c
  }
  private show(x: Tex, w: number, h: number, env: Env, dither: boolean) {
    if (this.canvas.width < w || this.canvas.height < h || this.canvas.width > w * 3) { this.canvas.width = w; this.canvas.height = h }
    this.run(this.prog('show', VS, () => HEAD + GLSL + SHORT + OUT + '\nvoid main(){outc=fx(vec2(v.x,1.-v.y));}'), null, { tA: x.t }, { u_d: dither ? 1 : 0 }, env, 0, [w, h])
  }

  // ── what the rest of the app calls ──
  /** Draws `src` through the graphs (one after another) into `out`, which keeps its own size. */
  draw(out: HTMLCanvasElement | OffscreenCanvas, src: Src | null, graphs: Step[], env: Env, fit?: { fit?: 'cover' | 'contain' | 'stretch'; fx?: number; fy?: number }): boolean {
    const w = out.width, h = out.height
    if (!w || !h || this.lost) return false
    const r = this.frame(src, w, h, graphs, env, fit); if (!r) return false
    this.show(r, w, h, env, true)
    const g = out.getContext('2d') as CanvasRenderingContext2D
    g.globalCompositeOperation = 'copy'; g.drawImage(this.canvas, 0, this.canvas.height - h, w, h, 0, 0, w, h); g.globalCompositeOperation = 'source-over'
    this.idle(); return true
  }
  private idle() { for (const t of this.pool) t.busy = false }
  private frame(src: Src | null, w: number, h: number, graphs: Step[], env: Env, fit?: { fit?: string; fx?: number; fy?: number }): Tex | null {
    this.idle(); this.gl.bindVertexArray(this.vao)
    let cur: Tex
    if (src) {
      const [sw, sh] = sizeOf(src); if (!sw || !sh) return null
      let t: WebGLTexture
      try { t = this.up('src', src) } catch { return null }
      const k = (fit?.fit === 'contain' ? Math.min : Math.max)(w / sw, h / sh), [x, y] = !fit || fit.fit === 'stretch' ? [1, 1] : [(sw * k) / w, (sh * k) / h]
      cur = this.tex(w, h); this.run(this.small('fit', FIT), cur, { tA: t }, { u_f: [x, y, (1 - x) * (fit?.fx ?? 0.5), (1 - y) * (fit?.fy ?? 0.5)] }, env)
    } else cur = this.clear(w, h)
    for (const { g, t, dur, gone } of graphs) if (!g.off) { const r = this.graph(g, cur, { ...env, t, dur, gone, audio: env.audio && ((x) => env.audio!(x + env.t - t)) }); if (r !== cur) { this.free(cur); cur = r; cur.busy = true } }
    return cur
  }
  /** Bakes the color part of a graph into a table of n³ colors (for a .cube file). */
  table(graphs: Graph[], n: number, env: Env): Float32Array {
    this.idle(); this.gl.bindVertexArray(this.vao)
    let cur = this.tex(n * n, n); this.run(this.small('ident', IDENT), cur, {}, { u_n: n }, env)
    for (const g of graphs) if (!g.off) cur = this.graph(g, cur, { ...env, flat: true, view: undefined })
    const gl = this.gl, px = new Float32Array(n * n * n * 4)
    gl.bindFramebuffer(gl.FRAMEBUFFER, cur.f)
    if (this.fmt[0] === gl.RGBA16F) gl.readPixels(0, 0, n * n, n, gl.RGBA, gl.FLOAT, px)
    else { const b = new Uint8Array(px.length); gl.readPixels(0, 0, n * n, n, gl.RGBA, gl.UNSIGNED_BYTE, b); b.forEach((v, i) => { px[i] = v / 255 }) }
    this.idle()
    // the picture is n slices of n × n side by side; .cube wants red fastest, then green, then blue
    const o = new Float32Array(n * n * n * 3)
    for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) { const s = (g * n * n + b * n + r) * 4, d = ((b * n + g) * n + r) * 3; o[d] = px[s]; o[d + 1] = px[s + 1]; o[d + 2] = px[s + 2] }
    return o
  }
  /** Compiles one kind; returns the problem or ''. */
  check(id: string): string {
    const k = KIND[id]
    try { if (k.fx || k.col || k.own === 'cst' || k.own === 'lut') this.kindProg(k); k.blur?.forEach((b, i) => { if (b.pre) this.preProg(k, i) }); return '' } catch (e) { return String((e as Error).message) }
  }
}
let one: Engine | null = null
const again = new Again()
/** The page's one engine, or null where WebGL 2 is missing or the graphics card is lost at the moment. */
export function engine(): Engine | null {
  if (one?.lost) one = null
  if (!one && again.may()) { try { one = new Engine() } catch { /* asked again a little later */ } }
  return one
}

function pts64(p: number[][]) { const a = new Float32Array(128), n = Math.min(64, p.length); p.slice(0, 64).forEach((q, i) => { a[i * 2] = q[0]; a[i * 2 + 1] = q[1] }); return { a, n } }
export type Curves = { m?: Pt[]; r?: Pt[]; g?: Pt[]; b?: Pt[]; hh?: Pt[]; hs?: Pt[]; hl?: Pt[]; ls?: Pt[]; ss?: Pt[]; sl?: Pt[] }
function curvePx(c: Curves) {
  const px = new Float32Array(CURVE_N * 3 * 4), rgbm = [c.r, c.g, c.b, c.m].map((q) => curveTable(q)), hue = [c.hh, c.hs, c.hl].map((q) => hueTable(q, -1, 1))
  const flat = (q?: Pt[]) => (q && q.length >= 2 ? bake([...q].sort((a, b) => a[0] - b[0]), CURVE_N, (i) => i / (CURVE_N - 1), -1, 1) : new Float32Array(CURVE_N))
  const ls = flat(c.ls), ss = flat(c.ss), sl = flat(c.sl)
  for (let i = 0; i < CURVE_N; i++) { px.set(rgbm.map((q) => q[i]), i * 4); px.set([...hue.map((q) => q[i]), ls[i]], (CURVE_N + i) * 4); px.set([ss[i], sl[i], 0, 1], (2 * CURVE_N + i) * 4) }
  return px
}
/** the warper's 12 hues × 6 saturations; the first hue is repeated at the end so the circle closes */
function warpPx(wp: number[][]) { const px = new Float32Array(13 * 6 * 4); for (let s = 0; s < 6; s++) for (let h = 0; h < 13; h++) px.set([...(wp[s * 12 + (h % 12)] || [0, 0, 0]), 1], (s * 13 + h) * 4); return px }
