// STUB — owned by the 3D characters/flow lane. Replace me (keep the export + props).
import type { RoomConn } from '../sync/useRoom'
import type { Identity } from './contract'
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
export default function CinemaIntro(props: CinemaIntroProps) {
  return <button onClick={props.onSkip}>Skip to the movie</button>
}
