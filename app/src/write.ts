// Writing automation from a control held while the song plays. Touch writes while the control is
// held and then returns to what the lane said; latch holds the last value until the song stops.
import { valueAt, type Join, type Point } from './automation.ts';
import { RATE } from './audio/engine.ts';
import { toTravel } from './console/fader.ts';
import { EFFECTS, type FxType } from './effects.ts';
import { place } from './knob.ts';
import { FARTHEST, NEAREST } from './motion.ts';

export const AUTO_MODES = ['read', 'touch', 'latch'] as const;
export type AutoMode = (typeof AUTO_MODES)[number];

/** How long a control takes to get back to its lane once it is let go, in frames. */
export const RETURN = 0.2 * RATE;

/** A written gesture stays this close to what the hand did, as a share of the control's travel. */
const CLOSE = 0.004;

/** Where a value stands on its control, from 0 to 1, for judging how much a point matters. */
export function share(control: string, v: number): number {
  if (control === 'gain') return toTravel(v);
  if (control === 'azimuth') return v / 360;
  if (control === 'elevation') return v / 180;
  if (control === 'distance') return Math.log(v / NEAREST) / Math.log(FARTHEST / NEAREST);
  if (control === 'width') return v / 180;
  if (control === 'room') return v / 2;
  const [, type, index] = control.split('.');
  return place(EFFECTS[type as FxType].controls[Number(index)]!, v);
}

/**
 * The fewest points whose straight joins stay close to all of them. Angles are compared the
 * long way unwound, so that a turn past the back is not a jump.
 */
export function thin(control: string, points: readonly Point[]): Point[] {
  if (points.length < 3) return [...points];
  const at = points.map((p) => share(control, p.v));
  if (control === 'azimuth') {
    for (let i = 1; i < at.length; i++) at[i]! -= Math.round(at[i]! - at[i - 1]!);
  }
  const keep = new Set([0, points.length - 1]);
  const spans: [number, number][] = [[0, points.length - 1]];
  while (spans.length) {
    const [a, b] = spans.pop()!;
    let worst = CLOSE;
    let found = -1;
    for (let i = a + 1; i < b; i++) {
      const u = (points[i]!.t - points[a]!.t) / (points[b]!.t - points[a]!.t);
      const off = Math.abs(at[i]! - (at[a]! + u * (at[b]! - at[a]!)));
      if (off > worst) {
        worst = off;
        found = i;
      }
    }
    if (found < 0) continue;
    keep.add(found);
    spans.push([a, found], [found, b]);
  }
  return [...keep].sort((a, b) => a - b).map((i) => points[i]!);
}

/** How the lane was joined at a moment. */
function joinAt(lane: readonly Point[], t: number): Join {
  let join: Join = 'line';
  for (const p of lane) {
    if (p.t > t) break;
    join = p.join;
  }
  return join;
}

/**
 * A lane with a gesture written into it. `taken` is what the control was set to and when,
 * `before` its value without a lane, and `end` the frame it was let go or the song stopped.
 * Outside the gesture the lane says what it said before.
 */
export function commit(control: string, lane: readonly Point[], taken: readonly Point[], before: number, end: number): Point[] {
  const rising = taken.filter((p, i) => i === 0 || p.t > taken[i - 1]!.t);
  if (!rising.length) return [...lane];
  const start = rising[0]!.t;
  const last = rising.at(-1)!;
  const turn = control === 'azimuth' ? 360 : 0;
  const was = (t: number) => (lane.length ? valueAt(lane, t, turn) : before);
  const stop = Math.max(end, last.t);
  const back = stop + RETURN;

  const out: Point[] = lane.filter((p) => p.t < start - 1);
  // Holds the lane's own value up to the moment the hand took over.
  if (start >= 1) out.push({ t: start - 1, v: was(start - 1), join: 'step' });
  out.push(...thin(control, rising.map((p) => ({ ...p, join: 'line' }))));
  // Held still to the end.
  if (stop > last.t) out.push({ t: stop, v: last.v, join: 'line' });
  out.push({ t: back, v: was(back), join: joinAt(lane, back) });
  out.push(...lane.filter((p) => p.t > back));
  return out;
}
