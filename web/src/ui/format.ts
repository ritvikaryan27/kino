// Formatting + file-name parsing helpers shared by the routes.

export function fmtBytes(n?: number): string {
  if (!n || n <= 0) return '—'
  if (n >= 1e12) return (n / 1e12).toFixed(1) + ' TB'
  if (n >= 1e9) return (n / 1e9).toFixed(1) + ' GB'
  if (n >= 1e6) return Math.round(n / 1e6) + ' MB'
  return Math.max(1, Math.round(n / 1e3)) + ' KB'
}

/** 8664 → "2h 24m" */
export function fmtDur(sec?: number): string {
  if (!sec || sec <= 0) return ''
  const m = Math.round(sec / 60)
  const h = Math.floor(m / 60)
  return h ? `${h}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`
}

/** 3710 → "1:01:50"; 125 → "2:05" */
export function fmtClock(sec?: number): string {
  const s = Math.max(0, Math.floor(sec || 0))
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`
}

/** seconds → "≈40 s" / "≈12 min" / "≈1 h 10 min" */
export function fmtEta(sec?: number): string {
  if (sec == null || !isFinite(sec)) return ''
  if (sec < 60) return `≈${Math.max(1, Math.round(sec))} s`
  const m = Math.round(sec / 60)
  if (m < 60) return `≈${m} min`
  return `≈${Math.floor(m / 60)} h ${m % 60} min`
}

/** Estimated prep time: downloading the file once at 50 Mbit/s */
export function prepSeconds(bytes: number): number {
  return (bytes * 8) / 50e6
}

export function timeAgo(iso?: string): string {
  if (!iso) return ''
  const d = (Date.now() - new Date(iso).getTime()) / 1000
  if (!isFinite(d)) return ''
  if (d < 90) return 'just now'
  if (d < 3600) return `${Math.round(d / 60)} min ago`
  if (d < 86400 * 1.5) return `${Math.round(d / 3600)} hours ago`
  return `${Math.round(d / 86400)} days ago`
}

export interface FileFacts { container?: string; codec?: string; resolution?: string; hdr?: string; bit10?: boolean; audio?: string; is4k: boolean }

export function parseFileName(name = '', quality?: string, width?: number, height?: number): FileFacts {
  const n = name.toUpperCase()
  const ext = /\.([A-Z0-9]{2,4})$/.exec(n)?.[1]
  let codec: string | undefined
  if (/X265|H\.?265|HEVC/.test(n)) codec = 'HEVC'
  else if (/X264|H\.?264|AVC/.test(n)) codec = 'H.264'
  else if (/\bAV1\b/.test(n)) codec = 'AV1'
  let resolution: string | undefined = quality || /\b(2160P|1080P|720P|480P)\b/.exec(n)?.[1]?.toLowerCase()
  if (!resolution && height) resolution = height >= 2000 ? '2160p' : height >= 1000 ? '1080p' : height >= 700 ? '720p' : `${height}p`
  if (!resolution && width) resolution = width >= 3800 ? '2160p' : width >= 1900 ? '1080p' : undefined
  if (resolution) resolution = resolution.toLowerCase()
  const hdr = /\bDV\b|DOLBY.?VISION/.test(n) ? 'Dolby Vision' : /HDR10\+/.test(n) ? 'HDR10+' : /HDR/.test(n) ? 'HDR10' : undefined
  const audio = /TRUEHD/.test(n) ? 'TrueHD' : /DTS-?HD/.test(n) ? 'DTS-HD' : /DTS/.test(n) ? 'DTS' : /DDP|EAC3|E-AC-3|DD\+/.test(n) ? 'Dolby Digital Plus' : /\bDD5|\bAC3|\bDD\b/.test(n) ? 'Dolby Digital' : /AAC/.test(n) ? 'AAC' : undefined
  return { container: ext, codec, resolution, hdr, bit10: /10.?BIT/.test(n), audio, is4k: resolution === '2160p' || /\b4K\b|UHD/.test(n) }
}

export function fileLine(f: FileFacts, size?: number): string {
  return [f.container, [f.codec, f.bit10 ? '10-bit' : '', f.hdr].filter(Boolean).join(' '), f.resolution === '2160p' ? '4K' : f.resolution, size ? fmtBytes(size) : '']
    .filter(Boolean).join(' · ')
}

// Duotone colour pairs (bg, fg) from the approved mockups — picked by title hash.
const DUO: [string, string, string][] = [
  ['#2B3A4A', '#E8D9B0', '#243041'], ['#16301F', '#8FE3A8', '#1E3B28'], ['#3A2A2E', '#E9C8B8', '#46343A'],
  ['#4A2C1E', '#F2C38B', '#583626'], ['#1E4A50', '#F6D6A0', '#275A61'], ['#2A2540', '#C9B8F0', '#352F50'],
  ['#22303A', '#D3DEE6', '#2B3B47'], ['#3E1E22', '#F0B48A', '#4C262B'], ['#4A1A1A', '#F2A090', '#5A2222'],
  ['#3A2744', '#F0C0E0', '#473052'], ['#2C2C30', '#D9D2C0', '#38383D'], ['#3B3A22', '#EDE3A6', '#48472A'],
  ['#1F2A24', '#D7E8C8', '#2B3A31'],
]
export function hashStr(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) }
  return h >>> 0
}
export function duotone(title: string): { bg: string; fg: string; deep: string; shape: 'ring' | 'circle' | 'bars' } {
  const h = hashStr(title || '?')
  const [bg, fg, deep] = DUO[h % DUO.length]
  const shape = (['ring', 'circle', 'bars'] as const)[(h >>> 8) % 3]
  return { bg, fg, deep, shape }
}

/** Big backdrop word for hero cards: "Casino Royale" → "ROYALE" */
export function backdropWord(title: string): string {
  const words = title.split(/\s+/).filter((w) => w.length > 2)
  const w = words.sort((a, b) => b.length - a.length)[0] || title
  return w.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10)
}

/** Paste-friendly room code: accepts "friday-owl", "https://…/r/FRIDAY-OWL", etc. */
export function parseRoomCode(input: string): string {
  const s = input.trim()
  const m = /\/r\/([A-Za-z0-9_-]+)/.exec(s)
  const raw = m ? m[1] : s
  return raw.toUpperCase().replace(/[^A-Z0-9-]/g, '')
}
