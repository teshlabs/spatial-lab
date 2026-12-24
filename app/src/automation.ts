// Controls that change over the song. A lane is a list of points for one control of one sound
// or group. It is read once a block, by playback and export alike, and the engine glides to
// each new value.
import type { Engine, SourceSettings } from './audio/engine.ts';
import { EFFECTS, type Control, type Effect, type FxType } from './effects.ts';
import { signalInto, type Wire } from './patch.ts';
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
  /** Cables from the patch bay, added after the lanes. */
  wires?: Wire[];
}

/** A space return as automation needs it: what it is set to and the lanes that change it. */
interface Space {
  p: number[];
  gain: number;
  gainDb: number;
  scale: number;
  lanes: Lane[];
  wires?: Wire[];
}

interface MovingSpace {
  slot: number;
  p: number[];
  /** The numbers as set, which cables add to. */
  base: readonly number[];
  gain: number;
  scale: number;
  gainDb: number;
  compiled: Compiled[];
  stale: boolean;
}

/** A lane and the cables to its control, worked out once: what they set and the values they may give. */
interface Compiled {
  /** Empty where the control is only wired. */
  points: Point[];
  wires: Wire[];
  /** The effect's control, for how its knob turns. */
  knob: Control | null;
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

// How far a cable at full reaches either side of where a level or a place is set.
const REACH = { gain: 12, azimuth: 180, elevation: 90, distance: 2, width: 90, room: 1 };

// Where the value being worked out is held, and a source's: numbers handed between functions
// that are too long to be folded into one another are allocated afresh, and these run on the
// audio thread.
const cell = new Float64Array(1);
const source = new Float64Array(1);
const level = new Float64Array([0]);

/**
 * Adds the cables to the value in `cell`, kept inside the control's ends. A knob turns by its
 * travel, as knob.ts has it, but is rounded only where it goes in whole steps, since rounding to
 * tenths there makes a string each time.
 */
function wire(lane: Compiled, frame: number, tilt: Float64Array): void {
  let v = cell[0]!;
  const c = lane.knob;
  for (let i = 0; i < lane.wires.length; i++) {
    const w = lane.wires[i]!;
    signalInto(w.signal, frame, tilt, source);
    const push = w.amount * source[0]!;
    if (c) {
      const t = c.log ? Math.log(v / c.min) / Math.log(c.max / c.min) : (v - c.min) / (c.max - c.min);
      let along = (c.reverse ? 1 - t : t) + push / 2;
      along = along < 0 ? 0 : along > 1 ? 1 : along;
      const at = c.reverse ? 1 - along : along;
      v = c.log ? c.min * (c.max / c.min) ** at : c.min + at * (c.max - c.min);
      if (c.step >= 1) v = c.min + Math.round((v - c.min) / c.step) * c.step;
    } else if (lane.name === 'distance') {
      // By ratios: each way it reaches four times nearer or farther.
      v *= 2 ** (REACH.distance * push);
    } else v += REACH[lane.name as keyof typeof REACH] * push;
  }
  // The way round has no ends.
  if (lane.name === 'azimuth') cell[0] = v > 180 ? v - 360 * Math.ceil((v - 180) / 360) : v < -180 ? v + 360 * Math.ceil((-180 - v) / 360) : v;
  else cell[0] = v < lane.min ? lane.min : v > lane.max ? lane.max : v;
}

/** An effect's number as it is set. */
function setTo(effects: readonly Effect[] | undefined, lane: Compiled): number {
  if (effects) {
    for (let i = 0; i < effects.length; i++) {
      if (effects[i]!.type === lane.effect) return effects[i]!.p[lane.index] ?? lane.knob!.initial;
    }
  }
  return lane.knob!.initial;
}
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
  /** How far the phone is tipped, -1 to 1, which only playing has. */
  readonly tilt = new Float64Array(1);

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
      const compiled = compile(space.lanes, space.wires);
      if (compiled.length) {
        this.spaces.push({ slot, p: [...space.p], base: space.p, gain: space.gain, scale: space.scale, gainDb: space.gainDb, compiled, stale: true });
      }
    });
  }

  setMoves(moves: readonly Moves[]): void {
    this.moving = moves.map((m) => ({ ...m, compiled: compile(m.lanes, m.wires), settings: null, effects: [], stale: true }));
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
        let v: number;
        if (lane.points.length) {
          const value = valueAt(lane.points, frame, lane.name === 'azimuth' ? 360 : 0);
          v = Math.min(lane.max, Math.max(lane.min, value));
        } else if (lane.name === '') v = setTo(this.effects[m.source], lane);
        else v = lane.name === 'gain' ? m.gainDb : this.settings[m.source]![lane.name];
        if (lane.wires.length) {
          cell[0] = v;
          wire(lane, frame, this.tilt);
          v = cell[0]!;
        }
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
      let v = lane.points.length
        ? Math.min(lane.max, Math.max(lane.min, valueAt(lane.points, frame)))
        : lane.name === 'gain' ? space.gainDb : (space.base[lane.index] ?? lane.knob!.initial);
      if (lane.wires.length) {
        cell[0] = v;
        wire(lane, frame, this.tilt);
        v = cell[0]!;
      }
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

/**
 * For a render that reads lanes itself: sets the values of effect lanes and cables at `frame`
 * in `effects`, which `set` holds as they were before either.
 */
export function effectLanes(
  lanes: readonly Lane[],
  wires: readonly Wire[] = [],
  set: readonly Effect[] = [],
): (effects: Effect[], frame: number) => boolean {
  const compiled = compile(lanes, wires).filter((l) => l.name === '');
  return (effects, frame) => {
    let changed = false;
    for (const lane of compiled) {
      let v = lane.points.length ? Math.min(lane.max, Math.max(lane.min, valueAt(lane.points, frame))) : setTo(set, lane);
      if (lane.wires.length) {
        cell[0] = v;
        wire(lane, frame, level);
        v = cell[0]!;
      }
      changed = setParam(effects, lane.effect, lane.index, v) || changed;
    }
    return changed;
  };
}

function compiledFor(control: string, points: Point[]): Compiled | null {
  const range = rangeOf(control);
  if (!range) return null;
  const [fx, effect, index] = control.split('.');
  const name = fx === 'fx' ? '' : (control as Place | 'gain');
  const knob = fx === 'fx' ? EFFECTS[effect as FxType].controls[Number(index)]! : null;
  return { points, wires: [], knob, min: range[0], max: range[1], name, effect: effect ?? '', index: Number(index ?? 0) };
}

function compile(lanes: readonly Lane[], wires: readonly Wire[] = []): Compiled[] {
  const out = new Map<string, Compiled>();
  for (const lane of lanes) {
    const made = lane.points.length ? compiledFor(lane.control, lane.points) : null;
    if (made) out.set(lane.control, made);
  }
  for (const wire of wires) {
    let made = out.get(wire.control);
    if (!made) {
      const fresh = compiledFor(wire.control, []);
      if (!fresh) continue;
      out.set(wire.control, (made = fresh));
    }
    made.wires.push(wire);
  }
  return [...out.values()];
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
