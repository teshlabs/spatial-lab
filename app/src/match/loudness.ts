// Measures how loud each side of the Stereo | Space switch is, by rendering both with the
// engine that plays them.
import { CHUNK, fillInputs, type Chunk } from '../audio/chunks.ts';
import { BLOCK, RATE, type Engine } from '../audio/engine.ts';
import { pack } from '../motion.ts';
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
): Promise<number[]> {
  const meters = engines.map((e) => e.meter());
  const chunks = new Map<number, Chunk>();
  const find = (index: number) => chunks.get(index) ?? null;
  const order = spread(Math.ceil(length / PIECE));
  let lufs = meters.map(() => -Infinity);

  for (const [n, piece] of order.entries()) {
    const start = piece * PIECE;
    const end = Math.min(length, start + PIECE);
    engines.forEach((engine, e) => {
      const { layout, settings, paths } = renders[e]!;
      engine.reset();
      engine.setLayout(layout);
      settings.forEach((s, i) => {
        engine.setSource(i, channels[i]!, s);
        engine.setPath(i, pack(paths[i] ?? []));
      });
      meters[e]!.restart();
    });
    for (let position = Math.max(0, start - RUN_UP); position < end; position += BLOCK) {
      const first = Math.floor(position / CHUNK);
      const last = Math.floor((Math.min(length, position + BLOCK) - 1) / CHUNK);
      for (let index = first; index <= last; index++) {
        if (chunks.has(index)) continue;
        // Only the pieces in use are held, however long the song is.
        for (const old of chunks.keys()) if (old !== first) chunks.delete(old);
        chunks.set(index, await load(index));
      }
      engines.forEach((engine, e) => {
        fillInputs(engine, channels, find, position, length, false);
        engine.setTime(position);
        engine.process();
        if (position >= start) meters[e]!.add();
      });
    }
    lufs = meters.map((m) => m.lufs());
    report((n + 1) / order.length, lufs);
  }
  return lufs;
}

/** The trim for each side: the louder one comes down to the quieter. */
export function trims(space: number, stereo: number): { space: number; stereo: number } {
  if (!Number.isFinite(space) || !Number.isFinite(stereo)) return { space: 0, stereo: 0 };
  return { space: Math.min(0, stereo - space), stereo: Math.min(0, space - stereo) };
}
