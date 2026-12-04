// Inline stroke icons (no emoji). All aria-hidden; label the button, not the icon.
import type { ReactNode } from 'react'

function I({ size = 18, children, sw = 2, fill = 'none' }: { size?: number; children: ReactNode; sw?: number; fill?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={fill} stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  )
}
type P = { size?: number }

export const IconLock = ({ size }: P) => <I size={size}><rect x="4" y="11" width="16" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></I>
export const IconArrowRight = ({ size }: P) => <I size={size} sw={2.4}><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></I>
export const IconArrowLeft = ({ size }: P) => <I size={size}><path d="M19 12H5" /><path d="m11 6-6 6 6 6" /></I>
export const IconSearch = ({ size }: P) => <I size={size}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></I>
export const IconChevron = ({ size = 16 }: P) => <I size={size}><path d="m6 9 6 6 6-6" /></I>
export const IconPlay = ({ size = 16 }: P) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15a1 1 0 0 0 1.5.9l12-7.5a1 1 0 0 0 0-1.7l-12-7.5A1 1 0 0 0 7 4.5z" /></svg>
)
export const IconLink = ({ size }: P) => <I size={size}><path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1" /><path d="M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" /></I>
export const IconShare = ({ size }: P) => <I size={size}><path d="M12 3v12" /><path d="m7 8 5-5 5 5" /><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" /></I>
export const IconCheck = ({ size }: P) => <I size={size} sw={2.4}><path d="m5 12 5 5 9-10" /></I>
export const IconX = ({ size }: P) => <I size={size}><path d="M6 6l12 12M18 6 6 18" /></I>
export const IconBackspace = ({ size = 26 }: P) => <I size={size} sw={1.8}><path d="M21 5H9l-6 7 6 7h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1z" /><path d="m12 9 6 6" /><path d="m18 9-6 6" /></I>
export const IconCloud = ({ size }: P) => <I size={size} sw={1.8}><path d="M7 18a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 18 8.5a4.2 4.2 0 0 1-.5 9.5z" /></I>
export const IconCloudOff = ({ size }: P) => <I size={size} sw={1.8}><path d="M7 18a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 1.6-2.6" /><path d="M11 3.6A6 6 0 0 1 18 8.5a4.2 4.2 0 0 1 2.4 7.4" /><path d="M3 3l18 18" /></I>
export const IconClock = ({ size }: P) => <I size={size} sw={1.8}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></I>
export const IconUsers = ({ size }: P) => <I size={size} sw={1.8}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7" /><path d="M18 14.5a6.5 6.5 0 0 1 3.5 5.5" /></I>
export const IconFile = ({ size }: P) => <I size={size} sw={1.8}><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></I>
export const IconFilm = ({ size }: P) => <I size={size} sw={1.8}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4" /></I>
export const IconWave = ({ size }: P) => <I size={size} sw={1.8}><path d="M3 12h2M7 8v8M11 5v14M15 9v6M19 11v2" /></I>
export const IconCaptions = ({ size }: P) => <I size={size} sw={1.8}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M7 12h3M13 12h4M7 15h6M15 15h2" /></I>
export const IconAlert = ({ size }: P) => <I size={size} sw={1.8}><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /><path d="M12 9v4M12 17h.01" /></I>
export const IconHeadphones = ({ size }: P) => <I size={size} sw={1.8}><path d="M3 18v-6a9 9 0 0 1 18 0v6" /><path d="M21 19a2 2 0 0 1-2 2h-1v-6h3zM3 19a2 2 0 0 0 2 2h1v-6H3z" /></I>
export const IconLaptop = ({ size }: P) => <I size={size} sw={1.8}><rect x="4" y="5" width="16" height="11" rx="1.5" /><path d="M2 19h20" /></I>
export const IconSend = ({ size }: P) => <I size={size}><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></I>
export const IconChat = ({ size }: P) => <I size={size} sw={1.8}><path d="M21 11.5a8.4 8.4 0 0 1-12.2 7.5L3 20.5l1.6-5.2A8.4 8.4 0 1 1 21 11.5z" /></I>
export const IconStop = ({ size }: P) => <I size={size}><rect x="6" y="6" width="12" height="12" rx="2" /></I>
export const IconRefresh = ({ size }: P) => <I size={size}><path d="M20 11a8 8 0 1 0-2.3 5.7" /><path d="M20 4v7h-7" /></I>
export const IconPause = ({ size = 14 }: P) => <I size={size}><path d="M8 5v14M16 5v14" /></I>
export const IconLogout = ({ size }: P) => <I size={size}><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3" /><path d="m10 16-4-4 4-4" /><path d="M6 12h10" /></I>
export const IconSpark = ({ size }: P) => <I size={size} sw={1.8}><path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8" /></I>

export function Logo({ size = 36 }: { size?: number }) {
  const inner = Math.round(size * 0.6)
  return (
    <span className="nj-mark" aria-hidden="true" style={{ width: size, height: size }}>
      <svg width={inner} height={inner} viewBox="0 0 24 24" fill="none" stroke="#1A0B08" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
        <path d="M2.5 14c3.2-.4 5.6-2.4 9.5-2.4s6.3 2 9.5 2.4" /><path d="M7 13.2c1.2-3 3-4.6 5-4.6s3.8 1.6 5 4.6" />
        <circle cx="12" cy="11.2" r="0.9" fill="#1A0B08" /><path d="M17.2 3.6a2.8 2.8 0 1 0 2.4 4.6 3.4 3.4 0 0 1-2.4-4.6z" />
      </svg>
    </span>
  )
}
