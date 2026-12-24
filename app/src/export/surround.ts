// The mix for loudspeakers: a WAV for the song’s speaker setup, or an ADM file whose bed is what belongs to the room
// and whose objects are the sounds. Each is rendered twice, first to see what it holds.
import type { Chunk } from '../audio/chunks.ts';
import { BLOCK, type Engine } from '../audio/engine.ts';
import { renderBlocks } from '../audio/offline.ts';
import type { Render } from '../project.ts';
import type { Setup } from '../setups.ts';
import { adm, type AdmObject, type Block } from './adm.ts';
import { TAIL } from './render.ts';
import { putSample, waveParts } from './wave.ts';

/** For each channel of an ADM bed, which BS.2051 counts sides first, the engine's 7.1.4 channel. */
const AS_BED = [0, 1, 2, 3, 6, 7, 4, 5, 8, 9, 10, 11];
/** A file is turned down as far as this needs, since no limiter stands before it. */
const CEILING = 10 ** (-1 / 20);
/** How often an object's place is written down. */
const STEP = 4800;

export interface Surround {
  render: Render;
  channels: number[];
  length: number;
  load: (chunk: number) => Promise<Chunk>;
  /** The speaker setup of the file: 7.1.4 for an ADM bed. */
  setup: Setup;
  /** The names of the sounds, for an ADM file. */
  names: string[];
  song: string;
}

interface Held {
  peak: number;
  /** The sounds that are heard as objects, with where each channel of each went. */
  objects: { source: number; blocks: Block[][] }[];
}

async function pass(engine: Engine, job: Surround, objects: boolean, each: (at: number) => void, progress: (done: number) => void) {
  const frames = job.length + TAIL;
  engine.setFeed(objects ? 'objects' : 'speakers');
  await renderBlocks([engine], [job.render], job.channels, job.length, job.load, 0, frames, (position) => {
    each(position);
    if (position % 48000 < BLOCK) progress(position / frames);
  });
  engine.setFeed('ears');
}

/** Adds where a channel is at `frame`, keeping one block for as long as it stays put. */
function note(blocks: Block[], frame: number, azimuth: number, elevation: number): void {
  const same = (a: Block) => Math.abs(a.azimuth - azimuth) < 0.05 && Math.abs(a.elevation - elevation) < 0.05;
  const last = blocks.at(-1);
  const before = blocks.at(-2);
  // Each block is moved to over its own length, so only a hold can be made longer.
  if (last && same(last) && (!before || same(before))) return;
  blocks.push({ frame, azimuth, elevation });
}

async function look(engine: Engine, job: Surround, objects: boolean, progress: (done: number) => void): Promise<Held> {
  let peak = 0;
  const count = job.names.length;
  const heard = new Array<boolean>(count).fill(false);
  const blocks = Array.from({ length: count }, (_, i) => Array.from({ length: job.channels[i]! }, () => [] as Block[]));
  const loudest = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  await pass(engine, job, objects, (position) => {
    for (let c = 0; c < (objects ? 12 : job.setup.channels); c++) peak = Math.max(peak, loudest(engine.feed(c)));
    for (let i = 0; objects && i < count; i++) {
      for (let c = 0; c < job.channels[i]!; c++) {
        const level = loudest(engine.object(i, c));
        peak = Math.max(peak, level);
        if (level > 1e-6) heard[i] = true;
        // A block's place is the one reached at its end.
        if ((position + BLOCK) % STEP < BLOCK) {
          const [azimuth, elevation] = engine.objectPlace(i, c);
          note(blocks[i]![c]!, Math.floor(position / STEP) * STEP, azimuth!, elevation!);
        }
      }
    }
  }, progress);
  return { peak, objects: blocks.flatMap((b, source) => (heard[source] ? [{ source, blocks: b }] : [])) };
}

/** Writes the file through `write`, in order. Returns the gain it was written with. */
export async function exportSurround(
  engine: Engine,
  job: Surround,
  kind: 'speakers' | 'adm',
  write: (bytes: Uint8Array<ArrayBuffer>) => void,
  progress: (done: number) => void,
): Promise<number> {
  const objects = kind === 'adm';
  engine.setHighQuality(true);
  const held = await look(engine, job, objects, (done) => progress(done / 2));
  const gain = held.peak > CEILING ? CEILING / held.peak : 1;
  const frames = job.length + TAIL;
  const placed: AdmObject[] = held.objects.map(({ source, blocks }) => ({
    name: job.names[source]!,
    // A sound that ends before the first place was written down still has one.
    channels: blocks.map((b) => (b.length ? b : [{ frame: 0, azimuth: 0, elevation: 0 }])),
  }));
  const channels = objects ? 12 + held.objects.reduce((n, o) => n + job.channels[o.source]!, 0) : job.setup.channels;
  const meta = objects ? adm(job.song, frames, placed) : null;
  const { head, tail } = waveParts({ channels, frames, ...(meta ?? { mask: job.setup.mask }) });
  write(head);

  const buffer = new Uint8Array(BLOCK * 64 * 3 * Math.max(1, Math.ceil(channels / 4)));
  let filled = 0;
  const flush = () => {
    if (filled) write(buffer.slice(0, filled));
    filled = 0;
  };
  await pass(engine, job, objects, (position) => {
    const sources = [
      ...(objects ? AS_BED.map((c) => engine.feed(c)) : Array.from({ length: job.setup.channels }, (_, c) => engine.feed(c))),
      ...held.objects.flatMap(({ source }) => Array.from({ length: job.channels[source]! }, (_, c) => engine.object(source, c))),
    ];
    const count = Math.min(BLOCK, frames - position);
    if (filled + count * channels * 3 > buffer.length) flush();
    for (let i = 0; i < count; i++) for (const x of sources) filled = putSample(buffer, filled, x[i]! * gain);
  }, (done) => progress(0.5 + done / 2));
  flush();
  write(tail);
  progress(1);
  return gain;
}
