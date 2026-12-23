// Positions and recorded movement. The engine plays paths itself; this is the same curve for
// drawing, and the tools for turning a finger's trail into a few points.

export interface Spot {
  azimuth: number;    // degrees, positive is left
  elevation: number;  // degrees, positive is up
  distance: number;   // metres
}

/** A time in the song (seconds) and a place: x front, y left, z up, in metres. */
export interface MotionPoint {
  t: number;
  x: number;
  y: number;
  z: number;
}

export const MAX_POINTS = 256;
export const NEAREST = 0.3;
export const FARTHEST = 10;
const RADIANS = Math.PI / 180;

export function toXyz({ azimuth, elevation, distance }: Spot): [number, number, number] {
  const flat = distance * Math.cos(elevation * RADIANS);
  return [flat * Math.cos(azimuth * RADIANS), flat * Math.sin(azimuth * RADIANS), distance * Math.sin(elevation * RADIANS)];
}

export function fromXyz(x: number, y: number, z: number): Spot {
  const flat = Math.hypot(x, y);
  return {
    azimuth: Math.round(Math.atan2(y, x) / RADIANS) || 0,
    elevation: Math.round(Math.atan2(z, flat) / RADIANS) || 0,
    distance: Math.round(Math.min(FARTHEST, Math.max(NEAREST, Math.hypot(flat, z))) * 100) / 100,
  };
}

/** Catmull-Rom through the points, the same curve as engine/space/path.h. */
export function pathAt(points: readonly MotionPoint[], t: number): [number, number, number] {
  let i = 0;
  while (i + 1 < points.length && points[i + 1]!.t <= t) i++;
  const a = points[i]!;
  if (i + 1 >= points.length || t <= a.t) return [a.x, a.y, a.z];
  const b = points[i + 1]!;
  const before = points[Math.max(i - 1, 0)]!;
  const after = points[Math.min(i + 2, points.length - 1)]!;
  const span = b.t - a.t;
  const u = (t - a.t) / span;
  const u2 = u * u;
  const u3 = u2 * u;
  const axis = (k: 'x' | 'y' | 'z') => {
    const m0 = ((b[k] - before[k]) / (b.t - before.t)) * span;
    const m1 = ((after[k] - a[k]) / (after.t - a.t)) * span;
    return (2 * u3 - 3 * u2 + 1) * a[k] + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * b[k] + (u3 - u2) * m1;
  };
  return [axis('x'), axis('y'), axis('z')];
}

/**
 * Keeps only the points needed for the curve to stay within `tolerance` metres of every sample
 * of the trail. Each pass adds the worst-missed sample between each pair of kept points.
 */
export function simplify(trail: readonly MotionPoint[], tolerance = 0.12): MotionPoint[] {
  const rising = trail.filter((p, i) => i === 0 || p.t > trail[i - 1]!.t);
  if (rising.length < 3) return rising;
  const keep = [0, rising.length - 1];
  for (;;) {
    const points = keep.map((i) => rising[i]!);
    const add: number[] = [];
    for (let k = 0; k + 1 < keep.length; k++) {
      let worst = tolerance;
      let at = -1;
      for (let i = keep[k]! + 1; i < keep[k + 1]!; i++) {
        const p = rising[i]!;
        const [x, y, z] = pathAt(points, p.t);
        const off = Math.hypot(p.x - x, p.y - y, p.z - z);
        if (off > worst) {
          worst = off;
          at = i;
        }
      }
      if (at >= 0) add.push(at);
    }
    if (!add.length) return points;
    if (keep.length + add.length > MAX_POINTS) return simplify(rising, tolerance * 1.5);
    keep.push(...add);
    keep.sort((a, b) => a - b);
  }
}

/** Each inner point moves halfway to the middle of its neighbours. The ends stay. */
export function smooth(points: readonly MotionPoint[]): MotionPoint[] {
  return points.map((p, i) => {
    const a = points[i - 1];
    const b = points[i + 1];
    if (!a || !b) return { ...p };
    return { t: p.t, x: p.x / 2 + (a.x + b.x) / 4, y: p.y / 2 + (a.y + b.y) / 4, z: p.z / 2 + (a.z + b.z) / 4 };
  });
}

/** Makes the movement take `factor` times as long, from the same starting moment. */
export function stretch(points: readonly MotionPoint[], factor: number): MotionPoint[] {
  const start = points[0]?.t ?? 0;
  return points.map((p) => ({ ...p, t: start + (p.t - start) * factor }));
}

/** A path turned about the head's upright axis; positive is to the left. */
export function turn(points: readonly MotionPoint[], degrees: number): MotionPoint[] {
  const [c, s] = [Math.cos(degrees * RADIANS), Math.sin(degrees * RADIANS)];
  return points.map((p) => ({ t: p.t, x: p.x * c - p.y * s, y: p.x * s + p.y * c, z: p.z }));
}

export function shift(points: readonly MotionPoint[], dx: number, dy: number, dz: number): MotionPoint[] {
  return points.map((p) => ({ t: p.t, x: p.x + dx, y: p.y + dy, z: p.z + dz }));
}

/** How the engine takes a path: t, x, y, z for each point. */
export function pack(points: readonly MotionPoint[]): Float32Array {
  const out = new Float32Array(Math.min(points.length, MAX_POINTS) * 4);
  for (let i = 0; i < out.length / 4; i++) {
    const p = points[i]!;
    out.set([p.t, p.x, p.y, p.z], i * 4);
  }
  return out;
}

/** "right 48, up 20, 1.4 m" */
export function describe({ azimuth, elevation, distance }: Spot): string {
  const side =
    azimuth === 0 ? 'front' : Math.abs(azimuth) === 180 ? 'behind' : `${azimuth > 0 ? 'left' : 'right'} ${Math.abs(azimuth)}`;
  const height = elevation === 0 ? '' : `, ${elevation > 0 ? 'up' : 'down'} ${Math.abs(elevation)}`;
  return `${side}${height}, ${distance.toFixed(1)} m`;
}
