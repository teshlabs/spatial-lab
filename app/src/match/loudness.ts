// Measures how loud each side of the Stereo | Space switch is, by rendering both with the
// engine that plays them.
import type { Chunk } from '../audio/chunks.ts';
import { BLOCK, RATE, type Engine } from '../audio/engine.ts';
import { renderBlocks } from '../audio/offline.ts';
import { MASTER } from '../effects.ts';
import type { Render } from '../project.ts';

const PIECE = 10 * RATE;
// Half a second, in whole blocks: long enough for the room and the limiter to settle.
const RUN_UP = 188 * BLOCK;

/** 0 to count - 1, ordered so that the first few already cover the whole range. */
export function spread(count: number): number[] {
  const bits = Math.ceil(Math.log2(count || 1));
  const out: number[] = [];
  for (let i = 0; i < 1 << bits; i++) {
    let reversed = 0;
    for (let b = 0; b < bits; b++) reversed |= ((i >> b) & 1) << (bits - 1 - b);
    if (reversed < count) out.push(reversed);
  }
  return out;
}

// Mixes are compared as they are before the whole-mix controls, which both sides then get.
// Measured after them, the match would turn down whatever Loudness had added.
const unmastered = (r: Render): Render => ({ ...r, master: MASTER });

/**
 * Renders the song once through each engine, ten seconds at a time, and reports the loudness
 * of each after every piece. `engines[i]` plays `renders[i]`.
 */
export async function measure(
  engines: Engine[],
  renders: Render[],
  channels: number[],
  length: number,
  load: (chunk: number) => Promise<Chunk>,
  report: (done: number, lufs: number[]) => void,
  breathe?: () => Promise<void> | null,
): Promise<number[]> {
  const meters = engines.map((e) => e.meter());
  const plain = renders.map(unmastered);
  const order = spread(Math.ceil(length / PIECE));
  let lufs = meters.map(() => -Infinity);

  for (const [n, piece] of order.entries()) {
    const start = piece * PIECE;
    for (const meter of meters) meter.restart();
    await renderBlocks(engines, plain, channels, length, load, Math.max(0, start - RUN_UP), Math.min(length, start + PIECE), (position) => {
      if (position >= start) for (const meter of meters) meter.add();
    }, [], breathe);
    lufs = meters.map((m) => m.lufs());
    report((n + 1) / order.length, lufs);
  }
  return lufs;
}

/** The most the Space mix is raised or lowered to meet the stereo one, in dB. */
const REACH = 12;

/** The trim for each side. The stereo mix is the one the song arrived with, so only Space moves. */
export function trims(space: number, stereo: number): { space: number; stereo: number } {
  if (!Number.isFinite(space) || !Number.isFinite(stereo)) return { space: 0, stereo: 0 };
  return { space: Math.max(-REACH, Math.min(REACH, stereo - space)), stereo: 0 };
}
