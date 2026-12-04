// Manual check page for the 3D world (not registered in App.tsx): orbit camera + CinemaWorld + a few toggles.
import { useState } from 'react'
import { Canvas } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import CinemaWorld from './CinemaWorld'
import type { CinemaWorldProps } from '../contract'

const VIEWS: Record<string, { pos: [number, number, number]; target: [number, number, number] }> = {
  street: { pos: [6, 4.5, 22], target: [0, 3.5, 6] },
  lobby: { pos: [0, 4.4, 5.4], target: [0, 0.8, -4] },
  hall: { pos: [0, 6, -11], target: [0, 2, -26] },
  top: { pos: [0, 60, 0], target: [0, 0, -10] },
  snacks: { pos: [-2.5, 3.4, 1.5], target: [-8.5, 1.2, -2] },
  cashier: { pos: [2.5, 3.4, 1.5], target: [8.5, 1.2, -2] },
}
const HL: CinemaWorldProps['highlight'][] = [null, 'doors', 'cashier', 'snacks', 'hallDoor', 'seats']

export default function Preview() {
  const [view, setView] = useState('street')
  const [quality, setQuality] = useState<'high' | 'low'>('high')
  const [dim, setDim] = useState(0)
  const [open, setOpen] = useState(false)
  const [hl, setHl] = useState(0)
  const v = VIEWS[view]
  return (
    <div style={{ position: 'fixed', inset: 0, background: '#141033' }}>
      <Canvas key={view} camera={{ position: v.pos, fov: 50, near: 0.1, far: 200 }} dpr={[1, 2]} onCreated={({ gl }) => { (window as unknown as { __gl: unknown }).__gl = gl }}>
        <OrbitControls target={v.target} />
        <CinemaWorld
          quality={quality}
          movieTitle="The Grand Budapest Hotel"
          roomCode="K7PQ"
          seatTaken={{ C5: '#FF6B5A', C6: '#4FD6A5', D3: '#FFC56B' }}
          highlight={HL[hl]}
          hallDim={dim}
          lobbyDoorsOpen={open}
          hallDoorsOpen={open}
        />
      </Canvas>
      <div style={{ position: 'absolute', top: 8, left: 8, display: 'flex', gap: 6, flexWrap: 'wrap', font: '13px system-ui' }}>
        {Object.keys(VIEWS).map((k) => (
          <button key={k} onClick={() => setView(k)}>{k}</button>
        ))}
        <button onClick={() => setOpen((o) => !o)}>doors {open ? 'open' : 'shut'}</button>
        <button onClick={() => setDim((d) => (d ? 0 : 1))}>dim {dim}</button>
        <button onClick={() => setQuality((q) => (q === 'high' ? 'low' : 'high'))}>{quality}</button>
        <button onClick={() => setHl((h) => (h + 1) % HL.length)}>hl {String(HL[hl])}</button>
      </div>
    </div>
  )
}
