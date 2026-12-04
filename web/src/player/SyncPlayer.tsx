// STUB — owned by lane C. Replace me.
import type { ReactNode } from 'react'
import type { RoomConn } from '../sync/useRoom'
export interface SyncPlayerProps {
  room: RoomConn
  /** rendered inside the fullscreen container (face bubbles, chat drawer) */
  children?: ReactNode
  /** called when the chat button is pressed */
  onToggleChat?: () => void
  unreadChat?: number
}
export default function SyncPlayer(_props: SyncPlayerProps) { return null }
