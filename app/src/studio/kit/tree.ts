/** Every state of the film since it was opened, as a tree: going back and changing something else starts a branch, and the old way stays. */
import type { Project } from '../../Editor'

export type Node = { id: number; p: Project; up: number; kids: number[]; /** the child that Redo goes to */ next: number; at: number }
const SKIP = new Set(['dlv', 'export', 'rq', 'updated', 'saved'])  // these change without a step of the edit
const same = (a: any, b: any) => a === b || [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => SKIP.has(k) || a[k] === b[k])
export class Tree {
  n = new Map<number, Node>(); cur = 0; private seq = 0
  private put(p: Project, up: number) { const id = ++this.seq; this.n.set(id, { id, p, up, kids: [], next: 0, at: Date.now() }); const u = this.n.get(up); if (u) { u.kids.push(id); u.next = id } this.cur = id; this.trim(); return id }
  /** One step of the edit: `prev` became `next`. */
  add(prev: Project | null, next: Project) {
    if (!this.n.size) { if (!prev) return void this.put(next, 0); this.put(prev, 0) }
    else if (prev && !same(this.n.get(this.cur)!.p, prev) && !this.at(prev)) this.put(prev, this.cur)  // it was changed by something that made no step
    this.put(next, this.cur)
  }
  /** Undo or Redo went to this state. */
  at(p: Project): boolean {
    const me = this.cur, l = [...this.way(this.n.get(me)?.up || 0).reverse(), ...this.ahead(), ...this.n.values()], hit = l.find((x) => x.id !== me && same(x.p, p)); if (!hit) return false
    this.cur = hit.id; const w = this.way(me); w.forEach((x, i) => { if (w[i + 1]) x.next = w[i + 1].id }); return true
  }
  /** The states from the beginning to this one. */
  way(id = this.cur): Node[] { const l: Node[] = []; for (let x = this.n.get(id); x; x = this.n.get(x.up)) l.unshift(x); return l }
  ahead(id = this.cur): Node[] { const l: Node[] = []; for (let x = this.n.get(this.n.get(id)?.next || 0); x; x = this.n.get(x.next)) l.push(x); return l }
  /** Goes to any state: what Undo and Redo then walk through. */
  to(id: number): { p: Project; past: Project[]; future: Project[] } | null {
    if (!this.n.has(id)) return null; this.cur = id; const w = this.way(); w.forEach((x, i) => { if (w[i + 1]) x.next = w[i + 1].id })
    return { p: w[w.length - 1].p, past: w.slice(0, -1).map((x) => x.p).slice(-100), future: this.ahead().map((x) => x.p).reverse() }
  }
  /** Several steps become one: the state `n` steps ago is directly before the present one. */
  fold(n: number) {
    const w = this.way(), me = w[w.length - 1], to = w[w.length - 1 - n]; if (n < 2 || !to) return
    for (const x of w.slice(-n, -1)) if (x.kids.length < 2) this.n.delete(x.id)
    to.kids = [...to.kids.filter((k) => this.n.has(k)), me.id]; to.next = me.id; me.up = to.id
  }
  private trim() {
    if (this.n.size <= 500) return; const keep = new Set(this.way().map((x) => x.id))
    const old = [...this.n.values()].find((x) => !x.kids.length && !keep.has(x.id)) || null
    if (old) { const u = this.n.get(old.up); if (u) { u.kids = u.kids.filter((k) => k !== old.id); if (u.next === old.id) u.next = u.kids[u.kids.length - 1] || 0 } this.n.delete(old.id); return }
    const first = this.way()[0], nx = this.n.get(first.next); if (nx && first.kids.length === 1) { nx.up = 0; this.n.delete(first.id) }
  }
  get branches() { return [...this.n.values()].filter((x) => x.kids.length > 1).reduce((a, x) => a + x.kids.length - 1, 0) }
}
/** The rows of the drawing, oldest first, each with the line (0 = the way of now) it stands on. */
export function rows(t: Tree): { x: Node; lane: number; from: number }[] {
  const main = new Set([...t.way(), ...t.ahead()].map((x) => x.id)), lane = new Map<number, number>(); let wide = 0
  return [...t.n.values()].sort((a, b) => a.id - b.id).map((x) => {
    const u = t.n.get(x.up), ul = u ? lane.get(u.id) ?? 0 : 0
    const l = main.has(x.id) ? 0 : u && !main.has(u.id) && u.kids[0] === x.id ? ul : ++wide
    lane.set(x.id, l); return { x, lane: l, from: u ? ul : -1 }
  })
}
