// The whole KINO cinema: night street → lobby → Hall 1, laid out along −z exactly as LAYOUT (./layout.ts).
// Rendered inside the flow lane's <Canvas>. Sets scene background + fog.
import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { CinemaWorldProps } from '../contract'
import { C } from './kit'
import { LAYOUT, floorY } from './layout'
import { Street } from './Street'
import { Lobby } from './Lobby'
import { Hall } from './Hall'

type Target = NonNullable<CinemaWorldProps['highlight']>

/** where the pulsing checkpoint ring sits for each objective */
export function targetPos(t: Target): [number, number] {
  switch (t) {
    case 'doors':
      return [LAYOUT.doors[0].at.x, LAYOUT.doors[0].at.z + 1.2]
    case 'cashier':
      return [LAYOUT.cashier.x, LAYOUT.cashier.z]
    case 'snacks':
      return [LAYOUT.snacks.x, LAYOUT.snacks.z]
    case 'hallDoor':
      return [LAYOUT.hallDoor.x, LAYOUT.hallDoor.z]
    case 'seats':
      return [0, -17.6]
  }
}

/** pulsing floor ring + soft beam on whatever the player should walk to next */
function Highlight({ target }: { target: CinemaWorldProps['highlight'] }) {
  const g = useRef<THREE.Group>(null)
  const ring = useMemo(() => new THREE.MeshBasicMaterial({ color: C.mint, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }), [])
  const beam = useMemo(() => new THREE.MeshBasicMaterial({ color: C.mint, transparent: true, opacity: 0.12, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }), [])
  const ringGeo = useMemo(() => new THREE.RingGeometry(0.55, 0.72, 40).rotateX(-Math.PI / 2), [])
  const beamGeo = useMemo(() => new THREE.CylinderGeometry(0.6, 0.6, 3, 24, 1, true), [])
  useFrame(({ clock }) => {
    if (!g.current) return
    const t = clock.elapsedTime
    const k = (t * 0.9) % 1
    g.current.children[0].scale.setScalar(1 + k * 0.6)
    ring.opacity = 0.9 * (1 - k)
    g.current.children[1].scale.setScalar(1 + 0.08 * Math.sin(t * 3))
  })
  if (!target) return null
  const [x, z] = targetPos(target)
  return (
    <group ref={g} position={[x, floorY(x, z) + 0.03, z]}>
      <mesh geometry={ringGeo} material={ring} />
      <mesh geometry={ringGeo} material={ring} />
      <mesh geometry={beamGeo} material={beam} position={[0, 1.5, 0]} />
    </group>
  )
}

/** global fill light; it sinks with the hall lights so a dimmed hall really goes dark */
function Ambient({ hallDim }: { hallDim: number }) {
  const hemi = useRef<THREE.HemisphereLight>(null)
  const amb = useRef<THREE.AmbientLight>(null)
  const k = useRef(hallDim)
  useFrame((_, dt) => {
    k.current = THREE.MathUtils.damp(k.current, hallDim, 2.2, dt)
    if (hemi.current) hemi.current.intensity = 1.1 * (1 - 0.7 * k.current)
    if (amb.current) amb.current.intensity = 0.35 * (1 - 0.7 * k.current)
  })
  return (
    <>
      <hemisphereLight ref={hemi} args={['#6C5BB8', '#2A1838', 1.1]} />
      <ambientLight ref={amb} color="#4A3C80" intensity={0.35} />
    </>
  )
}

export default function CinemaWorld({ quality, movieTitle, roomCode, seatTaken, highlight, hallDim, lobbyDoorsOpen, hallDoorsOpen }: CinemaWorldProps) {
  const low = quality === 'low'
  return (
    <group>
      <color attach="background" args={[C.night]} />
      <fog attach="fog" args={[C.night, 26, low ? 70 : 95]} />
      <Ambient hallDim={hallDim} />
      {/* moonlight */}
      <directionalLight color="#9DB2FF" position={[12, 20, 18]} intensity={0.6} />
      <Street movieTitle={movieTitle} roomCode={roomCode} open={lobbyDoorsOpen} low={low} />
      <Lobby movieTitle={movieTitle} roomCode={roomCode} low={low} />
      <Hall
        movieTitle={movieTitle}
        roomCode={roomCode}
        seatTaken={seatTaken}
        hallDim={hallDim}
        open={hallDoorsOpen}
        pulseSeats={highlight === 'seats'}
        low={low}
      />
      <Highlight target={highlight} />
    </group>
  )
}
