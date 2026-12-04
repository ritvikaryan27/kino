import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import './ui.css'

export default function QR({ text, label }: { text: string; label: string }) {
  const [svg, setSvg] = useState('')
  useEffect(() => {
    let alive = true
    QRCode.toString(text, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#0D0B14', light: '#F3EFF8' } })
      .then((s) => { if (alive) setSvg(s) })
      .catch(() => { if (alive) setSvg('') })
    return () => { alive = false }
  }, [text])
  return (
    <div className="nj-qr" role="img" aria-label={label}>
      {svg ? <span dangerouslySetInnerHTML={{ __html: svg }} /> : <span style={{ display: 'block', width: 136, height: 136 }} />}
    </div>
  )
}
