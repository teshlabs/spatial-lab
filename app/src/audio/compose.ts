// Puts a track's clips together one stored piece at a time, for playback, export and freezing.
import type { Piece, Track } from '../project.ts';
import { CHUNK } from './chunks.ts';

/** Reads interleaved frames of a recording from `first`. May give fewer than asked at its end. */
export type ReadAudio = (audio: string, channels: number, first: number, frames: number) => Promise<Float32Array>;

/** The level of a clip's fades `frame` frames into it. */
export function fadeAt(clip: Pick<Piece, 'length' | 'fadeIn' | 'fadeOut'>, frame: number): number {
  let level = 1;
  if (frame < clip.fadeIn) level *= rise((frame + 0.5) / clip.fadeIn);
  const left = clip.length - 1 - frame;
  if (left < clip.fadeOut) level *= rise((left + 0.5) / clip.fadeOut);
  return level;
}

// A raised cosine: where one clip fades out under another fading in, the two levels add to one.
const rise = (x: number) => Math.sin((x * Math.PI) / 2) ** 2;

/** Fills `out`, CHUNK frames for each channel one after the other, with the song from `from`. */
export async function composeChunk(track: Track, from: number, read: ReadAudio, out: Float32Array): Promise<void> {
  out.fill(0);
  const { channels } = track;
  for (const clip of track.clips) {
    const begin = Math.max(from, clip.start);
    const end = Math.min(from + CHUNK, clip.start + clip.length);
    if (end <= begin) continue;
    const data = await read(clip.audio, channels, clip.offset + begin - clip.start, end - begin);
    const into = begin - clip.start;
    for (let i = 0; i < data.length / channels; i++) {
      const gain = clip.gain * fadeAt(clip, into + i);
      for (let c = 0; c < channels; c++) out[c * CHUNK + begin - from + i]! += gain * data[i * channels + c]!;
    }
  }
}
