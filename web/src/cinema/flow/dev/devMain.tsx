import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../../../styles/tokens.css'
import CinemaIntro from '../../CinemaIntro'
import type { Identity } from '../../contract'
import { useMockRoom } from './mockRoom'
import { LAYOUT } from '../../world/layout'
import { Canvas } from '@react-three/fiber'
void Canvas
const q = new URLSearchParams(location.search)
;(window as any).__LAYOUT = LAYOUT
function App() {
  const [id, setId] = useState<Identity | null>(q.get('id') ? { name: 'Sid', color: '#FF6B5A', avatar: q.get('id')! } : null)
  const [done, setDone] = useState<string | null>(null)
  const room = useMockRoom('NJ4K7Q', id, { host: q.get('host') === '1', phase: (q.get('phase') as any) ?? 'lobby' })
  if (done) return <h1 style={{ padding: 40 }}>{done}</h1>
  return <CinemaIntro code="NJ4K7Q" title="Spirited Away" identity={id} onIdentity={setId} room={room} isHost={q.get('host') === '1'} onSkip={() => setDone('SKIPPED')} onEnterPlayer={() => setDone('ENTER PLAYER')} />
}
createRoot(document.getElementById('root')!).render(<App />)
