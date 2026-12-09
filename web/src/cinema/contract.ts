// Contract between the 3D world lane (web/src/cinema/world/*) and the characters/flow lane (web/src/cinema/flow/*).
// Units: metres, y-up, ground at y = 0. Rotation `ry` is radians around Y; ry = 0 faces −z (towards the hall screen).
import type { SeatId } from '../../../shared/protocol'

export interface Identity { name: string; color: string; avatar: string }

/** 8 low-poly characters (models chosen by the flow lane from the CC0 packs) */
export const AVATARS: { id: string; label: string }[] = [
  { id: 'a1', label: 'Black cap' },
  { id: 'a2', label: 'Black tee' },
  { id: 'a3', label: 'Glasses + denim' },
  { id: 'a4', label: 'Twin tails' },
  { id: 'a5', label: 'Headphones' },
  { id: 'a6', label: 'Coder + coffee' },
  { id: 'a7', label: 'Lace-up hoodie' },
  { id: 'a8', label: 'Track jacket' },
]

export interface Vec { x: number; z: number; ry?: number }

export type ZoneId = 'street' | 'lobby' | 'hall'

export interface CinemaLayout {
  /** where a new arrival appears (street) */
  spawn: Vec
  /** just inside the lobby doors */
  lobbyEntry: Vec
  /** stand here to talk to the cashier (ticket machine) */
  cashier: Vec
  /** stand here to use the snack counter */
  snacks: Vec
  /** the Hall 1 doors (lobby side) and just inside the hall */
  hallDoor: Vec
  hallEntry: Vec
  /** every seat: where the character sits and which way it faces */
  seats: Record<SeatId, Vec>
  /** the big screen in the hall (centre + size), for the fly-into-screen transition */
  screen: { x: number; y: number; z: number; w: number; h: number }
  /** walkable areas as polygons in the x/z plane (counter-clockwise) */
  zones: { id: ZoneId; polygon: [number, number][] }[]
  /** door openings that join zones (characters may cross zones only through these) */
  doors: { from: ZoneId; to: ZoneId; at: Vec; width: number }[]
}

export const SEAT_ROWS = ['A', 'B', 'C', 'D', 'E'] as const
export const SEATS_PER_ROW = 10

/** Props of <CinemaWorld/> (world lane) — rendered inside the flow lane's <Canvas>. */
export interface CinemaWorldProps {
  quality: 'high' | 'low'
  /** shown on the marquee, posters and the screen */
  movieTitle: string
  roomCode: string
  /** seat id → colour of whoever sits there (render a coloured cushion / glow) */
  seatTaken: Record<string, string>
  /** a pulsing glow on the thing the player should go to next */
  highlight: 'doors' | 'cashier' | 'snacks' | 'hallDoor' | 'seats' | null
  /** lights in the hall go down (0 = full lights, 1 = dark) */
  hallDim: number
  /** doors animate open when true */
  lobbyDoorsOpen: boolean
  hallDoorsOpen: boolean
}
