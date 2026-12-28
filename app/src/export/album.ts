// An album: the songs' files in order, as one ZIP. Each file is a song and the half second its
// rooms ring on. Where a song runs into the next, its file ends where the song does, and what was
// still ringing is added to the start of the next, so that nothing is inserted and nothing is lost.
import { readWavHeader } from '../audio/wav.ts';
import { waveParts } from './wave.ts';
import { Zip } from './zip.ts';

export interface Track {
  name: string;
  /** The song's 24-bit stereo file. */
  wav: Blob;
  /** Frames of the song itself, without what rings on after it. */
  frames: number;
  /** It runs into the next song with no gap. */
  joined: boolean;
}

const CHANNELS = 2;
const FRAME = 3 * CHANNELS;
const PIECE = 1 << 20;

/** Adds `tail` into the start of `head`, as 24-bit samples, held at full scale. */
function mixInto(head: Uint8Array, tail: Uint8Array): void {
  for (let at = 0; at + 3 <= Math.min(head.length, tail.length); at += 3) {
    const read = (b: Uint8Array) => ((b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16)) << 8) >> 8;
    const v = Math.max(-8388608, Math.min(8388607, read(head) + read(tail)));
    head[at] = v;
    head[at + 1] = v >> 8;
    head[at + 2] = v >> 16;
  }
}

/** The ZIP, made of pieces in the order they are written. */
export async function albumZip(tracks: readonly Track[], progress: (done: number) => void = () => {}): Promise<Blob> {
  // A ZIP writes each entry's header after its bytes, so the pieces are put in order at the end.
  const pieces: [at: number, bytes: Blob][] = [];
  const zip = new Zip((bytes, at) => pieces.push([at, new Blob([bytes])]));
  const digits = Math.max(2, String(tracks.length).length);
  let carried = new Uint8Array(0);
  for (const [i, track] of tracks.entries()) {
    const info = await readWavHeader(track.wav);
    if (info.channels !== CHANNELS || info.bits !== 24 || info.rate !== 48000) throw new Error(`${track.name} is not a 48 kHz, 24-bit stereo file`);
    const joined = track.joined && i < tracks.length - 1;
    const frames = joined ? Math.min(info.frames, track.frames) : info.frames;
    // What this song leaves ringing for the next.
    const left = joined ? new Uint8Array(await track.wav.slice(info.dataStart + frames * FRAME, info.dataStart + info.frames * FRAME).arrayBuffer()) : new Uint8Array(0);
    const parts: Uint8Array<ArrayBuffer>[] = [];
    const { head, tail } = waveParts({ channels: CHANNELS, frames });
    parts.push(head);
    for (let at = 0; at < frames * FRAME; at += PIECE - (PIECE % FRAME)) {
      const size = Math.min(PIECE - (PIECE % FRAME), frames * FRAME - at);
      const bytes = new Uint8Array(await track.wav.slice(info.dataStart + at, info.dataStart + at + size).arrayBuffer());
      if (at < carried.length) mixInto(bytes, carried.subarray(at));
      parts.push(bytes);
    }
    parts.push(tail);
    carried = left;
    const name = `${String(i + 1).padStart(digits, '0')} ${track.name.replace(/[/\\:*?"<>|]/g, ' ')}.wav`;
    zip.add(name, (give) => parts.forEach(give));
    progress((i + 1) / tracks.length);
  }
  zip.finish();
  return new Blob(pieces.sort((a, b) => a[0] - b[0]).map((p) => p[1]), { type: 'application/zip' });
}
