// Reads a song's stored recordings and puts its tracks together, for the reader, loudness,
// export and freeze workers.
import type { Track } from '../project.ts';
import { audioFile } from '../storage/opfs.ts';
import { CHUNK, type Chunk } from './chunks.ts';
import { composeChunk, type ReadAudio } from './compose.ts';

export async function openAudio(projectId: string, tracks: Track[]): Promise<ReadAudio> {
  const ids = [...new Set(tracks.flatMap((t) => t.clips.map((c) => c.audio)))];
  const files = new Map(await Promise.all(ids.map(async (id) => [id, await audioFile(projectId, id)] as const)));
  return async (audio, channels, first, frames) =>
    new Float32Array(await files.get(audio)!.slice(first * channels * 4, (first + frames) * channels * 4).arrayBuffer());
}

export async function storedChunks(projectId: string, tracks: Track[]): Promise<(index: number) => Promise<Chunk>> {
  const read = await openAudio(projectId, tracks);
  return async (index) => {
    const chunk: Chunk = [];
    for (const track of tracks) {
      const out = new Float32Array(CHUNK * track.channels);
      await composeChunk(track, index * CHUNK, read, out);
      chunk.push(out);
    }
    return chunk;
  };
}
