// A control moved by hand: where its value goes, what it shows while a lane moves it, and
// writing the movement into the lane in the touch and latch modes.
import { copy } from './copy.ts';
import { valueAt, type Point } from './automation.ts';
import { travelOf, travelTo, type Movement, type Travel } from './movement.ts';
import { fromXyz, pathAt, toXyz, type Spot } from './motion.ts';
import type { Project, Sound } from './project.ts';
import { laneOf, setPoints } from './session/view.ts';
import { app, edit, player, transportWatchers } from './state.svelte.ts';
import { commit } from './write.ts';
import { RATE } from './audio/engine.ts';

type Plain = 'gain' | 'azimuth' | 'elevation' | 'distance' | 'width' | 'room';

interface Take {
  target: string;
  control: string;
  points: Point[];
  /** The value the control had without a lane, which it keeps. */
  before: number;
}

const takes = new Map<string, Take>();
/** All that is written from the first touch to the last being let go is one step to undo. */
let gesture = 0;
let lastFrame = 0;

const keyOf = (target: string, control: string) => `${target}/${control}`;

/** Where a control's value is kept when no lane moves it. */
function setting(p: Project, target: string, control: string): { get: () => number; set: (v: number) => void } | null {
  const sound = p.sounds.find((s) => s.id === target);
  if (!sound) {
    const back = p.returns.find((r) => r.id === target);
    const group = p.groups.find((g) => g.id === target) ?? back;
    if (control === 'gain') return group ? { get: () => group.gainDb, set: (v) => (group.gainDb = v) } : null;
    const [, , k] = control.split('.');
    const plugin = back?.space;
    return plugin ? { get: () => plugin.p[Number(k)]!, set: (v) => (plugin.p[Number(k)] = v) } : null;
  }
  if (control === 'gain') return { get: () => sound.gainDb, set: (v) => (sound.gainDb = v) };
  const [fx, type, index] = control.split('.');
  if (fx !== 'fx') {
    const name = control as Exclude<Plain, 'gain'>;
    return { get: () => sound[name], set: (v) => (sound[name] = v) };
  }
  const effect = sound.effects.find((e) => e.type === type);
  return effect ? { get: () => effect.p[Number(index)]!, set: (v) => (effect.p[Number(index)] = v) } : null;
}

export const hasLane = (p: Project, target: string, control: string): boolean => !!laneOf(p, target, control)?.points.length;

/** Whether a patch cable is moving a control. */
export const hasCable = (p: Project, target: string, control: string): boolean =>
  !!p.patch?.cables.some((c) => c.target === target && c.control === control && c.amount);

/** What a control reads at a frame: the hand's value, or its lane's while one moves it. */
export function shown(p: Project, target: string, control: string, frame: number): number {
  return laned(p, target, control, setting(p, target, control)?.get() ?? 0, frame);
}

function laned(p: Project, target: string, control: string, set: number, frame: number): number {
  const lane = laneOf(p, target, control);
  if (!lane?.points.length || app.writing.includes(keyOf(target, control))) return set;
  return valueAt(lane.points, frame, control === 'azimuth' ? 360 : 0);
}

const travelled = new Float64Array(3);

/**
 * How each travelling sound goes, as plain objects: reading a movement through the project's
 * proxies for every sound on every frame costs more than drawing them.
 */
const travels = $derived.by(() => {
  const found = new Map<string, Travel>();
  const p = app.project;
  if (!p) return found;
  for (const m of copy(p.movements) as Movement[]) {
    m.members.forEach((id, who) => found.set(id, travelOf(m, who, p.tempo.beats, p.tempo.bpm)));
  }
  return found;
});

/** The sounds some lane moves. Kept, so that the others are not searched for one on every frame. */
const withLanes = $derived(new Set(app.project?.lanes.flatMap((l) => (l.points.length ? [l.target] : []))));

/** Where a sound that does not travel is: as put, or as its lanes have it. */
function stillAt(p: Project, s: Sound, frame: number): Spot {
  if (!withLanes.has(s.id)) return { azimuth: s.azimuth, elevation: s.elevation, distance: s.distance };
  const at = (control: 'azimuth' | 'elevation' | 'distance') => laned(p, s.id, control, s[control], frame);
  return { azimuth: at('azimuth'), elevation: at('elevation'), distance: at('distance') };
}

/**
 * Where a sound is at a frame, ahead, left and up in metres: on its movement, on its recorded
 * path, where its lanes have it, or where it was put.
 */
export function whereAt(p: Project, s: Sound, frame: number): [number, number, number] {
  const travel = travels.get(s.id);
  if (travel) {
    travelTo(travel, frame, travelled);
    return [travelled[0]!, travelled[1]!, travelled[2]!];
  }
  if (s.motion?.length) return pathAt(s.motion, frame / RATE, s.through);
  return toXyz(stillAt(p, s, frame));
}

/** The same as an angle and a distance. A sound that stays put keeps its own, overhead too. */
export const spotAt = (p: Project, s: Sound, frame: number): Spot =>
  isMoving(s) ? fromXyz(...whereAt(p, s, frame)) : stillAt(p, s, frame);

/** Whether something other than the set position says where a sound is. */
export const isMoving = (s: Sound): boolean => !!s.motion?.length || travels.has(s.id);

let hinting: ReturnType<typeof setTimeout> | undefined;

export function hint(text: string) {
  app.hint = text;
  clearTimeout(hinting);
  hinting = setTimeout(() => (app.hint = ''), 4000);
}

/**
 * A control set by hand. While it is being written into a lane the other of a pair is written
 * too; an edit brings it along by itself (group-move.ts).
 */
export function steer(target: string, control: string, value: number, key = `${control}:${target}`, within?: number) {
  const project = app.project;
  const pair = project?.sounds.find((s) => s.id === target)?.pair;
  const along = pair && app.auto !== 'read' && app.transport.playing && ['azimuth', 'elevation', 'distance'].includes(control);
  const was = along ? shown(project!, target, control, player.heardFrame()) : 0;
  steerOne(target, control, value, key, within);
  if (!along) return;
  const to = pair.mirror
    ? (control === 'azimuth' ? -value : value)
    : shown(project!, pair.with, control, player.heardFrame()) + value - was;
  steerOne(pair.with, control, to, key, within);
}

/** Takes a new value for a control from the hand. */
function steerOne(target: string, control: string, value: number, key = `${control}:${target}`, within?: number) {
  const project = app.project;
  if (!project) return;
  const k = keyOf(target, control);
  const writing = app.auto !== 'read' && app.transport.playing;
  if (!writing) {
    if (hasLane(project, target, control)) {
      // A change now would not be heard: the lane covers the whole song.
      hint(app.auto === 'read' ? 'This follows its lane. Choose Touch or Latch to write over it.' : 'Press play to write over the lane.');
      return;
    }
    edit((p) => setting(p, target, control)?.set(value), key, within);
    return;
  }
  const at = setting(project, target, control);
  if (!at) return;
  let take = takes.get(k);
  if (!take) {
    // A control that has not moved is not one being written.
    if (value === shown(project, target, control, player.heardFrame())) return;
    if (!takes.size) gesture += 1;
    take = { target, control, points: [], before: at.get() };
    takes.set(k, take);
    app.writing = [...takes.keys()];
    lastFrame = app.transport.frame;
  }
  take.points.push({ t: Math.round(player.heardFrame()), v: value, join: 'line' });
  edit((p) => setting(p, target, control)?.set(value), `write:${gesture}`, Infinity);
}

function finish(k: string, end: number) {
  const take = takes.get(k);
  if (!take) return;
  takes.delete(k);
  app.writing = [...takes.keys()];
  edit(
    (p) => {
      const at = setting(p, take.target, take.control);
      if (!at) return;
      const lane = laneOf(p, take.target, take.control)?.points ?? [];
      setPoints(p, take.target, take.control, commit(take.control, copy(lane) as Point[], take.points, take.before, Math.round(end)));
      at.set(take.before);
    },
    `write:${gesture}`,
    Infinity,
  );
}

/** Takes several at once, leaving alone those that have not changed. */
export function steerAll(target: string, values: Partial<Record<Plain, number>>, key: string, within?: number) {
  const project = app.project;
  if (!project) return;
  const frame = player.heardFrame();
  for (const [control, value] of Object.entries(values)) {
    if (value !== shown(app.project!, target, control, frame)) steer(target, control, value!, key, within);
  }
}

/** The hand has left a control. Latch goes on holding its last value. */
export function letGo(target: string, ...controls: string[]) {
  if (app.auto !== 'touch') return;
  for (const control of controls) finish(keyOf(target, control), player.heardFrame());
}

/** Ends everything being written, at a frame. */
function finishAll(end: number) {
  for (const k of [...takes.keys()]) finish(k, end);
}

transportWatchers.push((t) => {
  if (takes.size) {
    // A stop, a seek or the loop going round ends the pass at the last place it reached.
    if (!t.playing || t.frame < lastFrame || t.frame > lastFrame + RATE) finishAll(lastFrame);
  }
  lastFrame = t.frame;
});
