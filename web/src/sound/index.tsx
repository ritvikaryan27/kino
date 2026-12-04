// Public face of the sound engine: the useSfx() hook, the <SoundToggle/> glass button and reaction sounds.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import * as engine from './engine'
import type { SoundName } from './engine'
import './sound.css'

export * from './engine'

export const sfx = engine

/** the engine plus live volume/mute (re-renders on change) */
export function useSfx() {
  const s = useSyncExternalStore(engine.subscribe, engine.getSettings, engine.getSettings)
  return { ...engine, volume: s.volume, muted: s.muted }
}

// ---------- reactions (rate-limited: max ~4 sounds a second, quieter when stacked) ----------
const recentReacts: number[] = []
const REACT: Record<string, { name: SoundName; volume: number; rate?: number }> = {
  nj_lol: { name: 'boing', volume: 0.35 },
  nj_scream: { name: 'squeak', volume: 0.3, rate: 1.2 },
  fire_scene: { name: 'whoosh', volume: 0.45 },
  clap_clap: { name: 'clap', volume: 0.5 },
  nj_heart: { name: 'chime', volume: 0.4 },
  popcorn: { name: 'popcorn', volume: 0.5 },
}
/** play the sound for a reaction that just arrived (kind = resolved Nightjar emoji id, 'popcorn' or 'gif') */
export function playReaction(kind: string, opts: { quiet?: boolean } = {}) {
  const now = performance.now()
  while (recentReacts.length && now - recentReacts[0] > 1000) recentReacts.shift()
  if (recentReacts.length >= 4) return
  const stack = recentReacts.length
  recentReacts.push(now)
  const k = (opts.quiet ? 0.6 : 1) / (1 + stack * 0.45)
  if (kind === 'gif') {
    engine.play('whoosh', { volume: 0.3 * k, rate: 1.4 })
    engine.play('thunk', { volume: 0.5 * k, delay: 0.32 })
    return
  }
  const r = REACT[kind] ?? { name: 'pop' as SoundName, volume: 0.4 }
  engine.play(r.name, { volume: r.volume * k, rate: r.rate, pan: (Math.random() - 0.5) * 0.6 })
}

// ---------- <SoundToggle/> ----------
const Speaker = ({ level, muted }: { level: number; muted: boolean }) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor" stroke="none" />
    {muted ? (
      <path d="M16.5 9.5l5 5M21.5 9.5l-5 5" />
    ) : (
      <>
        <path d="M16 9.5a3.5 3.5 0 0 1 0 5" />
        {level > 0.5 && <path d="M18.5 7a7 7 0 0 1 0 10" />}
      </>
    )}
  </svg>
)

/** speaker button: click = mute/unmute, hover or long-press = a small volume slider */
export function SoundToggle({ className = '' }: { className?: string }) {
  const { volume, muted } = useSfx()
  const [open, setOpen] = useState(false)
  const press = useRef<ReturnType<typeof setTimeout>>(undefined)
  const longPressed = useRef(false)
  const hideT = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => { clearTimeout(press.current); clearTimeout(hideT.current) }, [])
  const show = () => { clearTimeout(hideT.current); setOpen(true) }
  const hideSoon = (ms = 900) => { clearTimeout(hideT.current); hideT.current = setTimeout(() => setOpen(false), ms) }
  const off = muted || volume <= 0
  return (
    <div
      className={`nj-sfx ${className}`}
      onPointerEnter={(e) => { if (e.pointerType === 'mouse') show() }}
      onPointerLeave={(e) => { if (e.pointerType === 'mouse') hideSoon(500) }}
    >
      <button
        type="button"
        className="nj-sfx-btn"
        aria-label={off ? 'Sound effects off — turn on' : 'Sound effects on — mute'}
        aria-pressed={!off}
        title={off ? 'Sound effects: off' : 'Sound effects: on'}
        onPointerDown={(e) => {
          longPressed.current = false
          if (e.pointerType === 'mouse') return
          clearTimeout(press.current)
          press.current = setTimeout(() => { longPressed.current = true; show(); hideSoon(3500) }, 450)
        }}
        onPointerUp={() => clearTimeout(press.current)}
        onPointerCancel={() => clearTimeout(press.current)}
        onContextMenu={(e) => e.preventDefault()}
        onClick={() => {
          if (longPressed.current) { longPressed.current = false; return }
          if (off) { if (volume <= 0) engine.setVolume(0.35); else engine.setMuted(false); engine.play('toggle', { volume: 0.5 }) }
          else engine.setMuted(true)
        }}
      >
        <Speaker level={volume} muted={off} />
      </button>
      {open && (
        <div className="nj-sfx-pop" onPointerDown={() => clearTimeout(hideT.current)}>
          <input
            type="range" min={0} max={100} step={1} value={Math.round((off ? 0 : volume) * 100)}
            aria-label="Sound effects volume"
            onChange={(e) => engine.setVolume(Number(e.target.value) / 100)}
            onPointerUp={() => { engine.play('tick', { volume: 0.6 }); hideSoon(2000) }}
          />
        </div>
      )}
    </div>
  )
}
