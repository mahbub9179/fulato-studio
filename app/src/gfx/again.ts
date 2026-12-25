/** How often the graphics card may be asked again after it was lost: a few times at once, then with a pause. */
export class Again {
  private at: number[] = []
  constructor(private most = 3, private pause = 20000) {}
  may(now = performance.now()) { this.at = this.at.filter((x) => now - x < this.pause); if (this.at.length >= this.most) return false; this.at.push(now); return true }
}
