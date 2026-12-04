// /api/prep* — "Make it playable" queue.
// Host (cookie):  GET /api/prep · POST /api/prep {fileId,title,detail?,langs?: 'all'|['hin',…]} · POST /api/prep/:id/cancel
// Helper (x-prep-key): GET /api/prep/next?host=… (job carries langs) · POST /api/prep/:id {pct,etaSec,state,detail,audioId,audioTracks,error}
import { err, json, type Env } from './env';
import { isHost } from './auth';
import { safeEq } from './sign';
import type { PrepDO } from './prep';
import { parseLangs } from './prep-langs';

const stub = (env: Env) => env.PREP.get(env.PREP.idFromName('queue')) as unknown as DurableObjectStub<PrepDO>;

function isHelper(req: Request, env: Env): boolean {
  const k = req.headers.get('x-prep-key') || '';
  return !!k && !!env.PREP_KEY && safeEq(k, env.PREP_KEY);
}

const ID = /^[A-Za-z0-9_-]{1,64}$/;

export async function handlePrep(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const parts = url.pathname.replace(/\/+$/, '').split('/').slice(3); // after /api/prep
  const m = req.method;
  const q = stub(env);

  // ---- helper routes ----
  if (parts[0] === 'next' && parts.length === 1) {
    if (!isHelper(req, env)) return err(401, 'bad prep key');
    if (m !== 'GET') return err(405, 'method');
    const job = await q.next(url.searchParams.get('host') || '');
    return job ? json(job) : new Response(null, { status: 204 });
  }
  if (parts.length === 1 && req.headers.has('x-prep-key')) {
    if (!isHelper(req, env)) return err(401, 'bad prep key');
    if (m !== 'POST') return err(405, 'method');
    if (!ID.test(parts[0])) return err(400, 'bad id');
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') return err(400, 'bad body');
    const st = body.state;
    if (st !== undefined && st !== 'running' && st !== 'done' && st !== 'failed' && st !== 'queued') return err(400, 'bad state');
    const job = await q.progress(parts[0], body as never, url.searchParams.get('host') || '');
    return job ? json(job) : err(404, 'no such job');
  }

  // ---- host routes ----
  if (!(await isHost(req, env))) return err(401, 'host only');
  if (parts.length === 0) {
    if (m === 'GET') return json(await q.list());
    if (m === 'POST') {
      const body = (await req.json().catch(() => null)) as { fileId?: unknown; title?: unknown; detail?: unknown; langs?: unknown } | null;
      const fileId = typeof body?.fileId === 'string' ? body.fileId.trim() : '';
      const title = typeof body?.title === 'string' ? body.title.trim().slice(0, 200) : '';
      if (!ID.test(fileId) || !title) return err(400, 'fileId and title required');
      const detail = typeof body?.detail === 'string' ? body.detail.slice(0, 120) : undefined;
      const langs = parseLangs(body?.langs);
      if (!langs) return err(400, "langs must be 'all' or language codes like ['hin']");
      return json(await q.enqueue(fileId, title, detail, langs));
    }
    return err(405, 'method');
  }
  if (parts.length === 2 && parts[1] === 'cancel') {
    if (m !== 'POST') return err(405, 'method');
    if (!ID.test(parts[0])) return err(400, 'bad id');
    const job = await q.cancel(parts[0]);
    return job ? json(job) : err(404, 'no such job');
  }
  return err(404, 'not found');
}
