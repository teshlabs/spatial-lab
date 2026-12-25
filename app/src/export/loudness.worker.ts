// Measures a surround file's loudness while the file itself is being made, on a core of its own.
import { Engine } from '../audio/engine.ts';
import type { FilterSet } from '../audio/filters.ts';
import { loadRooms } from '../audio/rooms.ts';
import { storedChunks } from '../audio/stored.ts';
import type { Track } from '../project.ts';
import { measured, type Loudness, type Surround } from './surround.ts';

export interface LoudnessRequest {
  projectId: string;
  wasm: ArrayBuffer;
  filters: FilterSet;
  tracks: Track[];
  job: Omit<Surround, 'load'>;
}

export type LoudnessReply = ({ type: 'done' } & Loudness) | { type: 'failed'; reason: string };

self.onmessage = async (event: MessageEvent<LoudnessRequest>) => {
  const { projectId, wasm, filters, tracks, job } = event.data;
  try {
    const engine = new Engine(new WebAssembly.Module(wasm), filters);
    await loadRooms(engine, projectId, job.render.rooms);
    engine.setHighQuality(true);
    const found = await measured(engine, { ...job, load: await storedChunks(projectId, tracks) }, () => {});
    self.postMessage({ type: 'done', ...found } satisfies LoudnessReply);
  } catch (error) {
    self.postMessage({ type: 'failed', reason: (error as Error).message } satisfies LoudnessReply);
  }
};
