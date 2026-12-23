// Loudness measuring off the main thread. It is stopped and started afresh when the mix changes.
import { loadRooms } from '../audio/rooms.ts';
import { Engine } from '../audio/engine.ts';
import type { FilterSet } from '../audio/filters.ts';
import { storedChunks } from '../audio/stored.ts';
import type { Render, Track } from '../project.ts';
import { measure } from './loudness.ts';

export interface MatchRequest {
  projectId: string;
  wasm: ArrayBuffer;
  filters: FilterSet;
  tracks: Track[];
  length: number;
  space: Render;
  stereo: Render;
}

export type MatchReply =
  | { type: 'progress'; done: number; space: number; stereo: number }
  | { type: 'failed'; reason: string };

self.onmessage = async (event: MessageEvent<MatchRequest>) => {
  const { projectId, wasm, filters, tracks, length, space, stereo } = event.data;
  try {
    const module = new WebAssembly.Module(wasm);
    const engines = [new Engine(module, filters), new Engine(module, filters)];
    const load = await storedChunks(projectId, tracks);
    await loadRooms(engines[0]!, projectId, space.rooms);
    await loadRooms(engines[1]!, projectId, stereo.rooms);
    await measure(engines, [space, stereo], tracks.map((t) => t.channels), length, load, (done, lufs) =>
      self.postMessage({ type: 'progress', done, space: lufs[0]!, stereo: lufs[1]! } satisfies MatchReply),
    );
  } catch (error) {
    self.postMessage({ type: 'failed', reason: (error as Error).message } satisfies MatchReply);
  }
};
