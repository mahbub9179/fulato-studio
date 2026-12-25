import { Bot, Check, ChevronRight, Copy, KeyRound, Loader2, MonitorSmartphone, Flower2, Pause, Play, RefreshCw, ThumbsUp, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, post, toast, useStore } from './api'
import { mouseOn, setMouseOn } from './studio/AiMouse'
import { onLive } from './studio/together'
import { UpdateText, UserNumbers, useUpdate, useUsers } from './studio/Updates'

type Client = { id: string; name: string; here: boolean; connected: boolean; how: 'cli' | 'json'; text: string; file: string }
type State = {
  rules: string; approve: boolean; paused: boolean; node: boolean; port: number; lan: boolean; share: { addresses: string[]; code: string; fingerprint: string } | null; clients: Client[]
  apps: { name: string; blocked: boolean; last?: number; edits?: number; did?: string; where?: string }[]
  keys: { id: string; name: string; created: number; last: number }[]; devices: { id: string; name: string; last?: number; last_ip?: string }[]; key?: string
}
const ago = (t?: number) => { if (!t) return 'never'; const d = Date.now() / 1000 - t; return d < 60 ? 'just now' : d < 3600 ? `${Math.floor(d / 60)} min ago` : d < 86400 ? `${Math.floor(d / 3600)} h ago` : `${Math.floor(d / 86400)} d ago` }
const TRY = [
  'Make a 30 second vertical video from the clips in my Downloads folder. Cut the pauses, add captions and quiet music, then show it to me.',
  'Open my newest project in Fulato Studio. Look at it, tell me what would make it better, and do it.',
  'Turn my 16:9 video into 9:16, keep the speaker in the picture and add captions with the spoken word highlighted.',
]
const copy = (t: string) => navigator.clipboard.writeText(t).then(() => toast('Copied'), () => toast('The browser did not allow copying. Select the text instead.', false))
const CopyBtn = ({ t, what = 'Copy' }: { t: string; what?: string }) => <button className="ca-mini" onClick={() => copy(t)}><Copy size={13} />{what}</button>

/** Everything about AI apps: connect them, see what they did, stop them. */
export default function ConnectAI() {
  const [mouse, setMouse] = useState(mouseOn), [s, setS] = useState<State | null>(null), [err, setErr] = useState(''), [busy, setBusy] = useState(''), [hand, setHand] = useState(''), [name, setName] = useState(''), [key, setKey] = useState('')
  const admin = useStore((x) => x.user?.role === 'admin')
  const load = () => api<State>('/api/connect').then((r) => { setS(r); setErr('') }).catch((e) => setErr(String(e.message || e)))
  useEffect(() => { if (!admin) return; void load(); const id = setInterval(load, 15000), off = onLive((m) => { if (/^ai_|studio_edit/.test(m.type)) void load() }); return () => { clearInterval(id); off() } }, [admin])
  const act = async (what: string, body: object, tag = what) => {
    setBusy(tag)
    try { const r: State = await post(`/api/connect/${what}`, body); setS(r); return r } catch (e: any) { toast(String(e.message || e), false); return null } finally { setBusy('') }
  }
  if (!admin) return <Pause1 />
  if (err) return <div className="ca"><p className="ca-note is-bad" role="alert">{err}</p><button className="btn" onClick={load}><RefreshCw size={15} />Try again</button></div>
  if (!s) return <div className="ca"><p className="ca-note">Loading…</p></div>
  const here = s.clients.filter((c) => c.here || c.connected), rest = s.clients.filter((c) => !here.includes(c))
  const row = (c: Client) => <li key={c.id}>
    <div className="ca-row"><b>{c.name}</b>
      <span className={`ca-state ${c.connected ? 'is-on' : ''}`}>{c.connected ? <><Check size={14} />Connected</> : c.here ? 'Not connected' : 'Not found on this computer'}</span>
      <button className="ca-mini" aria-expanded={hand === c.id} onClick={() => setHand(hand === c.id ? '' : c.id)}><ChevronRight size={13} className={hand === c.id ? 'rotate-90' : ''} />By hand</button>
      {(c.here || c.connected) && <button className={c.connected ? 'ca-mini is-w' : 'ca-go'} disabled={!!busy} onClick={() => act('link', { id: c.id, on: !c.connected }, c.id).then((r) => r && toast(c.connected ? `${c.name} is disconnected.` : `${c.name} is connected. Start a new chat in it.`))}>
        {busy === c.id && <Loader2 size={13} className="animate-spin" />}{c.connected ? 'Disconnect' : 'Connect'}</button>}</div>
    {hand === c.id && <div className="ca-hand"><p>{c.how === 'cli' ? 'Run this in a terminal:' : <>Add this to <code>{c.file}</code></>}</p><pre tabIndex={0}>{c.text}</pre><CopyBtn t={c.text} /></div>}
  </li>
  return <div className="ca">
    <div className="ca-top"><div><h1>Connect AI</h1><p>Your AI app edits here by itself. You watch it happen, change anything by hand, and undo any step.</p></div>
      <button className={s.paused ? 'btn btn-primary' : 'btn'} disabled={!!busy} onClick={() => act('pause', { on: !s.paused })}>{s.paused ? <><Play size={15} />Let AI work again</> : <><Pause size={15} />Pause all AI</>}</button></div>
    {s.paused && <p className="ca-note is-bad" role="status">AI access is paused. Connected apps can't look at or change anything.</p>}
    {!s.node && <p className="ca-note is-bad">Node.js is needed to connect AI apps. Install it from nodejs.org, then open this page again.</p>}
    <div className="ca-cols">
      <section><h2>AI apps on this computer</h2><ul className="ca-list">{here.map(row)}{!here.length && <li className="ca-empty">No AI app was found. Install Claude Code, Codex, Cursor or Antigravity, or connect one by hand.</li>}</ul>
        {rest.length > 0 && <details><summary>Other apps</summary><ul className="ca-list">{rest.map(row)}</ul></details>}</section>
      <section><h2>Then ask it, for example</h2><ul className="ca-try">{TRY.map((t) => <li key={t}><p>{t}</p><CopyBtn t={t} /></li>)}</ul></section>
      <section><h2>While they work</h2><label className="ca-switch"><input type="checkbox" checked={mouse} onChange={(e) => { setMouse(e.target.checked); setMouseOn(e.target.checked) }} /><Flower2 size={16} />Show the flower at work in the editor</label>
        <p className="ca-sub">The flower flies to everything the AI changes and says what it does there. It is only a picture: your mouse stays free.</p></section>
      <Rules s={s} act={act} busy={busy} />
      <section><h2>What they did</h2><ul className="ca-list">{s.apps.map((a) => <li key={a.name}><div className="ca-row"><Bot size={16} /><b>{a.name}</b><span className="ca-state">{a.edits ? `${a.edits} ${a.edits === 1 ? 'change' : 'changes'}` : 'No changes yet'}, {ago(a.last)}</span>
        <button className={a.blocked ? 'ca-go' : 'ca-mini is-w'} disabled={!!busy} onClick={() => act('block', { name: a.name, on: !a.blocked }, a.name)}>{a.blocked ? 'Allow' : 'Switch off'}</button></div>{a.did && <p className="ca-did">{a.did}</p>}</li>)}
        {!s.apps.length && <li className="ca-empty">Nothing yet. An app shows up here the first time it connects.</li>}</ul></section>
      <section><h2>Keys for AI apps elsewhere</h2><p className="ca-sub">Only for an app that can't start programs on this computer. It uses the address <code>http://127.0.0.1:{s.port}/mcp</code> with a key.</p>
        <form className="ca-new" onSubmit={(e) => { e.preventDefault(); void act('key', { name }).then((r) => { if (r?.key) { setKey(r.key); setName('') } }) }}><input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Name of the app" aria-label="Name of the app" maxLength={40} /><button className="btn" disabled={!!busy || !name.trim()}><KeyRound size={15} />Make a key</button></form>
        {key && <div className="ca-hand"><p>Copy it now. It is shown only once.</p><pre tabIndex={0}>{key}</pre><CopyBtn t={key} /> <button className="ca-mini" onClick={() => setKey('')}>Done</button></div>}
        {s.keys.length > 0 && <ul className="ca-list">{s.keys.map((k) => <li key={k.id}><div className="ca-row"><KeyRound size={15} /><b>{k.name}</b><span className="ca-state">used {ago(k.last)}</span><button className="ca-mini is-w" onClick={() => act('unkey', { id: k.id })}><Trash2 size={13} />Remove</button></div></li>)}</ul>}</section>
      <section><h2>Other devices</h2><p className="ca-sub">Open the editor on a phone or another computer in your own network. On this computer nobody needs to sign in.</p>
        <label className="ca-switch"><input type="checkbox" checked={s.lan} disabled={!!busy} onChange={(e) => act('devices', { on: e.target.checked })} /><MonitorSmartphone size={16} />Let paired devices connect</label>
        {s.share && <div className="ca-hand"><p>Open one of these on the device, then type the code:</p>{s.share.addresses.map((a) => <pre key={a} tabIndex={0}>{a}</pre>)}
          <div className="ca-code" aria-label="Pair code">{s.share.code}</div><button className="ca-mini" onClick={() => act('code', {})}><RefreshCw size={13} />New code</button>
          <p className="ca-sub">The browser warns once, because the certificate was made on this computer. Its fingerprint starts with <code>{s.share.fingerprint.slice(0, 23)}</code></p></div>}
        {s.devices.length > 0 && <ul className="ca-list">{s.devices.map((d) => <li key={d.id}><div className="ca-row"><MonitorSmartphone size={15} /><b>{d.name}</b><span className="ca-state">{ago(d.last)}</span><button className="ca-mini is-w" onClick={() => act('forget', { id: d.id })}><Trash2 size={13} />Remove</button></div></li>)}</ul>}</section>
      <Updates />
    </div>
  </div>
}

function Updates() {
  const u = useUpdate(false), [people, setPeople] = useState(false)
  return <section><h2>Updates</h2><UpdateText u={u} />{!u.now && <div className="sc-acts"><button className="btn" disabled={!u.r} onClick={u.look}><RefreshCw size={14} />Look now</button><button className="btn" aria-expanded={people} onClick={() => setPeople(!people)}>How many people use it</button>
    {u.r?.ready && <button className="btn btn-primary" onClick={() => void u.put('install')}>Install now</button>}{u.r?.back && <button className="btn" onClick={() => void u.put('back')}>Back to {u.r.back}</button>}</div>}{people && <People />}</section>
}
const People = () => <div className="ca-people"><UserNumbers u={useUsers()} /></div>

/** What the person always wants: every AI app gets it with every project. */
function Rules({ s, act, busy }: { s: State; act: (what: string, body: object) => Promise<State | null>; busy: string }) {
  const [t, setT] = useState(s.rules)
  return <section><h2>My rules</h2><p className="ca-sub">Written once, followed in every video, whichever AI app you use.</p>
    <textarea className="field ca-rules" rows={6} maxLength={8000} value={t} onChange={(e) => setT(e.target.value)} aria-label="My rules" placeholder={'Captions in white, two lines at most.\nNothing may cover a face.\nNever zoom in on footage of people.\nQuiet music, -14 LUFS.'} />
    <button className="ca-mini is-w" disabled={!!busy || t.trim() === s.rules} onClick={() => act('rules', { rules: t }).then((r) => { if (r) { setT(r.rules); toast('Saved. Every AI app follows this from now on.') } })}>{busy === 'rules' ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}Save</button>
    <label className="ca-switch"><input type="checkbox" checked={s.approve} disabled={!!busy} onChange={(e) => act('rules', { approve: e.target.checked })} /><ThumbsUp size={16} />Ask me before the final export</label></section>
}

/** On a paired device: only the stop switch. */
function Pause1() {
  const [on, setOn] = useState(false)
  useEffect(() => { api('/api/status').then((r) => setOn(!!r.paused)).catch(() => {}) }, [])
  return <div className="ca"><div className="ca-top"><div><h1>Connect AI</h1><p>AI apps are connected on the computer that runs Fulato Studio. From here you can stop them.</p></div>
    <button className="btn btn-primary" onClick={() => post('/api/pause', { on: !on }).then((r) => setOn(!!r.paused)).catch((e) => toast(String(e.message || e), false))}>{on ? <><Play size={15} />Let AI work again</> : <><Pause size={15} />Pause all AI</>}</button></div></div>
}
