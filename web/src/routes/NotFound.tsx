import { Link } from 'react-router-dom'
import { ErrorPage } from '../ui/ErrorCard'

export default function NotFound() {
  return (
    <ErrorPage kind="generic" context="Opening a page" title="There's nothing here" body="This address doesn't match anything in Nightjar. If a friend sent it, check the room code.">
      <Link to="/" className="nj-btn">Back to start</Link>
    </ErrorPage>
  )
}
