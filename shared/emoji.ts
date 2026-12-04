// Nightjar's own emoji pack ids (original designs, drawn in web/src/emoji/*).
// The server only accepts reactions whose kind is in REACTION_IDS.

export const NIGHTJAR_EMOJI = [
  'nj_lol', 'nj_scream', 'plot_twist', 'popcorn_spill', 'nj_sob', 'chefs_kiss',
  'side_eye', 'nj_dead', 'no_way', 'fire_scene', 'nj_heart', 'snore',
  'sus', 'clap_clap', 'tea_spill', 'goosebumps', 'nj_cool', 'rewind_that',
  'villain_era', 'ship_it', 'facepalm', 'ticket', 'moon_owl', 'the_end',
] as const;
export type NightjarEmojiId = (typeof NIGHTJAR_EMOJI)[number];

/** animated ones wiggle/bounce in-app */
export const ANIMATED_EMOJI: readonly NightjarEmojiId[] = ['nj_lol', 'nj_scream', 'plot_twist', 'fire_scene', 'nj_heart', 'clap_clap'];

/** legacy v1 reaction kinds, still accepted (old clients) */
export const LEGACY_REACTIONS = ['laugh', 'fire', 'shock', 'heart'] as const;

/** special reaction: popcorn flicked at the screen (from the snack counter) */
export const POPCORN = 'popcorn' as const;

export const REACTION_IDS: readonly string[] = [...NIGHTJAR_EMOJI, ...LEGACY_REACTIONS, POPCORN];

/** :name: tokens in chat text */
export const EMOJI_TOKEN_RE = /:([a-z0-9_]{2,24}):/g;
