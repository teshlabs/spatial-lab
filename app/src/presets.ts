// Settings to start from, by plugin.
import { BELL, HIGH_SHELF, LOW_CUT, LOW_SHELF, numbers, TILT, type Band } from './contour.ts';
import { EKO, HARMATTAN, LIMIT_KEYS, type Effect, type FxType, type Limit, type Master } from './effects.ts';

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

/** Harmattan's settings by name. Blend and where it goes are left as they are. */
function harmattan(
  name: string, type: number, before: number, size: number, early: number, density: number, drift: number, duck: number,
  decays: [number, number, number, number], pitch: [number, number, number, number, number], height: number,
  distance: number, tone: number,
): Preset {
  return { name, p: [type, before, size, early, density, drift, duck, 360, 1, ...decays, ...pitch, height, distance, tone, 0] };
}
const [ROOM, CHAMBER, HALL, PLATE, HAZE] = [0, 1, 2, 3, 4];

/** Time, feedback, blend, turn, tone, repeats, bass cut, drift, dirt, rise, away, duck, blur, jump. */
const eko = (name: string, ...p: number[]): Preset => ({ name, p: [...p, 0] });

/** Turn down, dip, dip pitch, move aside, sense, hold, gives in, comes back. */
const giveway = (name: string, ...p: number[]): Preset => ({ name, p });

/** Threshold, ratio, attack, release, make-up, bass skip, mix, each its own. */
const mainland = (name: string, ...p: number[]): Preset => ({ name, p });

/** High, mid and low heat, split low and high, pepper, curve, blend, output. */
const suya = (name: string, ...p: number[]): Preset => ({ name, p });

/** Low boost, cut and pitch, output, high boost, width, pitch, cut and where, valve. */
const palmwine = (name: string, ...p: number[]): Preset => ({ name, p });

/** Strike, ring, sense, speed, clip, blend. */
const gangan = (name: string, ...p: number[]): Preset => ({ name, p });
const keke = (name: string, ...p: number[]): Preset => ({ name, p });
const festac = (name: string, ...p: number[]): Preset => ({ name, p });

/** Sixteen steps (go, half, stop, back, skip), then smooth, gate, swing, drop, wander, blend, step length. */
/** Speed, human, vibrato, throat, breath, blend; every note of the key on. */
const oriki = (name: string, ...p: number[]): Preset => ({ name, p: [...p, ...Array<number>(12).fill(0)] });

const goslow = (name: string, steps: string, ...p: number[]): Preset => ({ name, p: [...[...steps].map((s) => 'ghsbk'.indexOf(s)), ...p] });

/** Sub, low, mid, high and air width, lift, centre below, blur. */
const owambe = (name: string, ...p: number[]): Preset => ({ name, p });

/** In the order of the Gate's controls: threshold, ratio, range, attack, hold, release, listens above and below. */
const gate = (name: string, ...p: number[]): Preset => ({ name, p });
/** Frequency, threshold, most taken, listen. */
const ess = (name: string, ...p: number[]): Preset => ({ name, p });

export const PRESETS: Partial<Record<FxType, Preset[]>> = {
  gate: [
    gate('Vocal between lines', -45, 2, 18, 2, 80, 200, 80, 20000),
    gate('Kick, shut tight', -30, 20, 40, 0.3, 30, 90, 20, 2000),
    gate('Snare without the hats', -28, 12, 35, 0.3, 40, 100, 150, 4000),
    gate('Toms', -32, 10, 45, 0.5, 120, 300, 60, 5000),
    gate('Hiss under a take', -55, 2, 12, 5, 50, 300, 20, 20000),
    gate('Gentle expander', -40, 1.5, 15, 10, 50, 250, 20, 20000),
  ],
  deesser: [
    ess('Lead vocal', 6500, -30, 6, 0),
    ess('Bright vocal', 7500, -32, 9, 0),
    ess('Deep voice', 4800, -30, 7, 0),
    ess('Backing stack', 6000, -36, 10, 0),
    ess('Harsh cymbals', 9000, -28, 6, 0),
    ess('Light touch', 6500, -24, 3, 0),
  ],
  owambe: [
    owambe('Whole hall', 14, 45, 81, 126, 171, 20, 120, 0.5),
    owambe('Low stays home', 0, 0, 60, 120, 150, 10, 200, 0.4),
    owambe('Gele in the air', 0, 20, 40, 100, 180, 55, 120, 0.8),
    owambe('Spraying money', 30, 80, 130, 160, 180, 40, 80, 1),
    owambe('Band on the stage', 0, 20, 45, 70, 90, 0, 150, 0.3),
    owambe('Aso ebi, all alike', 60, 60, 60, 60, 60, 0, 120, 0),
    owambe('Shakers all round', 0, 0, 30, 150, 180, 30, 250, 0.9),
  ],
  festac: [
    festac('Slow and wide', 4, 1, 1.5, 0.16, -81, -4, 1, 1),
    festac('Thirty for the mix', 2, 1, 1, 0.08, -81, -2, 2, 0),
    festac('Cassette from Alaba', 8, 0, 3, 0.6, -60, -7, 0, 2),
    festac('Drums in the red', 11, 1, 2, 0.05, -81, -9, 1, 1),
    festac('Bass on the reel', 6, 2, 4, 0.05, -81, -5, 1, 1),
    festac('Old church reel', 3, 1, 1, 0.45, -62, -3, 0, 2),
    festac('Clean and quiet', 0, 2, 0, 0, -81, 0, 2, 0),
  ],
  goslow: [
    goslow('Ojuelegba, 6 pm', 'gghhggsgghhbbgks', 12, 0.5, 0.55, -12, 40, 1, 1),
    goslow('Conductor keeping time', 'gggggggggggggggg', 6, 0.45, 0.58, -12, 0, 1, 1),
    goslow('Oshodi crawl', 'gggghhhhgggghhhh', 20, 1, 0.5, -12, 0, 1, 1),
    goslow('Engine off at Obalende', 'gggggggsggggggss', 12, 1, 0.5, -36, 0, 1, 1),
    goslow('Reverse out of Balogun', 'gggbgggbggbbggbb', 8, 1, 0.5, -12, 90, 1, 1),
    goslow('Okada through the gap', 'gkggkggggkggkgkg', 4, 0.75, 0.58, -12, 140, 1, 0),
    goslow('Bus changing lanes', 'gggggggggggggggg', 40, 1, 0.5, -12, 180, 1, 2),
  ],
  oriki: [
    oriki('Honest singer', 24, 0.4, 1, 0, 0.3, 1),
    oriki('Just a nudge', 120, 0.8, 1, 0, 1, 1),
    oriki('Choir mistress', 40, 0.3, 0.6, 0, 1, 1),
    oriki('Straight to the note', 0, 0, 0, 0, 1, 1),
    oriki('Deep uncle', 30, 0.4, 1, -5, 1, 1),
    oriki('Small pikin', 30, 0.4, 1, 6, 1, 1),
    oriki('Twin beside you', 60, 0.2, 1.4, 1.5, 0.5, 0.5),
  ],
  keke: [
    keke('Three on the road', 3, 0.8, 0.5, 120, 60, 0.25, 0.5, 150, 0.5, 0, 0),
    keke('Evening chorus', 0, 0.5, 0.5, 120, 60, 0, 0.5, 150, 0.5, 0, 0),
    keke('Wide on the bridge', 0, 0.3, 0.7, 120, 150, 0.15, 0.6, 200, 0.6, 0, 0),
    keke('Organ at vigil', 3, 0.7, 0.8, 120, 90, 0.1, 0.45, 100, 1, 0, 0),
    keke('Express lane', 3, 0.8, 0.8, 120, 90, 0.1, 0.5, 100, 1, 1, 0),
    keke('Phase by the bar', 1, 0.25, 0.8, 120, 90, 0.5, 0.5, 80, 0.7, 0, 5),
    keke('Jet over Ikeja', 2, 0.15, 1, 60, 90, 0.7, 0.55, 100, 0.8, 0, 0),
  ],
  gangan: [
    gangan('Front of the band', 6.8, -2.8, 0.5, 12, 0.3, 1),
    gangan('Snap for the snare', 8, 0, 0.6, 8, 0.4, 1),
    gangan('Dry up the room', 0, -9, 0.6, 20, 0, 1),
    gangan('Let it ring', -2, 7, 0.5, 15, 0, 1),
    gangan('Soft hands', -6, 2, 0.5, 10, 0, 1),
    gangan('Kick through the crowd', 10, -4, 0.4, 25, 0.5, 1),
    gangan('Shakers up close', 4, 3, 0.8, 4, 0, 0.6),
  ],
  palmwine: [
    palmwine('Sunday evening', 5.5, 3.5, 2, 4, 4.5, 6, 4, 2, 1, 4),
    palmwine('Old trick at the bottom', 6, 5, 2, 0, 0, 5, 4, 0, 1, 2),
    palmwine('Sweet voice', 0, 0, 2, 0, 4, 8, 5, 0, 1, 2),
    palmwine('Talking drum body', 4, 0, 3, 0, 3, 4, 1, 0, 1, 3),
    palmwine('Kick from the gourd', 7, 4, 1, 0, 2, 3, 0, 2, 2, 3),
    palmwine('Mellow cup', 2, 0, 2, 0, 0, 5, 4, 4, 0, 6),
    palmwine('Radio in the shop', 0, 8, 3, 3, 6, 3, 2, 6, 0, 7),
  ],
  suya: [
    suya('Medium, extra pepper', 9, 16, 12, 220, 3200, 0.35, 0, 0.7, -3),
    suya('Light smoke', 3, 4, 4, 200, 3000, 0, 0, 1, 0),
    suya('Slow over coals', 4, 6, 9, 180, 4000, 0.1, 1, 1, 0),
    suya('Sharp suya', 6, 18, 6, 250, 2500, 0.2, 2, 0.8, -2),
    suya('Shakers on the fire', 24, 6, 0, 300, 5000, 0, 3, 0.5, -4),
    suya('Fat from the bottom', 0, 4, 15, 120, 3000, 0.15, 0, 1, -2),
    suya('Air off the grill', 14, 2, 0, 200, 6000, 0.3, 0, 0.6, 0),
    suya('Well done', 18, 22, 18, 200, 3000, 0.5, 0, 1, -6),
  ],
  mainland: [
    mainland('Drum glue', -18, 2, 4, 4, 3, 90, 0.8, 0),
    mainland('Gentle band', -20, 0, 5, 2, 1.5, 60, 1, 0),
    mainland('Choir together', -24, 1, 4, 4, 2, 120, 1, 0.3),
    mainland('Party horns', -16, 2, 3, 1, 3, 150, 1, 0),
    mainland('Toll gate', -28, 3, 2, 0, 8, 90, 0.4, 0),
    mainland('Shakers in line', -26, 2, 2, 0, 3, 200, 1, 0.7),
    mainland('Bottom end steady', -22, 1, 5, 2, 2, 20, 1, 0),
  ],
  giveway: [
    giveway('Voice note over a song', -3, -5, 2200, 24, -36, 180, 40, 350),
    giveway('Lead up front', -2, -3, 2500, 12, -40, 150, 30, 250),
    giveway('Just open a space', 0, -4, 2000, 30, -40, 250, 60, 500),
    giveway('Radio jingle', -10, -4, 2000, 0, -38, 400, 20, 800),
    giveway('MC takes the mic', -6, -6, 1800, 45, -30, 300, 30, 600),
    giveway('Quiet in the chapel', -5, -2, 3000, 8, -46, 600, 120, 1500),
    giveway('Conductor calls', -12, -9, 1600, 60, -28, 120, 10, 200),
  ],
  delay: [
    eko('Around the block', 216, 0.62, 0.35, 72, 4800, 9, 180, 0.48, 0.35, 8, 1.12, 8, 0.3, 0),
    eko('Back of the danfo', 110, 0.35, 0.3, 140, 3500, 3, 250, 0.2, 0.5, 0, 1, 0, 0, 0),
    eko('Far off', 620, 0.6, 0.3, 30, 2800, 8, 150, 0.3, 0.2, 3, 1.3, 4, 0.5, 0),
    eko('Slapback at Yaba', 95, 0.2, 0.3, 90, 7000, 1, 120, 0, 0.25, 0, 1, 0, 0, 0),
    eko('Choir in the corners', 480, 0.55, 0.28, 90, 6000, 8, 200, 0.15, 0, 12, 1.05, 3, 0.8, 0),
    eko('Party throw', 375, 0.7, 0.4, -110, 5000, 12, 220, 0.25, 0.4, 0, 1.08, 10, 0.2, 0),
    eko('After dark', 750, 0.65, 0.32, 55, 2200, 10, 120, 0.6, 0.3, 5, 1.15, 6, 0.6, 0),
    eko('Ping at the bus park', 300, 0.55, 0.3, 180, 6500, 6, 100, 0, 0, 0, 1, 6, 0, 0),
  ],
  contour: [
    contour('Flat'),
    contour('Vocal, clear front', cut(80), bell(300, -2.5, 1.2), bell(2800, 3, 0.9), moving(6900, -6, 2.1, -30, 2, 80), high(11000, 3)),
    contour('Kick with weight', low(70, 3), bell(350, -4, 1.4), bell(3500, 3)),
    contour('Talking drum, tame the ring', cut(70), moving(700, -9, 6, -30, 3, 150), high(9000, 1.5)),
    contour('Shekere, less hiss', cut(300), moving(9000, -6, 1.2, -36, 1, 60)),
    contour('Bass, room for the kick', cut(30, 24), moving(62, -5, 1.6, -24), bell(800, 2, 1.2)),
    contour('Party hall, less mud', low(120, -2), bell(260, -3, 0.8), high(8000, 2)),
    contour('Generator hum out', cut(35, 24), bell(50, -24, 30), bell(100, -24, 30), bell(150, -18, 30)),
    contour('Master, gentle tilt', { type: TILT, hz: 1000, db: 1 }),
  ],
  danfo: [
    danfo('Snare, front seat', 18, -6, 50, 110, FOUR, 1, 90, 0.45),
    danfo('Kick, conductor knocks', 14, -8, 600, 80, FOUR, 1, 60, 0.4),
    danfo('Vocal, steady at the bus stop', 12, -7, 300, 400, FOUR, 1, 80, 0.3),
    danfo('Bass, held flat', 10, -6, 800, 300, EIGHT, 1, 19, 0.5),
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
  harmattan: [
    harmattan('Dry season hall', HALL, 28, 38, 0.55, 0.8, 0.4, -6, [1.6, 3.5, 2.4, 2.4], [1.1, 1.15, 1.1, 0.75, 0.55], 0.4, 4.2, 7000),
    harmattan('Yaba front room', ROOM, 8, 7, 0.4, 0.8, 0.2, 0, [0.6, 0.6, 0.6, 0.6], [1.15, 1.05, 1, 0.8, 0.6], 0, 2, 9000),
    harmattan('Balcony chamber', CHAMBER, 14, 14, 0.5, 0.9, 0.3, 0, [1.1, 1.4, 1.2, 1.2], [1.05, 1, 1, 0.85, 0.7], 0.2, 3, 11000),
    harmattan('Tin roof plate', PLATE, 0, 20, 1, 0.9, 0.3, 0, [1.8, 1.8, 1.8, 1.8], [0.8, 1, 1.05, 1, 0.85], 0.3, 3, 14000),
    harmattan('Church on Sunday', HALL, 40, 55, 0.65, 0.85, 0.5, 0, [3.8, 4.6, 4.2, 4.2], [1.2, 1.15, 1, 0.7, 0.5], 0.6, 6, 8000),
    harmattan('Haze', HAZE, 60, 60, 0.85, 1, 1, 0, [6, 8, 7, 7], [1.1, 1.05, 1, 0.65, 0.45], 0.3, 8, 6000),
    harmattan('Behind you, Oshodi', CHAMBER, 25, 24, 0.6, 0.8, 0.4, 0, [0.8, 2.6, 1.4, 1.4], [1.05, 1.05, 1, 0.8, 0.65], 0, 4, 9000),
    harmattan('Under the singer', PLATE, 40, 18, 0.9, 0.85, 0.3, -12, [2.2, 2.4, 2.3, 2.3], [0.7, 0.95, 1.05, 0.9, 0.7], 0.2, 3, 12000),
    harmattan('Wide veranda', ROOM, 18, 30, 0.45, 0.6, 0.2, 0, [0.7, 0.9, 1.7, 1.7], [0.9, 1, 1, 0.8, 0.6], -0.2, 3, 10000),
  ],
};

/** The numbers a preset leaves as they are on this effect. */
const kept: Partial<Record<FxType, number[]>> = { delay: [EKO.note], harmattan: [HARMATTAN.blend, HARMATTAN.goes, HARMATTAN.send] };

/** The settings a preset gives an effect. */
export function fromPreset(effect: Effect, preset: Preset): number[] {
  const p = [...preset.p];
  for (const k of kept[effect.type] ?? []) p[k] = effect.p[k]!;
  return p;
}

const same = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/** The preset an effect's settings are, or were last set from, and whether they differ from it. */
export function presetOf(effect: Effect): { at: string | undefined; changed: boolean } {
  const exact = PRESETS[effect.type]?.find((preset) => same(fromPreset(effect, preset), effect.p));
  return exact ? { at: exact.name, changed: false } : { at: effect.preset, changed: true };
}

/** Last Bus Stop's presets. */
export const LIMIT_PRESETS: (Limit & { name: string })[] = [
  { name: 'Left as it is', pushDb: 0, ceilingDb: -1, releaseMs: 100, lookMs: 5, punch: 0.5, widthKept: 1, style: 0 },
  { name: 'Streaming', pushDb: 5.4, ceilingDb: -1, releaseMs: 80, lookMs: 5, punch: 0.55, widthKept: 0.9, style: 1 },
  { name: 'Party loud', pushDb: 9, ceilingDb: -1, releaseMs: 0, lookMs: 5, punch: 0.4, widthKept: 0.9, style: 2 },
  { name: 'Club till morning', pushDb: 7, ceilingDb: -1, releaseMs: 60, lookMs: 3, punch: 0.7, widthKept: 1, style: 2 },
  { name: 'Radio in the danfo', pushDb: 8, ceilingDb: -2, releaseMs: 200, lookMs: 6, punch: 0.2, widthKept: 0.6, style: 1 },
  { name: 'Soft Sunday', pushDb: 2, ceilingDb: -1, releaseMs: 0, lookMs: 8, punch: 0.8, widthKept: 1, style: 0 },
  { name: 'Talk at the park', pushDb: 6, ceilingDb: -2, releaseMs: 0, lookMs: 10, punch: 0.2, widthKept: 1, style: 0 },
  { name: 'Drum snap', pushDb: 4, ceilingDb: -1, releaseMs: 120, lookMs: 2, punch: 1, widthKept: 1, style: 0 },
];

/** The preset the limiter is set to, or was last set from, and whether it differs from it. */
export function limitPresetOf(m: Master): { at: string | undefined; changed: boolean } {
  const exact = LIMIT_PRESETS.find((p) => LIMIT_KEYS.every((k) => p[k] === m[k]));
  return exact ? { at: exact.name, changed: false } : { at: m.preset, changed: true };
}
