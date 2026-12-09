// The 8 characters: pixel-art sprites (billboards in 3D, portraits in the picker).
// The colour fields stay as a palette for anything that still wants a flat swatch.
import type { SnackId } from '../../../../shared/protocol'
import s1 from './chars/a1.png'
import s2 from './chars/a2.png'
import s3 from './chars/a3.png'
import s4 from './chars/a4.png'
import s5 from './chars/a5.png'
import s6 from './chars/a6.png'
import s7 from './chars/a7.png'
import s8 from './chars/a8.png'

export interface Sprite {
  url: string
  /** width / height of the png (all are 512 px tall, feet on the bottom edge) */
  aspect: number
}

export const SPRITES: Record<string, Sprite> = {
  a1: { url: s1, aspect: 286 / 512 },
  a2: { url: s2, aspect: 263 / 512 },
  a3: { url: s3, aspect: 257 / 512 },
  a4: { url: s4, aspect: 341 / 512 },
  a5: { url: s5, aspect: 263 / 512 },
  a6: { url: s6, aspect: 330 / 512 },
  a7: { url: s7, aspect: 275 / 512 },
  a8: { url: s8, aspect: 280 / 512 },
}

export type Hair = 'curly' | 'cap' | 'braid' | 'short' | 'bob' | 'buzz' | 'hijab' | 'ginger'
export interface Look {
  sprite: Sprite
  skin: string
  top: string
  bottom: string
  shoes: string
  hair: Hair
  hairColor: string
  /** dress / long coat: a skirt shape over the legs */
  skirt?: string
  hood?: boolean
  glasses?: boolean
  puffer?: boolean
  straps?: string
}

export const LOOKS: Record<string, Look> = {
  a1: { sprite: SPRITES.a1, skin: '#f6dcd6', top: '#1c1a20', bottom: '#1c1a20', shoes: '#141218', hair: 'cap', hairColor: '#17131a' },
  a2: { sprite: SPRITES.a2, skin: '#f6dcc8', top: '#1c1c22', bottom: '#3b4f86', shoes: '#a88a64', hair: 'short', hairColor: '#3a3236' },
  a3: { sprite: SPRITES.a3, skin: '#f6dcc8', top: '#1a2440', bottom: '#2f5a7a', shoes: '#1c1c22', hair: 'short', hairColor: '#3a3236', glasses: true },
  a4: { sprite: SPRITES.a4, skin: '#f8dcd8', top: '#2f2e33', bottom: '#f4c6d0', shoes: '#f2a8b8', hair: 'bob', hairColor: '#1c2a4a' },
  a5: { sprite: SPRITES.a5, skin: '#f6dcd6', top: '#1f2a28', bottom: '#1c1c22', shoes: '#141218', hair: 'short', hairColor: '#2e2628' },
  a6: { sprite: SPRITES.a6, skin: '#a8714a', top: '#f1ece0', bottom: '#5f86b5', shoes: '#f3f3f3', hair: 'braid', hairColor: '#1c1a20' },
  a7: { sprite: SPRITES.a7, skin: '#f6dcc8', top: '#1c1a20', bottom: '#f3f3f3', shoes: '#141218', hair: 'curly', hairColor: '#241c1a', skirt: '#f3f3f3' },
  a8: { sprite: SPRITES.a8, skin: '#6e4630', top: '#1c1a20', bottom: '#1c1a20', shoes: '#f3f3f3', hair: 'curly', hairColor: '#3a3438', hood: true },
}
export const lookFor = (avatar: string | undefined | null): Look => LOOKS[avatar ?? ''] ?? LOOKS.a1

export const COLORS = ['#FF6B5A', '#FFB547', '#4FD6A5', '#5AB8FF', '#A98BFF', '#FF8FC8', '#F3EFF8', '#7FE07A']

export const SNACKS: { id: SnackId; label: string; price: string }[] = [
  { id: 'popcorn', label: 'Popcorn', price: 'Large · salted' },
  { id: 'cola', label: 'Cola', price: 'Extra ice' },
  { id: 'nachos', label: 'Nachos', price: 'Cheese dip' },
  { id: 'choco', label: 'Choco', price: 'Dark bar' },
]

/** WebGL + not-a-potato check. False → the Room shows the 2D glass lobby. */
export function canRun3D(): boolean {
  try {
    if (typeof window === 'undefined') return false
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false
    const nav = navigator as Navigator & { deviceMemory?: number }
    const cores = nav.hardwareConcurrency ?? 8
    const mem = nav.deviceMemory ?? 8
    if (cores <= 4 && mem <= 4) return false
    const c = document.createElement('canvas')
    const gl = c.getContext('webgl2') || c.getContext('webgl')
    if (!gl) return false
    ;(gl as WebGLRenderingContext).getExtension('WEBGL_lose_context')?.loseContext()
    return true
  } catch {
    return false
  }
}

export function pickQuality(): 'high' | 'low' {
  try {
    const nav = navigator as Navigator & { deviceMemory?: number }
    const mobile = window.matchMedia?.('(pointer: coarse)').matches
    if (mobile || (nav.hardwareConcurrency ?? 8) <= 6 || (nav.deviceMemory ?? 8) <= 4) return 'low'
  } catch { /* default */ }
  return 'high'
}

export const initials = (name: string) =>
  name.trim().split(/\s+/).map((w) => w[0] ?? '').join('').slice(0, 2).toUpperCase() || '?'
