// The mix as third-order ambisonics in the AmbiX convention: sixteen channels in ACN order, SN3D
// weights. Every sound is encoded from where it is, and what has no place of its own (the room and
// unplaced sounds) from the directions of the speakers that would have played it.
import { BLOCK, type Engine } from '../audio/engine.ts';

export const AMBISONIC_CHANNELS = 16;

/**
 * The directions of the 7.1.2 bed the engine feeds, in degrees of azimuth (left positive) and
 * elevation: L R C LFE Lrs Rrs Lss Rss Ltm Rtm, as ITU-R BS.2051 places them. The LFE has no
 * direction and goes to the first channel alone.
 */
const BED: ([number, number] | null)[] = [
  [30, 0], [-30, 0], [0, 0], null, [135, 0], [-135, 0], [90, 0], [-90, 0], [90, 45], [-90, 45],
];

/** The gains of one direction on the sixteen channels. */
export function harmonics(azimuth: number, elevation: number, out = new Float64Array(AMBISONIC_CHANNELS)): Float64Array {
  const a = (azimuth * Math.PI) / 180;
  const z = Math.sin((elevation * Math.PI) / 180);
  const c = Math.cos((elevation * Math.PI) / 180);
  const r3 = Math.sqrt(3);
  const r5 = Math.sqrt(5 / 8);
  const r15 = Math.sqrt(15);
  const r38 = Math.sqrt(3 / 8);
  const rim = 5 * z * z - 1;
  out[0] = 1;
  out[1] = Math.sin(a) * c;
  out[2] = z;
  out[3] = Math.cos(a) * c;
  out[4] = (r3 / 2) * Math.sin(2 * a) * c * c;
  out[5] = r3 * Math.sin(a) * z * c;
  out[6] = (3 * z * z - 1) / 2;
  out[7] = r3 * Math.cos(a) * z * c;
  out[8] = (r3 / 2) * Math.cos(2 * a) * c * c;
  out[9] = r5 * Math.sin(3 * a) * c * c * c;
  out[10] = (r15 / 2) * Math.sin(2 * a) * z * c * c;
  out[11] = r38 * Math.sin(a) * c * rim;
  out[12] = (z * (5 * z * z - 3)) / 2;
  out[13] = r38 * Math.cos(a) * c * rim;
  out[14] = (r15 / 2) * Math.cos(2 * a) * z * c * c;
  out[15] = r5 * Math.cos(3 * a) * c * c * c;
  return out;
}

/** Turns the engine's object feed, block by block, into the sixteen channels. */
export function encoder(engine: Engine, channels: number[]): () => Float64Array[] {
  const out = Array.from({ length: AMBISONIC_CHANNELS }, () => new Float64Array(BLOCK));
  const bed = BED.map((at) => (at ? harmonics(...at) : null));
  // The gains each channel of each sound ended the last block with, to glide on from.
  const last = new Map<number, Float64Array>();
  const to = new Float64Array(AMBISONIC_CHANNELS);
  return () => {
    for (const x of out) x.fill(0);
    bed.forEach((gains, channel) => {
      const x = engine.feed(channel);
      for (let h = 0; h < (gains ? AMBISONIC_CHANNELS : 1); h++) {
        const g = gains ? gains[h]! : 1;
        for (let i = 0; i < BLOCK; i++) out[h]![i]! += g * x[i]!;
      }
    });
    for (let s = 0; s < channels.length; s++) {
      for (let c = 0; c < channels[s]!; c++) {
        const x = engine.object(s, c);
        if (x.every((v) => v === 0)) continue;
        const [azimuth, elevation] = engine.objectPlace(s, c);
        harmonics(azimuth!, elevation!, to);
        const key = s * 2 + c;
        let from = last.get(key);
        if (!from) last.set(key, (from = to.slice()));
        for (let h = 0; h < AMBISONIC_CHANNELS; h++) {
          const step = (to[h]! - from[h]!) / BLOCK;
          for (let i = 0; i < BLOCK; i++) out[h]![i]! += (from[h]! + step * (i + 1)) * x[i]!;
        }
        from.set(to);
      }
    }
    return out;
  };
}
