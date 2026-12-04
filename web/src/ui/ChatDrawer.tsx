import { useEffect, useMemo, useRef, useState } from 'react'
import type { ChatMsg, RoomEvent } from '../../../shared/protocol'
import { fmtClock } from './format'
import { IconPause, IconPlay, IconSend, IconX } from './icons'
import './ui.css'

export interface ChatDrawerProps {
  code: string
  messages: ChatMsg[]
  /** optional room events shown as small system lines (play/pause/join/leave) */
  events?: RoomEvent[]
  you: string | null
  watching?: number
  onSend: (text: string) => void
  onClose?: () => void
  /** 'overlay' = right-hand drawer inside the player; 'inline' = stacked below (phones) */
  variant?: 'overlay' | 'inline'
}

type Row = { k: 'msg'; at: number; m: ChatMsg } | { k: 'ev'; at: number; e: RoomEvent }
const SHOWN: RoomEvent['kind'][] = ['play', 'pause', 'join', 'leave', 'seek']

function evText(e: RoomEvent): string {
  const who = e.name || 'Someone'
  switch (e.kind) {
    case 'play': return `${who} resumed`
    case 'pause': return `${who} paused at`
    case 'seek': return `${who} jumped to`
    case 'join': return `${who} joined`
    case 'leave': return `${who} left`
    default: return who
  }
}

export default function ChatDrawer({ code, messages, events = [], you, watching, onSend, onClose, variant = 'overlay' }: ChatDrawerProps) {
  const [text, setText] = useState('')
  const listRef = useRef<HTMLOListElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const rows = useMemo<Row[]>(() => {
    const r: Row[] = messages.map((m) => ({ k: 'msg', at: m.at, m }))
    for (const e of events) if (SHOWN.includes(e.kind)) r.push({ k: 'ev', at: e.at, e })
    return r.sort((a, b) => a.at - b.at).slice(-250)
  }, [messages, events])

  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [rows.length])

  useEffect(() => { if (variant === 'overlay') inputRef.current?.focus() }, [variant])

  const submit = () => {
    const t = text.trim()
    if (!t) return
    onSend(t.slice(0, 500))
    setText('')
  }

  return (
    <aside className={`nj-chat ${variant}`} aria-label="Chat" onKeyDown={(e) => { if (e.key === 'Escape' && onClose) onClose() }}>
      <div className="nj-chat-head">
        <div>
          <h2>Chat</h2>
          <p><span className="nj-mono" style={{ color: 'var(--text)' }}>{code}</span>{watching ? ` · ${watching} watching` : ''}</p>
        </div>
        {onClose && (
          <button type="button" className="nj-icon-btn" aria-label="Close chat" onClick={onClose}><IconX size={20} /></button>
        )}
      </div>
      <ol className="nj-chat-list" ref={listRef} aria-label="Messages" aria-live="polite">
        {rows.length === 0 && <li className="nj-chat-empty">No messages yet. Say hi.</li>}
        {rows.map((r) =>
          r.k === 'msg' ? (
            <li key={r.m.id} className={`msg${r.m.by === you ? ' mine' : ''}`} style={{ display: 'flex', flexDirection: 'column' }}>
              <div className="who">
                <span style={{ color: r.m.color }}>{r.m.by === you ? 'You' : r.m.name}</span>
                <span className="at">at {fmtClock(r.m.pos)}</span>
              </div>
              <p>{r.m.text}</p>
            </li>
          ) : (
            <li key={`e${r.e.at}${r.e.kind}${r.e.by || ''}`} className="sys">
              {r.e.kind === 'pause' ? <IconPause /> : r.e.kind === 'play' ? <IconPlay size={12} /> : null}
              {evText(r.e)}
              {r.e.pos != null && (r.e.kind === 'pause' || r.e.kind === 'seek' || r.e.kind === 'play') && (
                <span className="nj-mono" style={{ fontSize: 12 }}>{r.e.kind === 'play' ? '· ' : ''}{fmtClock(r.e.pos)}</span>
              )}
            </li>
          ),
        )}
      </ol>
      <form className="nj-chat-form" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <label htmlFor="nj-chat-input" className="nj-sr">Message</label>
        <input
          id="nj-chat-input"
          ref={inputRef}
          type="text"
          placeholder="Say something…"
          autoComplete="off"
          maxLength={500}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { e.stopPropagation() /* keep player hotkeys (space, k, f) out of typing */ }}
        />
        <button type="submit" className="nj-send" aria-label="Send message" disabled={!text.trim()}><IconSend size={20} /></button>
      </form>
    </aside>
  )
}
