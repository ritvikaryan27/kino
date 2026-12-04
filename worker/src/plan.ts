// PlanDO: the single movie-night store (idFromName('nights')). Every night lives under `n:<ID>` in ctx.storage;
// all mutations run inside the DO so votes are serialised. Validation lives in plan-api.ts (pure, tested).
import { DurableObject } from 'cloudflare:workers';
import type { Env } from './env';
import type { Night } from '../../shared/protocol.ts';
import { applyRsvp, applyVote, leaderOf, type CreateNightInput } from './plan-api';
import { randomCode } from './words';

const PREFIX = 'n:';
/** nights older than this are dropped */
const KEEP_MS = 60 * 86400_000;

export class PlanDO extends DurableObject<Env> {
  private async all(): Promise<Night[]> {
    const map = await this.ctx.storage.list<Night>({ prefix: PREFIX });
    const now = Date.now();
    const out: Night[] = [];
    const stale: string[] = [];
    for (const [k, n] of map) {
      if (n.startsAt + KEEP_MS < now) stale.push(k);
      else out.push(n);
    }
    if (stale.length) await this.ctx.storage.delete(stale);
    return out;
  }

  async list(): Promise<Night[]> {
    return this.all();
  }

  async get(id: string): Promise<Night | null> {
    return (await this.ctx.storage.get<Night>(PREFIX + id)) ?? null;
  }

  async create(input: CreateNightInput): Promise<Night> {
    let id = randomCode();
    for (let i = 0; i < 20 && (await this.ctx.storage.get(PREFIX + id)); i++) id = randomCode();
    if (await this.ctx.storage.get(PREFIX + id)) id = `${randomCode()}-${Math.floor(Math.random() * 1000)}`;
    const night: Night = {
      id,
      title: input.title,
      startsAt: input.startsAt,
      votesCloseAt: input.votesCloseAt,
      maxVotes: input.maxVotes,
      candidates: input.candidates,
      votes: {},
      rsvps: {},
      host: input.host,
      createdAt: Date.now(),
    };
    await this.ctx.storage.put(PREFIX + id, night);
    return night;
  }

  async vote(id: string, name: unknown, fileIds: unknown, now: number): Promise<{ night: Night | null; error?: string; prevLeader?: string }> {
    const n = await this.get(id);
    if (!n) return { night: null, error: 'missing' };
    const prevLeader = leaderOf(n);
    const r = applyVote(n, name, fileIds, now);
    if (!r.ok) return { night: null, error: r.error };
    await this.ctx.storage.put(PREFIX + id, r.value);
    return { night: r.value, prevLeader };
  }

  async rsvp(id: string, name: unknown, status: unknown): Promise<{ night: Night | null; error?: string }> {
    const n = await this.get(id);
    if (!n) return { night: null, error: 'missing' };
    const r = applyRsvp(n, name, status);
    if (!r.ok) return { night: null, error: r.error };
    await this.ctx.storage.put(PREFIX + id, r.value);
    return { night: r.value };
  }

  async setRoom(id: string, code: string): Promise<Night | null> {
    const n = await this.get(id);
    if (!n) return null;
    const next = { ...n, roomCode: code };
    await this.ctx.storage.put(PREFIX + id, next);
    return next;
  }

  async remove(id: string): Promise<boolean> {
    return this.ctx.storage.delete(PREFIX + id);
  }
}
