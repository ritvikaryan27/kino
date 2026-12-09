import { beforeEach, describe, expect, it } from 'vitest'
import type { ServerMsg } from '../../../shared/protocol'

// minimal browser globals for the demo layer
const store = new Map<string, string>()
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  },
  location: { origin: 'https://example.github.io', href: 'https://example.github.io/kino/' },
})

const { demoFetch, DEMO_PIN } = await import('./server')
const { DemoSocket } = await import('./rooms')

const call = async (path: string, init: RequestInit = {}) => {
  const res = await demoFetch(new URL(path, 'https://example.github.io'), { method: 'GET', ...init })
  return { status: res.status, body: (await res.json().catch(() => null)) as any }
}
const post = (path: string, b: unknown) => call(path, { method: 'POST', body: JSON.stringify(b) })
const wait = (ms = 40) => new Promise((r) => setTimeout(r, ms))

function connect(code: string) {
  const s = new DemoSocket(`wss://example.github.io/api/rooms/${code}/ws`)
  const got: ServerMsg[] = []
  s.onmessage = (e) => got.push(JSON.parse(e.data as string))
  return { s, got, send: (m: unknown) => s.send(JSON.stringify(m)) }
}

beforeEach(() => store.clear())

describe('demo API', () => {
  it('host PIN: wrong is rejected, right signs in, sign out clears', async () => {
    expect((await call('/api/auth')).body).toEqual({ host: false })
    expect((await post('/api/auth', { pin: '000000' })).status).toBe(401)
    expect((await post('/api/auth', { pin: DEMO_PIN })).status).toBe(200)
    expect((await call('/api/auth')).body).toEqual({ host: true })
    await call('/api/auth', { method: 'DELETE' })
    expect((await call('/api/auth')).body).toEqual({ host: false })
  })

  it('library is host only and describes each film', async () => {
    expect((await call('/api/library')).status).toBe(401)
    await post('/api/auth', { pin: DEMO_PIN })
    const lib = await call('/api/library')
    expect(lib.body.length).toBeGreaterThan(3)
    const d = await call(`/api/library/${lib.body[0].id}`)
    expect(d.body.item.title).toBe(lib.body[0].title)
    expect(d.body.file.durationSec).toBeGreaterThan(0)
    expect((await call(`/api/meta?title=${encodeURIComponent('Sintel')}`)).body.year).toBe(2010)
  })

  it('room: create, summary, join over the fake socket, play and chat', async () => {
    await post('/api/auth', { pin: DEMO_PIN })
    const { body: { code } } = await post('/api/rooms', { fileId: 'demo-sintel', title: 'Sintel' })
    expect(code).toMatch(/^[A-Z]+-[A-Z]+$/)
    expect((await call(`/api/rooms/${code}`)).body).toMatchObject({ exists: true, title: 'Sintel', members: 0 })

    const a = connect(code)
    await wait()
    a.send({ t: 'hello', name: 'Asha', color: '#ff8866' })
    await wait()
    const welcome = a.got.find((m) => m.t === 'welcome')
    expect(welcome && welcome.t === 'welcome' && welcome.state.media?.videoUrl).toContain('upload.wikimedia.org')
    expect(welcome && welcome.t === 'welcome' && welcome.state.members[0]?.role).toBe('host')

    a.send({ t: 'chat', text: 'hi all' })
    await wait()
    expect(a.got.some((m) => m.t === 'chat' && m.msg.text === 'hi all')).toBe(true)

    a.send({ t: 'ping', id: 1, c: 5 })
    await wait()
    expect(a.got.some((m) => m.t === 'pong' && m.id === 1)).toBe(true)

    expect((await call(`/api/rooms/${code}`)).body.members).toBe(1)
    a.s.close()
    await wait()
    expect((await call(`/api/rooms/${code}`)).body.members).toBe(0)
  })

  it('unknown room: summary 404 and the socket is told it closed', async () => {
    expect((await call('/api/rooms/NOPE-ROOM')).status).toBe(404)
    const c = connect('NOPE-ROOM')
    await wait()
    expect(c.got[0]).toMatchObject({ t: 'error', code: 'expired' })
  })

  it('planner: create, vote, rsvp, calendar file', async () => {
    await post('/api/auth', { pin: DEMO_PIN })
    const n = await post('/api/nights', {
      startsAt: Date.now() + 86400_000, host: 'Asha',
      candidates: [{ fileId: 'demo-sintel', title: 'Sintel', status: 'ready' }, { fileId: 'demo-spring', title: 'Spring', status: 'ready' }],
    })
    expect(n.status).toBe(201)
    const id = n.body.id
    expect((await post(`/api/nights/${id}/vote`, { name: 'Ben', fileIds: ['demo-spring'] })).body.leader).toBe('demo-spring')
    expect((await post(`/api/nights/${id}/rsvp`, { name: 'Ben', status: 'in' })).body.rsvps).toEqual({ Ben: 'in' })
    const ics = await demoFetch(new URL(`https://example.github.io/api/nights/${id}/ics`), { method: 'GET' })
    expect(await ics.text()).toContain('BEGIN:VCALENDAR')
  })

  it('video chat and GIFs report "not available" (503) so the app hides them', async () => {
    expect((await post('/api/livekit/token', {})).status).toBe(503)
    expect((await call('/api/gifs?q=')).status).toBe(503)
  })
})
