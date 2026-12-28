// The song the phone check loads: stems made here, half mono and half stereo, 24-bit at 48 kHz,
// each a tone with a little noise so that nothing about it is silence or easy to compress away.

export interface CheckSong {
  files: File[];
  bytes: number;
}

const RATE = 48000;

export function checkSong(stems: number, seconds: number): CheckSong {
  const files = Array.from({ length: stems }, (_, n) => stem(n, n % 2 ? 2 : 1, seconds));
  return { files, bytes: files.reduce((sum, f) => sum + f.size, 0) };
}

function stem(n: number, channels: number, seconds: number): File {
  const frames = seconds * RATE;
  const data = frames * channels * 3;
  const bytes = new Uint8Array(44 + data);
  const view = new DataView(bytes.buffer);
  const text = (at: number, s: string) => bytes.set(new TextEncoder().encode(s), at);
  text(0, 'RIFF');
  view.setUint32(4, 36 + data, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, RATE, true);
  view.setUint32(28, RATE * channels * 3, true);
  view.setUint16(32, channels * 3, true);
  view.setUint16(34, 24, true);
  text(36, 'data');
  view.setUint32(40, data, true);
  // One second of each channel, repeated: the writing, not the maths, is then most of the time.
  for (let c = 0; c < channels; c++) {
    const hz = 55 * (n + 1) + 3 * c;
    let noise = 1 + n * 2 + c;
    for (let i = 0; i < RATE; i++) {
      noise = (Math.imul(noise, 1664525) + 1013904223) | 0;
      const beat = (i % (RATE / 2)) < RATE / 8 ? 1 : 0.25;
      const v = Math.round(0x0c0000 * beat * Math.sin((2 * Math.PI * hz * i) / RATE) + (noise >> 17));
      const at = 44 + (i * channels + c) * 3;
      bytes[at] = v & 255;
      bytes[at + 1] = (v >> 8) & 255;
      bytes[at + 2] = (v >> 16) & 255;
    }
  }
  const second = RATE * channels * 3;
  for (let s = 1; s < seconds; s++) bytes.copyWithin(44 + s * second, 44, 44 + second);
  return new File([bytes], `check ${String(n + 1).padStart(2, '0')}.wav`, { type: 'audio/wav' });
}
