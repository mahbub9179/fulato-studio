// The export page's side of designed text (built to fulato_studio/textdesign.js): studio.py writes FulatoText.add(...) per text.
import { mount, type Spec } from './engine'
/** A text that can't be drawn becomes plain words: one text must never stop the rest of the film. */
export function safe(host: HTMLElement, spec: Spec): (t: number) => void {
  const plain = () => { host.textContent = spec.text; host.style.cssText = `font:800 ${spec.size}px sans-serif;color:${spec.color || '#fff'};text-align:center;max-width:${spec.max}px;text-shadow:0 .04em .12em #000` }
  try {
    const draw = mount(host, spec)
    return (t) => { try { draw(t) } catch (e) { console.warn('text design', e); plain() } }
  } catch (e) { console.warn('text design', e); plain(); return () => {} }
}
/** Follows the page's own timeline: setting t draws, so a jump to any moment is right too. */
export function add(tl: any, id: string, spec: Spec, start: number) {
  const draw = safe(document.getElementById(id)!, spec), at = { get t() { return 0 }, set t(v: number) { draw(v) } }
  const clock = { v: 0 }
  Object.defineProperty(clock, 'v', { get: () => (clock as any)._ || 0, set: (v) => { (clock as any)._ = v; at.t = v } })
  tl.fromTo(clock, { v: 0 }, { v: spec.dur, duration: spec.dur, ease: 'none', immediateRender: false }, start)
}
export { mount }
