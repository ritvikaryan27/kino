import { describe, expect, it } from 'vitest';
import { pickFilm, plain, short } from './meta';

describe('meta helpers', () => {
  it('picks the film of the right year', () => {
    const hits = [
      { key: 'Casino_Royale_(novel)', title: 'Casino Royale (novel)', description: '1953 novel by Ian Fleming' },
      { key: 'Casino_Royale_(1967_film)', title: 'Casino Royale (1967 film)', description: '1967 James Bond spy parody film' },
      { key: 'Casino_Royale_(2006_film)', title: 'Casino Royale (2006 film)', description: 'James Bond film by Martin Campbell' },
    ];
    expect(pickFilm(hits, 'Casino Royale', 2006)?.key).toBe('Casino_Royale_(2006_film)');
    expect(pickFilm([{ key: 'The_Matrix', title: 'The Matrix', description: '1999 film by the Wachowskis' }, { key: 'x', title: 'The Matrix (franchise)', description: 'American media franchise' }], 'The Matrix', 1999)?.key).toBe('The_Matrix');
    expect(pickFilm([{ key: 'M3GAN', title: 'M3GAN', description: '2022 film' }], 'Soulm8te', 2026)).toBeNull();
  });
  it('matches across dash styles', () => {
    expect(pickFilm([{ key: 'k', title: 'Harry Potter and the Deathly Hallows – Part 1', description: '2010 film by David Yates' }], 'Harry Potter and the Deathly Hallows - Part 1', 2010)?.key).toBe('k');
  });
  it('strips HTML and keeps two sentences', () => {
    expect(plain('<p><b>Show</b> is &amp; was.</p>')).toBe('Show is & was.');
    expect(short('The first sentence is here. The second sentence is here. The third one is dropped.')).toBe('The first sentence is here. The second sentence is here.');
  });
});
