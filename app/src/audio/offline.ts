// Rendering without the audio device, for measuring and export. It drives the engine the same
// way the audio thread does, block by block from the same stored pieces.
import { Automator } from '../automation.ts';
import { CHUNK, fillInputs, type Chunk } from './chunks.ts';
import { BLOCK, type Engine } from './engine.ts';
import type { Tail } from './late.ts';
import { pack } from '../motion.ts';
import type { Render } from '../project.ts';

/** Puts each engine at the start of its render, with no tails left over. */
export function configure(engines: Engine[], renders: Render[], channels: number[]): Automator[] {
  return engines.map((engine, e) => {
    const { layout, environment, settings, paths, through, effects, reverb, spaces, master, moves } = renders[e]!;
    const automator = new Automator();
    engine.setReverb(reverb);
    engine.setEnvironment(environment);
    engine.setMaster(master);
    automator.setSpaces(spaces, engine);
    engine.reset();
    engine.setLayout(layout);
    settings.forEach((s, i) => {
      engine.setSource(i, channels[i]!, s);
      engine.setPath(i, pack(paths[i] ?? []), through[i] ?? false);
      engine.setEffects(i, effects[i] ?? []);
      automator.setEffects(i, effects[i] ?? []);
    });
    automator.setSettings(settings);
    automator.setMoves(moves);
    return automator;
  });
}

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
  tails: Tail[] = [],
  /** Asked before each block; a render that must leave room for others returns a wait. */
  breathe?: () => Promise<void> | null,
): Promise<void> {
  const automators = configure(engines, renders, channels);
  for (const tail of tails) tail.restart();
  // Only the pieces in use are held, however long the song is.
  const chunks = new Map<number, Chunk>();
  const find = (index: number) => chunks.get(index) ?? null;
  const fed = engines.map(() => new Int32Array(2 * channels.length));

  for (let position = from; position < to; position += BLOCK) {
    const wait = breathe?.();
    if (wait) await wait;
    if (position < length) {
      let lead = 0;
      for (const engine of engines) {
        for (let i = 0; i < channels.length; i++) lead = Math.max(lead, engine.lead(i), engine.keyAhead(i));
      }
      const first = Math.floor(position / CHUNK);
      const last = Math.floor((Math.min(length, position + BLOCK + lead) - 1) / CHUNK);
      for (let index = first; index <= last; index++) {
        if (chunks.has(index)) continue;
        for (const old of chunks.keys()) if (old < first) chunks.delete(old);
        chunks.set(index, await load(index));
      }
    }
    engines.forEach((engine, e) => {
      automators[e]!.apply(engine, channels, position);
      if (position < length) fillInputs(engine, channels, find, position, length, null, fed[e]!);
      else for (let i = 0; i < channels.length; i++) for (const input of [...engine.inputs[i]!, ...engine.keys[i]!]) input.fill(0);
      engine.setTime(position);
      tails[e]?.before();
      engine.process();
      tails[e]?.after();
    });
    each(position);
  }
}
