// Ready-made moves for a sound, from a moment in the song over a length of time: the pans a mix
// engineer draws most, and level rides to go with them. Each is an ordinary recorded movement or
// lane, so it can be dragged, smoothed, stretched and undone like one made by hand.
import type { Point } from './automation.ts';
import { valueAt } from './curve.ts';
import { fromXyz, toXyz, type MotionPoint, type Spot } from './motion.ts';

export const MOVES = [
  ['front-back', 'Front to back'],
  ['back-front', 'Back to front'],
  ['left-right', 'Left to right'],
  ['right-left', 'Right to left'],
  ['diagonal-right', 'Diagonal ↘'],
  ['diagonal-left', 'Diagonal ↙'],
  ['circle', 'Circle'],
  ['spiral', 'Spiral up'],
  ['rise', 'Rise overhead'],
  ['approach', 'Come closer'],
] as const;
export type Move = (typeof MOVES)[number][0];

/** Degrees at the start and end of the straight moves, anticlockwise from ahead. */
const ACROSS: Partial<Record<Move, [number, number]>> = {
  'front-back': [0, 180],
  'back-front': [180, 0],
  'left-right': [90, -90],
  'right-left': [-90, 90],
  'diagonal-right': [45, -135],
  'diagonal-left': [-45, 135],
};

/** Close enough to the head to be beside the ear, and as far as a move comes from. */
const CLOSE = 0.8;
const AWAY = 6;

/**
 * The path of a move that starts `from` seconds into the song and lasts `length`, for a sound
 * now at `spot`. It keeps what the move does not name: the distance, and the height.
 */
export function movePath(move: Move, spot: Spot, from: number, length: number): MotionPoint[] {
  const at = (share: number, change: Partial<Spot>): MotionPoint => {
    const [x, y, z] = toXyz({ ...spot, ...change });
    return { t: from + share * length, x, y, z };
  };
  const steps = (count: number, place: (share: number) => Partial<Spot>) =>
    Array.from({ length: count + 1 }, (_, i) => at(i / count, place(i / count)));

  const across = ACROSS[move];
  if (across) return [at(0, { azimuth: across[0] }), at(1, { azimuth: across[1] })];
  // Clockwise from where it is, as a hand on a panner usually goes.
  if (move === 'circle') return steps(16, (u) => ({ azimuth: spot.azimuth - 360 * u }));
  if (move === 'spiral') return steps(32, (u) => ({ azimuth: spot.azimuth - 720 * u, elevation: spot.elevation + (70 - spot.elevation) * u }));
  if (move === 'rise') return steps(8, (u) => ({ elevation: spot.elevation + (90 - spot.elevation) * u }));
  return steps(8, (u) => ({ distance: AWAY + (CLOSE - AWAY) * u }));
}

/** Where a move leaves the sound standing when the song is rewound to before it. */
export const startOf = (path: readonly MotionPoint[]): Spot => fromXyz(path[0]!.x, path[0]!.y, path[0]!.z);

/**
 * A level lane with a ride from `a` to `b` dB written from frame `from` to `to`. Before the ride
 * the lane says what it did, or the sound's own level; after it the ride's end holds.
 */
export function ride(lane: readonly Point[], level: number, a: number, b: number, from: number, to: number): Point[] {
  const out = lane.filter((p) => p.t < from - 1);
  if (from >= 1) out.push({ t: from - 1, v: lane.length ? valueAt(lane, from - 1) : level, join: 'step' });
  out.push({ t: from, v: a, join: 'line' }, { t: to, v: b, join: 'line' });
  out.push(...lane.filter((p) => p.t > to));
  return out;
}
