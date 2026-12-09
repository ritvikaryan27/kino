// Movie-night planner HTTP API (/api/nights*) and the /n/:id page with link-preview meta tags.
// Host (cookie): POST /api/nights · GET /api/nights · POST /api/nights/:id/room · DELETE /api/nights/:id
// Public:        GET /api/nights/:id · POST /api/nights/:id/vote · POST /api/nights/:id/rsvp · GET /api/nights/:id/ics
import { err, json, type Env } from './env';
import { isHost } from './auth';
import type { Night } from '../../shared/protocol.ts';
import type { PlanDO } from './plan';
import { NIGHT_ID_RE, parseCreate, leaderOf, viewOf, listNights, nightIcs, escHtml, metaTags, rateOk } from './plan-logic';
export * from './plan-logic';

// ---------------------------------------------------------------- routes

const plan = (env: Env) => env.PLAN.get(env.PLAN.idFromName('nights')) as unknown as DurableObjectStub<PlanDO>;

/** best effort: queue "make it playable" (all languages) for a candidate that needs prep */
async function autoPrep(env: Env, n: Night, fileId: string): Promise<void> {
  const c = n.candidates.find((x) => x.fileId === fileId);
  if (!c || c.status !== 'prep') return;
  try {
    const q = env.PREP.get(env.PREP.idFromName('queue')) as unknown as {
      enqueue(fileId: string, title: string, detail?: string, langs?: string): Promise<unknown>;
    };
    await q.enqueue(c.fileId, c.title, undefined, 'all');
  } catch (e) {
    console.error('auto-prep failed', e);
  }
}

/** public origin for links: always https except on localhost */
export function publicOrigin(u: URL): string {
  return /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(u.host) ? u.origin : `https://${u.host}`;
}

export async function handleNights(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const parts = url.pathname.replace(/\/+$/, '').split('/').slice(3); // after /api/nights
  const m = req.method;
  const now = Date.now();
  const p = plan(env);

  if (parts.length === 0) {
    if (!(await isHost(req, env))) return err(401, 'host only');
    if (m === 'GET') {
      const all = (await p.list()) as Night[];
      return json(listNights(all, now).map((n) => viewOf(n, now)));
    }
    if (m === 'POST') {
      const parsed = parseCreate(await req.json().catch(() => null), now);
      if (!parsed.ok) return err(400, parsed.error);
      const night = (await p.create(parsed.value)) as Night;
      await autoPrep(env, night, leaderOf(night));
      return json(viewOf(night, now), { status: 201 });
    }
    return err(405, 'method');
  }

  const id = decodeURIComponent(parts[0]!).toUpperCase();
  if (!NIGHT_ID_RE.test(id) || parts.length > 2) return err(404, 'not found');
  const action = parts[1];

  if (!action) {
    if (m === 'GET') {
      const n = (await p.get(id)) as Night | null;
      return n ? json(viewOf(n, now)) : err(404, 'No such movie night');
    }
    if (m === 'DELETE') {
      if (!(await isHost(req, env))) return err(401, 'host only');
      return (await p.remove(id)) ? json({ ok: true }) : err(404, 'No such movie night');
    }
    return err(405, 'method');
  }

  if (action === 'ics') {
    if (m !== 'GET') return err(405, 'method');
    const n = (await p.get(id)) as Night | null;
    if (!n) return err(404, 'No such movie night');
    return new Response(nightIcs(n, publicOrigin(url), now), {
      headers: {
        'content-type': 'text/calendar; charset=utf-8',
        'content-disposition': `attachment; filename="kino-${id.toLowerCase()}.ics"`,
        'cache-control': 'no-store',
      },
    });
  }

  if (action === 'room') {
    if (m !== 'POST') return err(405, 'method');
    if (!(await isHost(req, env))) return err(401, 'host only');
    const b = (await req.json().catch(() => null)) as { code?: unknown } | null;
    const code = typeof b?.code === 'string' ? b.code.trim().toUpperCase() : '';
    if (!/^[A-Z]{2,12}-[A-Z]{2,12}$/.test(code)) return err(400, 'bad room code');
    const n = (await p.setRoom(id, code)) as Night | null;
    return n ? json(viewOf(n, now)) : err(404, 'No such movie night');
  }

  if (action === 'vote' || action === 'rsvp') {
    if (m !== 'POST') return err(405, 'method');
    const ip = req.headers.get('cf-connecting-ip') || 'local';
    if (!rateOk(ip, now)) return err(429, 'Slow down a little');
    const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!b || typeof b !== 'object') return err(400, 'bad body');
    if (action === 'vote') {
      const r = (await p.vote(id, b.name, b.fileIds, now)) as { night: Night | null; error?: string; prevLeader?: string };
      if (!r.night) return err(r.error === 'missing' ? 404 : 400, r.error === 'missing' ? 'No such movie night' : r.error || 'bad vote');
      const lead = leaderOf(r.night);
      if (lead !== r.prevLeader) await autoPrep(env, r.night, lead);
      return json(viewOf(r.night, now));
    }
    const r = (await p.rsvp(id, b.name, b.status)) as { night: Night | null; error?: string };
    if (!r.night) return err(r.error === 'missing' ? 404 : 400, r.error === 'missing' ? 'No such movie night' : r.error || 'bad rsvp');
    return json(viewOf(r.night, now));
  }

  return err(404, 'not found');
}

/** serve index.html for /n/:id with og:title / og:description filled in (falls back to plain index.html) */
export async function handleNightPage(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  // needs `"binding": "ASSETS"` under `assets` in wrangler.jsonc
  if (!env.ASSETS) return err(500, 'ASSETS binding missing');
  const index = await env.ASSETS.fetch(new Request(new URL('/', req.url)));
  if (req.method !== 'GET' && req.method !== 'HEAD') return index;
  const id = decodeURIComponent(url.pathname.split('/')[2] || '').toUpperCase();
  if (!NIGHT_ID_RE.test(id)) return index;
  let n: Night | null = null;
  try {
    n = (await plan(env).get(id)) as Night | null;
  } catch (e) {
    console.error('night page lookup', e);
  }
  if (!n) return index;
  const tags = metaTags(n, publicOrigin(url));
  const pageTitle = escHtml(`${n.title} · Kino`);
  const out = new HTMLRewriter()
    .on('title', { element(e) { e.setInnerContent(pageTitle, { html: true }); } })
    .on('head', { element(e) { e.append(tags, { html: true }); } })
    .transform(index);
  const headers = new Headers(out.headers);
  headers.set('cache-control', 'no-store');
  return new Response(out.body, { status: index.status, headers });
}
