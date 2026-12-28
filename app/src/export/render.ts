// Turns the mix into WAV data: the same engine as playback, with the full room, from the first
// frame to half a second past the end.
import type { Chunk } from '../audio/chunks.ts';
import { BLOCK, RATE, type Engine } from '../audio/engine.ts';
import type { Tail } from '../audio/late.ts';
import { renderBlocks } from '../audio/offline.ts';
import { putFrame } from '../audio/wav.ts';
import type { Render } from '../project.ts';
import { waveParts } from './wave.ts';

export const TAIL = RATE / 2;

/**
 * `write(i, bytes)` receives the file for `renders[i]` in order, header first, and must finish
 * with the bytes before returning.
 */
export async function exportWav(
  engines: Engine[],
  renders: Render[],
  channels: number[],
  length: number,
  load: (chunk: number) => Promise<Chunk>,
  write: (file: number, bytes: Uint8Array<ArrayBuffer>) => void,
  progress: (done: number) => void,
  tails: Tail[] = [],
  /** Sees each block as it is made, to measure the file. */
  heard?: () => void,
): Promise<void> {
  const frames = length + TAIL;
  // The limiter looks ahead, so the output runs behind.
  const late = engines.map((e) => e.latency);
  const buffers = engines.map(() => new Uint8Array(RATE * 6));
  const filled = engines.map(() => 0);
  const { head, tail } = waveParts({ channels: 2, frames });
  engines.forEach((_, e) => write(e, head));

  await renderBlocks(engines, renders, channels, length, load, 0, frames + Math.max(...late), (position) => {
    engines.forEach((engine, e) => {
      for (let i = 0; i < BLOCK; i++) {
        const frame = position + i - late[e]!;
        if (frame < 0 || frame >= frames) continue;
        putFrame(buffers[e]!, filled[e]!, engine.left[i]!, engine.right[i]!, renders[e]!.dither ? frame : -1);
        filled[e]! += 6;
        if (filled[e] === buffers[e]!.length) {
          write(e, buffers[e]!);
          filled[e] = 0;
        }
      }
    });
    heard?.();
    if (position % RATE < BLOCK) progress(Math.min(1, position / frames));
  }, tails);
  engines.forEach((_, e) => {
    write(e, buffers[e]!.subarray(0, filled[e]!));
    write(e, tail);
  });
  progress(1);
}
