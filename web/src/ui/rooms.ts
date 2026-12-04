import { post } from '../api'
import type { CreateRoomReq, CreateRoomRes } from '../../../shared/protocol'

/** POST /api/rooms → room code */
export async function createRoom(req: CreateRoomReq): Promise<string> {
  const r = await post<CreateRoomRes>('/api/rooms', req)
  return r.code
}

export const SWATCHES: { name: string; color: string }[] = [
  { name: 'Violet', color: '#B8A6D9' },
  { name: 'Sky', color: '#7CC4F2' },
  { name: 'Rose', color: '#FF8FA3' },
  { name: 'Gold', color: '#FFC75F' },
  { name: 'Lime', color: '#A6E37C' },
  { name: 'Lilac', color: '#E3A6F0' },
]
