import type { ReactNode } from 'react'
import type { ReactionKind } from '../../../shared/protocol'

function S({ size = 22, sw = 1.8, children }: { size?: number; sw?: number; children: ReactNode }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  )
}
type P = { size?: number }

export const PlayIcon = ({ size = 24 }: P) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l12-7.5z" /></svg>
)
export const PauseIcon = ({ size = 24 }: P) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4.5" width="4" height="15" rx="1.2" /><rect x="14" y="4.5" width="4" height="15" rx="1.2" /></svg>
)
export const Back10Icon = () => (
  <S size={24}><path d="M4 12a8 8 0 1 0 2.4-5.7" /><path d="M4 4v4h4" /><text x="12.5" y="15.2" fontSize="7.5" textAnchor="middle" fill="currentColor" stroke="none" fontWeight="600">10</text></S>
)
export const Fwd10Icon = () => (
  <S size={24}><path d="M20 12a8 8 0 1 1-2.4-5.7" /><path d="M20 4v4h-4" /><text x="11.5" y="15.2" fontSize="7.5" textAnchor="middle" fill="currentColor" stroke="none" fontWeight="600">10</text></S>
)
export const VolumeIcon = ({ level }: { level: 0 | 1 | 2 }) => (
  <S>
    <path d="M11 5 6 9H2v6h4l5 4V5z" />
    {level === 0 && <path d="M16 9.5l5 5M21 9.5l-5 5" />}
    {level >= 1 && <path d="M15.5 8.5a5 5 0 0 1 0 7" />}
    {level >= 2 && <path d="M19 5a10 10 0 0 1 0 14" />}
  </S>
)
export const CcIcon = () => (
  <S size={24}><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M10.5 10.2a2.2 2.2 0 1 0 0 3.6" /><path d="M17 10.2a2.2 2.2 0 1 0 0 3.6" /></S>
)
export const ChatIcon = () => (<S><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></S>)
export const FullscreenIcon = ({ on }: { on: boolean }) => (
  <S>{on ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /> : <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />}</S>
)
export const CloseIcon = ({ size = 18 }: P) => (<S size={size} sw={2}><path d="M6 6l12 12M18 6 6 18" /></S>)
export const CheckIcon = ({ size = 12 }: P) => (<S size={size} sw={3.2}><path d="M20 6 9 17l-5-5" /></S>)
export const PersonIcon = ({ size = 14 }: P) => (<S size={size} sw={2}><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></S>)
export const SeekIcon = ({ size = 14 }: P) => (<S size={size} sw={2.2}><path d="M5 5l7 7-7 7M13 5l7 7-7 7" /></S>)
export const InfoIcon = ({ size = 14 }: P) => (<S size={size} sw={2}><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5h.01" /></S>)
export const ClockIcon = ({ size = 14 }: P) => (<S size={size} sw={2}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></S>)
export const AlertIcon = ({ size = 28 }: P) => (<S size={size}><path d="M12 3 2 20h20L12 3z" /><path d="M12 10v4M12 17h.01" /></S>)

export const REACTIONS: { kind: ReactionKind; label: string; color: string }[] = [
  { kind: 'laugh', label: 'laugh', color: 'var(--text)' },
  { kind: 'fire', label: 'fire', color: 'var(--amber)' },
  { kind: 'shock', label: 'shocked', color: 'var(--text)' },
  { kind: 'heart', label: 'love', color: 'var(--coral)' },
]

export function ReactionIcon({ kind, size = 22 }: { kind: ReactionKind; size?: number }) {
  switch (kind) {
    case 'laugh': return <S size={size}><circle cx="12" cy="12" r="9" /><path d="M8 10q1-1.4 2 0M14 10q1-1.4 2 0" /><path d="M7.5 13.5h9a4.5 4.5 0 0 1-9 0z" /></S>
    case 'fire': return <S size={size}><path d="M12 3c.6 3.2 4.5 5.2 4.5 10a4.5 4.5 0 0 1-9 0c0-2.2 1-3.6 2.2-4.6.2 1.6 1 2.6 2.1 2.8C12 8.4 10.8 6 12 3z" /></S>
    case 'shock': return <S size={size}><circle cx="12" cy="12" r="9" /><path d="M8.5 9.5h.01M15.5 9.5h.01" strokeWidth={2.6} /><circle cx="12" cy="15" r="2.2" /></S>
    case 'heart': return <S size={size}><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z" /></S>
  }
}
