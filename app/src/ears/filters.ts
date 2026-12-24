// Headphone correction: three trims and a parametric EQ file, as biquads whose formulas are
// those of the Audio EQ Cookbook, which AutoEq's files are made with.

export type BandType = 'peak' | 'low' | 'high' | 'highpass' | 'lowpass';

export interface Band {
  type: BandType;
  f: number;
  /** Ignored by the two pass filters. */
  gain: number;
  q: number;
}

export interface Parametric {
  name: string;
  preamp: number;
  bands: Band[];
}

const TYPES: Record<string, BandType> = { PK: 'peak', LSC: 'low', HSC: 'high' };

/** Reads a "ParametricEQ.txt" as AutoEq writes it. */
export function parseParametric(text: string, name: string): Parametric {
  let preamp = 0;
  const bands: Band[] = [];
  for (const line of text.split(/\r?\n/)) {
    const gain = /^\s*Preamp:\s*(-?[\d.]+)\s*dB/i.exec(line);
    if (gain) preamp = Number(gain[1]);
    const found = /^\s*Filter\s*\d*:\s*ON\s+(\w+)\s+Fc\s+([\d.]+)\s*Hz\s+Gain\s+(-?[\d.]+)\s*dB\s+Q\s+([\d.]+)/i.exec(line);
    if (!found) continue;
    const type = TYPES[found[1]!.toUpperCase()];
    if (!type) throw new Error(`${found[1]} filters are not read; PK, LSC and HSC are`);
    const band = { type, f: Number(found[2]), gain: Number(found[3]), q: Number(found[4]) };
    if (!(band.f > 0 && band.f < 24000 && band.q > 0 && Math.abs(band.gain) <= 30)) throw new Error(`a filter is out of range: ${line.trim()}`);
    bands.push(band);
  }
  if (!bands.length) throw new Error('no parametric EQ filters in this file');
  if (bands.length > 20) throw new Error('more than 20 filters');
  return { name, preamp, bands };
}

/** Feedforward and feedback coefficients, the first of the feedback being 1. */
export function coefficients({ type, f, gain, q }: Band, rate: number): [number[], number[]] {
  const a = 10 ** (gain / 40), w = (2 * Math.PI * f) / rate, c = Math.cos(w), alpha = Math.sin(w) / (2 * q);
  const k = 2 * Math.sqrt(a) * alpha;
  let b: number[], d: number[];
  if (type === 'peak') {
    b = [1 + alpha * a, -2 * c, 1 - alpha * a];
    d = [1 + alpha / a, -2 * c, 1 - alpha / a];
  } else if (type === 'low') {
    b = [a * (a + 1 - (a - 1) * c + k), 2 * a * (a - 1 - (a + 1) * c), a * (a + 1 - (a - 1) * c - k)];
    d = [a + 1 + (a - 1) * c + k, -2 * (a - 1 + (a + 1) * c), a + 1 + (a - 1) * c - k];
  } else if (type === 'high') {
    b = [a * (a + 1 + (a - 1) * c + k), -2 * a * (a - 1 + (a + 1) * c), a * (a + 1 + (a - 1) * c - k)];
    d = [a + 1 - (a - 1) * c + k, 2 * (a - 1 - (a + 1) * c), a + 1 - (a - 1) * c - k];
  } else {
    const s = type === 'highpass' ? 1 + c : 1 - c;
    b = [s / 2, type === 'highpass' ? -s : s, s / 2];
    d = [1 + alpha, -2 * c, 1 - alpha];
  }
  return [b.map((v) => v / d[0]!), d.map((v) => v / d[0]!)];
}

/** The gain in dB of the bands in a row, at one frequency. */
export function responseAt(bands: readonly Band[], f: number, rate: number): number {
  const w = (2 * Math.PI * f) / rate;
  let db = 0;
  for (const band of bands) {
    const [b, a] = coefficients(band, rate);
    const power = (x: number[]) =>
      (x[0]! + x[1]! * Math.cos(w) + x[2]! * Math.cos(2 * w)) ** 2 + (x[1]! * Math.sin(w) + x[2]! * Math.sin(2 * w)) ** 2;
    db += 10 * Math.log10(power(b) / power(a));
  }
  return db;
}

export interface Correction {
  on: boolean;
  /** In dB. */
  bass: number;
  middle: number;
  treble: number;
  file: Parametric | null;
}

export const NO_CORRECTION: Correction = { on: true, bass: 0, middle: 0, treble: 0, file: null };

export function bandsOf(c: Correction): Band[] {
  if (!c.on) return [];
  const trims: Band[] = [
    { type: 'low', f: 105, gain: c.bass, q: Math.SQRT1_2 },
    { type: 'peak', f: 1000, gain: c.middle, q: 0.7 },
    { type: 'high', f: 8000, gain: c.treble, q: Math.SQRT1_2 },
  ];
  return [...(c.file?.bands ?? []), ...trims.filter((t) => t.gain)];
}

/** What the signal is turned down by ahead of the bands, so that no boost takes it past full scale. */
export function preampDb(c: Correction, rate: number): number {
  const bands = bandsOf(c);
  if (!bands.length) return 0;
  let peak = 0;
  for (let f = 20; f < 20000; f *= 1.02) peak = Math.max(peak, responseAt(bands, f, rate));
  return Math.min(c.file?.preamp ?? 0, -peak);
}
