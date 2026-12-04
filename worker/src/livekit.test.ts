import { describe, expect, it } from 'vitest';
import { b64url, handleLiveKit, mintToken, newLiveCode } from './livekit';
import type { Env } from './env';

const dec = (s: string) => JSON.parse(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));

async function verify(token: string, secret: string): Promise<boolean> {
  const [h, c, sig] = token.split('.');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const want = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${h}.${c}`)));
  return b64url(want) === sig;
}

describe('mintToken', () => {
  it('produces a verifiable HS256 JWT with LiveKit claims', async () => {
    const now = 1_800_000_000;
    const t = await mintToken({ apiKey: 'devkey', apiSecret: 'secret', identity: 'u1', name: 'Rahul', room: 'nj-ABC', sources: ['camera', 'microphone'], now });
    const [h, c] = t.split('.');
    expect(dec(h)).toEqual({ alg: 'HS256', typ: 'JWT' });
    const claims = dec(c);
    expect(claims.iss).toBe('devkey');
    expect(claims.sub).toBe('u1');
    expect(claims.name).toBe('Rahul');
    expect(claims.exp - now).toBe(6 * 3600);
    expect(claims.nbf).toBeLessThanOrEqual(now);
    expect(claims.video).toEqual({ room: 'nj-ABC', roomJoin: true, canSubscribe: true, canPublish: true, canPublishData: true, canPublishSources: ['camera', 'microphone'] });
    expect(await verify(t, 'secret')).toBe(true);
    expect(await verify(t, 'wrong')).toBe(false);
  });

  it('encodes non-ASCII names', async () => {
    const t = await mintToken({ apiKey: 'k', apiSecret: 's', identity: 'x', name: 'Priyá ✓', room: 'r', sources: [] });
    expect(dec(t.split('.')[1]).name).toBe('Priyá ✓');
    expect(dec(t.split('.')[1]).video.canPublish).toBe(false);
  });
});

describe('handleLiveKit', () => {
  const base = {
    LIVEKIT_URL: 'ws://x', LIVEKIT_API_KEY: 'k', LIVEKIT_API_SECRET: 's', SIGNING_KEY: 'sig',
    ROOMS: { idFromName: (n: string) => n, get: (n: string) => ({ fetch: async () => new Response('', { status: n === 'GONE' ? 404 : 501 }) }) },
  } as unknown as Env;
  const post = (path: string, body: unknown) => new Request('https://h' + path, { method: 'POST', body: JSON.stringify(body) });

  it('503 when not configured', async () => {
    const r = await handleLiveKit(post('/api/livekit/token', {}), { ...base, LIVEKIT_URL: '' });
    expect(r.status).toBe(503);
  });
  it('mints guest cam+mic token for a watch room, 404 for missing room', async () => {
    const r = await handleLiveKit(post('/api/livekit/token', { room: 'nj-FRIDAY-OWL', identity: 'a', name: 'A' }), base);
    expect(r.status).toBe(200);
    const { token } = (await r.json()) as { token: string };
    expect(dec(token.split('.')[1]).video.canPublishSources).toEqual(['camera', 'microphone']);
    expect((await handleLiveKit(post('/api/livekit/token', { room: 'nj-GONE', identity: 'a' }), base)).status).toBe(404);
    expect((await handleLiveKit(post('/api/livekit/token', { room: 'bad', identity: 'a' }), base)).status).toBe(400);
  });
  it('live code requires host; guests get no screen share', async () => {
    expect((await handleLiveKit(post('/api/livekit/live', {}), base)).status).toBe(401);
    const r = await handleLiveKit(post('/api/livekit/live-token', { code: 'LIVE-ABCD', identity: 'g', name: 'G' }), base);
    const { token } = (await r.json()) as { token: string };
    const v = dec(token.split('.')[1]).video;
    expect(v.room).toBe('live-LIVE-ABCD');
    expect(v.canPublishSources).toEqual(['camera', 'microphone']);
    expect(newLiveCode()).toMatch(/^LIVE-[A-Z]{4}$/);
  });
});
