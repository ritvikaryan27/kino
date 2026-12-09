// The link between a demo room's host and friends (no server of our own). Messages travel through
// public relays (./relay); the host's browser runs the room and friends' browsers pass their room
// messages to it and back. The room code is the shared secret, so only people with the link connect.
import { relayTransport } from './relay'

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

let open: (code: string) => Transport = relayTransport
/** tests swap in an in-memory transport */
export function setTransportFactory(f: (code: string) => Transport) { open = f }

/** 3D walk-in positions are frequent; send at most one per person every POS_MS (always the latest) */
const POS_MS = 200
function thinPositions(send: (data: string) => void): (data: string) => void {
  const slots = new Map<string, { last: number; pending: string | null; timer?: ReturnType<typeof setTimeout> }>()
  return (data) => {
    if (!data.startsWith('{"t":"pos"')) return send(data)
    const who = /"id":"([^"]+)"/.exec(data)?.[1] ?? ''
    let slot = slots.get(who)
    if (!slot) { slot = { last: 0, pending: null }; slots.set(who, slot) }
    const now = Date.now()
    if (now - slot.last >= POS_MS && !slot.timer) { slot.last = now; send(data); return }
    slot.pending = data
    if (slot.timer) return
    const sl = slot
    sl.timer = setTimeout(() => {
      sl.timer = undefined
      sl.last = Date.now()
      if (sl.pending) { const d = sl.pending; sl.pending = null; send(d) }
    }, Math.max(0, POS_MS - (now - sl.last)))
  }
}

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
        deliver: thinPositions((data) => t.send({ k: 'msg', sid: w.sid, data }, from)),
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
  private senders = new Map<string, (data: string) => void>()
  private readonly code: string

  constructor(code: string) { this.code = code }

  private start() {
    if (this.t) return this.t
    const t = (this.t = open(this.code))
    t.onPeerJoin((peer) => t.send({ k: 'ask' }, peer))
    t.onPeerLeave((peer) => {
      if (peer !== this.host) return
      this.host = null
      for (const [sid, s] of this.socks) { this.socks.delete(sid); this.senders.delete(sid); s.onClosed(1006) }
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
      else if (w.k === 'close') { this.socks.delete(w.sid); this.senders.delete(w.sid); s.onClosed(w.code ?? 1000) }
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
      // ask now and keep asking: the host may still be connecting to the relays
      const ask = () => { if (!done) this.t?.send({ k: 'ask' }) }
      ask()
      const again = setInterval(ask, 3000)
      setTimeout(() => { clearInterval(again); this.waiters = this.waiters.filter((f) => f !== fin); fin(null) }, ms)
      this.waiters.push(() => clearInterval(again))
    })
  }

  open(sid: string, s: GuestSock): boolean {
    if (!this.t || !this.host) return false
    this.socks.set(sid, s)
    const t = this.t
    this.senders.set(sid, thinPositions((data) => { if (this.host && this.socks.has(sid)) t.send({ k: 'msg', sid, data }, this.host) }))
    t.send({ k: 'open', sid }, this.host)
    return true
  }

  send(sid: string, data: string) {
    if (this.socks.has(sid)) this.senders.get(sid)?.(data)
  }

  close(sid: string) {
    this.senders.delete(sid)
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
let findMs = 20_000
export const findTimeout = () => findMs
/** tests shorten the wait */
export function setFindTimeout(ms: number) { findMs = ms }
