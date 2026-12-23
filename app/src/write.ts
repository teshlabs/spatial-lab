// Writing automation from a control held while the song plays. Touch writes while the control is
// held and then returns to what the lane said; latch holds the last value until the song stops.
import type { Join, Point } from './automation.ts';
import { RATE } from './audio/engine.ts';
import { toTravel } from './console/fader.ts';
import { keepClose, valueAt } from './curve.ts';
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

/** A gesture thinned. Angles are compared unwound, so a turn past the back is not a jump. */
export function thin(control: string, points: readonly Point[]): Point[] {
  const at = points.map((p) => share(control, p.v));
  if (control === 'azimuth') {
    for (let i = 1; i < at.length; i++) at[i]! -= Math.round(at[i]! - at[i - 1]!);
  }
  return keepClose(points, at, CLOSE);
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
