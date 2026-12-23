// Settings to start from, by plugin.
import { BELL, HIGH_SHELF, LOW_CUT, LOW_SHELF, numbers, TILT, type Band } from './contour.ts';
import type { Effect, FxType } from './effects.ts';

export interface Preset {
  name: string;
  p: number[];
}

const contour = (name: string, ...bands: Partial<Band>[]): Preset => ({ name, p: numbers(bands) });
const cut = (hz: number, slope = 12): Partial<Band> => ({ type: LOW_CUT, hz, slope });
const bell = (hz: number, db: number, q = 1): Partial<Band> => ({ type: BELL, hz, db, q });
const low = (hz: number, db: number): Partial<Band> => ({ type: LOW_SHELF, hz, db });
const high = (hz: number, db: number): Partial<Band> => ({ type: HIGH_SHELF, hz, db });
/** A band that moves only while its part of the sound is over the threshold. */
const moving = (hz: number, range: number, q: number, threshold: number, attack = 5, release = 120): Partial<Band> =>
  ({ type: BELL, hz, q, range, threshold, attack, release });

/** Danfo's settings by name, those not given being as when it is first put on. */
function danfo(name: string, drive: number, output: number, attack: number, release: number, ratio: number, mix: number, bass: number, iron: number): Preset {
  return { name, p: [drive, output, attack, release, ratio, mix, bass, iron] };
}
const [FOUR, EIGHT, TWELVE, ALL] = [0, 1, 2, 4];

/** Lagoon's settings by name. */
function lagoon(name: string, squeeze: number, gain: number, mode: number, speech: number, mix: number, valve: number): Preset {
  return { name, p: [squeeze, gain, mode, speech, mix, valve] };
}
const [LEVEL, LIMIT] = [0, 1];

export const PRESETS: Partial<Record<FxType, Preset[]>> = {
  contour: [
    contour('Flat'),
    contour('Vocal, clear front', cut(80), bell(300, -2.5, 1.2), bell(2800, 3, 0.9), moving(6900, -6, 2.1, -30, 2, 80), high(11000, 3)),
    contour('Kick with weight', low(70, 3), bell(350, -4, 1.4), bell(3500, 3)),
    contour('Gangan, tame the ring', cut(70), moving(700, -9, 6, -30, 3, 150), high(9000, 1.5)),
    contour('Shekere, less hiss', cut(300), moving(9000, -6, 1.2, -36, 1, 60)),
    contour('Bass, room for the kick', cut(30, 24), moving(62, -5, 1.6, -24), bell(800, 2, 1.2)),
    contour('Owambe hall, less mud', low(120, -2), bell(260, -3, 0.8), high(8000, 2)),
    contour('Generator hum out', cut(35, 24), bell(50, -24, 30), bell(100, -24, 30), bell(150, -18, 30)),
    contour('Master, gentle tilt', { type: TILT, hz: 1000, db: 1 }),
  ],
  danfo: [
    danfo('Snare, front seat', 18, -6, 50, 110, FOUR, 1, 90, 0.45),
    danfo('Kick, conductor knocks', 14, -8, 600, 80, FOUR, 1, 60, 0.4),
    danfo('Vocal, steady at the bus stop', 12, -7, 300, 400, FOUR, 1, 80, 0.3),
    danfo('Bass, flat as Third Mainland', 10, -6, 800, 300, EIGHT, 1, 19, 0.5),
    danfo('Talking drum, hold am', 16, -9, 120, 200, TWELVE, 1, 100, 0.3),
    danfo('Room, all buttons', 24, -18, 20, 50, ALL, 1, 19, 0.6),
    danfo('Drums, crush underneath', 30, -20, 60, 70, ALL, 0.35, 120, 0.5),
    danfo('Gentle, one hand on the rail', 6, -4, 800, 600, FOUR, 1, 60, 0.2),
  ],
  lagoon: [
    lagoon('Vocal, evening', 46, 8, LEVEL, 0, 1, 0.35),
    lagoon('Vocal, front seat', 62, 10, LEVEL, 1, 1, 0.3),
    lagoon('Bass, steady on the water', 50, 6, LEVEL, 0, 1, 0.5),
    lagoon('Keys, harmattan morning', 35, 4, LEVEL, 0, 1, 0.4),
    lagoon('Highlife guitar, even', 45, 6, LEVEL, 0, 1, 0.25),
    lagoon('Shekere, less sharp', 40, 3, LEVEL, 1, 1, 0),
    lagoon('Choir, Sunday morning', 55, 7, LEVEL, 0, 1, 0.3),
    lagoon('Limit, hold the crowd', 70, 8, LIMIT, 0, 1, 0.2),
  ],
};

const same = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/** The preset an effect's settings are, or were last set from, and whether they differ from it. */
export function presetOf(effect: Effect): { at: string | undefined; changed: boolean } {
  const exact = PRESETS[effect.type]?.find((preset) => same(preset.p, effect.p));
  return exact ? { at: exact.name, changed: false } : { at: effect.preset, changed: true };
}
