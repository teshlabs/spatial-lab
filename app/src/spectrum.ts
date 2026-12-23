// The level at each frequency of a stretch of sound, for drawing.

/** The number of samples taken at once, a power of two. */
export const SIZE = 4096;

const window = new Float32Array(SIZE).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));
const cos = new Float32Array(SIZE / 2).map((_, i) => Math.cos((-2 * Math.PI * i) / SIZE));
const sin = new Float32Array(SIZE / 2).map((_, i) => Math.sin((-2 * Math.PI * i) / SIZE));
const re = new Float32Array(SIZE);
const im = new Float32Array(SIZE);

/** Writes SIZE/2 levels in dB, a full-scale sine reading 0, into `out`. */
export function spectrum(samples: ArrayLike<number>, out: Float32Array): void {
  // Put in bit-reversed order, then doubled up in place.
  for (let i = 0, j = 0; i < SIZE; i++) {
    re[j] = samples[i]! * window[i]!;
    im[j] = 0;
    let bit = SIZE >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j |= bit;
  }
  for (let half = 1; half < SIZE; half *= 2) {
    const step = SIZE / (2 * half);
    for (let start = 0; start < SIZE; start += 2 * half) {
      for (let k = 0; k < half; k++) {
        const a = start + k, b = a + half;
        const wr = cos[k * step]!, wi = sin[k * step]!;
        const tr = re[b]! * wr - im[b]! * wi, ti = re[b]! * wi + im[b]! * wr;
        re[b] = re[a]! - tr;
        im[b] = im[a]! - ti;
        re[a]! += tr;
        im[a]! += ti;
      }
    }
  }
  // A sine of amplitude 1 under a Hann window gives SIZE/4 in its bin.
  for (let k = 0; k < SIZE / 2; k++) out[k] = 10 * Math.log10((re[k]! * re[k]! + im[k]! * im[k]!) / (SIZE / 4) ** 2 + 1e-12);
}
