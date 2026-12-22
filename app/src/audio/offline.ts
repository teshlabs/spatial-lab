// Rendering without the audio device, for measuring and export. It drives the engine the same
// way the audio thread does, block by block from the same stored pieces.
import { CHUNK, fillInputs, type Chunk } from './chunks.ts';
import { BLOCK, type Engine } from './engine.ts';
import { pack } from '../motion.ts';
import type { Render } from '../project.ts';

/**
 * Renders frames `from` to `to` of a song through each engine, `engines[i]` playing
 * `renders[i]`, and calls `each` after every block with its first frame. Frames past the end
 * of the song are silence going in, which lets tails ring out.
 */
export async function renderBlocks(
  engines: Engine[],
  renders: Render[],
  channels: number[],
  length: number,
  load: (chunk: number) => Promise<Chunk>,
  from: number,
  to: number,
  each: (position: number) => void,
): Promise<void> {
  engines.forEach((engine, e) => {
    const { layout, settings, paths } = renders[e]!;
    engine.reset();
    engine.setLayout(layout);
    settings.forEach((s, i) => {
      engine.setSource(i, channels[i]!, s);
      engine.setPath(i, pack(paths[i] ?? []));
    });
  });
  // Only the pieces in use are held, however long the song is.
  const chunks = new Map<number, Chunk>();
  const find = (index: number) => chunks.get(index) ?? null;

  for (let position = from; position < to; position += BLOCK) {
    if (position < length) {
      const first = Math.floor(position / CHUNK);
      const last = Math.floor((Math.min(length, position + BLOCK) - 1) / CHUNK);
      for (let index = first; index <= last; index++) {
        if (chunks.has(index)) continue;
        for (const old of chunks.keys()) if (old !== first) chunks.delete(old);
        chunks.set(index, await load(index));
      }
    }
    engines.forEach((engine) => {
      if (position < length) fillInputs(engine, channels, find, position, length, false);
      else for (let i = 0; i < channels.length; i++) for (const input of engine.inputs[i]!) input.fill(0);
      engine.setTime(position);
      engine.process();
    });
    each(position);
  }
}
