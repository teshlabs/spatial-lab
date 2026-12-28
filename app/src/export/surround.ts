// The mix for loudspeakers: a WAV for the song’s speaker setup, or an ADM file whose bed is what belongs to the room
// and whose objects are the sounds. Each is rendered twice, first to see what it holds.
import type { Chunk } from '../audio/chunks.ts';
import { BLOCK, type Engine, type Feed } from '../audio/engine.ts';
import { renderBlocks } from '../audio/offline.ts';
import type { Render } from '../project.ts';
import type { Setup } from '../setups.ts';
import { AMBISONIC_CHANNELS, encoder } from './ambisonics.ts';
import { adm, BED_CHANNELS, MOST_OBJECTS, type AdmObject, type Block } from './adm.ts';
import { TAIL } from './render.ts';
import type { Report } from './report.ts';
import { putSample, waveParts } from './wave.ts';

/** For each channel of an ADM bed, which has the sides before the backs, the engine's 7.1.2 one. */
const AS_BED = [0, 1, 2, 3, 6, 7, 4, 5, 8, 9];
/** A file is turned down as far as this needs, since no limiter stands before it. */
const CEILING = 10 ** (-1 / 20);
/** What an immersive delivery may not exceed, and a little under it for the file to be turned to. */
export const DELIVERY = { lufs: -18, peak: -1 };
const MARGIN = 0.05;
/** How often an object's place is written down. */
const STEP = 2400;

export interface Surround {
  render: Render;
  channels: number[];
  length: number;
  load: (chunk: number) => Promise<Chunk>;
  /** The speaker setup of a file for speakers. */
  setup: Setup;
  /** The names of the sounds, for an ADM file. */
  names: string[];
  song: string;
}

export interface Held {
  peak: number;
  /** The sounds that are heard as objects, with where each channel of each went. */
  objects: { source: number; blocks: Block[][] }[];
}

/**
 * The sounds an ADM file has no room to take as objects, which go into its bed. Those that move
 * are the last to go, since the bed cannot say where a sound is, and then the later ones in the
 * song. A silent sound takes no room.
 */
export function bedded(channels: number[], render: Render, most = MOST_OBJECTS): number[] {
  const all = channels.map((_, i) => i).filter((i) => (render.settings[i]?.gain ?? 0) > 0);
  const chosen = all.filter((i) => render.bed?.[i]);
  const sounding = all.filter((i) => !render.bed?.[i]);
  const moving = (i: number) => (render.paths[i]?.length ? 1 : 0);
  let taken = 0;
  const over = sounding
    .sort((a, b) => moving(b) - moving(a) || a - b)
    .filter((i) => {
      if (taken + channels[i]! > most) return true;
      taken += channels[i]!;
      return false;
    });
  return [...chosen, ...over];
}

async function pass(engine: Engine, job: Surround, feed: Feed, each: (at: number) => void, progress: (done: number) => void, most = MOST_OBJECTS) {
  const frames = job.length + TAIL;
  engine.setFeed(feed);
  if (feed === 'objects') for (const i of bedded(job.channels, job.render, most)) engine.setBedded(i);
  await renderBlocks([engine], [job.render], job.channels, job.length, job.load, 0, frames, (position) => {
    each(position);
    if (position % 48000 < BLOCK) progress(position / frames);
  });
  engine.setFeed('ears');
}

export interface Loudness {
  lufs: number;
  peak: number;
}

/** The loudness and true peak of the song as 5.1, which is what a delivery is measured on. */
export async function measured(engine: Engine, job: Surround, progress: (done: number) => void): Promise<Loudness> {
  const meter = engine.delivery();
  await pass(engine, job, 'check', () => meter.add(true), progress);
  return { lufs: meter.lufs(), peak: meter.peak() };
}

/** Adds where a channel is from `frame` on, when that is somewhere new. */
function note(blocks: Block[], frame: number, where: Float32Array): void {
  const [azimuth, elevation, boxed, x, y, z] = where as unknown as number[];
  const last = blocks.at(-1);
  if (boxed) {
    if (last?.at && Math.max(Math.abs(last.at[0] - x!), Math.abs(last.at[1] - y!), Math.abs(last.at[2] - z!)) < 0.001) return;
    blocks.push({ frame, azimuth: azimuth!, elevation: elevation!, at: [x!, y!, z!] });
    return;
  }
  if (last && !last.at && Math.abs(last.azimuth - azimuth!) < 0.05 && Math.abs(last.elevation - elevation!) < 0.05) return;
  blocks.push({ frame, azimuth: azimuth!, elevation: elevation! });
}

async function look(engine: Engine, job: Surround, objects: boolean, progress: (done: number) => void): Promise<Held> {
  let peak = 0;
  const count = job.names.length;
  const heard = new Array<boolean>(count).fill(false);
  const blocks = Array.from({ length: count }, (_, i) => Array.from({ length: job.channels[i]! }, () => [] as Block[]));
  const loudest = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  await pass(engine, job, objects ? 'objects' : 'speakers', (position) => {
    for (let c = 0; c < (objects ? BED_CHANNELS : job.setup.channels); c++) peak = Math.max(peak, loudest(engine.feed(c)));
    for (let i = 0; objects && i < count; i++) {
      for (let c = 0; c < job.channels[i]!; c++) {
        const level = loudest(engine.object(i, c));
        peak = Math.max(peak, level);
        if (level > 1e-6) heard[i] = true;
        if (position % STEP < BLOCK) {
          note(blocks[i]![c]!, Math.floor(position / STEP) * STEP, engine.objectPlace(i, c));
        }
      }
    }
  }, progress);
  return { peak, objects: blocks.flatMap((b, source) => (heard[source] ? [{ source, blocks: b }] : [])) };
}

/**
 * The ambisonic file: sounds are taken as objects, none to the bed for want of room, and summed.
 * Rendered once to find its peak and once to write it, turned down only if it would clip.
 */
async function ambisonics(
  engine: Engine,
  job: Surround,
  write: (bytes: Uint8Array<ArrayBuffer>) => void,
  progress: (done: number) => void,
  loudness: Promise<Loudness>,
): Promise<Report> {
  const frames = job.length + TAIL;
  // Every sound stays an object, however many there are.
  const run = (each: (mix: Float64Array[], position: number) => void, done: (at: number) => void) => {
    const next = encoder(engine, job.channels);
    return pass(engine, job, 'objects', (position) => each(next(), position), done, Infinity);
  };
  let peak = 0;
  await run((mix) => {
    for (const x of mix) for (const v of x) peak = Math.max(peak, Math.abs(v));
  }, (done) => progress(done / 2));
  const found = await loudness;
  const gain = peak > CEILING ? CEILING / peak : 1;
  const { head, tail } = waveParts({ channels: AMBISONIC_CHANNELS, frames, mask: 0 });
  write(head);
  await run((mix, position) => {
    const count = Math.min(BLOCK, frames - position);
    const bytes = new Uint8Array(count * AMBISONIC_CHANNELS * 3);
    let at = 0;
    for (let i = 0; i < count; i++) for (const x of mix) at = putSample(bytes, at, x[i]! * gain);
    write(bytes);
  }, (done) => progress((1 + done) / 2));
  write(tail);
  progress(1);
  const turned = 20 * Math.log10(gain);
  return { lufs: found.lufs + turned, peak: found.peak + turned, turned, channels: AMBISONIC_CHANNELS };
}

/**
 * Writes the file through `write`, in order, and returns what it came to. An ADM file over the
 * delivery's loudness or true peak is turned down to it; nothing is ever turned up.
 */
export async function exportSurround(
  engine: Engine,
  job: Surround,
  kind: 'speakers' | 'adm' | 'ambisonics',
  write: (bytes: Uint8Array<ArrayBuffer>) => void,
  progress: (done: number) => void,
  /** Measures the song elsewhere while this engine works. Without it, this engine does that first. */
  elsewhere?: () => Promise<Loudness>,
): Promise<Report> {
  const objects = kind === 'adm';
  engine.setHighQuality(true);
  const loudness = elsewhere ? elsewhere() : Promise.resolve(await measured(engine, job, () => {}));
  // Seen to here, so that a failure while the other work is under way is not left unheard.
  loudness.catch(() => {});
  if (kind === 'ambisonics') return ambisonics(engine, job, write, progress, loudness);
  const held = await look(engine, job, objects, (done) => progress(done / 2));
  const { gain, sources, head, tail, report } = settle(job, kind, held, await loudness);
  const { channels } = report;
  const frames = job.length + TAIL;
  write(head);

  const buffer = new Uint8Array(BLOCK * 64 * 3 * Math.max(1, Math.ceil(channels / 4)));
  let filled = 0;
  const flush = () => {
    if (filled) write(buffer.slice(0, filled));
    filled = 0;
  };
  await pass(engine, job, objects ? 'objects' : 'speakers', (position) => {
    const block = sources.map(([source, c]) => (source < 0 ? engine.feed(c) : engine.object(source, c)));
    const count = Math.min(BLOCK, frames - position);
    if (filled + count * channels * 3 > buffer.length) flush();
    for (let i = 0; i < count; i++) for (const x of block) filled = putSample(buffer, filled, x[i]! * gain);
  }, (done) => progress((1 + done) / 2));
  flush();
  write(tail);
  progress(1);
  return report;
}

/**
 * What a first pass through the song settles about the file: the gain it is written at, which
 * channels it holds in order (a source of -1 is the engine's feed), its two ends and its report.
 */
export function settle(job: Pick<Surround, 'render' | 'channels' | 'length' | 'setup' | 'names' | 'song'>, kind: 'speakers' | 'adm', held: Held, found: Loudness) {
  const objects = kind === 'adm';
  let gain = held.peak > CEILING ? CEILING / held.peak : 1;
  if (objects) {
    const over = Math.max(found.lufs - DELIVERY.lufs, found.peak - DELIVERY.peak);
    if (over > -MARGIN) gain = Math.min(gain, 10 ** (-(over + MARGIN) / 20));
  }
  const frames = job.length + TAIL;
  const placed: AdmObject[] = held.objects.map(({ source, blocks }) => ({
    name: job.names[source]!,
    box: job.render.settings[source]?.box,
    // A sound that ends before the first place was written down still has one.
    channels: blocks.map((b) => (b.length ? b : [{ frame: 0, azimuth: 0, elevation: 0 }])),
  }));
  const sources: [number, number][] = [
    ...(objects ? AS_BED : Array.from({ length: job.setup.channels }, (_, c) => c)).map((c): [number, number] => [-1, c]),
    ...held.objects.flatMap(({ source }) => Array.from({ length: job.channels[source]! }, (_, c): [number, number] => [source, c])),
  ];
  const channels = sources.length;
  const meta = objects ? adm(job.song, frames, placed) : null;
  const { head, tail } = waveParts({ channels, frames, ...(meta ?? { mask: job.setup.mask }) });
  const turned = 20 * Math.log10(gain);
  const report: Report = {
    lufs: found.lufs + turned,
    peak: found.peak + turned,
    turned,
    channels,
    ...(objects ? { objects: channels - BED_CHANNELS, bedded: bedded(job.channels, job.render).length } : {}),
  };
  return { gain, sources, head, tail, report };
}
