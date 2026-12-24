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

/** Sent while the song plays, when measuring must leave the phone to the audio. */
export interface MatchPace {
  playing: boolean;
}

let playing = false;
let since = 0;

// While the song plays: a few milliseconds of work, then a rest four times as long.
function breathe(): Promise<void> | null {
  if (!playing || performance.now() - since < 8) return null;
  return new Promise((done) => setTimeout(() => ((since = performance.now()), done()), 32));
}

self.onmessage = async (event: MessageEvent<MatchRequest | MatchPace>) => {
  if ('playing' in event.data) return void (playing = event.data.playing);
  const { projectId, wasm, filters, tracks, length, space, stereo } = event.data;
  try {
    const module = new WebAssembly.Module(wasm);
    const engines = [new Engine(module, filters), new Engine(module, filters)];
    const load = await storedChunks(projectId, tracks);
    await loadRooms(engines[0]!, projectId, space.rooms);
    await loadRooms(engines[1]!, projectId, stereo.rooms);
    await measure(engines, [space, stereo], tracks.map((t) => t.channels), length, load, (done, lufs) =>
      self.postMessage({ type: 'progress', done, space: lufs[0]!, stereo: lufs[1]! } satisfies MatchReply),
      breathe,
    );
  } catch (error) {
    self.postMessage({ type: 'failed', reason: (error as Error).message } satisfies MatchReply);
  }
};
