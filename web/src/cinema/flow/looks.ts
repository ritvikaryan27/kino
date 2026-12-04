// The 8 procedural low-poly looks (chunky rounded boxes + capsules, matching the approved SVG mockups).
import type { SnackId } from '../../../../shared/protocol'

export type Hair = 'curly' | 'cap' | 'braid' | 'short' | 'bob' | 'buzz' | 'hijab' | 'ginger'
export interface Look {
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
  a1: { skin: '#8d5a3b', top: '#ff6b5a', bottom: '#2b2a3a', shoes: '#f3efe8', hair: 'curly', hairColor: '#17131a', hood: true },
  a2: { skin: '#5a3825', top: '#4a6fa5', bottom: '#2a3550', shoes: '#1c1c22', hair: 'cap', hairColor: '#1f2d4d' },
  a3: { skin: '#c68b5e', top: '#ffc94a', bottom: '#c68b5e', shoes: '#7a3b2a', hair: 'braid', hairColor: '#3a2414', skirt: '#ffc94a' },
  a4: { skin: '#d9a877', top: '#3f7d4e', bottom: '#2a2a2e', shoes: '#e9e4da', hair: 'short', hairColor: '#4a3020', glasses: true },
  a5: { skin: '#f3cfb3', top: '#8a5cf6', bottom: '#2e2840', shoes: '#f3efe8', hair: 'bob', hairColor: '#ff8fc8', puffer: true },
  a6: { skin: '#4a2e1f', top: '#f3f3f3', bottom: '#3a3f4a', shoes: '#1c1c22', hair: 'buzz', hairColor: '#141414' },
  a7: { skin: '#b07a52', top: '#1f6f68', bottom: '#28303a', shoes: '#1c1c22', hair: 'hijab', hairColor: '#2aa59a', skirt: '#1f6f68' },
  a8: { skin: '#f6dcc8', top: '#f6f2ea', bottom: '#ff8a3d', shoes: '#5a3a2a', hair: 'ginger', hairColor: '#c8511f', straps: '#ff8a3d' },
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
