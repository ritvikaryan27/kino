// Room codes look like FRIDAY-OWL or VELVET-MOTH: one night/cinema word + one night creature (or cinema thing).
export const FIRST = [
  'FRIDAY', 'VELVET', 'MIDNIGHT', 'SILVER', 'NEON', 'LUNAR', 'DUSK', 'AMBER', 'INDIGO', 'MATINEE', 'NOIR', 'STARRY',
  'HUSH', 'EMBER', 'COSMIC', 'GOLDEN', 'SMOKY', 'SATIN', 'CRIMSON', 'LATE', 'MOONLIT', 'SLEEPY', 'ENCORE', 'TWILIGHT',
  'SHADOW', 'COMET', 'DREAMY', 'RETRO', 'HAZY', 'MISTY', 'OPAL', 'CANDLE',
] as const;

export const SECOND = [
  'OWL', 'MOTH', 'FOX', 'BAT', 'LYNX', 'HERON', 'NIGHTJAR', 'WOLF', 'FIREFLY', 'BADGER', 'CIVET', 'GECKO', 'RACCOON',
  'LORIS', 'PANTHER', 'CRICKET', 'HEDGEHOG', 'TOAD', 'KIWI', 'OCELOT', 'MARQUEE', 'REEL', 'POPCORN', 'USHER',
  'TARSIER', 'POSSUM', 'JACKAL', 'OTTER', 'AARDVARK', 'BUSHBABY', 'PROJECTOR', 'TICKET',
] as const;

export const CODE_RE = /^[A-Z]{2,12}-[A-Z]{2,12}$/;

function pick<T>(list: readonly T[]): T {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return list[buf[0]! % list.length]!;
}

export function randomCode(): string {
  return `${pick(FIRST)}-${pick(SECOND)}`;
}
