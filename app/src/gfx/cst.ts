/** Camera color spaces: gamuts (primaries and white) and gammas, from the makers' published papers. */
const D65 = [0.3127, 0.329], D60 = [0.32168, 0.33767]
export const GAMUTS: Record<string, [string, number[], number[]]> = {
  '709': ['Rec.709 / sRGB', [0.64, 0.33, 0.3, 0.6, 0.15, 0.06], D65],
  p3: ['P3-D65', [0.68, 0.32, 0.265, 0.69, 0.15, 0.06], D65],
  '2020': ['Rec.2020', [0.708, 0.292, 0.17, 0.797, 0.131, 0.046], D65],
  sg3: ['Sony S-Gamut3', [0.73, 0.28, 0.14, 0.855, 0.1, -0.05], D65],
  sg3c: ['Sony S-Gamut3.Cine', [0.766, 0.275, 0.225, 0.8, 0.089, -0.087], D65],
  vg: ['Panasonic V-Gamut', [0.73, 0.28, 0.165, 0.84, 0.1, -0.03], D65],
  awg3: ['ARRI Wide Gamut 3', [0.684, 0.313, 0.221, 0.848, 0.0861, -0.102], D65],
  awg4: ['ARRI Wide Gamut 4', [0.7347, 0.2653, 0.1424, 0.8576, 0.0991, -0.0308], D65],
  cg: ['Canon Cinema Gamut', [0.74, 0.27, 0.17, 1.14, 0.08, -0.1], D65],
  rwg: ['RED Wide Gamut', [0.780308, 0.304253, 0.121595, 1.493994, 0.095612, -0.084589], D65],
  bwg: ['Blackmagic Wide Gamut 5', [0.7177215, 0.3171181, 0.228041, 0.861569, 0.1005841, -0.0820452], D65],
  dg: ['DJI D-Gamut', [0.71, 0.31, 0.21, 0.88, 0.09, -0.08], D65],
  ap0: ['ACES AP0', [0.7347, 0.2653, 0, 1, 0.0001, -0.077], D60],
  ap1: ['ACES AP1 (ACEScg)', [0.713, 0.293, 0.165, 0.83, 0.128, 0.044], D60],
}
export const GAMMAS: [string, string][] = [['lin', 'Linear'], ['g24', 'Gamma 2.4 (Rec.709 video)'], ['g22', 'Gamma 2.2'], ['g26', 'Gamma 2.6 (cinema)'], ['srgb', 'sRGB'], ['r709', 'Rec.709 camera'],
  ['slog3', 'Sony S-Log3'], ['vlog', 'Panasonic V-Log'], ['logc3', 'ARRI LogC3'], ['logc4', 'ARRI LogC4'], ['clog2', 'Canon Log 2'], ['clog3', 'Canon Log 3'], ['r3g10', 'RED Log3G10'], ['bfilm', 'Blackmagic Film 5'],
  ['dlog', 'DJI D-Log'], ['nlog', 'Nikon N-Log'], ['flog', 'Fujifilm F-Log'], ['flog2', 'Fujifilm F-Log2'], ['cct', 'ACEScct'], ['hlg', 'HLG'], ['pq', 'PQ (HDR10)']]
type M3 = number[]
const mul = (a: M3, b: M3): M3 => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]))
const inv = (m: M3): M3 => {
  const [a, b, c, d, e, f, g, h, i] = m, A = e * i - f * h, B = f * g - d * i, C = d * h - e * g, D = a * A + b * B + c * C
  return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d].map((v) => v / D)
}
const app = (m: M3, v: number[]) => [0, 1, 2].map((r) => m[r * 3] * v[0] + m[r * 3 + 1] * v[1] + m[r * 3 + 2] * v[2])
const xyz = (w: number[]) => [w[0] / w[1], 1, (1 - w[0] - w[1]) / w[1]]
const BR: M3 = [0.8951, 0.2664, -0.1614, -0.7502, 1.7135, 0.0367, 0.0389, -0.0685, 1.0296]
function toXyz(id: string): M3 {
  const [, p, w] = GAMUTS[id] || GAMUTS['709']
  const m: M3 = [p[0], p[2], p[4], p[1], p[3], p[5], 1 - p[0] - p[1], 1 - p[2] - p[3], 1 - p[4] - p[5]], s = app(inv(m), xyz(w))
  const rgb = m.map((v, i) => v * s[i % 3])
  if (w === D65) return rgb
  const a = app(BR, xyz(w)), b = app(BR, xyz(D65))
  return mul(mul(mul(inv(BR), [b[0] / a[0], 0, 0, 0, b[1] / a[1], 0, 0, 0, b[2] / a[2]]), BR), rgb)
}
/** Row-major matrix from one gamut to another. */
export const gamutMatrix = (from: string, to: string): number[] => mul(inv(toXyz(to)), toXyz(from))
export const xyMatrix = () => toXyz('709')
export const gammaIx = (id: string) => Math.max(0, GAMMAS.findIndex((g) => g[0] === id))

const l10 = 'const float L10=.4342944819;float lg(float x){return log(max(x,1e-10))*L10;}float p10(float x){return pow(10.,x);}'
/** GLSL: tolin(v, gamma) and fromlin(x, gamma) for one channel; the numbers are the index in GAMMAS. 1.0 is a white sheet of paper. */
export const CST_GLSL = `${l10}
float tolin(float v,int g){
 if(g==0)return v;if(g==1)return sign(v)*pow(abs(v),2.4);if(g==2)return sign(v)*pow(abs(v),2.2);if(g==3)return sign(v)*pow(abs(v),2.6);
 if(g==4)return v<=.04045?v/12.92:pow((v+.055)/1.055,2.4);if(g==5)return v<.081?v/4.5:pow((v+.099)/1.099,1./.45);
 if(g==6)return v>=.1673609?p10((v*1023.-420.)/261.5)*.19-.01:(v*1023.-95.)*.01125/76.2102946929;
 if(g==7)return v<.181?(v-.125)/5.6:p10((v-.598206)/.241514)-.00873;
 if(g==8)return v>.1496582?(p10((v-.385537)/.24719)-.052272)/5.555556:(v-.092809)/5.367655;
 if(g==9){float a=2231.8263,b=.9071359,c=.0928641;return v>=0.?(exp2(14.*(v-c)/b+6.)-64.)/a:v*.1135972-.0180570;}
 if(g==10)return .9*(v<.092864125?-(p10((.092864125-v)/.24136077)-1.)/87.099375:(p10((v-.092864125)/.24136077)-1.)/87.099375);
 if(g==11)return .9*(v<.097465473?-(p10((.12783901-v)/.36726845)-1.)/14.98325:v<=.15277891?(v-.12512219)/1.9754798:(p10((v-.12240537)/.36726845)-1.)/14.98325);
 if(g==12)return v<0.?v/15.1927-.01:(p10(v/.224282)-1.)/155.975327-.01;
 if(g==13)return v<.13388378?(v-.09246575)/8.28360593:exp((v-.53001334)/.08692876)-.00549407;
 if(g==14)return v<=.14?(v-.0929)/6.025:(p10(3.89616*v-2.27752)-.0108)/.9892;
 if(g==15)return v<.4418377?pow(max(v,0.)*1.5738462,3.)-.0075:exp((v*1023.-619.)/150.);
 if(g==16)return v>=.1005378?(p10((v-.790453)/.344676)-.009468)/.555556:(v-.092864)/8.735631;
 if(g==17)return v>=.1006867?(p10((v-.384316)/.245281)-.064829)/5.555556:(v-.092864)/8.799461;
 if(g==18)return v>.1552511?exp2(v*17.52-9.72):(v-.0729055342)/10.5402377;
 if(g==19)return 3.7743*(v<=.5?v*v/3.:(exp((v-.55991073)/.17883277)+.28466892)/12.);
 float q=pow(max(v,0.),1./78.84375);return 49.2611*pow(max(q-.8359375,0.)/(18.8515625-18.6875*q),1./.1593017578);}
float fromlin(float x,int g){
 if(g==0)return x;if(g==1)return sign(x)*pow(abs(x),1./2.4);if(g==2)return sign(x)*pow(abs(x),1./2.2);if(g==3)return sign(x)*pow(abs(x),1./2.6);
 if(g==4)return x<=.0031308?x*12.92:1.055*pow(x,1./2.4)-.055;if(g==5)return x<.018?x*4.5:1.099*pow(x,.45)-.099;
 if(g==6)return x>=.01125?(420.+lg((x+.01)/.19)*261.5)/1023.:(x*76.2102946929/.01125+95.)/1023.;
 if(g==7)return x<.01?5.6*x+.125:.241514*lg(x+.00873)+.598206;
 if(g==8)return x>.010591?.24719*lg(5.555556*x+.052272)+.385537:5.367655*x+.092809;
 if(g==9){float a=2231.8263,b=.9071359,c=.0928641;return x>=-.0180570?(log2(a*x+64.)-6.)/14.*b+c:(x+.0180570)/.1135972;}
 if(g==10){x/=.9;return x<0.?-.24136077*lg(1.-87.099375*x)+.092864125:.24136077*lg(87.099375*x+1.)+.092864125;}
 if(g==11){x/=.9;return x<-.014?-.36726845*lg(1.-14.98325*x)+.12783901:x<=.014?1.9754798*x+.12512219:.36726845*lg(14.98325*x+1.)+.12240537;}
 if(g==12){x+=.01;return x<0.?x*15.1927:.224282*lg(x*155.975327+1.);}
 if(g==13)return x<.005?8.28360593*x+.09246575:.08692876*log(x+.00549407)+.53001334;
 if(g==14)return x<=.0078?6.025*x+.0929:lg(x*.9892+.0108)*.256663+.584555;
 if(g==15)return x<.328?.6353861*pow(max(x+.0075,0.),1./3.):(150.*log(x)+619.)/1023.;
 if(g==16)return x>=.00089?.344676*lg(.555556*x+.009468)+.790453:8.735631*x+.092864;
 if(g==17)return x>=.000889?.245281*lg(5.555556*x+.064829)+.384316:8.799461*x+.092864;
 if(g==18)return x<=.0078125?10.5402377*x+.0729055342:(log2(x)+9.72)/17.52;
 if(g==19){x=max(x,0.)/3.7743;return x<=1./12.?sqrt(3.*x):.17883277*log(12.*x-.28466892)+.55991073;}
 float y=pow(max(x,0.)/49.2611,.1593017578);return pow((.8359375+18.8515625*y)/(1.+18.6875*y),78.84375);}
uniform mat3 u_m;
vec3 tone(vec3 c){if(p_tm<.5)return c;float m=max(max(c.r,c.g),c.b);if(m<=0.)return c;float y=p_tm<1.5?(m<.6?m:.6+.4*(1.-exp(-(m-.6)/.4*.55)))*1.:clamp((m*(2.51*m+.03))/(m*(2.43*m+.59)+.14),0.,1.);vec3 q=c*y/m;float d=smoothstep(.75,1.,y)*.6;return mix(q,vec3(y),d*sat1((m-1.)*.35));}
vec4 fx(vec2 uv){vec4 a=A(uv);vec3 c=un(a);int i=int(p_it),j=int(p_ot);c=vec3(tolin(c.r,i),tolin(c.g,i),tolin(c.b,i))*exp2(p_ex);c=u_m*c;
 if(p_gc>0.){float m=max(max(c.r,c.g),c.b);if(m>0.){vec3 d=(m-c)/m;vec3 k=max(d-.8,0.);d=mix(d,min(d,.8)+k/(1.+k*5.),p_gc);c=m-d*m;}}
 c=tone(c);return pm(clamp(vec3(fromlin(c.r,j),fromlin(c.g,j),fromlin(c.b,j)),0.,j==0?64.:1.),a.a);}`
