// Contour's bands: how they are kept in the effect's numbers, and the curve they draw.
// The engine fits its filters to these same analogue curves (engine/effects/contour).

export const BANDS = 16;
/** A band's numbers, in the order the engine reads them. */
export const FIELDS = ['on', 'type', 'hz', 'db', 'q', 'slope', 'threshold', 'range', 'attack', 'release', 'channels'] as const;
export type Field = (typeof FIELDS)[number];
export type Band = Record<Field, number>;

export const TYPES = ['Bell', 'Low shelf', 'High shelf', 'Low cut', 'High cut', 'Tilt'] as const;
export const BELL = 0;
export const LOW_SHELF = 1;
export const HIGH_SHELF = 2;
export const LOW_CUT = 3;
export const HIGH_CUT = 4;
export const TILT = 5;

export const CHANNELS = ['Both', 'Left', 'Right', 'Middle', 'Sides'] as const;

export const isCut = (type: number) => type === LOW_CUT || type === HIGH_CUT;

export const REST: Band = { on: 0, type: BELL, hz: 1000, db: 0, q: 0.71, slope: 12, threshold: -24, range: 0, attack: 10, release: 120, channels: 0 };

/** Where the number for a band's field is kept. */
export const slotOf = (band: number, field: Field) => band * FIELDS.length + FIELDS.indexOf(field);

export function bandAt(p: readonly number[], band: number): Band {
  const at = band * FIELDS.length;
  return Object.fromEntries(FIELDS.map((f, k) => [f, p[at + k] ?? REST[f]])) as Band;
}

/** The numbers of a set of bands, all the rest at rest. */
export function numbers(bands: Partial<Band>[]): number[] {
  return Array.from({ length: BANDS }, (_, i) => {
    const band = { ...REST, ...(bands[i] ? { on: 1, ...bands[i] } : {}) };
    return FIELDS.map((f) => band[f]);
  }).flat();
}

/** The first band that is off, or -1. */
export function freeBand(p: readonly number[]): number {
  for (let i = 0; i < BANDS; i++) if (!bandAt(p, i).on) return i;
  return -1;
}

export const moves = (b: Band) => !isCut(b.type) && b.range !== 0;

// Squared magnitude of (n0 + n1 s + n2 s^2) / (d0 + d1 s + d2 s^2) at s = jx.
function power(n: readonly number[], d: readonly number[], x: number): number {
  const a = n[0]! - n[2]! * x * x, b = n[1]! * x, c = d[0]! - d[2]! * x * x, e = d[1]! * x;
  return (a * a + b * b) / (c * c + e * e);
}

/** The level a band adds at a frequency, in dB, with its gain at `db`. */
export function responseDb(band: Band, hz: number, db = band.db): number {
  const x = hz / band.hz;
  const a = 10 ** (db / 40), r = Math.sqrt(a), q = band.q;
  if (isCut(band.type)) {
    // Butterworth's pole pairs; Width works on the most resonant.
    const order = band.slope / 6, pairs = Math.floor(order / 2);
    const low = band.type === LOW_CUT;
    let total = 1;
    for (let k = 0; k < pairs; k++) {
      let each = 1 / (2 * Math.sin(((2 * k + 1) * Math.PI) / (2 * order)));
      if (k === 0) each = Math.min(40, (each * q) / Math.SQRT1_2);
      total *= power(low ? [0, 0, 1] : [1, 0, 0], [1, 1 / each, 1], x);
    }
    if (order % 2) total *= power(low ? [0, 1, 0] : [1, 0, 0], [1, 1, 0], x);
    return 10 * Math.log10(Math.max(total, 1e-12));
  }
  const [n, d] =
    band.type === LOW_SHELF ? [[a * a, (a * r) / q, a], [1, r / q, a]]
    : band.type === HIGH_SHELF ? [[a, (a * r) / q, a * a], [a, r / q, 1]]
    : band.type === TILT ? [[1, a, 0], [a, 1, 0]]
    : [[1, a / q, 1], [1, 1 / (a * q), 1]];
  return 10 * Math.log10(power(n!, d!, x));
}

/**
 * The curve of all the bands that are on, at each frequency. `at` says what gain each moving
 * band is shown at: where it is set (0), the full reach of its range (1), or so many dB away.
 */
export function curve(p: readonly number[], frequencies: ArrayLike<number>, at: (band: number, b: Band) => number): Float32Array {
  const out = new Float32Array(frequencies.length);
  for (let i = 0; i < BANDS; i++) {
    const band = bandAt(p, i);
    if (!band.on) continue;
    const db = moves(band) ? Math.max(-24, Math.min(24, band.db + at(i, band))) : band.db;
    for (let k = 0; k < out.length; k++) out[k]! += responseDb(band, frequencies[k]!, db);
  }
  return out;
}

const NAMES = ['bell', 'low shelf', 'high shelf', 'low cut', 'high cut', 'tilt'];

export function describeBand(band: Band, i: number): { title: string; says: string } {
  const title = `Band ${i + 1}, ${moves(band) ? 'dynamic ' : ''}${NAMES[band.type]}`;
  if (isCut(band.type)) return { title, says: `Cuts ${band.slope} dB an octave` };
  if (!moves(band)) return { title, says: 'Steady. Give it a range to move with the level' };
  return { title, says: `${band.range < 0 ? 'Dips' : 'Lifts'} up to ${Math.abs(band.range).toFixed(1)} dB when this part is loud` };
}
