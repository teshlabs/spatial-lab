// Makes a WAV of any sound file the app takes, for the converter that follows. The file picked
// is only read.
import { alacTrack, decodeAlac, type Pcm } from './alac.ts';

export const SOUND_FILES = '.wav,.flac,.mp3,.m4a,.aac,audio/wav,audio/x-wav,audio/flac,audio/mpeg,audio/mp4,audio/aac';

function wav(rate: number, channels: number, bits: 16 | 24 | 32, float: boolean, frames: number, sample: (channel: number, i: number) => number): Blob {
  const width = bits / 8;
  const data = new ArrayBuffer(44 + frames * channels * width);
  const v = new DataView(data);
  const text = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  v.setUint32(4, data.byteLength - 8, true);
  text(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, float ? 3 : 1, true);
  v.setUint16(22, channels, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * channels * width, true);
  v.setUint16(32, channels * width, true);
  v.setUint16(34, bits, true);
  text(36, 'data');
  v.setUint32(40, data.byteLength - 44, true);
  let at = 44;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < channels; c++, at += width) {
      const x = sample(c, i);
      if (float) v.setFloat32(at, x, true);
      else if (width === 2) v.setInt16(at, x, true);
      else if (width === 4) v.setInt32(at, x, true);
      else {
        v.setUint16(at, x & 0xffff, true);
        v.setInt8(at + 2, x >> 16);
      }
    }
  }
  return new Blob([data], { type: 'audio/wav' });
}

/** Lossless samples keep their numbers; 20 bits sit at the top of 24. */
export function pcmWav({ rate, channels, bits, samples }: Pcm): Blob {
  const up = bits === 20 ? 4 : 0;
  return wav(rate, channels, bits === 20 ? 24 : (bits as 16 | 24 | 32), false, samples[0]!.length, (c, i) => samples[c]![i]! << up);
}

/** A file as a WAV: itself if it is one. FLAC, MP3 and AAC come out at 48 kHz from the browser. */
export async function asWav(file: File): Promise<Blob> {
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const text = String.fromCharCode(...head);
  if (/^(RIFF|RF64|BW64)/.test(text)) return file;
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (text.slice(4, 8) === 'ftyp') {
    const track = alacTrack(bytes);
    if (track) return pcmWav(decodeAlac(bytes, track));
  }
  let audio: AudioBuffer;
  try {
    audio = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(bytes.buffer);
  } catch {
    throw new Error('not a sound file the app can read (WAV, FLAC, MP3, M4A)');
  }
  const parts = Array.from({ length: audio.numberOfChannels }, (_, c) => audio.getChannelData(c));
  return wav(audio.sampleRate, parts.length, 32, true, audio.length, (c, i) => parts[c]![i]!);
}
