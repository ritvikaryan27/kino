// Dev-only fake RoomConn: 3 friends wander the lobby, react, sit; 'start' → countdown → playing.
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ClientMsg, Member, Reaction, RoomState } from '../../../../../shared/protocol'
import type { LobbyPos, RoomConn } from '../../../sync/useRoom'
import { LAYOUT } from '../../world/layout'

const base = (m: Partial<Member> & Pick<Member, 'id' | 'name' | 'color'>): Member => ({
  role: 'guest', ready: true, buffering: false, bufferPct: 0, driftMs: 0, online: true, ...m,
})

export function useMockRoom(code: string, me: { name: string; color: string } | null, opts: { host?: boolean; phase?: RoomState['phase'] } = {}): RoomConn {
  const positions = useRef(new Map<string, LobbyPos>()).current
  const [state, setState] = useState<RoomState>(() => ({
    code, createdAt: Date.now(), expiresAt: Date.now() + 3600e3, controls: 'everyone', phase: opts.phase ?? 'lobby',
    media: null, playback: { paused: true, pos: 0, at: Date.now(), rate: 1 }, waitingFor: [],
    members: [
      base({ id: 'b1', name: 'Arjun', color: '#5AB8FF', avatar: 'a2', role: opts.host ? 'guest' : 'host', place: 'lobby', snack: 'cola' }),
      base({ id: 'b2', name: 'Meera K', color: '#FF8FC8', avatar: 'a5', place: 'hall', seat: 'C5', snack: 'popcorn' }),
      base({ id: 'b3', name: 'Zoya', color: '#4FD6A5', avatar: 'a7', place: 'lobby' }),
    ],
  }))
  const [reactions, setReactions] = useState<Reaction[]>([])
  const connected = !!me

  useEffect(() => {
    if (!me) return
    setState((s) => s.members.some((m) => m.id === 'me') ? s : ({
      ...s, members: [...s.members, base({ id: 'me', name: me.name, color: me.color, role: opts.host ? 'host' : 'guest', place: 'outside' })],
    }))
  }, [me, opts.host])

  // bots wander
  useEffect(() => {
    const seat = LAYOUT.seats.C5
    positions.set('b2', { x: seat.x, z: seat.z, ry: seat.ry ?? 0, moving: false, at: Date.now() })
    const bots = ['b1', 'b3'].map((id, i) => ({ id, x: -3 + i * 6, z: 0, tx: 0, tz: 0, ry: 0 }))
    let tick = 0
    const t = setInterval(() => {
      tick++
      for (const b of bots) {
        if (tick % 30 === 0 || (b.tx === 0 && b.tz === 0)) { b.tx = -8 + Math.random() * 16; b.tz = -8 + Math.random() * 12 }
        const dx = b.tx - b.x
        const dz = b.tz - b.z
        const l = Math.hypot(dx, dz)
        const moving = l > 0.2
        if (moving) { b.x += (dx / l) * Math.min(l, 0.3); b.z += (dz / l) * Math.min(l, 0.3); b.ry = Math.atan2(-dx, -dz) }
        positions.set(b.id, { x: b.x, z: b.z, ry: b.ry, moving, at: Date.now() })
      }
      if (tick % 40 === 20) setReactions((r) => [...r, { by: 'b1', name: 'Arjun', kind: 'nj_lol', pos: 0, at: Date.now() }])
    }, 100)
    return () => clearInterval(t)
  }, [positions])

  const send = (m: ClientMsg) => {
    if (m.t === 'pos') return
    console.debug('[mock send]', m)
    setState((s) => {
      const upd = (p: Partial<Member>) => ({ ...s, members: s.members.map((x) => x.id === 'me' ? { ...x, ...p } : x) })
      switch (m.t) {
        case 'seat': return upd({ seat: m.seat ?? undefined })
        case 'snack': return upd({ snack: m.snack ?? undefined })
        case 'avatar': return upd({ avatar: m.avatar })
        case 'place': return upd({ place: m.place })
        case 'start':
          setTimeout(() => setState((x) => ({ ...x, phase: 'playing' })), 3000)
          return { ...s, phase: 'countdown', countdownEndsAt: Date.now() + 3000 }
        default: return s
      }
    })
  }
  // a guest's host starts after a while
  useEffect(() => {
    if (opts.host) return
    const t = setTimeout(() => setState((s) => s.members.find((m) => m.id === 'me')?.seat ? { ...s, phase: 'countdown' } : s), 60000)
    return () => clearTimeout(t)
  }, [opts.host, state.members])

  return useMemo(() => ({
    connected, error: null, you: connected ? 'me' : null, state: connected ? state : null, chat: [], reactions, events: [],
    send, serverNow: () => Date.now(), clockOffsetMs: 0, rttMs: 0, positions,
  }), [connected, state, reactions, positions]) // eslint-disable-line react-hooks/exhaustive-deps
}
