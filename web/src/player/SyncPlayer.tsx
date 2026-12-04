// Lane C — the synced player: keeps this browser's <video> within ±80 ms of the room clock,
// slaves the sidecar audio file to the picture, and draws the whole watch-screen UI.
//
// Layout contract for other lanes:
//   <div class="nj-player" data-theatre="true|false">   ← fullscreen element, position: relative, display: flex
//     <div class="nj-stage">video + overlays + controls</div>
//     {children}                                         ← yours: absolutely-positioned things anchor to .nj-player,
//   </div>                                                  in-flow things (a chat drawer) sit to the right of the stage
// data-theatre="true" means controls + cursor are hidden: shrink faces to dots.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { targetPos } from '../../../shared/protocol'
import type { GifRef, Media, Reaction, ReactionKind, RoomEvent } from '../../../shared/protocol'
import { POPCORN } from '../../../shared/emoji'
import type { RoomConn } from '../sync/useRoom'
import { bufferPct, bufferedAhead, decide, slaveAudio, SEEK_LEAD_S } from '../sync/engine'
import type { Nudge } from '../sync/engine'
import { PlayerRoomContext } from '../sync/playerContext'
import Controls from './Controls'
import type { PopKind, ScrubMarker, SyncStatus } from './Controls'
import { BreakOverlay, Countdown, Floaters, MediaError, ReactToast, RoomPill, Stats, TapToJoin, Toast, Waiting } from './Overlays'
import type { Floater, StatsSnap } from './Overlays'
import { AudioMenu, BreakMenu, ReactionTray, pushRecent } from './Popovers'
import type { TrayTab } from './Popovers'
import { njEmojiFor } from './icons'
import { langShort, pickAudio, readLangPref, saveLangPref } from './lang'
import './player.css'
import { SoundToggle, playReaction } from '../sound'
import { usePlayerSound } from '../sound/player'

export interface SyncPlayerProps {
  room: RoomConn
  /** rendered inside the fullscreen container (face bubbles, chat drawer) */
  children?: ReactNode
  /** called when the chat button is pressed */
  onToggleChat?: () => void
  unreadChat?: number
}

const TICK_MS = 250
const DRIFT_REPORT_MS = 2000
const IDLE_MS = 2500
const IN_SYNC_MS = 80
const TOAST_MS = 3500
const FLOAT_MS = 3200
const GIF_MS = 4200
const POPCORN_MS = 2400
const REACT_TOAST_MS = 2600
/** number keys 1–4 → quick reactions */
const QUICK = ['nj_lol', 'fire_scene', 'nj_scream', 'nj_heart']
/** while playing, don't hard-seek more often than this unless the room issued a new command */
const RESEEK_GAP_MS = 2000

interface Src { fileId: string; videoUrl: string; audioUrl?: string; subsUrl?: string; subsLabel?: string; audios?: Media['audios'] }
const srcOf = (m: Media): Src => ({ fileId: m.fileId, videoUrl: m.videoUrl, audioUrl: m.audioUrl, subsUrl: m.subsUrl, subsLabel: m.subsLabel, audios: m.audios })

function ranges(el: HTMLMediaElement): [number, number][] {
  const out: [number, number][] = []
  for (let k = 0; k < el.buffered.length; k++) out.push([el.buffered.start(k), el.buffered.end(k)])
  return out
}
function readVolume(): { volume: number; muted: boolean } {
  try {
    const v = JSON.parse(localStorage.getItem('nj_volume') ?? 'null') as { volume?: unknown; muted?: unknown } | null
    if (v && typeof v.volume === 'number') return { volume: Math.max(0, Math.min(100, v.volume)), muted: v.muted === true }
  } catch { /* ignore */ }
  return { volume: 80, muted: false }
}
const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.tagName === 'INPUT' ? (t as HTMLInputElement).type !== 'range' : t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)

export default function SyncPlayer({ room, children, onToggleChat, unreadChat = 0 }: SyncPlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const audioRef = useRef<HTMLAudioElement>(null)
  const roomRef = useRef(room)
  roomRef.current = room

  const state = room.state
  const media = state?.media ?? null

  // Signed URLs may be re-minted on every state broadcast: keep the first one per file so the
  // element doesn't reload mid-film; only swap when the file changes (or the old link died).
  const [src, setSrc] = useState<Src | null>(media ? srcOf(media) : null)
  if (media ? src?.fileId !== media.fileId : src !== null) setSrc(media ? srcOf(media) : null)

  // per-person audio: each browser picks its own language track; the picture stays shared
  const [langPref, setLangPref] = useState<string | null>(() => readLangPref(state?.code))
  const audios = src?.audios ?? []
  // the room code isn't known until welcome: fall back to the saved choice for this room
  const track = pickAudio(audios, langPref ?? readLangPref(state?.code))
  const audioUrl = track?.url ?? src?.audioUrl
  const hasSidecar = !!audioUrl

  const [ui, setUi] = useState({ cur: 0, dur: 0, bufEnd: 0, driftMs: 0, buffering: false })
  const [countdown, setCountdown] = useState<number | null>(null)
  const [needsTap, setNeedsTap] = useState(false)
  const [mediaError, setMediaError] = useState<string | null>(null)
  const [cc, setCc] = useState(false)
  const [vol, setVol] = useState(readVolume)
  const [statsOpen, setStatsOpen] = useState(false)
  const [statsSnap, setStatsSnap] = useState<StatsSnap | null>(null)
  const [history, setHistory] = useState<number[]>([])
  const [fullscreen, setFullscreen] = useState(false)
  const [idle, setIdle] = useState(false)
  const [toast, setToast] = useState<{ id: number; ev: RoomEvent } | null>(null)
  const [floaters, setFloaters] = useState<Floater[]>([])
  const [reactToast, setReactToast] = useState<{ id: number; r: Reaction } | null>(null)
  const [pop, setPop] = useState<PopKind>(null)
  const [trayTab, setTrayTab] = useState<TrayTab>('emoji')

  const eng = useRef({
    nudge: 0 as Nudge,
    driftMs: 0,
    canplay: false,
    buffering: false,
    sentBuffering: false,
    sentPct: -1,
    sentAt: 0,
    lastSeekAt: 0,
    lastPbAt: 0,
    seekLead: SEEK_LEAD_S,
    seekStart: 0,
    audioLead: 0,
    audioSeekAt: 0,
    audioSeekPending: false,
    needsTap: false,
    statsOpen: false,
    error: false,
    pending: null as { pos: number; until: number } | null,
    countdownT: undefined as ReturnType<typeof setTimeout> | undefined,
  })
  eng.current.statsOpen = statsOpen

  const askTap = useCallback((err: unknown) => {
    if ((err as { name?: string } | null)?.name !== 'NotAllowedError') return
    eng.current.needsTap = true
    setNeedsTap(true)
  }, [])

  // ---------- sidecar audio follows the picture ----------
  const slave = useCallback(() => {
    const v = videoRef.current
    const a = audioRef.current
    const e = eng.current
    if (!v || !a || !a.currentSrc) return
    const stalled = v.paused || v.seeking || v.readyState < 3
    const nowP = performance.now()
    // learn how long an audio seek takes to land, so the next snap arrives on the lips
    if (e.audioSeekPending && !a.seeking && !a.paused && !stalled && a.readyState >= 3 && nowP - e.audioSeekAt > 450) {
      e.audioSeekPending = false
      const residual = v.currentTime - a.currentTime
      if (Math.abs(residual) < 1) e.audioLead = Math.max(0, Math.min(0.5, e.audioLead + residual * 0.6))
    }
    const act = slaveAudio({
      videoTime: v.currentTime, audioTime: a.currentTime, videoRate: v.playbackRate, audioRate: a.playbackRate,
      videoPaused: stalled, audioPaused: a.paused,
    })
    if (act.seekTo !== null && !a.seeking && nowP - e.audioSeekAt > 600) {
      try { a.currentTime = act.seekTo + (stalled ? 0 : e.audioLead * v.playbackRate) } catch { /* not seekable yet */ }
      e.audioSeekAt = nowP
      e.audioSeekPending = !stalled
    }
    if (act.rate !== null) a.playbackRate = act.rate
    if (act.pause) a.pause()
    if (act.play && !e.needsTap) a.play().catch(askTap)
  }, [askTap])

  // ---------- the 250 ms sync loop ----------
  const tickRef = useRef<() => void>(() => {})
  tickRef.current = () => {
    const v = videoRef.current
    const r = roomRef.current
    const st = r.state
    const e = eng.current
    if (!v || !st || !st.media || e.error) return
    const a = audioRef.current
    const now = r.serverNow()
    const pb = st.playback
    const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : st.media.durationSec ?? 0
    const clampT = (t: number) => Math.max(0, dur > 0 ? Math.min(t, dur) : t)

    // hold = stay paused on the room's frame: room paused, or counting down to a start
    const startsLater = !pb.paused && now < pb.at
    const hold = pb.paused || startsLater
    const endsAt = startsLater ? pb.at : st.phase === 'countdown' && pb.paused ? st.countdownEndsAt : undefined
    const left = endsAt !== undefined ? endsAt - now : 0
    setCountdown(hold && left > 0 ? Math.max(1, Math.min(9, Math.ceil(left / 1000))) : null)

    let driftS = 0
    if (hold) {
      if (!v.paused) v.pause()
      if (v.playbackRate !== 1) v.playbackRate = 1
      e.nudge = 0
      const dec = decide({ current: v.currentTime, target: clampT(pb.pos), playing: false, nudge: 0 })
      driftS = dec.driftS
      if (dec.action.kind === 'seek' && !v.seeking) {
        try { v.currentTime = dec.action.to } catch { /* no metadata yet */ }
        driftS = 0
      }
      // start on the exact millisecond rather than up to one tick late
      clearTimeout(e.countdownT)
      if (startsLater && left < TICK_MS) e.countdownT = setTimeout(() => tickRef.current(), Math.max(0, left))
    } else {
      const target = clampT(targetPos(pb, now))
      if (v.paused && !v.ended && !e.needsTap) v.play().catch(askTap)
      if (!v.seeking && v.readyState >= 1) {
        const dec = decide({ current: v.currentTime, target, playing: true, nudge: e.nudge, baseRate: pb.rate || 1, seekLeadS: e.seekLead })
        driftS = dec.driftS
        e.nudge = dec.nudge
        if (dec.action.kind === 'seek') {
          const nowP = performance.now()
          const atEnd = dur > 0 && target >= dur - 0.25 && v.ended
          if (!atEnd && (pb.at !== e.lastPbAt || nowP - e.lastSeekAt > RESEEK_GAP_MS)) {
            e.lastSeekAt = nowP
            e.seekStart = nowP
            try { v.currentTime = clampT(dec.action.to) } catch { /* no metadata yet */ }
          }
        }
        if (Math.abs(v.playbackRate - dec.action.rate) > 0.001) v.playbackRate = dec.action.rate
      } else {
        driftS = v.currentTime - target
      }
    }
    e.lastPbAt = pb.at
    e.driftMs = driftS * 1000
    if (a && hasSidecar) slave()

    // ---------- buffering report ----------
    const ahead = bufferedAhead(ranges(v), v.currentTime)
    const audioLow = !!a && hasSidecar && !!a.currentSrc && a.readyState < 3 && !a.seeking
    if (e.canplay) {
      if (e.buffering) {
        const healthy = v.readyState >= 3 && !v.seeking && !audioLow && (v.readyState === 4 || ahead >= 1.5 || (dur > 0 && dur - v.currentTime < 2))
        if (healthy) e.buffering = false
      } else if (!hold && !v.ended && (v.readyState < 3 || audioLow) && !v.seeking) {
        e.buffering = true
      }
      const pct = e.buffering ? bufferPct(ahead) : 100
      const nowP = performance.now()
      if (e.buffering !== e.sentBuffering || (e.buffering && pct !== e.sentPct && nowP - e.sentAt > 400)) {
        e.sentBuffering = e.buffering
        e.sentPct = pct
        e.sentAt = nowP
        r.send({ t: 'buffering', on: e.buffering, pct })
      }
    }

    const pend = e.pending && e.pending.until > performance.now() ? e.pending.pos : null
    if (!pend) e.pending = null
    const next = { cur: pend ?? (hold ? clampT(pb.pos) : v.currentTime), dur, bufEnd: v.currentTime + ahead, driftMs: e.driftMs, buffering: e.buffering }
    setUi((u) => (u.cur === next.cur && u.dur === next.dur && u.bufEnd === next.bufEnd && u.driftMs === next.driftMs && u.buffering === next.buffering ? u : next))

    if (e.statsOpen) {
      const q = typeof v.getVideoPlaybackQuality === 'function' ? v.getVideoPlaybackQuality() : null
      setStatsSnap({
        title: st.media.title, width: v.videoWidth, height: v.videoHeight, bufferAhead: ahead,
        dropped: q ? q.droppedVideoFrames : null, total: q ? q.totalVideoFrames : null,
        avMs: a && hasSidecar ? (a.currentTime - v.currentTime) * 1000 : null, rate: v.playbackRate,
      })
    }
  }

  useEffect(() => {
    const id = setInterval(() => tickRef.current(), TICK_MS)
    const e = eng.current
    return () => { clearInterval(id); clearTimeout(e.countdownT) }
  }, [])
  // react to a room command straight away instead of waiting for the next tick
  useEffect(() => { tickRef.current() }, [state, statsOpen])

  // drift report + sparkline sample every 2 s
  useEffect(() => {
    const id = setInterval(() => {
      const r = roomRef.current
      if (!r.state?.media) return
      const ms = Math.round(eng.current.driftMs)
      setHistory((h) => [...h, ms].slice(-30))
      if (r.connected) r.send({ t: 'drift', ms })
    }, DRIFT_REPORT_MS)
    return () => clearInterval(id)
  }, [])

  // new file: reset the engine
  const fileId = src?.fileId ?? null
  useEffect(() => {
    const e = eng.current
    e.canplay = false; e.buffering = false; e.sentBuffering = false; e.sentPct = -1; e.nudge = 0; e.error = false
    e.seekLead = SEEK_LEAD_S; e.audioLead = 0; e.audioSeekPending = false; e.pending = null
    setMediaError(null)
    setHistory([])
  }, [fileId])

  // (re)connected: the room forgot what it knew about this browser, say it again
  const { connected, you, send } = room
  useEffect(() => {
    if (!connected || !you) return
    const e = eng.current
    if (e.canplay) {
      send({ t: 'ready', ready: true })
      e.sentBuffering = false
      e.sentPct = -1
    }
  }, [connected, you, send])

  const myLang = state?.members.find((m) => m.id === you)?.lang
  const trackLang = track?.lang
  useEffect(() => {
    if (connected && you && trackLang && myLang !== trackLang) send({ t: 'lang', lang: trackLang })
  }, [connected, you, trackLang, myLang, send])

  // ---------- media element events ----------
  const onCanPlay = () => {
    const e = eng.current
    if (!e.canplay) {
      e.canplay = true
      roomRef.current.send({ t: 'ready', ready: true })
    }
    tickRef.current()
  }
  const onStarved = () => {
    const v = videoRef.current
    const e = eng.current
    // 'stalled' also fires when the browser idles a download with a full buffer: only count real starvation
    if (v && e.canplay && v.readyState < 3 && !e.buffering) { e.buffering = true; tickRef.current() }
  }
  const onSeeked = () => {
    const e = eng.current
    const v = videoRef.current
    if (e.seekStart && v && !v.paused) {
      const took = (performance.now() - e.seekStart) / 1000
      e.seekLead = Math.max(SEEK_LEAD_S, Math.min(3, e.seekLead * 0.5 + took * 0.5))
    }
    e.seekStart = 0
    slave()
  }
  const onVideoError = () => {
    const v = videoRef.current
    const latest = roomRef.current.state?.media
    // the signed link may simply have expired: try the room's current one once
    if (latest && src && latest.fileId === src.fileId && latest.videoUrl !== src.videoUrl) { setSrc(srcOf(latest)); return }
    eng.current.error = true
    const code = v?.error?.code
    setMediaError(code === 4 ? 'Format not supported by this browser' : code === 3 ? 'Decode error' : code === 2 ? 'Network error' : 'Playback error')
    roomRef.current.send({ t: 'ready', ready: false })
  }
  const onAudioError = () => {
    const latest = roomRef.current.state?.media
    if (!latest || !src || latest.fileId !== src.fileId) return
    const fresh = pickAudio(latest.audios, langPref ?? readLangPref(roomRef.current.state?.code))?.url ?? latest.audioUrl
    if (fresh && fresh !== audioUrl) setSrc(srcOf(latest))
  }
  const chooseLang = (lang: string) => {
    setLangPref(lang)
    saveLangPref(roomRef.current.state?.code, lang)
    const e = eng.current
    e.audioLead = 0; e.audioSeekPending = false; e.audioSeekAt = 0
    roomRef.current.send({ t: 'lang', lang })
    setPop(null)
  }
  const onTap = () => {
    const v = videoRef.current
    const a = audioRef.current
    eng.current.needsTap = false
    setNeedsTap(false)
    const pb = roomRef.current.state?.playback
    const hold = !pb || pb.paused || roomRef.current.serverNow() < pb.at
    // must run inside the tap: unlock both elements, the loop re-aligns them
    if (v) v.play().then(() => { if (hold) v.pause() }, askTap)
    if (a && hasSidecar) a.play().then(() => { if (hold) a.pause() }, askTap)
    tickRef.current()
  }

  // ---------- volume / mute / captions ----------
  useEffect(() => {
    const v = videoRef.current
    const a = audioRef.current
    if (v) { v.muted = hasSidecar || vol.muted; v.volume = vol.volume / 100 }
    if (a) { a.muted = vol.muted; a.volume = vol.volume / 100 }
    try { localStorage.setItem('nj_volume', JSON.stringify(vol)) } catch { /* ignore */ }
  }, [vol, hasSidecar, fileId, audioUrl])
  const applyCc = useCallback(() => {
    const tt = videoRef.current?.textTracks
    if (!tt) return
    for (let k = 0; k < tt.length; k++) tt[k].mode = cc ? 'showing' : 'hidden'
  }, [cc])
  useEffect(applyCc, [applyCc, src?.subsUrl])

  // ---------- user actions: tell the room, the room drives the element ----------
  const me = state?.members.find((m) => m.id === room.you)
  const canControl = !!state && (state.controls === 'everyone' || me?.role === 'host')
  const act = useRef({
    playPause: () => {}, seekBy: (_d: number) => {}, seekTo: (_p: number) => {}, react: (_k: ReactionKind) => {},
    mute: () => {}, cc: () => {}, fullscreen: () => {}, stats: () => {}, tray: (_t: TrayTab) => {}, breakMenu: () => {}, closePop: () => false as boolean,
  })
  const seekTo = (pos: number) => {
    const st = roomRef.current.state
    if (!st || !canControl) return
    const d = ui.dur
    const p = Math.max(0, d > 0 ? Math.min(pos, d - 0.5) : pos)
    eng.current.pending = { pos: p, until: performance.now() + 1200 }
    setUi((u) => ({ ...u, cur: p }))
    room.send({ t: 'seek', pos: p })
  }
  act.current = {
    playPause: () => {
      const st = roomRef.current.state
      const v = videoRef.current
      if (!st || !canControl) return
      const pos = v && !eng.current.error ? v.currentTime : st.playback.pos
      room.send(st.playback.paused ? { t: 'play', pos } : { t: 'pause', pos })
    },
    seekBy: (d) => {
      const e = eng.current
      const base = e.pending && e.pending.until > performance.now() ? e.pending.pos : videoRef.current?.currentTime ?? ui.cur
      seekTo(base + d)
    },
    seekTo,
    react: (kind) => { pushRecent({ kind }); room.send({ t: 'react', kind }) },
    tray: (t) => { if (pop === 'react' && trayTab === t) setPop(null); else { setTrayTab(t); setPop('react') } },
    breakMenu: () => { if (roomRef.current.state?.phase === 'playing' || pop === 'break') setPop((x) => (x === 'break' ? null : 'break')) },
    closePop: () => { if (pop === null) return false; setPop(null); return true },
    mute: () => setVol((x) => (x.muted || x.volume === 0 ? { volume: x.volume === 0 ? 60 : x.volume, muted: false } : { ...x, muted: true })),
    cc: () => { if (src?.subsUrl) setCc((c) => !c) },
    fullscreen: () => {
      const el = containerRef.current as (HTMLDivElement & { webkitRequestFullscreen?: () => void }) | null
      const doc = document as Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void }
      if (!el) return
      if (document.fullscreenElement || doc.webkitFullscreenElement) {
        if (document.exitFullscreen) void document.exitFullscreen().catch(() => {})
        else doc.webkitExitFullscreen?.()
      } else if (el.requestFullscreen) void el.requestFullscreen().catch(() => {})
      else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen()
      else (videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null)?.webkitEnterFullscreen?.() // iPhone: video-only
    },
    stats: () => setStatsOpen((o) => !o),
  }

  useEffect(() => {
    const onFs = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null }
      setFullscreen((document.fullscreenElement ?? doc.webkitFullscreenElement ?? null) === containerRef.current)
    }
    document.addEventListener('fullscreenchange', onFs)
    document.addEventListener('webkitfullscreenchange', onFs)
    return () => { document.removeEventListener('fullscreenchange', onFs); document.removeEventListener('webkitfullscreenchange', onFs) }
  }, [])

  // ---------- idle → theatre mode ----------
  const idleT = useRef<ReturnType<typeof setTimeout>>(undefined)
  const wake = useCallback(() => {
    setIdle(false)
    clearTimeout(idleT.current)
    idleT.current = setTimeout(() => setIdle(true), IDLE_MS)
  }, [])
  useEffect(() => { wake(); return () => clearTimeout(idleT.current) }, [wake])

  // ---------- keyboard ----------
  useEffect(() => {
    const ours = (t: EventTarget | null) => t instanceof Node && !!containerRef.current?.contains(t)
    const widget = (t: EventTarget | null) => t instanceof HTMLElement && !!t.closest('button, a[href], [role="slider"], [role="button"], summary')
    const onKey = (ev: KeyboardEvent) => {
      if (ev.defaultPrevented || ev.ctrlKey || ev.metaKey || ev.altKey || isTyping(ev.target)) return
      // another lane's focused button keeps its own Space / arrows
      if (widget(ev.target) && !ours(ev.target) && (ev.key === ' ' || ev.key.startsWith('Arrow'))) return
      const a = act.current
      const k = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key
      let hit = true
      if (k === ' ' || ev.code === 'Space') { if (!ev.repeat) a.playPause() }
      else if (k === 'ArrowLeft') a.seekBy(-10)
      else if (k === 'ArrowRight') a.seekBy(10)
      else if (ev.repeat) hit = false
      else if (k === 'f') a.fullscreen()
      else if (k === 'c') a.cc()
      else if (k === 'i') a.stats()
      else if (k === 'm') a.mute()
      else if (k >= '1' && k <= '4') a.react(QUICK[Number(k) - 1])
      else if (k === 'e') a.tray('emoji')
      else if (k === 'g') a.tray('gifs')
      else if (k === 'b') a.breakMenu()
      else if (k === 'Escape') hit = a.closePop()
      else hit = false
      if (hit) { ev.preventDefault(); wake() }
    }
    // Firefox clicks a focused button on Space keyup: swallow it so Space only ever means play/pause here
    const onKeyUp = (ev: KeyboardEvent) => {
      if ((ev.key === ' ' || ev.code === 'Space') && !isTyping(ev.target) && (ours(ev.target) || !widget(ev.target))) ev.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onKeyUp)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKeyUp) }
  }, [wake])

  // ---------- toasts from room events ----------
  const seenEv = useRef<RoomEvent | null | undefined>(undefined)
  const toastId = useRef(0)
  const toastT = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(toastT.current), [])
  useEffect(() => {
    const last = room.events[room.events.length - 1] ?? null
    if (seenEv.current === undefined) { seenEv.current = last; return } // don't replay history on mount
    if (!last || last === seenEv.current) return
    seenEv.current = last
    if (last.kind === 'join' && last.by !== undefined && last.by === roomRef.current.you) return
    const id = ++toastId.current
    setToast({ id, ev: last })
    clearTimeout(toastT.current)
    toastT.current = setTimeout(() => setToast((x) => (x?.id === id ? null : x)), TOAST_MS)
  }, [room.events])

  // ---------- floating reactions ----------
  const seenReact = useRef<Reaction | null>(null)
  const floatId = useRef(0)
  const floatTs = useRef(new Set<ReturnType<typeof setTimeout>>())
  useEffect(() => {
    const list = room.reactions
    const last = list[list.length - 1] ?? null
    if (!last || last === seenReact.current) return
    const from = seenReact.current ? list.lastIndexOf(seenReact.current) : -1
    seenReact.current = last
    // a welcome replaces the whole list: only float what just happened
    const cutoff = roomRef.current.serverNow() - 4000
    const fresh = list.slice(from + 1).filter((r) => r.at >= cutoff).slice(-6)
    if (!fresh.length) return
    const add = fresh.map((r) => ({ id: ++floatId.current, r, x: Math.round(Math.random() * 70), tilt: Math.round((Math.random() - 0.5) * 12) }))
    setFloaters((f) => {
      const next = [...f, ...add].slice(-16)
      // at most two GIF cards on screen: the oldest makes room
      const gifs = next.filter((x) => x.r.kind === 'gif')
      return gifs.length > 2 ? next.filter((x) => x.r.kind !== 'gif' || gifs.slice(-2).includes(x)) : next
    })
    const filmOn = !(roomRef.current.state?.playback.paused ?? true)
    for (const x of add) {
      playReaction(x.r.kind === 'gif' ? 'gif' : x.r.kind === POPCORN ? POPCORN : njEmojiFor(x.r.kind), { quiet: filmOn })
      const ms = x.r.kind === 'gif' ? GIF_MS : x.r.kind === POPCORN ? POPCORN_MS : FLOAT_MS
      const t = setTimeout(() => { floatTs.current.delete(t); setFloaters((f) => f.filter((y) => y.id !== x.id)) }, ms)
      floatTs.current.add(t)
    }
    const other = [...add].reverse().find((x) => x.r.by !== roomRef.current.you)
    if (other) {
      const id = other.id
      setReactToast({ id, r: other.r })
      const t = setTimeout(() => { floatTs.current.delete(t); setReactToast((x) => (x?.id === id ? null : x)) }, REACT_TOAST_MS)
      floatTs.current.add(t)
    }
  }, [room.reactions])
  useEffect(() => { const ts = floatTs.current; return () => ts.forEach(clearTimeout) }, [])

  // ---------- reaction markers on the scrubber ----------
  const markers = useMemo((): ScrubMarker[] => {
    if (ui.dur <= 0) return []
    const buckets = new Map<number, { n: number; kinds: Map<string, number> }>()
    for (const r of room.reactions) {
      const b = Math.round((r.pos / ui.dur) * 125) // 0.8 % wide buckets
      if (b < 0 || b > 125) continue
      const e = buckets.get(b) ?? { n: 0, kinds: new Map<string, number>() }
      e.n++
      if (r.kind !== 'gif') { const id = njEmojiFor(r.kind); e.kinds.set(id, (e.kinds.get(id) ?? 0) + 1) }
      buckets.set(b, e)
    }
    const top = [...buckets].sort((x, y) => y[1].n - x[1].n).slice(0, 40)
    // the busiest moments get a tiny emoji; neighbours closer than ~3 % stay ticks so they don't overlap
    const drawn: number[] = []
    return top.map(([b, e]) => {
      const pct = b * 0.8
      const kind = [...e.kinds].sort((x, y) => y[1] - x[1])[0]?.[0]
      const room4 = drawn.length < 12 && drawn.every((d) => Math.abs(d - pct) >= 3)
      if (kind && room4) drawn.push(pct)
      return { pct, h: Math.min(14, 5 + e.n * 2), emoji: kind && room4 ? kind : undefined }
    })
  }, [room.reactions, ui.dur])

  // ---------- render ----------
  const roomPlaying = !!state && !state.playback.paused
  const waiting = !!state && state.waitingFor.length > 0
  const long = ui.dur >= 3600
  const status: SyncStatus = !room.connected ? 'offline' : Math.abs(ui.driftMs) < IN_SYNC_MS && !ui.buffering ? 'sync' : 'syncing'
  const brk = state?.break && state.break.until > 0 ? state.break : null
  const theatre = idle && roomPlaying && countdown === null && !needsTap && !mediaError && !waiting && !brk && pop === null
  const pct = ui.dur > 0 ? Math.min(100, (ui.cur / ui.dur) * 100) : 0
  const title = media ? `${media.title}${media.year ? ` (${media.year})` : ''}` : 'Movie'
  const ctx = useMemo(() => ({ state, you: room.you }), [state, room.you])
  const isHost = me?.role === 'host'
  const brkTotal = useRef({ by: '', until: 0, total: 0 })
  if (brk && (brkTotal.current.by !== brk.by || brkTotal.current.until !== brk.until)) {
    // ring length = time left when we first saw this break; "+1 min" lengthens it instead of resetting
    const bt = brkTotal.current
    const total = bt.by === brk.by && bt.until > 0 && brk.until > bt.until ? bt.total + (brk.until - bt.until) : Math.max(0, brk.until - room.serverNow())
    brkTotal.current = { by: brk.by, until: brk.until, total }
  } else if (!brk && brkTotal.current.by) brkTotal.current = { by: '', until: 0, total: 0 }
  const onlineCount = state?.members.filter((m) => m.online).length ?? 0
  usePlayerSound({ you: room.you, events: room.events, countdown: mediaError ? null : countdown, playing: roomPlaying, breakActive: !!brk, pop, unreadChat })
  const sendGif = (g: GifRef) => { room.send({ t: 'react', kind: 'gif', gif: g }); setPop(null) }

  return (
    <div
      ref={containerRef}
      className="nj-player"
      data-theatre={theatre ? 'true' : 'false'}
      data-fullscreen={fullscreen || undefined}
      onPointerMove={wake}
      onPointerDown={wake}
      onFocus={wake}
    >
      <div className="nj-stage" role="region" aria-label={`${title}, ${roomPlaying ? 'playing' : 'paused'}`} onDoubleClick={(e) => { if (e.target === videoRef.current) act.current.fullscreen() }}>
        {src ? (
          <video
            key={src.fileId}
            ref={videoRef}
            className="nj-video"
            src={src.videoUrl}
            playsInline
            preload="auto"
            muted={hasSidecar || vol.muted}
            onCanPlay={onCanPlay}
            onPlaying={() => { slave(); tickRef.current() }}
            onWaiting={() => { onStarved(); slave() }}
            onStalled={onStarved}
            onSeeking={slave}
            onSeeked={onSeeked}
            onPlay={slave}
            onPause={slave}
            onRateChange={slave}
            onLoadedMetadata={() => { applyCc(); tickRef.current() }}
            onError={onVideoError}
          >
            {src.subsUrl && <track kind="subtitles" src={src.subsUrl} label={src.subsLabel ?? 'English'} srcLang="en" />}
          </video>
        ) : (
          <div className="nj-cover nj-empty"><p>{state ? 'Nothing is playing yet.' : room.connected ? 'Joining the room…' : 'Connecting…'}</p></div>
        )}
        {src && audioUrl && <audio key={`${src.fileId}:${track?.lang ?? ''}`} ref={audioRef} src={audioUrl} preload="auto" hidden onError={onAudioError} onCanPlay={slave} onLoadedMetadata={slave} />}

        <Floaters items={floaters} />
        {state && <RoomPill code={state.code} title={media?.title ?? 'Nightjar'} />}
        {state && <SoundToggle className="nj-sfx-player" />}
        {toast && !waiting && !brk && state ? <Toast key={toast.id} ev={toast.ev} members={state.members} long={long} />
          : reactToast && !waiting && !brk && state ? <ReactToast key={reactToast.id} r={reactToast.r} members={state.members} /> : null}
        {brk && state && !mediaError && (
          <BreakOverlay
            brk={brk} serverNow={room.serverNow} total={brkTotal.current.total} long={long} pos={state.playback.pos} people={onlineCount}
            isMe={brk.by === room.you} canResume={isHost || brk.by === room.you}
            onExtend={() => room.send({ t: 'breakExtend', minutes: 1 })} onResume={() => room.send({ t: 'breakEnd' })}
          />
        )}
        {statsOpen && statsSnap && state && (
          <Stats snap={statsSnap} state={state} you={room.you} driftMs={ui.driftMs} history={history} offsetMs={room.clockOffsetMs} rttMs={room.rttMs} onClose={() => setStatsOpen(false)} />
        )}
        {countdown !== null && !mediaError && <Countdown n={countdown} />}
        {waiting && !brk && state && !mediaError && (
          <Waiting
            state={state} you={room.you} canSkip={canControl} long={long}
            onSkip={(memberId) => room.send({ t: 'skipWait', memberId })}
            onPause={() => room.send({ t: 'pause', pos: state.playback.pos })}
          />
        )}
        {needsTap && !mediaError && <TapToJoin onTap={onTap} />}
        {mediaError && <MediaError detail={mediaError} />}

        {src && (
          <>
            <p className="nj-hint" aria-hidden="true">Move the mouse for controls</p>
            <div className="nj-hairline" role="progressbar" aria-label="Playback position" aria-valuemin={0} aria-valuemax={Math.round(ui.dur)} aria-valuenow={Math.round(ui.cur)}>
              <span style={{ width: `${pct}%` }} />
            </div>
            <Controls
              hidden={theatre}
              cur={ui.cur} dur={ui.dur} bufferedEnd={ui.bufEnd} markers={markers}
              playing={roomPlaying} canControl={canControl}
              onPlayPause={() => act.current.playPause()} onSeekBy={(d) => act.current.seekBy(d)} onSeekTo={seekTo}
              volume={vol.volume} muted={vol.muted}
              onVolume={(v) => setVol({ volume: v, muted: false })} onMute={() => act.current.mute()}
              hasSubs={!!src.subsUrl} ccOn={cc} onCc={() => act.current.cc()}
              status={status} driftMs={ui.driftMs} statsOpen={statsOpen} onStats={() => act.current.stats()}
              statusText={brk ? `Paused · ${brk.by === room.you ? 'you’re' : brk.name} away` : undefined}
              onToggleChat={onToggleChat} unreadChat={unreadChat}
              fullscreen={fullscreen} onFullscreen={() => act.current.fullscreen()}
              pop={pop} onPop={setPop}
              audioLabel={audios.length > 1 && track ? langShort(track.lang) : undefined}
              breakActive={!!brk} breakAvailable={state?.phase === 'playing'}
              popcorn={me?.snack === 'popcorn'} onPopcorn={() => act.current.react(POPCORN)}
            >
              {pop === 'react' && state && (
                <ReactionTray tab={trayTab} onTab={setTrayTab} roomCode={state.code} onEmoji={(id) => { act.current.react(id); setPop(null) }} onGif={sendGif} onClose={() => setPop(null)} />
              )}
              {pop === 'audio' && audios.length > 1 && (
                <AudioMenu audios={audios} current={track?.lang ?? null} title={media?.title} onPick={chooseLang} onClose={() => setPop(null)} />
              )}
              {pop === 'break' && !brk && (
                <BreakMenu people={onlineCount} onPick={(minutes) => { room.send({ t: 'break', minutes }); setPop(null) }} onClose={() => setPop(null)} />
              )}
            </Controls>
          </>
        )}
      </div>
      <PlayerRoomContext.Provider value={ctx}>{children}</PlayerRoomContext.Provider>
    </div>
  )
}
