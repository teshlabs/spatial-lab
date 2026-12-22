// Loads two-second pieces of a song's stored sounds, for the loudness and export workers.
import { audioFile } from '../storage/opfs.ts';
import type { AudioRef } from '../project.ts';
import { CHUNK, deinterleave, type Chunk } from './chunks.ts';

export async function storedChunks(projectId: string, tracks: AudioRef[]): Promise<(index: number) => Promise<Chunk>> {
  const files = await Promise.all(tracks.map((t) => audioFile(projectId, t.id)));
  return async (index) => {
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
}
