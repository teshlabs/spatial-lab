// Controls that change over the song. A lane is a list of points for one control of one sound
// or group. It is read once a block, by playback and export alike, and the engine glides to
// each new value.
import type { Engine, SourceSettings } from './audio/engine.ts';
import { EFFECTS, type Effect, type FxType } from './effects.ts';
import { valueAt } from './curve.ts';
import { FARTHEST, NEAREST } from './motion.ts';
import { travelTo, type Travel } from './movement.ts';

export { valueAt };

/** How a point is joined to the next: a straight line, an eased curve, or held until then. */
export const JOINS = ['line', 'curve', 'step'] as const;
export type Join = (typeof JOINS)[number];

export interface Point {
  /** Frames from the start of the song. */
  t: number;
  v: number;
  join: Join;
}

export interface Lane {
  /** The id of a sound or a group. */
  target: string;
  /** `gain`, a position (`azimuth` and so on), `room`, or `fx.<effect>.<control>`. A group has only `gain`. */
  control: string;
  /** In order of time. */
  points: Point[];
}

export const PLACE = ['azimuth', 'elevation', 'distance', 'width', 'room'] as const;
type Place = (typeof PLACE)[number];

const RANGES: Record<Place | 'gain', [number, number]> = {
  gain: [-200, 12],
  azimuth: [-180, 180],
  elevation: [-90, 90],
  distance: [NEAREST, FARTHEST],
  width: [0, 180],
  room: [0, 2],
};

/** The values a control can take, or null for a control there is no such thing as. */
export function rangeOf(control: string): [number, number] | null {
  if (control in RANGES) return RANGES[control as keyof typeof RANGES];
  const [fx, type, index] = control.split('.');
  const c = fx === 'fx' && type! in EFFECTS ? EFFECTS[type as FxType].controls[Number(index)] : undefined;
  return c ? [c.min, c.max] : null;
}

/** What moves one source, and what is needed to turn a level in dB into the gain it is given. */
export interface Moves {
  source: number;
  /** Mute, solo and loudness match, which multiply the levels of sound and group. */
  scale: number;
  gainDb: number;
  groupDb: number;
  lanes: Lane[];
  group: Lane | null;
  /** The movement it travels in, which then decides where it is. */
  travel?: Travel;
}

/** A space return as automation needs it: what it is set to and the lanes that change it. */
interface Space {
  p: number[];
  gain: number;
  gainDb: number;
  scale: number;
  lanes: Lane[];
}

interface MovingSpace {
  slot: number;
  p: number[];
  gain: number;
  scale: number;
  gainDb: number;
  compiled: Compiled[];
  stale: boolean;
}

/** A lane worked out once: what it sets and the values it may give. */
interface Compiled {
  points: Point[];
  min: number;
  max: number;
  /** `gain`, a place, or empty for an effect's control. */
  name: Place | 'gain' | '';
  effect: string;
  index: number;
}

interface Moving extends Moves {
  compiled: Compiled[];
  settings: SourceSettings | null;
  effects: Effect[];
  /** Set when the engine has been given other settings since the last block. */
  stale: boolean;
}

const gainOf = (db: number) => Math.pow(10, db / 20);
const DEGREES = 180 / Math.PI;

/**
 * Applies lanes to an engine that already holds the song's settings. It keeps copies of the
 * settings it changes, so reading a block's values allocates nothing.
 */
export class Automator {
  private moving: Moving[] = [];
  private spaces: MovingSpace[] = [];
  private settings: readonly SourceSettings[] = [];
  private readonly effects: (readonly Effect[])[] = [];
  private readonly spot = new Float64Array(3);

  /** Forgets everything, for another song. */
  clear(): void {
    this.moving = [];
    this.spaces = [];
    this.settings = [];
    this.effects.length = 0;
  }

  /** Gives the engine the space returns, and keeps those that lanes move. */
  setSpaces(spaces: readonly (Space | null)[], engine: Engine): void {
    this.spaces = [];
    spaces.forEach((space, slot) => {
      if (!space) return engine.removeSpace(slot);
      engine.setSpace(slot, space.p, space.gain);
      const compiled = compile(space.lanes);
      if (compiled.length) {
        this.spaces.push({ slot, p: [...space.p], gain: space.gain, scale: space.scale, gainDb: space.gainDb, compiled, stale: true });
      }
    });
  }

  setMoves(moves: readonly Moves[]): void {
    this.moving = moves.map((m) => ({ ...m, compiled: compile(m.lanes), settings: null, effects: [], stale: true }));
    this.moving.forEach((m) => this.copy(m));
  }

  setSettings(settings: readonly SourceSettings[]): void {
    this.settings = settings;
    for (const m of this.moving) this.copy(m);
  }

  setEffects(source: number, effects: readonly Effect[]): void {
    this.effects[source] = effects;
    for (const m of this.moving) if (m.source === source) this.copy(m);
  }

  private copy(m: Moving) {
    const settings = this.settings[m.source];
    m.settings = settings ? { ...settings } : null;
    m.effects = (this.effects[m.source] ?? []).map((e) => ({ type: e.type, on: e.on, p: [...e.p] }));
    m.stale = true;
  }

  /** Gives the engine the values at `frame`, where they differ from what it has. */
  apply(engine: Engine, channels: readonly number[], frame: number): void {
    for (let i = 0; i < this.spaces.length; i++) this.applySpace(engine, this.spaces[i]!, frame);
    for (let i = 0; i < this.moving.length; i++) {
      const m = this.moving[i]!;
      const settings = m.settings;
      if (!settings) continue;
      let placed = m.stale;
      let changed = m.stale && m.effects.length > 0;
      let gainDb = m.gainDb;
      const groupDb = m.group ? valueAt(m.group.points, frame) : m.groupDb;
      for (let k = 0; k < m.compiled.length; k++) {
        const lane = m.compiled[k]!;
        const value = valueAt(lane.points, frame, lane.name === 'azimuth' ? 360 : 0);
        const v = Math.min(lane.max, Math.max(lane.min, value));
        if (lane.name === 'gain') gainDb = v;
        else if (lane.name === '') changed = setParam(m.effects, lane.effect, lane.index, v) || changed;
        else if (settings[lane.name] !== v) {
          settings[lane.name] = v;
          placed = true;
        }
      }
      if (m.travel) placed = this.travel(m.travel, frame, settings) || placed;
      const gain = m.scale * gainOf(gainDb) * gainOf(groupDb);
      if (settings.gain !== gain) {
        settings.gain = gain;
        placed = true;
      }
      if (placed) engine.setSource(m.source, channels[m.source]!, settings);
      if (changed) engine.setEffects(m.source, m.effects);
      m.stale = false;
    }
  }

  private applySpace(engine: Engine, space: MovingSpace, frame: number): void {
    let changed = space.stale;
    let gainDb = space.gainDb;
    for (let k = 0; k < space.compiled.length; k++) {
      const lane = space.compiled[k]!;
      const v = Math.min(lane.max, Math.max(lane.min, valueAt(lane.points, frame)));
      if (lane.name === 'gain') gainDb = v;
      else if (space.p[lane.index] !== v) {
        space.p[lane.index] = v;
        changed = true;
      }
    }
    const gain = space.scale * gainOf(gainDb);
    if (gain !== space.gain) {
      space.gain = gain;
      changed = true;
    }
    if (changed) engine.setSpace(space.slot, space.p, space.gain);
    space.stale = false;
  }

  /** Puts a sound where its movement has it. True when that is somewhere new. */
  private travel(travel: Travel, frame: number, settings: SourceSettings): boolean {
    travelTo(travel, frame, this.spot);
    const x = this.spot[0]!;
    const y = this.spot[1]!;
    const z = this.spot[2]!;
    // Math.hypot allocates in V8.
    const flat = Math.sqrt(x * x + y * y);
    const azimuth = Math.atan2(y, x) * DEGREES;
    const elevation = Math.atan2(z, flat) * DEGREES;
    const distance = Math.sqrt(flat * flat + z * z);
    if (settings.azimuth === azimuth && settings.elevation === elevation && settings.distance === distance) return false;
    settings.azimuth = azimuth;
    settings.elevation = elevation;
    settings.distance = distance;
    return true;
  }
}

/** For a render that reads lanes itself: sets the values of effect lanes at `frame` in `effects`. */
export function effectLanes(lanes: readonly Lane[]): (effects: Effect[], frame: number) => boolean {
  const compiled = compile(lanes).filter((l) => l.name === '');
  return (effects, frame) => {
    let changed = false;
    for (const lane of compiled) {
      const v = Math.min(lane.max, Math.max(lane.min, valueAt(lane.points, frame)));
      changed = setParam(effects, lane.effect, lane.index, v) || changed;
    }
    return changed;
  };
}

function compile(lanes: readonly Lane[]): Compiled[] {
  const out: Compiled[] = [];
  for (const lane of lanes) {
    const range = rangeOf(lane.control);
    if (!range || !lane.points.length) continue;
    const [fx, effect, index] = lane.control.split('.');
    const name = fx === 'fx' ? '' : (lane.control as Place | 'gain');
    out.push({ points: lane.points, min: range[0], max: range[1], name, effect: effect ?? '', index: Number(index ?? 0) });
  }
  return out;
}

function setParam(effects: Effect[], type: string, index: number, v: number): boolean {
  for (let i = 0; i < effects.length; i++) {
    const e = effects[i]!;
    if (e.type !== type) continue;
    if (e.p[index] === v) return false;
    e.p[index] = v;
    return true;
  }
  return false;
}
