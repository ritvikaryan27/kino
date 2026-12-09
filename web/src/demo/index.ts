// Demo mode (VITE_DEMO=1, used for the GitHub Pages build): no server, so /api/* requests, the room
// WebSocket and /api/* download links are answered in the browser by ./server and ./rooms.
import { demoFetch } from './server'
import { DemoSocket, serveStoredRooms } from './rooms'

const isApi = (u: URL) => u.origin === location.origin && u.pathname.startsWith('/api/')

export function installDemo() {
  const realFetch = window.fetch.bind(window)
  window.fetch = (input: RequestInfo | URL, init: RequestInit = {}) => {
    const raw = input instanceof Request ? input.url : String(input)
    const url = new URL(raw, location.href)
    if (!isApi(url)) return realFetch(input, init)
    const method = init.method ?? (input instanceof Request ? input.method : 'GET')
    // a tiny delay so loading states behave like they do against a real server
    return new Promise((r) => setTimeout(r, 60)).then(() => demoFetch(url, { ...init, method }))
  }

  const RealWS = window.WebSocket
  const Patched = function (this: unknown, url: string | URL, protocols?: string | string[]) {
    const u = new URL(String(url), location.href)
    if (/^\/api\/rooms\/[^/]+\/ws$/.test(u.pathname)) return new DemoSocket(u.href) as unknown as WebSocket
    return new RealWS(url, protocols)
  } as unknown as typeof WebSocket
  Object.assign(Patched, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 })
  Patched.prototype = RealWS.prototype
  window.WebSocket = Patched

  // keep serving this browser's rooms so friends can join while Kino is open
  serveStoredRooms()

  // <a href="/api/…" download> (e.g. "Add to calendar"): fetch it from the demo API and save the file
  document.addEventListener('click', (e) => {
    const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
    if (!a) return
    const url = new URL(a.href, location.href)
    if (!isApi(url)) return
    e.preventDefault()
    void demoFetch(url, { method: 'GET' }).then(async (res) => {
      if (!res.ok) return
      const href = URL.createObjectURL(await res.blob())
      const dl = document.createElement('a')
      dl.href = href
      dl.download = url.pathname.endsWith('/ics') ? `kino-${url.pathname.split('/')[3]?.toLowerCase()}.ics` : 'download'
      dl.click()
      setTimeout(() => URL.revokeObjectURL(href), 1000)
    })
  }, true)
}
