// Builds the picture engine for the PC's export page (fulato_studio/gfx.js, gfx3d.js) and the list of its tools (fulato_studio/gfx.json),
// so the server checks a project against the same list the editor uses.
// The same for the mixer: fulato_studio/mix.cjs mixes the sound of an export, fulato_studio/sound.json lists its effects.
import { build } from 'vite'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), out = path.resolve(app, '..', 'fulato_studio'), tmp = path.join(app, 'node_modules', '.gfx')
const one = (entry, name, format, dir) => build({ root: app, configFile: false, logLevel: 'error', publicDir: false,
  build: { lib: { entry: path.join(app, 'src/gfx', entry), formats: [format], name: 'FulatoGfx', fileName: () => name }, outDir: dir, emptyOutDir: false, target: 'es2022' } })
await one('export.ts', 'gfx.js', 'iife', out)
if (fs.existsSync(path.join(app, 'src/gfx/scene3d.ts'))) await one('scene3d.export.ts', 'gfx3d.js', 'iife', out)
// designed text: one engine for the preview and the export page
await build({ root: app, configFile: false, logLevel: 'error', publicDir: false,
  build: { lib: { entry: path.join(app, 'src/textkit/export.ts'), formats: ['iife'], name: 'FulatoText', fileName: () => 'textdesign.js' }, outDir: out, emptyOutDir: false, target: 'es2022' } })
await one('nodes.ts', 'nodes.mjs', 'es', tmp)
const { KINDS, BLENDS } = await import(pathToFileURL(path.join(tmp, 'nodes.mjs')).href + '?' + Date.now())
const kinds = Object.fromEntries(KINDS.map((k) => [k.id, { ins: k.ins ?? 1, name: k.name, p: Object.fromEntries(k.p.map((q) => [q.k, { t: q.t, d: q.d, ...(q.min !== undefined ? { lo: q.min, hi: q.max } : {}), ...(q.n ? { n: q.n } : {}), ...(q.free ? { free: true } : {}), ...(q.o ? { o: q.o.map((o) => o[0]) } : {}) }])) }]))
fs.writeFileSync(path.join(out, 'gfx.json'), JSON.stringify({ blends: BLENDS.map((b) => b[0]), kinds }) + '\n')
// the same list in words, for the AI apps that Fulato Studio connects (fulato_studio/ai_more.py)
const help = Object.fromEntries(KINDS.map((k) => [k.id, { name: k.name, cat: k.cat, desc: k.desc, words: k.words || '', p: Object.fromEntries(k.p.filter((q) => !q.hide).map((q) => [q.k, q.l])) }]))
fs.writeFileSync(path.join(out, 'gfx_help.json'), JSON.stringify(help) + '\n')
// ── sound ──
await build({ root: app, configFile: false, logLevel: 'error', publicDir: false, build: { ssr: path.join(app, 'src/sound/render.ts'), outDir: out, emptyOutDir: false, target: 'node20', minify: true, rollupOptions: { output: { format: 'cjs', entryFileNames: 'mix.cjs' } } } })
await build({ root: app, configFile: false, logLevel: 'error', publicDir: false, build: { lib: { entry: path.join(app, 'src/sound/types.ts'), formats: ['es'], fileName: () => 'sound.mjs' }, outDir: tmp, emptyOutDir: false, target: 'es2022' } })
const { FX } = await import(pathToFileURL(path.join(tmp, 'sound.mjs')).href + '?' + Date.now())
fs.writeFileSync(path.join(out, 'sound.json'), JSON.stringify(Object.fromEntries(FX.map((f) => [f.k, Object.fromEntries(f.p.map((q) => [q.k, [q.min, q.max, q.d]]))]))) + '\n')
// ── line ends ──
// Git keeps these files with \n. A build on Windows must leave them just as they are in Git, or `git pull` and updates stop at them.
for (const f of ['gfx.js', 'gfx3d.js', 'textdesign.js', 'mix.cjs', 'gfx.json', 'gfx_help.json', 'sound.json']) {
  const p = path.join(out, f), s = fs.readFileSync(p, 'utf8'), n = s.replace(/\r\n/g, '\n')
  if (n !== s) fs.writeFileSync(p, n)
}
