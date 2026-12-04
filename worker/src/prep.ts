// PrepDO: the single "Make it playable" queue (idFromName('queue')).
// Jobs + helper heartbeat live in ctx.storage; all logic runs inside the DO so it is serialised.
import { DurableObject } from 'cloudflare:workers';
import type { Env } from './env';
import type { AudioTrack, PrepJob as SharedPrepJob } from '../../shared/protocol';
import { cleanTracks, covers, mergeLangs, type PrepLangs } from './prep-langs';
export type { PrepLangs } from './prep-langs';
/** A queue job. `langs`/`audioTracks` are v2 extras not yet in shared/protocol.ts (JSON passes them through). */
export type PrepJob = SharedPrepJob & { langs?: PrepLangs; audioTracks?: AudioTrack[] };

export interface HelperInfo { online: boolean; lastSeen: number; host: string }
export interface PrepList { jobs: PrepJob[]; helper: HelperInfo }
export interface ProgressBody {
  pct?: number; etaSec?: number; state?: PrepJob['state']; detail?: string; audioId?: string; error?: string;
  audioTracks?: unknown;
}

export const HELPER_ONLINE_MS = 20_000;
export const STALE_RUNNING_MS = 120_000;
const KEEP_JOBS = 200;

type Stored = { jobs: PrepJob[]; helper: { lastSeen: number; host: string } };

const newId = () => {
  const b = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
};
const clip = (s: unknown, n: number) => (typeof s === 'string' ? s.slice(0, n) : undefined);

export class PrepDO extends DurableObject<Env> {
  private async load(): Promise<Stored> {
    const jobs = (await this.ctx.storage.get<PrepJob[]>('jobs')) || [];
    const helper = (await this.ctx.storage.get<Stored['helper']>('helper')) || { lastSeen: 0, host: '' };
    return { jobs, helper };
  }

  private async save(s: Stored): Promise<void> {
    if (s.jobs.length > KEEP_JOBS) {
      // drop the oldest finished jobs first
      const sorted = [...s.jobs].sort((a, b) => b.updatedAt - a.updatedAt);
      const active = sorted.filter((j) => j.state === 'queued' || j.state === 'running');
      const rest = sorted.filter((j) => j.state !== 'queued' && j.state !== 'running');
      s.jobs = [...active, ...rest.slice(0, Math.max(0, KEEP_JOBS - active.length))];
    }
    await this.ctx.storage.put({ jobs: s.jobs, helper: s.helper });
  }

  /** running jobs with no update for 2 min go back to the queue */
  private reap(s: Stored, now: number): boolean {
    let changed = false;
    for (const j of s.jobs) {
      if (j.state === 'running' && now - j.updatedAt > STALE_RUNNING_MS) {
        j.state = 'queued'; j.pct = 0; j.etaSec = undefined; j.updatedAt = now; changed = true;
      }
    }
    return changed;
  }

  private helperInfo(s: Stored, now: number): HelperInfo {
    return { online: now - s.helper.lastSeen < HELPER_ONLINE_MS, lastSeen: s.helper.lastSeen, host: s.helper.host };
  }

  async list(): Promise<PrepList> {
    const now = Date.now();
    const s = await this.load();
    if (this.reap(s, now)) await this.save(s);
    // newest first: by creation order (array is append-only), last 50
    const jobs = [...s.jobs].reverse().slice(0, 50);
    return { jobs, helper: this.helperInfo(s, now) };
  }

  async enqueue(fileId: string, title: string, detail?: string, langs: PrepLangs = 'all'): Promise<PrepJob> {
    const now = Date.now();
    const s = await this.load();
    this.reap(s, now);
    const same = s.jobs.filter((j) => j.fileId === fileId);
    const active = same.find((j) => j.state === 'queued' || j.state === 'running');
    if (active) {
      // not started yet: widen it to the new languages too
      if (active.state === 'queued' && !covers(active.langs, langs)) {
        active.langs = mergeLangs(active.langs, langs);
        active.updatedAt = now;
        await this.save(s);
      }
      return active;
    }
    const done = [...same].reverse().find((j) => j.state === 'done');
    if (done && covers(done.langs, langs)) return done;
    const job: PrepJob = { id: newId(), fileId, title, state: 'queued', pct: 0, detail, langs, updatedAt: now };
    s.jobs.push(job);
    await this.save(s);
    return job;
  }

  async cancel(id: string): Promise<PrepJob | null> {
    const s = await this.load();
    const j = s.jobs.find((x) => x.id === id);
    if (!j) return null;
    if (j.state === 'queued' || j.state === 'running') {
      j.state = 'failed'; j.error = 'cancelled'; j.etaSec = undefined; j.updatedAt = Date.now();
      await this.save(s);
    }
    return j;
  }

  private touch(s: Stored, host: string, now: number) {
    s.helper.lastSeen = now;
    if (host) s.helper.host = host.slice(0, 64);
  }

  /** helper: claim the oldest queued job, or null */
  async next(host: string): Promise<PrepJob | null> {
    const now = Date.now();
    const s = await this.load();
    this.touch(s, host, now);
    this.reap(s, now);
    const j = s.jobs.find((x) => x.state === 'queued');
    if (j) {
      j.state = 'running'; j.pct = 0; j.etaSec = undefined; j.error = undefined; j.updatedAt = now;
    }
    await this.save(s);
    return j || null;
  }

  /** helper: progress / finish / give back. Returns the job as stored (cancelled → failed + 'cancelled'). */
  async progress(id: string, body: ProgressBody, host: string): Promise<PrepJob | null> {
    const now = Date.now();
    const s = await this.load();
    this.touch(s, host, now);
    const j = s.jobs.find((x) => x.id === id);
    if (!j) { await this.save(s); return null; }
    if (j.state === 'failed' || j.state === 'done') { await this.save(s); return j; }
    const st = body.state;
    if (typeof body.pct === 'number' && Number.isFinite(body.pct)) j.pct = Math.max(0, Math.min(100, body.pct));
    if (typeof body.etaSec === 'number' && Number.isFinite(body.etaSec)) j.etaSec = Math.max(0, Math.round(body.etaSec));
    const detail = clip(body.detail, 200);
    if (detail) j.detail = detail;
    if (st === 'done') {
      j.state = 'done'; j.pct = 100; j.etaSec = undefined; j.error = undefined;
      j.audioId = clip(body.audioId, 128) || j.audioId;
      const tracks = cleanTracks(body.audioTracks);
      if (tracks) j.audioTracks = tracks;
    } else if (st === 'failed') {
      j.state = 'failed'; j.etaSec = undefined; j.error = clip(body.error, 200) || 'failed';
    } else if (st === 'queued') {
      j.state = 'queued'; j.pct = 0; j.etaSec = undefined;
    } else {
      j.state = 'running';
    }
    j.updatedAt = now;
    await this.save(s);
    return j;
  }

  /** helper: plain heartbeat (any other helper request) */
  async seen(host: string): Promise<void> {
    const now = Date.now();
    const s = await this.load();
    this.touch(s, host, now);
    await this.save(s);
  }
}
