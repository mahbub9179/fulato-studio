/** The picture of the editor on a real phone: a code to scan, and every change is seen there at once. Only inside the own network. */
import { useEffect, useRef, useState } from 'react'
import { Smartphone } from 'lucide-react'
import { toast } from '../../api'
import { tr } from '../menu/i18n'
import { Btn, Check, Row, Win } from '../menu/Win'
import { kit, oops } from './data'
import { useShare } from './live'
import { useKept } from './store'
import './kit.css'

/** Everything on the viewer (clips, layers, texts) drawn into one picture. */
export function snap(E: any, w: number): string | null {
  const root = E.stageBox?.current?.querySelector('[data-stage]') as HTMLElement | null; if (!root) return null
  const R = root.getBoundingClientRect(); if (R.width < 8) return null
  const cv = document.createElement('canvas'); cv.width = Math.round(Math.min(w, E.p.w)); cv.height = Math.round((cv.width * E.p.h) / E.p.w); const k = cv.width / R.width, g = cv.getContext('2d')!
  g.fillStyle = E.p.bg || '#000'; g.fillRect(0, 0, cv.width, cv.height)
  const seen = (el: Element) => { let o = 1; for (let x: HTMLElement | null = el as HTMLElement; x && x !== root; x = x.parentElement) { const s = getComputedStyle(x); if (s.visibility === 'hidden' || s.display === 'none') return 0; o *= +s.opacity } return o }
  const z = (el: Element) => { let v = 0; for (let x: HTMLElement | null = el as HTMLElement; x && x !== root; x = x.parentElement) if (x.parentElement === root || x.parentElement?.parentElement === root) v = +getComputedStyle(x).zIndex || v; return v }
  const l = [...root.querySelectorAll<HTMLElement>('video,img,canvas,[data-words],[data-adj]')].filter((x) => x.dataset.adj !== undefined || !x.closest('[aria-hidden=true],.op')).map((x, i) => ({ x, i, z: z(x) })).sort((a, b) => a.z - b.z || a.i - b.i)
  /** what turns, sizes and mirrors on the way up do to an element */
  const turn = (el: HTMLElement) => { let m = new DOMMatrix(); for (let x: HTMLElement | null = el; x && x !== root; x = x.parentElement) { const s = getComputedStyle(x).transform; if (s && s !== 'none') { const q = new DOMMatrix(s); m = new DOMMatrix([q.a, q.b, q.c, q.d, 0, 0]).multiply(m) } } return m }
  for (const { x } of l) {
    if (x.dataset.adj !== undefined) { const f = getComputedStyle(x).backdropFilter; if (f && f !== 'none') { const q = document.createElement('canvas'); q.width = cv.width; q.height = cv.height; q.getContext('2d')!.drawImage(cv, 0, 0); g.globalAlpha = 1; g.filter = f; g.drawImage(q, 0, 0); g.filter = 'none' } continue }
    const o = seen(x), r = x.getBoundingClientRect(); if (o < 0.01 || r.width < 1) continue
    const X = (r.left - R.left) * k, Y = (r.top - R.top) * k, W = r.width * k, H = r.height * k, s = getComputedStyle(x); g.globalAlpha = o; g.filter = s.filter === 'none' || s.filter.includes('url') ? 'none' : s.filter
    if (x.dataset.words !== undefined) {  // a text: its lines as the browser broke them
      const fs = parseFloat(s.fontSize) * k; g.font = `${s.fontStyle} ${s.fontWeight} ${fs}px ${s.fontFamily}`; g.textBaseline = 'middle'; g.lineJoin = 'round'
      if (s.backgroundColor !== 'rgba(0, 0, 0, 0)') { g.fillStyle = s.backgroundColor; g.beginPath(); g.roundRect(X, Y, W, H, parseFloat(s.borderTopLeftRadius) * k || 0); g.fill() }
      const walk = document.createTreeWalker(x, NodeFilter.SHOW_TEXT)
      for (let n = walk.nextNode(); n; n = walk.nextNode()) { const t = n.textContent || '', q = document.createRange(), pe = getComputedStyle(n.parentElement!); let from = 0, top = -1e9
        const put = (a: number, b: number) => { const w1 = t.slice(a, b); if (!w1.trim()) return; q.setStart(n!, a); q.setEnd(n!, b); const c = q.getBoundingClientRect(), cx = (c.left - R.left) * k, cy = (c.top + c.height / 2 - R.top) * k; if (pe.backgroundColor !== 'rgba(0, 0, 0, 0)') { g.fillStyle = pe.backgroundColor; g.fillRect(cx - fs * 0.2, cy - fs * 0.62, c.width * k + fs * 0.4, fs * 1.24) } const sw = parseFloat((pe as any).webkitTextStrokeWidth) || 0; if (sw) { g.lineWidth = sw * k * 2; g.strokeStyle = (pe as any).webkitTextStrokeColor; g.strokeText(w1, cx, cy) } g.fillStyle = pe.color; g.fillText(w1, cx, cy) }
        for (let i = 0; i < t.length; i++) { q.setStart(n, i); q.setEnd(n, i + 1); const b = q.getBoundingClientRect(); if (b.width && b.top > top + 4) { if (i > from) put(from, i); from = i; top = b.top } }
        put(from, t.length) }
      continue
    }
    const nw = (x as any).videoWidth || (x as any).naturalWidth || (x as any).width, nh = (x as any).videoHeight || (x as any).naturalHeight || (x as any).height; if (!nw || !nh || ((x as any).readyState !== undefined && x instanceof HTMLVideoElement && x.readyState < 2)) continue
    g.save()
    try {
      const m = turn(x), ow = x.offsetWidth * k, oh = x.offsetHeight * k
      if ((Math.abs(m.b) > 1e-3 || Math.abs(m.c) > 1e-3 || m.a < 0 || m.d < 0) && ow && oh) { g.setTransform(m.a, m.b, m.c, m.d, X + W / 2, Y + H / 2); const f = (s.objectFit === 'cover' ? Math.max : Math.min)(ow / nw, oh / nh); g.beginPath(); g.rect(-ow / 2, -oh / 2, ow, oh); g.clip(); if (s.objectFit === 'cover' || s.objectFit === 'contain') g.drawImage(x as any, (-nw * f) / 2, (-nh * f) / 2, nw * f, nh * f); else g.drawImage(x as any, -ow / 2, -oh / 2, ow, oh); g.restore(); continue }
      if (s.objectFit === 'cover' || s.objectFit === 'contain') { const f = (s.objectFit === 'cover' ? Math.max : Math.min)(W / nw, H / nh), [px, py] = s.objectPosition.split(' ').map((v) => parseFloat(v) / 100); g.beginPath(); g.rect(X, Y, W, H); g.clip(); g.drawImage(x as any, X + (W - nw * f) * (Number.isFinite(px) ? px : 0.5), Y + (H - nh * f) * (Number.isFinite(py) ? py : 0.5), nw * f, nh * f) } else g.drawImage(x as any, X, Y, W, H)
    } catch { /* not ready */ }
    g.restore()
  }
  g.globalAlpha = 1; g.filter = 'none'; try { return cv.toDataURL('image/jpeg', 0.82) } catch { return null }
}
/** While it is shared, the phone gets a new picture whenever the viewer shows another one. */
export function usePush(E: any, on: boolean, wide: number, seen: (v: boolean) => void) {
  const e = useRef(E); e.current = E
  useEffect(() => {
    if (!on) return
    let stop = false, last = '', idle = 0
    const go = async () => {
      if (stop) return; const q = e.current; let ms = q.playing ? 90 : 350
      const d = snap(q, wide)
      if (d && (d !== last || idle++ > 12)) { last = d; idle = 0; try { const r = await kit('shareframe', { data: d }); seen(!!r.seen) } catch { seen(false); ms = 3000 } }
      setTimeout(go, ms)
    }
    void go(); return () => { stop = true }
  }, [on, wide])  // eslint-disable-line react-hooks/exhaustive-deps
}
/** Keeps sending after the window is closed. */
export function PhonePush({ E }: { E: any }) { const [fine] = useKept('phonefine', false); usePush(E, true, fine ? 1440 : 900, () => {}); return null }
export function PhoneWin({ E, close }: { E: any; close: () => void }) {
  const [s, setS] = useState<{ links: string[] } | null>(null), [pick, setPick] = useState(0), [qr, setQr] = useState(''), [seen, setSeen] = useState(false), [film, setFilm] = useState(''), [fine, setFine] = useKept('phonefine', false), done = E.p.export?.status === 'done' ? E.p.export.id : ''
  const open = () => kit('share', {}).then((r) => { useShare.setState({ links: r.links }); setS(r); setFilm(r.film || '') }).catch(oops)
  useEffect(() => { void open(); const h = setInterval(() => kit('share', {}).then((r) => setSeen(r.seen)).catch(() => {}), 3000); return () => clearInterval(h) }, [])
  const link = s?.links[Math.min(pick, s.links.length - 1)] || ''
  useEffect(() => { if (link) void import('qrcode').then((q) => q.default.toDataURL(link, { margin: 1, width: 220 })).then(setQr) }, [link])
  const stop = () => { void kit('sharestop', {}).catch(() => {}); useShare.setState({ links: null }); close(); toast('The phone view is closed') }
  return <Win title="Phone Preview" close={close} foot={<><Btn l="Stop Sharing" on={stop} /><span className="flex-1" /><Btn l="Copy Link" off={!link} on={() => void navigator.clipboard.writeText(link).then(() => toast('Link copied'))} /><Btn l="Done" main on={close} /></>}>
    {s && !s.links.length ? <p className="fm-p">{tr('This PC is not in a network. Connect it to the same Wi-Fi as the phone and open this window again.')}</p> : <div className="kt-phone">
      <div className="kt-phone-q">{qr ? <img src={qr} width={200} height={200} alt={tr('Code to scan with the phone')} /> : <span />}<b role="status" data-on={seen || undefined}><Smartphone size={14} />{tr(seen ? 'A phone is watching' : 'Waiting for a phone')}</b></div>
      <div><p className="fm-p">{tr('Scan the code with the camera of a phone in the same Wi-Fi. The phone shows this film as it looks now, and follows every change and the playhead.')}</p>
        {s && s.links.length > 1 && <Row l="Address"><select aria-label={tr('Address')} value={pick} onChange={(e) => setPick(+e.target.value)}>{s.links.map((x, i) => <option key={x} value={i}>{x.replace(/^http:\/\//, '').split('/')[0]}</option>)}</select></Row>}
        <Row l="Picture"><Check v={fine} set={(v) => setFine(v)} l="Sharper picture (needs good Wi-Fi)" /></Row>
        <Row l="Sound and motion" note={done ? '' : 'Export this film once, then the phone can play the finished file with sound.'}><Btn l={film ? 'Back to the Live Picture' : 'Play the Export on the Phone'} off={!done && !film} on={() => kit('sharefilm', { project: E.pid, job: film ? '' : done }).then((r) => { setFilm(r.film); toast(r.film ? `The phone plays ${r.film}` : 'The phone shows the live picture') }).catch(oops)} /></Row>
        <p className="fm-p">{tr('Only devices in your own network can open it, and only with this link. It closes with Fulato Studio or with Stop Sharing.')}</p></div></div>}</Win>
}
