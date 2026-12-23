// Freezes one sound off the main thread.
import { CHUNK } from '../audio/chunks.ts';
import { composeChunk } from '../audio/compose.ts';
import { Engine } from '../audio/engine.ts';
import type { FilterSet } from '../audio/filters.ts';
import { openAudio } from '../audio/stored.ts';
import type { Lane } from '../automation.ts';
import type { Effect } from '../effects.ts';
import { frozenId, type Track } from '../project.ts';
import { audioFile, audioHandle } from '../storage/opfs.ts';
import { freeze, freezeKey } from './render.ts';

export interface FreezeRequest {
  projectId: string;
  wasm: ArrayBuffer;
  filters: FilterSet;
  track: Track;
  /** How much of the song to render, from its start. */
  frames: number;
  inserts: Effect[];
  /** The lanes of those inserts. */
  lanes: Lane[];
}

export type FreezeReply = { type: 'done'; key: string } | { type: 'failed'; reason: string };

const reply = (message: FreezeReply) => self.postMessage(message);

/** The sound's clips put together, interleaved. */
async function composed(projectId: string, track: Track, frames: number): Promise<Float32Array<ArrayBuffer>> {
  const { channels } = track;
  const read = await openAudio(projectId, [track]);
  const out = new Float32Array(frames * channels);
  const chunk = new Float32Array(CHUNK * channels);
  for (let from = 0; from < frames; from += CHUNK) {
    await composeChunk(track, from, read, chunk);
    for (let c = 0; c < channels; c++) {
      for (let i = 0; i < CHUNK && from + i < frames; i++) out[(from + i) * channels + c] = chunk[c * CHUNK + i]!;
    }
  }
  return out;
}

self.onmessage = async (event: MessageEvent<FreezeRequest>) => {
  const { projectId, wasm, filters, track, frames, inserts, lanes } = event.data;
  try {
    const audio = await composed(projectId, track, frames);
    const key = await freezeKey(audio.buffer, track.channels, JSON.stringify([inserts, lanes]));
    const whole = await audioFile(projectId, frozenId(key)).then(
      (f) => f.size === audio.byteLength,
      () => false,
    );
    if (!whole) {
      const engine = new Engine(new WebAssembly.Module(wasm), filters);
      const out = freeze(engine, audio, track.channels, inserts, lanes);
      const access = await (await audioHandle(projectId, frozenId(key), true)).createSyncAccessHandle();
      try {
        access.truncate(0);
        if (access.write(new Uint8Array(out.buffer), { at: 0 }) !== out.byteLength) throw new Error('the phone has no room left');
      } finally {
        access.close();
      }
    }
    reply({ type: 'done', key });
  } catch (error) {
    reply({ type: 'failed', reason: (error as Error).message });
  }
};
