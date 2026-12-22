// Loudness measuring off the main thread. It is stopped and started afresh when the mix changes.
import { CHUNK, deinterleave, type Chunk } from '../audio/chunks.ts';
import { Engine } from '../audio/engine.ts';
import type { FilterSet } from '../audio/filters.ts';
import { audioFile } from '../storage/opfs.ts';
import type { AudioRef, Render } from '../project.ts';
import { measure } from './loudness.ts';

export interface MatchRequest {
  projectId: string;
  wasm: ArrayBuffer;
  filters: FilterSet;
  tracks: AudioRef[];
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
    const files = await Promise.all(tracks.map((t) => audioFile(projectId, t.id)));
    const load = async (index: number): Promise<Chunk> => {
      const chunk: Chunk = [];
      for (const [i, track] of tracks.entries()) {
        const size = CHUNK * track.channels;
        const bytes = await files[i]!.slice(index * size * 4, (index + 1) * size * 4).arrayBuffer();
        const out = new Float32Array(size);
        deinterleave(new Float32Array(bytes), track.channels, out);
        chunk.push(out);
      }
      return chunk;
    };
    await measure(engines, [space, stereo], tracks.map((t) => t.channels), length, load, (done, lufs) =>
      self.postMessage({ type: 'progress', done, space: lufs[0]!, stereo: lufs[1]! } satisfies MatchReply),
    );
  } catch (error) {
    self.postMessage({ type: 'failed', reason: (error as Error).message } satisfies MatchReply);
  }
};
