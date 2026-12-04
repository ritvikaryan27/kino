// Dev harness only (not imported by the app): AfterCredits with a fake RoomConn. To view: copy web/index.html to web/wrapped-dev.html pointing at /src/wrapped/dev/main.tsx and run `vite web`.
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { useState } from 'react'
import AfterCredits from '../AfterCredits'
import type { RoomConn } from '../../sync/useRoom'
import type { ClientMsg, Member, Reaction, RoomState } from '../../../../shared/protocol'
import '../../styles/tokens.css'

const mem = (id: string, name: string, color: string, role: 'host' | 'guest' = 'guest'): Member => ({ id, name, color, role, ready: true, buffering: false, bufferPct: 0, driftMs: 0, online: true })
const members = [mem('sid', 'Sid', '#B8A6D9', 'host'), mem('rahul', 'Rahul', '#7CC4F2'), mem('priya', 'Priya', '#FF8FA3'), mem('aman', 'Aman', '#FFC75F')]
const kinds = ['nj_lol', 'nj_heart', 'fire_scene', 'nj_scream', 'gif', 'laugh', 'plot_twist']
const reactions: Reaction[] = []
for (let i = 0; i < 402; i++) {
  const m = members[(i * 7 + (i % 5)) % 4]!
  const pos = i < 60 ? 5880 + i * 1.5 : (i * 997) % 8640
  const kind = i < 60 ? 'nj_lol' : kinds[i % kinds.length]!
  reactions.push({ by: m.id, name: m.name, kind, pos, at: 0, ...(kind === 'gif' ? { gif: { id: i % 3 ? 'g1' : 'g2', title: i % 3 ? 'Called it' : 'No way', url: '', w: 1, h: 1 } } : {}) })
}

function Dev() {
  const [ratings, setRatings] = useState<RoomState['ratings']>({ rahul: { stars: 5, tags: [], at: 0 }, priya: { stars: 4, tags: [], at: 0 }, aman: { stars: 4.5, tags: [], at: 0 } })
  const state: RoomState = {
    code: 'FRIDAY-OWL', createdAt: 0, expiresAt: 0, controls: 'everyone', phase: 'ended',
    media: { fileId: 'f', title: 'Casino Royale', year: 2006, videoUrl: '', durationSec: 8640 },
    playback: { paused: true, pos: 8640, at: 0, rate: 1 }, waitingFor: [], members, ratings,
  }
  const room: RoomConn = {
    connected: true, error: null, you: 'sid', state, chat: [], reactions, events: [],
    send: (m: ClientMsg) => { if (m.t === 'rate') setRatings((r) => ({ ...r, sid: { stars: m.stars, tags: m.tags, at: Date.now() } })) },
    serverNow: () => Date.now(), clockOffsetMs: 0, rttMs: 0, positions: new Map(),
  }
  return <AfterCredits room={room} isHost={new URLSearchParams(location.search).get('guest') === null} />
}
createRoot(document.getElementById('root')!).render(<BrowserRouter><Dev /></BrowserRouter>)
