// The demo's instruments, made from arithmetic. Each writes a note into a loop at a time in
// seconds; what runs past the end comes round to the start, so that the loop has no seam.
import { RATE } from '../audio/engine.ts';

export type Loop = Float32Array<ArrayBuffer>;

/** The same noise every time, from -1 to 1. */
export function noise(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x80000000 - 1;
  };
}

/** Adds `seconds` of a sound to the loop from `at`, `value(i, t)` giving it from its own start. */
function add(loop: Loop, at: number, seconds: number, value: (i: number, t: number) => number): void {
  const from = Math.round(at * RATE), n = Math.round(seconds * RATE);
  const fade = Math.min(240, n >> 2);
  for (let i = 0; i < n; i++) {
    const ramp = i < 24 ? i / 24 : i > n - fade ? (n - i) / fade : 1;
    loop[(from + i) % loop.length]! += ramp * value(i, i / RATE);
  }
}

const TAU = 2 * Math.PI;
export const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** A struck skin: a sine whose pitch falls from `from` to `to`, with a slap of noise. */
export function drum(loop: Loop, at: number, level: number, from: number, to: number, ring: number, slap = 0.2): void {
  let phase = 0;
  const hiss = noise(Math.round(at * 997) + 3);
  add(loop, at, ring * 4, (_, t) => {
    phase += (TAU * (to + (from - to) * Math.exp(-t * 35))) / RATE;
    return level * (Math.sin(phase) * Math.exp(-t / ring) + slap * hiss() * Math.exp(-t * 140));
  });
}

/** The talking drum: its pitch is squeezed from one note to another while it sounds. */
export function talking(loop: Loop, at: number, level: number, from: number, to: number, seconds: number): void {
  let phase = 0;
  const hiss = noise(Math.round(at * 1009) + 5);
  add(loop, at, seconds, (_, t) => {
    const squeeze = Math.min(1, t / (0.6 * seconds));
    const f = hz(from) * 2 ** (((to - from) / 12) * squeeze * squeeze * (3 - 2 * squeeze));
    phase += (TAU * f) / RATE;
    const env = Math.exp(-t / (0.45 * seconds));
    return level * env * (Math.sin(phase) + 0.45 * Math.sin(1.59 * phase) * Math.exp(-t * 18) + 0.25 * Math.sin(2.14 * phase) * Math.exp(-t * 25) + 0.15 * hiss() * Math.exp(-t * 120));
  });
}

/** Noise through a band, for shakers, hats, claps and the like. `attack` and `ring` in seconds. */
export function rattle(loop: Loop, at: number, level: number, low: number, high: number, attack: number, ring: number, seed: number): void {
  const hiss = noise(seed + Math.round(at * 991));
  const lp = 1 - Math.exp((-TAU * high) / RATE), hp = 1 - Math.exp((-TAU * low) / RATE);
  let a = 0, b = 0, c = 0, d = 0;
  add(loop, at, attack + ring * 5, (_, t) => {
    const x = hiss();
    a += lp * (x - a);
    b += lp * (a - b);
    c += hp * (b - c);
    d += hp * (b - c - d);
    const env = t < attack ? t / attack : Math.exp(-(t - attack) / ring);
    return 2 * level * env * (b - c - d);
  });
}

/** Metal or wood struck: a few partials, each dying at its own rate. */
export function struck(loop: Loop, at: number, level: number, f: number, partials: [number, number, number][]): void {
  const long = Math.max(...partials.map((p) => p[2]));
  add(loop, at, long * 5, (_, t) => {
    let v = 0;
    for (const [ratio, amount, ring] of partials) v += amount * Math.sin(TAU * f * ratio * t) * Math.exp(-t / ring);
    return level * v;
  });
}

/** A plucked string after Karplus and Strong: a burst going round a delay that loses treble. */
export function pluck(loop: Loop, at: number, level: number, midi: number, seconds: number, bright: number): void {
  const period = RATE / hz(midi);
  const size = Math.floor(period - 0.5), part = period - 0.5 - size;
  const line = new Float32Array(size + 2);
  const hiss = noise(midi * 131 + Math.round(at * 977));
  let held = 0;
  for (let i = 0; i < size; i++) line[i] = held += bright * (hiss() - held);
  let write = 0, last = 0;
  add(loop, at, seconds, () => {
    const a = line[write]!, b = line[(write + 1) % (size + 1)]!;
    const read = a + part * (b - a);
    const out = 0.498 * (read + last);
    last = read;
    line[(write + size) % (size + 1)] = out;
    write = (write + 1) % (size + 1);
    return level * out;
  });
}

/** A held tone from its harmonics: `bright` is how slowly they fall away. */
export function tone(loop: Loop, at: number, level: number, midi: number, seconds: number, shape: { attack: number; release: number; bright: number; vibrato?: number; swell?: number; detune?: number }): void {
  const f = hz(midi);
  const count = Math.min(24, Math.floor(9000 / f));
  let phase = 0;
  add(loop, at, seconds + shape.release, (_, t) => {
    const vib = shape.vibrato ? shape.vibrato * Math.sin(TAU * 5.3 * t) * Math.min(1, t * 3) : 0;
    phase += (TAU * f * (1 + vib + (shape.detune ?? 0))) / RATE;
    const env = Math.min(1, t / shape.attack) * (t > seconds ? Math.max(0, 1 - (t - seconds) / shape.release) : 1);
    const open = shape.bright * (shape.swell ? Math.min(1, 0.4 + t / shape.swell) : 1);
    let v = 0, a = 1;
    for (let k = 1; k <= count; k++, a *= open) v += (a / k) * Math.sin(k * phase);
    return level * env * v;
  });
}

// The first three formants of sung vowels, in Hz, after Peterson and Barney's measurements.
const VOWELS = { a: [730, 1090, 2440], e: [530, 1840, 2480], i: [270, 2290, 3010], o: [570, 840, 2410], u: [300, 870, 2240] };

/** A sung vowel: a pulse train through three resonances. No words. */
export function sing(loop: Loop, at: number, level: number, midi: number, seconds: number, vowel: keyof typeof VOWELS, size = 1, seed = 1): void {
  const f = hz(midi);
  const bands = VOWELS[vowel].map((centre, k) => {
    const r = Math.exp((-Math.PI * (60 + 30 * k)) / RATE);
    const c = 2 * r * Math.cos((TAU * centre * size) / RATE);
    return { c, r2: r * r, gain: (1 - r) * [1, 0.6, 0.35][k]!, y1: 0, y2: 0 };
  });
  const breath = noise(seed * 7919 + Math.round(at * 983));
  let phase = 0, last = 0;
  add(loop, at, seconds + 0.08, (_, t) => {
    const scoop = 1 - 0.03 * Math.exp(-t * 22);
    const vib = 0.012 * Math.sin(TAU * (5.4 + 0.1 * seed) * t) * Math.min(1, Math.max(0, t - 0.15) * 4);
    phase += (f * scoop * (1 + vib)) / RATE;
    phase -= Math.floor(phase);
    // The glottis: air builds, then shuts quickly.
    const flow = phase < 0.6 ? 0.5 - 0.5 * Math.cos((Math.PI * phase) / 0.6) : Math.max(0, Math.cos((Math.PI * (phase - 0.6)) / 0.5));
    const source = (flow - last) * 12 + 0.02 * breath();
    last = flow;
    let v = 0;
    for (const b of bands) {
      const y = source + b.c * b.y1 - b.r2 * b.y2;
      b.y2 = b.y1;
      b.y1 = y;
      v += b.gain * y;
    }
    const env = Math.min(1, t / 0.035) * (t > seconds ? Math.max(0, 1 - (t - seconds) / 0.08) : 1);
    return level * env * v * 2.2;
  });
}
