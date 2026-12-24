// "Hear it in": places and boxes imitated with EQ and a computed room. They are for hearing how
// a mix might carry elsewhere, not models of any real one, and they never reach an export.
import type { Band } from './filters.ts';

export interface Room {
  /** Seconds for the tail to fall 60 dB. */
  rt60: number;
  /** Seconds before the first reflection. */
  gap: number;
  /** How loud the tail is against the direct sound, in dB. */
  level: number;
  /** Where the tail's high end is cut, in Hz. */
  damping: number;
}

export interface Place {
  id: string;
  name: string;
  detail: string;
  /** One speaker: both channels are summed. */
  mono: boolean;
  /** Heard from two loudspeakers: each ear gets some of the other side, later and duller. */
  speakers: boolean;
  bands: Band[];
  room: Room | null;
}

const hp = (f: number): Band => ({ type: 'highpass', f, gain: 0, q: Math.SQRT1_2 });
const lp = (f: number): Band => ({ type: 'lowpass', f, gain: 0, q: Math.SQRT1_2 });
const peak = (f: number, gain: number, q: number): Band => ({ type: 'peak', f, gain, q });
const low = (f: number, gain: number): Band => ({ type: 'low', f, gain, q: Math.SQRT1_2 });
const high = (f: number, gain: number): Band => ({ type: 'high', f, gain, q: Math.SQRT1_2 });

export const PLACES: Place[] = [
  { id: 'car', name: 'Car', detail: 'cabin boom', mono: false, speakers: true, bands: [peak(70, 7, 1.2), peak(250, 2, 1), high(6000, -3)], room: { rt60: 0.08, gap: 0.002, level: -10, damping: 4000 } },
  { id: 'phone', name: 'Phone speaker', detail: 'no bass', mono: true, speakers: false, bands: [hp(450), hp(450), peak(3000, 5, 1), lp(11000)], room: null },
  { id: 'box', name: 'Bluetooth box', detail: 'small and mono', mono: true, speakers: false, bands: [hp(90), hp(90), peak(140, 5, 1.2), peak(600, -2, 0.8), lp(14000)], room: null },
  { id: 'club', name: 'Club', detail: 'big low end', mono: false, speakers: true, bands: [low(90, 7), peak(3500, -2, 0.7)], room: { rt60: 0.7, gap: 0.015, level: -11, damping: 3500 } },
  { id: 'church', name: 'Church hall', detail: 'long tail', mono: false, speakers: true, bands: [peak(400, 2, 0.8), high(5000, -3)], room: { rt60: 2.6, gap: 0.03, level: -5, damping: 3000 } },
  { id: 'living', name: 'Living room', detail: 'two speakers', mono: false, speakers: true, bands: [hp(45), peak(120, 2, 1)], room: { rt60: 0.4, gap: 0.006, level: -13, damping: 6000 } },
  { id: 'danfo', name: 'Small radio', detail: 'one tired speaker', mono: true, speakers: false, bands: [hp(220), hp(220), peak(1200, 6, 1.4), lp(3800), lp(3800)], room: { rt60: 0.15, gap: 0.003, level: -12, damping: 3000 } },
  { id: 'earbuds', name: 'Earbuds', detail: 'dry and close', mono: false, speakers: false, bands: [low(120, -5), peak(3000, 3, 1.2), high(9000, 2)], room: null },
];

// A speaker 30 degrees to one side reaches the far ear about this much later than the near one.
const ACROSS = 0.00026;

/**
 * The room as an impulse response of four channels: left to left, left to right, right to left,
 * right to right, which is how Web Audio takes a true stereo one. The same every time.
 */
export function impulse(place: Place, rate: number): Float32Array[] | null {
  const { room, speakers } = place;
  if (!room && !speakers) return null;
  const across = Math.round(ACROSS * rate);
  const length = room ? Math.round((room.gap + room.rt60) * rate) : across + 64;
  const out = [0, 1, 2, 3].map(() => new Float32Array(length));
  out[0]![0] = out[3]![0] = 1;
  if (speakers) {
    // The head shadows the far ear: quieter and duller, a short one-pole low-pass.
    const keep = Math.exp((-2 * Math.PI * 2000) / rate);
    for (let i = 0; across + i < Math.min(length, across + 64); i++) {
      out[1]![across + i] = out[2]![across + i] = 0.55 * (1 - keep) * keep ** i;
    }
  }
  if (!room) return out;
  const keep = Math.exp((-2 * Math.PI * room.damping) / rate);
  const from = Math.round(room.gap * rate);
  let seed = 1;
  for (let c = 0; c < 4; c++) {
    const tail = new Float32Array(length);
    let held = 0, energy = 0;
    for (let i = from; i < length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      held = keep * held + (1 - keep) * (seed / 0x80000000 - 1);
      tail[i] = held * 10 ** ((-3 * (i - from)) / (room.rt60 * rate));
      energy += tail[i]! ** 2;
    }
    // Each ear's two tails together hold the level asked for against the direct sound.
    const scale = 10 ** (room.level / 20) / Math.sqrt(2 * energy);
    for (let i = from; i < length; i++) out[c]![i]! += scale * tail[i]!;
  }
  return out;
}
