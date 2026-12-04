import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleGifs, mapGif, mapGiphy, rateLimited } from './giphy';
import type { Env } from './env';

const giphyItem = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  title: `gif ${id}`,
  images: { fixed_width: { url: 'x.gif', mp4: `https://media.giphy.com/${id}.mp4`, webp: `https://media.giphy.com/${id}.webp`, width: '200', height: '113', ...extra } },
});

const env = (key?: string, roomStatus = 200) =>
  ({
    GIPHY_KEY: key,
    SIGNING_KEY: 'k',
    ROOMS: { idFromName: (n: string) => n, get: () => ({ fetch: async () => new Response('{}', { status: roomStatus }) }) },
  }) as unknown as Env;

let ipN = 0;
const req = (qs: string) => new Request(`https://x/api/gifs?${qs}`, { headers: { 'cf-connecting-ip': `10.0.0.${++ipN}` } });

afterEach(() => vi.unstubAllGlobals());

describe('mapGif', () => {
  it('prefers mp4, numbers for w/h', () => {
    expect(mapGif(giphyItem('a'))).toEqual({ id: 'a', title: 'gif a', url: 'https://media.giphy.com/a.mp4', w: 200, h: 113 });
  });
  it('falls back to webp', () => {
    expect(mapGif(giphyItem('b', { mp4: undefined }))?.url).toBe('https://media.giphy.com/b.webp');
  });
  it('drops results without a rendition or size', () => {
    expect(mapGif(giphyItem('c', { mp4: undefined, webp: undefined }))).toBeNull();
    expect(mapGif(giphyItem('d', { width: '0' }))).toBeNull();
    expect(mapGif({ title: 'no id' })).toBeNull();
  });
  it('builds next offset from pagination', () => {
    const r = mapGiphy({ data: [giphyItem('a'), giphyItem('b')], pagination: { offset: 0, count: 2, total_count: 10 } }, 0);
    expect(r.gifs.map((g) => g.id)).toEqual(['a', 'b']);
    expect(r.next).toBe('2');
    expect(mapGiphy({ data: [giphyItem('a')], pagination: { count: 1, total_count: 1 } }, 0).next).toBeUndefined();
  });
});

describe('handleGifs', () => {
  it('503 when no key, without calling GIPHY', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    const r = await handleGifs(req('q=lol&room=ABC-DEF'), env(undefined));
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ error: 'GIFs not configured' });
    expect(f).not.toHaveBeenCalled();
  });
  it('403 for an unknown room without host cookie', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const r = await handleGifs(req('q=lol&room=NOPE-ROOM'), env('secret', 404));
    expect(r.status).toBe(403);
  });
  it('searches GIPHY and maps results; trending when q empty', async () => {
    const f = vi.fn(async (_u: string) => new Response(JSON.stringify({ data: [giphyItem('z')], pagination: { count: 1, total_count: 50 } })));
    vi.stubGlobal('fetch', f);
    const r = await handleGifs(req('q=plot%20twist&room=abc-def'), env('secret'));
    expect(r.status).toBe(200);
    const body = (await r.json()) as { gifs: unknown[]; next?: string };
    expect(body.gifs[0]).toEqual({ id: 'z', title: 'gif z', url: 'https://media.giphy.com/z.mp4', w: 200, h: 113 });
    expect(body.next).toBe('1');
    const u = new URL(f.mock.calls[0][0]);
    expect(u.pathname).toBe('/v1/gifs/search');
    expect(u.searchParams.get('q')).toBe('plot twist');
    expect(u.searchParams.get('rating')).toBe('pg-13');
    expect(u.searchParams.get('bundle')).toBe('messaging_non_clips');
    await handleGifs(req('q=&room=ABC-DEF'), env('secret'));
    expect(new URL(f.mock.calls[1][0]).pathname).toBe('/v1/gifs/trending');
  });
  it('502 when GIPHY fails, never echoing the key', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 401 })));
    const r = await handleGifs(req('q=x&room=ABC-DEF'), env('topsecret'));
    expect(r.status).toBe(502);
    expect(await r.text()).not.toContain('topsecret');
  });
});

describe('rateLimited', () => {
  it('allows 30 per minute per IP', () => {
    const t = 1_000_000;
    for (let i = 0; i < 30; i++) expect(rateLimited('9.9.9.9', t)).toBe(false);
    expect(rateLimited('9.9.9.9', t)).toBe(true);
    expect(rateLimited('9.9.9.9', t + 60_000)).toBe(false);
  });
});
