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

/** Remembered guest identity (name/colour/member id per room) */
export function loadIdentity(): { name: string; color: string } | null {
  try { return JSON.parse(localStorage.getItem('nj_identity') || 'null') } catch { return null }
}
export function saveIdentity(v: { name: string; color: string }) {
  try { localStorage.setItem('nj_identity', JSON.stringify(v)) } catch { /* private mode */ }
}
