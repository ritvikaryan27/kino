// Local camera preview (no LiveKit), with cam/mic toggles. Stops every track on unmount.
import { useEffect, useRef, useState } from 'react'
import { Icon, initials } from './lk'
import './live.css'

export interface CamPreviewProps { name: string; color: string; size?: number; onChange?: (s: { cam: boolean; mic: boolean }) => void }

type Status = 'starting' | 'live' | 'denied' | 'none'

export default function CamPreview({ name, color, size = 320, onChange }: CamPreviewProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [cam, setCam] = useState(true)
  const [mic, setMic] = useState(true)
  const [status, setStatus] = useState<Status>('starting')
  const changeRef = useRef(onChange)
  changeRef.current = onChange

  const stopKind = (kind: 'video' | 'audio') => {
    const s = streamRef.current
    s?.getTracks().filter((t) => t.kind === kind).forEach((t) => { t.stop(); s.removeTrack(t) })
  }

  // Acquire/release the camera when `cam` flips (turning off releases the device so the light goes out).
  useEffect(() => {
    let cancelled = false
    if (!cam) { stopKind('video'); if (videoRef.current) videoRef.current.srcObject = null; return }
    if (!navigator.mediaDevices?.getUserMedia) { setStatus('none'); setCam(false); return }
    const wantAudio = !streamRef.current?.getAudioTracks().length
    navigator.mediaDevices
      .getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24 } },
        audio: wantAudio ? { echoCancellation: true, noiseSuppression: true } : false,
      })
      .catch(() => navigator.mediaDevices.getUserMedia({ video: true })) // mic blocked, camera may still work
      .then((s) => {
        if (cancelled) { s.getTracks().forEach((t) => t.stop()); return }
        if (!streamRef.current) streamRef.current = new MediaStream()
        s.getTracks().forEach((t) => streamRef.current!.addTrack(t))
        streamRef.current.getAudioTracks().forEach((t) => { t.enabled = mic })
        if (videoRef.current) videoRef.current.srcObject = new MediaStream(streamRef.current.getVideoTracks())
        setStatus('live')
      })
      .catch((e) => {
        if (cancelled) return
        console.warn('[nightjar] camera preview unavailable:', e)
        setStatus(e?.name === 'NotAllowedError' ? 'denied' : 'none')
        setCam(false)
      })
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cam])

  useEffect(() => { streamRef.current?.getAudioTracks().forEach((t) => { t.enabled = mic }) }, [mic])
  useEffect(() => { changeRef.current?.({ cam, mic }) }, [cam, mic])
  useEffect(() => () => { streamRef.current?.getTracks().forEach((t) => t.stop()); streamRef.current = null }, [])

  const showVideo = cam && status === 'live'
  return (
    <div className="nj-campreview" style={{ width: size, maxWidth: '100%' }}>
      <div className="nj-campreview-tile" role="img" aria-label={`Camera preview: ${name || 'you'}${showVideo ? '' : ', camera off'}`}>
        <video ref={videoRef} muted playsInline autoPlay hidden={!showVideo} />
        {!showVideo && (
          <span className="nj-campreview-avatar" style={{ background: color }}>{initials(name || '?')}</span>
        )}
        {status === 'denied' && <span className="nj-campreview-note">Camera blocked. You can still join; allow it in the address bar to turn it on.</span>}
        {status === 'none' && <span className="nj-campreview-note">No camera found. You can still join.</span>}
      </div>
      <div className="nj-campreview-ctrls">
        <button type="button" className={`nj-pill-btn${cam ? '' : ' is-off'}`} aria-pressed={cam} onClick={() => setCam((v) => !v)}>
          {cam ? Icon.cam : Icon.camOff}<span>{cam ? 'Camera on' : 'Camera off'}</span>
        </button>
        <button type="button" className={`nj-pill-btn${mic ? '' : ' is-off'}`} aria-pressed={mic} onClick={() => setMic((v) => !v)}>
          {mic ? Icon.mic : Icon.micOff}<span>{mic ? 'Mic on' : 'Mic off'}</span>
        </button>
      </div>
    </div>
  )
}
