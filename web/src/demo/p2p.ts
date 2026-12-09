// Peer-to-peer link for demo rooms (no server): browsers find each other through Trystero's public
// relays and talk directly over WebRTC. The host's browser runs the room; friends' browsers relay
// their room messages to it. The room code is the password, so only people with the link can connect.
import { joinRoom } from 'trystero'

export interface RoomSummary {
  exists: true
  title: string
  year?: number
  phase: string
  members: number
  expiresAt: number
}

/** everything that crosses the wire, as one JSON message type */
export type Wire =
  | { k: 'hi'; summary: RoomSummary } // host → peer: "I serve this room"
  | { k: 'ask' } // peer → anyone: "who serves this room?"
  | { k: 'open'; sid: string } // guest → host: a new socket
  | { k: 'msg'; sid: string; data: string } // a socket frame, either way
  | { k: 'close'; sid: string; code?: number } // a socket closed, either way

export interface Transport {
  send(w: Wire, to?: string): void
  onMessage(cb: (w: Wire, from: string) => void): void
  onPeerJoin(cb: (peer: string) => void): void
  onPeerLeave(cb: (peer: string) => void): void
  leave(): void
}

const APP_ID = 'github.com/ritvikaryan27/kino/demo-rooms'

function trysteroTransport(code: string): Transport {
  const room = joinRoom({ appId: APP_ID, password: `kino:${code}` }, `room:${code}`)
  const action = room.makeAction<string>('kino')
  return {
    send: (w, to) => { void action.send(JSON.stringify(w), to ? { target: to } : undefined).catch(() => { /* peer gone */ }) },
    onMessage: (cb) => {
      action.onMessage((data, ctx) => {
        let w: Wire
        try { w = JSON.parse(String(data)) as Wire } catch { return }
        if (w && typeof w === 'object' && 'k' in w) cb(w, ctx.peerId)
      })
    },
    onPeerJoin: (cb) => { room.onPeerJoin((ctx) => cb(ctx.peerId)) },
    onPeerLeave: (cb) => { room.onPeerLeave((ctx) => cb(ctx.peerId)) },
    leave: () => { void room.leave().catch(() => { /* already gone */ }) },
  }
}

let open: (code: string) => Transport = trysteroTransport
/** tests swap in an in-memory transport */
export function setTransportFactory(f: (code: string) => Transport) { open = f }

// ---------- host side ----------

/** what the host's room looks like to the link (implemented by Hub in ./rooms) */
export interface Served {
  summary(): RoomSummary | null
  connect(remote: RemoteConn): void
  message(remote: RemoteConn, data: string): void
  disconnect(remote: RemoteConn): void
}

/** a friend's socket, as seen by the host's room */
export interface RemoteConn {
  readonly host: false
  memberId: string | undefined
  deliver(data: string): void
  serverClose(code: number): void
}

export function serve(code: string, room: Served): () => void {
  const t = open(code)
  const conns = new Map<string, { peer: string; conn: RemoteConn }>() // sid → conn
  const hi = (to: string) => { const s = room.summary(); if (s) t.send({ k: 'hi', summary: s }, to) }

  t.onPeerJoin(hi)
  t.onPeerLeave((peer) => {
    for (const [sid, c] of conns) if (c.peer === peer) { conns.delete(sid); room.disconnect(c.conn) }
  })
  t.onMessage((w, from) => {
    if (w.k === 'ask') return hi(from)
    if (w.k === 'open') {
      if (conns.has(w.sid)) return
      const conn: RemoteConn = {
        host: false,
        memberId: undefined,
        deliver: (data) => t.send({ k: 'msg', sid: w.sid, data }, from),
        serverClose: (c) => { conns.delete(w.sid); t.send({ k: 'close', sid: w.sid, code: c }, from) },
      }
      conns.set(w.sid, { peer: from, conn })
      room.connect(conn)
      return
    }
    const c = 'sid' in w ? conns.get(w.sid) : undefined
    if (!c || c.peer !== from) return
    if (w.k === 'msg') room.message(c.conn, w.data)
    else if (w.k === 'close') { conns.delete(w.sid); room.disconnect(c.conn) }
  })
  return () => {
    for (const c of conns.values()) room.disconnect(c.conn)
    conns.clear()
    t.leave()
  }
}

// ---------- guest side ----------

interface GuestSock { onFrame(data: string): void; onClosed(code: number): void }

class Link {
  private t: Transport | null = null
  host: string | null = null
  summary: RoomSummary | null = null
  private waiters: ((s: RoomSummary | null) => void)[] = []
  private socks = new Map<string, GuestSock>()
  private readonly code: string

  constructor(code: string) { this.code = code }

  private start() {
    if (this.t) return this.t
    const t = (this.t = open(this.code))
    t.onPeerJoin((peer) => t.send({ k: 'ask' }, peer))
    t.onPeerLeave((peer) => {
      if (peer !== this.host) return
      this.host = null
      for (const [sid, s] of this.socks) { this.socks.delete(sid); s.onClosed(1006) }
    })
    t.onMessage((w, from) => {
      if (w.k === 'hi') {
        this.host = from
        this.summary = w.summary
        const ws = this.waiters.splice(0)
        for (const f of ws) f(w.summary)
        return
      }
      if (from !== this.host) return
      const s = 'sid' in w ? this.socks.get(w.sid) : undefined
      if (!s) return
      if (w.k === 'msg') s.onFrame(w.data)
      else if (w.k === 'close') { this.socks.delete(w.sid); s.onClosed(w.code ?? 1000) }
    })
    return t
  }

  /** the host's summary, or null if no host answers within `ms` */
  find(ms: number): Promise<RoomSummary | null> {
    this.start()
    if (this.host && this.summary) {
      // refresh in the background; answer now
      this.t?.send({ k: 'ask' }, this.host)
      return Promise.resolve(this.summary)
    }
    return new Promise((resolve) => {
      let done = false
      const fin = (s: RoomSummary | null) => { if (!done) { done = true; resolve(s) } }
      this.waiters.push(fin)
      this.t?.send({ k: 'ask' })
      setTimeout(() => { this.waiters = this.waiters.filter((f) => f !== fin); fin(null) }, ms)
    })
  }

  open(sid: string, s: GuestSock): boolean {
    if (!this.t || !this.host) return false
    this.socks.set(sid, s)
    this.t.send({ k: 'open', sid }, this.host)
    return true
  }

  send(sid: string, data: string) {
    if (this.t && this.host && this.socks.has(sid)) this.t.send({ k: 'msg', sid, data }, this.host)
  }

  close(sid: string) {
    if (!this.socks.delete(sid)) return
    if (this.t && this.host) this.t.send({ k: 'close', sid }, this.host)
  }
}

const links = new Map<string, Link>()
export function linkFor(code: string): Link {
  let l = links.get(code)
  if (!l) { l = new Link(code); links.set(code, l) }
  return l
}

/** how long a friend waits for the host's browser to answer */
let findMs = 15_000
export const findTimeout = () => findMs
/** tests shorten the wait */
export function setFindTimeout(ms: number) { findMs = ms }
