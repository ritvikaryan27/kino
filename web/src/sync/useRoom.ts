// Lane C — the browser's connection to the Room Durable Object: socket, re-join, clock sync.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { SYNC } from '../../../shared/protocol'
import type { ChatMsg, ClientMsg, Reaction, RoomEvent, RoomState, ServerMsg } from '../../../shared/protocol'
import { bestSample, sampleFromPong } from './clock'
import type { ClockSample } from './clock'

export interface RoomConn {
  connected: boolean
  error: string | null
  you: string | null
  state: RoomState | null
  chat: ChatMsg[]
  reactions: Reaction[]
  /** newest last; UI shows them as toasts */
  events: RoomEvent[]
  send: (m: ClientMsg) => void
  /** server clock estimate (ms) */
  serverNow: () => number
  clockOffsetMs: number
  rttMs: number
  /** v2: live 3D-lobby positions of other members (a mutable Map — read it inside useFrame, it is NOT React state) */
  positions: Map<string, LobbyPos>
}

export interface LobbyPos { x: number; z: number; ry: number; moving: boolean; at: number }

const EVENTS_KEEP = 20
const REACTIONS_KEEP = 2000
const PING_GAP_MS = 120
const RESYNC_MS = 30_000
const BACKOFF_MIN_MS = 500
const BACKOFF_MAX_MS = 8000

/**
 * `RoomConn.error` carries the server's error CODE ('full' | 'expired' | 'forbidden' | 'bad').
 * 'full' and 'expired' are final (no reconnect); the others clear after a few seconds.
 * This turns a code into a sentence for people.
 */
export function roomErrorText(error: string | null): string | null {
  switch (error) {
    case null: return null
    case 'full': return 'This room is full.'
    case 'expired': return 'This room has closed.'
    case 'forbidden': return 'Only the host can do that.'
    case 'bad': return 'That did not go through.'
    default: return error
  }
}

function readMemberId(code: string): string | undefined {
  try { return localStorage.getItem(`nj_member_${code}`) ?? undefined } catch { return undefined }
}
/** the audio language this browser picked for the room (written by the player, see player/lang.ts) */
function readLang(code: string): string | undefined {
  try { return localStorage.getItem(`nj_lang_${code}`) ?? undefined } catch { return undefined }
}
function saveMemberId(code: string, id: string) {
  try { localStorage.setItem(`nj_member_${code}`, id) } catch { /* private mode: rejoin as new */ }
}

interface Snap {
  connected: boolean
  error: string | null
  you: string | null
  state: RoomState | null
  chat: ChatMsg[]
  reactions: Reaction[]
  events: RoomEvent[]
  clockOffsetMs: number
  rttMs: number
}
const EMPTY: Snap = { connected: false, error: null, you: null, state: null, chat: [], reactions: [], events: [], clockOffsetMs: 0, rttMs: 0 }

export function useRoom(code: string, identity: { name: string; color: string; avatar?: string } | null): RoomConn {
  const [snap, setSnap] = useState<Snap>(EMPTY)
  const wsRef = useRef<WebSocket | null>(null)
  const offsetRef = useRef(0)
  const positionsRef = useRef(new Map<string, LobbyPos>())
  const name = identity?.name ?? null
  const color = identity?.color ?? null
  // v2 extras ride along on hello; kept in a ref so changing them never reconnects the socket
  const avatarRef = useRef<string | undefined>(identity?.avatar)
  avatarRef.current = identity?.avatar

  useEffect(() => {
    if (!code || name === null || color === null) return
    let disposed = false
    let fatal = false
    let ws: WebSocket | null = null
    let backoff = BACKOFF_MIN_MS
    let reconnectT: ReturnType<typeof setTimeout> | undefined
    let errorT: ReturnType<typeof setTimeout> | undefined
    let resyncT: ReturnType<typeof setInterval> | undefined
    let burstTs: ReturnType<typeof setTimeout>[] = []
    let pingId = 0
    let burst: ClockSample[] = []
    let burstIds = new Set<number>()
    let synced = false
    const patch = (p: Partial<Snap> | ((s: Snap) => Partial<Snap>)) => {
      if (!disposed) setSnap((s) => ({ ...s, ...(typeof p === 'function' ? p(s) : p) }))
    }
    const raw = (sock: WebSocket, m: ClientMsg) => { if (sock.readyState === WebSocket.OPEN) sock.send(JSON.stringify(m)) }

    const applyBurst = () => {
      const best = bestSample(burst)
      if (!best) return
      synced = true
      offsetRef.current = best.offset
      patch({ clockOffsetMs: Math.round(best.offset), rttMs: Math.round(best.rtt) })
    }
    const stopBurst = () => { burstTs.forEach(clearTimeout); burstTs = [] }
    const startBurst = (sock: WebSocket) => {
      stopBurst()
      burst = []
      burstIds = new Set()
      for (let i = 0; i < SYNC.PINGS; i++) {
        burstTs.push(setTimeout(() => {
          const id = ++pingId
          burstIds.add(id)
          raw(sock, { t: 'ping', id, c: Date.now() })
        }, i * PING_GAP_MS))
      }
      // late or lost pongs: settle with whatever came back
      burstTs.push(setTimeout(applyBurst, SYNC.PINGS * PING_GAP_MS + 1500))
    }

    const onMsg = (m: ServerMsg) => {
      switch (m.t) {
        case 'welcome':
          saveMemberId(code, m.you)
          if (!synced) {
            // rough first guess until the ping burst lands (ignores network delay)
            offsetRef.current = m.serverNow - Date.now()
          }
          patch({
            you: m.you, state: m.state, chat: m.chat.slice(-SYNC.CHAT_KEEP), reactions: m.reactions.slice(-REACTIONS_KEEP),
            error: null, clockOffsetMs: Math.round(offsetRef.current),
          })
          break
        case 'pong': {
          if (!burstIds.has(m.id)) break
          burstIds.delete(m.id)
          burst.push(sampleFromPong(m.c, m.s, Date.now()))
          if (burst.length >= SYNC.PINGS) applyBurst()
          break
        }
        case 'state':
          patch({ state: m.state })
          break
        case 'event':
          patch((s) => ({ events: [...s.events, m.ev].slice(-EVENTS_KEEP) }))
          break
        case 'chat':
          patch((s) => ({ chat: [...s.chat, m.msg].slice(-SYNC.CHAT_KEEP) }))
          break
        case 'react':
          patch((s) => ({ reactions: [...s.reactions, m.r].slice(-REACTIONS_KEEP) }))
          break
        case 'pos':
          positionsRef.current.set(m.id, { x: m.x, z: m.z, ry: m.ry, moving: m.moving, at: Date.now() })
          break
        case 'positions':
          for (const p of m.list) positionsRef.current.set(p.id, { x: p.x, z: p.z, ry: p.ry, moving: p.moving, at: Date.now() })
          break
        case 'error':
          clearTimeout(errorT)
          patch({ error: m.code })
          if (m.code === 'full' || m.code === 'expired') {
            fatal = true
            try { ws?.close() } catch { /* already closed */ }
          } else {
            errorT = setTimeout(() => patch((s) => (s.error === m.code ? { error: null } : {})), 4000)
          }
          break
      }
    }

    const connect = () => {
      if (disposed || fatal) return
      const proto = location.protocol === 'https:' ? 'wss' : 'ws'
      let sock: WebSocket
      try {
        sock = new WebSocket(`${proto}://${location.host}/api/rooms/${encodeURIComponent(code)}/ws`)
      } catch {
        scheduleReconnect()
        return
      }
      ws = sock
      wsRef.current = sock
      sock.onopen = () => {
        if (ws !== sock) return
        backoff = BACKOFF_MIN_MS
        const lang = readLang(code)
        raw(sock, { t: 'hello', name, color, memberId: readMemberId(code), ...(avatarRef.current ? { avatar: avatarRef.current } : {}), ...(lang ? { lang } : {}) })
        patch({ connected: true })
        startBurst(sock)
        resyncT = setInterval(() => startBurst(sock), RESYNC_MS)
      }
      sock.onmessage = (e) => {
        if (ws !== sock || typeof e.data !== 'string') return
        let m: ServerMsg
        try { m = JSON.parse(e.data) as ServerMsg } catch { return }
        if (m && typeof m === 'object' && 't' in m) onMsg(m)
      }
      sock.onerror = () => { try { sock.close() } catch { /* ignore */ } }
      sock.onclose = () => {
        if (ws !== sock) return
        ws = null
        wsRef.current = null
        clearInterval(resyncT)
        stopBurst()
        patch({ connected: false })
        scheduleReconnect()
      }
    }
    const scheduleReconnect = () => {
      if (disposed || fatal) return
      clearTimeout(reconnectT)
      reconnectT = setTimeout(connect, backoff)
      backoff = Math.min(backoff * 2, BACKOFF_MAX_MS)
    }
    // coming back from sleep / a dead network: retry right away instead of waiting out the backoff
    const onOnline = () => { if (!ws && !fatal) { backoff = BACKOFF_MIN_MS; clearTimeout(reconnectT); connect() } }
    window.addEventListener('online', onOnline)

    connect()
    return () => {
      disposed = true
      window.removeEventListener('online', onOnline)
      clearTimeout(reconnectT)
      clearTimeout(errorT)
      clearInterval(resyncT)
      stopBurst()
      const sock = ws
      ws = null
      wsRef.current = null
      if (sock) { sock.onclose = null; try { sock.close() } catch { /* ignore */ } }
      setSnap(EMPTY)
    }
  }, [code, name, color])

  const send = useCallback((m: ClientMsg) => {
    const sock = wsRef.current
    if (sock && sock.readyState === WebSocket.OPEN) sock.send(JSON.stringify(m))
  }, [])
  const serverNow = useCallback(() => Date.now() + offsetRef.current, [])

  return useMemo(() => ({ ...snap, send, serverNow, positions: positionsRef.current }), [snap, send, serverNow])
}
