// Test signals as WAV files.
export function wav({ rate = 48000, channels = 1, bits = 24, float = false, frames, sample }) {
  const width = bits / 8;
  const data = frames * channels * width;
  const out = Buffer.alloc(44 + data);
  out.write('RIFF', 0);
  out.writeUInt32LE(36 + data, 4);
  out.write('WAVEfmt ', 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(float ? 3 : 1, 20);
  out.writeUInt16LE(channels, 22);
  out.writeUInt32LE(rate, 24);
  out.writeUInt32LE(rate * channels * width, 28);
  out.writeUInt16LE(channels * width, 32);
  out.writeUInt16LE(bits, 34);
  out.write('data', 36);
  out.writeUInt32LE(data, 40);
  for (let i = 0, at = 44; i < frames; i++) {
    for (let c = 0; c < channels; c++, at += width) {
      const v = Math.max(-1, Math.min(1, sample(i, c)));
      if (float) out.writeFloatLE(v, at);
      else out.writeIntLE(Math.round(v * (2 ** (bits - 1) - 1)), at, width);
    }
  }
  return out;
}

export const tone = (hz, level = 0.2, rate = 48000) => (i) => level * Math.sin((2 * Math.PI * hz * i) / rate);

export const file = (name, buffer) => ({ name, mimeType: 'audio/wav', buffer });
