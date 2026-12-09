import { BrowserRouter, Route, Routes } from 'react-router-dom'
import Landing from './routes/Landing'
import HostSignIn from './routes/HostSignIn'
import Library from './routes/Library'
import TitleDetail from './routes/TitleDetail'
import Room from './routes/Room'
import PrepQueue from './routes/PrepQueue'
import NotFound from './routes/NotFound'
import LiveSharePage from './live/LiveSharePage'
import LiveViewer from './live/LiveViewer'
import PlannerPage from './plan/PlannerPage'
import NightPage from './plan/NightPage'

export default function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/host" element={<HostSignIn />} />
        <Route path="/host/library" element={<Library />} />
        <Route path="/host/title/:id" element={<TitleDetail />} />
        <Route path="/host/prep" element={<PrepQueue />} />
        <Route path="/host/live" element={<LiveSharePage />} />
        <Route path="/live/:code" element={<LiveViewer />} />
        <Route path="/r/:code" element={<Room />} />
        <Route path="/host/plan" element={<PlannerPage />} />
        <Route path="/n/:id" element={<NightPage />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </BrowserRouter>
  )
}
