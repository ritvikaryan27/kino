import { useEffect, useState } from 'react'
import type { BreakState, Member, Reaction, RoomEvent, RoomState } from '../../../shared/protocol'
import { POPCORN } from '../../../shared/emoji'
import { Emoji } from '../emoji'
import { GifView } from '../gif/GifPicker'
import { describeEvent, fmtMs, fmtTime, joinNames } from './format'
import { AlertIcon, CheckIcon, ClockIcon, CloseIcon, InfoIcon, KernelIcon, PauseIcon, PersonIcon, PlayIcon, SeekIcon, njEmojiFor } from './icons'

const initial = (name: string) => (name.trim()[0] ?? '?').toUpperCase()

// ---------- toast ----------
export function Toast({ ev, members, long }: { ev: RoomEvent; members: Member[]; long: boolean }) {
  const t = describeEvent(ev, long)
  const m = ev.by ? members.find((x) => x.id === ev.by) : undefined
  return (
    <div className="nj-toast nj-glass" role="status">
      <span aria-hidden="true" className="nj-spec" />
      {t.who && <span aria-hidden="true" className="nj-toast-av" style={{ background: m?.color ?? 'var(--surface-2)', color: m ? 'var(--ink)' : 'var(--text)' }}>{initial(t.who)}</span>}
      <span className="nj-toast-ic" aria-hidden="true">
        {t.icon === 'play' && <PlayIcon size={14} />}
        {t.icon === 'pause' && <PauseIcon size={14} />}
        {t.icon === 'seek' && <SeekIcon />}
        {t.icon === 'person' && <PersonIcon />}
        {t.icon === 'wait' && <ClockIcon />}
        {t.icon === 'info' && <InfoIcon />}
      </span>
      <span>
        {t.who && <><strong>{t.who}</strong>{' '}</>}
        {t.text}
        {t.time && <>{t.icon === 'play' ? ' · ' : ' '}<span className="nj-mono">{t.time}</span></>}
      </span>
    </div>
  )
}

// ---------- reactions: rising emoji, GIF cards, popcorn ----------
export interface Floater { id: number; r: Reaction; x: number; tilt: number }
const POP_KERNELS = 8
export function Floaters({ items }: { items: Floater[] }) {
  const emoji = items.filter((f) => f.r.kind !== 'gif' && f.r.kind !== POPCORN)
  const gifs = items.filter((f) => f.r.kind === 'gif' && f.r.gif).slice(-2)
  const pops = items.filter((f) => f.r.kind === POPCORN)
  return (
    <>
      <div className="nj-floaters" aria-hidden="true">
        {emoji.map((f) => (
          <div key={f.id} className="nj-float" style={{ left: `${f.x}%` }}>
            <span className="nj-float-ic"><Emoji id={njEmojiFor(f.r.kind)} size={52} animate /></span>
            <span className="nj-pchip">{f.r.name}</span>
          </div>
        ))}
      </div>
      {gifs.map((f, k) => (
        <figure key={f.id} className="nj-gifcard nj-glass" aria-label={`${f.r.name} sent a GIF: ${f.r.gif!.title}`} style={{ ['--tilt' as string]: `${f.tilt}deg`, ['--slot' as string]: k }}>
          <span aria-hidden="true" className="nj-spec" />
          <div className="nj-gifcard-media"><GifView gif={f.r.gif!} width={260} /></div>
          <figcaption className="nj-pchip">{f.r.name}</figcaption>
        </figure>
      ))}
      {pops.map((f) => <PopcornThrow key={f.id} seed={f.id} name={f.r.name} x={f.x} />)}
    </>
  )
}

function PopcornThrow({ seed, name, x }: { seed: number; name: string; x: number }) {
  // deterministic scatter per throw so re-renders don't reshuffle the arcs
  const rnd = (k: number) => { const v = Math.sin(seed * 97.13 + k * 13.7) * 43758.5453; return v - Math.floor(v) }
  const land = { x: 30 + x * 0.6, y: 30 + rnd(99) * 22 }
  return (
    <div className="nj-popcorn" aria-hidden="true" style={{ ['--lx' as string]: `${land.x}%`, ['--ly' as string]: `${land.y}%` }}>
      {Array.from({ length: POP_KERNELS }, (_, k) => (
        <span
          key={k}
          className="nj-kernel-x"
          style={{
            ['--sx' as string]: `${(rnd(k) - 0.5) * 120}px`,
            ['--dx' as string]: `${(rnd(k + 10) - 0.5) * 160}px`,
            ['--dy' as string]: `${(rnd(k + 20) - 0.5) * 90}px`,
            ['--rot' as string]: `${Math.round((rnd(k + 30) - 0.5) * 720)}deg`,
            animationDelay: `${k * 35}ms`,
          }}
        >
          <span className="nj-kernel-y" style={{ animationDelay: `${k * 35}ms` }}><KernelIcon size={16 + Math.round(rnd(k + 40) * 10)} /></span>
        </span>
      ))}
      <span className="nj-pop-burst" />
      <span className="nj-pchip nj-pop-who">{name} threw popcorn</span>
    </div>
  )
}

/** "Priya reacted with :nj_scream:" */
export function ReactToast({ r, members }: { r: Reaction; members: Member[] }) {
  const m = members.find((x) => x.id === r.by)
  const isGif = r.kind === 'gif'
  const isPop = r.kind === POPCORN
  return (
    <div className="nj-toast nj-glass" role="status">
      <span aria-hidden="true" className="nj-spec" />
      <span aria-hidden="true" className="nj-toast-av" style={{ background: m?.color ?? 'var(--surface-2)' }}>{initial(r.name)}</span>
      <span>
        <strong>{r.name}</strong>{' '}
        {isGif ? <>sent a GIF</> : isPop ? <>threw popcorn at the screen</> : <>reacted with</>}
      </span>
      {!isGif && !isPop && <><Emoji id={njEmojiFor(r.kind)} size={24} /><strong className="nj-toast-code">:{njEmojiFor(r.kind)}:</strong></>}
    </div>
  )
}

// ---------- room pill (top-left) ----------
export function RoomPill({ code, title }: { code: string; title: string }) {
  return (
    <div className="nj-roompill nj-glass">
      <span aria-hidden="true" className="nj-spec" />
      <span aria-hidden="true" className="nj-roompill-ic"><MoonIcon /></span>
      <span className="nj-roompill-code">{code}</span>
      <span aria-hidden="true" className="nj-roompill-dot">·</span>
      <span className="nj-roompill-title">{title}</span>
    </div>
  )
}
const MoonIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" /></svg>
)

// ---------- bathroom break ----------
const BRK_R = 86
const BRK_C = 2 * Math.PI * BRK_R
export function BreakOverlay({ brk, serverNow, total, canResume, isMe, long, pos, people, onExtend, onResume }: {
  brk: BreakState; serverNow: () => number; total: number; canResume: boolean; isMe: boolean; long: boolean; pos: number; people: number
  onExtend: () => void; onResume: () => void
}) {
  const [now, setNow] = useState(serverNow)
  useEffect(() => { const id = setInterval(() => setNow(serverNow()), 250); return () => clearInterval(id) }, [serverNow])
  const leftMs = Math.max(0, brk.until - now)
  const left = Math.ceil(leftMs / 1000)
  const frac = total > 0 ? Math.min(1, leftMs / total) : 0
  const mmss = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`
  const totS = Math.round(total / 1000)
  const back = new Date(Date.now() + leftMs).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  const who = isMe ? 'You’re' : `${brk.name}’s`
  return (
    <div className="nj-cover nj-break">
      <div className="nj-held nj-glass">
        <span aria-hidden="true" className="nj-spec" />
        <PauseIcon size={12} /> Frame held at <span className="nj-mono">{fmtTime(pos, long)}</span>{people > 1 ? ` for all ${people}` : ''}
      </div>
      <section className="nj-break-card nj-glass" role="status" aria-labelledby="nj-break-h">
        <span aria-hidden="true" className="nj-spec" />
        <p className="nj-break-kicker">Bathroom break</p>
        <h2 id="nj-break-h">{who} on a quick break</h2>
        <div className="nj-break-ring" role="timer" aria-label={`${Math.floor(left / 60)} minutes ${left % 60} seconds left`}>
          <svg aria-hidden="true" width="196" height="196" viewBox="0 0 196 196">
            <circle cx="98" cy="98" r={BRK_R} fill="rgba(10,8,20,0.35)" stroke="rgba(255,255,255,0.14)" strokeWidth="12" />
            <circle cx="98" cy="98" r={BRK_R} fill="none" stroke="var(--coral)" strokeWidth="12" strokeLinecap="round" strokeDasharray={BRK_C} strokeDashoffset={BRK_C * (1 - frac)} className="nj-break-arc" />
          </svg>
          <div aria-hidden="true" className="nj-break-num">
            <span>{leftMs > 0 ? mmss : 'Back!'}</span>
            {totS > 0 && <small>of {Math.floor(totS / 60)}:{String(totS % 60).padStart(2, '0')}</small>}
          </div>
        </div>
        <p className="nj-break-sub">{leftMs > 0 ? <>Paused for everyone · back by <b>{back}</b></> : <>Starting again…</>}</p>
        <div className="nj-break-actions">
          <button type="button" className="nj-gchip nj-gchip-lg" onClick={onExtend}>+1 min <span className="nj-tag">{isMe ? 'for me' : `for ${brk.name}`}</span></button>
          {canResume && (
            <button type="button" className="nj-gchip nj-gchip-lg nj-gchip-strong" onClick={onResume}><PlayIcon size={14} /> Resume now {!isMe && <span className="nj-tag nj-tag-amber">Host</span>}</button>
          )}
        </div>
      </section>
    </div>
  )
}

// ---------- countdown ----------
export function Countdown({ n }: { n: number }) {
  return (
    <div className="nj-cover nj-countdown" role="status" aria-live="assertive" aria-label={`Starting in ${n}`}>
      <p className="nj-count-label">Starting together in</p>
      <p className="nj-count-n" key={n}>{n}</p>
    </div>
  )
}

// ---------- autoplay gate ----------
export function TapToJoin({ onTap }: { onTap: () => void }) {
  return (
    <button type="button" className="nj-cover nj-tap" onClick={onTap}>
      <span className="nj-tap-ring" aria-hidden="true"><PlayIcon size={34} /></span>
      <span className="nj-tap-title">Tap to join the movie</span>
      <span className="nj-tap-sub">Your browser needs one tap before it plays sound.</span>
    </button>
  )
}

// ---------- error ----------
export function MediaError({ detail }: { detail?: string }) {
  return (
    <div className="nj-cover nj-error" role="alert">
      <span className="nj-error-ic" aria-hidden="true"><AlertIcon /></span>
      <h2>This file can't play here</h2>
      <p>The host can make it playable.</p>
      {detail && <p className="nj-mono nj-error-detail">{detail}</p>}
    </div>
  )
}

// ---------- waiting for everyone ----------
const RING_R = 33
const RING_C = 2 * Math.PI * RING_R
export function Waiting({ state, you, canSkip, long, onSkip, onPause }: {
  state: RoomState; you: string | null; canSkip: boolean; long: boolean; onSkip: (id: string) => void; onPause?: () => void
}) {
  const waited = state.members.filter((m) => state.waitingFor.includes(m.id))
  const names = waited.map((m) => (m.id === you ? 'you' : m.name))
  const minPct = waited.length ? Math.min(...waited.map((m) => m.bufferPct)) : 0
  const people = state.members.filter((m) => m.online || state.waitingFor.includes(m.id))
  const onlyYou = waited.length === 1 && waited[0].id === you
  return (
    <div className="nj-cover nj-waiting">
      <div className="nj-held nj-glass">
        <PauseIcon size={12} /> Held for everyone at <span className="nj-mono">{fmtTime(state.playback.pos, long)}</span>
      </div>
      <section className="nj-wait-card nj-glass" role="status" aria-live="polite" aria-labelledby="nj-wait-title">
        <svg className="nj-spin" aria-hidden="true" width="56" height="56" viewBox="0 0 56 56">
          <circle cx="28" cy="28" r="23" fill="none" stroke="rgba(255,181,71,0.18)" strokeWidth="5" />
          <circle cx="28" cy="28" r="23" fill="none" stroke="var(--amber)" strokeWidth="5" strokeLinecap="round" strokeDasharray="44 101" />
        </svg>
        <h2 id="nj-wait-title">Waiting for {joinNames(names)}…</h2>
        <p className="nj-wait-sub">
          {onlyYou ? 'Your connection is catching up' : waited.length > 1 ? 'Their connections are catching up' : 'Their connection is catching up'}
          {' · '}<span className="nj-wait-pct">{Math.round(minPct)}%</span>
        </p>
        <div className="nj-wait-bar" role="progressbar" aria-label="Buffer" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(minPct)}>
          <span style={{ width: `${minPct}%` }} />
        </div>
        <ul className="nj-wait-people" aria-label="Who's ready">
          {people.map((m) => {
            const waiting = state.waitingFor.includes(m.id)
            const pct = waiting ? Math.max(0, Math.min(100, m.bufferPct)) : 100
            return (
              <li key={m.id}>
                <span className="nj-ring">
                  <svg aria-hidden="true" width="72" height="72" viewBox="0 0 72 72">
                    <circle cx="36" cy="36" r={RING_R} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="3" />
                    <circle cx="36" cy="36" r={RING_R} fill="none" stroke={waiting ? 'var(--amber)' : 'var(--mint)'} strokeWidth="3" strokeLinecap="round" strokeDasharray={`${(pct / 100) * RING_C} ${RING_C}`} />
                  </svg>
                  <span aria-hidden="true" className="nj-ring-av" style={{ background: m.color }}>{initial(m.name)}</span>
                  {!waiting && <span aria-hidden="true" className="nj-ring-ok"><CheckIcon /></span>}
                </span>
                <span className="nj-ring-name">{m.id === you ? 'You' : m.name}</span>
                <span className="nj-ring-status" data-waiting={waiting || undefined}>{waiting ? `${Math.round(pct)}%` : 'Ready'}</span>
              </li>
            )
          })}
        </ul>
        <p className="nj-wait-note">Starts again on its own when everyone's ready.</p>
        {canSkip && (
          <div className="nj-wait-actions">
            {waited.filter((m) => m.id !== you).map((m) => (
              <button key={m.id} type="button" className="nj-ghost" onClick={() => onSkip(m.id)}>Don't wait for {m.name}</button>
            ))}
            {onPause && (
              <button type="button" className="nj-ghost" onClick={onPause}><PauseIcon size={14} /> Pause for everyone</button>
            )}
          </div>
        )}
      </section>
    </div>
  )
}

// ---------- stats for nerds ----------
export interface StatsSnap {
  title: string
  width: number
  height: number
  bufferAhead: number
  dropped: number | null
  total: number | null
  /** audio − video (ms) when a sidecar audio file is in use */
  avMs: number | null
  rate: number
}
export function Stats({ snap, state, you, driftMs, history, offsetMs, rttMs, onClose }: {
  snap: StatsSnap; state: RoomState; you: string | null; driftMs: number; history: number[]; offsetMs: number; rttMs: number; onClose: () => void
}) {
  const ok = (ms: number) => Math.abs(ms) < 80
  // sparkline: ±scale ms mapped onto a 360×64 box, 0 ms on the middle line
  const scale = Math.max(80, ...history.map((h) => Math.abs(h))) * 1.15
  const y = (ms: number) => 32 - (Math.max(-scale, Math.min(scale, ms)) / scale) * 28
  const n = history.length
  const pts = history.map((h, k) => `${n > 1 ? ((k / (n - 1)) * 360).toFixed(1) : '360'},${y(h).toFixed(1)}`).join(' ')
  const band = (80 / scale) * 28
  const lo = n ? Math.round(Math.min(...history)) : 0
  const hi = n ? Math.round(Math.max(...history)) : 0
  return (
    <section className="nj-stats nj-glass" aria-labelledby="nj-stats-title">
      <div className="nj-stats-head">
        <h2 id="nj-stats-title">Stats for nerds</h2>
        <button className="nj-gbtn nj-gbtn-sm" type="button" aria-label="Close stats" onClick={onClose}><CloseIcon /></button>
      </div>
      <dl>
        <dt>File</dt><dd>{snap.title}</dd>
        <dt>Resolution</dt><dd>{snap.width > 0 ? `${snap.width}×${snap.height}` : '—'}</dd>
        <dt>Buffer ahead</dt><dd>{snap.bufferAhead.toFixed(1)} s</dd>
        <dt>Dropped frames</dt><dd>{snap.total === null ? '—' : `${(snap.dropped ?? 0).toLocaleString('en')} / ${snap.total.toLocaleString('en')}`}</dd>
        {snap.avMs !== null && (<><dt>Audio vs picture</dt><dd data-ok={ok(snap.avMs)}>{fmtMs(snap.avMs)}</dd></>)}
        <dt>Speed</dt><dd>{snap.rate.toFixed(2)}×</dd>
        <dt>Clock offset</dt><dd>{fmtMs(offsetMs)} <span className="nj-dim">(rtt {rttMs} ms)</span></dd>
        <dt>Your drift</dt><dd data-ok={ok(driftMs)}>{fmtMs(driftMs)}</dd>
      </dl>
      <div className="nj-stats-block">
        <div className="nj-stats-row"><span className="nj-dim">Your drift · last 60 s</span><span className="nj-mono nj-dim nj-small">target ±80 ms</span></div>
        <svg role="img" aria-label={n ? `Drift over the last 60 seconds, between ${lo} and ${hi} ms` : 'No drift samples yet'} width="100%" height="64" viewBox="0 0 360 64" preserveAspectRatio="none">
          <rect x="0" y="0" width="360" height="64" rx="6" fill="rgba(255,255,255,0.04)" />
          <rect x="0" y={32 - band} width="360" height={band * 2} fill="rgba(79,214,165,0.08)" />
          <line x1="0" y1="32" x2="360" y2="32" stroke="rgba(255,255,255,0.22)" strokeWidth="1" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
          {n > 1 && <polyline fill="none" stroke={ok(driftMs) ? 'var(--mint)' : 'var(--amber)'} strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" points={pts} />}
        </svg>
        <div className="nj-stats-row nj-mono nj-dim nj-small"><span>−60 s</span><span>0 ms line</span><span>now</span></div>
      </div>
      <table>
        <caption>Drift from the room clock</caption>
        <thead><tr><th scope="col">Person</th><th scope="col" className="nj-r">Drift</th><th scope="col" className="nj-r">State</th></tr></thead>
        <tbody>
          {state.members.map((m) => {
            const d = m.id === you ? driftMs : m.driftMs
            const st = !m.online ? 'Away' : m.buffering ? 'Catching up' : !m.ready ? 'Loading' : ok(d) ? 'In sync' : 'Syncing'
            return (
              <tr key={m.id}>
                <th scope="row"><span className="nj-person"><span aria-hidden="true" className="nj-dot" style={{ background: m.color }} />{m.name}{m.id === you ? ' (you)' : ''}</span></th>
                <td className="nj-r nj-mono" data-ok={m.online ? ok(d) : undefined}>{m.online ? fmtMs(d) : '—'}</td>
                <td className="nj-r nj-dim">{st}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="nj-stats-foot">Press <kbd>I</kbd> to close</p>
    </section>
  )
}
