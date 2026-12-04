// Nightjar Pack — our own 24 emoji as inline SVG components, the :name: chat renderer and the picker grid.
import { useRef, type KeyboardEvent, type ReactNode } from 'react'
import { ANIMATED_EMOJI, EMOJI_TOKEN_RE, NIGHTJAR_EMOJI } from '../../../shared/emoji'
import { ART, MOTION } from './art'
import './emoji.css'

const LABELS: Record<string, string> = {
  nj_lol: 'LOL', nj_scream: 'Scream', plot_twist: 'Plot twist', popcorn_spill: 'Popcorn spill', nj_sob: 'Sob',
  chefs_kiss: "Chef's kiss", side_eye: 'Side eye', nj_dead: 'Dead', no_way: 'No way', fire_scene: 'Fire scene',
  nj_heart: 'Heart', snore: 'Snore', sus: 'Sus', clap_clap: 'Clap clap', tea_spill: 'Tea spill', goosebumps: 'Goosebumps',
  nj_cool: 'Cool', rewind_that: 'Rewind that', villain_era: 'Villain era', ship_it: 'Ship it', facepalm: 'Facepalm',
  ticket: 'Ticket', moon_owl: 'Moon owl', the_end: 'The end',
}

/** v1 reaction kinds + the snack-counter popcorn → pack ids */
export const EMOJI_ALIASES: Record<string, string> = {
  laugh: 'nj_lol', fire: 'fire_scene', shock: 'no_way', heart: 'nj_heart', popcorn: 'popcorn_spill',
}

export const EMOJI: { id: string; label: string; animated: boolean }[] = NIGHTJAR_EMOJI.map((id) => ({
  id,
  label: LABELS[id] || id,
  animated: ANIMATED_EMOJI.includes(id),
}))

/** pack id for an id or legacy alias; null if unknown */
export function resolveEmoji(id: string): string | null {
  if (ART[id]) return id
  const a = EMOJI_ALIASES[id]
  return a && ART[a] ? a : null
}

/** one Nightjar emoji as inline SVG */
export function Emoji({ id, size = 28, animate = false }: { id: string; size?: number; animate?: boolean }) {
  const rid = resolveEmoji(id)
  if (!rid) return <span className="nj-emo-missing" style={{ fontSize: Math.max(10, size * 0.45) }}>:{id}:</span>
  const Art = ART[rid]
  const motion = animate ? MOTION[rid] : undefined
  return (
    <svg
      className={`nj-emo${motion ? ` nj-emo-${motion}` : ''}`}
      width={size}
      height={size}
      viewBox="0 0 96 96"
      role="img"
      aria-label={`:${rid}:`}
      focusable="false"
    >
      <Art />
    </svg>
  )
}

const JUMBO_SIZE = 64

/** text with :name: tokens replaced by <Emoji/>; `jumbo` when the message is only emoji (1–3) */
export function renderEmojiText(text: string, size = 22): { nodes: ReactNode[]; jumbo: boolean } {
  const re = new RegExp(EMOJI_TOKEN_RE.source, 'g')
  const parts: ({ t: 'text'; v: string } | { t: 'emo'; id: string })[] = []
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    const id = resolveEmoji(m[1])
    if (!id) continue
    if (m.index > last) parts.push({ t: 'text', v: text.slice(last, m.index) })
    parts.push({ t: 'emo', id })
    last = m.index + m[0].length
  }
  if (last < text.length) parts.push({ t: 'text', v: text.slice(last) })
  const emos = parts.filter((p) => p.t === 'emo').length
  const jumbo = emos > 0 && emos <= 3 && parts.every((p) => p.t === 'emo' || !p.v.trim())
  const s = jumbo ? JUMBO_SIZE : size
  const nodes: ReactNode[] = []
  parts.forEach((p, i) => {
    if (p.t === 'emo') nodes.push(<Emoji key={i} id={p.id} size={s} animate />)
    else if (!jumbo) nodes.push(p.v)
  })
  return { nodes, jumbo }
}

/** the 6×4 Nightjar Pack grid with hover/focus tooltips */
export function EmojiGrid({ onPick, size = 40 }: { onPick: (id: string) => void; size?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const btns = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('button') || [])
    const i = btns.indexOf(document.activeElement as HTMLButtonElement)
    if (i < 0) return
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 6, ArrowUp: -6 }[e.key as string]
    if (step == null) return
    e.preventDefault()
    btns[Math.min(btns.length - 1, Math.max(0, i + step))]?.focus()
  }
  return (
    <div className="nj-emo-grid" ref={ref} role="group" aria-label="Nightjar Pack" onKeyDown={onKey}>
      {EMOJI.map((e) => (
        <button
          key={e.id}
          type="button"
          className="nj-emo-cell"
          aria-label={`${e.label} :${e.id}:`}
          data-tip={`:${e.id}:`}
          onClick={() => onPick(e.id)}
        >
          <Emoji id={e.id} size={size} animate={e.animated} />
        </button>
      ))}
    </div>
  )
}
