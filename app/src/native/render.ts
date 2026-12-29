// A two-channel render by the app's own engine. The page writes the song down as the records
// playback sends (node.ts) and the phone renders them on threads of its own, so the screen and
// the web layer have nothing to do but wait.
import { readRoom } from '../audio/rooms.ts';
import type { FilterSet } from '../audio/filters.ts';
import { TAIL } from '../export/render.ts';
import { bedded, settle, type Surround } from '../export/surround.ts';
import type { Report } from '../export/report.ts';
import { FEEDS } from '../audio/engine.ts';
import { MASTER } from '../effects.ts';
import { pack } from '../motion.ts';
import type { Render, Track } from '../project.ts';
import { onDisk } from '../save/queue.ts';
import { inPieces, stageAudio, toBase64, type Bridge } from './device.ts';
import { Encoder } from './node.ts';

export interface NativeRender {
  /** Loudness in LUFS and the highest true peak in dBTP of what was rendered. */
  result: Promise<{ lufs: number; peak: number; file: File | null }>;
  stop(): void;
}

interface State {
  done: number;
  lufs?: number;
  peak?: number;
  /** Of a first or checking pass: the highest level in each segment (export/limiter.ts). */
  peaks?: number[];
  /** Of a first pass of objects: those heard, with each channel's places as [frame, azimuth, elevation]. */
  heard?: [number, number[][][]][];
  failed?: string;
}

export interface NativeSong {
  projectId: string;
  filters: FilterSet;
  tracks: Track[];
  length: number;
}

const silence = (db: number) => (db <= -199 ? -Infinity : db);

/**
 * One render by the app's engine: the song is sent to a host of its own, `start` sets it going and
 * what it found comes back when it is done.
 */
function job(native: Bridge, song: NativeSong, render: Render, progress: (done: number) => void, start: (handle: number) => void) {
  let handle: number | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  let worker: Worker | undefined;
  let stopped = false;
  const close = () => {
    stopped = true;
    clearInterval(timer);
    worker?.terminate();
    if (handle !== null) native.renderClose!(handle);
    handle = null;
  };

  const work = async (): Promise<State> => {
    await stageAudio(native, song.projectId, song.tracks);
    const rooms = await Promise.all(render.rooms.map((ref) => (ref ? readRoom(song.projectId, ref) : null)));
    if (stopped) throw new Error('cancelled');
    handle = native.renderNew!();
    const send = (records: string) => inPieces(records, (piece, more) => handle !== null && native.renderSend!(handle, piece, more));
    // The lanes are worked out on a thread of their own, as for playback.
    let baking: Promise<void> | null = null;
    const encoder = new Encoder(
      song.filters,
      (bytes) => send(toBase64(bytes)),
      (lanes, done) => {
        baking = new Promise((resolve, reject) => {
          worker = new Worker(new URL('./bake.worker.ts', import.meta.url), { type: 'module' });
          worker.onerror = (e) => reject(new Error(e.message));
          worker.onmessage = (event: MessageEvent<{ records: string }>) => {
            send(event.data.records);
            done();
            resolve();
          };
          worker.postMessage({ ...lanes, id: 1, filters: song.filters });
        });
      },
    );
    encoder.setTracks(song.tracks);
    // Lanes and movements carry on into the tail, and the limiter runs a little behind it.
    encoder.tail = TAIL + 4096;
    encoder.post({ type: 'load', generation: 1, channels: song.tracks.map((t) => t.channels), length: song.length });
    encoder.post({ type: 'master', reverb: render.reverb, master: render.master, spaces: render.spaces });
    encoder.post({ type: 'layout', layout: render.layout });
    encoder.post({ type: 'dither', on: !!render.dither });
    encoder.post({ type: 'environment', space: render.environment });
    rooms.forEach((channels, space) => channels && encoder.post({ type: 'room', space, channels }));
    encoder.post({ type: 'sources', settings: render.settings });
    render.paths.forEach((path, index) => {
      if (path?.length) encoder.post({ type: 'path', index, packed: pack(path), through: render.through[index] ?? false });
    });
    render.effects.forEach((effects, index) => encoder.post({ type: 'effects', index, effects }));
    encoder.post({ type: 'automation', moves: render.moves });
    encoder.settle();
    encoder.post({ type: 'play' });
    await baking;
    worker?.terminate();
    if (handle === null) throw new Error('cancelled');

    start(handle);
    const state = await new Promise<State>((resolve) => {
      timer = setInterval(() => {
        if (handle === null) return;
        const now = JSON.parse(native.renderPoll!(handle)) as State;
        if (now.done < 1) return progress(now.done);
        resolve(now);
      }, 100);
    });
    if (state.failed) throw new Error(state.failed);
    progress(1);
    return state;
  };

  return { result: work().finally(close), stop: close };
}

/** How long the render `name` is, without bringing it into the page. */
function onPhone(native: Bridge, name: string): File {
  const size = native.renderedSize!(name);
  if (!(size > 0)) throw new Error('the render could not be read back');
  return onDisk(name, size);
}

async function written(name: string): Promise<File> {
  const answer = await fetch(`renders/${name}.wav`);
  if (!answer.ok) throw new Error('the render could not be read back');
  return new File([await answer.blob()], `${name}.wav`, { type: 'audio/wav' });
}

/**
 * Renders `render` to the file `name`.wav, or with a `name` of '' measures its loudness for the
 * match, before the whole-mix controls as match/loudness.ts does.
 */
export function nativeRender(native: Bridge, song: NativeSong, render: Render, name: string, progress: (done: number) => void): NativeRender {
  const one = job(native, song, name ? render : { ...render, master: MASTER }, progress, (handle) =>
    native.renderStart!(handle, song.length, name),
  );
  const result = one.result.then(async (state) => ({
    lufs: silence(state.lufs!),
    peak: silence(state.peak!),
    file: name ? await written(name) : null,
  }));
  return { result, stop: one.stop };
}

const enum Pass {
  Look,
  Check,
  Write,
}

/**
 * The file for speakers or the ADM file, as export/surround.ts makes it: a first pass to see what
 * it holds, with the 5.1 version measured beside it, then the pass that writes it.
 */
export function nativeSurround(
  native: Bridge,
  song: NativeSong,
  work: Omit<Surround, 'load' | 'channels' | 'length'>,
  kind: 'speakers' | 'adm',
  progress: (done: number) => void,
): { result: Promise<{ file: File; report: Report }>; stop(): void } {
  const objects = kind === 'adm';
  const channels = song.tracks.map((t) => t.channels);
  const whole = { ...work, channels, length: song.length };
  const bed = objects ? bedded(channels, work.render) : [];
  let jobs: { stop(): void }[] = [];
  let stopped = false;

  const pass = (which: Pass, spec: { sources?: [number, number][]; gain?: number; limiter?: Float64Array; head?: Uint8Array; tail?: Uint8Array }, told: (done: number) => void) => {
    const feed = FEEDS.indexOf(which === Pass.Check ? 'check' : objects ? 'objects' : 'speakers');
    const list = (of: readonly number[], each = 1) => [of.length / each, ...of];
    const numbers = [
      which,
      feed,
      objects ? 10 : work.setup.channels,
      ...list(which === Pass.Check ? [] : bed),
      ...list(which === Pass.Look && objects ? channels : []),
      ...list((spec.sources ?? []).flat(), 2),
      // The limiter's gains in billionths, rounded down so that none lets a peak past.
      ...list([...(spec.limiter ?? [])].map((g) => Math.floor(g * 1e9))),
    ];
    const one = job(native, song, work.render, told, (handle) => {
      const taken = native.renderSurround!(
        handle, song.length, numbers.join(), spec.gain ?? 1,
        toBase64(spec.head ?? new Uint8Array()), toBase64(spec.tail ?? new Uint8Array()), which === Pass.Write ? kind : '',
      );
      if (!taken) throw new Error('the render could not be started');
    });
    jobs.push(one);
    return one.result;
  };

  const make = async () => {
    const [look, check] = await Promise.all([
      pass(Pass.Look, {}, (done) => progress(done / 2)),
      pass(Pass.Check, {}, () => {}),
    ]);
    if (stopped) throw new Error('cancelled');
    const held = {
      peak: look.peak!,
      peaks: look.peaks,
      objects: (look.heard ?? []).map(([source, each]) => ({
        source,
        blocks: each.map((blocks) =>
          blocks.map(([frame, azimuth, elevation, x, y, z]) => ({
            frame: frame!, azimuth: azimuth!, elevation: elevation!,
            ...(x === undefined ? {} : { at: [x, y!, z!] as [number, number, number] }),
          })),
        ),
      })),
    };
    const settled = settle(whole, kind, held, { lufs: silence(check.lufs!), peak: silence(check.peak!), peaks: check.peaks });
    await pass(Pass.Write, settled, (done) => progress((1 + done) / 2));
    return { file: onPhone(native, kind), report: settled.report };
  };

  return {
    result: make(),
    stop: () => {
      stopped = true;
      for (const one of jobs) one.stop();
      jobs = [];
    },
  };
}
