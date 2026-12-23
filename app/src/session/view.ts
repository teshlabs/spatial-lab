// Where things are on the timeline, and the edits made on it. Times are frames at 48 kHz.
import type { Lane, Point } from '../automation.ts';
import { RATE } from '../audio/engine.ts';
import type { Clip, Project, Tempo } from '../project.ts';

export type Row =
  | { kind: 'sound'; index: number }
  | { kind: 'group'; id: string; members: number[]; open: boolean }
  /** The one open lane, under its sound. */
  | { kind: 'lane'; index: number };

/**
 * The rows from the top: each sound in order, a group where its first member is, and under
 * the sound `lane` its lane.
 */
export function rows(p: Project, open: ReadonlySet<string>, lane: number | null): Row[] {
  const out: Row[] = [];
  const done = new Set<string>();
  const sound = (index: number) => {
    out.push({ kind: 'sound', index });
    if (index === lane) out.push({ kind: 'lane', index });
  };
  p.sounds.forEach((s, index) => {
    const group = s.group && p.groups.some((g) => g.id === s.group) ? s.group : null;
    if (!group) return sound(index);
    if (done.has(group)) return;
    done.add(group);
    const members = p.sounds.flatMap((other, i) => (other.group === group ? [i] : []));
    out.push({ kind: 'group', id: group, members, open: open.has(group) });
    if (open.has(group)) members.forEach(sound);
  });
  return out;
}

export const SNAPS = ['off', 'bar', '1/4', '1/8', '1/16'] as const;
export type Snap = (typeof SNAPS)[number];
/** Without a tempo there are no bars, so the steps are times. */
export const TIME_SNAPS = ['off', '1 s', '0.1 s'] as const;
export type TimeSnap = (typeof TIME_SNAPS)[number];

/** Frames from one beat of the tempo to the next. */
export const beatFrames = (bpm: number): number => (RATE * 60) / bpm;

/** The step things move by, in frames, or 0 for none. */
export function snapStep(tempo: Tempo, snap: Snap | TimeSnap): number {
  if (snap === 'off') return 0;
  if (snap === '1 s') return RATE;
  if (snap === '0.1 s') return RATE / 10;
  if (!tempo.bpm) return 0;
  const beat = beatFrames(tempo.bpm);
  if (snap === 'bar') return beat * tempo.beats;
  // Note lengths, whatever note the tempo counts.
  return (beat * tempo.unit) / Number(snap.slice(2));
}

export const snapTo = (frame: number, step: number): number =>
  Math.max(0, Math.round(step ? Math.round(frame / step) * step : frame));

/** The bar a frame is in, from 1. */
export const barAt = (tempo: Tempo & { bpm: number }, frame: number): number =>
  Math.floor(frame / (beatFrames(tempo.bpm) * tempo.beats) + 1e-6) + 1;

/** The shortest a clip can be trimmed or cut to, 10 ms. */
export const SHORTEST = RATE / 100;

/** The two clips a cut at `at` leaves, or nothing if it would leave a sliver. */
export function cut(clip: Clip, at: number, id: string): [Clip, Clip] | null {
  const first = at - clip.start;
  if (first < SHORTEST || clip.length - first < SHORTEST) return null;
  // The two halves meet exactly, so nothing fades there and they sound as one.
  return [
    { ...clip, length: first, fadeIn: Math.min(clip.fadeIn, first), fadeOut: 0 },
    { ...clip, id, start: at, offset: clip.offset + first, length: clip.length - first, fadeIn: 0, fadeOut: Math.min(clip.fadeOut, clip.length - first) },
  ];
}

/** The clip with its start moved to `start`, keeping the audio where it is in the song. */
export function trimStart(clip: Clip, start: number): Clip {
  const end = clip.start + clip.length;
  const to = Math.min(end - SHORTEST, Math.max(start, clip.start - clip.offset, 0));
  const length = end - to;
  return { ...clip, start: to, offset: clip.offset + to - clip.start, length, fadeIn: Math.min(clip.fadeIn, length), fadeOut: Math.min(clip.fadeOut, length) };
}

/** The clip with its end moved to `end`, no further than its recording of `frames` goes. */
export function trimEnd(clip: Clip, end: number, frames: number): Clip {
  const length = Math.min(frames - clip.offset, Math.max(SHORTEST, end - clip.start));
  return { ...clip, length, fadeIn: Math.min(clip.fadeIn, length), fadeOut: Math.min(clip.fadeOut, length) };
}

/** The point added or, if one is within `near` frames of `t`, moved to it. */
export function putPoint(points: readonly Point[], point: Point, near = 0): Point[] {
  const others = points.filter((p) => Math.abs(p.t - point.t) > near);
  return [...others, point].sort((a, b) => a.t - b.t);
}

/** A line drawn freehand takes the place of every point under it, with no more points than it needs. */
export function drawPoints(points: readonly Point[], drawn: readonly Point[], tolerance: number): Point[] {
  if (!drawn.length) return [...points];
  const sorted = [...drawn].sort((a, b) => a.t - b.t);
  const from = sorted[0]!.t;
  const to = sorted.at(-1)!.t;
  return [...points.filter((p) => p.t < from || p.t > to), ...thin(sorted, tolerance)].sort((a, b) => a.t - b.t);
}

/** Drops points that lie within `tolerance` of the line between those kept. */
function thin(points: readonly Point[], tolerance: number): Point[] {
  if (points.length <= 2) return [...points];
  const a = points[0]!;
  const b = points.at(-1)!;
  let worst = 0;
  let at = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i]!;
    const off = Math.abs(p.v - (a.v + ((b.v - a.v) * (p.t - a.t)) / Math.max(1, b.t - a.t)));
    if (off > worst) {
      worst = off;
      at = i;
    }
  }
  if (worst <= tolerance) return [a, b];
  return [...thin(points.slice(0, at + 1), tolerance), ...thin(points.slice(at), tolerance).slice(1)];
}

export const laneOf = (p: Project, target: string, control: string): Lane | undefined =>
  p.lanes.find((l) => l.target === target && l.control === control);

/** Gives a lane its points, making or removing the lane as needed. */
export function setPoints(p: Project, target: string, control: string, points: Point[]): void {
  const lane = laneOf(p, target, control);
  if (!points.length) p.lanes = p.lanes.filter((l) => l !== lane);
  else if (lane) lane.points = points;
  else p.lanes.push({ target, control, points });
}
