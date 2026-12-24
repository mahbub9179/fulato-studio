import { Capacitor, registerPlugin } from '@capacitor/core'
import { onlineSettings } from './onlineApi'
import { getStandaloneMediaUrl, loadStandaloneHistory, STANDALONE_BASE, standaloneApi } from './standalone'

export const isStandaloneConn = (c: Conn | null | undefined) => c?.base === STANDALONE_BASE

/** Native hands-free listening on Android (WakeService). */
export const Wake = registerPlugin<{
  start(o: { base: string; token: string; session: string; fingerprint?: string }): Promise<{ running: boolean }>
  stop(): Promise<void>
  /** available is false in the Google Play build, which has no background listener. */
  status(): Promise<{ running: boolean; available?: boolean }>
  checkVoicePermissions(): Promise<{ microphone: string; notifications: string }>
  requestVoicePermissions(): Promise<{ microphone: string; notifications: string }>
  openAppSettings(o?: { target?: string }): Promise<void>
}>('Wake')

/** Native SHA-256 TLS certificate pinning on Android. */
export const TlsPin = registerPlugin<{
  setPin(o: { host: string; fingerprint: string }): Promise<{ ok: boolean; host: string; fingerprint: string }>
  clearPin(): Promise<void>
  getPin(): Promise<{ host: string; fingerprint: string }>
}>('TlsPin')

export function normalizeFingerprint(fp: string): string {
  const s = (fp || '').trim().replace(/^sha256:/i, '').replace(/[\s:-]+/g, '').toLowerCase()
  return /^[0-9a-f]{64}$/.test(s) ? s : ''
}

export async function syncTlsPin(c: Conn | null): Promise<void> {
  if (!isNative || !c) return
  const fp = normalizeFingerprint(c.fingerprint || '')
  if (!fp) return
  let host = ''
  try { host = new URL(c.base).hostname } catch {}
  if (host) await TlsPin.setPin({ host, fingerprint: fp })
}

export async function clearTlsPin(): Promise<void> {
  if (!isNative) return
  await TlsPin.clearPin()
}

export const wakeWanted = () => localStorage.getItem('wake') !== 'off'

/** Start phone hands-free listening once paired (on by default). */
export async function startWake() {
  const c = useStore.getState().conn
  if (!isNative || !c || !wakeWanted()) return
  const session = getSession()
  if (!session) return
  try { await Wake.start({ base: c.base, token: c.token, session, fingerprint: c.fingerprint || '' }) } catch (e: any) { toast(String(e.message || e), false) }
}
import { create } from 'zustand'

export const isNative = Capacitor.isNativePlatform()
export const desktop = (window as any).desktop as
  | { minimize(): void; maximize(): void; close(): void }
  | undefined

export type Msg = { type: 'user' | 'reply'; text: string; source?: string; t: number; images?: number; thumbs?: string[]; model?: string }
export type Conn = { base: string; token: string; fingerprint?: string }
export type User = { id: string; first: string; last: string; email: string; role: 'admin' | 'user'; provider?: string; photo_v?: number; online_admin?: boolean }
export const nextAlerts: Alert[] = []
export type Alert = { kind: string; text: string; id: string; t: number; failed?: string }
export type VideoJob = {
  id: string; name: string; input: string; output: string; style: string; opts: Record<string, any>
  status: 'queued' | 'running' | 'done' | 'error' | 'cancelled'; step: string; error?: string
  created: number; finished?: number; duration_in?: number; duration_out?: number
  parent?: string; request?: string; version?: number
}
export type Task = { label: string; short: string; prompt: string }
export type Site = {
  brand: string; tagline: string; headline: string; subline: string; owner_name: string; owner_role: string
  announcement: string; signup_open: boolean; tasks: Task[]; sign_in_with: string[]; photo_v: number
  features?: { video_studio?: boolean }
}
export const DEFAULT_SITE: Site = {
  brand: 'Fulato Studio', tagline: 'Your personal assistant', headline: 'How can I help you today?',
  subline: 'Talk or type. I can open apps, read and fix documents, research, write and much more.',
  owner_name: '', owner_role: 'Admin', announcement: '', signup_open: true, tasks: [], sign_in_with: [], photo_v: 0, features: { video_studio: false },
}
/** Video Studio is shown to everyone once the admin turns it on; the admin always sees it to keep improving it. */
export const videoOn = (s: Site, u?: { role?: string; online_admin?: boolean } | null) => !!s.features?.video_studio || u?.role === 'admin' || !!u?.online_admin
export const getSession = () => localStorage.getItem('session') || ''
export function setSession(token: string, user: User | null) {
  if (token) localStorage.setItem('session', token)
  else localStorage.removeItem('session')
  useStore.getState().set({ user, needSignin: !token })
}
export async function signOut() {
  try { await post('/api/auth/logout', {}) } catch {}
  // nothing of this account may stay on screen for whoever signs in next
  useStore.getState().set({ msgs: [], partial: '', approvals: [], video: null, thumbs: [] })
  if (isNative) { try { await Wake.stop() } catch {} }
  setSession('', null)
}

function initialConn(): Conn | null {
  const q = new URLSearchParams(location.search)
  let changed = false
  if (q.get('token')) {  // a share link (…/?token=CODE&fp=...) pairs this browser, then the code leaves the address bar
    localStorage.setItem('token', q.get('token')!)
    q.delete('token')
    changed = true
  }
  const fp = q.get('fp')
  if (fp !== null) {
    const norm = normalizeFingerprint(fp)
    if (norm) localStorage.setItem('tls_fp', norm)
    q.delete('fp')
    changed = true
  }
  if (changed) {
    history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash)
  }
  if (!isNative) {
    const base = import.meta.env.DEV ? 'http://127.0.0.1:8765' : location.origin
    return { base, token: localStorage.getItem('token') || '', fingerprint: localStorage.getItem('tls_fp') || undefined }
  }
  const s = localStorage.getItem('conn')
  if (!s) return { base: STANDALONE_BASE, token: 'standalone' }
  try {
    const c = JSON.parse(s) as Conn
    if (c?.fingerprint) syncTlsPin(c).catch(() => {})
    return c
  } catch {
    return null
  }
}

type Store = {
  conn: Conn | null
  connected: boolean
  needPair: boolean
  name: string
  state: string
  status: string
  online: boolean
  mode: string
  local: boolean
  mic: boolean
  msgs: Msg[]
  stats: Record<string, number>
  toast: { text: string; ok: boolean; t: number } | null
  audio: { volume: number; muted: boolean } | null
  listenUntil: number
  pcAccess: boolean
  pcLocked: boolean
  thumbs: string[]
  draft: { text: string; n: number }
  user: User | null
  needSignin: boolean
  site: Site
  usersTick: number
  micOn: boolean
  partial: string
  alert: Alert | null
  scheduleTick: number
  video: VideoJob | null
  studio: boolean
  toolsOpen: boolean
  about: '' | 'about' | 'profile'
  studioEvt: { project: string; export: any; t: number } | null
  halted: boolean
  approvals: Approval[]
  set: (p: Partial<Store>) => void
  add: (m: Msg) => void
}

export const useStore = create<Store>((set) => ({
  conn: initialConn(),
  connected: false,
  needPair: false,
  name: 'Assistant',
  state: 'starting',
  status: 'Connecting...',
  online: false,
  mode: 'auto',
  local: false,
  mic: false,
  msgs: [],
  stats: {},
  toast: null,
  audio: null,
  listenUntil: 0,
  pcAccess: true,
  pcLocked: false,
  thumbs: [],
  draft: { text: '', n: 0 },
  user: null,
  needSignin: false,
  site: (() => { try { return { ...DEFAULT_SITE, ...JSON.parse(localStorage.getItem('site') || '{}') } } catch { return DEFAULT_SITE } })(),
  usersTick: 0,
  micOn: true,
  partial: '',
  alert: null,
  scheduleTick: 0,
  video: null,
  studio: false,
  toolsOpen: false,
  about: '',
  studioEvt: null,
  halted: false,
  approvals: [],
  set: (p) => set(p),
  add: (m) => set((s) => ({ msgs: [...s.msgs.slice(-100), m] })),
}))

export function saveConn(c: Conn) {
  localStorage.setItem('conn', JSON.stringify(c))
  localStorage.setItem('token', c.token)
  if (c.fingerprint) localStorage.setItem('tls_fp', c.fingerprint)
  syncTlsPin(c).catch(() => {})
  useStore.getState().set({ conn: c, needPair: false })
}

export type Approval = { id: string; tool: string; who: string; args: Record<string, string>; wait: number; t: number }

function deviceName(): string {
  const ua = navigator.userAgent
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone' : /Windows/.test(ua) ? 'Windows'
    : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'Device'
  const app = isNative ? 'Fulato Studio app' : /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  return `${app} on ${os}`
}

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]']
const exchanges: Record<string, Promise<string>> = {}

/** The 6-digit pair code is only shown once: this device trades it for its own token, which the owner can see
 *  and revoke in Admin → Devices. Requests from this PC itself need neither. */
async function deviceToken(c: Conn): Promise<string> {
  if (!c.token || c.token.startsWith('dev_')) return c.token
  try { if (LOCAL_HOSTS.includes(new URL(c.base).hostname)) return c.token } catch {}
  const key = c.base + '|' + c.token
  exchanges[key] ??= (async () => {
    const r = await fetch(c.base + '/api/devices/pair', { method: 'POST', body: JSON.stringify({ name: deviceName() }),
      headers: { 'X-Token': c.token, 'Content-Type': 'application/json' } })
    if (!r.ok) {
      delete exchanges[key]
      let j: any = {}
      try { j = await r.json() } catch {}
      if (r.status === 401) { useStore.getState().set({ needPair: true }); throw new Error('pair code needed') }
      throw new Error(j.error || `${r.status} ${r.statusText}`)
    }
    return (await r.json()).token as string
  })()
  const tok = await exchanges[key]
  const cur = useStore.getState().conn
  if (cur && cur.base === c.base && cur.token === c.token) {
    const n = { ...cur, token: tok }
    if (isNative) localStorage.setItem('conn', JSON.stringify(n))
    localStorage.setItem('token', tok)
    useStore.getState().set({ conn: n })
  }
  return tok
}

export async function api<T = any>(path: string, opts: RequestInit = {}, conn?: Conn): Promise<T> {
  const c = conn || useStore.getState().conn
  if (!c) throw new Error('not connected')
  if (isStandaloneConn(c)) return standaloneApi<T>(path, opts)
  const headers: Record<string, string> = { 'X-Token': await deviceToken(c), 'X-Session': getSession() }
  if (opts.body && !(opts.body instanceof FormData)) headers['Content-Type'] = 'application/json'
  let r: Response
  try {
    r = await fetch(c.base + path, { ...opts, headers: { ...headers, ...(opts.headers as any) } })
  } catch {
    await new Promise((res) => setTimeout(res, 1500))
    try {
      r = await fetch(c.base + path, { ...opts, headers: { ...headers, ...(opts.headers as any) } })
    } catch {
      throw new Error('Local engine is starting — please try again in a second.')
    }
  }
  if (!r.ok) {
    let j: any = {}
    try { j = await r.json() } catch {}
    if (r.status === 401 && j.signin) {
      localStorage.removeItem('session')
      useStore.getState().set({ user: null, needSignin: true })
      throw new Error(j.error || 'Please sign in')
    }
    if (r.status === 401 && j.error === 'pair code needed') {
      localStorage.removeItem('token')  // revoked or expired on the PC: pair again
      useStore.getState().set({ needPair: true })
      throw new Error('pair code needed')
    }
    throw new Error(j.error || `${r.status} ${r.statusText}`)
  }
  return r.json()
}

export const post = (path: string, body: unknown) => api(path, { method: 'POST', body: JSON.stringify(body) })

/** Live events from the assistant over a WebSocket, reconnecting on its own. */
export function connectLive(): () => void {
  let ws: WebSocket | null = null
  let stop = false
  let timer: number | undefined
  const st = useStore.getState()
  const open = async () => {
    const activeConn = useStore.getState().conn
    if (!activeConn || stop) return
    if (isStandaloneConn(activeConn)) {
      if (isNative) Wake.stop().catch(() => {})  // hands-free listening needs the PC; do not keep the microphone running for nothing
      try {
        const me = await standaloneApi('/api/auth/me')
        st.set({
          user: me.user,
          needSignin: false,
          connected: true,
          name: 'Fulato Studio',
          state: 'idle',
          status: 'Ready (API Mode)',
          online: true,
          mode: 'online',
          local: false,
          mic: false,
          micOn: false,
          pcAccess: false,
          pcLocked: false,
          msgs: loadStandaloneHistory(),
        })
      } catch {
        st.set({ user: null, needSignin: true, connected: false })
      }
      return
    }
    try {
      if (isNative) await syncTlsPin(useStore.getState().conn).catch(() => {})
      const me = await api('/api/auth/me')
      st.set({ user: me.user, needSignin: false })
      const s = await api('/api/status')
      st.set({ name: s.name, state: s.state, status: s.status, online: s.online, mode: s.mode,
               local: s.local, mic: s.mic, micOn: s.mic_on ?? true, pcAccess: s.pc_access ?? true, pcLocked: !!s.pc_locked, msgs: s.recent })
    } catch {
      st.set({ connected: false })
      if (!useStore.getState().needSignin && !useStore.getState().needPair) timer = window.setTimeout(open, 2500)
      return
    }
    const c = useStore.getState().conn!  // after api(): holds this device's own token
    ws = new WebSocket(c.base.replace(/^http/, 'ws') + '/ws?token=' + encodeURIComponent(c.token) + '&session=' + encodeURIComponent(getSession()))
    ws.onopen = () => { st.set({ connected: true }); startWake() }
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data)
      if (m.type === 'state') st.set({ state: m.state, ...(m.active ? { listenUntil: Date.now() + 12000 } : m.state !== 'listening' ? { listenUntil: 0 } : {}) })
      else if (m.type === 'status') st.set({ status: m.text })
      else if (m.type === 'settings') st.set({ name: m.name })
      else if (m.type === 'site') { localStorage.setItem('site', JSON.stringify(m.site)); st.set({ site: m.site }) }
      else if (m.type === 'users') st.set({ usersTick: Date.now() })
      else if (m.type === 'mic') st.set({ micOn: !!m.on })
      else if (m.type === 'partial') st.set({ partial: useStore.getState().partial + m.text })
      else if (m.type === 'schedule') st.set({ scheduleTick: Date.now() })
      else if (m.type === 'alert') {
        const a: Alert = { kind: m.kind, text: m.text, id: m.id, t: Date.now(), failed: m.failed }
        if (st.alert && st.alert.id !== a.id) { nextAlerts.push(a); st.set({ scheduleTick: Date.now() }) } // two at the same time: one after the other
        else st.set({ alert: a, scheduleTick: Date.now() })
      }
      else if (m.type === 'video') st.set({ video: m.job })
      else if (m.type === 'video_done') st.set({ video: m.job, studio: true })
      else if (m.type === 'hello') st.set({ halted: !!m.halted })
      else if (m.type === 'halt') st.set({ halted: !!m.on, ...(m.on ? { approvals: [] } : {}) })
      else if (m.type === 'approval') st.set({ approvals: [...useStore.getState().approvals, { ...m, t: Date.now() }] })
      else if (m.type === 'approval_done') st.set({ approvals: useStore.getState().approvals.filter((a) => a.id !== m.id) })
      else if (m.type === 'hello' && 'work' in m) window.dispatchEvent(new CustomEvent('fulato-live', { detail: { type: 'studio_hello' } }))
      else if (/^(studio_|ai_)/.test(m.type)) window.dispatchEvent(new CustomEvent('fulato-live', { detail: m }))  // an AI app at work: studio/together.tsx
      else if (m.type === 'studio') st.set({ studioEvt: { project: m.project, export: m.export, t: Date.now() } })
      else if (m.type === 'update_installed') {
        st.set({ status: `Updated to v${m.version || ''} — reloading…` })
        setTimeout(() => { try { window.location.reload() } catch {} }, 1500)
      }
      else if (m.type === 'user' && m.images) {
        const thumbs = useStore.getState().thumbs
        st.set({ thumbs: [] })
        st.add({ ...m, thumbs })
      } else if (m.type === 'user' || m.type === 'reply') {
        if (m.type === 'reply') st.set({ partial: '' })
        st.add(m)
      }
    }
    ws.onclose = (e) => {
      st.set({ connected: false })
      if (e.code === 4403) { localStorage.removeItem('session'); st.set({ user: null, needSignin: true }); return }
      if (e.code === 4401) { st.set({ needPair: true }); return }
      if (!stop) timer = window.setTimeout(open, 2500)
    }
  }
  open()
  return () => {
    stop = true
    clearTimeout(timer)
    ws?.close()
  }
}

/** Public site content (brand, headline, photo...), changed live by the admin. */
export async function loadSite(conn?: Conn) {
  try {
    const c = conn || useStore.getState().conn
    if (!c || isStandaloneConn(c)) {
      const o = await onlineSettings()
      useStore.getState().set({ site: { ...DEFAULT_SITE, signup_open: true, announcement: o?.announcement || '',
        headline: o?.headline || DEFAULT_SITE.headline, tagline: o?.tagline || DEFAULT_SITE.tagline, subline: o?.subline || DEFAULT_SITE.subline,
        features: { video_studio: o?.video_studio ?? true } } })
      return
    }
    const r = await fetch(c.base + '/api/site')
    if (!r.ok) return
    const s = (await r.json()) as Site
    const cached: Partial<Site> = {
      brand: String(s.brand || DEFAULT_SITE.brand),
      headline: String(s.headline || DEFAULT_SITE.headline),
      subline: String(s.subline || DEFAULT_SITE.subline),
      tagline: String(s.tagline || DEFAULT_SITE.tagline),
      owner_name: String(s.owner_name || DEFAULT_SITE.owner_name),
      owner_role: String(s.owner_role || DEFAULT_SITE.owner_role),
      photo_v: Number(s.photo_v || 0),
      announcement: String(s.announcement || ''),
      signup_open: Boolean(s.signup_open),
    }
    localStorage.setItem('site', JSON.stringify(cached))
    useStore.getState().set({ site: { ...DEFAULT_SITE, ...s } })
  } catch {}
}
export const photoUrl = (s: Site, c: Conn | null) =>
  c && !isStandaloneConn(c) ? `${c.base}/api/site/photo?v=${s.photo_v}` : './owner.webp'

/** The signed-in person's own picture (an <img> can't send headers either). */
export function myPhotoUrl(v = 0) {
  const c = useStore.getState().conn
  if (!c) return ''
  return `${c.base}/api/auth/photo?token=${encodeURIComponent(c.token)}&session=${encodeURIComponent(getSession())}&v=${v}`
}

/** Any GET under /api/video/ as a URL a <video>, <audio> or <img> tag can load. */
export function mediaUrl(path: string) {
  const c = useStore.getState().conn
  if (!c) return ''
  if (isStandaloneConn(c)) return getStandaloneMediaUrl(path)
  return `${c.base}${path}${path.includes('?') ? '&' : '?'}token=${encodeURIComponent(c.token)}&session=${encodeURIComponent(getSession())}`
}

/** A URL a <video> tag can play (it can't send headers, so the session goes in the query). */
export function videoUrl(id: string, which: 'file' | 'source', v = 0) {
  const c = useStore.getState().conn
  if (!c) return ''
  return `${c.base}/api/video/${id}/${which}?token=${encodeURIComponent(c.token)}&session=${encodeURIComponent(getSession())}&v=${v}`
}

export function toast(text: string, ok = true) {
  useStore.getState().set({ toast: { text, ok, t: Date.now() } })
}

/** Downloads a file the assistant makes (a POST), in a browser or the desktop app. */
export async function downloadPost(path: string, name: string) {
  const c = useStore.getState().conn
  if (!c || isStandaloneConn(c)) throw new Error('Connect to your PC first.')
  const r = await fetch(c.base + path, { method: 'POST', headers: { 'X-Token': await deviceToken(c), 'X-Session': getSession() } })
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'The download did not work.')
  const u = URL.createObjectURL(await r.blob()), a = document.createElement('a')
  a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(u), 30_000)
}
