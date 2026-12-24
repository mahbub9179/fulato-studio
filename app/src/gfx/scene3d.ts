/** The "3D scene" node: real 3D with lights, shadows, materials, 3D text and 3D models, drawn by three.js into a see-through picture. */
import { camAt } from './cam'
import * as T from 'three'
import type { Env } from './engine'
import { drawText } from './draw2d'

export type Obj3 = {
  id: string; t: 'plane' | 'box' | 'ball' | 'tube' | 'cone' | 'ring' | 'text' | 'model'; name?: string; off?: boolean
  x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number; s?: number; sx?: number; sy?: number; sz?: number
  /** what covers it: input picture 1 or 2, or a color */ m?: 'pic' | 'pic2' | 'col'; c?: string
  ro?: number; me?: number; em?: number; op?: number
  /** turns by itself, degrees a second */ sp?: number
  tx?: string; dp?: number; file?: string; ext?: string; n?: number; gap?: number
}
type Held = { scene: T.Scene; cam: T.PerspectiveCamera; sun: T.DirectionalLight; room: T.HemisphereLight; tex: (T.CanvasTexture | null)[]; objs: Map<string, { g: T.Group; key: string }> }
let R: T.WebGLRenderer | null = null, envMap: T.Texture | null = null
const held = new Map<string, Held>(), models = new Map<string, T.Object3D | 'busy' | 'bad'>(), waiting = new Set<Promise<unknown>>()
let onReady = () => {}
export const whenLoaded = (f: () => void) => { onReady = f }
/** Everything still being loaded (the export waits for this before the first picture). */
export const settled = async () => { while (waiting.size) await Promise.all([...waiting]) }
let fileUrl = (id: string, _ext: string) => id
export const setFiles = (f: typeof fileUrl) => { fileUrl = f }

function room() {
  const s = new T.Scene(), b = (c: number, x: number, y: number, z: number, w: number, h: number, d: number, e = 0) => { const m = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: e, side: T.DoubleSide })); m.position.set(x, y, z); s.add(m) }
  b(0x77787c, 0, 0, 0, 20, 12, 20); b(0xffffff, 0, 5.8, 0, 8, 0.1, 5, 9); b(0xffffff, -9.8, 1, 2, 0.1, 5, 6, 5); b(0xbfd4ff, 9.8, 2, -3, 0.1, 3, 5, 4); s.add(new T.PointLight(0xffffff, 60)); return s
}
async function load(id: string, ext: string) {
  const buf = await (await fetch(fileUrl(id, ext))).arrayBuffer(), text = () => new TextDecoder().decode(buf)
  let o: T.Object3D
  if (ext === 'fbx') o = new (await import('three/examples/jsm/loaders/FBXLoader.js')).FBXLoader().parse(buf, '')
  else if (ext === 'obj') o = new (await import('three/examples/jsm/loaders/OBJLoader.js')).OBJLoader().parse(text())
  else if (ext === 'stl') o = new T.Mesh(new (await import('three/examples/jsm/loaders/STLLoader.js')).STLLoader().parse(buf))
  else if (ext === 'ply') { const g = new (await import('three/examples/jsm/loaders/PLYLoader.js')).PLYLoader().parse(buf); g.computeVertexNormals(); o = new T.Mesh(g, new T.MeshStandardMaterial({ vertexColors: g.hasAttribute('color'), roughness: 0.6 })) }
  else if (ext === 'usdz' || ext === 'usda' || ext === 'usdc' || ext === 'usd') o = new (await import('three/examples/jsm/loaders/USDLoader.js')).USDLoader().parse(ext === 'usda' ? text() : buf) as unknown as T.Object3D
  else o = (await new (await import('three/examples/jsm/loaders/GLTFLoader.js')).GLTFLoader().parseAsync(buf, '')).scene
  // any model arrives centred and about one unit tall
  const bx = new T.Box3().setFromObject(o), sz = bx.getSize(new T.Vector3()), c = bx.getCenter(new T.Vector3()), k = 1 / Math.max(1e-6, sz.x, sz.y, sz.z), g = new T.Group()
  o.position.sub(c); const q = new T.Group(); q.add(o); q.scale.setScalar(k); g.add(q); g.traverse((x) => { if (x instanceof T.Mesh) { x.castShadow = x.receiveShadow = true } }); return g
}
const mat = (o: Obj3, tex: (T.Texture | null)[]) => {
  const map = o.m === 'pic2' ? tex[1] : o.m === 'col' ? null : tex[0], em = o.em || 0
  return new T.MeshStandardMaterial({ map, color: map ? 0xffffff : new T.Color(o.c || '#7a81ff'), roughness: o.ro ?? 0.55, metalness: o.me ?? 0, transparent: (o.op ?? 1) < 1 || !!map, opacity: o.op ?? 1, side: T.DoubleSide, alphaTest: map ? 0.01 : 0,
    ...(em ? { emissive: map ? 0xffffff : new T.Color(o.c || '#7a81ff'), emissiveMap: map, emissiveIntensity: em } : {}) })
}
function build(o: Obj3, tex: (T.Texture | null)[], ar: number): T.Group {
  const g = new T.Group()
  if (o.t === 'model') {
    if (!o.file) return g
    const k = o.file, m = models.get(k)
    if (!m) { models.set(k, 'busy'); const w = load(k, o.ext || 'glb').then((x) => { models.set(k, x) }).catch((e) => { console.warn('3D model:', e); models.set(k, 'bad') }).finally(() => { waiting.delete(w); onReady() }); waiting.add(w) }
    else if (typeof m !== 'string') { const c = m.clone(true); if (o.m === 'col' || o.m === 'pic' || o.m === 'pic2') { const q = mat(o, tex); c.traverse((x) => { if (x instanceof T.Mesh) x.material = q }) } g.add(c) }
    return g
  }
  if (o.t === 'text') {
    // any script, thick letters: the drawn text stacked in many thin layers
    const H = 256, lines = String(o.tx || 'Text').split('\n'), W = Math.min(4096, Math.max(256, Math.round(H * 0.72 * Math.max(...lines.map((l) => [...l].length)) + 120))), HH = H * lines.length
    const src = drawText('3d' + o.id, { tx: o.tx || 'Text', fn: 'bold', s: 0.62 / lines.length, c: [0.5, 0.5], col: '#ffffff', c2: '#ffffff', w: 800, ls: 0, lh: 1.15, al: 'center', arc: 0, ow: 0, oc: '#000000', ex: 0, ea: 0, ec: '#000000', wr: 1, r: 0 }, W, HH)
    const cp = document.createElement('canvas'); cp.width = W; cp.height = HH; cp.getContext('2d')!.drawImage(src, 0, 0)
    const map = new T.CanvasTexture(cp); map.colorSpace = T.SRGBColorSpace; map.anisotropy = 8
    const col = new T.Color(o.c || '#ffffff'), dp = o.dp ?? 0.15, n = dp > 0 ? 28 : 1, geo = new T.PlaneGeometry(W / H, lines.length)
    const front = new T.MeshStandardMaterial({ map, color: col, roughness: o.ro ?? 0.4, metalness: o.me ?? 0.1, alphaTest: 0.5, side: T.DoubleSide, emissive: col, emissiveIntensity: o.em || 0, transparent: (o.op ?? 1) < 1, opacity: o.op ?? 1 }), side = front.clone(); side.color = col.clone().multiplyScalar(0.45); side.emissiveIntensity = (o.em || 0) * 0.4
    for (let i = 0; i < n; i++) { const m = new T.Mesh(geo, i === n - 1 || i === 0 ? front : side); m.position.z = n > 1 ? (i / (n - 1) - 0.5) * dp : 0; m.castShadow = i === 0 || i === n - 1; g.add(m) }
    return g
  }
  const geo = o.t === 'box' ? new T.BoxGeometry(1, 1, 1) : o.t === 'ball' ? new T.SphereGeometry(0.5, 64, 40) : o.t === 'tube' ? new T.CylinderGeometry(0.5, 0.5, 1, 64) : o.t === 'cone' ? new T.ConeGeometry(0.5, 1, 64) : o.t === 'ring' ? new T.TorusGeometry(0.4, 0.13, 32, 96) : new T.PlaneGeometry(ar * 2, 2)
  const m = mat(o, tex), n = Math.max(1, Math.min(60, Math.round(o.n || 1)))
  for (let i = 0; i < n; i++) { const q = new T.Mesh(geo, m); q.castShadow = q.receiveShadow = true; q.position.x = (i - (n - 1) / 2) * (o.gap ?? 1.2); g.add(q) }
  return g
}
const DEF: Obj3[] = [{ id: 'a', t: 'plane', m: 'pic', ro: 0.9 }]
const rad = (d = 0) => (d * Math.PI) / 180

export const drawScene: NonNullable<Env['scene']> = (_e, n, p, pics, w, h, env) => {
  if (!R) {
    R = new T.WebGLRenderer({ antialias: true, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true }); R.setPixelRatio(1); R.setClearColor(0, 0); R.shadowMap.enabled = true; R.shadowMap.type = T.PCFShadowMap; R.toneMapping = T.NoToneMapping
    const pm = new T.PMREMGenerator(R); envMap = pm.fromScene(room(), 0.04).texture; pm.dispose()
  }
  let H = held.get(n.id)
  if (!H) {
    const scene = new T.Scene(), sun = new T.DirectionalLight(0xffffff, 1), rm = new T.HemisphereLight(0xffffff, 0x404040, 1)
    sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.02; Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 0.1, far: 60 })
    scene.add(sun, sun.target, rm); H = { scene, cam: new T.PerspectiveCamera(), sun, room: rm, tex: [null, null], objs: new Map() }; held.set(n.id, H)
    if (held.size > 8) held.delete(held.keys().next().value!)
  }
  if (R.domElement.width !== w || R.domElement.height !== h) R.setSize(w, h, false)
  for (let i = 0; i < 2; i++) {
    const c = pics[i]; let x = H.tex[i]
    if (c && (!x || x.image !== c || (x as any).__w !== c.width || (x as any).__h !== c.height)) { x?.dispose(); x = new T.CanvasTexture(c); x.colorSpace = T.SRGBColorSpace; (x as any).__w = c.width; (x as any).__h = c.height; x.generateMipmaps = false; x.minFilter = T.LinearFilter; H.tex[i] = x; H.objs.forEach((o) => { o.key = '' }) }
    if (c && x) x.needsUpdate = true
  }
  const list: Obj3[] = Array.isArray(p.ob) && p.ob.length ? p.ob : DEF, ar = w / h, seen = new Set<string>()
  for (const o of list) {
    if (o.off) continue
    seen.add(o.id)
    const mdl = o.t === 'model' && o.file ? typeof models.get(o.file) : '', key = JSON.stringify([o.t, o.m, o.c, o.ro, o.me, o.em, o.op, o.tx, o.dp, o.file, o.n, o.gap, mdl, ar.toFixed(3)]), old = H.objs.get(o.id)
    let g = old?.g
    if (!old || old.key !== key) { if (old) { H.scene.remove(old.g); old.g.traverse((x) => { if (x instanceof T.Mesh && o.t !== 'model') { x.geometry.dispose() } }) } g = build(o, H.tex, ar); H.scene.add(g); H.objs.set(o.id, { g, key }) }
    g!.position.set(o.x || 0, o.y || 0, o.z || 0); g!.rotation.set(rad(o.rx), rad((o.ry || 0) + (o.sp || 0) * (env.t + (env.gone || 0))), rad(o.rz)); const s = o.s ?? 1; g!.scale.set(s * (o.sx ?? 1), s * (o.sy ?? 1), s * (o.sz ?? 1))
  }
  H.objs.forEach((o, id) => { if (!seen.has(id)) { H!.scene.remove(o.g); H!.objs.delete(id) } })
  // camera: a place, a point it looks at, and an orbit around that point
  const at = new T.Vector3(p.tx, p.ty, p.tz), v = new T.Vector3(p.cx, p.cy, p.cz).sub(at), sp = new T.Spherical().setFromVector3(v); sp.theta += rad(p.orb); sp.phi = Math.min(Math.PI - 0.01, Math.max(0.01, sp.phi - rad(p.orv)))
  H.cam.position.setFromSpherical(sp).add(at); H.cam.fov = p.fov; H.cam.aspect = ar; H.cam.near = 0.05; H.cam.far = 300; H.cam.lookAt(at)
  const tr = camAt(p.cam, env.t); if (tr) { H.cam.position.set(...tr.p); H.cam.quaternion.set(...tr.q) }
  H.cam.updateProjectionMatrix()
  const hx = (c: any) => (Array.isArray(c) ? new T.Color().setRGB(c[0], c[1], c[2], T.SRGBColorSpace) : new T.Color(c))
  H.sun.position.set(p.lx, p.ly, p.lz); H.sun.color = hx(p.lc); H.sun.intensity = p.li * 1.6; H.room.color = hx(p.ac); H.room.intensity = p.am * 1.6; H.scene.environment = envMap; H.scene.environmentIntensity = p.am * 0.8
  R.render(H.scene, H.cam)
  return R.domElement
}
