import { Copy, FolderOpen, Pencil } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, mediaUrl, post, toast } from './api'
import { onLive } from './studio/together'

/** The finished video of a project, on a page of its own. */
export default function Watch({ id }: { id: string }) {
  const [v, setV] = useState<{ name: string; file: string; at: number; w: number; h: number; sound?: boolean; credits?: string[] } | null>(null), [err, setErr] = useState('')
  const load = () => api(`/api/watch/${encodeURIComponent(id)}`).then((r) => { setV(r); setErr('') }).catch((e) => setErr(String(e.message || e)))
  useEffect(() => { void load(); return onLive((m) => { if (m.type === 'studio_open' && m.project === id) void load() }) }, [id])
  const src = v ? mediaUrl(`/api/watch/${id}/file?at=${v.at}`) : ''
  return <div className="ca-watch">
    <header><img src="./logo.svg" alt="" /><h1>{v?.name || 'Fulato Studio'}</h1>
      {v && <button className="btn" onClick={() => post(`/api/video/studio/projects/${id}/reveal`, {}).catch((e) => toast(String(e.message || e), false))}><FolderOpen size={15} />Show in folder</button>}
      <a className="btn btn-primary" href={`?project=${id}`}><Pencil size={15} />Open in the editor</a></header>
    <main>{err ? <p role="alert">{err}</p> : !v ? <p>Loading…</p> : v.sound ? <audio src={src} controls /> : /\.gif$/i.test(v.file) ? <img src={src} alt={v.name} /> : <video src={src} controls autoPlay playsInline />}</main>
    {v && <footer>{v.file}{!!v.credits?.length && <button className="ca-mini" title={v.credits.join('\n')} onClick={() => navigator.clipboard.writeText(v.credits!.join('\n')).then(() => toast('Copied. Put these lines in the description of your video.'), () => toast(v.credits!.join(' '), false))}><Copy size={13} />Copy the credits for the free media</button>}</footer>}
  </div>
}
