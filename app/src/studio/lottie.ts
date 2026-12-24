
/** Reads a drawn animation (Lottie .json or .lottie) and gives its frames as see-through PNG pictures, one after another. */
export async function lottieFrames(file: Blob, name: string, step: (pct: number) => void): Promise<{ data: Blob; fps: number }> {
  let text: string
  if (/\.lottie$/i.test(name)) {
    const { unzipSync, strFromU8 } = await import('three/examples/jsm/libs/fflate.module.js'), z = unzipSync(new Uint8Array(await file.arrayBuffer()))
    const k = Object.keys(z).find((x) => /^(animations|a)\/.+\.json$/i.test(x)); if (!k) throw new Error('There is no animation in this file.'); text = strFromU8(z[k])
  } else text = await file.text()
  let d: any; try { d = JSON.parse(text) } catch { throw new Error('This file is not a Lottie animation.') }
  if (!Array.isArray(d?.layers) || !(d.w > 0) || !(d.op > d.ip)) throw new Error('This file is not a Lottie animation.')
  // text in expressions could run code: animations from the internet play without them
  const clean = (o: any): void => { if (Array.isArray(o)) o.forEach(clean); else if (o && typeof o === 'object') { if (typeof o.x === 'string') delete o.x; Object.values(o).forEach(clean) } }; clean(d)
  const outside = (d.assets || []).find((a: any) => a.p && !a.layers && !String(a.p).startsWith('data:')); if (outside) throw new Error('This animation needs picture files that are not inside it. Export it again with its pictures embedded.')
  // @ts-ignore the package has no types for this file
  const L = (await import('../../node_modules/three-stdlib/libs/lottie.js')).default
  const fr = Math.min(60, Math.max(1, d.fr || 30)), secs = Math.min(60, (d.op - d.ip) / (d.fr || 30)), fps = fr > 31 ? 30 : fr, n = Math.max(2, Math.round(secs * fps)), k = Math.min(3, Math.max(1, 1080 / Math.max(d.w, d.h))), W = Math.round((d.w * k) / 2) * 2, H = Math.round((d.h * k) / 2) * 2
  const box = document.createElement('div'); box.style.cssText = `position:fixed;left:-99999px;top:0;width:${W}px;height:${H}px`; document.body.appendChild(box)
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; box.appendChild(cv)
  const an = L.loadAnimation({ renderer: 'canvas', loop: false, autoplay: false, animationData: d, rendererSettings: { context: cv.getContext('2d'), clearCanvas: true, preserveAspectRatio: 'xMidYMid meet' } })
  try {
    await new Promise<void>((ok, no) => { if (an.isLoaded) return ok(); an.addEventListener('DOMLoaded', () => ok()); an.addEventListener('data_failed', () => no(new Error('This animation could not be read.'))); setTimeout(ok, 4000) })
    const parts: Blob[] = []
    for (let i = 0; i < n; i++) {
      an.goToAndStop((i / fps) * (d.fr || 30), true)
      parts.push(await new Promise<Blob>((ok, no) => cv.toBlob((b) => (b ? ok(b) : no(new Error('This animation could not be drawn.'))), 'image/png')))
      if (i % 5 === 0) step(i / n)
    }
    return { data: new Blob(parts), fps }
  } finally { an.destroy(); box.remove() }
}
