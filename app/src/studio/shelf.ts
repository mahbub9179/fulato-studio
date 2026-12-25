/** Small files that belong to a person, not to one project: 3D models, stills with their grade, and color looks. On a PC the engine keeps them, on a phone the phone does. */
import { api, isStandaloneConn, mediaUrl, post, useStore } from '../api'
export type ShelfItem = { id: string; name: string; ext: string; at: number; album?: string; [k: string]: any }
export type Kept = 'model' | 'still' | 'look'
export const shelf = async (kind: Kept): Promise<ShelfItem[]> => (await api(`/api/video/studio/shelf/${kind}`)).items || []
export async function toShelf(kind: Kept, body: Blob, name: string): Promise<ShelfItem> {
  const conn = useStore.getState().conn as any
  if (isStandaloneConn(conn)) return (await import('../phoneStudioApi')).toShelf(kind, body, name)
  const r = await fetch(`${conn.base}/api/video/studio/shelf/${kind}`, { method: 'POST', body, headers: { 'X-Token': conn.token, 'X-Session': localStorage.getItem('session') || '', 'X-Filename': encodeURIComponent(name) } }), j = await r.json()
  if (!r.ok) throw new Error(j.error || 'That could not be saved.')
  return j.item
}
export const dropShelf = (kind: Kept, id: string) => api(`/api/video/studio/shelf/${kind}/${id}`, { method: 'DELETE' })
export const renameShelf = (kind: Kept, id: string, x: { name?: string; album?: string }) => post(`/api/video/studio/shelf/${kind}/${id}`, x)
export const shelfUrl = (kind: Kept, id: string) => mediaUrl(`/api/video/studio/shelf/${kind}/${id}`)
