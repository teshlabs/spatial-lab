// Sets the demo's sounds out: where each stands, what moves, and which plugins work on it.
import { RATE, type Mode } from '../audio/engine.ts';
import { DEMO_BPM, DEMO_PARTS, LOOP, SECTIONS } from '../demo.ts';
import { HARMATTAN, newEffect, type Effect, type FxType } from '../effects.ts';
import { newMovement, type Shape } from '../movement.ts';
import { emptyPatch } from '../patch.ts';
import { fromPreset, PRESETS } from '../presets.ts';
import { KIND_ROLE, newSound, spaceReturn, type Kind, type Project } from '../project.ts';

const BAR = Math.round((4 * 60 * RATE) / DEMO_BPM);

function fx(type: FxType, name: string): Effect {
  const effect = newEffect(type);
  const preset = PRESETS[type]!.find((p) => p.name === name)!;
  return { ...effect, p: fromPreset(effect, preset), preset: name };
}

/** A send to the shared space, this many dB down. */
function send(db: number): Effect {
  const effect = newEffect('harmattan');
  effect.p[HARMATTAN.goes] = 1;
  effect.p[HARMATTAN.send] = db;
  return effect;
}

interface Place {
  kind: Kind;
  /** Azimuth and elevation in degrees, distance in metres. */
  at: [number, number, number];
  gain: number;
  mode?: Mode;
  width?: number;
  group?: 'drums' | 'band' | 'voices';
  effects?: () => Effect[];
}

const PLACES: Record<string, Place> = {
  Kick: { kind: 'drum', at: [0, 0, 1], gain: -3, mode: 'dry', group: 'drums', effects: () => [fx('danfo', 'Kick, conductor knocks')] },
  Rim: { kind: 'drum', at: [-25, 0, 1.4], gain: -4, group: 'drums', effects: () => [fx('gangan', 'Snap for the snare')] },
  Clap: { kind: 'drum', at: [20, 10, 2], gain: -4, width: 60, group: 'drums', effects: () => [send(-14)] },
  'Closed hat': { kind: 'drum', at: [-50, 10, 1.3], gain: -8, group: 'drums' },
  'Open hat': { kind: 'drum', at: [50, 20, 1.5], gain: -7, group: 'drums' },
  Shekere: { kind: 'drum', at: [-90, 0, 1.2], gain: -6, effects: () => [fx('contour', 'Shekere, less hiss')] },
  Agogo: { kind: 'drum', at: [90, 15, 1.6], gain: -5 },
  Clave: { kind: 'drum', at: [180, 0, 1.4], gain: -6 },
  'Conga low': { kind: 'drum', at: [35, -10, 1.3], gain: -3, group: 'drums' },
  'Conga high': { kind: 'drum', at: [55, -10, 1.3], gain: -4, group: 'drums' },
  Gangan: { kind: 'drum', at: [-45, 0, 1.2], gain: -3, effects: () => [fx('palmwine', 'Talking drum body'), send(-18)] },
  'Iya ilu': { kind: 'drum', at: [-140, 0, 2], gain: -4, mode: 'room', group: 'drums' },
  Sakara: { kind: 'drum', at: [130, 5, 1.6], gain: -5, group: 'drums' },
  Bass: { kind: 'bass', at: [0, -15, 1], gain: -5, mode: 'dry', effects: () => [fx('suya', 'Fat from the bottom')] },
  'Guitar left': { kind: 'string', at: [65, 0, 1.5], gain: -3, group: 'band', effects: () => [send(-20)] },
  'Guitar right': { kind: 'string', at: [-65, 0, 1.5], gain: -3, group: 'band', effects: () => [fx('lagoon', 'Highlife guitar, even'), send(-20)] },
  'Lead guitar': { kind: 'string', at: [30, 20, 2], gain: -4, group: 'band', effects: () => [fx('delay', 'Around the block')] },
  Keys: { kind: 'keys', at: [-30, 5, 1.8], gain: -4, width: 50, group: 'band', effects: () => [fx('keke', 'Three on the road')] },
  Organ: { kind: 'keys', at: [110, 10, 2.2], gain: -5, width: 40, group: 'band', effects: () => [fx('goslow', 'Ojuelegba, 6 pm')] },
  Pad: { kind: 'keys', at: [0, 35, 3], gain: -4, mode: 'far', width: 140, group: 'band', effects: () => [send(-12)] },
  Trumpet: { kind: 'keys', at: [-20, 15, 2.2], gain: -5, group: 'band', effects: () => [send(-12)] },
  Sax: { kind: 'keys', at: [-40, 10, 2.2], gain: -5, group: 'band', effects: () => [send(-12)] },
  Trombone: { kind: 'keys', at: [40, 5, 2.4], gain: -6, group: 'band', effects: () => [send(-14)] },
  'Lead voice': { kind: 'voice', at: [0, 5, 1], gain: 0, group: 'voices', effects: () => [fx('contour', 'Vocal, clear front'), fx('lagoon', 'Vocal, front seat'), send(-16)] },
  'Answer voice': { kind: 'voice', at: [50, 5, 1.8], gain: -3, width: 30, group: 'voices', effects: () => [fx('oriki', 'Twin beside you'), send(-14)] },
  'Choir high': { kind: 'voice', at: [110, 30, 2.5], gain: -4, mode: 'room', group: 'voices', effects: () => [send(-10)] },
  'Choir middle': { kind: 'voice', at: [180, 35, 2.5], gain: -4, mode: 'room', group: 'voices', effects: () => [send(-10)] },
  'Choir low': { kind: 'voice', at: [-110, 30, 2.5], gain: -4, mode: 'room', group: 'voices', effects: () => [send(-10)] },
  Balafon: { kind: 'keys', at: [-70, -5, 1.6], gain: -4, effects: () => [fx('festac', 'Slow and wide'), send(-16)] },
  Flute: { kind: 'keys', at: [45, 40, 2], gain: -5, effects: () => [send(-10)] },
  'Conductor whistle': { kind: 'effect', at: [120, 0, 2.5], gain: -8, effects: () => [send(-14)] },
  'Danfo horn': { kind: 'effect', at: [100, 0, 4], gain: -6, effects: () => [send(-12)] },
};

/** What travels, round what, and in how many bars a lap. */
const MOVES: [Shape, string[], 1 | 2 | 4 | 8, number][] = [
  ['circle', ['Shekere', 'Agogo', 'Clave'], 4, 1.4],
  ['pendulum', ['Choir high', 'Choir middle', 'Choir low'], 8, 2.5],
  ['eight', ['Flute'], 2, 1.8],
];

/** `ids[i]` is the stored recording of DEMO_PARTS[i]. */
export function setOut(p: Project, ids: readonly string[]): void {
  p.tempo = { bpm: DEMO_BPM, beats: 4, unit: 4 };
  p.key = 'A minor';
  p.sections = SECTIONS.map(([name, bar], i) => ({ id: `part-${i}`, name, start: bar * BAR }));
  p.groups = (['drums', 'band', 'voices'] as const).map((id) => ({ id, name: id[0]!.toUpperCase() + id.slice(1), gainDb: 0, mute: false, solo: false }));
  DEMO_PARTS.forEach((part, i) => {
    const place = PLACES[part.name]!;
    const sound = newSound({ id: ids[i]!, channels: 1, frames: LOOP }, part.name, i);
    const [azimuth, elevation, distance] = place.at;
    Object.assign(sound, {
      kind: place.kind, role: KIND_ROLE[place.kind], azimuth, elevation, distance, gainDb: place.gain,
      mode: place.mode ?? 'near', width: place.width ?? 0, group: place.group ?? null, effects: place.effects?.() ?? [],
    });
    sound.clips = part.plays.flatMap(([from, to]) =>
      Array.from({ length: (to - from) / 4 }, (_, k) => ({
        id: `${part.name} ${from + 4 * k}`, audio: ids[i]!, start: (from + 4 * k) * BAR, offset: 0, length: LOOP, gainDb: 0, fadeIn: 0, fadeOut: 0,
      })),
    );
    p.sounds.push(sound);
  });
  const idOf = (name: string) => p.sounds.find((s) => s.name === name)!.id;

  const space = spaceReturn(0);
  space.space = fx('harmattan', 'Yaba front room');
  space.space.p[HARMATTAN.blend] = 1;
  p.returns.push(space);

  p.groups[0]!.glue = fx('mainland', 'Drum glue');
  // Everything makes room for the singer while the singer sings.
  p.giveWay = { ...newEffect('giveway'), lead: idOf('Lead voice') };

  p.movements = MOVES.map(([shape, names, bars, size], i) => ({ ...newMovement(`move-${i}`, shape, names.map(idOf)), bars, size }));

  // The horn of a bus going by: from the left, round in front, away to the right.
  p.lanes.push({
    target: idOf('Danfo horn'),
    control: 'azimuth',
    points: [4, 12, 20].flatMap((bar) => [
      { t: (bar + 2) * BAR, v: 110, join: 'line' as const },
      { t: (bar + 4) * BAR - RATE / 10, v: -110, join: 'step' as const },
    ]),
  });

  // Voices and skins sit low; the master lifts the top and holds the bottom back.
  p.master = { ...p.master, lowsDb: -2.5, airDb: 4 };

  p.patch = emptyPatch();
  p.patch.slow = { beats: 16, shape: 'sine' };
  p.patch.follow.sound = idOf('Kick');
  p.patch.cables = [
    { from: 'slow', target: idOf('Organ'), control: 'azimuth', amount: 0.2 },
    { from: 'follow', target: idOf('Bass'), control: 'gain', amount: -0.25 },
    { from: 'drift', target: idOf('Balafon'), control: 'azimuth', amount: 0.15 },
  ];
}
