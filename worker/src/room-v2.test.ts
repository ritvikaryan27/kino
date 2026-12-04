import { describe, expect, it } from 'vitest';
import { SYNC, targetPos, type GifRef, type Media } from '../../shared/protocol.ts';
import {
  BREAK_PREROLL_MS, BREAK_TOTAL_MS, CHAT_PER_WINDOW, POS_MIN_MS, POS_STALE_MS,
  acceptPos, cleanTags, createRoom, handle, join, leave, nextAlarm, parseClientMsg, positionsSnapshot, setMedia, tick, validGif,
  type PosEntry, type Room,
} from './room-logic';
import { mintAudios, readAudioTracks } from './rooms-api';

const T0 = 1_800_000_000_000;
const MIN = 60_000;
const media: Media = { fileId: 'f1', title: 'Test Movie', durationSec: 6000, videoUrl: '/v/f1?sig=x' };
const EXP = T0 + SYNC.ROOM_TTL_MS;
const gif: GifRef = { id: 'abc', title: 'lol', url: 'https://media2.giphy.com/media/abc/200.mp4', w: 200, h: 150 };

function setup(): Room {
  let room = createRoom('FRIDAY-OWL', media, EXP, T0);
  room = join(room, { name: 'Host', color: '#ff0000' }, true, T0, 'h').room;
  room = join(room, { name: 'Asha', color: '#00ff00' }, false, T0, 'a').room;
  room = join(room, { name: 'Bo', color: '#0000ff' }, false, T0, 'b').room;
  return room;
}
const playing = (at = T0, pos = 100) => handle(setup(), 'h', { t: 'play', pos }, at).room;
const errOf = (r: { reply?: unknown }) => r.reply as { t: string; code?: string; message?: string } | undefined;
const member = (room: Room, id: string) => room.state.members.find((m) => m.id === id)!;

describe('hello extras', () => {
  it('stores avatar + lang, ignores junk, keeps v1 hellos working', () => {
    let room = createRoom('FRIDAY-OWL', media, EXP, T0);
    room = join(room, { name: 'A', color: '#fff', avatar: 'a3', lang: 'hin' }, false, T0, 'a').room;
    expect(member(room, 'a')).toMatchObject({ avatar: 'a3', lang: 'hin' });
    room = join(room, { name: 'B', color: '#fff', avatar: 'way-too-long-avatar' }, false, T0, 'b').room;
    expect(member(room, 'b').avatar).toBeUndefined();
    expect(parseClientMsg('{"t":"hello","name":"A","color":"#fff","avatar":"a1","lang":"eng"}')).toEqual({ t: 'hello', name: 'A', color: '#fff', avatar: 'a1', lang: 'eng' });
    expect(parseClientMsg('{"t":"hello","name":"A","color":"#fff","avatar":"<script>","lang":5}')).toEqual({ t: 'hello', name: 'A', color: '#fff' });
  });
});

describe('GIFs', () => {
  it('validGif accepts giphy hosts only', () => {
    expect(validGif(gif)).toBe(true);
    expect(validGif({ ...gif, url: 'https://giphy.com/x.gif' })).toBe(true);
    for (const bad of [
      { ...gif, url: 'http://media.giphy.com/x.mp4' },
      { ...gif, url: 'https://evil.com/x.mp4' },
      { ...gif, url: 'https://giphy.com.evil.com/x.mp4' },
      { ...gif, url: 'https://evilgiphy.com/x.mp4' },
      { ...gif, url: 'https://user:pw@media.giphy.com/x.mp4' },
      { ...gif, url: 'javascript:alert(1)' },
      { ...gif, w: 0 }, { ...gif, h: 5000 }, { ...gif, w: NaN },
      { ...gif, id: '' }, { ...gif, title: 'x'.repeat(201) }, { ...gif, id: 5 },
      null, 'gif', [],
    ]) expect(validGif(bad), JSON.stringify(bad)).toBe(false);
  });

  it('react: Nightjar ids, legacy kinds and gif are accepted; others rejected', () => {
    expect(parseClientMsg('{"t":"react","kind":"nj_lol"}')).toEqual({ t: 'react', kind: 'nj_lol' });
    expect(parseClientMsg('{"t":"react","kind":"popcorn"}')).toEqual({ t: 'react', kind: 'popcorn' });
    expect(parseClientMsg('{"t":"react","kind":"laugh"}')).toEqual({ t: 'react', kind: 'laugh' });
    expect(parseClientMsg(JSON.stringify({ t: 'react', kind: 'gif', gif: { ...gif, extra: 1 } }))).toEqual({ t: 'react', kind: 'gif', gif });
    expect(parseClientMsg(JSON.stringify({ t: 'react', kind: 'gif', gif: { ...gif, url: 'https://evil.com/a.gif' } }))).toBeNull();
    expect(parseClientMsg(JSON.stringify({ t: 'react', kind: 'gif' }))).toBeNull();
    expect(parseClientMsg('{"t":"react","kind":"poop"}')).toBeNull();

    const r = handle(setup(), 'a', { t: 'react', kind: 'gif', gif }, T0);
    expect(r.reaction).toMatchObject({ by: 'a', kind: 'gif', gif });
    expect(errOf(handle(setup(), 'a', { t: 'react', kind: 'gif', gif: { ...gif, url: 'https://evil.com/a' } }, T0))?.code).toBe('bad');
    expect(errOf(handle(setup(), 'a', { t: 'react', kind: 'nope' }, T0))?.code).toBe('bad');
  });

  it('chatGif makes a chat message with the gif, optional text, rate limited', () => {
    const r = handle(setup(), 'a', { t: 'chatGif', gif, text: '  ha  ' }, T0, () => 'c1');
    expect(r.chat).toMatchObject({ id: 'c1', by: 'a', text: 'ha', gif });
    expect(handle(setup(), 'a', { t: 'chatGif', gif }, T0).chat!.text).toBe('');
    expect(parseClientMsg(JSON.stringify({ t: 'chatGif', gif: { ...gif, url: 'https://tenor.com/x' } }))).toBeNull();
    expect(parseClientMsg(JSON.stringify({ t: 'chatGif', gif, text: 'x'.repeat(501) }))).toBeNull();
    expect(parseClientMsg(JSON.stringify({ t: 'chatGif', gif }))).toEqual({ t: 'chatGif', gif });

    let room = setup();
    let sent = 0;
    for (let i = 0; i < 9; i++) {
      const x = handle(room, 'a', i % 2 ? { t: 'chat', text: 'hi' } : { t: 'chatGif', gif }, T0 + i * 100);
      if (x.chat) sent++;
      room = x.room;
    }
    expect(sent).toBe(CHAT_PER_WINDOW);
    expect(handle(room, 'b', { t: 'chat', text: 'me' }, T0 + 900).chat).toBeTruthy();
    expect(handle(room, 'a', { t: 'chat', text: 'later' }, T0 + 3500).chat).toBeTruthy();
  });
});

describe('3D presence', () => {
  it('pos parse: finite, within ±100', () => {
    expect(parseClientMsg('{"t":"pos","x":1.234,"z":-5,"ry":0.5,"moving":true}')).toEqual({ t: 'pos', x: 1.23, z: -5, ry: 0.5, moving: true });
    expect(parseClientMsg('{"t":"pos","x":101,"z":0,"ry":0,"moving":false}')).toBeNull();
    expect(parseClientMsg('{"t":"pos","x":0,"z":-100.5,"ry":0,"moving":false}')).toBeNull();
    expect(parseClientMsg('{"t":"pos","x":"1","z":0,"ry":0}')).toBeNull();
    expect(parseClientMsg('{"t":"pos","x":0,"z":0,"ry":"a"}')).toBeNull();
  });

  it('pos throttle drops frames inside 80 ms', () => {
    expect(acceptPos(undefined, T0)).toBe(true);
    expect(acceptPos(T0, T0 + POS_MIN_MS - 1)).toBe(false);
    expect(acceptPos(T0, T0 + POS_MIN_MS)).toBe(true);
  });

  it('pos is a no-op for the state machine', () => {
    const room = setup();
    const r = handle(room, 'a', { t: 'pos', x: 1, z: 2, ry: 0, moving: true }, T0);
    expect(r.changed).toBe(false);
    expect(r.broadcast).toBe(false);
    expect(r.state).toEqual(room.state);
  });

  it('positions snapshot: online, fresh, not the joiner', () => {
    let room = setup();
    room = leave(room, 'b', T0).room;
    const now = T0 + 100_000;
    const map = new Map<string, PosEntry>([
      ['h', { x: 1, z: 2, ry: 0, moving: false, at: now - 1000 }],
      ['a', { x: 3, z: 4, ry: 1, moving: true, at: now - POS_STALE_MS - 1 }], // stale
      ['b', { x: 5, z: 6, ry: 0, moving: false, at: now }], // offline
      ['ghost', { x: 0, z: 0, ry: 0, moving: false, at: now }],
    ]);
    expect(positionsSnapshot(map, room.state, now)).toEqual([{ id: 'h', x: 1, z: 2, ry: 0, moving: false }]);
    expect(positionsSnapshot(map, room.state, now, 'h')).toEqual([]);
  });

  it('place: enum, broadcast throttled per member', () => {
    expect(parseClientMsg('{"t":"place","place":"roof"}')).toBeNull();
    let r = handle(setup(), 'a', { t: 'place', place: 'lobby' }, T0 + 1000);
    expect(member(r.room, 'a').place).toBe('lobby');
    expect(r.broadcast).toBe(true);
    r = handle(r.room, 'a', { t: 'place', place: 'hall' }, T0 + 1100);
    expect(r.broadcast).toBe(false);
    expect(member(r.room, 'a').place).toBe('hall');
    expect(handle(r.room, 'b', { t: 'place', place: 'hall' }, T0 + 1100).broadcast).toBe(true);
  });

  it('seat: format, conflict, stand up, rejoin conflict', () => {
    expect(parseClientMsg('{"t":"seat","seat":"F1"}')).toBeNull();
    expect(parseClientMsg('{"t":"seat","seat":"A11"}')).toBeNull();
    expect(parseClientMsg('{"t":"seat","seat":"A0"}')).toBeNull();
    expect(parseClientMsg('{"t":"seat","seat":"E10"}')).toEqual({ t: 'seat', seat: 'E10' });
    expect(parseClientMsg('{"t":"seat","seat":null}')).toEqual({ t: 'seat', seat: null });

    let r = handle(setup(), 'a', { t: 'seat', seat: 'C6' }, T0);
    expect(member(r.room, 'a').seat).toBe('C6');
    expect(r.events[0]).toMatchObject({ kind: 'seat', by: 'a', detail: 'C6' });
    const taken = handle(r.room, 'b', { t: 'seat', seat: 'C6' }, T0);
    expect(errOf(taken)).toMatchObject({ code: 'bad', message: 'Seat taken' });
    expect(taken.changed).toBe(false);
    // a goes offline → seat free for b; a rejoins and loses it
    let room = leave(r.room, 'a', T0 + 1).room;
    r = handle(room, 'b', { t: 'seat', seat: 'C6' }, T0 + 2);
    expect(member(r.room, 'b').seat).toBe('C6');
    room = join(r.room, { name: 'Asha', color: '#00ff00', memberId: 'a' }, false, T0 + 3, 'zz').room;
    expect(member(room, 'a').seat).toBeUndefined();
    // stand up
    r = handle(room, 'b', { t: 'seat', seat: null }, T0 + 4);
    expect(member(r.room, 'b').seat).toBeUndefined();
    expect(r.events[0]).toMatchObject({ kind: 'seat', by: 'b' });
  });

  it('snack / avatar / lang', () => {
    let r = handle(setup(), 'a', { t: 'snack', snack: 'nachos' }, T0);
    expect(member(r.room, 'a').snack).toBe('nachos');
    r = handle(r.room, 'a', { t: 'snack', snack: null }, T0);
    expect(member(r.room, 'a').snack).toBeUndefined();
    expect(parseClientMsg('{"t":"snack","snack":"beer"}')).toBeNull();
    r = handle(r.room, 'a', { t: 'avatar', avatar: 'a7' }, T0);
    expect(member(r.room, 'a').avatar).toBe('a7');
    expect(parseClientMsg('{"t":"avatar","avatar":"123456789"}')).toBeNull();
    r = handle(r.room, 'a', { t: 'lang', lang: 'hin' }, T0);
    expect(member(r.room, 'a').lang).toBe('hin');
    expect(r.events[0]).toMatchObject({ kind: 'lang', by: 'a', detail: 'hin' });
    expect(parseClientMsg('{"t":"lang","lang":""}')).toBeNull();
  });
});

describe('bathroom break', () => {
  it('pauses for everyone, sets the alarm, alarm resumes with a 3 s preroll', () => {
    const room = playing(T0, 100);
    const r = handle(room, 'a', { t: 'break', minutes: 3 }, T0 + 10_000);
    expect(r.state.playback).toMatchObject({ paused: true, pos: 110 });
    expect(r.state.break).toEqual({ by: 'a', name: 'Asha', until: T0 + 10_000 + 3 * MIN });
    expect(r.events[0]).toMatchObject({ kind: 'break', by: 'a', detail: '3' });
    expect(r.alarmAt).toBe(T0 + 10_000 + 3 * MIN);
    expect(r.broadcast).toBe(true);

    const early = tick(r.room, T0 + 60_000);
    expect(early.state.break).toBeTruthy();
    const end = T0 + 10_000 + 3 * MIN;
    const t = tick(r.room, end);
    expect(t.state.break).toBeNull();
    expect(t.state.playback).toEqual({ paused: false, pos: 110, at: end + BREAK_PREROLL_MS, rate: 1 });
    expect(t.events[0]).toMatchObject({ kind: 'breakEnd' });
    expect(targetPos(t.state.playback, end + BREAK_PREROLL_MS + 2000)).toBeCloseTo(112);
    expect(nextAlarm(t.room)).toBe(EXP);
  });

  it('permissions and validation', () => {
    expect(parseClientMsg('{"t":"break","minutes":0}')).toBeNull();
    expect(parseClientMsg('{"t":"break","minutes":11}')).toBeNull();
    expect(parseClientMsg('{"t":"breakExtend","minutes":6}')).toBeNull();
    expect(parseClientMsg('{"t":"break","minutes":5}')).toEqual({ t: 'break', minutes: 5 });
    // nothing playing
    expect(errOf(handle(setup(), 'a', { t: 'break', minutes: 2 }, T0))?.code).toBe('bad');
    // host-only controls
    const hostOnly = handle(playing(), 'h', { t: 'controls', mode: 'host' }, T0).room;
    expect(errOf(handle(hostOnly, 'a', { t: 'break', minutes: 2 }, T0))?.code).toBe('forbidden');
    expect(handle(hostOnly, 'h', { t: 'break', minutes: 2 }, T0).state.break).toBeTruthy();
    // one at a time
    const onBreak = handle(playing(), 'a', { t: 'break', minutes: 2 }, T0).room;
    expect(errOf(handle(onBreak, 'b', { t: 'break', minutes: 2 }, T0))?.code).toBe('bad');
    // only the person on break or the host can extend / end
    expect(errOf(handle(onBreak, 'b', { t: 'breakExtend', minutes: 1 }, T0))?.code).toBe('forbidden');
    expect(errOf(handle(onBreak, 'b', { t: 'breakEnd' }, T0))?.code).toBe('forbidden');
    expect(handle(onBreak, 'h', { t: 'breakEnd' }, T0 + 5).state.break).toBeNull();
  });

  it('extend adds minutes, capped at 20 minutes total', () => {
    let r = handle(playing(), 'a', { t: 'break', minutes: 10 }, T0);
    r = handle(r.room, 'a', { t: 'breakExtend', minutes: 5 }, T0 + 1000);
    expect(r.state.break!.until).toBe(T0 + 15 * MIN);
    expect(r.alarmAt).toBe(T0 + 15 * MIN);
    r = handle(r.room, 'h', { t: 'breakExtend', minutes: 5 }, T0 + 2000);
    expect(r.state.break!.until).toBe(T0 + BREAK_TOTAL_MS);
    const capped = handle(r.room, 'a', { t: 'breakExtend', minutes: 1 }, T0 + 3000);
    expect(errOf(capped)?.code).toBe('bad');
  });

  it('breakEnd by the person on break resumes with preroll; manual play also clears it', () => {
    let r = handle(playing(T0, 100), 'a', { t: 'break', minutes: 5 }, T0 + 2000);
    const e = handle(r.room, 'a', { t: 'breakEnd' }, T0 + 30_000);
    expect(e.state.break).toBeNull();
    expect(e.state.playback).toEqual({ paused: false, pos: 102, at: T0 + 30_000 + BREAK_PREROLL_MS, rate: 1 });
    expect(e.events[0]).toMatchObject({ kind: 'breakEnd', by: 'a' });

    r = handle(r.room, 'b', { t: 'play', pos: 102 }, T0 + 4000);
    expect(r.state.break).toBeNull();
    expect(r.state.playback.paused).toBe(false);
    expect(nextAlarm(r.room)).toBe(EXP);
  });

  it('wait-for-everyone does not fight the break', () => {
    let r = handle(playing(T0, 100), 'a', { t: 'break', minutes: 2 }, T0);
    r = handle(r.room, 'b', { t: 'buffering', on: true, pct: 0 }, T0 + 100);
    r = tick(r.room, T0 + 100 + SYNC.WAIT_AFTER_MS + 10);
    expect(r.state.waitingFor).toEqual([]);
    expect(r.state.break).toBeTruthy();
    r = handle(r.room, 'b', { t: 'buffering', on: false, pct: 0 }, T0 + 5000);
    expect(r.state.playback.paused).toBe(true);
    expect(r.state.break).toBeTruthy();
  });

  it('end and setMedia clear the break', () => {
    const onBreak = handle(playing(), 'a', { t: 'break', minutes: 2 }, T0).room;
    expect(handle(onBreak, 'h', { t: 'end' }, T0 + 1).state.break).toBeNull();
    const m = setMedia(onBreak, { ...media, title: 'Other' }, T0 + 1);
    expect(m.state.break).toBeNull();
    expect(m.events[0]).toMatchObject({ kind: 'media', detail: 'Other' });
  });
});

describe('ratings', () => {
  it('validates stars and tags', () => {
    expect(parseClientMsg('{"t":"rate","stars":4.5,"tags":["funny"]}')).toEqual({ t: 'rate', stars: 4.5, tags: ['funny'] });
    expect(parseClientMsg('{"t":"rate","stars":4.3,"tags":[]}')).toBeNull();
    expect(parseClientMsg('{"t":"rate","stars":0.5,"tags":[]}')).toBeNull();
    expect(parseClientMsg('{"t":"rate","stars":5.5,"tags":[]}')).toBeNull();
    expect(parseClientMsg('{"t":"rate","stars":3,"tags":["a","b","c","d","e","f"]}')).toBeNull();
    expect(parseClientMsg(JSON.stringify({ t: 'rate', stars: 3, tags: ['x'.repeat(25)] }))).toBeNull();
    expect(parseClientMsg('{"t":"rate","stars":3,"tags":[1]}')).toBeNull();
    expect(parseClientMsg('{"t":"rate","stars":3}')).toEqual({ t: 'rate', stars: 3, tags: [] });
    expect(cleanTags([' a ', 'a', '', 'b'])).toEqual(['a', 'b']);
  });

  it('only after the movie started; stored per member', () => {
    expect(errOf(handle(setup(), 'a', { t: 'rate', stars: 4, tags: [] }, T0))?.code).toBe('bad');
    const ended = handle(playing(), 'h', { t: 'end' }, T0 + 1000).room;
    let r = handle(ended, 'a', { t: 'rate', stars: 4.5, tags: ['cried'] }, T0 + 2000);
    expect(r.state.ratings!.a).toEqual({ stars: 4.5, tags: ['cried'], at: T0 + 2000 });
    expect(r.events[0]).toMatchObject({ kind: 'rate', by: 'a', detail: '4.5' });
    r = handle(r.room, 'a', { t: 'rate', stars: 5, tags: [] }, T0 + 3000);
    expect(r.state.ratings!.a!.stars).toBe(5);
    expect(errOf(handle(ended, 'a', { t: 'rate', stars: 6, tags: [] }, T0))?.code).toBe('bad');
  });
});

describe('v1 rooms in storage', () => {
  it('a room stored without the v2 aux/state fields still works', () => {
    const room = playing();
    const old = structuredClone(room) as Room;
    delete old.aux.chatAt; delete old.aux.placeAt; delete old.state.break; delete old.state.ratings;
    expect(handle(old, 'a', { t: 'chat', text: 'hi' }, T0).chat).toBeTruthy();
    expect(handle(old, 'a', { t: 'place', place: 'hall' }, T0).broadcast).toBe(true);
    const b = handle(old, 'a', { t: 'break', minutes: 1 }, T0);
    expect(handle(b.room, 'a', { t: 'breakExtend', minutes: 1 }, T0).state.break!.until).toBe(T0 + 2 * MIN);
    const e = handle(old, 'h', { t: 'end' }, T0).room;
    expect(handle(e, 'a', { t: 'rate', stars: 3, tags: [] }, T0).state.ratings!.a!.stars).toBe(3);
  });
});

describe('audio tracks (rooms-api)', () => {
  it('readAudioTracks validates', () => {
    expect(readAudioTracks(undefined)).toBeUndefined();
    expect(readAudioTracks([{ lang: 'eng', label: 'English', id: 'x1' }])).toEqual([{ lang: 'eng', label: 'English', id: 'x1' }]);
    expect(readAudioTracks([{ lang: 'hin', id: 'x2' }])).toEqual([{ lang: 'hin', label: 'hin', id: 'x2' }]);
    expect(readAudioTracks('eng')).toBeNull();
    expect(readAudioTracks([{ lang: 'eng', label: 'E' }])).toBeNull();
    expect(readAudioTracks([{ lang: 'toolonglang', label: 'E', id: 'x' }])).toBeNull();
    expect(readAudioTracks(Array.from({ length: 9 }, (_, i) => ({ lang: 'l' + i, label: 'L', id: 'i' + i })))).toBeNull();
  });

  it('mintAudios signs each track; default = eng, else first', async () => {
    const sign = async (id: string) => `/v/${id}?sig=s`;
    const a = await mintAudios([{ lang: 'hin', label: 'Hindi', id: 'h1' }, { lang: 'eng', label: 'English', id: 'e1' }], sign);
    expect(a.audios).toEqual([{ lang: 'hin', label: 'Hindi', url: '/v/h1?sig=s' }, { lang: 'eng', label: 'English', url: '/v/e1?sig=s' }]);
    expect(a.defaultUrl).toBe('/v/e1?sig=s');
    const b = await mintAudios([{ lang: 'tam', label: 'Tamil', id: 't1' }, { lang: 'hin', label: 'Hindi', id: 'h1' }], sign);
    expect(b.defaultUrl).toBe('/v/t1?sig=s');
    expect((await mintAudios([], sign)).defaultUrl).toBeUndefined();
  });
});
