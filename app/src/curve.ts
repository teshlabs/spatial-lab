// Reading a value off a list of timed points, and thinning such a list.
import type { Point } from './automation.ts';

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

/**
 * The fewest points whose straight joins stay within `close` of all of them, `at` being where
 * each stands for that judging.
 */
export function keepClose<P extends { t: number }>(points: readonly P[], at: readonly number[], close: number): P[] {
  if (points.length < 3) return [...points];
  const keep = new Set([0, points.length - 1]);
  const spans: [number, number][] = [[0, points.length - 1]];
  while (spans.length) {
    const [a, b] = spans.pop()!;
    let worst = close;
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
