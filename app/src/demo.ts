// A short song made from arithmetic, so that there is something to hear before importing:
// a speech-like voice that stops and starts over a pad, a bass, a plucked line and a shaker.
// Nothing here is recorded, so it can be shared freely.

const RATE = 48000;
export const DEMO_SECONDS = 24;

export interface DemoTrack {
  name: string;
  channels: Float32Array<ArrayBuffer>[];
}

/** The same numbers every time. */
function noise(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state >>> 8) / 8388608 - 1;
  };
}

const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);
// Two seconds of each: A minor, F, C, G.
const CHORDS = [[57, 60, 64], [53, 57, 60], [55, 60, 64], [55, 59, 62]];
const chordAt = (t: number) => CHORDS[Math.floor(t / 2) % CHORDS.length]!;

/** When the voice talks, in seconds. */
export const PHRASES: [number, number][] = [[2, 6.5], [8.5, 13], [15.5, 21]];

// Vowels as pairs of formant frequencies.
const VOWELS = [[730, 1090], [270, 2290], [530, 1840], [570, 840], [300, 870]];

/**
 * A buzz at speaking pitch through two resonances that change with each syllable, with a
 * burst of noise for some consonants. It is not words, but it starts, stops and sits where
 * speech does.
 */
function voice(out: Float32Array): void {
  const random = noise(7);
  const bands = [0, 1].map(() => ({ y1: 0, y2: 0 }));
  let phase = 0;
  for (const [from, to] of PHRASES) {
    let at = Math.round(from * RATE);
    const end = Math.round(to * RATE);
    while (at < end) {
      const length = Math.min(end - at, Math.round(RATE * (0.16 + 0.08 * (random() + 1) / 2)));
      const vowel = VOWELS[Math.floor(((random() + 1) / 2) * VOWELS.length) % VOWELS.length]!;
      const pitch = 115 + 20 * random() - 25 * ((at / RATE - from) / (to - from));
      const consonant = random() > 0.2;
      const poles = vowel.map((f) => {
        const r = Math.exp((-Math.PI * 110) / RATE);
        return { a1: 2 * r * Math.cos((2 * Math.PI * f) / RATE), a2: -r * r };
      });
      for (let i = 0; i < length; i++) {
        phase = (phase + pitch / RATE) % 1;
        const source = 1 - 2 * phase;
        let sum = 0;
        poles.forEach((p, k) => {
          const band = bands[k]!;
          const y = 0.02 * source + p.a1 * band.y1 + p.a2 * band.y2;
          band.y2 = band.y1;
          band.y1 = y;
          sum += y;
        });
        const shape = Math.sin((Math.PI * (i + 0.5)) / length) ** 0.6;
        const burst = consonant && i < 0.03 * RATE ? 0.05 * random() * Math.sin((Math.PI * i) / (0.03 * RATE)) : 0;
        out[at + i] = 0.012 * sum * shape + burst;
      }
      at += length;
    }
  }
}

/** Chords of soft harmonics, a little out of tune between the two sides. */
function pad(left: Float32Array, right: Float32Array): void {
  for (let i = 0; i < left.length; i++) {
    const t = i / RATE;
    const within = t % 2;
    const swell = Math.min(1, within / 0.3, (2 - within) / 0.3);
    let l = 0;
    let r = 0;
    for (const note of chordAt(t)) {
      for (let h = 1; h <= 4; h++) {
        l += Math.sin(2 * Math.PI * hz(note) * 0.998 * h * t) / (h * h);
        r += Math.sin(2 * Math.PI * hz(note) * 1.002 * h * t) / (h * h);
      }
    }
    left[i] = 0.045 * swell * l;
    right[i] = 0.045 * swell * r;
  }
}

function bass(out: Float32Array): void {
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    const beat = t % 0.5;
    const f = hz(chordAt(t)[0]! - 24);
    const shape = Math.min(1, beat / 0.005) * Math.exp(-4 * beat) * Math.min(1, (0.5 - beat) / 0.02);
    out[i] = 0.22 * shape * (Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(4 * Math.PI * f * t));
  }
}

function pluck(out: Float32Array): void {
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    const step = Math.floor(t / 0.25);
    const within = t - step * 0.25;
    const note = chordAt(t)[[0, 1, 2, 1][step % 4]!]! + 12;
    const shape = Math.min(1, within / 0.002) * Math.exp(-18 * within);
    let sum = 0;
    for (let h = 1; h <= 6; h++) sum += Math.sin(2 * Math.PI * hz(note) * h * within) / h;
    out[i] = 0.09 * shape * sum;
  }
}

function shaker(out: Float32Array): void {
  const random = noise(11);
  let previous = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    const within = t % 0.25;
    const white = random();
    const loud = Math.floor(t / 0.25) % 2 ? 1 : 0.45;
    out[i] = 0.06 * loud * (white - previous) * Math.exp(-45 * within) * Math.min(1, within / 0.004);
    previous = white;
  }
}

export function demoTracks(): DemoTrack[] {
  const frames = DEMO_SECONDS * RATE;
  const mono = (name: string, make: (out: Float32Array) => void): DemoTrack => {
    const out = new Float32Array(frames);
    make(out);
    return { name, channels: [out] };
  };
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);
  pad(left, right);
  return [mono('voice', voice), { name: 'pad', channels: [left, right] }, mono('bass', bass), mono('pluck', pluck), mono('shaker', shaker)];
}
