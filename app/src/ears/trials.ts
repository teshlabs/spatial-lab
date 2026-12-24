// The head check: every head plays a sound from each of eight directions, in an order that does
// not say which head is which, and is scored by how far the answers were off.
import { HEADS, type HeadName } from '../audio/filters.ts';

/** Degrees anticlockwise from ahead, as the stage counts them. */
export const PLACES = [0, 45, 90, 135, 180, -135, -90, -45] as const;
export const PLACE_NAMES = ['front', 'front left', 'left', 'back left', 'behind', 'back right', 'right', 'front right'];

export const nameOf = (azimuth: number) => PLACE_NAMES[PLACES.indexOf(azimuth as (typeof PLACES)[number])]!;

export interface Trial {
  head: HeadName;
  azimuth: number;
}

export interface Answer extends Trial {
  said: number;
}

export interface Score {
  right: number;
  of: number;
  /** The mean angle between where a sound was and where it was said to be, in degrees. */
  off: number;
  /** Answers that put a sound from the front behind, or the other way about. */
  flips: number;
}

function shuffle<T>(items: T[], random: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}

export const trials = (random: () => number = Math.random): Trial[] =>
  shuffle(HEADS.flatMap((head) => PLACES.map((azimuth) => ({ head, azimuth }))), random);

const between = (a: number, b: number) => Math.abs(((((a - b) % 360) + 540) % 360) - 180);

/** 1 in front of the ears, -1 behind them, 0 to either side. */
const facing = (azimuth: number) => (Math.abs(azimuth) < 90 ? 1 : Math.abs(azimuth) > 90 ? -1 : 0);

export function score(answers: readonly Answer[], head: HeadName): Score {
  const mine = answers.filter((a) => a.head === head);
  const off = mine.reduce((sum, a) => sum + between(a.azimuth, a.said), 0);
  return {
    right: mine.filter((a) => a.azimuth === a.said).length,
    of: mine.length,
    off: mine.length ? off / mine.length : 0,
    flips: mine.filter((a) => facing(a.azimuth) * facing(a.said) < 0).length,
  };
}

/** The head with the smallest mean error, or null while some head has not had all its turns. */
export function best(answers: readonly Answer[]): HeadName | null {
  const scores = HEADS.map((head) => ({ head, ...score(answers, head) }));
  if (scores.some((s) => s.of < PLACES.length)) return null;
  return scores.sort((a, b) => a.off - b.off || b.right - a.right || a.flips - b.flips)[0]!.head;
}
