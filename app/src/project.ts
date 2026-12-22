// A song as it is saved: the imported sounds and every mixing decision applied to them.
import type { Layout, Mode, SourceSettings } from './audio/engine.ts';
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
}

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
  };
}

export const songFrames = (p: Project): number =>
  Math.max(0, ...p.sounds.map((s) => s.frames), p.reference?.frames ?? 0);

export const dbToGain = (db: number): number => Math.pow(10, db / 20);

export function sourceSettings(p: Project): SourceSettings[] {
  const soloed = p.sounds.some((s) => s.solo);
  return p.sounds.map((s) => ({
    azimuth: s.azimuth,
    elevation: s.elevation,
    distance: s.distance,
    width: s.width,
    gain: s.mute || (soloed && !s.solo) ? 0 : dbToGain(s.gainDb),
    mode: s.mode,
    lockLevel: s.lockLevel,
  }));
}
