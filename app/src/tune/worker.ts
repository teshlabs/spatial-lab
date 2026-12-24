// Works out Oriki's curve for one sound off the main thread.
import { composed } from '../audio/composed.ts';
import type { Track } from '../project.ts';
import { curveOf } from './curve.ts';

export interface TuneRequest {
  projectId: string;
  wasm: ArrayBuffer;
  track: Track;
  /** How much of the song to look at, from its start. */
  frames: number;
  p: number[];
}

export type TuneReply = { type: 'done'; curve: Float32Array<ArrayBuffer> } | { type: 'failed'; reason: string };

self.onmessage = async (event: MessageEvent<TuneRequest>) => {
  const { projectId, wasm, track, frames, p } = event.data;
  try {
    const audio = await composed(projectId, track, frames);
    const curve = curveOf(new WebAssembly.Module(wasm), audio, track.channels, p);
    (self as unknown as Worker).postMessage({ type: 'done', curve } satisfies TuneReply, [curve.buffer]);
  } catch (error) {
    self.postMessage({ type: 'failed', reason: (error as Error).message } satisfies TuneReply);
  }
};
