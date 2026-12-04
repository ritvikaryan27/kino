import type { Member, Reaction, RoomEvent, RoomState } from '../../../shared/protocol'
import { describeEvent, fmtMs, fmtTime, joinNames } from './format'
import { AlertIcon, CheckIcon, ClockIcon, CloseIcon, InfoIcon, PauseIcon, PersonIcon, PlayIcon, REACTIONS, ReactionIcon, SeekIcon } from './icons'

const initial = (name: string) => (name.trim()[0] ?? '?').toUpperCase()

// ---------- toast ----------
export function Toast({ ev, members, long }: { ev: RoomEvent; members: Member[]; long: boolean }) {
  const t = describeEvent(ev, long)
  const m = ev.by ? members.find((x) => x.id === ev.by) : undefined
  return (
    <div className="nj-toast" role="status">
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

// ---------- floating reactions ----------
export interface Floater { id: number; r: Reaction; x: number }
export function Floaters({ items }: { items: Floater[] }) {
  return (
    <div className="nj-floaters" aria-hidden="true">
      {items.map((f) => {
        const meta = REACTIONS.find((x) => x.kind === f.r.kind)
        return (
          <div key={f.id} className="nj-float" style={{ left: f.x }}>
            <span className="nj-float-ic" style={{ color: meta?.color }}><ReactionIcon kind={f.r.kind} size={26} /></span>
            <span className="nj-float-name">{f.r.name}</span>
          </div>
        )
      })}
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
      <div className="nj-held">
        <PauseIcon size={12} /> Held for everyone at <span className="nj-mono">{fmtTime(state.playback.pos, long)}</span>
      </div>
      <section className="nj-wait-card" role="status" aria-live="polite" aria-labelledby="nj-wait-title">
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
    <section className="nj-stats" aria-labelledby="nj-stats-title">
      <div className="nj-stats-head">
        <h2 id="nj-stats-title">Stats for nerds</h2>
        <button className="nj-ib nj-ib-muted" type="button" aria-label="Close stats" onClick={onClose}><CloseIcon /></button>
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
