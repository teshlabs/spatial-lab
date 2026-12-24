// A sound's clips put together, for work done on the whole of it away from the main thread.
import type { Track } from '../project.ts';
import { CHUNK } from './chunks.ts';
import { composeChunk } from './compose.ts';
import { openAudio } from './stored.ts';

/** The first `frames` of the track, interleaved. */
export async function composed(projectId: string, track: Track, frames: number): Promise<Float32Array<ArrayBuffer>> {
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
