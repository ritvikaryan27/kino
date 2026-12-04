// Nightjar Worker: router. Lanes fill in the modules; keep this file thin.
import { err, type Env } from './env';
import { handleAuth, isHost } from './auth';
import { handleLibrary, handleStream, handleSubs } from './drive';
import { handleRooms } from './rooms-api';
import { handleLiveKit } from './livekit';
import { handlePrep } from './prep-api';
import { handleGifs } from './giphy';
import { handleNights, handleNightPage } from './plan-api';

export { RoomDO } from './room';
export { PrepDO } from './prep';
export { PlanDO } from './plan';

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const p = url.pathname;
    try {
      if (p.startsWith('/v/')) return await handleStream(req, env, ctx);
      if (p.startsWith('/s/')) return await handleSubs(req, env);
      if (p.startsWith('/api/auth')) return await handleAuth(req, env);
      if (p.startsWith('/api/library') || p.startsWith('/api/meta')) {
        if (!(await isHost(req, env))) return err(401, 'host only');
        return await handleLibrary(req, env, ctx);
      }
      if (p.startsWith('/api/rooms')) return await handleRooms(req, env);
      if (p.startsWith('/api/livekit')) return await handleLiveKit(req, env);
      if (p.startsWith('/api/prep')) return await handlePrep(req, env);
      if (p.startsWith('/api/gifs')) return await handleGifs(req, env);
      if (p.startsWith('/api/nights')) return await handleNights(req, env);
      if (p.startsWith('/n/')) return await handleNightPage(req, env);
      if (p.startsWith('/api/')) return err(404, 'not found');
      return env.ASSETS.fetch(req);
    } catch (e) {
      console.error('worker error', p, e);
      return err(500, 'server error');
    }
  },
} satisfies ExportedHandler<Env>;
