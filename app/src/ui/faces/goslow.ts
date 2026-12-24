// Where Go Slow reads the song, step by step, worked out as the engine works it out, for the
// drawn curve.
import { GOSLOW } from '../../effects.ts';

/** How far the engine reads ahead of the song and behind it, in samples (engine/effects/goslow). */
const AHEAD = 96000;
const BEHIND = (1 << 19) - AHEAD - 512;

/**
 * The offset, in samples, between the part of the song heard and the song time, at `u` samples
 * into the pattern. `p` is the plugin's numbers and `samples` the length of a step.
 */
export function pattern(p: readonly number[], samples: number): { length: number; offset: (u: number) => number } {
  const step = p.slice(0, GOSLOW.steps).map(Math.round);
  const swing = p[GOSLOW.swing]!;
  const start = Array.from({ length: GOSLOW.steps + 1 }, (_, k) => Math.floor(k / 2) * 2 * samples + (k % 2 ? swing * 2 * samples : 0));
  const duration = (k: number) => start[k + 1]! - start[k]!;
  const moved = (k: number, t: number) => {
    switch (step[k]) {
      case 1: return 0.5 * t;
      case 2: {
        const fall = ((p[GOSLOW.drop]! / 12) * Math.LN2) / duration(k);
        return (Math.exp(fall * t) - 1) / fall;
      }
      case 3: return -t;
      case 4: return duration(k) + t;
      default: return t;
    }
  };
  const slipped = [0];
  for (let k = 0; k < GOSLOW.steps; k++) slipped.push(slipped[k]! + moved(k, duration(k)) - duration(k));
  return {
    length: start[GOSLOW.steps]!,
    offset: (u) => {
      let k = 0;
      while (k + 1 < GOSLOW.steps && u >= start[k + 1]!) k++;
      const t = u - start[k]!;
      return Math.max(-BEHIND, Math.min(AHEAD, slipped[k]! + moved(k, t) - t));
    },
  };
}
