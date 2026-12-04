import './ui.css'

export default function Avatar({ name, color, size = 40 }: { name: string; color: string; size?: number }) {
  return (
    <span className="nj-avatar" aria-hidden="true" style={{ width: size, height: size, background: color, fontSize: Math.round(size * 0.42) }}>
      {(name.trim()[0] || '?').toUpperCase()}
    </span>
  )
}
