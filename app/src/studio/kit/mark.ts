/** Copying inside the editor also leaves a mark on the system clipboard, so that the last thing copied anywhere is what gets pasted. */
export const MARK = 'fulato-items:'
export const isMine = (s: string) => s.startsWith(MARK)
/** false when the browser did not let the mark be written: then the editor's own copy wins. */
export const copied = { marked: true }
export function markCopy() { copied.marked = false; try { void navigator.clipboard?.writeText(MARK + Date.now()).then(() => { copied.marked = true }).catch(() => { /* not allowed */ }) } catch { /* no clipboard here */ } }
