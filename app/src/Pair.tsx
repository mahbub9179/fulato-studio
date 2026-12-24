import { Link2, Loader2 } from 'lucide-react'
import { useState } from 'react'
import { api, useStore } from './api'

/** Shown on another device until it is paired. On the computer itself nobody signs in. */
export default function Pair() {
  const [code, setCode] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false)
  const go = async (e: React.FormEvent) => {
    e.preventDefault(); if (busy) return
    setBusy(true); setErr('')
    const s = useStore.getState(), was = s.conn!; s.set({ conn: { ...was, token: code.trim() } })
    try { await api('/api/auth/me'); location.reload() } catch (x: any) {
      useStore.getState().set({ conn: was }); localStorage.removeItem('token')
      setErr(/pair/i.test(x.message) ? 'That is not the code. Look at the Connect AI page on the computer.' : String(x.message))
    } finally { setBusy(false) }
  }
  return <div className="ca-pair"><form onSubmit={go}>
    <img src="./logo.svg" alt="" /><h1>Connect to Fulato Studio</h1>
    <p>On the computer that runs Fulato Studio, open <b>Connect AI</b>, then <b>Other devices</b>. Type the six numbers you see there.</p>
    <label>Pair code<input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="off" autoFocus /></label>
    {err && <p className="is-bad" role="alert">{err}</p>}
    <button className="btn btn-primary" disabled={busy || code.length < 6}>{busy ? <Loader2 size={16} className="animate-spin" /> : <Link2 size={16} />}Connect</button>
  </form></div>
}
