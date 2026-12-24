/** Two fingers: pinch to zoom and move the timeline, the viewer, the node graph and the EQ. */
export function touchZoom(zoomBy: (k: number) => void, stage: () => HTMLElement | null, scale: (k: number, start: boolean) => void) {
  let was = 0, mx = 0, my = 0, on: { k: 'tl' | 'pic' | 'wheel'; el: HTMLElement } | null = null
  const two = (e: TouchEvent) => { const [a, b] = [e.touches[0], e.touches[1]]; return { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 } }
  const start = (e: TouchEvent) => {
    if (e.touches.length !== 2) { on = null; return }
    const el = e.target as HTMLElement, tl = el.closest?.<HTMLElement>('[data-tl-scroll]'), g = el.closest?.<HTMLElement>('.ng-view, .cw-eq svg'), box = stage()
    on = tl ? { k: 'tl', el: tl } : g ? { k: 'wheel', el: g } : box?.contains(el) && el.closest('[data-stage]') ? { k: 'pic', el: el.closest<HTMLElement>('[data-stage]')! } : null
    if (!on) return
    const q = two(e); was = q.d; mx = q.x; my = q.y; if (on.k === 'pic') scale(1, true); e.preventDefault(); e.stopPropagation()
    // the finger that came first may already hold a clip: it lets go
    document.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true })); window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
  }
  const move = (e: TouchEvent) => {
    if (!on || e.touches.length !== 2) return
    e.preventDefault(); e.stopPropagation(); const q = two(e), k = q.d / Math.max(1, was)
    if (on.k === 'pic') { scale(k, false); on.el.scrollLeft -= q.x - mx; on.el.scrollTop -= q.y - my }
    else if (on.k === 'tl') { if (Math.abs(k - 1) > 0.01) { zoomBy(k); was = q.d } on.el.scrollLeft -= q.x - mx; on.el.scrollTop -= q.y - my }
    else { on.el.dispatchEvent(new WheelEvent('wheel', { deltaY: -Math.log(k) / 0.0014, clientX: q.x, clientY: q.y, bubbles: true, cancelable: true })); was = q.d }
    mx = q.x; my = q.y
  }
  const end = (e: TouchEvent) => { if (e.touches.length < 2) on = null }
  const o = { capture: true, passive: false }
  addEventListener('touchstart', start, o); addEventListener('touchmove', move, o); addEventListener('touchend', end, true); addEventListener('touchcancel', end, true)
  return () => { removeEventListener('touchstart', start, o); removeEventListener('touchmove', move, o); removeEventListener('touchend', end, true); removeEventListener('touchcancel', end, true) }
}
