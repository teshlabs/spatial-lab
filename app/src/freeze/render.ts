// Renders one sound through its inserts, at the rate export uses, so that playback can read the
// result instead of running them.
import { BLOCK, type Engine } from '../audio/engine.ts';
import { effectLanes, type Lane } from '../automation.ts';
import type { Effect } from '../effects.ts';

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
): Float32Array<ArrayBuffer> {
  const frames = audio.length / channels;
  engine.reset();
  engine.setHighQuality(true);
  engine.setSource(0, channels, { azimuth: 0, elevation: 0, distance: 1, width: 0, gain: 1, mode: 'dry', lockLevel: true, room: 1 });
  const moved = effects.map((e) => ({ ...e, p: [...e.p] }));
  const move = effectLanes(lanes);
  move(moved, 0);
  engine.setEffects(0, moved);
  const late = engine.lead(0);
  const out = new Float32Array(audio.length);
  for (let at = 0; at < frames + late; at += BLOCK) {
    // Read at the time playback would: this input is heard `late` samples after it goes in.
    if (move(moved, Math.max(0, at - late))) engine.setEffects(0, moved);
    for (let c = 0; c < channels; c++) {
      const input = engine.inputs[0]![c]!;
      for (let i = 0; i < BLOCK; i++) input[i] = at + i < frames ? audio[(at + i) * channels + c]! : 0;
    }
    engine.runInserts(0, BLOCK);
    for (let c = 0; c < channels; c++) {
      const output = engine.inputs[0]![c]!;
      for (let i = 0; i < BLOCK; i++) {
        const frame = at + i - late;
        if (frame >= 0 && frame < frames) out[frame * channels + c] = output[i]!;
      }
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
