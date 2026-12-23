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
 * Copies the block at `position` into the engine's inputs, wrapping at `length` when looping
 * and padding with silence otherwise. A sound whose effects make it late is read that far ahead.
 * `fed` holds how far ahead each sound was last read; zero it when the next block does not
 * follow on from the last. `find` returns the chunk with that number. Returns false, copying
 * nothing, if a needed chunk has not arrived. Allocates nothing.
 */
export function fillInputs(
  engine: Engine,
  channels: readonly number[],
  find: (index: number) => Chunk | null,
  position: number,
  length: number,
  loop: boolean,
  fed: Int32Array,
): boolean {
  let lead = 0;
  for (let s = 0; s < channels.length; s++) lead = Math.max(lead, engine.lead(s));
  if (!arrived(find, position, position + lead + BLOCK, length, loop)) return false;

  for (let s = 0; s < channels.length; s++) {
    const ahead = engine.lead(s);
    // A sound that has just started to be read ahead first runs its effects over what that skips.
    for (let done = fed[s]!; done < ahead; done += BLOCK) {
      const count = Math.min(BLOCK, ahead - done);
      copy(engine.inputs[s]!, channels[s]!, s, find, position + done, count, length, loop);
      engine.runInserts(s, count);
    }
    fed[s] = ahead;
    copy(engine.inputs[s]!, channels[s]!, s, find, position + ahead, BLOCK, length, loop);
  }
  return true;
}

function arrived(find: (index: number) => Chunk | null, from: number, to: number, length: number, loop: boolean) {
  for (let index = Math.floor(from / CHUNK); index * CHUNK < Math.min(to, length); index++) {
    if (!find(index)) return false;
  }
  if (loop) {
    for (let index = 0; index * CHUNK < to - length; index++) if (!find(index)) return false;
  }
  return true;
}

function copy(
  inputs: readonly Float32Array[],
  channels: number,
  sound: number,
  find: (index: number) => Chunk | null,
  from: number,
  count: number,
  length: number,
  loop: boolean,
) {
  for (let ch = 0; ch < channels; ch++) {
    const input = inputs[ch]!;
    let index = -1;
    let data: Float32Array | null = null;
    for (let i = 0; i < count; i++) {
      let at = from + i;
      if (at >= length) {
        if (!loop) {
          input[i] = 0;
          continue;
        }
        at %= length;
      }
      const wanted = (at / CHUNK) | 0;
      if (wanted !== index) {
        index = wanted;
        data = find(index)![sound]!;
      }
      input[i] = data![ch * CHUNK + at - index * CHUNK]!;
    }
  }
}
