import type { RoomEvent } from '../../../shared/protocol'

/** 3733 → "1:02:13"; short films show "m:ss" unless `long` is set. */
export function fmtTime(sec: number, long = false): string {
  const t = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0))
  const h = Math.floor(t / 3600)
  const m = Math.floor((t % 3600) / 60)
  const s = t % 60
  const ss = String(s).padStart(2, '0')
  if (h > 0 || long) return `${h}:${String(m).padStart(2, '0')}:${ss}`
  return `${m}:${ss}`
}

export function fmtMs(ms: number): string {
  const r = Math.round(ms)
  return `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r)} ms`
}

export function joinNames(names: string[]): string {
  if (names.length === 0) return 'someone'
  if (names.length === 1) return names[0]
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

export interface ToastText { who?: string; text: string; time?: string; icon: 'play' | 'pause' | 'seek' | 'person' | 'wait' | 'info' }

export function describeEvent(ev: RoomEvent, long: boolean): ToastText {
  const who = ev.name
  const time = ev.pos === undefined ? undefined : fmtTime(ev.pos, long)
  switch (ev.kind) {
    case 'play': return { who, text: who ? 'resumed' : 'Resumed', time, icon: 'play' }
    case 'pause': return { who, text: who ? 'paused at' : 'Paused at', time, icon: 'pause' }
    case 'seek': return { who, text: who ? 'jumped to' : 'Jumped to', time, icon: 'seek' }
    case 'join': return { who, text: who ? 'joined' : 'Someone joined', icon: 'person' }
    case 'leave': return { who, text: who ? 'left' : 'Someone left', icon: 'person' }
    case 'wait': return { text: `Waiting for ${joinNames(ev.names ?? (who ? [who] : []))}…`, icon: 'wait' }
    case 'resume': return { text: 'Everyone’s ready — playing', icon: 'play' }
    case 'controls': return { who, text: who ? 'changed who can control the movie' : 'Controls changed', icon: 'info' }
    case 'start': return { who, text: who ? 'started the movie' : 'Starting', icon: 'play' }
    case 'end': return { who, text: who ? 'ended the movie' : 'The movie ended', icon: 'info' }
    case 'break': {
      if (ev.detail?.startsWith('+')) {
        const n = Number(ev.detail.slice(1)) || 1
        return { who, text: `${who ? 'extended the break' : 'Break extended'} by ${n} min`, icon: 'wait' }
      }
      return { who, text: who ? `is on a quick break${ev.detail ? ` (${ev.detail} min)` : ''}` : 'Quick break', icon: 'pause' }
    }
    case 'breakEnd': return { text: 'Break over — playing', icon: 'play' }
    case 'media': return { who, text: who ? 'changed the movie' : 'Movie changed', icon: 'info' }
    case 'lang': return { who, text: `switched audio${ev.detail ? ` to ${ev.detail}` : ''} — still in sync`, icon: 'info' }
    case 'seat': return { who, text: `sat in ${ev.detail ?? 'a seat'}`, icon: 'person' }
    case 'rate': return { who, text: 'rated the movie', icon: 'info' }
    default: return { who, text: String(ev.kind), icon: 'info' }
  }
}
