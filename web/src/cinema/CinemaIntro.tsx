// The animated walk-in: pick a character → street → lobby → box office → snacks → Hall 1 → seat → fly into the screen.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas } from '@react-three/fiber'
import type { SnackId } from '../../../shared/protocol'
import type { RoomConn } from '../sync/useRoom'
import type { Identity, CinemaWorldProps, ZoneId } from './contract'
import { LAYOUT } from './world/layout'
import { targetPos } from './world/CinemaWorld'
import Scene from './flow/Scene'
import type { CamMode, Me } from './flow/Scene'
import { canRun3D, lookFor, pickQuality } from './flow/looks'
import { dist, leaveSeatPath, planPath, seatPath, zoneAt } from './flow/nav'
import type { P } from './flow/nav'
import { Picker, SeatMap, SnackIcon, SnackPanel, TicketPanel, WaitBar } from './flow/ui'
import './flow/flow.css'
import { SoundToggle, sfx } from '../sound'
import { useCinemaSound } from '../sound/cinema'

export interface CinemaIntroProps {
  code: string
  /** tonight's movie title (from GET /api/rooms/:code) */
  title: string
  /** null until the person has picked a character + name (the flow lane shows the picker) */
  identity: Identity | null
  onIdentity: (id: Identity) => void
  /** connected once identity is set (Room page owns the single useRoom) */
  room: RoomConn
  isHost: boolean
  /** "Skip to the movie" or no WebGL / slow device → Room shows the 2D glass lobby */
  onSkip: () => void
  /** the fly-into-the-screen transition has finished: Room swaps to the glass player */
  onEnterPlayer: () => void
}

type Stage = 'pick' | 'walk' | 'ticket' | 'snacks' | 'seatmap' | 'toSeat' | 'seated' | 'fly'
type Place = 'outside' | 'lobby' | 'hall' | 'player'
const PLACE: Record<ZoneId, Place> = { street: 'outside', lobby: 'lobby', hall: 'hall' }
const NEAR = 2.2
/** a tap this close to the pulsing checkpoint ring counts as tapping the checkpoint */
const RING_TAP = 1.9
type Goal = 'cashier' | 'snacks' | null

export default function CinemaIntro(props: CinemaIntroProps) {
  const ok = useMemo(() => canRun3D(), [])
  useEffect(() => { if (!ok) props.onSkip() }, [ok]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!ok) return null
  return <Intro {...props} />
}

function Intro({ code, title, identity, onIdentity, room, isHost, onSkip, onEnterPlayer }: CinemaIntroProps) {
  const quality = useMemo(pickQuality, [])
  const { send, state, you } = room
  const [stage, setStage] = useState<Stage>(identity ? 'walk' : 'pick')
  const [preview, setPreview] = useState({ avatar: identity?.avatar ?? 'a1', color: identity?.color ?? '#FF6B5A' })
  const [hasTicket, setHasTicket] = useState(false)
  const [snack, setSnack] = useState<SnackId | null>(null)
  const [mySeat, setMySeat] = useState<string | null>(null)
  const [zone, setZone] = useState<ZoneId>('street')
  const [lobbyOpen, setLobbyOpen] = useState(false)
  const [hallOpen, setHallOpen] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [scan, setScan] = useState(false)
  const [flash, setFlash] = useState(false)
  const [starting, setStarting] = useState(false)
  const me = useRef<Me>({ x: LAYOUT.spawn.x, z: LAYOUT.spawn.z, ry: LAYOUT.spawn.ry ?? Math.PI, path: [], endRy: null, anim: { moving: false, sit: 0 }, sitOnArrive: false })
  if (import.meta.env.DEV) (window as unknown as { __njMe: unknown }).__njMe = me
  const stageRef = useRef(stage)
  stageRef.current = stage
  const lastSent = useRef(0)
  const zoneRef = useRef<ZoneId>('street')
  const flewRef = useRef(false)

  const onPreview = useCallback((avatar: string, c: string) => setPreview({ avatar, color: c }), [])
  const say = useCallback((t: string) => {
    setToast(t)
    window.setTimeout(() => setToast((x) => (x === t ? null : x)), 2600)
  }, [])

  // keep the server in the loop: avatar once per connection, current place + position on (re)connect
  useEffect(() => {
    if (!room.connected || !identity) return
    send({ t: 'avatar', avatar: identity.avatar })
    if (stageRef.current !== 'pick') {
      send({ t: 'place', place: PLACE[zoneRef.current] })
      const m = me.current
      send({ t: 'pos', x: m.x, z: m.z, ry: m.ry, moving: false })
    }
  }, [room.connected, identity, send])

  const sendPos = useCallback((moving: boolean) => {
    const now = performance.now()
    const m = me.current
    if (moving && now - lastSent.current < 100) return
    lastSent.current = now
    send({ t: 'pos', x: +m.x.toFixed(2), z: +m.z.toFixed(2), ry: +m.ry.toFixed(2), moving })
  }, [send])

  const enterZone = useCallback((z: ZoneId) => {
    if (z === zoneRef.current) return
    zoneRef.current = z
    setZone(z)
    send({ t: 'place', place: PLACE[z] })
    if (z === 'hall') {
      setScan(true)
      window.setTimeout(() => setScan(false), 1100)
    }
  }, [send])

  const onStep = useCallback((moving: boolean) => {
    const m = me.current
    sendPos(moving)
    const z = zoneAt(LAYOUT, m)
    if (z) enterZone(z)
    const lobbyDoor = LAYOUT.doors.find((d) => d.to === 'lobby' || d.from === 'lobby')
    if (lobbyDoor && dist(m, lobbyDoor.at) < 5) setLobbyOpen(true)
    if (dist(m, LAYOUT.hallDoor) < 4.5) setHallOpen((o) => o || hasTicketRef.current)
  }, [sendPos, enterZone])
  const hasTicketRef = useRef(false)
  hasTicketRef.current = hasTicket

  // what the current walk is for: arriving completes that checkpoint even if we stop a little short of it
  const goal = useRef<Goal>(null)
  // stood up from a seat: the next walk first steps out of the row
  const leaveSeat = useRef<P[]>([])
  const mySeatRef = useRef<string | null>(null)
  const highlightRef = useRef<CinemaWorldProps['highlight']>(null)
  const objectiveRef = useRef<{ text: string; go?: () => void } | null>(null)

  const walkTo = useCallback((pt: P, endRy: number | null = null, g: Goal = null) => {
    const m = me.current
    const prefix = leaveSeat.current
    leaveSeat.current = []
    const from = prefix.length ? prefix[prefix.length - 1] : m
    const res = planPath(LAYOUT, from, pt, (a, b) => {
      const hallDoor = (a === 'hall' || b === 'hall')
      return hallDoor ? hasTicketRef.current : true
    })
    if (res.blocked && (res.blocked.to === 'hall' || res.blocked.from === 'hall')) say('Grab your ticket at the box office first')
    goal.current = res.blocked ? null : g
    const path = [...prefix, ...res.path]
    if (!path.length) return
    m.path = path
    m.endRy = endRy
    m.sitOnArrive = false
  }, [say])

  const standUp = useCallback(() => {
    const m = me.current
    if (m.sitOnArrive || m.anim.sit > 0.05) leaveSeat.current = leaveSeatPath(LAYOUT, m)
    m.sitOnArrive = false
    m.path = []
    setStage('walk')
  }, [])

  const onFloor = useCallback((pt: P) => {
    const st = stageRef.current
    if (st !== 'walk' && st !== 'ticket' && st !== 'snacks' && st !== 'seated' && st !== 'toSeat') return
    if (st === 'seated' || st === 'toSeat') standUp() // get up and walk around; "Back to seat" brings you back
    else if (st !== 'walk') setStage('walk')
    // tapping the pulsing checkpoint ring = doing what it points at
    const hl = highlightRef.current
    const go = objectiveRef.current?.go
    if (hl && go) {
      const [hx, hz] = targetPos(hl)
      if (dist(pt, { x: hx, z: hz }) < RING_TAP) return go()
    }
    // snap taps near a hotspot onto it
    if (dist(pt, LAYOUT.cashier) < 3.2) return walkTo(LAYOUT.cashier, LAYOUT.cashier.ry ?? null, 'cashier')
    if (dist(pt, LAYOUT.snacks) < 3.2) return walkTo(LAYOUT.snacks, LAYOUT.snacks.ry ?? null, 'snacks')
    if (dist(pt, LAYOUT.hallDoor) < 2.2) return walkTo(LAYOUT.hallEntry, LAYOUT.hallEntry.ry ?? null)
    walkTo(pt)
  }, [walkTo, standUp])
  if (import.meta.env.DEV) (window as unknown as { __njFloor: unknown }).__njFloor = onFloor

  const onArrive = useCallback(() => {
    const m = me.current
    const st = stageRef.current
    if (st === 'toSeat') {
      setStage('seated')
      m.sitOnArrive = true
      return
    }
    const g = goal.current
    goal.current = null
    if (st !== 'walk') return
    if (g === 'cashier' || (!g && dist(m, LAYOUT.cashier) < NEAR)) {
      if (hasTicketRef.current) say('Ticket’s already in your pocket')
      else setStage('ticket')
    } else if (g === 'snacks' || (!g && dist(m, LAYOUT.snacks) < NEAR)) {
      setStage('snacks')
    } else if (zoneAt(LAYOUT, m) === 'hall' && !mySeatRef.current) {
      setStage('seatmap')
    }
  }, [say])

  // arriving on the street (first time after the picker)
  const started = useRef(false)
  useEffect(() => {
    if (stage === 'pick' || started.current) return
    started.current = true
    const phase = state?.phase
    if (phase === 'countdown' || phase === 'playing') {
      // late joiner: appear in the hall, then straight into the screen
      const m = me.current
      m.x = LAYOUT.hallEntry.x; m.z = LAYOUT.hallEntry.z; m.ry = LAYOUT.hallEntry.ry ?? 0
      zoneRef.current = 'hall'
      setZone('hall')
      setHasTicket(true)
      setHallOpen(true)
      send({ t: 'place', place: 'hall' })
      return
    }
    send({ t: 'place', place: 'outside' })
    sendPos(false)
    window.setTimeout(() => setLobbyOpen(true), 900)
    // a gentle first step towards the doors so it feels alive
    window.setTimeout(() => { if (stageRef.current === 'walk' && !me.current.path.length && zoneRef.current === 'street') walkTo({ x: LAYOUT.lobbyEntry.x * 0.3 + LAYOUT.spawn.x * 0.7, z: (LAYOUT.spawn.z + (LAYOUT.doors[0]?.at.z ?? LAYOUT.spawn.z)) / 2 }) }, 1200)
  }, [stage, state?.phase, send, sendPos, walkTo])

  // the movie is starting → fly into the screen (timers live outside the effect so re-renders can't cancel them)
  const phase = state?.phase
  const enterRef = useRef(onEnterPlayer)
  enterRef.current = onEnterPlayer
  const timers = useRef<number[]>([])
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), [])
  useEffect(() => {
    if (flewRef.current || stage === 'pick') return
    if (phase !== 'countdown' && phase !== 'playing') return
    flewRef.current = true
    const late = !mySeat && zoneRef.current === 'hall' && stage === 'walk'
    const lead = late ? 900 : 0
    timers.current.push(
      window.setTimeout(() => setStage('fly'), lead),
      window.setTimeout(() => setFlash(true), lead + 1450),
      window.setTimeout(() => { send({ t: 'place', place: 'player' }); enterRef.current() }, lead + 2000),
    )
  }, [phase, stage, mySeat, send])

  // someone grabbed my seat first (server refused) → back to the map
  useEffect(() => {
    if (!mySeat || !state) return
    const other = state.members.find((m) => m.seat === mySeat && m.id !== you && m.online)
    if (other) {
      say(`${other.name} just took ${mySeat}`)
      setMySeat(null)
      me.current.path = []
      me.current.sitOnArrive = false
      setStage('seatmap')
    }
  }, [state, mySeat, you, say])

  // server refused the seat ('bad' = "Seat taken") → back to the map
  const seatSentAt = useRef(0)
  useEffect(() => {
    if (room.error !== 'bad' || !mySeat || performance.now() - seatSentAt.current > 3000) return
    say(`${mySeat} was just taken — pick another`)
    setMySeat(null)
    me.current.path = []
    me.current.sitOnArrive = false
    setStage('seatmap')
  }, [room.error, mySeat, say])

  const pickSeat = (id: string) => {
    sfx.play('tap', { volume: 0.5 })
    seatSentAt.current = performance.now()
    const seat = LAYOUT.seats[id]
    if (!seat) return
    setMySeat(id)
    send({ t: 'seat', seat: id })
    const m = me.current
    const wasSeated = m.sitOnArrive
    m.sitOnArrive = false
    m.path = [...(wasSeated ? [{ x: m.x, z: m.z - 0.7 }] : []), ...seatPath(LAYOUT, wasSeated ? { x: m.x, z: m.z - 0.7 } : m, seat)]
    m.endRy = seat.ry ?? 0
    setStage('toSeat')
  }

  mySeatRef.current = mySeat
  const members = state?.members ?? []
  const others = members.filter((m) => m.id !== you && m.online && m.place !== 'player')
  useCinemaSound({ me, stage, lobbyOpen, hallOpen, scan, positions: room.positions, others: others.map((m) => m.id) })
  const seatTaken = useMemo(() => {
    const o: Record<string, string> = {}
    for (const m of members) if (m.seat && m.id !== you && m.online) o[m.seat] = m.color
    if (mySeat && identity) o[mySeat] = identity.color
    return o
  }, [members, you, mySeat, identity])
  const host = members.find((m) => m.role === 'host')
  const seated = members.filter((m) => m.seat && m.online)

  const inHall = zone === 'hall'
  const highlight: CinemaWorldProps['highlight'] =
    stage === 'pick' || stage === 'fly' ? null
      : zone === 'street' ? 'doors'
        : !hasTicket ? 'cashier'
          : !inHall ? 'hallDoor'
            : !mySeat || stage === 'walk' ? 'seats' : null
  const world: CinemaWorldProps = {
    quality, movieTitle: title, roomCode: code, seatTaken, highlight,
    hallDim: stage === 'seated' || stage === 'fly' ? 0.85 : inHall ? 0.25 : 0,
    lobbyDoorsOpen: lobbyOpen, hallDoorsOpen: hallOpen || inHall,
  }
  const camMode: CamMode = stage === 'pick' ? 'pick' : stage === 'fly' ? 'fly' : stage === 'seated' ? 'seated' : 'follow'
  const look = lookFor(identity?.avatar ?? preview.avatar)
  const color = identity?.color ?? preview.color

  // objective chip: tells you what's next, tap = walk there
  const objective: { text: string; go?: () => void } | null =
    stage !== 'walk' ? null
      : zone === 'street' ? { text: 'Tap the floor to walk · head inside', go: () => walkTo(LAYOUT.lobbyEntry) }
        : !hasTicket ? { text: 'Get your ticket at the box office', go: () => walkTo(LAYOUT.cashier, LAYOUT.cashier.ry ?? null, 'cashier') }
          : !inHall ? { text: snack ? 'Hall 1 is open — find your seat' : 'Snacks are optional · Hall 1 is open', go: () => walkTo(LAYOUT.hallEntry, LAYOUT.hallEntry.ry ?? null) }
            : !mySeat ? { text: 'Pick your seat', go: () => setStage('seatmap') }
              : { text: `Back to seat ${mySeat}`, go: () => pickSeat(mySeat) }
  highlightRef.current = highlight
  objectiveRef.current = objective

  return (
    <div className={`njf-root${stage === 'fly' ? ' flying' : ''}`}>
      <Canvas
        className="njf-canvas"
        dpr={[1, quality === 'high' ? 1.5 : 1.25]}
        gl={{ antialias: quality === 'high', powerPreference: 'high-performance' }}
        camera={{ fov: 50, near: 0.1, far: 200, position: [LAYOUT.spawn.x, 3, LAYOUT.spawn.z + 6] }}
      >
        <Scene
          me={me} look={look} color={color} name={identity?.name ?? ''} snack={snack}
          others={stage === 'pick' ? [] : others} positions={room.positions} reactions={room.reactions}
          mode={camMode} world={world}
          walkEnabled={stage === 'walk' || stage === 'ticket' || stage === 'snacks'}
          onFloor={onFloor} onArrive={onArrive} onStep={onStep} showMe
        />
      </Canvas>

      {/* HUD */}
      <div className="njf-hud">
        <div className="njf-hud-l">
          {stage !== 'pick' && <div className="njf-glass njf-chip njf-room">Room <b>{code}</b></div>}
          {objective && (
            <button className="njf-glass njf-chip njf-obj" onClick={objective.go}>
              <span className="njf-pulse" />{objective.text}{objective.go ? ' →' : ''}
            </button>
          )}
          {stage === 'walk' && zone === 'lobby' && hasTicket && !snack && (
            <button className="njf-glass njf-chip njf-obj" onClick={() => walkTo(LAYOUT.snacks, LAYOUT.snacks.ry ?? null, 'snacks')}>Snack counter →</button>
          )}
        </div>
        <div className="njf-hud-r">
          {hasTicket && <div className="njf-glass njf-chip njf-pocket"><i className="njf-tix" />Ticket in pocket</div>}
          {snack && <div className="njf-glass njf-chip"><SnackIcon id={snack} size={18} /> {snack}</div>}
          {mySeat && <div className="njf-glass njf-chip">Seat <b>{mySeat}</b></div>}
          {stage !== 'pick' && <SoundToggle />}
        </div>
      </div>
      {stage !== 'fly' && <button className="njf-glass njf-skip" onClick={onSkip}>Skip to the movie →</button>}
      {toast && <div className="njf-glass njf-toast" role="status">{toast}</div>}
      {scan && <div className="njf-scan" aria-hidden><div className="njf-glass">✓ Ticket scanned · Hall 1</div></div>}
      {flash && <div className="njf-flash" aria-hidden />}

      {stage === 'pick' && (
        <Picker
          initial={{ name: '', color: preview.color, avatar: preview.avatar }}
          onPreview={onPreview}
          onDone={(id) => { onIdentity(id); setStage('walk') }}
        />
      )}
      {stage === 'ticket' && (
        <TicketPanel
          code={code} title={title}
          onClose={() => setStage('walk')}
          onPrinted={() => { setHasTicket(true); setStage('walk'); say('Ticket in pocket — Hall 1 is open') }}
        />
      )}
      {stage === 'snacks' && (
        <SnackPanel
          current={snack}
          onClose={() => setStage('walk')}
          onPick={(s) => { if (s) { sfx.play('pop', { volume: 0.45 }); sfx.play('crinkle', { volume: 0.3, delay: 0.08 }) } else sfx.play('tap', { volume: 0.4 }); setSnack(s); send({ t: 'snack', snack: s }); setStage('walk') }}
        />
      )}
      {stage === 'seatmap' && (
        <SeatMap members={members} me={you} mine={mySeat} onPick={pickSeat} onClose={mySeat ? () => setStage('seated') : undefined} />
      )}
      {(stage === 'seated' || stage === 'toSeat') && (
        <div className="njf-bottom">
          <WaitBar
            isHost={isHost} hostName={host?.name ?? 'the host'} seated={seated} total={members.filter((m) => m.online).length}
            starting={starting}
            onStart={() => { sfx.play('start', { volume: 0.5 }); setStarting(true); send({ t: 'start' }); window.setTimeout(() => setStarting(false), 4000) }}
          />
          {stage === 'seated' && <button className="njf-ghost njf-change" onClick={() => setStage('seatmap')}>Change seat</button>}
        </div>
      )}
    </div>
  )
}
