// Demo rooms: the real room state machine (worker/src/room-logic.ts) running inside the host's browser,
// behind a fake WebSocket. Rooms are kept in localStorage so a refresh doesn't lose them.
// Friends on other devices reach the host's browser over a peer-to-peer link (./p2p), so a room works
// for everyone while the host has Kino open.
import {
  SYNC,
  type ChatMsg, type Media, type Reaction, type ServerMsg,
} from '../../../shared/protocol'
import {
  REACTIONS_CAP, acceptPos, createRoom, handle, join, leave, nextAlarm, parseClientMsg, positionsSnapshot, setMedia, tick,
  type PosEntry, type Result, type Room,
} from '../../../worker/src/room-logic'
import { CODE_RE, randomCode } from '../../../worker/src/words'
import { findTimeout, linkFor, serve, type RoomSummary } from './p2p'

interface Stored { room: Room; chat: ChatMsg[]; reactions: Reaction[] }

/** one connection into a room: this tab's socket or a friend's, relayed over the p2p link */
interface Conn {
  readonly host: boolean
  memberId: string | undefined
  deliver(data: string): void
  serverClose(code: number): void
}

const KEY = 'kino_demo_rooms'

function loadAll(): Record<string, Stored> {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') as Record<string, Stored> } catch { return {} }
}
function saveAll(all: Record<string, Stored>) {
  try { localStorage.setItem(KEY, JSON.stringify(all)) } catch { /* full or blocked: memory only */ }
}

export const isDemoHost = () => { try { return localStorage.getItem('kino_demo_host') === '1' } catch { return false } }

class Hub {
  conns = new Set<Conn>()
  positions = new Map<string, PosEntry>()
  private timer: ReturnType<typeof setTimeout> | undefined
  private unserve: () => void = () => {}
  data: Stored
  readonly code: string

  constructor(code: string, data: Stored) {
    this.code = code
    this.data = data
    this.schedule(data.room)
    const start = () => serve(code, {
      summary: () => this.summary(),
      connect: (c) => { this.conns.add(c) },
      message: (c, d) => this.message(c, d),
      disconnect: (c) => this.gone(c),
    })
    // one tab serves each room to friends; another tab of the same browser takes over when it closes
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined
    if (!locks) { this.unserve = start(); return }
    let stop: (() => void) | null = null
    let release: () => void = () => {}
    let dead = false
    void locks.request(`kino-serve-${code}`, () => {
      if (dead) return
      stop = start()
      return new Promise<void>((r) => { release = r })
    }).catch(() => { /* locks unavailable */ })
    this.unserve = () => { dead = true; stop?.(); release() }
  }

  summary(): RoomSummary {
    const s = this.data.room.state
    return {
      exists: true,
      title: s.media?.title ?? '',
      ...(s.media?.year !== undefined ? { year: s.media.year } : {}),
      phase: s.phase,
      members: s.members.filter((m) => m.online).length,
      expiresAt: s.expiresAt,
    }
  }

  private persist() {
    const all = loadAll()
    all[this.code] = this.data
    saveAll(all)
  }

  private schedule(room: Room) {
    clearTimeout(this.timer)
    const at = Math.min(room.state.expiresAt, nextAlarmSafe(room))
    this.timer = setTimeout(() => this.onAlarm(), Math.max(0, at - Date.now()))
  }

  private onAlarm() {
    const r = tick(this.data.room, Date.now())
    if (r.expired) return this.wipe()
    this.apply(r)
  }

  wipe() {
    clearTimeout(this.timer)
    for (const c of this.conns) { send(c, { t: 'error', code: 'expired', message: 'This room has closed.' }); c.serverClose(4000) }
    this.conns.clear()
    this.unserve()
    hubs.delete(this.code)
    const all = loadAll()
    delete all[this.code]
    saveAll(all)
  }

  private broadcast(msg: ServerMsg, except?: Conn) {
    const data = JSON.stringify(msg)
    for (const c of this.conns) if (c !== except && c.memberId) c.deliver(data)
  }

  apply(r: Result, from?: Conn) {
    this.data.room = r.room
    if (r.reply && from) send(from, r.reply)
    if (r.broadcast) this.broadcast({ t: 'state', state: r.room.state })
    for (const ev of r.events) this.broadcast({ t: 'event', ev })
    if (r.chat) {
      this.data.chat = [...this.data.chat, r.chat].slice(-SYNC.CHAT_KEEP)
      this.broadcast({ t: 'chat', msg: r.chat })
    }
    if (r.reaction) {
      if (this.data.reactions.length < REACTIONS_CAP) this.data.reactions.push(r.reaction)
      this.broadcast({ t: 'react', r: r.reaction })
    }
    if (r.changed || r.chat || r.reaction) this.persist()
    this.schedule(r.room)
  }

  message(c: Conn, data: string) {
    const msg = parseClientMsg(data)
    if (!msg) return send(c, { t: 'error', code: 'bad', message: 'Bad message.' })
    if (msg.t === 'ping') return send(c, { t: 'pong', id: msg.id, c: msg.c, s: Date.now() })
    const now = Date.now()
    if (now >= this.data.room.state.expiresAt) return this.wipe()

    if (msg.t === 'hello') {
      const r = join(this.data.room, msg, c.host, now, crypto.randomUUID(), c.memberId)
      if (!r.you) {
        if (r.reply) send(c, r.reply)
        c.serverClose(4002)
        return
      }
      for (const other of this.conns) if (other !== c && other.memberId === r.you) { other.memberId = undefined; this.conns.delete(other); other.serverClose(4001) }
      c.memberId = r.you
      send(c, { t: 'welcome', you: r.you, state: r.room.state, chat: this.data.chat, reactions: this.data.reactions, serverNow: Date.now() })
      send(c, { t: 'positions', list: positionsSnapshot(this.positions, r.room.state, now, r.you) })
      this.apply(r, c)
      return
    }
    if (!c.memberId) return send(c, { t: 'error', code: 'bad', message: 'Say hello first.' })
    if (msg.t === 'pos') {
      if (!acceptPos(this.positions.get(c.memberId)?.at, now)) return
      const { x, z, ry, moving } = msg
      this.positions.set(c.memberId, { x, z, ry, moving, at: now })
      this.broadcast({ t: 'pos', id: c.memberId, x, z, ry, moving }, c)
      return
    }
    this.apply(handle(this.data.room, c.memberId, msg, now), c)
  }

  gone(c: Conn) {
    this.conns.delete(c)
    const id = c.memberId
    c.memberId = undefined
    if (!id || [...this.conns].some((o) => o.memberId === id)) return
    this.positions.delete(id)
    this.apply(leave(this.data.room, id, Date.now()))
  }
}

const send = (c: Conn, msg: ServerMsg) => c.deliver(JSON.stringify(msg))

/** room-logic's nextAlarm, guarded so a missing deadline never spins */
function nextAlarmSafe(room: Room): number {
  const at = nextAlarm(room)
  return Number.isFinite(at) && at > 0 ? at : room.state.expiresAt
}

const hubs = new Map<string, Hub>()

/** this browser's copy of a room (it is the host's), or null */
function hubFor(code: string): Hub | null {
  const have = hubs.get(code)
  if (have) return have
  const stored = loadAll()[code]
  if (!stored) return null
  if (Date.now() >= stored.room.state.expiresAt) {
    const all = loadAll(); delete all[code]; saveAll(all)
    return null
  }
  const h = new Hub(code, stored)
  hubs.set(code, h)
  return h
}

/** start serving every live room this browser hosts, so friends can join while Kino is open */
export function serveStoredRooms() {
  for (const code of Object.keys(loadAll())) hubFor(code)
}

// ---------- the HTTP side (/api/rooms) ----------

export function createDemoRoom(media: Media): string {
  const all = loadAll()
  let code = randomCode()
  for (let i = 0; i < 20 && all[code]; i++) code = randomCode()
  const now = Date.now()
  all[code] = { room: createRoom(code, { ...media }, now + SYNC.ROOM_TTL_MS, now), chat: [], reactions: [] }
  saveAll(all)
  hubFor(code)
  return code
}

/** local room → its summary; otherwise ask the host's browser over the p2p link */
export async function demoRoomSummary(code: string): Promise<RoomSummary | null> {
  if (!CODE_RE.test(code)) return null
  const h = hubFor(code)
  if (h) return h.summary()
  return linkFor(code).find(findTimeout())
}

export function setDemoRoomMedia(code: string, media: Media): boolean {
  const h = hubFor(code)
  if (!h) return false
  h.apply(setMedia(h.data.room, media, Date.now()))
  return true
}

// ---------- the fake WebSocket ----------

type Handler<E> = ((ev: E) => void) | null
let sidSeq = 0

export class DemoSocket {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSING = 2
  static readonly CLOSED = 3
  readonly CONNECTING = 0
  readonly OPEN = 1
  readonly CLOSING = 2
  readonly CLOSED = 3

  readyState = 0
  readonly url: string
  onopen: Handler<Event> = null
  onmessage: Handler<MessageEvent> = null
  onclose: Handler<CloseEvent> = null
  onerror: Handler<Event> = null
  /** set when this tab hosts the room */
  private conn: Conn | null = null
  private hub: Hub | null
  /** set when the room lives in the host's browser elsewhere */
  private remote: { code: string; sid: string } | null = null

  constructor(url: string) {
    this.url = url
    const code = decodeURIComponent(/\/api\/rooms\/([^/]+)\/ws/.exec(url)?.[1] ?? '').toUpperCase()
    this.hub = CODE_RE.test(code) ? hubFor(code) : null
    if (this.hub) {
      const hub = this.hub
      setTimeout(() => {
        if (this.readyState !== 0) return
        this.conn = {
          host: isDemoHost(),
          memberId: undefined,
          deliver: (data) => this.frame(data),
          serverClose: (c) => this.closed(c),
        }
        hub.conns.add(this.conn)
        this.opened()
      }, 20)
      return
    }
    if (!CODE_RE.test(code)) { setTimeout(() => this.notFound(), 20); return }
    const link = linkFor(code)
    void link.find(findTimeout()).then((summary) => {
      if (this.readyState !== 0) return
      const sid = `${Date.now().toString(36)}-${++sidSeq}-${Math.random().toString(36).slice(2, 8)}`
      if (!summary || !link.open(sid, { onFrame: (d) => this.frame(d), onClosed: (c) => this.closed(c) })) return this.notFound()
      this.remote = { code, sid }
      this.opened()
    })
  }

  private opened() {
    this.readyState = 1
    this.onopen?.(new Event('open'))
  }

  private notFound() {
    if (this.readyState === 3) return
    this.readyState = 1
    this.frame(JSON.stringify({ t: 'error', code: 'expired', message: 'This room has closed.' } satisfies ServerMsg))
    this.closed(4000)
  }

  private frame(data: string) {
    if (this.readyState !== 1) return
    setTimeout(() => { if (this.readyState === 1) this.onmessage?.(new MessageEvent('message', { data })) }, 0)
  }

  /** closed by the room (or the link dropped) */
  private closed(code: number) {
    if (this.readyState === 3) return
    if (this.conn) this.hub?.conns.delete(this.conn)
    // after any frames already queued (e.g. the 'expired' error), so the page sees them first
    setTimeout(() => {
      if (this.readyState === 3) return
      this.readyState = 3
      this.onclose?.(new CloseEvent('close', { code }))
    }, 0)
  }

  send(data: string) {
    if (this.readyState !== 1) return
    if (this.conn && this.hub) { const hub = this.hub, conn = this.conn; setTimeout(() => hub.message(conn, data), 0) }
    else if (this.remote) linkFor(this.remote.code).send(this.remote.sid, data)
  }

  /** closed by the page */
  close() {
    if (this.readyState === 3) return
    this.readyState = 3
    if (this.conn && this.hub) this.hub.gone(this.conn)
    if (this.remote) linkFor(this.remote.code).close(this.remote.sid)
    setTimeout(() => this.onclose?.(new CloseEvent('close', { code: 1000 })), 0)
  }

  addEventListener() { /* useRoom only uses the on* handlers */ }
  removeEventListener() { /* see addEventListener */ }
}
