// Chunky procedural low-poly character: idle breathe, walk cycle, sit. Faces −z at rotation 0.
import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { RoundedBox } from '@react-three/drei'
import type { Group } from 'three'
import type { SnackId } from '../../../../shared/protocol'
import type { Look } from './looks'

/** mutable animation input — written by controllers every frame, never React state */
export interface AnimState { moving: boolean; sit: number }

const M = ({ c, rough = 0.8 }: { c: string; rough?: number }) => <meshStandardMaterial color={c} roughness={rough} flatShading />

function Hair({ look }: { look: Look }) {
  const c = look.hairColor
  switch (look.hair) {
    case 'curly':
      return (
        <group position={[0, 0.2, 0.02]}>
          {[[-0.15, 0, 0], [0, 0.04, 0], [0.15, 0, 0], [-0.08, 0.02, 0.12], [0.08, 0.02, 0.12], [-0.16, -0.08, 0.1], [0.16, -0.08, 0.1], [0, 0, 0.16]].map((p, i) => (
            <mesh key={i} position={p as [number, number, number]}><icosahedronGeometry args={[0.11, 0]} /><M c={c} /></mesh>
          ))}
        </group>
      )
    case 'cap':
      return (
        <group position={[0, 0.17, 0]}>
          <mesh><cylinderGeometry args={[0.23, 0.24, 0.12, 8]} /><M c={c} /></mesh>
          <mesh position={[0, -0.04, -0.2]}><boxGeometry args={[0.36, 0.03, 0.2]} /><M c={c} /></mesh>
        </group>
      )
    case 'braid':
      return (
        <group>
          <mesh position={[0, 0.17, 0.03]}><boxGeometry args={[0.44, 0.12, 0.42]} /><M c={c} /></mesh>
          {[0, 1, 2].map((i) => (
            <mesh key={i} position={[0, -0.02 - i * 0.13, 0.25]}><icosahedronGeometry args={[0.07 - i * 0.008, 0]} /><M c={c} /></mesh>
          ))}
        </group>
      )
    case 'short':
      return <mesh position={[0, 0.18, 0.03]}><boxGeometry args={[0.44, 0.1, 0.42]} /><M c={c} /></mesh>
    case 'bob':
      return (
        <group>
          <mesh position={[0, 0.15, 0.03]}><boxGeometry args={[0.46, 0.16, 0.44]} /><M c={c} /></mesh>
          <mesh position={[-0.22, -0.02, 0.04]}><boxGeometry args={[0.06, 0.3, 0.36]} /><M c={c} /></mesh>
          <mesh position={[0.22, -0.02, 0.04]}><boxGeometry args={[0.06, 0.3, 0.36]} /><M c={c} /></mesh>
          <mesh position={[0, -0.02, 0.22]}><boxGeometry args={[0.44, 0.3, 0.06]} /><M c={c} /></mesh>
        </group>
      )
    case 'buzz':
      return <mesh position={[0, 0.19, 0.02]}><boxGeometry args={[0.42, 0.04, 0.4]} /><M c={c} /></mesh>
    case 'hijab':
      return (
        <group>
          <mesh position={[0, 0.06, 0.03]}><boxGeometry args={[0.48, 0.46, 0.44]} /><M c={c} /></mesh>
          <mesh position={[0, -0.24, 0.02]}><cylinderGeometry args={[0.2, 0.28, 0.18, 8]} /><M c={c} /></mesh>
        </group>
      )
    case 'ginger':
      return (
        <group>
          <mesh position={[0, 0.17, 0.02]}><boxGeometry args={[0.45, 0.13, 0.43]} /><M c={c} /></mesh>
          <mesh position={[0.1, 0.24, -0.12]} rotation={[0.4, 0, 0.3]}><boxGeometry args={[0.2, 0.06, 0.16]} /><M c={c} /></mesh>
        </group>
      )
  }
}

export function SnackProp({ snack }: { snack: SnackId }) {
  switch (snack) {
    case 'popcorn':
      return (
        <group>
          <mesh position={[0, 0.1, 0]}><cylinderGeometry args={[0.1, 0.07, 0.2, 8]} /><M c="#e8453c" /></mesh>
          <mesh position={[0, 0.21, 0]}><icosahedronGeometry args={[0.1, 0]} /><M c="#ffe9a8" /></mesh>
        </group>
      )
    case 'cola':
      return (
        <group>
          <mesh position={[0, 0.1, 0]}><cylinderGeometry args={[0.07, 0.055, 0.2, 8]} /><M c="#c8202a" /></mesh>
          <mesh position={[0.02, 0.25, 0]} rotation={[0, 0, 0.2]}><cylinderGeometry args={[0.01, 0.01, 0.14, 4]} /><M c="#ffffff" /></mesh>
        </group>
      )
    case 'nachos':
      return (
        <group>
          <mesh position={[0, 0.04, 0]}><boxGeometry args={[0.22, 0.06, 0.16]} /><M c="#2b2b2b" /></mesh>
          <mesh position={[0, 0.1, 0]} rotation={[0.2, 0.4, 0]}><coneGeometry args={[0.08, 0.1, 3]} /><M c="#ffc94a" /></mesh>
          <mesh position={[0.05, 0.1, 0.03]} rotation={[-0.3, 0, 0.3]}><coneGeometry args={[0.07, 0.09, 3]} /><M c="#ffb547" /></mesh>
        </group>
      )
    case 'choco':
      return <mesh position={[0, 0.08, 0]}><boxGeometry args={[0.16, 0.2, 0.04]} /><M c="#5a3320" /></mesh>
  }
}

export default function Character({ look, color, snack, anim, ring = true }: {
  look: Look
  color: string
  snack?: SnackId | null
  anim: React.MutableRefObject<AnimState>
  ring?: boolean
}) {
  const body = useRef<Group>(null)
  const legL = useRef<Group>(null)
  const legR = useRef<Group>(null)
  const armL = useRef<Group>(null)
  const armR = useRef<Group>(null)
  const head = useRef<Group>(null)
  const phase = useRef(Math.random() * 10)
  const walkAmt = useRef(0)

  useFrame((_, dt) => {
    const a = anim.current
    const d = Math.min(dt, 0.05)
    walkAmt.current += ((a.moving ? 1 : 0) - walkAmt.current) * Math.min(1, d * 10)
    phase.current += d * (a.moving ? 9 : 2)
    const w = walkAmt.current
    const s = a.sit
    const swing = Math.sin(phase.current) * 0.7 * w
    const breathe = Math.sin(phase.current * 0.8) * 0.012 * (1 - w)
    if (body.current) {
      body.current.position.y = Math.abs(Math.sin(phase.current)) * 0.06 * w + breathe - s * 0.2
    }
    const legSit = (Math.PI / 2) * s
    if (legL.current) legL.current.rotation.x = swing * (1 - s) + legSit
    if (legR.current) legR.current.rotation.x = -swing * (1 - s) + legSit
    // holding a snack: right arm forward
    const hold = snack ? 0.9 : 0
    if (armL.current) armL.current.rotation.x = -swing * 0.8 * (1 - s) + s * 0.5
    if (armR.current) armR.current.rotation.x = snack ? hold : swing * 0.8 * (1 - s) + s * 0.5
    if (head.current) head.current.rotation.y = Math.sin(phase.current * 0.3) * 0.12 * (1 - w)
  })

  const legC = look.bottom
  return (
    <group>
      {ring && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015, 0]}>
          <ringGeometry args={[0.34, 0.42, 24]} />
          <meshBasicMaterial color={color} transparent opacity={0.75} />
        </mesh>
      )}
      <group ref={body}>
        {/* legs (pivot at hip) */}
        <group ref={legL} position={[-0.11, 0.62, 0]}>
          <mesh position={[0, -0.28, 0]}><capsuleGeometry args={[0.085, 0.38, 2, 6]} /><M c={legC} /></mesh>
          <mesh position={[0, -0.58, -0.04]}><boxGeometry args={[0.16, 0.08, 0.24]} /><M c={look.shoes} /></mesh>
        </group>
        <group ref={legR} position={[0.11, 0.62, 0]}>
          <mesh position={[0, -0.28, 0]}><capsuleGeometry args={[0.085, 0.38, 2, 6]} /><M c={legC} /></mesh>
          <mesh position={[0, -0.58, -0.04]}><boxGeometry args={[0.16, 0.08, 0.24]} /><M c={look.shoes} /></mesh>
        </group>
        {look.skirt && (
          <mesh position={[0, 0.5, 0]}><cylinderGeometry args={[0.24, 0.32, 0.36, 8]} /><M c={look.skirt} /></mesh>
        )}
        {/* torso */}
        <RoundedBox args={[look.puffer ? 0.56 : 0.48, 0.56, look.puffer ? 0.36 : 0.3]} radius={0.09} smoothness={2} position={[0, 0.92, 0]}>
          <M c={look.top} />
        </RoundedBox>
        {look.puffer && [0.78, 0.94, 1.1].map((y) => (
          <mesh key={y} position={[0, y, 0]}><boxGeometry args={[0.58, 0.015, 0.38]} /><M c="#6c44d4" /></mesh>
        ))}
        {look.straps && (
          <>
            <mesh position={[0, 0.84, -0.155]}><boxGeometry args={[0.36, 0.34, 0.02]} /><M c={look.straps} /></mesh>
            <mesh position={[-0.13, 1.06, -0.155]}><boxGeometry args={[0.05, 0.16, 0.02]} /><M c={look.straps} /></mesh>
            <mesh position={[0.13, 1.06, -0.155]}><boxGeometry args={[0.05, 0.16, 0.02]} /><M c={look.straps} /></mesh>
          </>
        )}
        {look.hood && <mesh position={[0, 1.15, 0.16]}><boxGeometry args={[0.38, 0.14, 0.12]} /><M c={look.top} /></mesh>}
        {/* arms (pivot at shoulder) */}
        <group ref={armL} position={[-0.3, 1.14, 0]}>
          <mesh position={[0, -0.22, 0]}><capsuleGeometry args={[0.07, 0.32, 2, 6]} /><M c={look.top} /></mesh>
          <mesh position={[0, -0.46, 0]}><icosahedronGeometry args={[0.07, 0]} /><M c={look.skin} /></mesh>
        </group>
        <group ref={armR} position={[0.3, 1.14, 0]}>
          <mesh position={[0, -0.22, 0]}><capsuleGeometry args={[0.07, 0.32, 2, 6]} /><M c={look.top} /></mesh>
          <mesh position={[0, -0.46, 0]}><icosahedronGeometry args={[0.07, 0]} /><M c={look.skin} /></mesh>
          {snack && <group position={[0, -0.56, 0]} rotation={[-0.9, 0, 0]}><SnackProp snack={snack} /></group>}
        </group>
        {/* head */}
        <group ref={head} position={[0, 1.44, 0]}>
          <RoundedBox args={[0.42, 0.4, 0.4]} radius={0.1} smoothness={2}><M c={look.skin} /></RoundedBox>
          <mesh position={[-0.09, 0.02, -0.201]}><boxGeometry args={[0.05, 0.07, 0.01]} /><meshBasicMaterial color="#14101c" /></mesh>
          <mesh position={[0.09, 0.02, -0.201]}><boxGeometry args={[0.05, 0.07, 0.01]} /><meshBasicMaterial color="#14101c" /></mesh>
          <mesh position={[0, -0.09, -0.201]}><boxGeometry args={[0.1, 0.02, 0.01]} /><meshBasicMaterial color="#5a2a22" /></mesh>
          {look.glasses && (
            <group position={[0, 0.02, -0.21]}>
              <mesh position={[-0.09, 0, 0]}><torusGeometry args={[0.06, 0.012, 4, 10]} /><meshBasicMaterial color="#111" /></mesh>
              <mesh position={[0.09, 0, 0]}><torusGeometry args={[0.06, 0.012, 4, 10]} /><meshBasicMaterial color="#111" /></mesh>
            </group>
          )}
          <Hair look={look} />
        </group>
      </group>
    </group>
  )
}
