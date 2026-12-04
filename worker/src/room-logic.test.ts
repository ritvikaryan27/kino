import { describe, expect, it } from 'vitest';
import { SYNC, targetPos, type Media } from '../../shared/protocol.ts';
import {
  CHAT_MAX, REACT_PER_SEC, RESUME_PREROLL_MS,
  createRoom, handle, join, leave, nextAlarm, parseClientMsg, setMedia, tick, type Room,
} from './room-logic';

const T0 = 1_800_000_000_000;
const media: Media = { fileId: 'f1', title: 'Test Movie', durationSec: 600, videoUrl: '/v/f1?sig=x' };
const EXP = T0 + SYNC.ROOM_TTL_MS;

/** room with host "h" and guests "a", "b" online */
function setup(): Room {
  let room = createRoom('FRIDAY-OWL', media, EXP, T0);
  room = join(room, { name: 'Host', color: '#ff0000' }, true, T0, 'h').room;
  room = join(room, { name: 'Asha', color: '#00ff00' }, false, T0, 'a').room;
  room = join(room, { name: 'Bo', color: '#0000ff' }, false, T0, 'b').room;
  return room;
}
const errCode = (r: { reply?: unknown }) => (r.reply as { t: string; code?: string } | undefined)?.code;

describe('play / pause / seek', () => {
  it('play sets the clock and targetPos advances', () => {
    const r = handle(setup(), 'a', { t: 'play', pos: 10 }, T0 + 100);
    expect(r.state.playback).toEqual({ paused: false, pos: 10, at: T0 + 100, rate: 1 });
    expect(r.state.phase).toBe('playing');
    expect(r.broadcast).toBe(true);
    expect(r.events[0]).toMatchObject({ kind: 'play', by: 'a', name: 'Asha', pos: 10 });
    expect(targetPos(r.state.playback, T0 + 100 + 2500)).toBeCloseTo(12.5);
  });

  it('pause freezes the position', () => {
    let r = handle(setup(), 'a', { t: 'play', pos: 10 }, T0);
    r = handle(r.room, 'b', { t: 'pause', pos: 14.2 }, T0 + 4200);
    expect(r.state.playback).toMatchObject({ paused: true, pos: 14.2, at: T0 + 4200 });
    expect(targetPos(r.state.playback, T0 + 99_999)).toBe(14.2);
    expect(r.events[0]).toMatchObject({ kind: 'pause', by: 'b', pos: 14.2 });
  });

  it('seek keeps the paused flag', () => {
    let r = handle(setup(), 'a', { t: 'seek', pos: 120 }, T0 + 5);
    expect(r.state.playback).toMatchObject({ paused: true, pos: 120, at: T0 + 5 });
    r = handle(r.room, 'a', { t: 'play', pos: 120 }, T0 + 10);
    r = handle(r.room, 'a', { t: 'seek', pos: 300 }, T0 + 1000);
    expect(r.state.playback).toMatchObject({ paused: false, pos: 300, at: T0 + 1000 });
    expect(targetPos(r.state.playback, T0 + 2000)).toBeCloseTo(301);
    expect(r.events[0]).toMatchObject({ kind: 'seek', pos: 300 });
  });

  it('clamps to the movie length', () => {
    const r = handle(setup(), 'a', { t: 'seek', pos: 9999 }, T0);
    expect(r.state.playback.pos).toBe(600);
  });
});

describe('host-only controls', () => {
  it('guests are forbidden once controls = host; the host still can', () => {
    let r = handle(setup(), 'a', { t: 'controls', mode: 'host' }, T0);
    expect(errCode(r)).toBe('forbidden');
    r = handle(r.room, 'h', { t: 'controls', mode: 'host' }, T0);
    expect(r.state.controls).toBe('host');
    expect(r.events[0]!.kind).toBe('controls');
    const room = r.room;
    for (const msg of [{ t: 'play', pos: 1 }, { t: 'pause', pos: 1 }, { t: 'seek', pos: 1 }, { t: 'skipWait', memberId: 'b' }] as const) {
      const g = handle(room, 'a', msg, T0 + 1);
      expect(errCode(g)).toBe('forbidden');
      expect(g.changed).toBe(false);
      expect(g.state).toEqual(room.state);
    }
    expect(handle(room, 'h', { t: 'play', pos: 1 }, T0 + 1).state.playback.paused).toBe(false);
  });

  it('start and end are host only', () => {
    expect(errCode(handle(setup(), 'a', { t: 'start' }, T0))).toBe('forbidden');
    expect(errCode(handle(setup(), 'a', { t: 'end' }, T0))).toBe('forbidden');
    let r = handle(setup(), 'h', { t: 'play', pos: 50 }, T0);
    r = handle(r.room, 'h', { t: 'end' }, T0 + 2000);
    expect(r.state.phase).toBe('ended');
    expect(r.state.playback).toMatchObject({ paused: true, pos: 52 });
    expect(r.events[0]!.kind).toBe('end');
  });
});

describe('countdown', () => {
  it('start schedules playback and the alarm flips the phase', () => {
    let r = handle(setup(), 'h', { t: 'seek', pos: 30 }, T0);
    r = handle(r.room, 'h', { t: 'start' }, T0 + 100);
    const endsAt = T0 + 100 + SYNC.COUNTDOWN_MS;
    expect(r.state.phase).toBe('countdown');
    expect(r.state.countdownEndsAt).toBe(endsAt);
    expect(r.state.playback).toEqual({ paused: false, pos: 30, at: endsAt, rate: 1 });
    expect(r.events[0]!.kind).toBe('start');
    expect(r.alarmAt).toBe(endsAt);

    const early = tick(r.room, endsAt - 1);
    expect(early.changed).toBe(false);
    expect(early.state.phase).toBe('countdown');

    const t = tick(r.room, endsAt);
    expect(t.state.phase).toBe('playing');
    expect(t.state.countdownEndsAt).toBeUndefined();
    expect(t.broadcast).toBe(true);
    expect(targetPos(t.state.playback, endsAt + 1000)).toBeCloseTo(31);
    expect(t.alarmAt).toBe(EXP);
  });
});

describe('wait for everyone', () => {
  function playing() {
    return handle(setup(), 'h', { t: 'play', pos: 100 }, T0).room;
  }

  it('pauses after WAIT_AFTER_MS of buffering, resumes with a preroll', () => {
    const b = handle(playing(), 'a', { t: 'buffering', on: true, pct: 20 }, T0 + 1000);
    expect(b.state.members.find((m) => m.id === 'a')).toMatchObject({ buffering: true, bufferPct: 20 });
    expect(b.state.playback.paused).toBe(false);
    expect(b.alarmAt).toBe(T0 + 1000 + SYNC.WAIT_AFTER_MS);

    expect(tick(b.room, T0 + 2000).changed).toBe(false); // too early

    const w = tick(b.room, T0 + 2500);
    expect(w.state.playback).toMatchObject({ paused: true, at: T0 + 2500 });
    expect(w.state.playback.pos).toBeCloseTo(102.5);
    expect(w.state.waitingFor).toEqual(['a']);
    expect(w.room.aux.autoPaused).toBe(true);
    expect(w.events[0]).toMatchObject({ kind: 'wait', names: ['Asha'] });
    expect(w.state.phase).toBe('playing');

    const r = handle(w.room, 'a', { t: 'buffering', on: false, pct: 100 }, T0 + 6000);
    expect(r.state.waitingFor).toEqual([]);
    expect(r.state.playback.paused).toBe(false);
    expect(r.state.playback.pos).toBeCloseTo(102.5);
    expect(r.state.playback.at).toBe(T0 + 6000 + RESUME_PREROLL_MS);
    expect(r.state.playback.rate).toBe(1);
    expect(r.events.map((e) => e.kind)).toEqual(['resume']);
    expect(r.room.aux.autoPaused).toBe(false);
  });

  it('a short stall never pauses the room', () => {
    let r = handle(playing(), 'a', { t: 'buffering', on: true, pct: 0 }, T0 + 1000);
    r = handle(r.room, 'a', { t: 'buffering', on: false, pct: 0 }, T0 + 1800);
    expect(r.alarmAt).toBe(EXP);
    expect(tick(r.room, T0 + 5000).changed).toBe(false);
  });

  it('waits for every buffering member before resuming', () => {
    let r = handle(playing(), 'a', { t: 'buffering', on: true, pct: 0 }, T0 + 1000);
    r = handle(r.room, 'b', { t: 'buffering', on: true, pct: 0 }, T0 + 2000);
    r = tick(r.room, T0 + 2500);
    expect(r.state.waitingFor.sort()).toEqual(['a', 'b']);
    r = handle(r.room, 'a', { t: 'buffering', on: false, pct: 0 }, T0 + 3000);
    expect(r.state.playback.paused).toBe(true);
    expect(r.events).toEqual([]);
    r = handle(r.room, 'b', { t: 'buffering', on: false, pct: 0 }, T0 + 4000);
    expect(r.state.playback.paused).toBe(false);
    expect(r.events[0]!.kind).toBe('resume');
  });

  it('resumes when the waited-for member leaves', () => {
    let r = handle(playing(), 'a', { t: 'buffering', on: true, pct: 0 }, T0);
    r = tick(r.room, T0 + SYNC.WAIT_AFTER_MS);
    expect(r.state.playback.paused).toBe(true);
    r = leave(r.room, 'a', T0 + 3000);
    expect(r.events.map((e) => e.kind)).toEqual(['leave', 'resume']);
    expect(r.state.playback).toMatchObject({ paused: false, at: T0 + 3000 + RESUME_PREROLL_MS });
    expect(r.state.members.find((m) => m.id === 'a')).toMatchObject({ online: false, name: 'Asha' });
  });

  it('skipWait resumes and does not re-pause for the same stall', () => {
    let r = handle(playing(), 'a', { t: 'buffering', on: true, pct: 0 }, T0);
    r = tick(r.room, T0 + 1500);
    r = handle(r.room, 'b', { t: 'skipWait', memberId: 'a' }, T0 + 2000);
    expect(r.state.waitingFor).toEqual([]);
    expect(r.state.playback.paused).toBe(false);
    expect(r.events[0]!.kind).toBe('resume');
    // still buffering, but skipped: no new wait
    expect(r.alarmAt).toBe(EXP);
    expect(tick(r.room, T0 + 10_000).changed).toBe(false);
    // once they recover and stall again, the room waits again
    r = handle(r.room, 'a', { t: 'buffering', on: false, pct: 0 }, T0 + 11_000);
    r = handle(r.room, 'a', { t: 'buffering', on: true, pct: 0 }, T0 + 12_000);
    expect(tick(r.room, T0 + 13_500).state.waitingFor).toEqual(['a']);
  });

  it('a manual play or pause clears the wait', () => {
    let r = handle(playing(), 'a', { t: 'buffering', on: true, pct: 0 }, T0);
    r = tick(r.room, T0 + 1500);
    const p = handle(r.room, 'h', { t: 'pause', pos: 101.5 }, T0 + 2000);
    expect(p.state.waitingFor).toEqual([]);
    expect(p.room.aux.autoPaused).toBe(false);
    // a manual pause is not undone when the buffering ends
    const off = handle(p.room, 'a', { t: 'buffering', on: false, pct: 0 }, T0 + 3000);
    expect(off.state.playback.paused).toBe(true);
    expect(off.events).toEqual([]);
  });

  it('buffering while paused only counts from when playback starts', () => {
    let r = handle(setup(), 'a', { t: 'buffering', on: true, pct: 0 }, T0);
    expect(r.alarmAt).toBe(EXP);
    r = handle(r.room, 'h', { t: 'play', pos: 0 }, T0 + 60_000);
    expect(r.alarmAt).toBe(T0 + 60_000 + SYNC.WAIT_AFTER_MS);
    expect(tick(r.room, T0 + 60_500).changed).toBe(false);
    expect(tick(r.room, T0 + 61_500).state.waitingFor).toEqual(['a']);
  });
});

describe('join / rejoin / full', () => {
  it('rejoins by member id and keeps one entry', () => {
    let room = leave(setup(), 'a', T0 + 10).room;
    expect(room.state.members.find((m) => m.id === 'a')!.online).toBe(false);
    const r = join(room, { name: 'Asha 2', color: '#123456', memberId: 'a' }, false, T0 + 20, 'new');
    expect(r.you).toBe('a');
    expect(r.state.members).toHaveLength(3);
    expect(r.state.members.find((m) => m.id === 'a')).toMatchObject({ online: true, name: 'Asha 2', color: '#123456' });
    expect(r.events[0]).toMatchObject({ kind: 'join', by: 'a' });
    room = r.room;
    // unknown id → new member
    const n = join(room, { name: 'New', color: 'nope', memberId: 'ghost' }, false, T0 + 30, 'n1');
    expect(n.you).toBe('n1');
    expect(n.state.members.find((m) => m.id === 'n1')).toMatchObject({ role: 'guest', color: '#c9a86a' });
  });

  it('role follows the host header, not the member id', () => {
    const r = join(setup(), { name: 'Sneaky', color: '#000000', memberId: 'h' }, false, T0, 'x');
    expect(r.state.members.find((m) => m.id === 'h')!.role).toBe('guest');
  });

  it('rejects the ninth online member but lets an existing one back in', () => {
    let room = setup();
    for (let i = 3; i < SYNC.MAX_MEMBERS; i++) room = join(room, { name: `G${i}`, color: '#111111' }, false, T0, `g${i}`).room;
    expect(room.state.members.filter((m) => m.online)).toHaveLength(SYNC.MAX_MEMBERS);
    const full = join(room, { name: 'Late', color: '#111111' }, false, T0, 'late');
    expect(errCode(full)).toBe('full');
    expect(full.you).toBeUndefined();
    expect(full.state.members).toHaveLength(SYNC.MAX_MEMBERS);
    // someone already in the room reconnecting is fine
    expect(join(room, { name: 'Asha', color: '#111111', memberId: 'a' }, false, T0, 'zz').you).toBe('a');
    // a seat frees up
    room = leave(room, 'b', T0).room;
    expect(join(room, { name: 'Late', color: '#111111' }, false, T0, 'late').you).toBe('late');
  });

  it('rejects joins after expiry and tick reports it', () => {
    expect(errCode(join(setup(), { name: 'x', color: '' }, false, EXP, 'x'))).toBe('expired');
    expect(tick(setup(), EXP).expired).toBe(true);
    expect(nextAlarm(setup())).toBe(EXP);
  });
});

describe('chat and reactions', () => {
  it('trims chat to 500 chars, stamps the position, ignores empty', () => {
    const room = handle(setup(), 'h', { t: 'play', pos: 60 }, T0).room;
    const r = handle(room, 'a', { t: 'chat', text: '  ' + 'x'.repeat(900) + '  ' }, T0 + 3000, () => 'c1');
    expect(r.chat!.text).toHaveLength(CHAT_MAX);
    expect(r.chat).toMatchObject({ id: 'c1', by: 'a', name: 'Asha', color: '#00ff00', at: T0 + 3000 });
    expect(r.chat!.pos).toBeCloseTo(63);
    expect(r.broadcast).toBe(false);
    expect(handle(room, 'a', { t: 'chat', text: '   \n ' }, T0).chat).toBeUndefined();
  });

  it('allows 5 reactions per second per member', () => {
    let room = setup();
    let sent = 0;
    for (let i = 0; i < 8; i++) {
      const r = handle(room, 'a', { t: 'react', kind: 'laugh' }, T0 + i * 10);
      if (r.reaction) sent++;
      room = r.room;
    }
    expect(sent).toBe(REACT_PER_SEC);
    // another member has their own budget
    expect(handle(room, 'b', { t: 'react', kind: 'fire' }, T0 + 100).reaction).toMatchObject({ by: 'b', kind: 'fire', pos: 0 });
    // and the window slides
    expect(handle(room, 'a', { t: 'react', kind: 'heart' }, T0 + 1100).reaction).toBeTruthy();
  });
});

describe('small stuff', () => {
  it('ready + throttled drift broadcasts', () => {
    let r = handle(setup(), 'a', { t: 'ready', ready: true }, T0);
    expect(r.state.members.find((m) => m.id === 'a')!.ready).toBe(true);
    expect(r.broadcast).toBe(true);
    r = handle(r.room, 'a', { t: 'drift', ms: 35 }, T0 + 5000);
    expect(r.broadcast).toBe(true);
    r = handle(r.room, 'b', { t: 'drift', ms: -20 }, T0 + 6000);
    expect(r.broadcast).toBe(false);
    expect(r.state.members.find((m) => m.id === 'b')!.driftMs).toBe(-20);
    r = handle(r.room, 'b', { t: 'drift', ms: -10 }, T0 + 7000);
    expect(r.broadcast).toBe(true);
  });

  it('swapping the movie resets playback to the lobby', () => {
    const room = handle(setup(), 'h', { t: 'play', pos: 60 }, T0).room;
    const r = setMedia(room, { ...media, fileId: 'f2', title: 'Other' }, T0 + 500);
    expect(r.state.media!.title).toBe('Other');
    expect(r.state.phase).toBe('lobby');
    expect(r.state.playback).toEqual({ paused: true, pos: 0, at: T0 + 500, rate: 1 });
  });

  it('messages from unknown members are rejected', () => {
    expect(errCode(handle(setup(), 'nobody', { t: 'play', pos: 0 }, T0))).toBe('bad');
  });

  it('parseClientMsg rejects junk and accepts the protocol', () => {
    for (const bad of ['', '{', 'null', '[]', '42', '{"t":"nope"}', '{"t":"play"}', '{"t":"play","pos":"1"}', '{"t":"play","pos":-1}',
      '{"t":"seek","pos":null}', '{"t":"react","kind":"poop"}', '{"t":"controls","mode":"all"}', '{"t":"hello"}',
      '{"t":"buffering","on":"yes"}', '{"t":"chat","text":5}', '{"t":"skipWait"}', '{"t":"ping","id":1}']) {
      expect(parseClientMsg(bad), bad).toBeNull();
    }
    expect(parseClientMsg(new ArrayBuffer(4))).toBeNull();
    expect(parseClientMsg('{"t":"hello","name":"A","color":"#fff","memberId":"m"}')).toEqual({ t: 'hello', name: 'A', color: '#fff', memberId: 'm' });
    expect(parseClientMsg('{"t":"ping","id":1,"c":2}')).toEqual({ t: 'ping', id: 1, c: 2 });
    expect(parseClientMsg('{"t":"buffering","on":true}')).toEqual({ t: 'buffering', on: true, pct: 0 });
    expect(parseClientMsg('{"t":"start","extra":1}')).toEqual({ t: 'start' });
  });
});
