// Shapes that sounds travel round: one path, any number of sounds spaced along it. How far
// along they are comes from the tempo, from how loud they are, or from a finger. Playback,
// export and the drawings all ask here, so they agree.
import { RATE } from './audio/engine.ts';
import type { Point } from './automation.ts';
import { keepClose, valueAt } from './curve.ts';
import type { Control } from './effects.ts';
import { FARTHEST } from './motion.ts';

export const SHAPES = ['circle', 'eight', 'spiral', 'pendulum', 'swarm', 'square', 'rise', 'drawn'] as const;
export type Shape = (typeof SHAPES)[number];
export const SHAPE_NAMES: Record<Shape, string> = {
  circle: 'Circle', eight: 'Figure 8', spiral: 'Spiral', pendulum: 'Pendulum',
  swarm: 'Swarm', square: 'Square', rise: 'Rise', drawn: 'Drawn',
};

export const DRIVERS = ['loudness', 'tempo', 'finger'] as const;
export type Driver = (typeof DRIVERS)[number];

export const BARS = [1, 2, 4, 8] as const;

/** Points of a drawn shape, at most. */
export const MAX_DRAWN = 64;

/** What a lap is timed by until the song has a tempo. */
export const FALLBACK_BPM = 100;

export interface Figure {
  shape: Shape;
  /** Metres from the middle to the edge. */
  size: number;
  /** Metres above ear height of the middle. */
  height: number;
  /** Degrees it leans, the left side up. */
  tilt: number;
  /** Front to back against side to side, 1 for as drawn. */
  stretch: number;
  /** Degrees of a lap from each sound to the next. */
  apart: number;
  /** 0 to 1: how far each strays from the path. */
  wander: number;
  /** A shape drawn by hand, seen from above: ahead and left, -1 to 1. It closes on itself. */
  drawn: [number, number][];
}

export interface Movement extends Figure {
  id: string;
  /** Sound ids, in the order they follow each other. */
  members: string[];
  driver: Driver;
  bars: (typeof BARS)[number];
  /** Laps gone by at each moment a finger led them. */
  finger: Point[];
  /** Seconds of travel at each moment, faster where they are louder, and what it was made from. */
  travel: { from: string; points: Point[] } | null;
}

export const FIGURE_CONTROLS: (Control & { key: 'size' | 'height' | 'tilt' | 'stretch' | 'apart' | 'wander' })[] = [
  { key: 'size', label: 'Size', min: 0.6, max: 3, step: 0.1, initial: 1.5, format: (v) => `${v.toFixed(1)} m` },
  { key: 'height', label: 'Height', min: -1, max: 1.5, step: 0.1, initial: 0, format: (v) => `${v.toFixed(1)} m` },
  { key: 'tilt', label: 'Tilt', min: 0, max: 90, step: 1, initial: 0, format: (v) => `${v}°` },
  { key: 'stretch', label: 'Stretch', min: 0.25, max: 2, step: 0.05, initial: 1, format: (v) => `${Math.round(100 * v)}%` },
  { key: 'apart', label: 'Apart', min: 0, max: 360, step: 1, initial: 120, format: (v) => `${v}°` },
  { key: 'wander', label: 'Wander', min: 0, max: 1, step: 0.01, initial: 0, format: (v) => `${Math.round(100 * v)}%` },
];

export function newMovement(id: string, shape: Shape, members: string[]): Movement {
  return {
    id, shape, members,
    size: 1.5, height: 0, tilt: 0, stretch: 1, apart: Math.round(360 / Math.max(1, members.length)), wander: 0,
    drawn: [], driver: 'tempo', bars: 2, finger: [], travel: null,
  };
}

export const movementOf = (movements: readonly Movement[], sound: string): Movement | undefined =>
  movements.find((m) => m.members.includes(sound));

export const lapSeconds = (bars: number, beats: number, bpm: number | null): number =>
  (bars * beats * 60) / (bpm ?? FALLBACK_BPM);

/** The square's corners, ahead and left: ahead on the right first, then round to the left. */
const CORNERS: readonly (readonly [number, number])[] = [[1, -1], [1, 1], [-1, 1], [-1, -1]];

/** Writes a point of the loop drawn by hand over `out`, which holds how far round by length. */
function alongDrawn(drawn: readonly [number, number][], out: Float64Array) {
  const u = out[0]!;
  const n = drawn.length;
  // Square roots written out: Math.hypot allocates in V8, and this runs on the audio thread.
  let around = 0;
  for (let i = 0; i < n; i++) {
    const a = drawn[i]!;
    const b = drawn[(i + 1) % n]!;
    around += Math.sqrt((b[0] - a[0]) * (b[0] - a[0]) + (b[1] - a[1]) * (b[1] - a[1]));
  }
  let left = u * around;
  for (let i = 0; i < n; i++) {
    const a = drawn[i]!;
    const b = drawn[(i + 1) % n]!;
    const step = Math.sqrt((b[0] - a[0]) * (b[0] - a[0]) + (b[1] - a[1]) * (b[1] - a[1]));
    if (left <= step && step > 0) {
      out[0] = a[0] + ((b[0] - a[0]) * left) / step;
      out[1] = a[1] + ((b[1] - a[1]) * left) / step;
      return;
    }
    left -= step;
  }
  out[0] = drawn[0]![0];
  out[1] = drawn[0]![1];
}

/** Nothing goes nearer the middle of the head than this. */
const CLEAR = 0.5;

/**
 * Where a sound is on a figure, `who` being its place in the line. On the way in `at` holds
 * the laps gone by and the seconds into the song (for wandering); on the way out, ahead, left
 * and up in metres. Numbers go through the array because the audio thread calls this, and V8
 * allocates to pass fractions to a function it has not inlined.
 */
export function placeOn(f: Figure, who: number, at: Float64Array): void {
  const seconds = at[1]!;
  let u = at[0]! + (who * f.apart) / 360;
  u -= Math.floor(u);
  const a = 2 * Math.PI * u;
  const r = f.size;
  let x = 0;
  let y = 0;
  let z = 0;
  switch (f.shape) {
    case 'circle':
      x = r * Math.cos(a);
      y = r * Math.sin(a);
      break;
    case 'eight':
      x = 0.95 * r * Math.sin(2 * a);
      y = r * Math.sin(a);
      z = 0.3 * Math.sin(2 * a);
      break;
    case 'spiral': {
      // Draws in and climbs, then goes back out.
      const q = 0.25 + 0.75 * Math.abs(1 - 2 * u);
      x = r * q * Math.cos(3 * a);
      y = r * q * Math.sin(3 * a);
      z = 1.3 * (1 - q);
      break;
    }
    case 'pendulum': {
      const swing = 1.25 * Math.sin(a);
      x = 0.9;
      y = r * Math.sin(swing);
      z = 0.55 * r * (1 - Math.cos(swing));
      break;
    }
    case 'swarm':
      x = r * Math.cos(3 * a + 1.7 * who);
      y = r * Math.sin(2 * a + 2.1 * who) * Math.cos(a + who);
      z = 0.6 * Math.sin(3 * a + 4 * who);
      break;
    case 'square': {
      const side = Math.floor(4 * u) % 4;
      const t = 4 * u - Math.floor(4 * u);
      const from = CORNERS[side]!;
      const to = CORNERS[(side + 1) % 4]!;
      x = r * (from[0] + (to[0] - from[0]) * t);
      y = r * (from[1] + (to[1] - from[1]) * t);
      break;
    }
    case 'rise':
      x = r * Math.cos(a);
      y = r * Math.sin(a);
      z = -1 + 2.4 * (0.5 - 0.5 * Math.cos(a));
      break;
    case 'drawn':
      if (f.drawn.length < 2) {
        x = r;
        break;
      }
      at[0] = u;
      alongDrawn(f.drawn, at);
      x = r * at[0]!;
      y = r * at[1]!;
      break;
  }
  x *= f.stretch;
  const lean = (f.tilt * Math.PI) / 180;
  const tilted = y * Math.cos(lean) - z * Math.sin(lean);
  z = y * Math.sin(lean) + z * Math.cos(lean) + f.height;
  y = tilted;
  if (f.wander > 0) {
    const w = 0.5 * f.wander;
    x += w * (0.6 * Math.sin(1.7 * seconds + 2 * who) + 0.4 * Math.sin(0.73 * seconds + who));
    y += w * (0.6 * Math.sin(1.31 * seconds + 5 * who) + 0.4 * Math.sin(0.59 * seconds + 3 * who));
    z += 0.5 * w * Math.sin(1.13 * seconds + 7 * who);
  }
  let d = Math.sqrt(x * x + y * y + z * z);
  if (d < CLEAR) {
    // Lifted over the head rather than through it, by more the closer it would come.
    z += 1.5 * (CLEAR - d);
    d = Math.sqrt(x * x + y * y + z * z);
    if (d === 0) z = d = 1;
    x *= CLEAR / d;
    y *= CLEAR / d;
    z *= CLEAR / d;
  } else if (d > FARTHEST) {
    x *= FARTHEST / d;
    y *= FARTHEST / d;
    z *= FARTHEST / d;
  }
  at[0] = x;
  at[1] = y;
  at[2] = z;
}

/** The same, for drawing: `phase` in laps and `seconds` into the song given outright. */
export function placeAt(f: Figure, phase: number, who: number, seconds: number, out: Float64Array): void {
  out[0] = phase;
  out[1] = seconds;
  placeOn(f, who, out);
}

/** What the audio thread needs to move one sound of a movement. */
export interface Travel extends Figure {
  who: number;
  /** Frames a lap takes when the tempo drives it. */
  lap: number;
  /** Otherwise the points that say how far they are, and how many of their units make a lap. */
  points: Point[] | null;
  unit: number;
}

export function travelOf(m: Movement, who: number, beats: number, bpm: number | null): Travel {
  const seconds = lapSeconds(m.bars, beats, bpm);
  const points = m.driver === 'finger' ? m.finger : m.driver === 'loudness' ? (m.travel?.points ?? null) : null;
  return {
    shape: m.shape, size: m.size, height: m.height, tilt: m.tilt, stretch: m.stretch, apart: m.apart,
    wander: m.wander, drawn: m.drawn, who, lap: seconds * RATE, points,
    unit: m.driver === 'loudness' ? seconds : 1,
  };
}

/** Laps gone by at a frame. */
export function phaseAt(t: Pick<Travel, 'lap' | 'points' | 'unit'>, frame: number): number {
  if (!t.points) return frame / t.lap;
  return t.points.length ? valueAt(t.points, frame) / t.unit : 0;
}

/** Where a sound of a movement is at a frame, into `out`. */
export function travelTo(t: Travel, frame: number, out: Float64Array): void {
  out[0] = phaseAt(t, frame);
  out[1] = frame / RATE;
  placeOn(t, t.who, out);
}

/** Below this peak a sound counts as silent: it does not travel. */
const QUIET = 0.02;

/**
 * The seconds of travel that loudness gives: `levels` holds the highest sample in each `step`
 * frames of the song. Sounding at its usual level it travels in real time, faster where louder
 * and not at all in silence.
 */
export function travelFrom(levels: ArrayLike<number>, step: number): Point[] {
  let sum = 0;
  let sounding = 0;
  for (let i = 0; i < levels.length; i++) {
    if (levels[i]! <= QUIET) continue;
    sum += levels[i]!;
    sounding += 1;
  }
  if (!sounding) return [];
  const usual = sum / sounding;
  const out: Point[] = [{ t: 0, v: 0, join: 'line' }];
  let gone = 0;
  for (let i = 0; i < levels.length; i++) {
    if (levels[i]! > QUIET) gone += (levels[i]! / usual) * (step / RATE);
    out.push({ t: (i + 1) * step, v: gone, join: 'line' });
  }
  return keepClose(out, out.map((p) => p.v), 0.03);
}
