// The research record: what was changed, from what, and why. One entry covers a run of changes
// to one sound. The exported file has the fields of the study plan's decision format.
import type { HeadName } from './audio/filters.ts';
import type { Mode } from './audio/engine.ts';
import type { MotionPoint } from './motion.ts';
import { movementOf, type Driver, type Movement, type Shape } from './movement.ts';
import type { Standing } from './notebook.ts';
import type { Project, Role, Sound } from './project.ts';

export const REASONS = ['clearer', 'wider', 'softer', 'space for vox', 'fun'] as const;
export type Reason = (typeof REASONS)[number];

export interface Choice {
  azimuth: number;
  elevation: number;
  distance: number;
  width: number;
  gainDb: number;
  mode: Mode;
  /** Multiplies the mode's share of the room. */
  room: number;
  motion: MotionPoint[] | null;
  /** The shared path the sound travels, as far as it says where the sound is. */
  movement: Travel | null;
}

export type Travel = Pick<Movement, 'bars' | 'size' | 'height' | 'tilt' | 'stretch' | 'apart' | 'wander' | 'drawn'> & {
  shape: Shape;
  driver: Driver;
};

export interface Decision {
  id: string;
  soundId: string;
  session: number;
  before: Choice;
  /** Null while later changes to the same sound still belong to this entry. */
  after: Choice | null;
  reason: Reason[];
  note: string;
  standing: Standing;
  /** Who last set the standing: the person, or a finished blind test. Null until either has. */
  by: 'hand' | 'test' | null;
}

export interface DecisionRecord {
  song: string;
  renderer: string;
  session: number;
  sound: string;
  role: Role;
  position: { azimuth: number; elevation: number; distance: number; width: number };
  gain_db: number;
  mode: Mode;
  room: number;
  motion: MotionPoint[] | null;
  /** Present when the sound travels a shared path. */
  movement?: Travel;
  before: { azimuth: number; elevation: number; distance: number };
  reason: Reason[];
  note: string;
  status: Standing;
  /** Who set the standing, once someone has. */
  status_by?: 'hand' | 'test';
}

const FIELDS = ['azimuth', 'elevation', 'distance', 'width', 'gainDb', 'mode', 'room', 'motion'] as const;

/**
 * The choices in force for each sound, cheap enough to take before every change. Paths are
 * replaced and never edited in place, so holding the old one is enough.
 */
export function glance(p: Project): Map<string, Choice> {
  return new Map(p.sounds.map((s) => [s.id, choiceOf(p, s)]));
}

export function choiceOf(p: Project, s: Sound): Choice {
  const { azimuth, elevation, distance, width, gainDb, mode, room, motion } = s;
  const m = movementOf(p.movements, s.id);
  const movement = m && {
    shape: m.shape, driver: m.driver, bars: m.bars, size: m.size, height: m.height, tilt: m.tilt,
    stretch: m.stretch, apart: m.apart, wander: m.wander, drawn: m.drawn.map(([x, y]) => [x, y] as [number, number]),
  };
  return { azimuth, elevation, distance, width, gainDb, mode, room, motion, movement: movement ?? null };
}

const same = (a: Choice, b: Choice) =>
  FIELDS.every((k) => a[k] === b[k]) && JSON.stringify(a.movement ?? null) === JSON.stringify(b.movement ?? null);
const worthKeeping = (d: Decision) =>
  d.reason.length > 0 || d.note !== '' || d.standing !== 'hunch' || !d.after || !same(d.before, d.after);

export const openDecision = (p: Project): Decision | undefined => {
  const last = p.decisions.at(-1);
  return last && !last.after ? last : undefined;
};

/** Ends the open entry with the given state of its sound. */
function close(p: Project, state: Map<string, Choice>): void {
  const open = openDecision(p);
  if (!open) return;
  open.after = state.get(open.soundId) ?? open.before;
  if (!worthKeeping(open)) p.decisions.pop();
}

export const closeDecision = (p: Project): void => close(p, glance(p));

/**
 * Call after a change, with the glance taken before it. A change to one sound is logged. A
 * change to several at once, such as recalling a snapshot, is a comparison, not a choice.
 */
export function track(p: Project, before: Map<string, Choice>): void {
  const changed = p.sounds.filter((s) => before.has(s.id) && !same(before.get(s.id)!, choiceOf(p, s)));
  if (!changed.length) return;
  const open = openDecision(p);
  const id = changed.length === 1 ? changed[0]!.id : null;
  // A reason or a standing was given for the sound as it was, so a later change starts a new entry.
  if (open && open.soundId === id && !open.reason.length && !open.note && open.standing === 'hunch') return;
  close(p, before);
  if (id) p.decisions.push(newDecision(id, p.session, before.get(id)!));
}

const newDecision = (soundId: string, session: number, before: Choice): Decision => ({
  id: crypto.randomUUID(), soundId, session, before, after: null, reason: [], note: '', standing: 'hunch', by: null,
});

/** Gives an entry its standing. The entry is closed first, so that what stands does not move. */
export function setStanding(p: Project, id: string, standing: Standing, by: 'hand' | 'test'): void {
  const entry = p.decisions.find((d) => d.id === id);
  if (!entry) return;
  if (!entry.after) entry.after = glance(p).get(entry.soundId) ?? entry.before;
  entry.standing = standing;
  entry.by = by;
}

/** The starting state of every imported sound, as newSound() makes it. */
const untouched = (s: Sound): Choice => ({
  azimuth: 0,
  elevation: 0,
  distance: 1,
  width: s.channels === 2 ? 60 : 0,
  gainDb: 0,
  mode: 'near',
  // A sound that was Near before the modes had a room keeps none; that is not a choice made.
  room: s.mode === 'near' ? s.room : 1,
  motion: null,
  movement: null,
});

const unlike = (a: Choice, b: Choice) =>
  !same({ ...a, motion: null }, { ...b, motion: null }) || JSON.stringify(a.motion) !== JSON.stringify(b.motion);

export function decisionFile(p: Project, head: HeadName = 'D1'): DecisionRecord[] {
  // Direct sound through that head's filters; the room is obr's, third order.
  const heard = `heads-${head.toLowerCase()}`;
  const renderer = p.layout === 'free' ? heard : `${heard}-vbap-${p.layout}`;
  const record = (s: Sound, d: Omit<Decision, 'id' | 'soundId' | 'after'>, after: Choice): DecisionRecord => ({
    song: p.name,
    renderer,
    session: d.session,
    sound: s.name,
    role: s.role,
    position: {
      azimuth: after.azimuth,
      elevation: after.elevation,
      distance: after.distance,
      // Width means nothing to a dry sound.
      width: after.mode === 'dry' ? 0 : after.width,
    },
    gain_db: Math.max(-120, after.gainDb),
    mode: after.mode,
    room: after.room,
    motion: after.motion,
    ...(after.movement && { movement: after.movement }),
    before: { azimuth: d.before.azimuth, elevation: d.before.elevation, distance: d.before.distance },
    reason: d.reason,
    note: d.note,
    status: d.standing,
    ...(d.by && { status_by: d.by }),
  });

  const sounds = new Map(p.sounds.map((s) => [s.id, s]));
  const last = new Map<string, Choice>();
  const out: DecisionRecord[] = [];
  for (const d of p.decisions) {
    const s = sounds.get(d.soundId);
    if (!s) continue;
    const after = d.after ?? choiceOf(p, s);
    if (!worthKeeping({ ...d, after })) continue;
    out.push(record(s, d, after));
    last.set(s.id, after);
  }
  // Where a snapshot or anything else moved a sound since, the file still ends with what is heard.
  for (const s of p.sounds) {
    const before = last.get(s.id) ?? untouched(s);
    const now = choiceOf(p, s);
    if (unlike(before, now)) {
      out.push(record(s, { session: p.session, before, reason: [], note: '', standing: 'hunch', by: null }, now));
    }
  }
  return out;
}
