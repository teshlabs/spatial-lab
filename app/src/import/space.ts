// How much room the picked files will take once stored, said before any is loaded. Exact for a
// WAV, whose header says what is in it; a compressed file says little without decoding, so its
// size times a usual ratio stands in, rounded up by the margin asked for around the total.
import { readWavHeader } from '../audio/wav.ts';

const RATE = 48000;

/** `native` is the Android app's own import, which keeps a file's 16 or 24 bits, not floats. */
export async function storedBytes(file: File, native: boolean): Promise<number> {
  try {
    const info = await readWavHeader(file);
    const frames = Math.ceil((info.frames * RATE) / info.rate);
    const width = !native || info.format === 'float' ? 4 : info.bits <= 16 && info.rate === RATE ? 2 : 3;
    return frames * Math.min(2, info.channels) * width;
  } catch {
    // FLAC holds about half of what its samples take; MP3 and AAC about a tenth.
    const times = /\.flac$/i.test(file.name) ? 2 : 8;
    return file.size * times * (native ? 1 : 2);
  }
}

export const megabytes = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`);
