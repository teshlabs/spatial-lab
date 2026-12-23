// The effects and their controls. A control's place in the list is the number's place in what
// the engine is sent (engine/effects/chain.h).

export const FX = ['eq', 'cut', 'compressor', 'saturator', 'delay', 'reverb'] as const;
export type FxType = (typeof FX)[number];
export const PARAMS = 10;

export interface Effect {
  type: FxType;
  on: boolean;
  p: number[];
  /** The settings not in use, once A|B has been pressed, and which of the two is in use. */
  b?: number[];
  side?: 'B';
}

/** Swaps between two settings of an effect. The first swap copies the one in use. */
export function swapSides(e: Effect): void {
  const other = e.b ?? [...e.p];
  e.b = e.p;
  e.p = other;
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

const gain = (label: string, more = false): Control => ({ label, min: -15, max: 15, step: 0.5, initial: 0, more, format: db });
const freq = (label: string, min: number, max: number, initial: number, more = false): Control =>
  ({ label, min, max, step: 1, initial, log: true, more, format: hz });

export const EFFECTS: Record<FxType, { name: string; controls: Control[] }> = {
  eq: {
    name: 'EQ',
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
    name: 'Spatial delay',
    controls: [
      { label: 'Time', min: 20, max: 500, step: 1, initial: 300, format: (v) => `${v} ms` },
      { label: 'Repeats', min: 0, max: 0.85, step: 0.01, initial: 0.45, shown: 100, format: percent },
      { label: 'Level', min: -48, max: 0, step: 0.5, initial: -12, format: db },
      { label: 'Turn per echo', min: 0, max: 180, step: 1, initial: 72, format: (v) => `${v}°` },
      { ...freq('Tone', 500, 16000, 5000, true) },
    ],
  },
  reverb: {
    name: 'Space reverb',
    controls: [{ label: 'Send', min: -48, max: 0, step: 0.5, initial: -18, format: db }],
  },
};

/** The engine has this many delay lines (engine/engine.h). */
export const MAX_DELAYS = 8;

/** Inserts can be put in any order; delay and reverb always take what comes out of them. */
export const isSend = (type: FxType) => type === 'delay' || type === 'reverb';

export const newEffect = (type: FxType): Effect => ({ type, on: true, p: EFFECTS[type].controls.map((c) => c.initial) });

/** Keeps the sends at the end, in the order they are processed. */
export const ordered = (effects: Effect[]): Effect[] =>
  [...effects].sort((a, b) => Number(isSend(a.type)) - Number(isSend(b.type)) || (isSend(a.type) ? FX.indexOf(a.type) - FX.indexOf(b.type) : 0));

export interface Reverb {
  seconds: number;
  damping: number;
  predelayMs: number;
}

export interface Master {
  pushDb: number;
  ceilingDb: number;
  releaseMs: number;
}

export const REVERB: Reverb = { seconds: 1.6, damping: 0.35, predelayMs: 10 };
export const MASTER: Master = { pushDb: 0, ceilingDb: -1.25, releaseMs: 100 };
