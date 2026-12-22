// Stored audio is handed to the engine in two-second pieces. The audio thread and the
// export worker both fill the engine's inputs through here.
import { BLOCK, type Engine } from './engine.ts';

export const CHUNK = 96000;

/** One piece of every sound: its channels one after the other, each CHUNK long. */
export type Chunk = Float32Array[];

/** Splits an interleaved piece into the planar layout, padding the end of a short sound. */
export function deinterleave(interleaved: Float32Array, channels: number, out: Float32Array): void {
  const frames = interleaved.length / channels;
  out.fill(0);
  for (let c = 0; c < channels; c++) {
    for (let i = 0; i < frames; i++) out[c * CHUNK + i] = interleaved[i * channels + c]!;
  }
}

/**
 * Copies one block from `position` into the engine's inputs, wrapping at `length` when
 * looping and padding with silence otherwise. `find` returns the chunk with that number.
 * Returns false, copying nothing, if a needed chunk has not arrived. Allocates nothing.
 */
export function fillInputs(
  engine: Engine,
  channels: readonly number[],
  find: (index: number) => Chunk | null,
  position: number,
  length: number,
  loop: boolean,
): boolean {
  const first = Math.min(BLOCK, length - position);
  const startIndex = Math.floor(position / CHUNK);
  const a = find(startIndex);
  const b = find(Math.floor((position + first - 1) / CHUNK));
  const wraps = first < BLOCK && loop;
  const c = wraps ? find(0) : null;
  if (!a || !b || (wraps && !c)) return false;

  for (let s = 0; s < channels.length; s++) {
    for (let ch = 0; ch < channels[s]!; ch++) {
      const input = engine.inputs[s]![ch]!;
      for (let i = 0; i < BLOCK; i++) {
        let at = position + i;
        let chunk = at < (startIndex + 1) * CHUNK ? a : b;
        if (at >= length) {
          if (!loop) {
            input[i] = 0;
            continue;
          }
          at %= length;
          chunk = c!;
        }
        input[i] = chunk[s]![ch * CHUNK + (at % CHUNK)]!;
      }
    }
  }
  return true;
}
