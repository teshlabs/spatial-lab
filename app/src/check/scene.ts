// The load the check puts on the engine: sounds that never stop moving, most with the room and
// some spread wide, which is the most the engine is asked to do for one sound, with a working set
// of effects.
import type { Engine, SourceSettings } from '../audio/engine.ts';
import { BLOCK, RATE } from '../audio/engine.ts';
import { newEffect, REVERB } from '../effects.ts';

/** The counts the check offers. The smallest is mono; the others are stereo stems. */
export const COUNTS = [32, 64, 100] as const;

export function createScene(engine: Engine, sounds: number) {
  const channels = sounds > COUNTS[0] ? 2 : 1;
  // One second of soft noise, read from a different point by each sound.
  const noise = new Float32Array(RATE);
  let state = 1;
  let low = 0;
  for (let i = 0; i < noise.length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    low += 0.2 * ((state >>> 8) / 8388608 - 1 - low);
    noise[i] = 0.004 * low;
  }
  const settings: SourceSettings[] = Array.from({ length: sounds }, (_, i) => ({
    azimuth: 0, elevation: 0, distance: 1, width: i % 4 === 3 ? 90 : 0, gain: 1, mode: 'room', lockLevel: false, room: 1,
  }));
  // A full set of effects on eight of them, delay on four, and reverb on all.
  engine.setReverb(REVERB);
  for (let i = 0; i < sounds; i++) {
    const effects = i % 4 === 0 ? (['eq', 'cut', 'compressor', 'saturator'] as const).map(newEffect) : [];
    if (i % 8 === 0) effects.push(newEffect('delay'));
    effects.push(newEffect('reverb'));
    engine.setEffects(i, effects);
  }
  let block = 0;

  /** Moves every sound and fills its input. Allocates nothing. */
  return function step() {
    const t = (block * BLOCK) / RATE;
    for (let s = 0; s < sounds; s++) {
      const p = settings[s]!;
      p.azimuth = ((t * (20 + 7 * s) + s * 23) % 360) - 180;
      p.elevation = 45 * Math.sin(t * 0.3 + s);
      p.distance = 3.5 + 3 * Math.sin(t * 0.21 + s * 2);
      engine.setSource(s, channels, p);
      for (let ch = 0; ch < channels; ch++) {
        const input = engine.inputs[s]![ch]!;
        const from = (block * BLOCK + s * 2999 + ch * 977) % (RATE - BLOCK);
        for (let i = 0; i < BLOCK; i++) input[i] = noise[from + i]!;
      }
    }
    block++;
  };
}
