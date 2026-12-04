// STUB — owned by the emoji/chat/GIF lane. Replace me (keep exports + props).
import type { GifRef } from '../../../shared/protocol'
export interface GifPickerProps { roomCode: string; onPick: (g: GifRef) => void; initialQuery?: string }
export default function GifPicker(_p: GifPickerProps) { return null }
/** a looping GIF tile (mp4/webp) */
export function GifView({ gif, width }: { gif: GifRef; width: number }) {
  return <div style={{ width, aspectRatio: `${gif.w} / ${gif.h}` }} aria-label={gif.title} />
}
