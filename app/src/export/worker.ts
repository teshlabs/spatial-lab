// Renders the binaural or the stereo file off the main thread, into private storage. Each has a
// worker of its own, so that the two are made at once.
import { Engine, RATE } from '../audio/engine.ts';
import type { FilterSet } from '../audio/filters.ts';
import { inStep } from '../audio/late.ts';
import { loadRooms } from '../audio/rooms.ts';
import { storedChunks } from '../audio/stored.ts';
import { dbToGain, type Render, type Track } from '../project.ts';
import { exportHandle } from '../storage/opfs.ts';
import { exportWav } from './render.ts';
import type { Report } from './report.ts';

export const FILES = ['binaural', 'stereo'] as const;

export interface ExportRequest {
  name: (typeof FILES)[number];
  projectId: string;
  wasm: ArrayBuffer;
  filters: FilterSet;
  tracks: Track[];
  length: number;
  render: Render;
  /** The loudness match for this side, in dB. */
  trim: number;
}

export type ExportReply =
  | { type: 'progress'; done: number }
  | { type: 'done'; report: Report }
  | { type: 'failed'; reason: string };

const reply = (message: ExportReply) => self.postMessage(message);

const trimmed = (r: Render, db: number): Render => ({
  ...r,
  settings: r.settings.map((s) => ({ ...s, gain: s.gain * dbToGain(db) })),
});

self.onmessage = async (event: MessageEvent<ExportRequest>) => {
  const { name, projectId, wasm, filters, tracks, length, render, trim } = event.data;
  let access: FileSystemSyncAccessHandle | null = null;
  try {
    const module = new WebAssembly.Module(wasm);
    const engine = new Engine(module, filters);
    const load = await storedChunks(projectId, tracks);
    await loadRooms(engine, projectId, render.rooms);
    access = await (await exportHandle(projectId, name)).createSyncAccessHandle();
    access.truncate(0);
    engine.setHighQuality(true);
    let at = 0;
    const meter = engine.delivery();
    await exportWav(
      [engine],
      [trimmed(render, trim)],
      tracks.map((t) => t.channels),
      length,
      load,
      (_, bytes) => {
        if (access!.write(bytes, { at }) !== bytes.length) throw new Error('the phone has no room left');
        at += bytes.length;
      },
      (done) => reply({ type: 'progress', done }),
      // Where playback has shared memory it works the tail out this way, so the file does too.
      self.crossOriginIsolated ? [inStep(engine, module, filters)] : [],
      () => meter.add(false),
    );
    access.close();
    reply({ type: 'done', report: { lufs: meter.lufs(), peak: meter.peak(), turned: 0, channels: 2 } });
  } catch (error) {
    access?.close();
    const full = error instanceof DOMException && error.name === 'QuotaExceededError';
    reply({ type: 'failed', reason: full ? 'the phone has no room left' : (error as Error).message });
  }
};
