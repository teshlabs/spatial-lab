// The research record: what was changed, from what, and why. One entry covers a run of changes
// to one sound. The exported file has the fields of the study plan's decision format.
import type { Mode } from './audio/engine.ts';
import type { MotionPoint } from './motion.ts';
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
}

export interface Decision {
  soundId: string;
  session: number;
  before: Choice;
  /** Null while later changes to the same sound still belong to this entry. */
  after: Choice | null;
  reason: Reason[];
  note: string;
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
  before: { azimuth: number; elevation: number; distance: number };
  reason: Reason[];
  note: string;
  status: 'hunch';
}

const FIELDS = ['azimuth', 'elevation', 'distance', 'width', 'gainDb', 'mode', 'room', 'motion'] as const;

/**
 * The choices in force for each sound, cheap enough to take before every change. Paths are
 * replaced and never edited in place, so holding the old one is enough.
 */
export function glance(p: Project): Map<string, Choice> {
  return new Map(p.sounds.map((s) => [s.id, choiceOf(s)]));
}

function choiceOf(s: Sound): Choice {
  const { azimuth, elevation, distance, width, gainDb, mode, room, motion } = s;
  return { azimuth, elevation, distance, width, gainDb, mode, room, motion };
}

const same = (a: Choice, b: Choice) => FIELDS.every((k) => a[k] === b[k]);
const worthKeeping = (d: Decision) => d.reason.length > 0 || d.note !== '' || !d.after || !same(d.before, d.after);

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
  const changed = p.sounds.filter((s) => before.has(s.id) && !same(before.get(s.id)!, choiceOf(s)));
  if (!changed.length) return;
  const open = openDecision(p);
  const id = changed.length === 1 ? changed[0]!.id : null;
  // A reason was given for the sound as it was, so a later change starts a new entry.
  if (open && open.soundId === id && !open.reason.length && !open.note) return;
  close(p, before);
  if (id) p.decisions.push({ soundId: id, session: p.session, before: before.get(id)!, after: null, reason: [], note: '' });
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
});

const unlike = (a: Choice, b: Choice) => !same({ ...a, motion: null }, { ...b, motion: null }) || JSON.stringify(a.motion) !== JSON.stringify(b.motion);

export function decisionFile(p: Project): DecisionRecord[] {
  // Direct sound through the D1 head's filters; the room is obr's, third order.
  const renderer = p.layout === 'free' ? 'heads-d1' : `heads-d1-vbap-${p.layout}`;
  const record = (s: Sound, d: Omit<Decision, 'soundId' | 'after'>, after: Choice): DecisionRecord => ({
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
    before: { azimuth: d.before.azimuth, elevation: d.before.elevation, distance: d.before.distance },
    reason: d.reason,
    note: d.note,
    status: 'hunch',
  });

  const sounds = new Map(p.sounds.map((s) => [s.id, s]));
  const last = new Map<string, Choice>();
  const out: DecisionRecord[] = [];
  for (const d of p.decisions) {
    const s = sounds.get(d.soundId);
    if (!s) continue;
    const after = d.after ?? choiceOf(s);
    if (!worthKeeping({ ...d, after })) continue;
    out.push(record(s, d, after));
    last.set(s.id, after);
  }
  // Where a snapshot or anything else moved a sound since, the file still ends with what is heard.
  for (const s of p.sounds) {
    const before = last.get(s.id) ?? untouched(s);
    if (unlike(before, choiceOf(s))) out.push(record(s, { session: p.session, before, reason: [], note: '' }, choiceOf(s)));
  }
  return out;
}
