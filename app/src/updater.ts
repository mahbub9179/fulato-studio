import { version } from '../package.json'

export const APP_VERSION: string = version
export type UpdateInfo = { current_version: string; latest_version: string; update_available?: boolean; error?: string }
const REPO = 'mahbub9179/fulato-studio'

export function isNewerVersion(latest: string, current = APP_VERSION): boolean {
  const n = (v: string) => v.replace(/^v/, '').split('.').map((x) => parseInt(x) || 0), a = n(latest), b = n(current)
  for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0)
  return false
}
/** Asks GitHub for the newest release, only when the person clicks "Check for updates". */
export async function checkAppUpdate(_force = false): Promise<UpdateInfo> {
  const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`)
  if (r.status === 404) return { current_version: APP_VERSION, latest_version: APP_VERSION, update_available: false }
  if (!r.ok) throw new Error(`GitHub answered ${r.status}`)
  const v = String((await r.json()).tag_name || '').replace(/^v/, '')
  return { current_version: APP_VERSION, latest_version: v, update_available: isNewerVersion(v) }
}
