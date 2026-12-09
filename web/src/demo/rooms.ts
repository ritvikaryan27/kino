// Demo rooms: the real room state machine (worker/src/room-logic.ts) running inside the browser,
// behind a fake WebSocket. Rooms are kept in localStorage so a refresh doesn't lose them.
// One browser tab = one room server; other devices can't join a demo room.
import {
  SYNC,
  type ChatMsg, type Media, type Reaction, type ServerMsg,
} from '../../../shared/protocol'
import {
  REACTIONS_CAP, acceptPos, createRoom, handle, join, leave, nextAlarm, parseClientMsg, positionsSnapshot, setMedia, tick,
  type PosEntry, type Result, type Room,
} from '../../../worker/src/room-logic'
import { CODE_RE, randomCode } from '../../../worker/src/words'

interface Stored { room: Room; chat: ChatMsg[]; reactions: Reaction[] }

const KEY = 'kino_demo_rooms'

function loadAll(): Record<string, Stored> {
  try { return JSON.parse(localStorage.getItem(KEY) || '{}') as Record<string, Stored> } catch { return {} }
}
function saveAll(all: Record<string, Stored>) {
  try { localStorage.setItem(KEY, JSON.stringify(all)) } catch { /* full or blocked: memory only */ }
}

class Hub {
  sockets = new Set<DemoSocket>()
  positions = new Map<string, PosEntry>()
  private timer: ReturnType<typeof setTimeout> | undefined
  data: Stored
  readonly code: string

  constructor(code: string, data: Stored) {
    this.code = code
    this.data = data
    this.schedule(data.room)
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
    for (const s of this.sockets) { s.deliver({ t: 'error', code: 'expired', message: 'This room has closed.' }); s.serverClose(4000) }
    this.sockets.clear()
    hubs.delete(this.code)
    const all = loadAll()
    delete all[this.code]
    saveAll(all)
  }

  private broadcast(msg: ServerMsg, except?: DemoSocket) {
    for (const s of this.sockets) if (s !== except && s.memberId) s.deliver(msg)
  }

  apply(r: Result, from?: DemoSocket) {
    this.data.room = r.room
    if (r.reply && from) from.deliver(r.reply)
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

  message(sock: DemoSocket, data: string) {
    const msg = parseClientMsg(data)
    if (!msg) return sock.deliver({ t: 'error', code: 'bad', message: 'Bad message.' })
    if (msg.t === 'ping') return sock.deliver({ t: 'pong', id: msg.id, c: msg.c, s: Date.now() })
    const now = Date.now()
    if (now >= this.data.room.state.expiresAt) return this.wipe()

    if (msg.t === 'hello') {
      const r = join(this.data.room, msg, isDemoHost(), now, crypto.randomUUID(), sock.memberId)
      if (!r.you) {
        if (r.reply) sock.deliver(r.reply)
        sock.serverClose(4002)
        return
      }
      for (const other of this.sockets) if (other !== sock && other.memberId === r.you) { other.memberId = undefined; other.serverClose(4001) }
      sock.memberId = r.you
      sock.deliver({ t: 'welcome', you: r.you, state: r.room.state, chat: this.data.chat, reactions: this.data.reactions, serverNow: Date.now() })
      sock.deliver({ t: 'positions', list: positionsSnapshot(this.positions, r.room.state, now, r.you) })
      this.apply(r, sock)
      return
    }
    if (!sock.memberId) return sock.deliver({ t: 'error', code: 'bad', message: 'Say hello first.' })
    if (msg.t === 'pos') {
      if (!acceptPos(this.positions.get(sock.memberId)?.at, now)) return
      const { x, z, ry, moving } = msg
      this.positions.set(sock.memberId, { x, z, ry, moving, at: now })
      this.broadcast({ t: 'pos', id: sock.memberId, x, z, ry, moving }, sock)
      return
    }
    this.apply(handle(this.data.room, sock.memberId, msg, now), sock)
  }

  gone(sock: DemoSocket) {
    this.sockets.delete(sock)
    const id = sock.memberId
    sock.memberId = undefined
    if (!id || [...this.sockets].some((s) => s.memberId === id)) return
    this.positions.delete(id)
    this.apply(leave(this.data.room, id, Date.now()))
  }
}

/** room-logic's nextAlarm, guarded so a missing deadline never spins */
function nextAlarmSafe(room: Room): number {
  const at = nextAlarm(room)
  return Number.isFinite(at) && at > 0 ? at : room.state.expiresAt
}

const hubs = new Map<string, Hub>()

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

// ---------- the HTTP side (/api/rooms) ----------

export function createDemoRoom(media: Media): string {
  const all = loadAll()
  let code = randomCode()
  for (let i = 0; i < 20 && all[code]; i++) code = randomCode()
  const now = Date.now()
  all[code] = { room: createRoom(code, { ...media }, now + SYNC.ROOM_TTL_MS, now), chat: [], reactions: [] }
  saveAll(all)
  return code
}

export function demoRoomSummary(code: string) {
  if (!CODE_RE.test(code)) return null
  const h = hubFor(code)
  if (!h) return null
  const s = h.data.room.state
  return {
    exists: true as const,
    title: s.media?.title ?? '',
    ...(s.media?.year !== undefined ? { year: s.media.year } : {}),
    phase: s.phase,
    members: s.members.filter((m) => m.online).length,
    expiresAt: s.expiresAt,
  }
}

export function setDemoRoomMedia(code: string, media: Media): boolean {
  const h = hubFor(code)
  if (!h) return false
  h.apply(setMedia(h.data.room, media, Date.now()))
  return true
}

// ---------- the fake WebSocket ----------

export const isDemoHost = () => { try { return localStorage.getItem('kino_demo_host') === '1' } catch { return false } }

type Handler<E> = ((ev: E) => void) | null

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
  memberId: string | undefined
  onopen: Handler<Event> = null
  onmessage: Handler<MessageEvent> = null
  onclose: Handler<CloseEvent> = null
  onerror: Handler<Event> = null
  private hub: Hub | null

  constructor(url: string) {
    this.url = url
    const code = decodeURIComponent(/\/api\/rooms\/([^/]+)\/ws/.exec(url)?.[1] ?? '').toUpperCase()
    this.hub = hubFor(code)
    setTimeout(() => {
      if (this.readyState !== 0) return
      if (!this.hub) {
        this.readyState = 1
        this.deliver({ t: 'error', code: 'expired', message: 'This room has closed.' })
        setTimeout(() => this.serverClose(4000), 0)
        return
      }
      this.hub.sockets.add(this)
      this.readyState = 1
      this.onopen?.(new Event('open'))
    }, 20)
  }

  send(data: string) {
    if (this.readyState !== 1) return
    const hub = this.hub
    if (hub) setTimeout(() => hub.message(this, data), 0)
  }

  deliver(msg: ServerMsg) {
    if (this.readyState !== 1) return
    const data = JSON.stringify(msg)
    setTimeout(() => { if (this.readyState === 1) this.onmessage?.(new MessageEvent('message', { data })) }, 0)
  }

  /** closed by the "server" */
  serverClose(code: number) {
    if (this.readyState === 3) return
    this.readyState = 3
    this.hub?.sockets.delete(this)
    setTimeout(() => this.onclose?.(new CloseEvent('close', { code })), 0)
  }

  /** closed by the page */
  close() {
    if (this.readyState === 3) return
    this.readyState = 3
    this.hub?.gone(this)
    setTimeout(() => this.onclose?.(new CloseEvent('close', { code: 1000 })), 0)
  }

  addEventListener() { /* useRoom only uses the on* handlers */ }
  removeEventListener() { /* see addEventListener */ }
}
