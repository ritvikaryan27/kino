// Glass UI over the canvas: picker, ticket, snacks, seat map, host start, HUD.
import { useEffect, useState } from 'react'
import type { Member, SnackId } from '../../../../shared/protocol'
import { AVATARS, SEAT_ROWS, SEATS_PER_ROW } from '../contract'
import type { Identity } from '../contract'
import { COLORS, LOOKS, SNACKS, initials } from './looks'
import { sfx } from '../../sound'

/** tiny flat SVG portrait of a look (for picker cards) */
export function Portrait({ avatar, size = 56 }: { avatar: string; size?: number }) {
  const l = LOOKS[avatar] ?? LOOKS.a1
  return (
    <svg width={size} height={size} viewBox="0 0 56 56" aria-hidden>
      <rect x="14" y="34" width="28" height="22" rx="7" fill={l.top} />
      {l.straps && <rect x="19" y="40" width="18" height="16" fill={l.straps} />}
      <rect x="16" y="11" width="24" height="24" rx="7" fill={l.skin} />
      {l.hair === 'hijab' ? (
        <path d="M13 22 Q13 6 28 6 Q43 6 43 22 L43 40 L37 40 L37 18 L19 18 L19 40 L13 40 Z" fill={l.hairColor} />
      ) : l.hair === 'cap' ? (
        <><rect x="15" y="8" width="26" height="8" rx="4" fill={l.hairColor} /><rect x="22" y="14" width="22" height="3" rx="1.5" fill={l.hairColor} /></>
      ) : l.hair === 'bob' ? (
        <path d="M14 26 L14 16 Q14 8 28 8 Q42 8 42 16 L42 26 L38 26 L38 15 L18 15 L18 26 Z" fill={l.hairColor} />
      ) : l.hair === 'curly' ? (
        <g fill={l.hairColor}><circle cx="19" cy="12" r="6" /><circle cx="28" cy="9" r="6.5" /><circle cx="37" cy="12" r="6" /></g>
      ) : l.hair === 'buzz' ? (
        <rect x="16" y="10" width="24" height="4" rx="2" fill={l.hairColor} />
      ) : (
        <rect x="15" y="9" width="26" height="7" rx="3.5" fill={l.hairColor} />
      )}
      <rect x="22" y="21" width="3" height="4" rx="1" fill="#14101c" />
      <rect x="31" y="21" width="3" height="4" rx="1" fill="#14101c" />
      {l.glasses && <g fill="none" stroke="#111" strokeWidth="1.5"><circle cx="23.5" cy="23" r="3.6" /><circle cx="32.5" cy="23" r="3.6" /></g>}
    </svg>
  )
}

export function Picker({ initial, onPreview, onDone }: {
  initial: { name: string; color: string; avatar: string }
  onPreview: (avatar: string, color: string) => void
  onDone: (id: Identity) => void
}) {
  const [avatar, setAvatar] = useState(initial.avatar)
  const [color, setColor] = useState(initial.color)
  const [name, setName] = useState(initial.name)
  useEffect(() => { onPreview(avatar, color) }, [avatar, color, onPreview])
  const ok = name.trim().length > 0
  return (
    <form
      className="njf-glass njf-picker njf-sheet"
      onSubmit={(e) => { e.preventDefault(); if (ok) onDone({ name: name.trim().slice(0, 24), color, avatar }) }}
    >
      <div className="njf-kicker">Step 1 · Who's coming?</div>
      <h2>Pick your character</h2>
      <div className="njf-avatars" role="radiogroup" aria-label="Character">
        {AVATARS.map((a) => (
          <button
            type="button" key={a.id} role="radio" aria-checked={avatar === a.id} aria-label={a.label}
            className={avatar === a.id ? 'on' : ''} onClick={() => setAvatar(a.id)}
          >
            <Portrait avatar={a.id} size={48} />
          </button>
        ))}
      </div>
      <label className="njf-field">
        <span>Your name</span>
        <input value={name} maxLength={24} placeholder="e.g. Riya" autoFocus onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="njf-colors" role="radiogroup" aria-label="Colour">
        {COLORS.map((c) => (
          <button type="button" key={c} role="radio" aria-checked={color === c} aria-label={c} className={color === c ? 'on' : ''} style={{ background: c }} onClick={() => setColor(c)} />
        ))}
      </div>
      <button className="njf-cta" disabled={!ok}>Walk to the cinema →</button>
    </form>
  )
}

export function TicketPanel({ code, title, onPrinted, onClose }: { code: string; title: string; onPrinted: () => void; onClose: () => void }) {
  const [typed, setTyped] = useState('')
  const [printing, setPrinting] = useState(false)
  useEffect(() => {
    let i = 0
    const t = setInterval(() => { i++; setTyped(code.slice(0, i)); sfx.play('tick', { volume: 0.35 }); if (i >= code.length) clearInterval(t) }, 140)
    return () => clearInterval(t)
  }, [code])
  const done = typed.length >= code.length
  return (
    <div className="njf-glass njf-panel njf-sheet" role="dialog" aria-label="Box office">
      <button className="njf-x" onClick={onClose} aria-label="Close">×</button>
      <div className="njf-kicker">Box office</div>
      <h2>{title || 'Tonight’s movie'}</h2>
      <label className="njf-field">
        <span>Party code</span>
        <div className="njf-code" aria-live="polite">{typed}<b className="njf-caret" /></div>
      </label>
      <button className="njf-cta" disabled={!done || printing} onClick={() => { setPrinting(true); sfx.play('printer', { volume: 0.4 }); sfx.play('fwip', { volume: 0.5, delay: 0.75 }); setTimeout(onPrinted, 1300) }}>
        {printing ? 'Printing…' : 'Print ticket'}
      </button>
      {printing && (
        <div className="njf-ticket njf-ticket-fly">
          <div><small>NIGHTJAR · HALL 1</small><strong>{title || 'Movie night'}</strong></div>
          <div className="njf-ticket-code">{code}</div>
        </div>
      )}
    </div>
  )
}

export function SnackIcon({ id, size = 40 }: { id: SnackId; size?: number }) {
  const s = { width: size, height: size }
  switch (id) {
    case 'popcorn':
      return (<svg {...s} viewBox="0 0 40 40" aria-hidden><path d="M10 16 L30 16 L27 36 L13 36 Z" fill="#e8453c" /><path d="M15 16 L16.5 36 M20 16 L20 36 M25 16 L23.5 36" stroke="#fff" strokeWidth="2" /><g fill="#ffe9a8"><circle cx="13" cy="14" r="4" /><circle cx="19" cy="11" r="4.5" /><circle cx="26" cy="13" r="4" /><circle cx="22" cy="8" r="3.5" /></g></svg>)
    case 'cola':
      return (<svg {...s} viewBox="0 0 40 40" aria-hidden><path d="M12 12 L28 12 L26 36 L14 36 Z" fill="#c8202a" /><rect x="11" y="9" width="18" height="4" rx="2" fill="#f3efe8" /><path d="M22 10 L26 2" stroke="#fff" strokeWidth="2" /></svg>)
    case 'nachos':
      return (<svg {...s} viewBox="0 0 40 40" aria-hidden><rect x="6" y="26" width="28" height="8" rx="3" fill="#2b2b2b" /><path d="M9 27 L15 12 L21 27 Z" fill="#ffc94a" /><path d="M17 27 L25 10 L31 27 Z" fill="#ffb547" /><circle cx="20" cy="24" r="4" fill="#ffdd55" /></svg>)
    case 'choco':
      return (<svg {...s} viewBox="0 0 40 40" aria-hidden><rect x="11" y="6" width="18" height="28" rx="3" fill="#5a3320" /><rect x="11" y="20" width="18" height="14" rx="3" fill="#a98bff" /><path d="M20 6 V20 M11 13 H29" stroke="#3a2010" strokeWidth="1.5" /></svg>)
  }
}

export function SnackPanel({ current, onPick, onClose }: { current: SnackId | null; onPick: (s: SnackId | null) => void; onClose: () => void }) {
  return (
    <div className="njf-glass njf-panel njf-sheet" role="dialog" aria-label="Snack counter">
      <button className="njf-x" onClick={onClose} aria-label="Close">×</button>
      <div className="njf-kicker">Snack counter · on the house</div>
      <h2>Grab a snack?</h2>
      <div className="njf-snacks">
        {SNACKS.map((s) => (
          <button key={s.id} className={current === s.id ? 'on' : ''} onClick={() => onPick(s.id)}>
            <SnackIcon id={s.id} /><strong>{s.label}</strong><small>{s.price}</small>
          </button>
        ))}
      </div>
      <button className="njf-ghost" onClick={() => onPick(null)}>{current ? 'Put it back' : 'No thanks'}</button>
    </div>
  )
}

export function SeatMap({ members, me, mine, onPick, onClose }: {
  members: Member[]
  me: string | null
  mine: string | null
  onPick: (seat: string) => void
  onClose?: () => void
}) {
  const taken = new Map<string, Member>()
  for (const m of members) if (m.seat && m.id !== me && m.online) taken.set(m.seat, m)
  return (
    <div className="njf-glass njf-panel njf-seats njf-sheet" role="dialog" aria-label="Pick your seat">
      {onClose && <button className="njf-x" onClick={onClose} aria-label="Close">×</button>}
      <div className="njf-kicker">Hall 1</div>
      <h2>Pick your seat</h2>
      <div className="njf-screenbar">SCREEN</div>
      <div className="njf-grid">
        {SEAT_ROWS.map((row) => (
          <div className="njf-row" key={row}>
            <span className="njf-rowl">{row}</span>
            {Array.from({ length: SEATS_PER_ROW }, (_, i) => {
              const id = `${row}${i + 1}`
              const t = taken.get(id)
              const isMine = mine === id
              return (
                <button
                  key={id}
                  className={`njf-seat${t ? ' taken' : ''}${isMine ? ' mine' : ''}${i === 4 ? ' gap' : ''}`}
                  style={t ? { ['--c' as string]: t.color } : undefined}
                  disabled={!!t}
                  aria-label={t ? `${id} taken by ${t.name}` : `Seat ${id}`}
                  onClick={() => onPick(id)}
                >
                  {t ? initials(t.name) : isMine ? '★' : ''}
                </button>
              )
            })}
          </div>
        ))}
      </div>
      <div className="njf-legend"><span className="free" />Free <span className="tk" />Friends <span className="mn" />You</div>
    </div>
  )
}

export function WaitBar({ isHost, hostName, seated, total, onStart, starting }: {
  isHost: boolean; hostName: string; seated: Member[]; total: number; onStart: () => void; starting: boolean
}) {
  return (
    <div className="njf-glass njf-wait njf-sheet">
      <div className="njf-seated">
        {seated.map((m) => <span key={m.id} className="njf-dot" style={{ background: m.color }} title={`${m.name} · ${m.seat}`}>{initials(m.name)}</span>)}
        <small>{seated.length}/{total} seated</small>
      </div>
      {isHost ? (
        <button className="njf-cta" onClick={onStart} disabled={starting}>{starting ? 'Starting…' : 'Start movie ▶'}</button>
      ) : (
        <div className="njf-waiting">Waiting for {hostName}…</div>
      )}
    </div>
  )
}
