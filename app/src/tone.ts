// The tone of a song or a reference: how much energy sits in each third of an octave from
// 40 Hz to 16 kHz, on average, with the overall level taken out. A reference is kept only as
// these numbers.

export const BANDS = 27;
export const centre = (band: number) => 40 * 2 ** (band / 3);

/** Bands the level is taken from, so that the lows and the top can stand out against them. */
const MIDDLE = (band: number) => centre(band) > 180 && centre(band) < 5000;
const SIZE = 8192;
/** Quieter than this, a stretch says nothing about tone. */
const SILENT = 1e-6;

/** Adds one spectrum's power, bins `binHz` apart, into the bands. */
export function addBands(into: Float64Array, power: ArrayLike<number>, binHz: number): void {
  for (let band = 0; band < BANDS; band++) {
    const from = centre(band) / 2 ** (1 / 6);
    const to = centre(band) * 2 ** (1 / 6);
    for (let k = Math.ceil(from / binHz); k * binHz < to && k < power.length; k++) into[band]! += power[k]!;
  }
}

/** Band energies as dB around the level of the middle. */
export function shape(energy: ArrayLike<number>): number[] {
  const db = Array.from({ length: BANDS }, (_, i) => 10 * Math.log10(energy[i]! + 1e-20));
  const middle = db.filter((_, i) => MIDDLE(i));
  const level = middle.reduce((a, b) => a + b, 0) / middle.length;
  return db.map((v) => Math.round((v - level) * 100) / 100);
}

/** An in-place radix-2 transform; the length is a power of two. */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let size = 2; size <= n; size *= 2) {
    const turn = (-2 * Math.PI) / size;
    for (let k = 0; k < size / 2; k++) {
      const c = Math.cos(turn * k);
      const s = Math.sin(turn * k);
      for (let a = k; a < n; a += size) {
        const b = a + size / 2;
        const x = re[b]! * c - im[b]! * s;
        const y = re[b]! * s + im[b]! * c;
        re[b] = re[a]! - x;
        im[b] = im[a]! - y;
        re[a]! += x;
        im[a]! += y;
      }
    }
  }
}

/** The tone of a whole file, its channels mixed. Null if it is silent from end to end. */
export function analyse(channels: Float32Array[], rate: number): number[] | null {
  const frames = channels[0]!.length;
  const window = Float64Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));
  const re = new Float64Array(SIZE);
  const im = new Float64Array(SIZE);
  const power = new Float64Array(SIZE / 2);
  const total = new Float64Array(BANDS);
  let heard = false;
  for (let at = 0; at < frames; at += SIZE) {
    let square = 0;
    for (let i = 0; i < SIZE; i++) {
      let v = 0;
      for (const channel of channels) v += channel[at + i] ?? 0;
      v /= channels.length;
      square += v * v;
      re[i] = v * window[i]!;
      im[i] = 0;
    }
    if (square / SIZE < SILENT) continue;
    heard = true;
    fft(re, im);
    for (let k = 0; k < SIZE / 2; k++) power[k] = re[k]! ** 2 + im[k]! ** 2;
    addBands(total, power, rate / SIZE);
  }
  return heard ? shape(total) : null;
}

/** Several references as one: their mean and how far they spread, never less than 2 dB. */
export function together(references: number[][]): { mean: number[]; spread: number[] } {
  const mean = Array.from({ length: BANDS }, (_, i) => references.reduce((a, r) => a + r[i]!, 0) / references.length);
  const spread = mean.map((m, i) =>
    Math.max(2, Math.sqrt(references.reduce((a, r) => a + (r[i]! - m) ** 2, 0) / references.length)),
  );
  return { mean, spread };
}

/** What Lows and Air would have to move by to bring the mix towards the references, in dB. */
export function suggest(mix: number[], reference: number[]): { lows: number; air: number } {
  const off = (from: number, to: number) => {
    let sum = 0;
    let count = 0;
    for (let i = 0; i < BANDS; i++) {
      if (centre(i) < from || centre(i) > to) continue;
      sum += reference[i]! - mix[i]!;
      count++;
    }
    return Math.max(-6, Math.min(6, Math.round((sum / count) * 2) / 2 || 0));
  };
  return { lows: off(40, 130), air: off(7000, 16000) };
}
