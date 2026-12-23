// A song as it is saved: the imported sounds and every mixing decision applied to them.
import type { Layout, Mode, SourceSettings } from './audio/engine.ts';
import type { Decision } from './decisions.ts';
import { isSend, MASTER, REVERB, type Effect, type Master, type Reverb } from './effects.ts';
import { NO_SPACE, spaceSettings, type MakeSpace, type SpaceSettings } from './make-space.ts';
import type { MotionPoint } from './motion.ts';

/** The roles used by published work on automatic upmixing, so mixes can be compared. */
export const ROLES = ['spotlight', 'foundation', 'percussion', 'accompanying_parts', 'atmosphere', 'others'] as const;
export type Role = (typeof ROLES)[number];

export interface AudioRef {
  id: string;
  channels: 1 | 2;
  /** Length at 48 kHz. */
  frames: number;
}

/** A render of a sound's inserts that playback uses in their place. */
export interface Frozen {
  /** A hash of the audio and the settings it was made from, and its file's name. */
  key: string;
  /** The inserts it holds, as `insertsOf` writes them. */
  inserts: string;
}

export interface Sound extends AudioRef {
  name: string;
  role: Role;
  azimuth: number;
  elevation: number;
  distance: number;
  width: number;
  gainDb: number;
  mode: Mode;
  lockLevel: boolean;
  mute: boolean;
  solo: boolean;
  /** Recorded movement. While present it decides where the sound is. */
  motion: MotionPoint[] | null;
  effects: Effect[];
  frozen?: Frozen | null;
}

export interface Project {
  version: 1;
  id: string;
  name: string;
  created: string;
  /** How many times the song has been opened for mixing. */
  session: number;
  sounds: Sound[];
  /** The producer's own stereo mix, if one was added. */
  reference: AudioRef | null;
  layout: Layout;
  /** Whole mixes kept under A, B, C and D. */
  snapshots: (Mix | null)[];
  decisions: Decision[];
  reverb: Reverb;
  master: Master;
  makeSpace: MakeSpace;
}

/** Everything about how a song is mixed, apart from what its sounds are called and are. */
export interface Mix {
  layout: Layout;
  reverb: Reverb;
  master: Master;
  makeSpace: MakeSpace;
  sounds: Pick<Sound, 'id' | (typeof MIXED)[number]>[];
}

const MIXED = ['azimuth', 'elevation', 'distance', 'width', 'gainDb', 'mode', 'lockLevel', 'mute', 'solo', 'motion', 'effects'] as const;

/** Fills in what songs saved by earlier versions do not have. */
export function upgrade(p: Project): Project {
  p.layout ??= 'free';
  p.snapshots ??= [null, null, null, null];
  p.decisions ??= [];
  p.reverb ??= { ...REVERB };
  p.master ??= { ...MASTER };
  p.makeSpace ??= { ...NO_SPACE };
  for (const s of p.sounds) {
    s.motion ??= null;
    s.effects ??= [];
  }
  return p;
}

export function captureMix(p: Project): Mix {
  return {
    layout: p.layout,
    reverb: { ...p.reverb },
    master: { ...p.master },
    makeSpace: { ...p.makeSpace },
    sounds: p.sounds.map((s) => structuredClone(Object.fromEntries([['id', s.id], ...MIXED.map((k) => [k, s[k]])]))) as Mix['sounds'],
  };
}

/** Sounds added since the mix was kept stay as they are. */
export function applyMix(p: Project, mix: Mix): void {
  p.layout = mix.layout;
  p.reverb = { ...(mix.reverb ?? REVERB) };
  p.master = { ...(mix.master ?? MASTER) };
  p.makeSpace = { ...(mix.makeSpace ?? NO_SPACE) };
  for (const kept of mix.sounds) {
    const sound = p.sounds.find((s) => s.id === kept.id);
    if (sound) Object.assign(sound, structuredClone(kept));
  }
}

export const sameMix = (a: Mix, b: Mix): boolean => JSON.stringify(a) === JSON.stringify(b);

export function guessRole(name: string): Role {
  const n = name.toLowerCase();
  if (/vox|vocal|voice|lead|sing/.test(n)) return /back|bv|choir|harm/.test(n) ? 'accompanying_parts' : 'spotlight';
  if (/bass|808|sub/.test(n)) return 'foundation';
  if (/kick|snare|hat|drum|perc|shak|clap|conga|tom|cymbal|rim/.test(n)) return 'percussion';
  if (/pad|atmos|amb|fx|reverb|delay|noise/.test(n)) return 'atmosphere';
  if (/key|piano|gtr|guitar|synth|organ|string|horn|chord|pluck/.test(n)) return 'accompanying_parts';
  return 'others';
}

/**
 * Every sound starts in front at one metre, so that each placement is the mixer's own
 * and never a default the app chose.
 */
export function newSound(ref: AudioRef, name: string): Sound {
  return {
    ...ref,
    name,
    role: guessRole(name),
    azimuth: 0,
    elevation: 0,
    distance: 1,
    width: ref.channels === 2 ? 60 : 0,
    gainDb: 0,
    mode: 'near',
    lockLevel: false,
    mute: false,
    solo: false,
    motion: null,
    effects: [],
  };
}

export const dbToGain = (db: number): number => Math.pow(10, db / 20);

export const inserts = (s: Sound): Effect[] => s.effects.filter((e) => !isSend(e.type));
export const insertsOf = (s: Sound): string => JSON.stringify(inserts(s));

/** A frozen sound whose inserts have changed since, by an undo or a kept mix, plays live. */
export const isFrozen = (s: Sound): boolean => !!s.frozen && s.frozen.inserts === insertsOf(s);

export const frozenId = (key: string) => `frozen-${key}`;

/** What the engine plays: every sound, or its frozen render, then the stereo mix if there is one. */
export function tracks(p: Project): AudioRef[] {
  const sounds = p.sounds.map((s) => (isFrozen(s) ? { id: frozenId(s.frozen!.key), channels: s.channels, frames: s.frames } : s));
  return p.reference ? [...sounds, p.reference] : sounds;
}

export const songFrames = (p: Project): number => Math.max(0, ...tracks(p).map((s) => s.frames));

export type Side = 'stereo' | 'space';

/** The engine settings for one side of the Stereo | Space switch. */
export interface Render {
  layout: Layout;
  settings: SourceSettings[];
  paths: (MotionPoint[] | null)[];
  effects: Effect[][];
  reverb: Reverb;
  master: Master;
  space: SpaceSettings;
}

const PLAIN = { azimuth: 0, elevation: 0, distance: 1, width: 0, mode: 'dry', lockLevel: true } as const;

/**
 * Space is the mix as placed. Stereo is the producer's own stereo mix or, without one, the
 * sounds at their fader levels with their inserts but nothing placed: no delay, reverb, master
 * push or room made for speech. `trimDb` is the loudness match.
 */
export function render(p: Project, side: Side, trimDb = 0): Render {
  const soloed = p.sounds.some((s) => s.solo);
  const trim = dbToGain(trimDb);
  const heard = (s: Sound) => (s.mute || (soloed && !s.solo) ? 0 : dbToGain(s.gainDb) * trim);
  const space = side === 'space';
  const settings: SourceSettings[] = p.sounds.map((s) =>
    space
      ? {
          azimuth: s.azimuth,
          elevation: s.elevation,
          distance: s.distance,
          width: s.width,
          gain: heard(s),
          mode: s.mode,
          lockLevel: s.lockLevel,
        }
      : { ...PLAIN, gain: p.reference ? 0 : heard(s) },
  );
  const paths = p.sounds.map((s) => (space ? s.motion : null));
  // A frozen sound's inserts are already in its audio.
  const effects = p.sounds.map((s) =>
    s.effects.filter((e) => (isSend(e.type) ? space : !isFrozen(s))),
  );
  if (p.reference) {
    settings.push({ ...PLAIN, gain: space ? 0 : trim });
    paths.push(null);
    effects.push([]);
  }
  return {
    layout: space ? p.layout : 'free',
    settings,
    paths,
    effects,
    reverb: p.reverb,
    master: space ? p.master : MASTER,
    space: spaceSettings(space ? p.makeSpace : NO_SPACE, p.sounds.map((s) => s.id)),
  };
}
