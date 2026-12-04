import { describe, expect, it } from 'vitest';
import type { Night } from '../../shared/protocol.ts';
import {
  applyRsvp, applyVote, escHtml, leaderOf, listNights, metaTags, nightIcs, parseCreate, rateOk, tallyOf, viewOf,
} from './plan-api';

const NOW = Date.UTC(2026, 11, 7, 10, 0, 0);
const START = Date.UTC(2026, 11, 11, 16, 0, 0); // Fri 9:30 PM IST

function night(over: Partial<Night> = {}): Night {
  return {
    id: 'FRIDAY-OWL',
    title: 'Friday movie night',
    startsAt: START,
    votesCloseAt: START - 90 * 60_000,
    maxVotes: 2,
    candidates: [
      { fileId: 'casino', title: 'Casino Royale', year: 2006, status: 'ready' },
      { fileId: 'matrix', title: 'The Matrix', year: 1999, status: 'ready' },
      { fileId: 'frank', title: 'Frankenstein', year: 2025, status: 'prep' },
    ],
    votes: {},
    rsvps: {},
    host: 'Sid',
    createdAt: NOW,
    ...over,
  };
}

const must = <T>(r: { ok: true; value: T } | { ok: false; error: string }): T => {
  if (!r.ok) throw new Error(r.error);
  return r.value;
};

describe('parseCreate', () => {
  const cands = [
    { fileId: 'a', title: 'A', status: 'ready' },
    { fileId: 'b', title: 'B', year: 2001, status: 'prep' },
  ];
  it('fills defaults', () => {
    const v = must(parseCreate({ startsAt: START, candidates: cands }, NOW));
    expect(v.maxVotes).toBe(2);
    expect(v.votesCloseAt).toBe(START);
    expect(v.title).toBe('Friday movie night');
    expect(v.candidates[1]).toEqual({ fileId: 'b', title: 'B', year: 2001, status: 'prep' });
  });
  it('needs 2–6 unique candidates', () => {
    expect(parseCreate({ startsAt: START, candidates: cands.slice(0, 1) }, NOW).ok).toBe(false);
    expect(parseCreate({ startsAt: START, candidates: Array.from({ length: 7 }, (_, i) => ({ fileId: `f${i}`, title: 'x' })) }, NOW).ok).toBe(false);
    expect(parseCreate({ startsAt: START, candidates: [cands[0], cands[0]] }, NOW).ok).toBe(false);
  });
  it('caps maxVotes at the number of candidates and clamps votesCloseAt to the start', () => {
    const v = must(parseCreate({ startsAt: START, votesCloseAt: START + 1e6, maxVotes: 5, candidates: cands }, NOW));
    expect(v.maxVotes).toBe(2);
    expect(v.votesCloseAt).toBe(START);
    expect(parseCreate({ startsAt: START, maxVotes: 0, candidates: cands }, NOW).ok).toBe(false);
  });
  it('rejects a missing or far-past start', () => {
    expect(parseCreate({ candidates: cands }, NOW).ok).toBe(false);
    expect(parseCreate({ startsAt: NOW - 86400_000, candidates: cands }, NOW).ok).toBe(false);
  });
});

describe('votes', () => {
  it('enforces maxVotes and candidate ids', () => {
    expect(applyVote(night(), 'Rahul', ['casino', 'matrix', 'frank'], NOW)).toEqual({ ok: false, error: 'Pick up to 2' });
    expect(applyVote(night(), 'Rahul', ['nope'], NOW).ok).toBe(false);
    expect(must(applyVote(night(), 'Rahul', ['casino', 'casino'], NOW)).votes).toEqual({ Rahul: ['casino'] });
  });
  it('validates names', () => {
    expect(applyVote(night(), '', ['casino'], NOW).ok).toBe(false);
    expect(applyVote(night(), 'x'.repeat(25), ['casino'], NOW).ok).toBe(false);
    expect(applyVote(night(), 42, ['casino'], NOW).ok).toBe(false);
  });
  it('blocks after votes close', () => {
    const n = night();
    expect(applyVote(n, 'Rahul', ['casino'], n.votesCloseAt)).toEqual({ ok: false, error: 'Voting has closed' });
  });
  it('re-voting replaces (case-insensitive) and an empty list removes', () => {
    let n = must(applyVote(night(), 'Rahul', ['casino'], NOW));
    n = must(applyVote(n, 'rahul', ['matrix'], NOW));
    expect(n.votes).toEqual({ rahul: ['matrix'] });
    n = must(applyVote(n, 'RAHUL', [], NOW));
    expect(n.votes).toEqual({});
  });
});

describe('tally + leader', () => {
  it('counts and picks the most-voted', () => {
    let n = night();
    n = must(applyVote(n, 'Sid', ['casino', 'matrix'], NOW));
    n = must(applyVote(n, 'Rahul', ['matrix'], NOW));
    n = must(applyVote(n, 'Priya', ['frank', 'matrix'], NOW));
    expect(tallyOf(n)).toEqual({ casino: 1, matrix: 3, frank: 1 });
    expect(leaderOf(n)).toBe('matrix');
  });
  it('ties go to the earlier candidate; no votes → first', () => {
    expect(leaderOf(night())).toBe('casino');
    let n = must(applyVote(night(), 'A', ['frank'], NOW));
    expect(leaderOf(n)).toBe('frank');
    n = must(applyVote(n, 'B', ['matrix'], NOW));
    expect(leaderOf(n)).toBe('matrix');
  });
  it('viewOf marks closed', () => {
    const n = night();
    expect(viewOf(n, NOW).closed).toBe(false);
    expect(viewOf(n, n.votesCloseAt + 1).closed).toBe(true);
  });
});

describe('rsvp', () => {
  it('accepts in/maybe/no only', () => {
    expect(must(applyRsvp(night(), 'Zoe', 'maybe')).rsvps).toEqual({ Zoe: 'maybe' });
    expect(applyRsvp(night(), 'Zoe', 'yes').ok).toBe(false);
    expect(applyRsvp(night(), '   ', 'in').ok).toBe(false);
  });
  it('replaces case-insensitively', () => {
    const n = must(applyRsvp(must(applyRsvp(night(), 'Zoe', 'maybe')), 'zoe', 'in'));
    expect(n.rsvps).toEqual({ zoe: 'in' });
  });
});

describe('ics', () => {
  it('is a 3 h VEVENT with the night URL', () => {
    const ics = nightIcs(night({ title: 'Fri; night, yes' }), 'https://nightjar.sidhyarth.com', NOW);
    expect(ics).toContain('BEGIN:VCALENDAR\r\n');
    expect(ics).toContain('DTSTART:20261211T160000Z');
    expect(ics).toContain('DTEND:20261211T190000Z');
    expect(ics).toContain('SUMMARY:Fri\\; night\\, yes');
    expect(ics).toContain('URL:https://nightjar.sidhyarth.com/n/FRIDAY-OWL');
    expect(ics).toContain('UID:FRIDAY-OWL@nightjar');
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    for (const line of ics.split('\r\n')) expect(line.length).toBeLessThanOrEqual(75);
  });
});

describe('meta tags + list + rate limit', () => {
  it('escapes and names the leader', () => {
    let n = night({ title: '<b>"Fri"</b>' });
    n = must(applyVote(n, 'Sid', ['matrix'], NOW));
    const html = metaTags(n, 'https://x.test');
    expect(html).toContain('property="og:title"');
    expect(html).toContain('&lt;b&gt;&quot;Fri&quot;&lt;/b&gt; at Sid&#39;s — vote + join · The Matrix is leading');
    expect(html).toContain('Fri 9:30 PM · vote for the movie and RSVP');
    expect(html).not.toContain('<b>');
    expect(escHtml(`a&<>"'`)).toBe('a&amp;&lt;&gt;&quot;&#39;');
  });
  it('lists upcoming soonest-first then the last 5 past', () => {
    const mk = (id: string, startsAt: number) => night({ id, startsAt });
    const past = Array.from({ length: 7 }, (_, i) => mk(`P${i}`, NOW - (i + 1) * 86400_000));
    const out = listNights([mk('U2', NOW + 2e8), mk('U1', NOW + 1e8), ...past], NOW);
    expect(out.map((n) => n.id)).toEqual(['U1', 'U2', 'P0', 'P1', 'P2', 'P3', 'P4']);
  });
  it('allows 20 writes a minute per ip', () => {
    const m = new Map();
    for (let i = 0; i < 20; i++) expect(rateOk('1.1.1.1', NOW, m)).toBe(true);
    expect(rateOk('1.1.1.1', NOW, m)).toBe(false);
    expect(rateOk('2.2.2.2', NOW, m)).toBe(true);
    expect(rateOk('1.1.1.1', NOW + 60_001, m)).toBe(true);
  });
});
