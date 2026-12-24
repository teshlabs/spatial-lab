// Renders one sound through its inserts, at the rate export uses, so that playback can read the
// result instead of running them.
import { BLOCK, type Engine } from '../audio/engine.ts';
import { effectLanes, type Lane } from '../automation.ts';
import type { Effect } from '../effects.ts';
import type { Wire } from '../patch.ts';

/**
 * `audio` is interleaved and starts where the song does; the result has the same length and
 * stays in step with it.
 */
export function freeze(
  engine: Engine,
  audio: Float32Array,
  channels: number,
  effects: readonly Effect[],
  lanes: readonly Lane[] = [],
  wires: readonly Wire[] = [],
): Float32Array<ArrayBuffer> {
  const frames = audio.length / channels;
  engine.reset();
  engine.setHighQuality(true);
  engine.setSource(0, channels, { azimuth: 0, elevation: 0, distance: 1, width: 0, gain: 1, mode: 'dry', lockLevel: true, room: 1 });
  const moved = effects.map((e) => ({ ...e, p: [...e.p] }));
  const move = effectLanes(lanes, wires, effects);
  move(moved, 0);
  engine.setEffects(0, moved);
  const out = new Float32Array(audio.length);
  const run = (from: number, count: number) => {
    for (let c = 0; c < channels; c++) {
      const input = engine.inputs[0]![c]!;
      for (let i = 0; i < count; i++) input[i] = from + i < frames ? audio[(from + i) * channels + c]! : 0;
    }
    engine.setFeedTime(0, from);
    engine.runInserts(0, count);
  };
  // Fed as playback feeds it: read ahead by as far as the effects make it late, with what that
  // skips run first and dropped. A moved control can change how far that is.
  let fed = 0;
  for (let at = 0; at < frames; at += BLOCK) {
    if (move(moved, at)) engine.setEffects(0, moved);
    const ahead = engine.lead(0);
    for (; fed < ahead; fed += BLOCK) run(at + fed, Math.min(BLOCK, ahead - fed));
    fed = ahead;
    run(at + ahead, BLOCK);
    for (let c = 0; c < channels; c++) {
      const output = engine.inputs[0]![c]!;
      for (let i = 0; i < BLOCK && at + i < frames; i++) out[(at + i) * channels + c] = output[i]!;
    }
  }
  engine.removeSource(0);
  return out;
}

const hex = (bytes: ArrayBuffer) => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');

/** Names a render by what it was made from, so that the same one is made only once. */
export async function freezeKey(audio: ArrayBuffer, channels: number, inserts: string): Promise<string> {
  const settings = new TextEncoder().encode(`freeze 1 ${channels} ${inserts} ${hex(await crypto.subtle.digest('SHA-256', audio))}`);
  return hex(await crypto.subtle.digest('SHA-256', settings)).slice(0, 32);
}
