// A finished two-channel WAV as FLAC, which is the same audio, or as 320 kbps MP3.
import { Mp3Encoder } from '@breezystack/lamejs';
import { readWavHeader } from '../audio/wav.ts';
import { flac } from './flac.ts';
import { SOFTWARE } from './wave.ts';

export const FORMATS = ['wav', 'flac', 'mp3'] as const;
export type Format = (typeof FORMATS)[number];

/** Frames of MP3, which the encoder takes whole. */
const PIECE = 1152 * 64;

/** `wav` must be 24-bit, two channels, 48 kHz, as this app writes them. */
export async function compressed(wav: Blob, format: 'flac' | 'mp3', progress: (done: number) => void = () => {}): Promise<Blob> {
  const { frames, dataStart } = await readWavHeader(wav);
  const read = async (from: number, length: number) =>
    new Uint8Array(await wav.slice(dataStart + from * 6, dataStart + (from + length) * 6).arrayBuffer());

  if (format === 'flac') return new Blob(await flac(read, frames, 2, 24, SOFTWARE, progress), { type: 'audio/flac' });

  const encoder = new Mp3Encoder(2, 48000, 320);
  const parts: Uint8Array<ArrayBuffer>[] = [];
  for (let at = 0; at < frames; at += PIECE) {
    const length = Math.min(PIECE, frames - at);
    const pcm = await read(at, length);
    const view = new DataView(pcm.buffer);
    const sides = [new Int16Array(length), new Int16Array(length)];
    for (let i = 0; i < length; i++) {
      for (let c = 0; c < 2; c++) {
        // The top 16 of the 24 bits, rounded.
        sides[c]![i] = Math.min(32767, view.getInt16(i * 6 + c * 3 + 1, true) + (pcm[i * 6 + c * 3]! >> 7));
      }
    }
    parts.push(new Uint8Array(encoder.encodeBuffer(sides[0]!, sides[1]!)));
    progress(at / frames);
  }
  parts.push(new Uint8Array(encoder.flush()));
  return new Blob(parts, { type: 'audio/mpeg' });
}
