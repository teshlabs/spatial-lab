// Renders the binaural and stereo files off the main thread, into private storage.
import { Engine, RATE } from '../audio/engine.ts';
import type { FilterSet } from '../audio/filters.ts';
import { inStep } from '../audio/late.ts';
import { loadRooms } from '../audio/rooms.ts';
import { storedChunks } from '../audio/stored.ts';
import { measure, trims } from '../match/loudness.ts';
import { dbToGain, type Render, type Track } from '../project.ts';
import { exportHandle } from '../storage/opfs.ts';
import { exportWav } from './render.ts';

export const FILES = ['binaural', 'stereo'] as const;

export interface ExportRequest {
  projectId: string;
  wasm: ArrayBuffer;
  filters: FilterSet;
  tracks: Track[];
  length: number;
  space: Render;
  stereo: Render;
  /** The loudness match, or null to measure it first. */
  trim: { space: number; stereo: number } | null;
}

export type ExportReply =
  | { type: 'progress'; done: number }
  | { type: 'done'; trim: { space: number; stereo: number } }
  | { type: 'failed'; reason: string };

const reply = (message: ExportReply) => self.postMessage(message);

const trimmed = (r: Render, db: number): Render => ({
  ...r,
  settings: r.settings.map((s) => ({ ...s, gain: s.gain * dbToGain(db) })),
});

self.onmessage = async (event: MessageEvent<ExportRequest>) => {
  const { projectId, wasm, filters, tracks, length, space, stereo } = event.data;
  const open: FileSystemSyncAccessHandle[] = [];
  try {
    const module = new WebAssembly.Module(wasm);
    const engines = [new Engine(module, filters), new Engine(module, filters)];
    const channels = tracks.map((t) => t.channels);
    const load = await storedChunks(projectId, tracks);
    await loadRooms(engines[0]!, projectId, space.rooms);
    await loadRooms(engines[1]!, projectId, stereo.rooms);
    let { trim } = event.data;
    const measuring = trim ? 0 : 0.5;
    if (!trim) {
      const [s, t] = await measure(engines, [space, stereo], channels, length, load, (done) =>
        reply({ type: 'progress', done: done * measuring }),
      );
      trim = trims(s!, t!);
    }
    for (const name of FILES) {
      const access = await (await exportHandle(projectId, name)).createSyncAccessHandle();
      access.truncate(0);
      open.push(access);
    }
    for (const engine of engines) engine.setHighQuality(true);
    const at = [0, 0];
    await exportWav(
      engines,
      [trimmed(space, trim.space), trimmed(stereo, trim.stereo)],
      channels,
      length,
      load,
      (file, bytes) => {
        const written = open[file]!.write(bytes, { at: at[file]! });
        if (written !== bytes.length) throw new Error('the phone has no room left');
        at[file]! += written;
      },
      (done) => reply({ type: 'progress', done: measuring + done * (1 - measuring) }),
      // Where playback has shared memory it works the tail out this way, so the file does too.
      self.crossOriginIsolated ? engines.map((engine) => inStep(engine, module, filters)) : [],
    );
    for (const access of open) access.close();
    reply({ type: 'done', trim });
  } catch (error) {
    for (const access of open) access.close();
    const full = error instanceof DOMException && error.name === 'QuotaExceededError';
    reply({ type: 'failed', reason: full ? 'the phone has no room left' : (error as Error).message });
  }
};
