// Where a knob stands for a value, and the value for where it stands. Frequencies and times
// move by ratios along the turn.

export interface Range {
  min: number;
  max: number;
  step: number;
  log?: boolean;
}

/** A value's place along the turn, from 0 at the lowest to 1 at the highest. */
export function place({ min, max, log }: Range, value: number): number {
  const t = log ? Math.log(value / min) / Math.log(max / min) : (value - min) / (max - min);
  return Math.max(0, Math.min(1, t));
}

/** The nearest step of the value at a place along the turn. */
export function valueAt(range: Range, t: number): number {
  const { min, max, log } = range;
  const at = Math.max(0, Math.min(1, t));
  return snap(range, log ? min * (max / min) ** at : min + at * (max - min));
}

/** A value moved onto the control's steps and inside its ends. */
export function snap({ min, max, step }: Range, value: number): number {
  const stepped = min + Math.round((value - min) / step) * step;
  // Rounded again so that steps of a tenth do not leave a trail of digits.
  return Math.max(min, Math.min(max, Number(stepped.toFixed(6))));
}

/** The value one press of an arrow key away: a step, or a hundredth of a turn for ratios. */
export function nudge(range: Range, value: number, by: number): number {
  if (!range.log) return snap(range, value + by * range.step);
  const next = valueAt(range, place(range, value) + by / 100);
  // Near the low end a hundredth of a turn can be less than a step, which would stay put.
  return next === value ? snap(range, value + Math.sign(by) * range.step) : next;
}
