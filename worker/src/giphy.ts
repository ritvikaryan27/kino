// GIPHY proxy: GET /api/gifs?q=&room=CODE&limit=24&offset= → GifSearchRes.
// Only people in a live room (or the host) can search; the key never leaves the worker.
import type { GifRef, GifSearchRes } from '../../shared/protocol';
import { isHost } from './auth';
import { err, json, type Env } from './env';
import { CODE_RE } from './words';

const API = 'https://api.giphy.com/v1/gifs';
const CACHE_S = 600;
const RATE_MAX = 30;
const RATE_WINDOW_MS = 60_000;
const hits = new Map<string, { n: number; start: number }>();

/** 30 searches / minute / IP (module memory, per isolate) */
export function rateLimited(ip: string, now = Date.now()): boolean {
  const h = hits.get(ip);
  if (!h || now - h.start >= RATE_WINDOW_MS) {
    hits.set(ip, { n: 1, start: now });
    if (hits.size > 5000) for (const [k, v] of hits) if (now - v.start >= RATE_WINDOW_MS) hits.delete(k);
    return false;
  }
  h.n++;
  return h.n > RATE_MAX;
}

interface GiphyImage { url?: string; mp4?: string; webp?: string; width?: string | number; height?: string | number }
interface GiphyGif { id?: string; title?: string; images?: { fixed_width?: GiphyImage } }
interface GiphyRes { data?: GiphyGif[]; pagination?: { offset?: number; count?: number; total_count?: number } }

/** GIPHY result → our GifRef (null when it has no usable rendition) */
export function mapGif(g: GiphyGif): GifRef | null {
  const fw = g.images?.fixed_width;
  const url = fw?.mp4 || fw?.webp;
  const w = Number(fw?.width);
  const h = Number(fw?.height);
  if (!g.id || !url || !(w > 0) || !(h > 0)) return null;
  return { id: String(g.id), title: String(g.title || '').slice(0, 140), url, w, h };
}

export function mapGiphy(res: GiphyRes, offset: number): GifSearchRes {
  const gifs = (res.data || []).map(mapGif).filter((g): g is GifRef => !!g);
  const p = res.pagination || {};
  const nextOff = offset + (p.count ?? (res.data || []).length);
  const more = (p.count ?? 0) > 0 && (p.total_count == null || nextOff < p.total_count);
  return more ? { gifs, next: String(nextOff) } : { gifs };
}

async function allowed(req: Request, env: Env, code: string): Promise<boolean> {
  const c = code.toUpperCase();
  if (CODE_RE.test(c)) {
    try {
      const stub = env.ROOMS.get(env.ROOMS.idFromName(c));
      const r = await stub.fetch('https://do/summary');
      if (r.ok) return true;
    } catch {
      /* fall through to host check */
    }
  }
  return isHost(req, env).catch(() => false);
}

function edgeCache(): Cache | null {
  try {
    return (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default ?? null;
  } catch {
    return null;
  }
}

export async function handleGifs(req: Request, env: Env): Promise<Response> {
  if (req.method !== 'GET') return err(405, 'method');
  if (!env.GIPHY_KEY) return err(503, 'GIFs not configured');
  const url = new URL(req.url);
  const q = (url.searchParams.get('q') || '').trim().slice(0, 50);
  const room = (url.searchParams.get('room') || '').trim();
  const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit')) || 24));
  const offset = Math.min(4999, Math.max(0, Number(url.searchParams.get('offset')) || 0));

  const ip = req.headers.get('cf-connecting-ip') || 'local';
  if (rateLimited(ip)) return err(429, 'Slow down a little');
  if (!(await allowed(req, env, room))) return err(403, 'Join a room to search GIFs');

  const cache = edgeCache();
  const key = new Request(`https://gifs.cache/v1?q=${encodeURIComponent(q.toLowerCase())}&limit=${limit}&offset=${offset}`);
  if (cache) {
    const hit = await cache.match(key).catch(() => undefined);
    if (hit) return json(await hit.json());
  }

  const api = new URL(`${API}/${q ? 'search' : 'trending'}`);
  api.searchParams.set('api_key', env.GIPHY_KEY);
  if (q) api.searchParams.set('q', q);
  api.searchParams.set('limit', String(limit));
  api.searchParams.set('offset', String(offset));
  api.searchParams.set('rating', 'pg-13');
  api.searchParams.set('bundle', 'messaging_non_clips');

  let upstream: Response;
  try {
    upstream = await fetch(api.toString());
  } catch {
    return err(502, 'GIPHY unreachable');
  }
  if (!upstream.ok) return err(502, `GIPHY error ${upstream.status}`);
  const body = mapGiphy((await upstream.json()) as GiphyRes, offset);

  if (cache) {
    const res = new Response(JSON.stringify(body), {
      headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${CACHE_S}` },
    });
    await cache.put(key, res).catch(() => {});
  }
  return json(body);
}
