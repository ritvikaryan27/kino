// Thick 3D cut-out character: the pixel-art sprite stacked into a solid slab (front, shaded sides, mirrored back).
// It turns in 3D to show where it's walking — front towards the camera, angled when walking sideways,
// back when walking away or sitting facing the screen. Faces −z at rotation 0 (parent's rotation.y).
import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { BufferAttribute, BufferGeometry, DoubleSide, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace, TextureLoader, Vector3 } from 'three'
import type { Group, Mesh, Texture } from 'three'
import type { SnackId } from '../../../../shared/protocol'
import type { Look } from './looks'
import { SPRITES } from './looks'

/** mutable animation input — written by controllers every frame, never React state */
export interface AnimState { moving: boolean; sit: number }

const M = ({ c, rough = 0.8 }: { c: string; rough?: number }) => <meshStandardMaterial color={c} roughness={rough} flatShading />

/** standing height, metres */
const HEIGHT = 1.72
/** slab thickness, metres */
const DEPTH = 0.17
const LAYERS = 16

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

/** LAYERS stacked quads in one geometry: lit front, shaded inner layers (they read as the sides), slightly dimmer back */
const geos = new Map<number, BufferGeometry>()
function slabGeometry(w: number): BufferGeometry {
  const key = Math.round(w * 1000)
  let g = geos.get(key)
  if (g) return g
  const pos: number[] = []
  const uv: number[] = []
  const col: number[] = []
  const idx: number[] = []
  for (let i = 0; i < LAYERS; i++) {
    const z = DEPTH / 2 - (i * DEPTH) / (LAYERS - 1)
    const shade = i === 0 ? 1 : i === LAYERS - 1 ? 0.88 : 0.46
    const o = pos.length / 3
    pos.push(-w / 2, 0, z, w / 2, 0, z, w / 2, HEIGHT, z, -w / 2, HEIGHT, z)
    uv.push(0, 0, 1, 0, 1, 1, 0, 1)
    for (let k = 0; k < 4; k++) col.push(shade, shade, shade)
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3)
  }
  g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3))
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3))
  g.setIndex(idx)
  g.computeBoundingSphere()
  geos.set(key, g)
  return g
}

const tmpPos = new Vector3()
const tmpCam = new Vector3()
const damp = (k: number, d: number) => 1 - Math.exp(-k * d)
const wrap = (a: number) => {
  while (a > Math.PI) a -= Math.PI * 2
  while (a < -Math.PI) a += Math.PI * 2
  return a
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
  const yawG = useRef<Group>(null)
  const pitchG = useRef<Group>(null)
  const body = useRef<Group>(null)
  const shadow = useRef<Mesh>(null)
  const phase = useRef(Math.random() * 10)
  const walkAmt = useRef(0)
  const showBack = useRef(false)
  const yaw = useRef<number | null>(null)
  const appear = useRef(0)
  const lastUrl = useRef(look.sprite.url)

  const tex = useMemo(() => spriteTexture(look.sprite.url), [look.sprite.url])
  const w = HEIGHT * look.sprite.aspect
  const geo = useMemo(() => slabGeometry(w), [w])

  useFrame((state, dt) => {
    const a = anim.current
    const d = Math.min(dt, 0.05)
    const yg = yawG.current
    if (!yg || !body.current || !yg.parent) return
    if (lastUrl.current !== look.sprite.url) { lastUrl.current = look.sprite.url; appear.current = 0 }

    walkAmt.current += ((a.moving ? 1 : 0) - walkAmt.current) * damp(10, d)
    phase.current += d * (a.moving ? 10 : 2.2)
    appear.current = Math.min(1, appear.current + d * 3.5)
    const wk = walkAmt.current
    const s = Math.min(1, Math.max(0, a.sit))
    const ph = phase.current

    // ── where is the camera, and where is the character heading, in world space
    const parent = yg.parent
    parent.updateWorldMatrix(true, false)
    const e = parent.matrixWorld.elements
    const parentYaw = Math.atan2(e[8], e[10])
    tmpPos.setFromMatrixPosition(parent.matrixWorld)
    tmpCam.copy(state.camera.position).sub(tmpPos)
    tmpCam.y = 0
    const len = tmpCam.length() || 1
    const cx = tmpCam.x / len
    const cz = tmpCam.z / len
    const camYaw = Math.atan2(cx, cz)
    const fx = -e[8]
    const fz = -e[10]
    const fl = Math.hypot(fx, fz) || 1
    const side = (fx * cz - fz * cx) / fl // + = heading screen-right
    const front = (fx * cx + fz * cz) / fl // + = heading towards the camera
    if (front < -0.3) showBack.current = true
    else if (front > 0.1) showBack.current = false

    // ── turn the slab: front (or back) to the camera, angled towards the walking direction
    const turn = Math.max(-1, Math.min(1, side)) * 0.75
    const want = showBack.current ? camYaw + Math.PI - turn : camYaw + turn
    if (yaw.current === null) yaw.current = want
    yaw.current = wrap(yaw.current + wrap(want - yaw.current) * damp(9, d))
    // outer group: square to the camera, leaned back about the feet
    // (so a top-down view still sees the whole figure, not just the top edge)
    const elev = Math.atan2(state.camera.position.y - tmpPos.y - 0.9, len)
    yg.rotation.order = 'YXZ'
    yg.rotation.y = camYaw - parentYaw
    yg.rotation.x = -Math.max(0, elev) * 0.45 // top leans back so the face tips up towards a high camera
    // inner group: the actual 3D turn (towards the walking direction / round to the back)
    if (pitchG.current) pitchG.current.rotation.y = wrap(yaw.current - camYaw)

    // ── body motion (pivot at the feet)
    const step = Math.abs(Math.sin(ph))
    const bounce = step * 0.08 * wk
    const breathe = Math.sin(state.clock.elapsedTime * 2.1 + ph) * 0.014 * (1 - wk) * (1 - s)
    const squash = (step - 0.5) * 0.08 * wk
    const t = appear.current
    const pop = t >= 1 ? 1 : 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2)
    const sy = (1 + squash + breathe - s * 0.1) * pop
    const sx = (1 - squash * 0.6 - breathe * 0.5 + s * 0.04) * pop
    body.current.scale.set(sx, sy, pop)
    body.current.position.y = bounce - s * 0.18
    body.current.rotation.z = Math.sin(ph) * 0.075 * wk * (1 - s) + Math.sin(state.clock.elapsedTime * 0.9) * 0.018 * (1 - wk) * (1 - s)
    body.current.rotation.x = -0.06 * wk * (1 - s) // lean into the step

    if (shadow.current) {
      const sh = (1 - bounce * 2.5) * pop
      shadow.current.scale.set(sh, sh, 1)
    }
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
      <group ref={yawG}>
        <group ref={pitchG}>
        <group ref={body}>
          <mesh geometry={geo}>
            <meshBasicMaterial map={tex} vertexColors alphaTest={0.45} side={DoubleSide} toneMapped={false} />
          </mesh>
          {snack && (
            <group position={[w * 0.42, HEIGHT * 0.34, DEPTH / 2 + 0.06]} rotation={[0.25, 0, 0]} scale={0.9}>
              <SnackProp snack={snack} />
            </group>
          )}
        </group>
        </group>
      </group>
    </group>
  )
}
