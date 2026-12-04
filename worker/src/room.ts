// RoomDO: one Durable Object per watch party. All decisions live in room-logic.ts; this file only does I/O
// (hibernating WebSockets, storage, alarms).
import { DurableObject } from 'cloudflare:workers';
import { json, type Env } from './env';
import type { ChatMsg, Media, Reaction, ServerMsg } from '../../shared/protocol.ts';
import { SYNC } from '../../shared/protocol.ts';
import {
  REACTIONS_CAP, acceptPos, createRoom, handle, join, leave, parseClientMsg, positionsSnapshot, setMedia, tick,
  type PosEntry, type Result, type Room,
} from './room-logic';

interface Attachment { host: boolean; memberId?: string }

const RX_CHUNK = 500; // reactions are stored in chunks so one emoji never rewrites the whole list
const CLOSE_EXPIRED = 4000;
const CLOSE_REPLACED = 4001;
const CLOSE_FULL = 4002;

export interface RoomSummary { exists: true; title: string; year?: number; phase: string; members: number; expiresAt: number }

export class RoomDO extends DurableObject<Env> {
  private loaded = false;
  private room: Room | null = null;
  private chat: ChatMsg[] = [];
  private reactions: Reaction[] = [];
  private alarmAt: number | null = null;
  /** 3D walk-in positions: memory only (lost on hibernation, by design) */
  private positions = new Map<string, PosEntry>();

  // ---------- storage ----------

  private async load(): Promise<Room | null> {
    if (this.loaded) return this.room;
    const [base, rx] = await Promise.all([
      this.ctx.storage.get<Room | ChatMsg[]>(['room', 'chat']),
      this.ctx.storage.list<Reaction[]>({ prefix: 'rx:' }),
    ]);
    this.room = (base.get('room') as Room | undefined) ?? null;
    this.chat = (base.get('chat') as ChatMsg[] | undefined) ?? [];
    this.reactions = [...rx.entries()]
      .sort((a, b) => Number(a[0].slice(3)) - Number(b[0].slice(3)))
      .flatMap(([, v]) => v);
    this.alarmAt = null;
    this.loaded = true;
    return this.room;
  }

  private async syncAlarm(at: number) {
    if (this.alarmAt === at) return;
    this.alarmAt = at;
    await this.ctx.storage.setAlarm(at);
  }

  private async wipe() {
    for (const ws of this.ctx.getWebSockets()) {
      this.send(ws, { t: 'error', code: 'expired', message: 'This room has closed.' });
      try { ws.close(CLOSE_EXPIRED, 'expired'); } catch { /* already gone */ }
    }
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    this.room = null;
    this.chat = [];
    this.reactions = [];
    this.alarmAt = null;
    this.positions.clear();
    this.loaded = true;
  }

  // ---------- sockets ----------

  private send(ws: WebSocket, msg: ServerMsg) {
    try { ws.send(JSON.stringify(msg)); } catch { /* socket is closing */ }
  }

  private broadcast(msg: ServerMsg, except?: WebSocket) {
    const data = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue;
      const att = ws.deserializeAttachment() as Attachment | null;
      if (!att?.memberId) continue; // not said hello yet
      try { ws.send(data); } catch { /* socket is closing */ }
    }
  }

  /** Persist + fan out whatever the state machine decided. */
  private async apply(r: Result, ws?: WebSocket) {
    this.room = r.room;
    if (r.changed) await this.ctx.storage.put('room', r.room);
    if (r.reply && ws) this.send(ws, r.reply);
    if (r.broadcast) this.broadcast({ t: 'state', state: r.room.state });
    for (const ev of r.events) this.broadcast({ t: 'event', ev });
    if (r.chat) {
      this.chat.push(r.chat);
      if (this.chat.length > SYNC.CHAT_KEEP) this.chat = this.chat.slice(-SYNC.CHAT_KEEP);
      await this.ctx.storage.put('chat', this.chat);
      this.broadcast({ t: 'chat', msg: r.chat });
    }
    if (r.reaction) {
      if (this.reactions.length < REACTIONS_CAP) {
        this.reactions.push(r.reaction);
        const chunk = Math.floor((this.reactions.length - 1) / RX_CHUNK);
        await this.ctx.storage.put(`rx:${chunk}`, this.reactions.slice(chunk * RX_CHUNK, (chunk + 1) * RX_CHUNK));
      }
      this.broadcast({ t: 'react', r: r.reaction });
    }
    await this.syncAlarm(r.alarmAt);
  }

  // ---------- HTTP (internal: the Worker calls https://do/…) ----------

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const now = Date.now();
    let room = await this.load();
    if (room && now >= room.state.expiresAt) {
      await this.wipe();
      room = null;
    }

    if (url.pathname === '/init' && req.method === 'POST') {
      if (room) return json({ error: 'taken' }, { status: 409 });
      const b = (await req.json()) as { code: string; media: Media; expiresAt: number };
      const fresh = createRoom(b.code, b.media, b.expiresAt, now);
      this.room = fresh;
      this.chat = [];
      this.reactions = [];
      await this.ctx.storage.put('room', fresh);
      await this.syncAlarm(fresh.state.expiresAt);
      return json({ ok: true, code: b.code });
    }

    if (!room) return json({ exists: false, error: 'No such room.' }, { status: 404 });

    if (url.pathname === '/summary' && req.method === 'GET') {
      const s = room.state;
      const summary: RoomSummary = {
        exists: true,
        title: s.media?.title ?? '',
        ...(s.media?.year !== undefined ? { year: s.media.year } : {}),
        phase: s.phase,
        members: s.members.filter((m) => m.online).length,
        expiresAt: s.expiresAt,
      };
      return json(summary);
    }

    if (url.pathname === '/media' && req.method === 'POST') {
      const b = (await req.json()) as { media: Media };
      await this.apply(setMedia(room, b.media, now));
      return json({ ok: true });
    }

    if (url.pathname === '/ws') {
      if (req.headers.get('upgrade')?.toLowerCase() !== 'websocket') return json({ error: 'websocket only' }, { status: 426 });
      const pair = new WebSocketPair();
      const client = pair[0];
      const server = pair[1];
      this.ctx.acceptWebSocket(server);
      const att: Attachment = { host: req.headers.get('x-nj-host') === '1' };
      server.serializeAttachment(att);
      return new Response(null, { status: 101, webSocket: client });
    }

    return json({ error: 'not found' }, { status: 404 });
  }

  // ---------- hibernation handlers ----------

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
    try {
      const msg = parseClientMsg(data);
      if (!msg) return this.send(ws, { t: 'error', code: 'bad', message: 'Bad message.' });
      if (msg.t === 'ping') return this.send(ws, { t: 'pong', id: msg.id, c: msg.c, s: Date.now() });

      const room = await this.load();
      const now = Date.now();
      if (!room || now >= room.state.expiresAt) {
        this.send(ws, { t: 'error', code: 'expired', message: 'This room has closed.' });
        try { ws.close(CLOSE_EXPIRED, 'expired'); } catch { /* gone */ }
        return;
      }
      const att = (ws.deserializeAttachment() as Attachment | null) ?? { host: false };

      if (msg.t === 'hello') {
        const r = join(room, msg, att.host, now, crypto.randomUUID(), att.memberId);
        if (!r.you) {
          if (r.reply) this.send(ws, r.reply);
          const full = r.reply?.t === 'error' && r.reply.code === 'full';
          try { ws.close(full ? CLOSE_FULL : CLOSE_EXPIRED, full ? 'full' : 'expired'); } catch { /* gone */ }
          return;
        }
        // one socket per member: a rejoin replaces the old tab
        for (const other of this.ctx.getWebSockets()) {
          if (other === ws) continue;
          const o = other.deserializeAttachment() as Attachment | null;
          if (o?.memberId !== r.you) continue;
          other.serializeAttachment({ host: o.host } satisfies Attachment);
          try { other.close(CLOSE_REPLACED, 'replaced'); } catch { /* gone */ }
        }
        ws.serializeAttachment({ host: att.host, memberId: r.you } satisfies Attachment);
        this.send(ws, { t: 'welcome', you: r.you, state: r.room.state, chat: this.chat, reactions: this.reactions, serverNow: Date.now() });
        this.send(ws, { t: 'positions', list: positionsSnapshot(this.positions, r.room.state, now, r.you) });
        await this.apply(r, ws);
        return;
      }

      if (!att.memberId) return this.send(ws, { t: 'error', code: 'bad', message: 'Say hello first.' });

      if (msg.t === 'pos') {
        // relayed from memory only: no storage, no state broadcast; extra frames inside POS_MIN_MS are dropped
        if (!acceptPos(this.positions.get(att.memberId)?.at, now)) return;
        const { x, z, ry, moving } = msg;
        this.positions.set(att.memberId, { x, z, ry, moving, at: now });
        this.broadcast({ t: 'pos', id: att.memberId, x, z, ry, moving }, ws);
        return;
      }
      await this.apply(handle(room, att.memberId, msg, now), ws);
    } catch (e) {
      console.error('room message error', e);
      this.send(ws, { t: 'error', code: 'bad', message: 'Something went wrong with that message.' });
    }
  }

  private async gone(ws: WebSocket) {
    try {
      const att = ws.deserializeAttachment() as Attachment | null;
      if (!att?.memberId) return;
      // clear it so a second close/error for the same socket is a no-op
      ws.serializeAttachment({ host: att.host } satisfies Attachment);
      const room = await this.load();
      if (!room) return;
      const stillHere = this.ctx.getWebSockets().some((o) => o !== ws && (o.deserializeAttachment() as Attachment | null)?.memberId === att.memberId);
      if (stillHere) return;
      this.positions.delete(att.memberId);
      await this.apply(leave(room, att.memberId, Date.now()));
    } catch (e) {
      console.error('room close error', e);
    }
  }

  async webSocketClose(ws: WebSocket, _code: number, _reason: string, _wasClean: boolean): Promise<void> {
    await this.gone(ws);
    try { ws.close(1000, 'bye'); } catch { /* already closed */ }
  }

  async webSocketError(ws: WebSocket, _error: unknown): Promise<void> {
    await this.gone(ws);
    try { ws.close(1011, 'error'); } catch { /* already closed */ }
  }

  async alarm(): Promise<void> {
    try {
      const room = await this.load();
      this.alarmAt = null; // the alarm that just fired is spent
      if (!room) return;
      const r = tick(room, Date.now());
      if (r.expired) return await this.wipe();
      await this.apply(r);
    } catch (e) {
      console.error('room alarm error', e);
    }
  }
}
