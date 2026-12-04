import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import type { ReactionKind } from '../../../shared/protocol'
import type { RoomConn } from '../sync/useRoom'
import Avatar from '../ui/Avatar'
import { fmtClock, fmtDur } from '../ui/format'
import { IconClock, IconPlay, Logo } from '../ui/icons'
import '../ui/ui.css'
import './routes.css'

const BIN = 120
const KIND: Record<ReactionKind, string> = { laugh: 'laughs', fire: 'fire', shock: 'gasps', heart: 'hearts' }

// SVG geometry (matches the mockup's 1200×290 frame)
const X0 = 40, X1 = 1160, Y0 = 250, TOP = 90

export default function RoomRecap({ room, code }: { room: RoomConn; code: string }) {
  const st = room.state!
  const me = st.members.find((m) => m.id === room.you)
  const isHost = me?.role === 'host'
  const title = st.media?.title || 'the movie'
  const reactions = room.reactions

  const duration = useMemo(() => {
    const maxR = reactions.reduce((a, r) => Math.max(a, r.pos), 0)
    return Math.max(st.media?.durationSec || 0, st.playback.pos || 0, maxR, BIN)
  }, [st, reactions])

  const bins = useMemo(() => {
    const n = Math.max(1, Math.ceil(duration / BIN))
    const b = new Array<number>(n).fill(0)
    for (const r of reactions) b[Math.min(n - 1, Math.max(0, Math.floor(r.pos / BIN)))]++
    return b
  }, [reactions, duration])

  const max = Math.max(1, ...bins)
  const yMax = max <= 5 ? 5 : Math.ceil(max / 5) * 5
  const bw = (X1 - X0) / bins.length
  const xOf = (i: number) => X0 + i * bw + bw / 2

  // top 3 peaks, at least ~120px apart so labels don't collide
  const peaks = useMemo(() => {
    const order = bins.map((c, i) => ({ c, i })).filter((p) => p.c > 0).sort((a, b) => b.c - a.c)
    const out: { c: number; i: number }[] = []
    for (const p of order) {
      if (out.length >= 3) break
      if (out.every((q) => Math.abs(xOf(q.i) - xOf(p.i)) > 120)) out.push(p)
    }
    return out
  }, [bins]) // eslint-disable-line react-hooks/exhaustive-deps

  const people = useMemo(() => {
    const by = new Map<string, { name: string; color: string; n: number; kinds: Record<string, number> }>()
    for (const m of st.members) by.set(m.id, { name: m.name, color: m.color, n: 0, kinds: {} })
    for (const r of reactions) {
      const p = by.get(r.by) || { name: r.name, color: '#B3ABC4', n: 0, kinds: {} }
      p.n++
      p.kinds[r.kind] = (p.kinds[r.kind] || 0) + 1
      by.set(r.by, p)
    }
    return [...by.values()].sort((a, b) => b.n - a.n)
  }, [st.members, reactions])

  const ticks = useMemo(() => {
    const step = duration > 5400 ? 1800 : duration > 1800 ? 900 : 300
    const t: number[] = []
    for (let s = step; s < duration - step / 3; s += step) t.push(s)
    return t
  }, [duration])
  const xAt = (sec: number) => X0 + (sec / (bins.length * BIN)) * (X1 - X0)

  const hoursLeft = st.expiresAt ? Math.max(0, Math.round((st.expiresAt - room.serverNow()) / 3600000)) : 0
  const date = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }).toUpperCase()
  const summary = `Reactions per 2 minutes across the movie, ${reactions.length} in total.` +
    (peaks.length ? ` Peaks: ${peaks.map((p) => `${p.c} at ${fmtClock(p.i * BIN)}`).join(', ')}.` : '')

  return (
    <div className="nj-page">
      <header className="nj-wrap" style={{ height: 64, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <Link to={isHost ? '/host/library' : '/'} className="nj-logo" aria-label="Nightjar home"><Logo /><span>Nightjar</span></Link>
        <span className="nj-mono nj-muted">{code}</span>
      </header>
      <main className="nj-wrap nj-recap">
        <p className="nj-recap-kicker">{date} · THAT'S A WRAP</p>
        <h1 className="nj-recap-h1">You watched {title} together</h1>
        <p className="nj-muted" style={{ margin: '14px 0 0', fontSize: 18 }}>
          {[fmtDur(st.media?.durationSec || st.playback.pos), `${st.members.length} ${st.members.length === 1 ? 'person' : 'friends'}`, `${reactions.length} reactions`].filter(Boolean).join(' · ')}
        </p>

        <section className="nj-card nj-recap-chart" aria-labelledby="tl-h">
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
            <h2 id="tl-h" className="nj-h2" style={{ margin: 0 }}>Where the room reacted</h2>
            <span className="nj-muted" style={{ fontSize: 14 }}>Reactions per 2 minutes · {reactions.length} in total</span>
          </div>
          {reactions.length === 0 ? (
            <p className="nj-muted" style={{ margin: '24px 0 8px' }}>Nobody reacted this time. Quiet crowd.</p>
          ) : (
            <svg viewBox="0 0 1200 290" width="100%" role="img" aria-label={summary} style={{ marginTop: 12, display: 'block' }}>
              <g stroke="rgba(255,255,255,0.08)" strokeWidth="1">
                {[1, 2, 3].map((k) => <line key={k} x1={X0} x2={X1} y1={Y0 - (k / 3) * (Y0 - TOP) * 0.94} y2={Y0 - (k / 3) * (Y0 - TOP) * 0.94} />)}
              </g>
              <g fill="#B3ABC4" fontSize="12" textAnchor="end">
                {[1, 2, 3].map((k) => <text key={k} x="30" y={Y0 - (k / 3) * (Y0 - TOP) * 0.94 + 4}>{Math.round((yMax * k) / 3)}</text>)}
              </g>
              {bins.map((c, i) => {
                const h = (c / yMax) * (Y0 - TOP) * 0.94
                const peak = peaks.some((p) => p.i === i)
                return c > 0 ? (
                  <rect key={i} x={X0 + i * bw + Math.min(2, bw * 0.15)} width={Math.max(1, bw - Math.min(4, bw * 0.3))} y={Y0 - h} height={h} rx={Math.min(3, bw / 3)} fill={peak ? '#FF6B5A' : '#5B4F78'} />
                ) : null
              })}
              <line x1={X0} x2={X1} y1={Y0} y2={Y0} stroke="rgba(255,255,255,0.24)" strokeWidth="1" />
              {peaks.map((p) => {
                const x = xOf(p.i)
                const h = (p.c / yMax) * (Y0 - TOP) * 0.94
                const anchor = x < 120 ? 'start' : x > 1080 ? 'end' : 'middle'
                return (
                  <g key={p.i}>
                    <line x1={x} x2={x} y1={32} y2={Y0 - h - 6} stroke="#FF8A7D" strokeWidth="1" strokeDasharray="2 3" />
                    <text x={x} y={22} fontSize="14" textAnchor={anchor} fill="#F3EFF8">
                      <tspan fill="#FF8A7D" fontWeight="600">{fmtClock(p.i * BIN)}</tspan> · {p.c}
                    </text>
                  </g>
                )
              })}
              <g fill="#B3ABC4" fontSize="12" textAnchor="middle">
                <text x={X0 + 2} y="274" textAnchor="start">0:00</text>
                {ticks.map((t) => <text key={t} x={xAt(t)} y="274">{fmtClock(t)}</text>)}
                <text x={X1 - 2} y="274" textAnchor="end">{fmtClock(bins.length * BIN)}</text>
              </g>
            </svg>
          )}
        </section>

        <ul className="nj-recap-people" aria-label="Reactions by person">
          {people.map((p, i) => {
            const top = Object.entries(p.kinds).sort((a, b) => b[1] - a[1])[0]
            return (
              <li key={i}>
                <Avatar name={p.name} color={p.color} size={44} />
                <span style={{ minWidth: 0 }}>
                  <span style={{ display: 'block', fontWeight: 600 }}>{p.name} · {p.n} {p.n === 1 ? 'reaction' : 'reactions'}</span>
                  <span className="nj-muted" style={{ display: 'block', fontSize: 14 }}>{top ? `mostly ${KIND[top[0] as ReactionKind] || top[0]}` : 'just watched'}</span>
                </span>
              </li>
            )
          })}
        </ul>

        <div className="nj-recap-actions">
          {isHost && <Link to="/host/library" className="nj-btn lg"><IconPlay size={18} /> Watch another</Link>}
          <Link to="/" className={isHost ? 'nj-ghost' : 'nj-btn lg'} style={isHost ? { minHeight: 56, padding: '0 24px' } : undefined}>Back to start</Link>
          {hoursLeft > 0 && <span className="nj-muted" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 14 }}><IconClock size={16} /> Room {code} closes in {hoursLeft} h</span>}
        </div>
      </main>
    </div>
  )
}
