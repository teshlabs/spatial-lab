// A WAV of a whole mix, for speakers or as AmbiX ambisonics, taken apart into one mono sound for
// each speaker, standing where that speaker stands.
import { decodeChannel, readWavHeader, type WavInfo } from '../audio/wav.ts';
import { harmonics } from '../export/ambisonics.ts';
import type { Spot } from '../motion.ts';
import { SETUPS, type Setup } from '../setups.ts';

export interface Part {
  name: string;
  wav: Blob;
  spot: Spot;
  /** The low channel. */
  low: boolean;
  /** A speaker channel, which belongs in the bed of an Atmos file. */
  bed: boolean;
}

/** Degrees of azimuth, left positive, and of elevation, as ITU-R BS.2051 places them. */
const PLACES: Record<string, [number, number]> = {
  L: [30, 0], R: [-30, 0], C: [0, 0], LFE: [0, 0], Ls: [110, 0], Rs: [-110, 0], Lrs: [135, 0], Rrs: [-135, 0],
  Lss: [90, 0], Rss: [-90, 0], Ltm: [90, 45], Rtm: [-90, 45], Ltf: [45, 45], Rtf: [-45, 45], Ltr: [135, 45],
  Rtr: [-135, 45], Lw: [60, 0], Rw: [-60, 0],
};

const PHI = (1 + Math.sqrt(5)) / 2;
/** The corners of a dodecahedron: enough, and evenly enough spread, to hold third order exactly. */
export const SPHERE: [number, number][] = [
  ...[-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => [x, y, z]))),
  ...[-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [[0, a / PHI, b * PHI], [a / PHI, b * PHI, 0], [b * PHI, 0, a / PHI]])),
].map(([x, y, z]) => [
  (Math.atan2(y!, x!) * 180) / Math.PI,
  (Math.asin(z! / Math.hypot(x!, y!, z!)) * 180) / Math.PI,
]);

/**
 * What the file holds: the speakers of a setup, or ambisonics of an order; null for mono, stereo
 * and anything not known. A file of 4, 9 or 16 channels that names no speakers is AmbiX, unless
 * its name says 9.1.6.
 */
export function layoutOf(info: WavInfo, name: string): Setup | { order: number } | null {
  const { channels, mask = 0 } = info;
  if (!mask && (channels === 4 || channels === 9 || (channels === 16 && !name.includes('9.1.6')))) {
    return { order: Math.sqrt(channels) - 1 };
  }
  const by: Record<number, (keyof typeof SETUPS)[]> = {
    4: ['quad'], 6: ['5.1'], 8: ['7.1', '5.1.2'], 10: ['5.1.4', '7.1.2'], 12: ['7.1.4'], 14: ['9.1.4'], 16: ['9.1.6'],
  };
  const found = by[channels]?.map((k) => SETUPS[k]);
  return found ? (found.find((s) => s.mask === mask) ?? found[0]!) : null;
}

/** The decoder: a row of gains over the channels for each corner of the sphere, exact to `order`. */
export function decoder(order: number): number[][] {
  const n = (order + 1) ** 2;
  const y = SPHERE.map(([az, el]) => [...harmonics(az, el)].slice(0, n));
  // y' (y y')^-1, the smallest gains that encode back to what was decoded.
  const gram = Array.from({ length: n }, (_, i) =>
    Array.from({ length: 2 * n }, (_, j) => (j < n ? y.reduce((a, row) => a + row[i]! * row[j]!, 0) : j - n === i ? 1 : 0)),
  );
  for (let i = 0; i < n; i++) {
    const pivot = gram[i]![i]!;
    if (Math.abs(pivot) < 1e-9) throw new Error('the decoder cannot be made');
    for (let j = 0; j < 2 * n; j++) gram[i]![j]! /= pivot;
    for (let k = 0; k < n; k++) {
      const by = k === i ? 0 : gram[k]![i]!;
      if (by) for (let j = 0; j < 2 * n; j++) gram[k]![j]! -= by * gram[i]![j]!;
    }
  }
  return y.map((row) => Array.from({ length: n }, (_, i) => row.reduce((a, v, k) => a + v * gram[k]![n + i]!, 0)));
}

/** A mono WAV of 32-bit float, which holds any of the formats a mix comes in without loss. */
function floatWav(pieces: Float32Array<ArrayBuffer>[], rate: number): Blob {
  const frames = pieces.reduce((n, p) => n + p.length, 0);
  const head = new DataView(new ArrayBuffer(44));
  const text = (at: number, s: string) => [...s].forEach((c, i) => head.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'), head.setUint32(4, 36 + frames * 4, true), text(8, 'WAVEfmt '), head.setUint32(16, 16, true);
  head.setUint16(20, 3, true), head.setUint16(22, 1, true), head.setUint32(24, rate, true);
  head.setUint32(28, rate * 4, true), head.setUint16(32, 4, true), head.setUint16(34, 32, true);
  text(36, 'data'), head.setUint32(40, frames * 4, true);
  return new Blob([head.buffer, ...pieces.map((p) => new Blob([p]))], { type: 'audio/wav' });
}

/** The sounds of a mix file, or null where the file is not one. Silent channels are left out. */
export async function takeApart(file: File): Promise<Part[] | null> {
  if (!/\.(wav|bwf)$/i.test(file.name)) return null;
  const info = await readWavHeader(file).catch(() => null);
  const layout = info && layoutOf(info, file.name);
  if (!layout) return null;
  const stem = file.name.replace(/\.[^.]+$/, '');
  const ambisonic = 'channels' in layout ? null : decoder(layout.order);
  const names = 'channels' in layout ? layout.order.split(' ') : SPHERE.map((_, i) => `${i + 1}`);
  const out = names.map(() => [] as Float32Array<ArrayBuffer>[]);
  const heard = names.map(() => false);
  const piece = 1 << 16;
  const channels = Array.from({ length: info.channels }, () => new Float32Array(piece));
  for (let at = 0; at < info.frames; at += piece) {
    const length = Math.min(piece, info.frames - at);
    const from = info.dataStart + at * info.align;
    const bytes = await file.slice(from, from + length * info.align).arrayBuffer();
    channels.forEach((x, c) => decodeChannel(info, bytes, c, x));
    names.forEach((_, k) => {
      const mono = ambisonic ? new Float32Array(length) : channels[k]!.slice(0, length);
      ambisonic?.[k]!.forEach((gain, c) => {
        const x = channels[c]!;
        for (let i = 0; i < length; i++) mono[i]! += gain * x[i]!;
      });
      // Under half a step of 24 bits is what the decoder's arithmetic leaves of nothing.
      if (!heard[k]) heard[k] = mono.some((v) => Math.abs(v) > 6e-8);
      out[k]!.push(mono);
    });
  }
  return names.flatMap((name, k) => {
    if (!heard[k]) return [];
    const [azimuth, elevation] = ambisonic ? SPHERE[k]! : (PLACES[name] ?? [0, 0]);
    return [{
      name: ambisonic ? `${stem} sphere ${name}` : `${stem} ${name}`,
      wav: floatWav(out[k]!, info.rate),
      spot: { azimuth, elevation, distance: 1 },
      low: name === 'LFE',
      bed: !ambisonic,
    }];
  });
}
