// A song as it is saved: the sounds, where their recordings sit in time and every mixing
// decision applied to them.
import type { Zone } from './audio/engine.ts';
import { cartesian, polar } from './export/adm.ts';
import { DELIVERY_SETTINGS, type Delivery } from './delivery.ts';
import type { HeadphoneMode } from './export/dbmd.ts';
import { spaceOfEnvironment, type EnvironmentId } from './environments.ts';
import { copy } from './copy.ts';
import type { Lane, Moves } from './automation.ts';
import { RATE, type Layout, type Mode, type SourceSettings } from './audio/engine.ts';
import { SETUPS } from './setups.ts';
import type { BlindTest } from './blind/test.ts';
import type { Decision } from './decisions.ts';
import { EKO, GOSLOW, HARMATTAN, isInsert, isSend, KEKE, keyNotes, limitOf, MASTER, noteMs, newEffect, ORIKI, REVERB, stepSamples, turnHz, type Effect, type Master, type Reverb, type RoomRef } from './effects.ts';
import type { MotionPoint } from './motion.ts';
import { movementOf, travelOf, type Movement } from './movement.ts';
import { signalOf, type Patch, type Wire } from './patch.ts';
import { upgrade } from './upgrade.ts';

export { upgrade };
export const VERSION = 2;

/** The roles used by published work on automatic upmixing, so mixes can be compared. */
export const ROLES = ['spotlight', 'foundation', 'percussion', 'accompanying_parts', 'atmosphere', 'others'] as const;
export type Role = (typeof ROLES)[number];

/** A stored recording. It is never changed. */
export interface AudioRef {
  id: string;
  channels: 1 | 2;
  /** Length at 48 kHz. */
  frames: number;
  /** Where the clip editor worked this one out from another of the sound's recordings. */
  made?: Made;
}

/** How a recording was shaped: the whole of `of`, stretched, pitched or turned round. */
export interface Made {
  of: string;
  stretch: number;
  /** Semitones. */
  pitch: number;
  throat: number;
  reverse: boolean;
  /** Taken apart by its periods, as a single voice. */
  voice: boolean;
}

/** A stretch of one recording placed in the song. Times are in frames at 48 kHz. */
export interface Clip {
  id: string;
  /** The recording it plays, one of its sound's takes. */
  audio: string;
  /** Where it starts in the song. */
  start: number;
  /** Where in the recording it starts. */
  offset: number;
  length: number;
  gainDb: number;
  fadeIn: number;
  fadeOut: number;
}

/** A render of a sound's inserts that playback uses in their place. */
export interface Frozen {
  /** A hash of the audio and the settings it was made from, and its file's name. */
  key: string;
  /** What it was made from, as `madeFrom` writes it. */
  made: string;
  /** Made by the app to keep up, and given up as soon as the sound is changed. */
  auto?: boolean;
}

export const KINDS = ['voice', 'drum', 'bass', 'keys', 'string', 'effect'] as const;
export type Kind = (typeof KINDS)[number];

/** The colours a sound can be shown in. */
// The six kinds' colours, in KINDS' order (theme.css has them under the same names): checked for
// contrast on the panels and for the three common kinds of colour blindness.
export const COLOURS = ['#f9e6a3', '#e4705d', '#6f89b6', '#62bbad', '#bb91f3', '#a5cf75'] as const;

/** What a kind of sound does in a mix, for comparing with published work. */
export const KIND_ROLE: Record<Kind, Role> = {
  voice: 'spotlight', drum: 'percussion', bass: 'foundation',
  keys: 'accompanying_parts', string: 'accompanying_parts', effect: 'atmosphere',
};

/** A name from a file's name: no extension, track number or underscores. */
export function cleanName(file: string): string {
  const stem = file.replace(/\.[^.]*$/, '');
  const spaced = stem.replace(/[_.]+/g, ' ').replace(/\s+/g, ' ').trim();
  // A track number is up to two digits, or starts with a nought, so that "808 bass" keeps its name.
  const name = spaced.replace(/^(0\d{0,2}|[1-9]\d?)( ?- ?| )(?=\D)/, '');
  return name ? name[0]!.toUpperCase() + name.slice(1) : stem;
}

export interface Sound {
  id: string;
  name: string;
  /** The file it came from, as it was named. */
  file: string;
  /** What it is, if the person has said. */
  kind: Kind | null;
  colour: string;
  channels: 1 | 2;
  /** The recordings it has, each with its number of channels. */
  takes: AudioRef[];
  clips: Clip[];
  /** The id of its group. */
  group: string | null;
  role: Role;
  azimuth: number;
  elevation: number;
  distance: number;
  width: number;
  gainDb: number;
  mode: Mode;
  /** Multiplies the mode's share of the room. */
  room: number;
  /** The sound's share of the room's first reflections and of its tail, each 1 as the room has it. */
  early?: number;
  tail?: number;
  lockLevel: boolean;
  /** Speakers it comes from in place of where it stands: a percentage for each, by name. */
  sends?: Record<string, number>;
  /** Percentage of it that also goes to the subwoofer. */
  lfe?: number;
  /** Standard mode: how big the sound is, 0 for a point to 1 for the whole room. */
  size?: number;
  /** Standard mode: it plays from the nearest speaker alone. */
  snap?: boolean;
  /** Standard mode: the speakers it may use. */
  zones?: Zone;
  /** The low channel of an imported mix: in a speaker file it goes to the LFE and nowhere else. */
  low?: true;
  /** Goes into the bed of an Atmos file instead of being an object of its own. */
  bed?: boolean;
  /** Where its front points, in degrees from the line to the listener; 0 where unset. */
  facing?: number;
  /** The angle it radiates into, in degrees; all round where unset. */
  opening?: number;
  /** Something in the way of its direct sound, 0 to 1. */
  muffle?: number;
  doppler?: boolean;
  /** The sound that moves with this one: across the middle from it, or by the same step. */
  pair?: { with: string; mirror: boolean };
  /** How a renderer is to play it on headphones; Mid where nothing is chosen. */
  binaural?: HeadphoneMode;
  mute: boolean;
  solo: boolean;
  /** Recorded movement. While present it decides where the sound is. */
  motion: MotionPoint[] | null;
  /** The recorded movement may pass through the head, where otherwise it goes round. */
  through: boolean;
  effects: Effect[];
  frozen?: Frozen | null;
}

/** Sounds whose levels move together. */
export interface Group {
  id: string;
  name: string;
  gainDb: number;
  mute: boolean;
  solo: boolean;
  /** Give Way for its members that have none of their own. */
  giveWay?: Effect | null;
  /** Third Mainland, holding its members together. */
  glue?: Effect | null;
}

/** Where sends go and what comes back into the mix. */
export interface Return {
  id: string;
  name: string;
  gainDb: number;
  mute: boolean;
  /** The room reverb's settings, on the room return. */
  reverb?: Reverb;
  /** The Harmattan on a space return. */
  space?: Effect;
}

/** The sound whose Harmattan is its own, if one is. */
export const ownSpace = (p: Pick<Project, 'sounds'>): Sound | undefined =>
  p.sounds.find((s) => s.effects.some((e) => e.type === 'harmattan' && sendsTo(e) === null));

/** Keeps one sound at most with its own Harmattan, and makes the returns that sounds send to. */
export function settleSpaces(p: Pick<Project, 'sounds' | 'returns'>): void {
  const keeper = ownSpace(p);
  for (const sound of p.sounds) {
    for (const effect of sound.effects) {
      if (effect.type !== 'harmattan') continue;
      if (sendsTo(effect) === null && sound !== keeper) effect.p[HARMATTAN.goes] = 1;
      const slot = sendsTo(effect);
      if (slot !== null && !spaceOf(p, slot)) {
        p.returns.push(spaceReturn(slot));
        p.returns.sort((a, b) => a.id.localeCompare(b.id));
      }
    }
  }
}

/** The space returns, in the order the engine holds them. */
export const SPACES = ['space1', 'space2'] as const;
export type SpaceSlot = 0 | 1;

export const spaceOf = (p: Pick<Project, 'returns'>, slot: SpaceSlot): Return | undefined =>
  p.returns.find((r) => r.id === SPACES[slot]);

/** A space return as first made: all reverb, since what is sent to it is heard dry elsewhere. */
export function spaceReturn(slot: SpaceSlot): Return {
  const space = newEffect('harmattan');
  space.p[HARMATTAN.blend] = 1;
  return { id: SPACES[slot], name: `Space ${slot + 1}`, gainDb: 0, mute: false, space };
}

/** The return a sound's Harmattan sends to, or null when it is the sound's own. */
export function sendsTo(effect: Effect): SpaceSlot | null {
  const goes = Math.round(effect.p[HARMATTAN.goes] ?? 1);
  return goes === 1 || goes === 2 ? ((goes - 1) as SpaceSlot) : null;
}

export interface TempoChange {
  bar: number;
  bpm: number;
  beats: number;
  unit: number;
}

export interface Tempo {
  /** Beats a minute, or null until the mixer has said. Audio is never moved to fit it. */
  bpm: number | null;
  beats: number;
  unit: number;
  /** Where it changes, each at the start of a bar, in order. */
  changes?: TempoChange[];
}

export type Panner = 'free' | 'standard';

export interface Section {
  id: string;
  name: string;
  /** Where it starts, in frames. It ends where the next one starts. */
  start: number;
}

export interface Project {
  version: typeof VERSION;
  id: string;
  name: string;
  created: string;
  /** How many times the song has been opened for mixing. */
  session: number;
  sounds: Sound[];
  groups: Group[];
  /** The first is the room reverb that every reverb send feeds; then any space returns. */
  returns: Return[];
  lanes: Lane[];
  /** Paths shared by sounds that travel round them. */
  movements: Movement[];
  tempo: Tempo;
  /** Such as "D major", or null. */
  key: string | null;
  sections: Section[];
  /** The patch bay, once a song has used it. */
  patch?: Patch;
  /** What playing goes round: from `from` to `to`, or the whole song while `to` is 0. */
  loop: { on: boolean; from: number; to: number };
  /** The producer's own stereo mix, if one was added. */
  reference: AudioRef | null;
  /** Songs to compare the tone with, each kept only as its average spectrum. */
  tones?: { name: string; bands: number[] }[];
  layout: Layout;
  /**
   * How places are turned into speaker levels: 'standard' by place in a room box, as Atmos tools
   * do (ITU-R BS.2127), otherwise by angle and distance. Songs from before this have none.
   */
  panner?: Panner;
  /** 2: the second room model. Songs from before it have none, and sound as they did. */
  /** 2 and 3 are the second room model; 3 has the car as real cars measure it. Unset, the first. */
  rooms?: 2 | 3;
  /** Sounds closer than a metre are heard as near the head; new songs have it. */
  near?: true;
  /** What a delivery file says besides its sound (delivery.ts); the usual where there is none. */
  delivery?: Delivery;
  /** A film beside the timeline: its name, and the song time, in seconds, its first frame falls on. */
  picture?: { name: string; start: number };
  /** EQ and a compressor over the bed: one setting, and one detector, for every sound in it. */
  bedBus?: { eq?: Effect; glue?: Effect };
  /** Renders are dithered to 24 bits; new songs are, and songs made before keep their bytes. */
  dither?: boolean;
  /** The space the Space side is heard in. */
  environment: EnvironmentId;
  /** Whole mixes kept under A, B, C and D. */
  snapshots: (Mix | null)[];
  decisions: Decision[];
  /** Blind tests, with their answers. */
  tests: BlindTest[];
  master: Master;
  /** Give Way for every sound that has none of its own or of its group's. */
  giveWay?: Effect | null;
}

/** Everything about how a song is mixed, apart from what its sounds are and when they play. */
export interface Mix {
  layout: Layout;
  panner?: Panner;
  rooms?: 2 | 3;
  near?: true;
  bedBus?: Project['bedBus'];
  environment: EnvironmentId;
  returns: Return[];
  groups: Group[];
  lanes: Lane[];
  movements: Movement[];
  master: Master;
  /** Give Way for every sound that has none of its own or of its group's. */
  giveWay?: Effect | null;
  patch?: Patch;
  sounds: Pick<Sound, 'id' | (typeof MIXED)[number]>[];
}

const MIXED = [
  'group', 'azimuth', 'elevation', 'distance', 'width', 'gainDb', 'mode', 'room', 'lockLevel', 'mute', 'solo',
  'motion', 'through', 'effects', 'sends', 'lfe', 'size', 'snap', 'zones', 'bed', 'early', 'tail', 'binaural', 'facing', 'opening', 'muffle', 'doppler',
] as const;

export const WHOLE_SONG = { on: true, from: 0, to: 0 };

export const roomReturn = (reverb: Reverb = REVERB): Return =>
  ({ id: 'room', name: 'Room reverb', gainDb: 0, mute: false, reverb: { ...reverb } });

export function emptyProject(name: string): Project {
  return {
    version: VERSION,
    id: crypto.randomUUID(),
    name,
    created: new Date().toISOString(),
    session: 1,
    sounds: [],
    groups: [],
    returns: [roomReturn()],
    lanes: [],
    movements: [],
    tempo: { bpm: null, beats: 4, unit: 4 },
    key: null,
    sections: [],
    loop: { ...WHOLE_SONG },
    reference: null,
    layout: 'free',
    panner: 'standard',
    rooms: 3,
    near: true,
    dither: true,
    environment: 'small-studio',
    snapshots: [null, null, null, null],
    decisions: [],
    tests: [],
    master: { ...MASTER },
    giveWay: null,
  };
}

export function captureMix(p: Project): Mix {
  return copy({
    layout: p.layout,
    panner: p.panner,
    rooms: p.rooms,
    near: p.near,
    bedBus: p.bedBus,
    environment: p.environment,
    returns: p.returns,
    groups: p.groups,
    lanes: p.lanes,
    movements: p.movements,
    master: p.master,
    giveWay: p.giveWay,
    patch: p.patch,
    sounds: p.sounds.map((s) => Object.fromEntries([['id', s.id], ...MIXED.map((k) => [k, s[k]])])) as Mix['sounds'],
  });
}

/** Sounds, groups and returns made since the mix was kept stay as they are. */
export function applyMix(p: Project, mix: Mix): void {
  const kept = copy(mix);
  p.layout = kept.layout;
  p.panner = kept.panner;
  p.rooms = kept.rooms;
  p.near = kept.near;
  p.bedBus = kept.bedBus;
  p.environment = kept.environment ?? p.environment;
  p.master = kept.master;
  p.giveWay = kept.giveWay;
  p.patch = kept.patch;
  for (const list of ['returns', 'groups'] as const) {
    for (const old of kept[list]) {
      const now = p[list].find((x) => x.id === old.id);
      if (now) Object.assign(now, old);
    }
  }
  const then = new Set([...kept.sounds, ...kept.groups, ...kept.returns].map((x) => x.id));
  p.lanes = [...kept.lanes, ...p.lanes.filter((l) => !then.has(l.target))];
  // Sounds added since keep travelling as they do.
  const newer = p.movements.map((m) => ({ ...m, members: m.members.filter((id) => !then.has(id)) })).filter((m) => m.members.length);
  p.movements = [
    ...kept.movements.map((m) => ({ ...m, members: [...m.members, ...(newer.find((n) => n.id === m.id)?.members ?? [])] })),
    ...newer.filter((n) => !kept.movements.some((m) => m.id === n.id)),
  ];
  for (const old of kept.sounds) {
    const sound = p.sounds.find((s) => s.id === old.id);
    if (sound) Object.assign(sound, old);
  }
  settleSpaces(p);
}

export const sameMix = (a: Mix, b: Mix): boolean => heard(a) === heard(b);

// The setting that A|B is holding aside makes no difference to what is heard.
const heard = (mix: Mix) => JSON.stringify(mix, (key, value) => (key === 'b' || key === 'side' ? undefined : value));

export function guessRole(name: string): Role {
  const n = name.toLowerCase();
  if (/vox|vocal|voice|lead|sing/.test(n)) return /back|bv|choir|harm/.test(n) ? 'accompanying_parts' : 'spotlight';
  if (/bass|808|sub/.test(n)) return 'foundation';
  if (/kick|snare|hat|drum|perc|shak|clap|conga|tom|cymbal|rim/.test(n)) return 'percussion';
  if (/pad|atmos|amb|fx|reverb|delay|noise/.test(n)) return 'atmosphere';
  if (/key|piano|gtr|guitar|synth|organ|string|horn|chord|pluck/.test(n)) return 'accompanying_parts';
  return 'others';
}

/** A clip that plays the whole of a recording from the start of the song. */
export const wholeClip = (ref: AudioRef): Clip =>
  ({ id: ref.id, audio: ref.id, start: 0, offset: 0, length: ref.frames, gainDb: 0, fadeIn: 0, fadeOut: 0 });

/**
 * Every sound starts in front at one metre, so that each placement is the mixer's own
 * and never a default the app chose.
 */
/** Whether a file's name sounds like something usually mixed into the bed: ambience and wide
 *  layers rather than a part with a place of its own. Only ever offered, never applied. */
export const suggestsBed = (name: string): boolean =>
  /\b(room|rooms|overheads?|oh|amb|ambien\w*|pads?|reverb|verb|crowd|audience|atmos\w*|drone)\b/i.test(cleanName(name));

export function newSound(ref: AudioRef, name: string, number = 0, file = name): Sound {
  return {
    id: ref.id,
    name,
    file,
    kind: null,
    colour: COLOURS[number % COLOURS.length]!,
    channels: ref.channels,
    takes: [{ id: ref.id, channels: ref.channels, frames: ref.frames }],
    clips: [wholeClip(ref)],
    group: null,
    role: guessRole(name),
    azimuth: 0,
    elevation: 0,
    distance: 1,
    width: ref.channels === 2 ? 60 : 0,
    gainDb: 0,
    mode: 'near',
    room: 1,
    lockLevel: false,
    mute: false,
    solo: false,
    motion: null,
    through: false,
    effects: [],
  };
}

export const dbToGain = (db: number): number => Math.pow(10, db / 20);

export const inserts = (s: Sound): Effect[] =>
  s.effects.filter((e) => isInsert(e.type)).map(({ type, on, p }) => ({ type, on, p }));

/**
 * An effect as the engine takes it in a song: Go Slow is told how long its steps are at the
 * song's tempo, and Oriki the notes of its key.
 */
export const inSong = (e: Effect, song: Pick<Project, 'tempo' | 'key'>): Effect =>
  e.type === 'goslow' ? { ...e, p: [...e.p.slice(0, GOSLOW.length + 1), stepSamples(e.p[GOSLOW.length] ?? 1, song.tempo.bpm)] }
  : e.type === 'oriki' ? { ...e, p: [...e.p.slice(0, ORIKI.key), keyNotes(song.key)] }
  : e;

export const isInsertControl = (control: string): boolean => {
  const [fx, type] = control.split('.');
  return fx === 'fx' && isInsert(type as Effect['type']);
};

export const isInsertLane = (lane: Lane): boolean => isInsertControl(lane.control);

export const insertLanes = (p: Project, s: Sound): Lane[] => p.lanes.filter((l) => l.target === s.id && isInsertLane(l));

/** Everything a frozen render depends on. */
export const madeFrom = (p: Project, s: Sound): string => {
  const cables = insertCables(p, s);
  return JSON.stringify([inserts(s).map((e) => inSong(e, p)), s.clips, insertLanes(p, s), ...(cables.length ? [cables] : [])]);
};

/** The cables to a sound's inserts, each with everything its source depends on but the audio. */
const insertCables = (p: Project, s: Sound) =>
  (p.patch?.cables ?? [])
    .filter((c) => c.target === s.id && c.control.startsWith('fx.') && isInsert(c.control.split('.')[1] as Effect['type']))
    .map((c) => {
      const source = c.from.startsWith('macro')
        ? p.patch!.macros[Number(c.from.slice(5)) - 1]
        : c.from === 'follow'
          ? p.sounds.find((x) => x.id === p.patch!.follow.sound)?.clips
          : c.from === 'tilt'
            ? null
            : p.patch![c.from as 'slow' | 'quick' | 'steps' | 'drift'];
      return [c, source, p.tempo.bpm];
    });

/** A song without a tempo moves its sources as at this one. */
export const FALLBACK_TEMPO = 120;

/** The cables to one sound or return, as the audio thread needs them. `followed` is the follower's levels. */
export function wiresTo(p: Project, target: string, followed: Uint8Array | null): Wire[] {
  return (p.patch?.cables ?? [])
    .filter((c) => c.target === target && c.amount)
    .map((c) => ({ control: c.control, amount: c.amount, signal: signalOf(p.patch!, c.from, p.tempo.bpm ?? FALLBACK_TEMPO, followed) }));
}

/** A frozen sound that has changed since, by an edit, an undo or a kept mix, plays live. */
export const isFrozen = (p: Project, s: Sound): boolean => !!s.frozen && s.frozen.made === madeFrom(p, s);

/** Frozen by hand, so that its effects wait for Unfreeze. The app's own freezes give way. */
export const isHeld = (p: Project, s: Sound): boolean => isFrozen(p, s) && !s.frozen!.auto;

export const frozenId = (key: string) => `frozen-${key}`;

/** A frozen render runs on this long past the last clip, for what the inserts still hold. */
export const FROZEN_TAIL = RATE;

/** Where the last clip of a sound ends. */
export const soundEnd = (s: Sound): number => s.clips.reduce((end, c) => Math.max(end, c.start + c.length), 0);

/** A clip as it is read: `gain` in place of dB, and no id. */
export interface Piece {
  audio: string;
  start: number;
  offset: number;
  length: number;
  gain: number;
  fadeIn: number;
  fadeOut: number;
}

/** What one input of the engine plays. */
export interface Track {
  channels: 1 | 2;
  clips: Piece[];
}

const piece = ({ audio, start, offset, length, gainDb, fadeIn, fadeOut }: Clip): Piece =>
  ({ audio, start, offset, length, gain: dbToGain(gainDb), fadeIn, fadeOut });

const whole = (audio: string, frames: number): Piece =>
  ({ audio, start: 0, offset: 0, length: frames, gain: 1, fadeIn: 0, fadeOut: 0 });

export const soundTrack = (s: Sound): Track => ({ channels: s.channels, clips: s.clips.map(piece) });

/** What the engine plays: every sound, or its frozen render, then the stereo mix if there is one. */
export function tracks(p: Project): Track[] {
  const sounds = p.sounds.map((s) =>
    isFrozen(p, s)
      ? { channels: s.channels, clips: [whole(frozenId(s.frozen!.key), soundEnd(s) + FROZEN_TAIL)] }
      : soundTrack(s),
  );
  const ref = p.reference;
  return ref ? [...sounds, { channels: ref.channels, clips: [whole(ref.id, ref.frames)] }] : sounds;
}

export const songFrames = (p: Project): number => Math.max(p.reference?.frames ?? 0, ...p.sounds.map(soundEnd));

export type Side = 'stereo' | 'space';

/** The Give Way a sound is under: its own, else its group's, else the whole mix's. */
export function giveWayOf(p: Pick<Project, 'groups' | 'giveWay'>, s: Sound): Effect | null {
  return s.effects.find((e) => e.type === 'giveway') ?? p.groups.find((g) => g.id === s.group)?.giveWay ?? p.giveWay ?? null;
}

/** The engine settings for one side of the Stereo | Space switch. */
export interface Render {
  layout: Layout;
  /** The numbers of the environment (environments.ts), or null for the measured room. */
  environment: readonly number[] | null;
  settings: SourceSettings[];
  paths: (MotionPoint[] | null)[];
  /** For each path, whether it may pass through the head. */
  through: boolean[];
  effects: Effect[][];
  reverb: Reverb;
  /** The two space returns, null where the song has none. */
  spaces: (SpaceRender | null)[];
  /** The loaded room of each space: the two returns, then the sound whose Harmattan is its own. */
  rooms: (RoomRef | null)[];
  master: Master;
  /** The sources that have lanes. */
  moves: Moves[];
  /** The sounds that go into the bed of an Atmos file by the mixer's choice. */
  bed?: boolean[];
  /** How each source is heard on headphones, and what else the delivery file says. */
  headphones?: HeadphoneMode[];
  delivery?: Delivery;
  dither?: boolean;
}

export interface SpaceRender {
  p: number[];
  /** On what is sent to it: the return's level, or 0 when it is muted or off. */
  gain: number;
  /** Its level as set, which a lane may move, and what mute and loudness match multiply it by. */
  gainDb: number;
  scale: number;
  lanes: Lane[];
  wires?: Wire[];
}

/** Standard mode is in force: a song for headphones has no room of speakers to place in. */
export const isStandard = (p: Pick<Project, 'panner' | 'layout'>): boolean => p.panner === 'standard' && p.layout !== 'free';

/** Where a sound is in the room box: right, front and up, each -1 to 1. */
export function boxOf(s: Pick<Sound, 'azimuth' | 'elevation' | 'distance'>): [number, number, number] {
  const reach = Math.min(1, s.distance);
  const [x, y, z] = cartesian(s.azimuth, s.elevation);
  return [x * reach, y * reach, z * reach];
}

/** The direction and distance that stand for a place in the room box. */
export function atBox(x: number, y: number, z: number): Pick<Sound, 'azimuth' | 'elevation' | 'distance'> {
  return Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) < 0.01 ? { azimuth: 0, elevation: 0, distance: 0.01 } : polar(x, y, z);
}

/**
 * Changes how the song is placed. Every sound keeps its direction, and its level at the
 * listener: what distance took from it in Free mode goes to its fader in Standard, and comes back
 * off it on the way back.
 */
export function setPanner(p: Project, to: Panner): void {
  if ((p.panner ?? 'free') === to) return;
  for (const s of p.sounds) {
    if (s.lockLevel) continue;
    const taken = -20 * Math.log10(Math.max(s.distance, 0.5));
    s.gainDb += to === 'standard' ? taken : -taken;
  }
  p.panner = to;
}

const PLAIN = { azimuth: 0, elevation: 0, distance: 1, width: 0, mode: 'dry', lockLevel: true, room: 1 } as const;

/** What a sound's speaker levels come to in this layout, for the engine. */
function sent(s: Sound, layout: Layout): Pick<SourceSettings, 'sends' | 'bass'> {
  if (layout === 'free') return s.low ? { bass: 2 } : {};
  const sends = SETUPS[layout].order.split(' ').map((name) => (s.sends?.[name] ?? 0) / 100);
  // Over 1 the engine takes it to mean the low channel alone.
  return { sends: sends.some((v) => v > 0) ? sends : undefined, bass: s.low ? 2 : s.lfe ? s.lfe / 100 : undefined };
}

/**
 * Space is the mix as placed. Stereo is the producer's own stereo mix or, without one, the
 * sounds at their levels with their inserts but nothing placed: no delay, reverb, master push
 * or room made for speech. `trimDb` is the loudness match.
 */
/** Lanes of the controls in `held`, as `target/control`, are left out while they are written. */
/**
 * A render with the loudness match on it, as `render` gives one when told the trim. The sounds
 * that automation sets carry their own copy of it, which must change with the rest.
 */
export function trimmed(r: Render, db: number): Render {
  const gain = dbToGain(db);
  return {
    ...r,
    settings: r.settings.map((s) => ({ ...s, gain: s.gain * gain })),
    moves: r.moves.map((m) => ({ ...m, scale: m.scale * gain })),
  };
}

/** The engine's group for the bed's compressor: past any a song makes. */
export const BED_GROUP = 128;

export function render(p: Project, side: Side, trimDb = 0, held?: ReadonlySet<string>, followed: Uint8Array | null = null): Render {
  const soloed = p.sounds.some((s) => s.solo) || p.groups.some((g) => g.solo);
  const trim = dbToGain(trimDb);
  const space = side === 'space';
  const room = p.returns[0]!;
  const settings: SourceSettings[] = [];
  const effects: Effect[][] = [];
  const moves: Moves[] = [];
  p.sounds.forEach((s, source) => {
    const group = p.groups.find((g) => g.id === s.group);
    const silent = s.mute || group?.mute || (soloed && !s.solo && !group?.solo);
    const scale = silent || (!space && p.reference) ? 0 : trim;
    const groupDb = group?.gainDb ?? 0;
    const gain = scale * dbToGain(s.gainDb) * dbToGain(groupDb);
    settings.push(
      space
        ? {
            azimuth: s.azimuth,
            elevation: s.elevation,
            distance: s.distance,
            width: s.width,
            gain,
            mode: s.mode,
            lockLevel: s.lockLevel,
            room: s.room,
          }
        : // A mono file sits in both channels at its own level, as it did in the mix it was exported from.
          { ...PLAIN, gain: s.channels === 1 ? gain * Math.SQRT2 : gain },
    );
    if (space) Object.assign(settings.at(-1)!, sent(s, p.layout));
    if (space && ((s.early ?? 1) !== 1 || (s.tail ?? 1) !== 1)) settings.at(-1)!.parts = [s.early ?? 1, s.tail ?? 1];
    if (space && (p.near || s.facing || s.opening !== undefined || s.muffle || s.doppler)) {
      settings.at(-1)!.body = { facing: s.facing ?? 0, opening: s.opening ?? 360, muffle: s.muffle ?? 0, doppler: !!s.doppler, near: !!p.near };
    }
    if (space && isStandard(p)) settings.at(-1)!.box = { size: s.size ?? 0, snap: !!s.snap, zones: s.zones ?? 'all' };
    // A frozen sound's inserts are already in its audio. A send's level includes its return's.
    const frozen = isFrozen(p, s);
    effects.push(
      s.effects
        .filter((e) => (isSend(e.type) ? space && !(e.type === 'reverb' && room.mute) : isInsert(e.type) && !frozen))
        .map((e) => (e.type === 'reverb' && room.gainDb ? { ...e, p: [e.p[0]! + room.gainDb, ...e.p.slice(1)] } : e))
        .map((e) => inSong(e, p))
        // A delay set in note values takes its time from the tempo.
        .map((e) => {
          const note = e.type === 'delay' && p.tempo.bpm ? (e.p[EKO.note] ?? 0) : 0;
          return note ? { ...e, p: e.p.map((v, k) => (k === EKO.time ? noteMs(note, p.tempo.bpm!) : v)) } : e;
        }),
    );
    // Owambe spreads the sound where it is placed, and Keke stands its voices round it.
    const fan = space ? s.effects.find((e) => e.type === 'owambe') : undefined;
    if (fan) effects.at(-1)!.push(fan);
    const trio = space ? s.effects.find((e) => e.type === 'keke') : undefined;
    if (trio) {
      const note = p.tempo.bpm ? (trio.p[KEKE.note] ?? 0) : 0;
      effects.at(-1)!.push(note ? { ...trio, p: trio.p.map((v, k) => (k === KEKE.speed ? turnHz(note, p.tempo.bpm!) : v)) } : trio);
    }
    // Give Way acts only where the sound is placed. The engine takes the lead by its place.
    const give = space ? giveWayOf(p, s) : null;
    if (give) effects.at(-1)!.push({ ...give, p: [...give.p, p.sounds.findIndex((x) => x.id === give.lead)] });
    // Third Mainland is heard on both sides, like the inserts. The engine takes the group by its place.
    // The bed's compressor takes the place of a group's on a sound that is in both.
    const bed = space && s.bed ? p.bedBus : undefined;
    if (bed?.eq?.on) effects.at(-1)!.push(bed.eq);
    if (bed?.glue?.on) effects.at(-1)!.push({ ...bed.glue, p: [...bed.glue.p, BED_GROUP] });
    else if (group?.glue) effects.at(-1)!.push({ ...group.glue, p: [...group.glue.p, p.groups.indexOf(group)] });
    const movement = space ? movementOf(p.movements, s.id) : undefined;
    const lanes = p.lanes
      .filter((l) => l.target === s.id && !held?.has(`${l.target}/${l.control}`))
      // A movement decides the place, so lanes for it wait.
      .filter((l) => !(movement && ['azimuth', 'elevation', 'distance'].includes(l.control)))
      .filter((l) => (space || l.control === 'gain' || isInsertLane(l)) && !(frozen && isInsertLane(l)))
      // A lane left by a Give Way taken off the sound must not move its group's or the mix's.
      .filter((l) => !l.control.startsWith('fx.giveway.') || s.effects.some((e) => e.type === 'giveway'))
      .map((l) =>
        l.control === 'fx.reverb.0' && room.gainDb
          ? { ...l, points: l.points.map((point) => ({ ...point, v: point.v + room.gainDb })) }
          : l,
      );
    const groupLane =
      p.lanes.find((l) => l.target === group?.id && l.control === 'gain' && l.points.length && !held?.has(`${l.target}/gain`)) ?? null;
    const travel = movement && travelOf(movement, movement.members.indexOf(s.id), p.tempo.beats, p.tempo.bpm);
    // A cable obeys what a lane for the same control would: none to a movement's place, none to
    // a frozen insert, and in stereo only levels and inserts.
    const wires = wiresTo(p, s.id, followed).filter(
      (w) =>
        !(movement && ['azimuth', 'elevation', 'distance'].includes(w.control)) &&
        (space || w.control === 'gain' || isInsertControl(w.control)) &&
        !(frozen && isInsertControl(w.control)),
    );
    if (lanes.length || groupLane || travel || wires.length) {
      moves.push({ source, scale, gainDb: s.gainDb, groupDb, lanes, group: groupLane, travel, wires });
    }
  });
  const paths = p.sounds.map((s) => (space && !movementOf(p.movements, s.id) ? s.motion : null));
  if (p.reference) {
    // Stored as one channel when its two sides are alike, so it needs the same care as a mono sound.
    const level = p.reference.channels === 1 ? Math.SQRT2 : 1;
    settings.push({ ...PLAIN, gain: space ? 0 : trim * level });
    paths.push(null);
    effects.push([]);
  }
  return {
    bed: p.sounds.map((s) => !!s.bed),
    headphones: p.sounds.map((s) => s.binaural ?? 'mid'),
    delivery: p.delivery ?? DELIVERY_SETTINGS,
    dither: !!p.dither,
    layout: space ? p.layout : 'free',
    environment: space ? spaceOfEnvironment(p.environment, p.rooms) : null,
    settings,
    paths,
    through: p.sounds.map((s) => s.through),
    effects,
    reverb: room.reverb!,
    spaces: [0, 1].map((slot) => {
      const back = spaceOf(p, slot as SpaceSlot);
      if (!back?.space) return null;
      const scale = space && !back.mute && back.space.on ? 1 : 0;
      const lanes = p.lanes.filter((l) => l.target === back.id && !held?.has(`${l.target}/${l.control}`));
      return { p: back.space.p, gain: scale * dbToGain(back.gainDb), gainDb: back.gainDb, scale, lanes, wires: wiresTo(p, back.id, followed) };
    }),
    rooms: [
      spaceOf(p, 0)?.space?.room ?? null,
      spaceOf(p, 1)?.space?.room ?? null,
      ownSpace(p)?.effects.find((e) => e.type === 'harmattan')!.room ?? null,
    ],
    // Both sides get the whole-mix controls, so they stay level. A stereo mix of the producer's
    // own is pushed and limited like the rest, but its tone and width are left as they are.
    master: space || !p.reference ? p.master : { ...MASTER, ...limitOf(p.master), on: p.master.on },
    moves,
  };
}
