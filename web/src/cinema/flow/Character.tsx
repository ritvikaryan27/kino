// Pixel-art sprite character: a camera-facing billboard with a procedural idle/walk/sit animation.
// Faces −z at rotation 0 (the parent group's rotation.y is the walking direction).
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Color, LinearMipmapLinearFilter, LinearFilter, SRGBColorSpace, TextureLoader, Vector3 } from 'three'
import type { Group, Mesh, MeshBasicMaterial, Texture } from 'three'
import type { SnackId } from '../../../../shared/protocol'
import type { Look } from './looks'
import { SPRITES } from './looks'

/** mutable animation input — written by controllers every frame, never React state */
export interface AnimState { moving: boolean; sit: number }

const M = ({ c, rough = 0.8 }: { c: string; rough?: number }) => <meshStandardMaterial color={c} roughness={rough} flatShading />

/** standing height of every sprite, metres (head top ≈ old model) */
const HEIGHT = 1.72

// one shared texture per sprite, loaded once, all of them up front so switching in the picker never flashes
const loader = new TextureLoader()
const textures = new Map<string, Texture>()
function spriteTexture(url: string): Texture {
  let t = textures.get(url)
  if (!t) {
    t = loader.load(url)
    t.colorSpace = SRGBColorSpace
    t.minFilter = LinearMipmapLinearFilter
    t.magFilter = LinearFilter
    t.anisotropy = 4
    textures.set(url, t)
  }
  return t
}
if (typeof window !== 'undefined') for (const s of Object.values(SPRITES)) spriteTexture(s.url)

const WHITE = new Color('#ffffff')
/** seen from behind: a dark cinema silhouette instead of a face */
const BACK = new Color('#2a2533')
const tmpPos = new Vector3()
const tmpCam = new Vector3()
const damp = (k: number, d: number) => 1 - Math.exp(-k * d)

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
  const bill = useRef<Group>(null)
  const body = useRef<Group>(null)
  const shadow = useRef<Mesh>(null)
  const mat = useRef<MeshBasicMaterial>(null)
  const phase = useRef(Math.random() * 10)
  const walkAmt = useRef(0)
  const flip = useRef(1)
  const flipCur = useRef(1)
  const back = useRef(0)
  const appear = useRef(0)

  const tex = useMemo(() => spriteTexture(look.sprite.url), [look.sprite.url])
  const w = HEIGHT * look.sprite.aspect
  // a new look pops in again (picker preview)
  useEffect(() => { appear.current = 0 }, [look.sprite.url])

  useFrame((state, dt) => {
    const a = anim.current
    const d = Math.min(dt, 0.05)
    const b = bill.current
    if (!b || !body.current) return
    const parent = b.parent
    if (!parent) return

    walkAmt.current += ((a.moving ? 1 : 0) - walkAmt.current) * damp(10, d)
    phase.current += d * (a.moving ? 10 : 2.2)
    appear.current = Math.min(1, appear.current + d * 3.5)
    const wk = walkAmt.current
    const s = Math.min(1, Math.max(0, a.sit))
    const ph = phase.current

    // ── billboard: yaw towards the camera, cancelling the parent's walking rotation
    parent.updateWorldMatrix(true, false)
    const e = parent.matrixWorld.elements
    const parentYaw = Math.atan2(e[8], e[10])
    tmpPos.setFromMatrixPosition(parent.matrixWorld)
    tmpCam.copy(state.camera.position).sub(tmpPos)
    tmpCam.y = 0
    const len = tmpCam.length() || 1
    const cx = tmpCam.x / len
    const cz = tmpCam.z / len
    b.rotation.y = Math.atan2(cx, cz) - parentYaw

    // ── which way is the character walking, as the camera sees it
    const fx = -e[8]
    const fz = -e[10]
    const fl = Math.hypot(fx, fz) || 1
    const side = (fx * cz - fz * cx) / fl // + = towards screen-right
    const front = (fx * cx + fz * cz) / fl // + = facing the camera
    if (wk > 0.3) {
      if (side > 0.3) flip.current = 1
      else if (side < -0.3) flip.current = -1
    }
    const wantBack = front < -0.35 && Math.abs(side) < 0.75 ? 1 : 0
    back.current += (wantBack - back.current) * damp(6, d)

    // ── body motion (pivot at the feet)
    const step = Math.abs(Math.sin(ph))
    const bounce = step * 0.08 * wk
    const breathe = Math.sin(state.clock.elapsedTime * 2.1 + ph) * 0.014 * (1 - wk) * (1 - s)
    const squash = (step - 0.5) * 0.08 * wk
    let sy = 1 + squash + breathe - s * 0.16
    let sx = 1 - squash * 0.6 - breathe * 0.5 + s * 0.04
    // pop-in: ease-out-back
    const t = appear.current
    const pop = t >= 1 ? 1 : 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2)
    sy *= pop
    sx *= pop
    flipCur.current += (flip.current - flipCur.current) * damp(14, d) // smooth "card turn" between left and right
    const dir = Math.sign(flipCur.current) * Math.max(0.12, Math.abs(flipCur.current))
    body.current.scale.set(sx * dir, sy, 1)
    body.current.position.y = bounce - s * 0.36
    body.current.rotation.z = Math.sin(ph) * 0.075 * wk * (1 - s) + Math.sin(state.clock.elapsedTime * 0.9) * 0.018 * (1 - wk) * (1 - s)

    if (shadow.current) {
      const sh = (1 - bounce * 2.5) * pop
      shadow.current.scale.set(sh, sh, 1)
    }
    if (mat.current) mat.current.color.copy(WHITE).lerp(BACK, back.current * 0.85)
  })

  return (
    <group>
      {ring && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.015, 0]}>
          <ringGeometry args={[0.34, 0.42, 32]} />
          <meshBasicMaterial color={color} transparent opacity={0.75} />
        </mesh>
      )}
      <mesh ref={shadow} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]}>
        <circleGeometry args={[0.3, 24]} />
        <meshBasicMaterial color="#000" transparent opacity={0.28} depthWrite={false} />
      </mesh>
      <group ref={bill}>
        <group ref={body}>
          <mesh position={[0, HEIGHT / 2, 0]}>
            <planeGeometry args={[w, HEIGHT]} />
            <meshBasicMaterial ref={mat} map={tex} alphaTest={0.45} toneMapped={false} />
          </mesh>
          {snack && (
            <group position={[w * 0.42, HEIGHT * 0.34, 0.08]} rotation={[0.25, 0, 0]} scale={0.9}>
              <SnackProp snack={snack} />
            </group>
          )}
        </group>
      </group>
    </group>
  )
}
