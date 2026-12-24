// Turns a scene's scene.tsx into scene.js: node scene_build.mjs <scene folder> <folder with esbuild> <folder with react>.
// It takes files of the scene and the few packages below, and nothing else from this computer.
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
const [, , scene, tools, packs] = process.argv, here = path.dirname(fileURLToPath(import.meta.url)), dir = fs.realpathSync(scene)
const { build } = createRequire(path.join(tools, 'x.js'))('esbuild')
const OPEN = /^(react|react-dom|react\/jsx-runtime|react-dom\/client|three|three\/(addons|examples\/jsm)\/[\w/.-]+)$/
const only = { name: 'only', setup(b) {
  b.onResolve({ filter: /.*/ }, (a) => {
    if (a.pluginData === 'in') return
    if (a.path === 'fulato:start') return { path: a.path, namespace: 'start' }
    if (a.path === 'fulato') return { path: path.join(here, 'scene_lib.tsx') }
    if (a.path === 'motion' || a.path === 'gsap') return { path: 'motion', namespace: 'start' }
    const own = a.namespace === 'start' || a.importer.startsWith(dir + path.sep), lib = !own
    if (a.path.startsWith('.') && own) {
      const p = path.resolve(a.resolveDir || dir, a.path), hit = ['', '.tsx', '.ts', '.jsx', '.js', '.json', '/index.tsx', '/index.ts'].map((e) => p + e).find((f) => fs.existsSync(f) && fs.statSync(f).isFile())
      if (!hit) return { errors: [{ text: `There is no file ${a.path} in the scene.` }] }
      const real = fs.realpathSync(hit)
      return real.startsWith(dir + path.sep) ? { path: real } : { errors: [{ text: 'A scene can only use its own files.' }] }
    }
    if (OPEN.test(a.path) || lib) return b.resolve(a.path, { resolveDir: a.importer.startsWith(path.resolve(packs)) || (lib && a.importer && !a.importer.startsWith(here)) ? a.resolveDir : packs, kind: a.kind, pluginData: 'in' })
    return { errors: [{ text: `“${a.path}” can't be used here. There are: fulato, react, react-dom, motion, three and the scene's own files.` }] }
  })
  b.onLoad({ filter: /^fulato:start$/, namespace: 'start' }, () => ({ contents: 'import { show } from "fulato"; import * as S from "./scene.tsx"; const C = S.default; if (!C) throw new Error("scene.tsx needs a component as its default export."); show(C)', resolveDir: dir, loader: 'js' }))
  b.onLoad({ filter: /^motion$/, namespace: 'start' }, () => ({ contents: 'export const motion = window.motion, gsap = window.motion; export default motion', loader: 'js' }))
} }
try {
  const r = await build({ entryPoints: ['fulato:start'], bundle: true, format: 'iife', platform: 'browser', target: 'es2022', jsx: 'automatic', minify: true, legalComments: 'none', charset: 'utf8', define: { 'process.env.NODE_ENV': '"production"' },
    loader: { '.svg': 'text', '.glsl': 'text', '.wgsl': 'text', '.csv': 'text', '.txt': 'text', '.md': 'text' }, plugins: [only], outfile: path.join(dir, 'scene.js'), logLevel: 'silent', tsconfigRaw: '{}' })
  process.stdout.write(JSON.stringify({ ok: true, warnings: r.warnings.length }))
} catch (e) {
  process.stdout.write(JSON.stringify({ ok: false, errors: (e.errors || [{ text: String(e.message || e) }]).slice(0, 8).map((x) => `${x.location ? `${path.basename(x.location.file)} line ${x.location.line}: ` : ''}${x.text}${x.location?.lineText ? ` | ${x.location.lineText.trim().slice(0, 120)}` : ''}`) }))
}
