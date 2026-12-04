// Room snapshot shared by SyncPlayer with whatever renders inside it (face bubbles read
// language chips + "on a break" from here without their caller having to pass members).
import { createContext, useContext } from 'react'
import type { RoomState } from '../../../shared/protocol'

export interface PlayerRoomCtx { state: RoomState | null; you: string | null }
export const PlayerRoomContext = createContext<PlayerRoomCtx>({ state: null, you: null })
export const usePlayerRoom = () => useContext(PlayerRoomContext)
