// Stored audio is handed to the engine in two-second pieces. The audio thread and the
// export worker both fill the engine's inputs through here.
import { BLOCK, type Engine } from './engine.ts';

export const CHUNK = 96000;

/** One piece of every sound: its channels one after the other, each CHUNK long. */
export type Chunk = Float32Array[];

/** The part of the song that plays round and round, in frames. */
export interface Loop {
  from: number;
  to: number;
  /** Set once playback has jumped back, so that the start of the loop is eased in. */
  wrapped: boolean;
}

/** How long the sound takes to fall and rise again where a loop joins, 2 ms. */
const SEAM = 96;

/**
 * Where playback jumps back from: the end of the loop, or the end of the song when the
 * position is already past the loop or there is none.
 */
export const endOf = (position: number, length: number, loop: Loop | null): number =>
  loop && position < loop.to ? loop.to : length;

/**
 * Copies the block at `position` into the engine's inputs, going round the loop if there is
 * one and padding with silence past the end otherwise. A sound whose effects make it late is
 * read that far ahead. `fed` holds how far ahead each sound was last read; zero it when the
 * next block does not follow on from the last. `find` returns the chunk with that number.
 * Returns false, copying nothing, if a needed chunk has not arrived. Allocates nothing.
 */
export function fillInputs(
  engine: Engine,
  channels: readonly number[],
  find: (index: number) => Chunk | null,
  position: number,
  length: number,
  loop: Loop | null,
  fed: Int32Array,
): boolean {
  let lead = 0;
  for (let s = 0; s < channels.length; s++) lead = Math.max(lead, engine.lead(s), engine.keyAhead(s));
  const end = endOf(position, length, loop);
  if (!arrived(find, position, position + lead + BLOCK, end, loop)) return false;

  for (let s = 0; s < channels.length; s++) {
    const ahead = engine.lead(s);
    // A sound that has just started to be read ahead first runs its effects over what that skips.
    for (let done = fed[s]!; done < ahead; done += BLOCK) {
      const count = Math.min(BLOCK, ahead - done);
      copy(engine.inputs[s]!, channels[s]!, s, find, position + done, count, end, loop);
      engine.setFeedTime(s, position + done);
      engine.runInserts(s, count);
    }
    fed[s] = ahead;
    copy(engine.inputs[s]!, channels[s]!, s, find, position + ahead, BLOCK, end, loop);
    engine.setFeedTime(s, position + ahead);

    // The same for what Give Way listens to, ahead of the song.
    const listened = engine.keyAhead(s);
    const k = channels.length + s;
    if (listened < 0) {
      fed[k] = 0;
      continue;
    }
    for (let done = fed[k]!; done < listened; done += BLOCK) {
      copy(engine.keys[s]!, channels[s]!, s, find, position + done, BLOCK, end, loop);
      engine.pushKey(s);
    }
    fed[k] = listened;
    copy(engine.keys[s]!, channels[s]!, s, find, position + listened, BLOCK, end, loop);
  }
  return true;
}

function arrived(find: (index: number) => Chunk | null, from: number, to: number, end: number, loop: Loop | null) {
  for (let index = Math.floor(from / CHUNK); index * CHUNK < Math.min(to, end); index++) {
    if (!find(index)) return false;
  }
  if (loop && to > end) {
    for (let index = Math.floor(loop.from / CHUNK); index * CHUNK < loop.from + to - end; index++) {
      if (index * CHUNK < loop.to && !find(index)) return false;
    }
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
  end: number,
  loop: Loop | null,
) {
  for (let ch = 0; ch < channels; ch++) {
    const input = inputs[ch]!;
    let index = -1;
    let data: Float32Array | null = null;
    let i = 0;
    // Nearly every block lies within one piece with no join near it, and is copied straight.
    const start = from % CHUNK;
    if (!loop && from + count <= end && start + count <= CHUNK) {
      const piece = find((from / CHUNK) | 0)![sound]!;
      for (let j = ch * CHUNK + start; i < count; i++, j++) input[i] = piece[j]!;
    }
    for (; i < count; i++) {
      let at = from + i;
      let gain = 1;
      if (loop) {
        let again = loop.wrapped;
        let stop = end;
        if (at >= end) {
          at = loop.from + ((at - end) % (loop.to - loop.from));
          again = true;
          stop = loop.to;
        }
        if (again && at >= loop.from && at - loop.from < SEAM) gain = (at - loop.from + 0.5) / SEAM;
        if (stop - at <= SEAM) gain *= (stop - at - 0.5) / SEAM;
      } else if (at >= end) {
        input[i] = 0;
        continue;
      }
      const wanted = (at / CHUNK) | 0;
      if (wanted !== index) {
        index = wanted;
        data = find(index)![sound]!;
      }
      input[i] = gain * data![ch * CHUNK + at - index * CHUNK]!;
    }
  }
}
