// STUB — owned by the emoji/chat/GIF lane. Replace me (keep exports + signatures).
import type { ReactNode } from 'react'
import { NIGHTJAR_EMOJI } from '../../../shared/emoji'
export const EMOJI: { id: string; label: string; animated: boolean }[] = NIGHTJAR_EMOJI.map((id) => ({ id, label: `:${id}:`, animated: false }))
/** one Nightjar emoji as inline SVG */
export function Emoji({ id, size = 28, animate = false }: { id: string; size?: number; animate?: boolean }) {
  void animate
  return <span aria-label={`:${id}:`} style={{ display: 'inline-block', width: size, height: size }}>:{id}:</span>
}
/** text with :name: tokens replaced by <Emoji/>; `jumbo` when the message is only emoji */
export function renderEmojiText(text: string, _size = 22): { nodes: ReactNode[]; jumbo: boolean } {
  return { nodes: [text], jumbo: false }
}
