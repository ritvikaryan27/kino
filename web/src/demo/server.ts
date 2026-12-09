// Demo API: answers the app's /api/* requests inside the browser (GitHub Pages has no server).
// Same paths and shapes as worker/src/*; data lives in localStorage.
import type { CreateRoomReq, Media, Night, PrepJob } from '../../../shared/protocol'
import {
  NIGHT_ID_RE, applyRsvp, applyVote, listNights, nightIcs, parseCreate, viewOf,
} from '../../../worker/src/plan-logic'
import { CODE_RE, randomCode } from '../../../worker/src/words'
import { GIPHY_API, mapGiphy, type GiphyRes } from '../../../worker/src/giphy-logic'
import { LIBRARY, filmById, metaOf, videoUrl } from '../../../shared/sample-films'
import { createDemoRoom, demoRoomSummary, isDemoHost, setDemoRoomMedia } from './rooms'

/** The host PIN for the demo. The repo is public, so this is a convenience lock, not a secret. */
export const DEMO_PIN = '123456'

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8' } })
const err = (status: number, error: string) => json({ error }, status)

function read<T>(key: string, fallback: T): T {
  try { const v = localStorage.getItem(key); return v ? (JSON.parse(v) as T) : fallback } catch { return fallback }
}
function write(key: string, v: unknown) {
  try { localStorage.setItem(key, JSON.stringify(v)) } catch { /* blocked */ }
}

const HOST_KEY = 'kino_demo_host'
const NIGHTS_KEY = 'kino_demo_nights'
const PREP_KEY = 'kino_demo_prep'

async function body(init: RequestInit): Promise<Record<string, unknown> | null> {
  try { return typeof init.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null } catch { return null }
}

function mediaFor(r: Partial<CreateRoomReq>): Media | null {
  const f = typeof r.fileId === 'string' ? filmById(r.fileId) : undefined
  if (!f) return null
  return { fileId: f.id, title: f.title, year: f.year, durationSec: f.durationSec, videoUrl: videoUrl(f) }
}

export async function demoFetch(url: URL, init: RequestInit): Promise<Response> {
  const p = url.pathname.replace(/\/+$/, '')
  const m = (init.method || 'GET').toUpperCase()
  const host = isDemoHost()
  const seg = p.split('/') // ['', 'api', x, ...]

  // ---- auth
  if (p === '/api/auth') {
    if (m === 'GET') return json({ host })
    if (m === 'DELETE') { try { localStorage.removeItem(HOST_KEY) } catch { /* */ } return json({ ok: true }) }
    if (m === 'POST') {
      const b = await body(init)
      if (String(b?.pin ?? '') !== DEMO_PIN) return err(401, 'Wrong PIN')
      try { localStorage.setItem(HOST_KEY, '1') } catch { /* */ }
      return json({ ok: true })
    }
    return err(405, 'method')
  }

  // ---- library + meta (host only, like the Worker)
  if (p === '/api/meta') {
    if (!host) return err(401, 'host only')
    return json(metaOf(url.searchParams.get('title') || ''))
  }
  if (p === '/api/library') {
    if (!host) return err(401, 'host only')
    return json(LIBRARY)
  }
  if (seg[2] === 'library' && seg.length === 4) {
    if (!host) return err(401, 'host only')
    const id = decodeURIComponent(seg[3] || '')
    const f = filmById(id)
    const item = LIBRARY.find((i) => i.id === id)
    if (!f || !item) return err(404, 'not found')
    return json({
      item,
      file: { name: item.name, size: item.size, mimeType: 'video/webm', durationSec: f.durationSec, width: 1280, height: 720 },
    })
  }

  // ---- rooms
  if (seg[2] === 'rooms') {
    if (seg.length === 3) {
      if (m !== 'POST') return err(405, 'method')
      if (!host) return err(401, 'host only')
      const media = mediaFor((await body(init)) ?? {})
      if (!media) return err(400, 'bad request')
      return json({ code: createDemoRoom(media) })
    }
    const code = decodeURIComponent(seg[3] || '').toUpperCase()
    if (!CODE_RE.test(code)) return json({ exists: false, error: 'No such room.' }, 404)
    if (seg.length === 4) {
      const s = await demoRoomSummary(code)
      return s ? json(s) : json({ exists: false, error: 'No such room.' }, 404)
    }
    if (seg[4] === 'media' && m === 'POST') {
      if (!host) return err(401, 'host only')
      const media = mediaFor((await body(init)) ?? {})
      if (!media) return err(400, 'bad request')
      return setDemoRoomMedia(code, media) ? json({ ok: true, code }) : json({ exists: false, error: 'No such room.' }, 404)
    }
    return err(404, 'not found')
  }

  // ---- features that need real services: switched off in the demo
  if (seg[2] === 'livekit') return err(503, 'Video chat is not available in the demo.')

  // ---- GIFs: straight to GIPHY with the build's key (a GIPHY key is meant for client-side use)
  if (seg[2] === 'gifs') {
    const key = (import.meta.env.VITE_GIPHY_KEY as string | undefined)?.trim()
    if (!key) return err(503, 'GIFs not configured')
    const q = (url.searchParams.get('q') || '').trim().slice(0, 50)
    const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit')) || 24))
    const offset = Math.min(4999, Math.max(0, Number(url.searchParams.get('offset')) || 0))
    const api = new URL(`${GIPHY_API}/${q ? 'search' : 'trending'}`)
    api.searchParams.set('api_key', key)
    if (q) api.searchParams.set('q', q)
    api.searchParams.set('limit', String(limit))
    api.searchParams.set('offset', String(offset))
    api.searchParams.set('rating', 'pg-13')
    api.searchParams.set('bundle', 'messaging_non_clips')
    let res: Response
    try { res = await fetch(api) } catch { return err(502, 'GIPHY unreachable') }
    if (res.status === 429) return err(429, 'Slow down a little')
    if (!res.ok) return err(502, `GIPHY error ${res.status}`)
    return json(mapGiphy((await res.json()) as GiphyRes, offset))
  }

  // ---- prep queue (every demo film already plays, so jobs finish at once)
  if (seg[2] === 'prep') {
    const jobs = read<PrepJob[]>(PREP_KEY, [])
    if (seg.length === 3 && m === 'GET') return json({ jobs, helper: { online: true, host: 'Demo' } })
    if (seg.length === 3 && m === 'POST') {
      if (!host) return err(401, 'host only')
      const b = (await body(init)) ?? {}
      const fileId = String(b.fileId ?? '')
      const job: PrepJob = {
        id: `job-${Date.now().toString(36)}`, fileId, title: String(b.title ?? filmById(fileId)?.title ?? 'Movie'),
        state: 'done', pct: 100, updatedAt: Date.now(), detail: 'Already playable',
      }
      write(PREP_KEY, [job, ...jobs].slice(0, 20))
      return json(job)
    }
    if (seg[4] === 'cancel' && m === 'POST') {
      write(PREP_KEY, jobs.filter((j) => j.id !== decodeURIComponent(seg[3] || '')))
      return json({ ok: true })
    }
    return err(404, 'not found')
  }

  // ---- movie-night planner
  if (seg[2] === 'nights') {
    const now = Date.now()
    const all = read<Night[]>(NIGHTS_KEY, [])
    const save = (n: Night) => write(NIGHTS_KEY, [...all.filter((x) => x.id !== n.id), n])
    if (seg.length === 3) {
      if (!host) return err(401, 'host only')
      if (m === 'GET') return json(listNights(all, now).map((n) => viewOf(n, now)))
      if (m === 'POST') {
        const parsed = parseCreate(await body(init), now)
        if (!parsed.ok) return err(400, parsed.error)
        let id = randomCode()
        for (let i = 0; i < 20 && all.some((n) => n.id === id); i++) id = randomCode()
        const night: Night = { id, ...parsed.value, votes: {}, rsvps: {}, createdAt: now }
        save(night)
        return json(viewOf(night, now), 201)
      }
      return err(405, 'method')
    }
    const id = decodeURIComponent(seg[3] || '').toUpperCase()
    const n = NIGHT_ID_RE.test(id) ? all.find((x) => x.id === id) : undefined
    if (!n) return err(404, 'No such movie night')
    const action = seg[4]
    if (!action) {
      if (m === 'GET') return json(viewOf(n, now))
      if (m === 'DELETE') {
        if (!host) return err(401, 'host only')
        write(NIGHTS_KEY, all.filter((x) => x.id !== id))
        return json({ ok: true })
      }
      return err(405, 'method')
    }
    if (action === 'ics') {
      return new Response(nightIcs(n, location.origin + import.meta.env.BASE_URL.replace(/\/$/, ''), now), {
        headers: { 'content-type': 'text/calendar; charset=utf-8' },
      })
    }
    if (action === 'room' && m === 'POST') {
      if (!host) return err(401, 'host only')
      const code = String((await body(init))?.code ?? '').trim().toUpperCase()
      if (!CODE_RE.test(code)) return err(400, 'bad room code')
      const next = { ...n, roomCode: code }
      save(next)
      return json(viewOf(next, now))
    }
    if ((action === 'vote' || action === 'rsvp') && m === 'POST') {
      const b = (await body(init)) ?? {}
      const r = action === 'vote' ? applyVote(n, b.name, b.fileIds, now) : applyRsvp(n, b.name, b.status)
      if (!r.ok) return err(400, r.error)
      save(r.value)
      return json(viewOf(r.value, now))
    }
    return err(404, 'not found')
  }

  return err(404, 'not found')
}
