// The mix for loudspeakers: a WAV for the song’s speaker setup, or an ADM file whose bed is what belongs to the room
// and whose objects are the sounds. Each is rendered twice, first to see what it holds.
import { DELIVERY_SETTINGS, timecodeSamples } from '../delivery.ts';
import { writeDbmd } from './dbmd.ts';
import type { Chunk } from '../audio/chunks.ts';
import { BLOCK, type Engine, type Feed } from '../audio/engine.ts';
import { renderBlocks } from '../audio/offline.ts';
import type { Render } from '../project.ts';
import type { Setup } from '../setups.ts';
import { AMBISONIC_CHANNELS, encoder } from './ambisonics.ts';
import { DELIVERY } from './delivery-check.ts';
import { envelope, gainAt, SEGMENT } from './limiter.ts';
import { adm, BED_CHANNELS, MOST_OBJECTS, type AdmObject, type Block } from './adm.ts';
import { TAIL } from './render.ts';
import type { Report } from './report.ts';
import { dither } from './dither.ts';
import { putSample, waveParts } from './wave.ts';

/** For each channel of an ADM bed, which has the sides before the backs, the engine's 7.1.2 one. */
const AS_BED = [0, 1, 2, 3, 6, 7, 4, 5, 8, 9];
/** A speaker file is turned down as far as this needs, since no limiter stands before it. */
const CEILING = 10 ** (-1 / 20);
/** How far under a delivery's limits a file over them is turned. */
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
  /** The most channels that stay objects, where a format holds fewer than ADM. */
  most?: number;
  /** The file keeps the mix's level: only the limiter's ceiling applies. */
  keepLevel?: boolean;
}

export interface Held {
  peak: number;
  /** For an ADM file, the highest sample of any channel in each segment (limiter.ts). */
  peaks?: number[];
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

async function pass(engine: Engine, job: Surround, feed: Feed, each: (at: number) => void, progress: (done: number) => void, most = job.most ?? MOST_OBJECTS) {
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
  /** The true peak of the 5.1 version in each segment. */
  peaks?: number[];
  /** The highest sample of the low channel. */
  lfe?: number;
}

/** The loudness and true peak of the song as 5.1, which is what a delivery is measured on. */
export async function measured(engine: Engine, job: Surround, progress: (done: number) => void): Promise<Loudness> {
  const meter = engine.delivery();
  const peaks: number[] = [];
  let lfe = 0;
  await pass(engine, job, 'check', (position) => {
    for (const v of engine.feed(3)) lfe = Math.max(lfe, Math.abs(v));
    meter.add(true);
    const k = Math.floor(position / SEGMENT);
    peaks[k] = Math.max(peaks[k] ?? 0, meter.takePeak());
  }, progress);
  return { lufs: meter.lufs(), peak: meter.peak(), peaks, lfe };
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
  const peaks: number[] = [];
  const count = job.names.length;
  const heard = new Array<boolean>(count).fill(false);
  const blocks = Array.from({ length: count }, (_, i) => Array.from({ length: job.channels[i]! }, () => [] as Block[]));
  const loudest = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  await pass(engine, job, objects ? 'objects' : 'speakers', (position) => {
    let most = 0;
    for (let c = 0; c < (objects ? BED_CHANNELS : job.setup.channels); c++) most = Math.max(most, loudest(engine.feed(c)));
    for (let i = 0; objects && i < count; i++) {
      for (let c = 0; c < job.channels[i]!; c++) {
        const level = loudest(engine.object(i, c));
        most = Math.max(most, level);
        if (level > 1e-6) heard[i] = true;
        if (position % STEP < BLOCK) {
          note(blocks[i]![c]!, Math.floor(position / STEP) * STEP, engine.objectPlace(i, c));
        }
      }
    }
    peak = Math.max(peak, most);
    const k = Math.floor(position / SEGMENT);
    if (objects) peaks[k] = Math.max(peaks[k] ?? 0, most);
  }, progress);
  return { peak, peaks, objects: blocks.flatMap((b, source) => (heard[source] ? [{ source, blocks: b }] : [])) };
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
    for (let i = 0; i < count; i++) {
      for (const [c, x] of mix.entries()) at = putSample(bytes, at, x[i]! * gain, job.render.dither ? dither(position + i, c) : 0);
    }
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
/** What IamfObjects takes of the mix. */
export interface ObjectSink {
  push(bed: Float32Array[], objects: Float32Array[], count: number, gain: (i: number) => number, noise?: (i: number, channel: number) => number): void;
  finish(): void;
}

export async function exportSurround(
  engine: Engine,
  job: Surround,
  kind: 'speakers' | 'adm' | 'ambisonics',
  write: (bytes: Uint8Array<ArrayBuffer>) => void,
  progress: (done: number) => void,
  /** Measures the song elsewhere while this engine works. Without it, this engine does that first. */
  elsewhere?: () => Promise<Loudness>,
  /** Takes an ADM mix in place of the WAV, for another format of objects. */
  instead?: (held: Held) => ObjectSink,
): Promise<Report> {
  const objects = kind === 'adm';
  engine.setHighQuality(true);
  const loudness = elsewhere ? elsewhere() : Promise.resolve(await measured(engine, job, () => {}));
  // Seen to here, so that a failure while the other work is under way is not left unheard.
  loudness.catch(() => {});
  if (kind === 'ambisonics') return ambisonics(engine, job, write, progress, loudness);
  const held = await look(engine, job, objects, (done) => progress(done / 2));
  const { gain, limiter, sources, head, tail, report } = settle(job, kind, held, await loudness);
  const { channels } = report;
  const frames = job.length + TAIL;
  if (instead) {
    const sink = instead(held);
    await pass(engine, job, 'objects', (position) => {
      const count = Math.min(BLOCK, frames - position);
      sink.push(
        Array.from({ length: BED_CHANNELS }, (_, c) => engine.feed(c)),
        sources.filter(([source]) => source >= 0).map(([source, c]) => engine.object(source, c)),
        count,
        (i) => (limiter ? gain * gainAt(limiter, position + i) : gain),
        job.render.dither ? (i, c) => dither(position + i, c) : undefined,
      );
    }, (done) => progress((1 + done) / 2));
    sink.finish();
    progress(1);
    return report;
  }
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
    for (let i = 0; i < count; i++) {
      const g = limiter ? gain * gainAt(limiter, position + i) : gain;
      for (const [c, x] of block.entries()) {
        filled = putSample(buffer, filled, x[i]! * g, job.render.dither ? dither(position + i, c) : 0);
      }
    }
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
export function settle(job: Pick<Surround, 'render' | 'channels' | 'length' | 'setup' | 'names' | 'song' | 'keepLevel'>, kind: 'speakers' | 'adm', held: Held, found: Loudness) {
  const objects = kind === 'adm';
  // An ADM file is turned down only for loudness; its peaks are held by the linked limiter.
  let gain = !objects && held.peak > CEILING ? CEILING / held.peak : 1;
  if (objects && !job.keepLevel) {
    // The level set for delivery, and further down if the file would still be too loud.
    const level = Math.min(0, job.render.delivery?.level ?? 0);
    const over = found.lufs + level - DELIVERY.lufs;
    gain = 10 ** ((level - (over > -MARGIN ? over + MARGIN : 0)) / 20);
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
  // The bed is heard at Mid, the low channel as it is.
  const told = job.render.delivery ?? DELIVERY_SETTINGS;
  const dbmd = meta && writeDbmd({ ...told, channels: sources.map(([source, c]) => (source < 0 ? (c === AS_BED[3] ? 'off' : 'mid') : (job.render.headphones?.[source] ?? 'mid'))) });
  const start = timecodeSamples(told.start, told.frameRate) ?? 0;
  const { head, tail } = waveParts({ channels, frames, ...(meta ? { ...meta, dbmd: dbmd!, timeReference: start } : { mask: job.setup.mask }) });
  const turned = 20 * Math.log10(gain);
  let peak = found.peak + turned;
  let limiter: Float64Array | undefined;
  let limited = 0;
  if (objects) {
    // The meter's peak filter runs a little behind, so a segment also answers for the next one's.
    const fold = found.peaks ?? [];
    const peaks = Array.from({ length: Math.ceil(frames / SEGMENT) }, (_, k) => gain * Math.max(held.peaks?.[k] ?? 0, fold[k] ?? 0, fold[k + 1] ?? 0));
    const gains = envelope(peaks, 10 ** ((DELIVERY.peak - MARGIN) / 20));
    const least = gains.reduce((m, g) => Math.min(m, g), 1);
    if (least < 1) {
      limiter = gains;
      limited = -20 * Math.log10(least);
      // What the file's 5.1 version can reach at most: each segment's peak through its gain.
      const most = fold.reduce((m, v, k) => Math.max(m, v * Math.max(gains[k] ?? 1, gains[k + 1] ?? 1)), 0);
      peak = Math.min(peak, 20 * Math.log10(gain * most));
    }
  }
  const report: Report = {
    lufs: found.lufs + turned,
    peak,
    turned,
    ...(limited ? { limited } : {}),
    channels,
    ...(objects ? { objects: channels - BED_CHANNELS, bedded: bedded(job.channels, job.render).length } : {}),
  };
  return { gain, limiter, sources, head, tail, report };
}

export { DELIVERY };
