import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ServerMsg } from '../../../shared/protocol'
import type { Wire } from './p2p'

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

// in-memory stand-in for the p2p relays: every transport for a room code sees the others as peers
const p2p = await import('./p2p')
type Peer = { id: string; msg: ((w: Wire, from: string) => void)[]; join: ((id: string) => void)[]; left: ((id: string) => void)[] }
const net = new Map<string, Peer[]>()
let peerSeq = 0
p2p.setTransportFactory((code) => {
  const me: Peer = { id: `peer${++peerSeq}`, msg: [], join: [], left: [] }
  const peers = net.get(code) ?? []
  net.set(code, peers)
  const later = (f: () => void) => setTimeout(f, 1)
  for (const o of peers) later(() => { o.join.forEach((f) => f(me.id)); me.join.forEach((f) => f(o.id)) })
  peers.push(me)
  return {
    send: (w, to) => {
      const copy = JSON.parse(JSON.stringify(w)) as Wire
      for (const o of net.get(code) ?? []) if (o !== me && (!to || o.id === to)) later(() => o.msg.forEach((f) => f(copy, me.id)))
    },
    onMessage: (cb) => { me.msg.push(cb) },
    onPeerJoin: (cb) => { me.join.push(cb) },
    onPeerLeave: (cb) => { me.left.push(cb) },
    leave: () => {
      net.set(code, (net.get(code) ?? []).filter((o) => o !== me))
      for (const o of net.get(code) ?? []) later(() => o.left.forEach((f) => f(me.id)))
    },
  }
})
p2p.setFindTimeout(300)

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

  it('unknown room: no host answers, so summary 404 and the socket is told it closed', async () => {
    expect((await call('/api/rooms/NOPE-ROOM')).status).toBe(404)
    const c = connect('NOPE-ROOM')
    await wait(400)
    expect(c.got[0]).toMatchObject({ t: 'error', code: 'expired' })
  })

  it("a friend on another device joins through the host's browser", async () => {
    await post('/api/auth', { pin: DEMO_PIN })
    const { body: { code } } = await post('/api/rooms', { fileId: 'demo-spring', title: 'Spring' })
    // the host is in the room in this "browser"
    const host = connect(code)
    await wait()
    host.send({ t: 'hello', name: 'Asha', color: '#ff8866' })
    await wait()

    // the friend's "browser": its own link to the room (no local copy)
    const link = p2p.linkFor(code)
    const summary = await link.find(1000)
    expect(summary).toMatchObject({ exists: true, title: 'Spring', members: 1 })
    const frames: ServerMsg[] = []
    let closedWith = 0
    expect(link.open('friend-1', { onFrame: (d) => frames.push(JSON.parse(d)), onClosed: (c) => { closedWith = c } })).toBe(true)
    link.send('friend-1', JSON.stringify({ t: 'hello', name: 'Ben', color: '#66aaff' }))
    await wait()
    const welcome = frames.find((m) => m.t === 'welcome')
    expect(welcome && welcome.t === 'welcome' && welcome.state.members.map((m) => [m.name, m.role])).toEqual([['Asha', 'host'], ['Ben', 'guest']])
    // the host sees Ben arrive, and chat flows both ways
    expect(host.got.some((m) => m.t === 'state' && m.state.members.length === 2)).toBe(true)
    link.send('friend-1', JSON.stringify({ t: 'chat', text: 'popcorn ready' }))
    host.send({ t: 'chat', text: 'starting soon' })
    await wait()
    expect(host.got.some((m) => m.t === 'chat' && m.msg.text === 'popcorn ready')).toBe(true)
    expect(frames.some((m) => m.t === 'chat' && m.msg.text === 'starting soon')).toBe(true)
    // the friend leaves: the host's room marks Ben offline
    link.close('friend-1')
    await wait()
    expect((await call(`/api/rooms/${code}`)).body.members).toBe(1)
    expect(closedWith).toBe(0)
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

  it('video chat and (without a key) GIFs report "not available" (503) so the app hides them', async () => {
    expect((await post('/api/livekit/token', {})).status).toBe(503)
    expect((await call('/api/gifs?q=')).status).toBe(503)
  })

  it('GIFs: with a key, searches GIPHY directly and maps the results', async () => {
    vi.stubEnv('VITE_GIPHY_KEY', 'test-key')
    const seen: string[] = []
    vi.stubGlobal('fetch', async (u: URL | string) => {
      seen.push(String(u))
      return new Response(JSON.stringify({
        data: [{ id: 'g1', title: 'popcorn', images: { fixed_width: { mp4: 'https://media.giphy.com/g1.mp4', width: '200', height: '150' } } }],
        pagination: { offset: 0, count: 1, total_count: 1 },
      }))
    })
    try {
      const r = await call('/api/gifs?q=popcorn&room=OWL-FOX&limit=24&offset=0')
      expect(r.status).toBe(200)
      expect(r.body.gifs).toEqual([{ id: 'g1', title: 'popcorn', url: 'https://media.giphy.com/g1.mp4', w: 200, h: 150 }])
      expect(seen[0]).toContain('api.giphy.com/v1/gifs/search')
      expect(seen[0]).toContain('api_key=test-key')
      expect(seen[0]).toContain('q=popcorn')
      await call('/api/gifs?q=')
      expect(seen[1]).toContain('/trending')
    } finally {
      vi.unstubAllEnvs()
      vi.unstubAllGlobals()
    }
  })
})
