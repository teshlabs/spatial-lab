// A two-channel render by the app's own engine. The page writes the song down as the records
// playback sends (node.ts) and the phone renders them on threads of its own, so the screen and
// the web layer have nothing to do but wait.
import { readRoom } from '../audio/rooms.ts';
import type { FilterSet } from '../audio/filters.ts';
import { TAIL } from '../export/render.ts';
import { MASTER } from '../effects.ts';
import { pack } from '../motion.ts';
import type { Render, Track } from '../project.ts';
import { stageAudio, toBase64, type Bridge } from './device.ts';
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
 * Renders `render` to the file `name`.wav, or with a `name` of '' measures its loudness for the
 * match, before the whole-mix controls as match/loudness.ts does.
 */
export function nativeRender(native: Bridge, song: NativeSong, render: Render, name: string, progress: (done: number) => void): NativeRender {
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

  const work = async () => {
    await stageAudio(native, song.projectId, song.tracks);
    const rooms = await Promise.all(render.rooms.map((ref) => (ref ? readRoom(song.projectId, ref) : null)));
    if (stopped) throw new Error('cancelled');
    handle = native.renderNew!();
    const send = (records: string) => handle !== null && native.renderSend!(handle, records);
    // The lanes are worked out on a thread of their own, as for playback.
    let baked = () => {};
    let baking: Promise<void> | null = null;
    const encoder = new Encoder(
      song.filters,
      (bytes) => send(toBase64(bytes)),
      (job, done) => {
        baking = new Promise((resolve, reject) => {
          worker = new Worker(new URL('./bake.worker.ts', import.meta.url), { type: 'module' });
          worker.onerror = (e) => reject(new Error(e.message));
          worker.onmessage = (event: MessageEvent<{ records: string }>) => {
            send(event.data.records);
            done();
            resolve();
          };
          worker.postMessage({ ...job, id: 1, filters: song.filters });
        });
        baked = () => worker?.terminate();
      },
    );
    encoder.setTracks(song.tracks);
    // Lanes and movements carry on into the tail, and the limiter runs a little behind it.
    encoder.tail = TAIL + 4096;
    encoder.post({ type: 'load', generation: 1, channels: song.tracks.map((t) => t.channels), length: song.length });
    encoder.post({ type: 'master', reverb: render.reverb, master: name ? render.master : MASTER, spaces: render.spaces });
    encoder.post({ type: 'layout', layout: render.layout });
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
    baked();
    if (handle === null) throw new Error('cancelled');

    native.renderStart!(handle, song.length, name);
    const state = await new Promise<State>((resolve) => {
      timer = setInterval(() => {
        if (handle === null) return;
        const now = JSON.parse(native.renderPoll!(handle)) as State;
        if (now.done < 1) return progress(now.done);
        resolve(now);
      }, 100);
    });
    if (state.failed) throw new Error(state.failed);
    let file: File | null = null;
    if (name) {
      const answer = await fetch(`renders/${name}.wav`);
      if (!answer.ok) throw new Error('the render could not be read back');
      file = new File([await answer.blob()], `${name}.wav`, { type: 'audio/wav' });
    }
    progress(1);
    return { lufs: silence(state.lufs!), peak: silence(state.peak!), file };
  };

  return { result: work().finally(close), stop: close };
}
