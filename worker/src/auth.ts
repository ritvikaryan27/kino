// Host PIN sign-in → signed cookie `nj_host=<exp>.<sig>` (30 days if "remember", else 12 h).
import { err, json, type Env } from './env';
import { hmac, safeEq } from './sign';

const COOKIE = 'nj_host';
const fails = new Map<string, { n: number; until: number }>();

export async function isHost(req: Request, env: Env): Promise<boolean> {
  const c = (req.headers.get('cookie') || '').split(/;\s*/).find((s) => s.startsWith(COOKIE + '='));
  if (!c) return false;
  const [exp, sig] = c.slice(COOKIE.length + 1).split('.');
  if (!exp || !sig || Date.now() > Number(exp)) return false;
  return safeEq(sig, await hmac(env.SIGNING_KEY, `host|${exp}`));
}

export async function handleAuth(req: Request, env: Env): Promise<Response> {
  if (req.method === 'GET') return json({ host: await isHost(req, env) });
  if (req.method === 'DELETE') {
    return json({ ok: true }, { headers: { 'set-cookie': `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax` } });
  }
  if (req.method !== 'POST') return err(405, 'method');
  const ip = req.headers.get('cf-connecting-ip') || 'local';
  const f = fails.get(ip);
  if (f && f.until > Date.now()) return err(429, 'Too many tries. Wait a minute.');
  const body = (await req.json().catch(() => ({}))) as { pin?: string; remember?: boolean };
  if (!body.pin || !env.HOST_PIN || !safeEq(String(body.pin), env.HOST_PIN)) {
    const n = (f?.n || 0) + 1;
    fails.set(ip, { n, until: n >= 5 ? Date.now() + 60_000 : 0 });
    return err(401, 'Wrong PIN');
  }
  fails.delete(ip);
  const maxAge = body.remember ? 30 * 86400 : 12 * 3600;
  const exp = Date.now() + maxAge * 1000;
  const sig = await hmac(env.SIGNING_KEY, `host|${exp}`);
  return json({ ok: true }, { headers: { 'set-cookie': `${COOKIE}=${exp}.${sig}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax` } });
}
