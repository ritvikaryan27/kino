// STUB — owned by lane C. Replace me.
import type { ChatMsg, ClientMsg, Reaction, RoomEvent, RoomState } from '../../../shared/protocol'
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
}
export function useRoom(_code: string, _identity: { name: string; color: string } | null): RoomConn {
  return { connected: false, error: null, you: null, state: null, chat: [], reactions: [], events: [], send: () => {}, serverNow: () => Date.now(), clockOffsetMs: 0, rttMs: 0 }
}
