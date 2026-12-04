import { createRoot } from 'react-dom/client'
import '../../styles/tokens.css'
import '../../live/live.css'
import SyncPlayer from '../SyncPlayer'
import { useMockRoom } from './MockRoom'
import { usePlayerRoom } from '../../sync/playerContext'
import { langShort } from '../lang'
const V = 'https://test-videos.co.uk/vids/bigbuckbunny/mp4/h264/1080/Big_Buck_Bunny_1080_10s_1MB.mp4'
function FakeFaces() {
  const { state } = usePlayerRoom()
  return (
    <ul className="nj-faces">
      {state?.members.map((m, k) => (
        <li key={m.id} className={`nj-face${k === 1 ? ' is-speaking' : ''}${state.break?.by === m.id ? ' is-away' : ''}`}>
          <span className="nj-face-disc" style={{ background: m.color }}><span className="nj-face-initial">{m.name[0]}</span></span>
          {state.break?.by === m.id && <span className="nj-face-brb">BRB</span>}
          {m.lang && <span className="nj-face-lang">{langShort(m.lang)}</span>}
          <span className="nj-face-name">{m.name}</span>
        </li>
      ))}
    </ul>
  )
}
function App() {
  const room = useMockRoom({
    videoUrl: V, durationSec: 10, snack: 'popcorn',
    audios: [{ lang: 'eng', label: 'English', url: V }, { lang: 'hin', label: 'Hindi', url: V }],
    gifs: [{ id: 'g1', title: 'CALLED IT', url: V, w: 480, h: 270 }],
  })
  return <div style={{ height: '100vh' }}><SyncPlayer room={room} onToggleChat={() => {}} unreadChat={3}><FakeFaces /></SyncPlayer></div>
}
createRoot(document.getElementById('root')!).render(<App />)
