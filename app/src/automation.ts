// Controls that change over the song. A lane is a list of points for one control of one sound
// or group. It is read once a block, by playback and export alike, and the engine glides to
// each new value.
import type { Engine, SourceSettings } from './audio/engine.ts';
import { EFFECTS, type Effect, type FxType } from './effects.ts';
import { FARTHEST, NEAREST } from './motion.ts';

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

/** The value of a lane at a time. `turn` takes the short way round a circle of that size. */
export function valueAt(points: readonly Point[], t: number, turn = 0): number {
  let low = 0;
  let high = points.length;
  // Finds the first point after t.
  while (low < high) {
    const middle = (low + high) >> 1;
    if (points[middle]!.t <= t) low = middle + 1;
    else high = middle;
  }
  if (low === 0) return points[0]!.v;
  const a = points[low - 1]!;
  if (low === points.length || a.join === 'step') return a.v;
  const b = points[low]!;
  let u = (t - a.t) / (b.t - a.t);
  if (a.join === 'curve') u = u * u * (3 - 2 * u);
  let change = b.v - a.v;
  if (turn) change -= turn * Math.round(change / turn);
  const v = a.v + u * change;
  return turn ? v - turn * Math.round(v / turn) : v;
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

/**
 * Applies lanes to an engine that already holds the song's settings. It keeps copies of the
 * settings it changes, so reading a block's values allocates nothing.
 */
export class Automator {
  private moving: Moving[] = [];
  private settings: readonly SourceSettings[] = [];
  private readonly effects: (readonly Effect[])[] = [];

  /** Forgets everything, for another song. */
  clear(): void {
    this.moving = [];
    this.settings = [];
    this.effects.length = 0;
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
