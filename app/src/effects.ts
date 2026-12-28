// The effects and their controls. A control's place in the list is the number's place in what
// the engine is sent (engine/effects/chain.h).

import { bandAt, BANDS, CHANNELS, FIELDS, isCut, moves, REST, TILT, TYPES, type Field } from './contour.ts';

export const FX = ['eq', 'cut', 'compressor', 'saturator', 'delay', 'reverb', 'contour', 'danfo', 'lagoon', 'harmattan', 'giveway', 'mainland', 'suya', 'palmwine', 'gangan', 'owambe', 'keke', 'festac', 'goslow', 'oriki', 'gate', 'deesser', 'bedeq'] as const;
export type FxType = (typeof FX)[number];
/** Contour, with sixteen bands, has the most numbers. */
export const PARAMS = BANDS * FIELDS.length;

/** Third Mainland's places in the list of its numbers. */
export const MAINLAND = { threshold: 0, ratio: 1, attack: 2, release: 3, makeUp: 4, skip: 5, mix: 6, own: 7 } as const;

/** A knob that steps through named settings, held as their place in the list. */
const stepped = (label: string, names: readonly string[], initial: number): Control =>
  ({ label, min: 0, max: names.length - 1, step: 1, initial, format: (v) => names[Math.round(v)]! });

const signed = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`;

const degrees = (v: number) => `${v.toFixed(0)}°`;

/** Palmwine's places in the list of its numbers. */
export const PALMWINE = {
  lowBoost: 0, lowCut: 1, lowPitch: 2, output: 3, highBoost: 4, width: 5, highPitch: 6, highCut: 7, cutAt: 8, valve: 9,
} as const;

const marks = (label: string, initial = 0): Control =>
  ({ label, min: 0, max: 10, step: 0.1, initial, format: (v) => v.toFixed(1) });

/** Suya's places in the list of its numbers. */
export const SUYA = { high: 0, mid: 1, low: 2, splitLow: 3, splitHigh: 4, pepper: 5, curve: 6, blend: 7, output: 8 } as const;

const heat = (label: string): Control => ({ label, min: 0, max: 36, step: 0.5, initial: 6, format: (v) => `${v.toFixed(0)} dB` });

/** Give Way's places in the list of its numbers. */
export const GIVE = { down: 0, dip: 1, pitch: 2, aside: 3, sense: 4, hold: 5, in: 6, back: 7 } as const;

/** Eko's times as note values, in quarter notes; the first leaves Time in milliseconds. */
export const NOTES: { label: string; quarters: number }[] = [
  { label: 'ms', quarters: 0 },
  ...(
    [['1/32', 0.125], ['1/16T', 1 / 6], ['1/16', 0.25], ['1/8T', 1 / 3], ['1/16.', 0.375], ['1/8', 0.5], ['1/4T', 2 / 3],
      ['1/8.', 0.75], ['1/4', 1], ['1/4.', 1.5], ['1/2', 2], ['1/1', 4]] as const
  ).map(([label, quarters]) => ({ label, quarters })),
];

/** Eko's places in the list of its numbers. */
export const EKO = {
  time: 0, feedback: 1, blend: 2, turn: 3, tone: 4, repeats: 5, bass: 6, drift: 7, dirt: 8, rise: 9, away: 10,
  duck: 11, blur: 12, jump: 13, note: 14,
} as const;

/** Oriki's places in the list of its numbers: the knobs, then a switch for each note from C. */
export const ORIKI = { speed: 0, human: 1, vibrato: 2, throat: 3, breath: 4, blend: 5, off: 6, key: 18 } as const;

export const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'] as const;

/** The keys a song can be in. */
export const KEYS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'].flatMap((k) => [`${k} major`, `${k} minor`]);

/**
 * The notes of a key, as a bit for each from C. A key is named as the song names it, "D major"
 * or "Bb minor" (the natural minor). Without one, every note.
 */
export function keyNotes(key: string | null): number {
  if (!key) return 0xfff;
  const [root, scale] = key.split(' ');
  const flats: Record<string, number> = { Db: 1, Eb: 3, Gb: 6, Ab: 8, Bb: 10 };
  const from = flats[root!] ?? NOTE_NAMES.indexOf(root as (typeof NOTE_NAMES)[number]);
  const steps = scale === 'minor' ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
  return from < 0 ? 0xfff : steps.reduce((mask, s) => mask | (1 << ((from + s) % 12)), 0);
}

/** Go Slow's places in the list of its numbers: sixteen steps, then the rest. */
export const GOSLOW = { steps: 16, smooth: 16, gate: 17, swing: 18, drop: 19, wander: 20, blend: 21, length: 22 } as const;

/** What a step does, in the order the engine counts them (engine/effects/goslow). */
export const MOVES = ['Go', 'Half', 'Stop', 'Back', 'Skip'] as const;

/** How long a step can be, in quarter notes. */
export const STEP_LENGTHS = [
  { label: '1/32', quarters: 0.125 },
  { label: '1/16', quarters: 0.25 },
  { label: '1/8', quarters: 0.5 },
  { label: '1/4', quarters: 1 },
] as const;

/** A step in samples at a tempo, within what the engine keeps room for. Without a tempo, at 120. */
export const stepSamples = (length: number, bpm: number | null): number =>
  Math.max(750, Math.min(72000, Math.round((STEP_LENGTHS[Math.round(length)]!.quarters * 60 * 48000) / (bpm ?? 120))));

/** Keke's places in the list of its numbers. */
export const KEKE = { mode: 0, speed: 1, depth: 2, apart: 3, orbit: 4, feedback: 5, lean: 6, bass: 7, blend: 8, fast: 9, note: 10 } as const;

/** Keke's speeds as note values, in quarter notes to a turn; the first leaves Speed in hertz. */
export const TURNS: { label: string; quarters: number }[] = [
  { label: 'Hz', quarters: 0 },
  ...([['1/16', 0.25], ['1/8', 0.5], ['1/4', 1], ['1/2', 2], ['1/1', 4], ['2/1', 8], ['4/1', 16], ['8/1', 32]] as const)
    .map(([label, quarters]) => ({ label, quarters })),
];

/** How fast a note value turns Keke at a tempo, as far as Speed reaches. */
export const turnHz = (note: number, bpm: number): number =>
  Math.max(0.02, Math.min(10, bpm / 60 / TURNS[note]!.quarters));

/** How long a note value lasts at a tempo, as far as Eko reaches. */
export const noteMs = (note: number, bpm: number): number => Math.min(2000, (60000 * NOTES[note]!.quarters) / bpm);

/** One band of Contour as controls, so that lanes and wires reach each of them. */
function contourBand(i: number): Control[] {
  const name = (what: string) => `Band ${i + 1} ${what}`;
  const list = (values: readonly string[]) => values.map((label, value) => ({ value, label }));
  const control: Record<Field, Omit<Control, 'label' | 'initial'>> = {
    on: { min: 0, max: 1, step: 1, choices: list(['Off', 'On']), format: String },
    type: { min: 0, max: 5, step: 1, choices: list(TYPES), format: String },
    hz: { min: 10, max: 22000, step: 1, log: true, format: hz },
    db: { min: -24, max: 24, step: 0.1, format: db },
    q: { min: 0.1, max: 40, step: 0.01, log: true, format: (v) => `Q ${v < 10 ? v.toFixed(2) : v.toFixed(1)}` },
    slope: { min: 6, max: 48, step: 6, format: (v) => `${v} dB/oct` },
    threshold: { min: -60, max: 0, step: 0.5, format: db },
    range: { min: -24, max: 24, step: 0.5, format: db },
    attack: { min: 0.1, max: 200, step: 0.1, log: true, format: ms },
    release: { min: 5, max: 2000, step: 1, log: true, format: ms },
    channels: { min: 0, max: 4, step: 1, choices: list(CHANNELS), format: String },
  };
  const words: Record<Field, string> = {
    on: 'on', type: 'shape', hz: 'frequency', db: 'gain', q: 'width', slope: 'slope', threshold: 'threshold',
    range: 'range', attack: 'attack', release: 'release', channels: 'channels',
  };
  return FIELDS.map((f) => ({ ...control[f], label: name(words[f]), initial: REST[f] }));
}

/** Whether a control does anything as the effect is set, so that lanes offer only those. */
export function inUse(effect: Effect, k: number): boolean {
  // The note value is a setting of its own, and Time does nothing while one is chosen.
  if (effect.type === 'delay') return k !== EKO.note && !(k === EKO.time && (effect.p[EKO.note] ?? 0) > 0);
  if (effect.type !== 'contour') return true;
  const band = bandAt(effect.p, Math.floor(k / FIELDS.length));
  const field = FIELDS[k % FIELDS.length]!;
  if (!band.on) return false;
  if (field === 'db' || field === 'range') return !isCut(band.type);
  if (field === 'threshold' || field === 'attack' || field === 'release') return moves(band);
  if (field === 'slope') return isCut(band.type);
  if (field === 'q') return band.type !== TILT && !(isCut(band.type) && band.slope === 6);
  return true;
}

export interface Effect {
  type: FxType;
  on: boolean;
  p: number[];
  /** The settings not in use, once A|B has been pressed, and which of the two is in use. */
  b?: number[];
  side?: 'B';
  /** The preset each side was last set from. */
  preset?: string;
  presetB?: string;
  /** Harmattan's loaded room, which takes the place of its tail. */
  room?: RoomRef;
  /** The id of the sound Give Way makes room for. */
  lead?: string | null;
}

/** A loaded impulse response, kept with the song's recordings. */
export interface RoomRef {
  id: string;
  channels: 1 | 2 | 4;
  /** Length at 48 kHz. */
  frames: number;
  name: string;
}

/** Swaps between two settings of an effect. The first swap copies the one in use. */
export function swapSides(e: Effect): void {
  const other = e.b ?? [...e.p];
  e.b = e.p;
  e.p = other;
  [e.preset, e.presetB] = [e.presetB ?? e.preset, e.preset];
  if (e.side) delete e.side;
  else e.side = 'B';
}

export interface Control {
  label: string;
  min: number;
  max: number;
  step: number;
  initial: number;
  /** Frequencies and times move by ratios along the slider. */
  log?: boolean;
  /** Turned clockwise it goes down, as a knob marked "faster" clockwise does. */
  reverse?: boolean;
  /** What the value is multiplied by when shown and typed, as for percentages. */
  shown?: number;
  /** Shown only after More. */
  more?: boolean;
  /** A list to pick from, in place of a slider. */
  choices?: { value: number; label: string }[];
  format: (v: number) => string;
}

const db = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`;
const hz = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)} kHz` : `${Math.round(v)} Hz`);
const percent = (v: number) => `${Math.round(v * 100)}%`;
const number = (v: number) => v.toFixed(1);
const ms = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(2)} s` : v < 10 ? `${v.toFixed(1)} ms` : `${Math.round(v)} ms`);

const gain = (label: string, more = false): Control => ({ label, min: -15, max: 15, step: 0.5, initial: 0, more, format: db });
const freq = (label: string, min: number, max: number, initial: number, more = false): Control =>
  ({ label, min, max, step: 1, initial, log: true, more, format: hz });

export const EFFECTS: Record<FxType, { name: string; controls: Control[] }> = {
  eq: {
    name: 'Tone EQ',
    controls: [
      gain('Low'), gain('Mid'), freq('Mid frequency', 100, 10000, 1000), gain('High'),
      freq('Low frequency', 40, 500, 120, true),
      { label: 'Mid width (Q)', min: 0.3, max: 8, step: 0.1, initial: 1, more: true, format: number },
      freq('High frequency', 2000, 16000, 8000, true),
      gain('Second band', true),
      freq('Second band frequency', 100, 10000, 3000, true),
      { label: 'Second band width (Q)', min: 0.3, max: 8, step: 0.1, initial: 2, more: true, format: number },
    ],
  },
  cut: {
    name: 'Low and high cut',
    controls: [
      { ...freq('Low cut', 20, 1000, 20), format: (v) => (v <= 20 ? 'off' : hz(v)) },
      { ...freq('High cut', 1000, 20000, 20000), format: (v) => (v >= 20000 ? 'off' : hz(v)) },
      {
        label: 'Slope', min: 12, max: 48, step: 12, initial: 12,
        choices: [12, 24, 36, 48].map((value) => ({ value, label: `${value} dB per octave` })), format: String,
      },
    ],
  },
  compressor: {
    name: 'Compressor',
    controls: [
      { label: 'Level', min: -48, max: 0, step: 0.5, initial: -18, format: db },
      { label: 'Ratio', min: 1, max: 12, step: 0.5, initial: 3, format: (v) => `${v} : 1` },
      { label: 'Speed', min: 0, max: 1, step: 0.01, initial: 0.5, shown: 100, format: percent },
      { label: 'Mix', min: 0, max: 1, step: 0.01, initial: 1, shown: 100, format: percent },
      {
        label: 'Type', min: 0, max: 2, step: 1, initial: 0,
        choices: ['Clean', 'FET', 'Opto'].map((label, value) => ({ value, label })), format: String,
      },
      { label: 'Make-up', min: 0, max: 18, step: 0.5, initial: 0, more: true, format: db },
      { label: 'Knee', min: 0, max: 18, step: 1, initial: 6, more: true, format: db },
    ],
  },
  saturator: {
    name: 'Saturation',
    controls: [
      { label: 'Drive', min: 0, max: 30, step: 0.5, initial: 6, format: db },
      { label: 'Mix', min: 0, max: 1, step: 0.01, initial: 1, shown: 100, format: percent },
      { label: 'Output', min: -18, max: 6, step: 0.5, initial: 0, format: db },
    ],
  },
  delay: {
    name: 'Delay',
    controls: [
      { label: 'Time', min: 1, max: 2000, step: 1, initial: 300, log: true, format: (v) => `${Math.round(v)} ms` },
      { label: 'Feedback', min: 0, max: 0.95, step: 0.01, initial: 0.55, shown: 100, format: percent },
      { label: 'Blend', min: 0, max: 1, step: 0.001, initial: 0.3, shown: 100, format: percent },
      { label: 'Turn', min: -180, max: 180, step: 1, initial: 72, format: (v) => `${Math.round(v)}° each` },
      { label: 'Tone', min: 500, max: 20000, step: 1, initial: 5000, log: true, format: hz },
      { label: 'Repeats', min: 1, max: 16, step: 1, initial: 6, format: (v) => String(Math.round(v)) },
      { label: 'Bass cut', min: 20, max: 1000, step: 1, initial: 20, log: true, format: (v) => (v <= 20 ? 'off' : hz(v)) },
      { label: 'Drift', min: 0, max: 1, step: 0.01, initial: 0, format: (v) => `${Math.round(25 * v)} cents` },
      { label: 'Dirt', min: 0, max: 1, step: 0.01, initial: 0, shown: 100, format: percent },
      { label: 'Rise', min: -45, max: 45, step: 1, initial: 0, format: (v) => `${Math.round(v)}° each` },
      { label: 'Drift away', min: 1, max: 2, step: 0.01, initial: 1, format: (v) => `×${v.toFixed(2)} each` },
      { label: 'Duck', min: 0, max: 24, step: 0.5, initial: 0, format: (v) => (v ? `-${v} dB` : 'off') },
      { label: 'Blur', min: 0, max: 1, step: 0.01, initial: 0, shown: 100, format: percent },
      {
        label: 'Time change', min: 0, max: 1, step: 1, initial: 0,
        choices: ['Glide', 'Jump'].map((label, value) => ({ value, label })), format: String,
      },
      {
        label: 'Note', min: 0, max: NOTES.length - 1, step: 1, initial: 0,
        choices: NOTES.map((n, value) => ({ value, label: n.label })), format: String,
      },
    ],
  },
  reverb: {
    name: 'Room reverb',
    controls: [{ label: 'Send', min: -48, max: 0, step: 0.5, initial: -18, format: db }],
  },
  contour: {
    name: 'Parametric EQ',
    controls: Array.from({ length: BANDS }, (_, i) => contourBand(i)).flat(),
  },
  // In the order of engine/effects/danfo/danfo.h.
  danfo: {
    name: 'FET compressor',
    controls: [
      { label: 'Drive', min: 0, max: 36, step: 0.5, initial: 12, format: (v) => `+${v} dB in` },
      { label: 'Output', min: -36, max: 0, step: 0.5, initial: -8, format: (v) => `${v} dB` },
      { label: 'Attack', min: 20, max: 800, step: 1, initial: 200, log: true, reverse: true, format: (v) => `${v} µs` },
      { label: 'Release', min: 50, max: 1100, step: 1, initial: 250, log: true, reverse: true, format: ms },
      {
        label: 'Ratio', min: 0, max: 4, step: 1, initial: 0,
        choices: ['4', '8', '12', '20', 'All'].map((label, value) => ({ value, label })), format: String,
      },
      { label: 'Mix', min: 0, max: 1, step: 0.01, initial: 1, shown: 100, format: percent },
      // Below 20 Hz the detector hears everything.
      { label: 'Bass skip', min: 19, max: 300, step: 1, initial: 19, log: true, format: (v) => (v < 20 ? 'off' : hz(v)) },
      { label: 'Iron', min: 0, max: 1, step: 0.01, initial: 0.3, shown: 100, format: percent },
    ],
  },
  // In the order of engine/effects/lagoon/lagoon.h.
  lagoon: {
    name: 'Optical compressor',
    controls: [
      { label: 'Squeeze', min: 0, max: 100, step: 1, initial: 40, format: (v) => String(v) },
      { label: 'Gain', min: 0, max: 40, step: 0.5, initial: 3, format: (v) => `+${v} dB` },
      {
        label: 'Mode', min: 0, max: 1, step: 1, initial: 0,
        choices: ['Level', 'Limit'].map((label, value) => ({ value, label })), format: String,
      },
      {
        label: 'Detector', min: 0, max: 1, step: 1, initial: 0,
        choices: ['Flat', 'Speech'].map((label, value) => ({ value, label })), format: String,
      },
      { label: 'Mix', min: 0, max: 1, step: 0.01, initial: 1, shown: 100, format: percent },
      { label: 'Valve', min: 0, max: 1, step: 0.01, initial: 0.3, shown: 100, format: percent },
    ],
  },
  // In the order of engine/effects/harmattan/harmattan.h, then where it goes and how much is sent.
  giveway: {
    name: 'Ducking',
    controls: [
      { label: 'Turn down', min: -18, max: 0, step: 0.5, initial: -3, format: db },
      { label: 'Dip', min: -15, max: 0, step: 0.5, initial: -5, format: db },
      { label: 'Dip pitch', min: 500, max: 6000, step: 10, initial: 2200, log: true, format: hz },
      { label: 'Move aside', min: 0, max: 60, step: 1, initial: 24, format: (v) => `${Math.round(v)}°` },
      { label: 'Sense', min: -60, max: -10, step: 1, initial: -40, format: db },
      { label: 'Hold', min: 0, max: 1000, step: 10, initial: 200, format: (v) => `${Math.round(v)} ms` },
      { label: 'Gives in', min: 5, max: 200, step: 1, initial: 40, format: (v) => `${Math.round(v)} ms` },
      { label: 'Comes back', min: 50, max: 2000, step: 10, initial: 350, format: (v) => `${Math.round(v)} ms` },
    ],
  },
  mainland: {
    name: 'Bus compressor',
    controls: [
      { label: 'Threshold', min: -40, max: 0, step: 0.5, initial: -18, format: db },
      stepped('Ratio', ['1.5 : 1', '2 : 1', '4 : 1', '10 : 1'], 2),
      stepped('Attack', ['0.1 ms', '0.3 ms', '1 ms', '3 ms', '10 ms', '30 ms'], 4),
      stepped('Release', ['0.1 s', '0.3 s', '0.6 s', '1.2 s', 'Auto'], 4),
      { label: 'Make-up', min: 0, max: 20, step: 0.5, initial: 0, format: (v) => `+${v.toFixed(1)} dB` },
      { label: 'Bass skip', min: 20, max: 500, step: 1, initial: 90, log: true, format: (v) => (v <= 20 ? 'off' : hz(v)) },
      { label: 'Mix', min: 0, max: 1, step: 0.01, initial: 1, shown: 100, format: percent },
      { label: 'Each its own', min: 0, max: 1, step: 0.01, initial: 0, shown: 100, format: percent },
    ],
  },
  // In the order of engine/effects/gate/gate.h.
  gate: {
    name: 'Gate and expander',
    controls: [
      { label: 'Threshold', min: -80, max: 0, step: 0.5, initial: -45, format: db },
      { label: 'Ratio', min: 1, max: 20, step: 0.5, initial: 4, format: (v) => `1 : ${v}` },
      { label: 'Range', min: 0, max: 80, step: 1, initial: 30, format: db },
      { label: 'Attack', min: 0.05, max: 100, step: 0.05, initial: 1, log: true, format: (v) => `${v < 10 ? v.toFixed(1) : Math.round(v)} ms` },
      { label: 'Hold', min: 0, max: 1000, step: 5, initial: 50, format: (v) => `${Math.round(v)} ms` },
      { label: 'Release', min: 5, max: 2000, step: 1, initial: 150, log: true, format: (v) => `${Math.round(v)} ms` },
      { label: 'Listens above', min: 20, max: 4000, step: 1, initial: 20, log: true, format: (v) => (v <= 20 ? 'all' : hz(v)) },
      { label: 'Listens below', min: 200, max: 20000, step: 1, initial: 20000, log: true, format: (v) => (v >= 20000 ? 'all' : hz(v)) },
    ],
  },
  // In the order of engine/effects/deesser/deesser.h.
  deesser: {
    name: 'De-esser',
    controls: [
      { label: 'Frequency', min: 2000, max: 12000, step: 10, initial: 6000, log: true, format: hz },
      { label: 'Threshold', min: -60, max: 0, step: 0.5, initial: -30, format: db },
      { label: 'Most taken', min: 0, max: 24, step: 0.5, initial: 8, format: db },
      {
        label: 'Listen', min: 0, max: 1, step: 1, initial: 0,
        choices: ['The sound', 'The detector'].map((label, value) => ({ value, label })), format: String,
      },
    ],
  },
  // Put on every sound of the bed by render(); never one of a sound's own.
  bedeq: {
    name: 'Bed EQ',
    controls: [
      gain('Low'), gain('Mid'), freq('Mid frequency', 100, 10000, 1000), gain('High'),
    ],
  },
  suya: {
    name: 'Multiband saturator',
    controls: [
      heat('High heat'),
      heat('Mid heat'),
      heat('Low heat'),
      { label: 'Split low', min: 60, max: 800, step: 1, initial: 200, log: true, format: hz },
      { label: 'Split high', min: 1000, max: 10000, step: 1, initial: 3000, log: true, format: hz },
      { label: 'Pepper', min: 0, max: 1, step: 0.01, initial: 0, shown: 100, format: percent },
      {
        label: 'Curve', min: 0, max: 3, step: 1, initial: 0,
        choices: ['Valve', 'Tape', 'Diode', 'Fold'].map((label, value) => ({ value, label })), format: String,
      },
      { label: 'Blend', min: 0, max: 1, step: 0.01, initial: 1, shown: 100, format: percent },
      { label: 'Output', min: -18, max: 18, step: 0.5, initial: 0, format: db },
    ],
  },
  palmwine: {
    name: 'Tube EQ',
    controls: [
      marks('Low boost'),
      marks('Low cut'),
      stepped('Low pitch', ['20 Hz', '30 Hz', '60 Hz', '100 Hz'], 2),
      { label: 'Output', min: -12, max: 12, step: 0.5, initial: 0, format: db },
      marks('High boost'),
      marks('Width', 5),
      stepped('High pitch', ['3 kHz', '4 kHz', '5 kHz', '8 kHz', '10 kHz', '12 kHz', '16 kHz'], 4),
      marks('High cut'),
      stepped('High cut at', ['5 kHz', '10 kHz', '20 kHz'], 1),
      marks('Valve'),
    ],
  },
  owambe: {
    name: 'Pitch spreader',
    controls: [
      { label: 'Sub', min: 0, max: 180, step: 1, initial: 0, format: degrees },
      { label: 'Low', min: 0, max: 180, step: 1, initial: 0, format: degrees },
      { label: 'Mid', min: 0, max: 180, step: 1, initial: 0, format: degrees },
      { label: 'High', min: 0, max: 180, step: 1, initial: 0, format: degrees },
      { label: 'Air', min: 0, max: 180, step: 1, initial: 0, format: degrees },
      { label: 'Lift', min: 0, max: 60, step: 1, initial: 0, format: degrees },
      { label: 'Centre below', min: 40, max: 300, step: 1, initial: 120, log: true, format: (v) => `${v.toFixed(0)} Hz` },
      { label: 'Blur', min: 0, max: 1, step: 0.01, initial: 0.5, shown: 100, format: percent },
    ],
  },
  festac: {
    name: 'Tape',
    controls: [
      { label: 'Level in', min: -12, max: 18, step: 0.5, initial: 4, format: db },
      {
        label: 'Bias', min: 0, max: 2, step: 1, initial: 1,
        choices: ['Under', 'Middle', 'Over'].map((label, value) => ({ value, label })),
        format: (v) => ['Under', 'Middle', 'Over'][Math.round(v)]!,
      },
      { label: 'Low bump', min: 0, max: 6, step: 0.5, initial: 1.5, format: db },
      { label: 'Wobble', min: 0, max: 1, step: 0.01, initial: 0.16, shown: 100, format: percent },
      { label: 'Hiss', min: -81, max: -50, step: 1, initial: -81, format: (v) => (v <= -81 ? 'Off' : `${v.toFixed(0)} dB`) },
      { label: 'Output', min: -18, max: 12, step: 0.5, initial: -4, format: db },
      {
        label: 'Speed', min: 0, max: 2, step: 1, initial: 1,
        choices: ['7.5 ips', '15 ips', '30 ips'].map((label, value) => ({ value, label })), format: String,
      },
      {
        label: 'Tape', min: 0, max: 2, step: 1, initial: 1,
        choices: ['Clean', 'Warm', 'Worn'].map((label, value) => ({ value, label })), format: String,
      },
    ],
  },
  goslow: {
    name: 'Stutter',
    controls: [
      ...[0, 0, 1, 1, 0, 0, 2, 0, 0, 1, 1, 3, 3, 0, 4, 2].map(
        (initial, i): Control => ({
          label: `Step ${i + 1}`, min: 0, max: 4, step: 1, initial,
          choices: MOVES.map((label, value) => ({ value, label })), format: (v) => MOVES[Math.round(v)]!,
        }),
      ),
      { label: 'Smooth', min: 1, max: 60, step: 1, initial: 12, log: true, format: (v) => `${v.toFixed(0)} ms` },
      { label: 'Gate', min: 0.1, max: 1, step: 0.01, initial: 0.5, shown: 100, format: percent },
      { label: 'Swing', min: 0.5, max: 0.75, step: 0.01, initial: 0.55, shown: 100, format: percent },
      { label: 'Drop', min: -48, max: -1, step: 1, initial: -12, format: (v) => `${v.toFixed(0)} st` },
      { label: 'Wander', min: 0, max: 180, step: 1, initial: 40, format: degrees },
      { label: 'Blend', min: 0, max: 1, step: 0.01, initial: 1, shown: 100, format: percent },
      {
        label: 'Step length', min: 0, max: 3, step: 1, initial: 1,
        choices: STEP_LENGTHS.map(({ label }, value) => ({ value, label })), format: (v) => STEP_LENGTHS[Math.round(v)]!.label,
      },
    ],
  },
  oriki: {
    name: 'Pitch correction',
    controls: [
      { label: 'Speed', min: 0, max: 400, step: 1, initial: 24, format: (v) => `${v.toFixed(0)} ms` },
      { label: 'Human', min: 0, max: 1, step: 0.01, initial: 0.4, shown: 100, format: percent },
      { label: 'Vibrato', min: 0, max: 2, step: 0.01, initial: 1, shown: 100, format: percent },
      { label: 'Throat', min: -12, max: 12, step: 0.5, initial: 0, format: (v) => `${v > 0 ? '+' : ''}${Number(v.toFixed(1))} st` },
      { label: 'Breath', min: 0, max: 1, step: 0.01, initial: 0.3, shown: 100, format: percent },
      { label: 'Blend', min: 0, max: 1, step: 0.01, initial: 1, shown: 100, format: percent },
      ...NOTE_NAMES.map(
        (note): Control => ({
          label: `${note} off`, min: 0, max: 1, step: 1, initial: 0,
          choices: ['On', 'Off'].map((label, value) => ({ value, label })), format: (v) => (v > 0.5 ? 'Off' : 'On'),
        }),
      ),
    ],
  },
  keke: {
    name: 'Chorus and rotary',
    controls: [
      {
        label: 'Mode', min: 0, max: 3, step: 1, initial: 3,
        choices: ['Chorus', 'Phaser', 'Flanger', 'Rotary'].map((label, value) => ({ value, label })), format: String,
      },
      { label: 'Speed', min: 0.02, max: 10, step: 0.01, initial: 0.8, log: true, format: (v) => `${v < 1 ? v.toFixed(2) : v.toFixed(1)} Hz` },
      { label: 'Depth', min: 0, max: 1, step: 0.01, initial: 0.5, shown: 100, format: percent },
      { label: 'Apart', min: 0, max: 120, step: 1, initial: 120, format: degrees },
      { label: 'Orbit', min: 0, max: 180, step: 1, initial: 60, format: degrees },
      { label: 'Feedback', min: -0.95, max: 0.95, step: 0.01, initial: 0.25, shown: 100, format: percent },
      { label: 'Lean', min: 0, max: 1, step: 0.01, initial: 0.5, shown: 100, format: percent },
      { label: 'Bass skip', min: 20, max: 1000, step: 1, initial: 150, log: true, format: hz },
      { label: 'Blend', min: 0, max: 1, step: 0.001, initial: 0.5, shown: 100, format: percent },
      {
        label: 'Rotor', min: 0, max: 1, step: 1, initial: 0,
        choices: ['Slow', 'Fast'].map((label, value) => ({ value, label })), format: String,
      },
      {
        label: 'Note', min: 0, max: TURNS.length - 1, step: 1, initial: 0,
        choices: TURNS.map((n, value) => ({ value, label: n.label })), format: String,
      },
    ],
  },
  gangan: {
    name: 'Transient shaper',
    controls: [
      { label: 'Strike', min: -15, max: 15, step: 0.1, initial: 0, format: signed },
      { label: 'Ring', min: -15, max: 15, step: 0.1, initial: 0, format: signed },
      { label: 'Sense', min: 0, max: 1, step: 0.01, initial: 0.5, shown: 100, format: percent },
      { label: 'Speed', min: 1, max: 50, step: 1, initial: 10, log: true, format: (v) => `${v.toFixed(0)} ms` },
      { label: 'Clip', min: 0, max: 1, step: 0.01, initial: 0, shown: 100, format: percent },
      { label: 'Blend', min: 0, max: 1, step: 0.01, initial: 1, shown: 100, format: percent },
    ],
  },
  harmattan: {
    name: 'Directional reverb',
    controls: [
      {
        label: 'Type', min: 0, max: 4, step: 1, initial: 2,
        choices: ['Room', 'Chamber', 'Hall', 'Plate', 'Haze'].map((label, value) => ({ value, label })), format: String,
      },
      { label: 'Before', min: 0, max: 250, step: 1, initial: 20, format: (v) => `${Math.round(v)} ms` },
      { label: 'Size', min: 4, max: 80, step: 0.5, initial: 24, log: true, format: (v) => `${Math.round(v)} m` },
      { label: 'Early / late', min: 0, max: 1, step: 0.01, initial: 0.55, shown: 100, format: percent },
      { label: 'Density', min: 0, max: 1, step: 0.01, initial: 0.8, shown: 100, format: percent },
      { label: 'Drift', min: 0, max: 2, step: 0.05, initial: 0.4, format: (v) => `${v.toFixed(1)} Hz` },
      { label: 'Duck', min: -24, max: 0, step: 0.5, initial: 0, format: (v) => `${v} dB` },
      { label: 'Width', min: 0, max: 360, step: 5, initial: 360, format: (v) => `${Math.round(v)}°` },
      { label: 'Blend', min: 0, max: 1, step: 0.01, initial: 0.3, shown: 100, format: percent },
      ...['Front', 'Back', 'Left', 'Right'].map(
        (side): Control => ({ label: `${side} decay`, min: 0.2, max: 12, step: 0.1, initial: 1.8, log: true, format: (v) => `${v.toFixed(1)} s` }),
      ),
      ...['100 Hz', '400 Hz', '1.6 kHz', '5 kHz', '10 kHz'].map(
        (at, i): Control => ({
          label: `Decay at ${at}`, min: 0.2, max: 2, step: 0.01, initial: [1.1, 1.05, 1, 0.75, 0.55][i]!, log: true,
          format: (v) => `× ${v.toFixed(2)}`,
        }),
      ),
      {
        label: 'Height', min: -1, max: 1, step: 0.05, initial: 0,
        format: (v) => (v > 0.02 ? 'more above' : v < -0.02 ? 'more below' : 'even'),
      },
      { label: 'Distance', min: 0.5, max: 20, step: 0.1, initial: 3, log: true, format: (v) => `${v.toFixed(1)} m` },
      { ...freq('Tone', 1000, 20000, 10000), format: hz },
      {
        label: 'Hold the tail', min: 0, max: 1, step: 1, initial: 0,
        choices: ['Off', 'On'].map((label, value) => ({ value, label })), format: String,
      },
      {
        label: 'Goes to', min: 0, max: 2, step: 1, initial: 1,
        choices: ['Its own', 'Space 1', 'Space 2'].map((label, value) => ({ value, label })), format: String,
      },
      { label: 'Send', min: -48, max: 0, step: 0.5, initial: -12, format: db },
    ],
  },
};

/** Where Harmattan's numbers are that the app reads. */
export const HARMATTAN = {
  type: 0, before: 1, size: 2, early: 3, density: 4, drift: 5, duck: 6, width: 7, blend: 8, front: 9, pitch: 13,
  height: 18, distance: 19, tone: 20, hold: 21, goes: 22, send: 23,
  /** How many of them the engine's reverb takes; the last two say where the sound goes. */
  engine: 22,
} as const;

/** A sound takes this many inserts at most. */
export const MAX_INSERTS = 6;

/** The engine has this many delay lines (engine/engine.h). */
export const MAX_DELAYS = 8;

/** And this many of Owambe, and of Keke. */
export const MAX_FANS = 8;
export const MAX_TRIOS = 8;

/** Go Slow keeps seconds of a sound, and there is room for this many. */
export const MAX_SLOWS = 4;

/** And for this many of Oriki. */
export const MAX_TUNES = 8;

/** Inserts can be put in any order; delay and the reverbs always take what comes out of them. */
export const isSend = (type: FxType) => type === 'delay' || type === 'reverb' || type === 'harmattan';

/** The plain effects from before the sixteen, kept for the songs that use them. */
export const OLDER: readonly FxType[] = ['eq', 'cut', 'compressor', 'saturator'];

export const newEffect = (type: FxType): Effect => ({ type, on: true, p: EFFECTS[type].controls.map((c) => c.initial) });

/** Whether an effect changes the sound's own audio, in its turn. Give Way, Owambe and Keke act where the sound is placed. */
export const isInsert = (type: FxType) => !isSend(type) && !['giveway', 'mainland', 'owambe', 'keke'].includes(type);

const rank = (type: FxType) => (isInsert(type) ? 0 : isSend(type) ? 2 : 1);

/** Inserts first, in the order given, then what acts on the placing, then the sends in the order they are processed. */
export const ordered = (effects: Effect[]): Effect[] =>
  [...effects].sort((a, b) => rank(a.type) - rank(b.type) || (isSend(a.type) ? FX.indexOf(a.type) - FX.indexOf(b.type) : 0));

export interface Reverb {
  seconds: number;
  damping: number;
  predelayMs: number;
}

/** What applies to the whole mix: Width, Lows and Air, then Last Bus Stop. */
export interface Master {
  pushDb: number;
  ceilingDb: number;
  /** 0 sets the release by the sound. */
  releaseMs: number;
  lookMs: number;
  /** How much of a hit gets through before the slower stage acts, 0 to 1. */
  punch: number;
  /** How much of the difference between the ears the limiter leaves alone: 1 is one gain for both. */
  widthKept: number;
  /** One of LIMIT_STYLES. */
  style: number;
  on: boolean;
  /** 1 leaves the two ears as they are, 0 makes them the same, 2 doubles what differs. */
  width: number;
  lowsDb: number;
  airDb: number;
  /** Which of Last Bus Stop's two settings is in use; A when left out. */
  side?: 'B';
  /** The other one. */
  other?: Limit;
  preset?: string;
  otherPreset?: string;
}

/** What Last Bus Stop's own controls and presets set. */
export const LIMIT_KEYS = ['pushDb', 'ceilingDb', 'releaseMs', 'lookMs', 'punch', 'widthKept', 'style'] as const;
export type Limit = Pick<Master, (typeof LIMIT_KEYS)[number]>;

export const limitOf = (m: Limit): Limit => Object.fromEntries(LIMIT_KEYS.map((k) => [k, m[k]])) as Limit;

/** Changes between A and B. The first change to B starts it as a copy of A. */
export function swapLimit(m: Master): void {
  const other = m.other ?? limitOf(m);
  m.other = limitOf(m);
  Object.assign(m, other);
  [m.preset, m.otherPreset] = [m.otherPreset ?? m.preset, m.preset];
  if (m.side) delete m.side;
  else m.side = 'B';
}

export const LIMIT_STYLES = ['Clear', 'Warm', 'Loud'] as const;

export const REVERB: Reverb = { seconds: 1.6, damping: 0.35, predelayMs: 10 };
export const MASTER: Master = {
  pushDb: 0, ceilingDb: -1, releaseMs: 100, lookMs: 5, punch: 0.5, widthKept: 1, style: 0, on: true,
  width: 1, lowsDb: 0, airDb: 0,
};
