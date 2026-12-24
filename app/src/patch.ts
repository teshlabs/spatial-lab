// The patch bay: sources that move by themselves, and cables that add them to controls. Every
// source but the phone's tilt is worked out from the time in the song alone, so that playing
// and export hear the same.
import { RATE } from './audio/engine.ts';

export const SOURCES = ['slow', 'quick', 'follow', 'steps', 'drift', 'tilt', 'macro1', 'macro2', 'macro3', 'macro4'] as const;
export type SourceId = (typeof SOURCES)[number];

export const SHAPES = ['sine', 'triangle', 'square', 'saw'] as const;
export type WaveShape = (typeof SHAPES)[number];

export interface Cable {
  from: SourceId;
  /** The id of a sound or of a space return. */
  target: string;
  /** As a lane names it. */
  control: string;
  /** From -1 to 1 of half the control's travel. */
  amount: number;
}

export interface Patch {
  /** How many beats each wave takes to go round. */
  slow: { beats: number; shape: WaveShape };
  quick: { beats: number; shape: WaveShape };
  /** The sound whose loudness is followed. */
  follow: { sound: string | null };
  /** Sixteen levels from 0 to 1, and the beats each lasts. */
  steps: { beats: number; values: number[] };
  /** How many beats from one random place to the next. */
  drift: { beats: number };
  /** Four knobs of the hand's own, from -1 to 1. */
  macros: number[];
  cables: Cable[];
}

export const MAX_CABLES = 32;

export const emptyPatch = (): Patch => ({
  slow: { beats: 2, shape: 'sine' },
  quick: { beats: 0.25, shape: 'triangle' },
  follow: { sound: null },
  steps: { beats: 0.25, values: [1, 0, 0.5, 0, 0.75, 0, 0.5, 0.25, 1, 0, 0.5, 0, 0.75, 0.25, 0.5, 0] },
  drift: { beats: 4 },
  macros: [0, 0, 0, 0],
  cables: [],
});

/** A source as the audio thread works it out. They are all of one shape, which keeps it quick there. */
export interface Signal {
  kind: 'wave' | 'steps' | 'drift' | 'follow' | 'tilt' | 'still';
  /** How long a wave takes to go round, a step lasts, or lies between two places of the drift. */
  frames: number;
  shape: WaveShape;
  /** The steps, from 0 to 1. */
  values: number[];
  /** How loud the followed sound is every `FOLLOW_HOP` frames, from 0 to 255. */
  levels: Uint8Array;
  value: number;
}

export const FOLLOW_HOP = 512;

const signal = (part: Partial<Signal> & Pick<Signal, 'kind'>): Signal =>
  ({ frames: 1, shape: 'sine', values: [], levels: new Uint8Array(), value: 0, ...part });

export function signalOf(patch: Patch, from: SourceId, bpm: number, followed: Uint8Array | null): Signal {
  const frames = (beats: number) => (beats * 60 * RATE) / bpm;
  if (from === 'slow' || from === 'quick') return signal({ kind: 'wave', frames: frames(patch[from].beats), shape: patch[from].shape });
  if (from === 'steps') return signal({ kind: 'steps', frames: frames(patch.steps.beats), values: patch.steps.values });
  if (from === 'drift') return signal({ kind: 'drift', frames: frames(patch.drift.beats) });
  if (from === 'follow') return followed ? signal({ kind: 'follow', levels: followed }) : signal({ kind: 'still' });
  if (from === 'tilt') return signal({ kind: 'tilt' });
  return signal({ kind: 'still', value: patch.macros[Number(from.slice(5)) - 1] ?? 0 });
}

// The same number for the same place on every machine.
function chance(n: number): number {
  let h = Math.imul(n | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 0x80000000 - 1;
}

/**
 * Puts in `out[0]` where a source is at a frame of the song: -1 to 1, or 0 to 1 for steps and a
 * follower. Through an array, as a number handed back from here would be allocated afresh.
 */
export function signalInto(s: Signal, frame: number, tilt: Float64Array, out: Float64Array): void {
  switch (s.kind) {
    case 'wave': {
      const at = frame / s.frames - Math.floor(frame / s.frames);
      if (s.shape === 'sine') out[0] = Math.sin(2 * Math.PI * at);
      else if (s.shape === 'square') out[0] = at < 0.5 ? 1 : -1;
      else if (s.shape === 'saw') out[0] = 2 * at - 1;
      else out[0] = at < 0.25 ? 4 * at : at < 0.75 ? 2 - 4 * at : 4 * at - 4;
      return;
    }
    case 'steps':
      out[0] = s.values[Math.floor(frame / s.frames) % s.values.length]!;
      return;
    case 'drift': {
      // Catmull and Rom's curve through a random place for each stretch of time.
      const at = frame / s.frames, i = Math.floor(at), t = at - i;
      const a = chance(i - 1), b = chance(i), c = chance(i + 1), d = chance(i + 2);
      const v = b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
      out[0] = v < -1 ? -1 : v > 1 ? 1 : v;
      return;
    }
    case 'follow': {
      const at = frame / FOLLOW_HOP, i = Math.floor(at), last = s.levels.length - 1;
      if (i >= last) out[0] = i > last || last < 0 ? 0 : s.levels[last]! / 255;
      else out[0] = (s.levels[i]! + (at - i) * (s.levels[i + 1]! - s.levels[i]!)) / 255;
      return;
    }
    case 'tilt':
      out[0] = tilt[0]!;
      return;
    case 'still':
      out[0] = s.value;
  }
}

/** A cable as the audio thread needs it. */
export interface Wire {
  control: string;
  amount: number;
  signal: Signal;
}
