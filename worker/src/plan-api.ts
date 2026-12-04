// STUB — owned by the planner lane. /api/nights* (see Night in shared/protocol.ts) and /n/:id HTML with link-preview meta tags.
import { err, type Env } from './env'
export async function handleNights(_req: Request, _env: Env): Promise<Response> { return err(501, 'todo') }
/** serve index.html for /n/:id with og:title / og:description / og:image filled in (falls back to plain index.html) */
export async function handleNightPage(req: Request, env: Env): Promise<Response> { return env.ASSETS.fetch(req) }
