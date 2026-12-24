// The demo song, "Sunrise on Third Mainland": thirty-two sounds, placed and moving, with most of
// the plugins at work. Everything in it is made here.
import { drum, pluck, rattle, sing, struck, talking, tone, type Loop } from './demo/synth.ts';
import { RATE } from './audio/engine.ts';

export const DEMO_BPM = 100;
const BEAT = 60 / DEMO_BPM;
/** Every part is a loop of four bars. */
export const LOOP_BARS = 4;
export const LOOP = Math.round(LOOP_BARS * 4 * BEAT * RATE);
/** Intro, verse, hook, outro: where each starts, in bars. */
export const SECTIONS: [string, number][] = [['Dawn', 0], ['Traffic', 4], ['Third Mainland', 12], ['Home', 20]];
export const DEMO_BARS = 24;

/** When a sixteenth of the loop falls, with the off ones a little late. */
const step = (n: number) => (n + (n % 2 ? 0.14 : 0)) * (BEAT / 4);

export interface DemoPart {
  name: string;
  /** The bars it plays in, from and to, fours at a time. */
  plays: [number, number][];
  render: () => Loop;
}

const loop = (write: (out: Loop) => void) => (): Loop => {
  const out = new Float32Array(LOOP);
  write(out);
  return out;
};

/** A part played from a pattern of sixteen steps a bar; `x` strikes, a digit is its strength. */
function pattern(bars: string[], hit: (out: Loop, at: number, level: number, n: number) => void): () => Loop {
  return loop((out) => {
    for (let bar = 0; bar < LOOP_BARS; bar++) {
      [...bars[bar % bars.length]!.replaceAll(' ', '')].forEach((c, i) => {
        if (c !== '.') hit(out, step(bar * 16 + i), c === 'x' ? 1 : Number(c) / 9, bar * 16 + i);
      });
    }
  });
}

/** Notes as [sixteenth, note, sixteenths]. */
function melody(notes: [number, number, number][], play: (out: Loop, at: number, midi: number, seconds: number, n: number) => void): () => Loop {
  return loop((out) => notes.forEach(([at, midi, long], n) => play(out, step(at), midi, long * (BEAT / 4) * 0.92, n)));
}

// Four bars in A minor: Am, F, C, G.
const ROOTS = [45, 41, 48, 43];
const CHORDS = [[57, 60, 64], [57, 60, 65], [55, 60, 64], [55, 59, 62]];

const BELL: [number, number, number][] = [[1, 1, 0.12], [2.76, 0.5, 0.07], [5.4, 0.25, 0.04]];
const WOOD: [number, number, number][] = [[1, 1, 0.025], [2.3, 0.4, 0.012]];
const BAR: [number, number, number][] = [[1, 1, 0.35], [3.93, 0.3, 0.06], [9.2, 0.1, 0.02]];

/** The same figure over each chord. `shape` gives [sixteenth, which note of the chord, octaves, length]. */
const overChords = (shape: [number, number, number, number][]): [number, number, number][] =>
  CHORDS.flatMap((chord, bar) => shape.map(([at, which, octave, long]): [number, number, number] => [bar * 16 + at, chord[which]! + 12 * octave, long]));

const HOOK: [number, number, number][] = [
  [0, 76, 3], [3, 76, 3], [6, 74, 2], [8, 72, 4], [14, 69, 2],
  [16, 72, 3], [19, 72, 3], [22, 74, 2], [24, 76, 6],
  [32, 79, 3], [35, 76, 3], [38, 74, 2], [40, 76, 4], [46, 72, 2],
  [48, 74, 3], [51, 71, 3], [54, 72, 2], [56, 69, 7],
];
const ANSWER: [number, number, number][] = [[10, 64, 2], [12, 67, 3], [26, 65, 2], [28, 69, 4], [42, 64, 2], [44, 67, 3], [58, 67, 2], [60, 62, 4]];
const HORNS: [number, number, number][] = [[6, 0, 2], [11, 1, 2], [13, 0, 3]].flatMap(([at, up, long]) =>
  CHORDS.map((chord, bar): [number, number, number] => [bar * 16 + at!, chord[up! + 1]! + 12, long!]));
const VOWEL_RUN = ['o', 'e', 'a', 'o', 'a', 'i', 'o', 'a'] as const;

const ALL: [number, number][] = [[0, 24]];
const FROM_VERSE: [number, number][] = [[4, 24]];
const VERSE_AND_HOOK: [number, number][] = [[4, 20]];
const HOOK_ONLY: [number, number][] = [[12, 20]];

const rhythm = (name: string, plays: [number, number][], render: () => Loop): DemoPart => ({ name, plays, render });

export const DEMO_PARTS: DemoPart[] = [
  rhythm('Kick', FROM_VERSE, pattern(['x.....5.x.x.....', 'x.....5.x.x...4.'], (o, at, l) => drum(o, at, 0.6 * l, 140, 48, 0.11))),
  rhythm('Rim', VERSE_AND_HOOK, pattern(['....x.......x...', '....x..3....x.3.'], (o, at, l) => struck(o, at, 0.42 * l, 1700, WOOD))),
  rhythm('Clap', HOOK_ONLY, pattern(['....x.......x...'], (o, at, l) => [0, 0.011, 0.023].forEach((d, k) => rattle(o, at + d, 0.4 * l, 900, 3500, 0.001, k === 2 ? 0.05 : 0.008, 11 + k)))),
  rhythm('Closed hat', FROM_VERSE, pattern(['6.9.6.9.6.9.6.9.'], (o, at, l) => rattle(o, at, 0.36 * l, 6000, 14000, 0.001, 0.018, 21))),
  rhythm('Open hat', HOOK_ONLY, pattern(['..x...x...x...x.'], (o, at, l) => rattle(o, at, 0.22 * l, 5000, 13000, 0.002, 0.11, 31))),
  rhythm('Shekere', ALL, pattern(['9355935593559357', '9355935593959357'], (o, at, l) => rattle(o, at, 0.38 * l, 3000, 9000, 0.012, 0.03, 41))),
  rhythm('Agogo', ALL, pattern(['x..x..x.....x...', '..x...x...x.....'], (o, at, l, n) => struck(o, at, 0.22 * l, n % 16 < 8 ? 1180 : 890, BELL))),
  rhythm('Clave', ALL, pattern(['x..x..x...x.x...', '..x.x...x..x..x.'], (o, at, l) => struck(o, at, 0.28 * l, 2450, WOOD))),
  rhythm('Conga low', ALL, pattern(['......x.......xx', '......x.....x.x.'], (o, at, l) => drum(o, at, 0.3 * l, 260, 180, 0.09, 0.35))),
  rhythm('Conga high', ALL, pattern(['..x..5....x..5..'], (o, at, l) => drum(o, at, 0.22 * l, 420, 310, 0.06, 0.4))),
  rhythm('Gangan', ALL, loop((o) => {
    const says: [number, number, number, number][] = [[2, 50, 57, 0.28], [6, 57, 55, 0.2], [8, 55, 62, 0.34], [13, 60, 52, 0.3], [34, 52, 59, 0.28], [38, 59, 59, 0.15], [40, 55, 50, 0.4], [50, 57, 64, 0.22], [53, 62, 57, 0.22], [56, 50, 57, 0.45], [61, 57, 57, 0.15], [63, 55, 62, 0.2]];
    for (const [at, from, to, long] of says) talking(o, step(at), 0.34, from, to, long);
  })),
  rhythm('Iya ilu', FROM_VERSE, pattern(['x.........5.....', '..........x...5.'], (o, at, l) => drum(o, at, 0.4 * l, 115, 82, 0.2, 0.15))),
  rhythm('Sakara', VERSE_AND_HOOK, pattern(['..6.x...6.6.x..6'], (o, at, l) => { drum(o, at, 0.18 * l, 640, 520, 0.03, 0.5); rattle(o, at, 0.05 * l, 2000, 6000, 0.001, 0.02, 51); })),
  rhythm('Bass', ALL, melody(ROOTS.flatMap((root, bar) => ([[0, 0, 3], [3, 0, 2], [6, 12, 2], [8, 7, 3], [11, 10, 1], [12, 12, 2], [14, 7, 2]] as const).map(([at, up, long]): [number, number, number] => [bar * 16 + at, root + up - 12, long])),
    (o, at, midi, seconds) => tone(o, at, 0.17, midi, seconds, { attack: 0.008, release: 0.05, bright: 0.45 }))),
  rhythm('Guitar left', FROM_VERSE, melody(overChords([[0, 0, 1, 2], [3, 1, 1, 2], [6, 2, 1, 2], [8, 1, 1, 1], [10, 2, 1, 2], [14, 1, 1, 2]]),
    (o, at, midi, seconds) => pluck(o, at, 0.4, midi, seconds + 0.2, 0.75))),
  rhythm('Guitar right', VERSE_AND_HOOK, melody(overChords([[2, 2, 1, 1], [4, 0, 2, 2], [7, 2, 1, 1], [11, 1, 1, 1], [13, 0, 2, 2]]),
    (o, at, midi, seconds) => pluck(o, at, 0.34, midi, seconds + 0.12, 0.9))),
  rhythm('Lead guitar', [[8, 12], [20, 24]], melody([[0, 81, 2], [2, 79, 2], [4, 76, 4], [18, 77, 2], [20, 81, 4], [32, 79, 2], [34, 76, 2], [36, 72, 6], [50, 74, 2], [52, 71, 4], [58, 69, 5]],
    (o, at, midi, seconds) => pluck(o, at, 0.3, midi, seconds + 0.3, 0.7))),
  rhythm('Keys', FROM_VERSE, melody(overChords([[0, 0, 0, 3], [0, 1, 0, 3], [0, 2, 0, 3], [7, 0, 0, 2], [7, 1, 0, 2], [7, 2, 0, 2]]),
    (o, at, midi, seconds) => struck(o, at, 0.07, 440 * 2 ** ((midi - 69) / 12), [[1, 1, seconds], [2, 0.35, seconds * 0.5], [4.01, 0.12, 0.08]]))),
  rhythm('Organ', HOOK_ONLY, melody(overChords([[0, 0, 1, 14], [0, 2, 1, 14]]),
    (o, at, midi, seconds) => tone(o, at, 0.045, midi, seconds, { attack: 0.02, release: 0.1, bright: 0.7, vibrato: 0.004 }))),
  rhythm('Pad', ALL, melody(overChords([[0, 0, 0, 16], [0, 1, 0, 16], [0, 2, 0, 16]]),
    (o, at, midi, seconds) => { tone(o, at, 0.03, midi, seconds, { attack: 0.7, release: 0.6, bright: 0.5, detune: 0.0025 }); tone(o, at, 0.03, midi, seconds, { attack: 0.7, release: 0.6, bright: 0.5, detune: -0.0025 }); })),
  rhythm('Trumpet', HOOK_ONLY, melody(HORNS, (o, at, midi, seconds) => tone(o, at, 0.085, midi + 12, seconds, { attack: 0.025, release: 0.06, bright: 0.85, swell: 0.12, vibrato: 0.006 }))),
  rhythm('Sax', HOOK_ONLY, melody(HORNS, (o, at, midi, seconds) => tone(o, at, 0.11, midi, seconds, { attack: 0.04, release: 0.08, bright: 0.65, swell: 0.18, vibrato: 0.008 }))),
  rhythm('Trombone', HOOK_ONLY, melody(HORNS, (o, at, midi, seconds) => tone(o, at, 0.11, midi - 12, seconds, { attack: 0.05, release: 0.09, bright: 0.7, swell: 0.2 }))),
  rhythm('Lead voice', VERSE_AND_HOOK, melody(HOOK, (o, at, midi, seconds, n) => sing(o, at, 0.11, midi - 12, seconds, VOWEL_RUN[n % 8]!, 1.02, 2))),
  rhythm('Answer voice', VERSE_AND_HOOK, melody(ANSWER, (o, at, midi, seconds, n) => sing(o, at, 0.22, midi - 12, seconds, VOWEL_RUN[(n + 3) % 8]!, 0.92, 5))),
  rhythm('Choir high', HOOK_ONLY, melody(overChords([[0, 2, 1, 6], [8, 2, 1, 7]]), (o, at, midi, seconds) => sing(o, at, 0.11, midi, seconds, 'a', 1.15, 7))),
  rhythm('Choir middle', HOOK_ONLY, melody(overChords([[0, 1, 1, 6], [8, 1, 1, 7]]), (o, at, midi, seconds) => sing(o, at, 0.11, midi, seconds, 'a', 1, 11))),
  rhythm('Choir low', HOOK_ONLY, melody(overChords([[0, 0, 0, 6], [8, 0, 0, 7]]), (o, at, midi, seconds) => sing(o, at, 0.13, midi, seconds, 'o', 0.86, 13))),
  rhythm('Balafon', [[0, 4], [20, 24]], melody(overChords([[0, 0, 1, 2], [3, 1, 1, 2], [6, 2, 1, 2], [10, 1, 1, 2], [12, 0, 2, 3]]),
    (o, at, midi) => struck(o, at, 0.14, 440 * 2 ** ((midi - 69) / 12), BAR))),
  rhythm('Flute', [[0, 4], [20, 24]], melody([[8, 81, 6], [24, 84, 5], [40, 79, 8], [52, 76, 4], [56, 81, 8]],
    (o, at, midi, seconds) => tone(o, at, 0.07, midi, seconds, { attack: 0.09, release: 0.2, bright: 0.25, vibrato: 0.01 }))),
  rhythm('Conductor whistle', [[4, 8], [16, 20]], loop((o) => {
    for (const at of [30, 31, 62]) struck(o, step(at), 0.07, 2900, [[1, 1, 0.09], [1.012, 0.8, 0.09]]);
  })),
  rhythm('Danfo horn', [[4, 8], [12, 16], [20, 24]], loop((o) => {
    for (const [at, long] of [[44, 0.14], [47, 0.34]] as const) {
      for (const midi of [63, 68]) tone(o, step(at), 0.07, midi, long, { attack: 0.01, release: 0.04, bright: 0.9 });
    }
  })),
];
