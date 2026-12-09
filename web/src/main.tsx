import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/tokens.css'
import App from './App'

function render() {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}

// GitHub Pages build: no server, so the demo answers the API in the browser (see ./demo)
if (import.meta.env.VITE_DEMO === '1') void import('./demo').then((d) => { d.installDemo(); render() })
else render()
