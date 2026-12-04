// Tiny fetch helpers. All API calls go through here.
export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers: { ...(init.body ? { 'content-type': 'application/json' } : {}), ...(init.headers || {}) },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error || res.statusText)
  return data as T
}

export const post = <T,>(path: string, body: unknown) => api<T>(path, { method: 'POST', body: JSON.stringify(body) })

/** Remembered guest identity (name / colour / 3D avatar). v1 entries without an avatar get 'a1'. */
export interface SavedIdentity { name: string; color: string; avatar: string }
/** v1-shaped (avatar optional in the type, always filled) so older callers keep compiling. */
export function loadIdentity(): { name: string; color: string; avatar?: string } | null { return loadSavedIdentity() }
export function loadSavedIdentity(): SavedIdentity | null {
  try {
    const v = JSON.parse(localStorage.getItem('nj_identity') || 'null')
    if (!v || typeof v.name !== 'string' || typeof v.color !== 'string') return null
    return { name: v.name, color: v.color, avatar: typeof v.avatar === 'string' && v.avatar ? v.avatar : 'a1' }
  } catch { return null }
}
export function saveIdentity(v: { name: string; color: string; avatar?: string }) {
  try { localStorage.setItem('nj_identity', JSON.stringify({ ...v, avatar: v.avatar || 'a1' })) } catch { /* private mode */ }
}
