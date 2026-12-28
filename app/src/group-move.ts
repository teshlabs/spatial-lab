// Moving several sounds as one: across, round their own centre, apart or together, and the pairs
// that follow each other. Places are [front, left, up] in metres, as in motion.ts.
import { fromXyz, shift, toXyz, type MotionPoint } from './motion.ts';
import type { Project, Sound } from './project.ts';

export type Vec = [number, number, number];

export const centre = (at: readonly Vec[]): Vec =>
  [0, 1, 2].map((k) => at.reduce((sum, p) => sum + p[k]!, 0) / Math.max(1, at.length)) as Vec;

/** Turned about the upright through their centre, anticlockwise seen from above. */
export function turned(at: readonly Vec[], degrees: number): Vec[] {
  const [cx, cy] = centre(at);
  const c = Math.cos((degrees * Math.PI) / 180);
  const s = Math.sin((degrees * Math.PI) / 180);
  return at.map(([x, y, z]) => [cx + c * (x - cx) - s * (y - cy), cy + s * (x - cx) + c * (y - cy), z]);
}

/** Every distance from their centre multiplied: the shape they make, larger or smaller. */
export function scaled(at: readonly Vec[], by: number): Vec[] {
  const middle = centre(at);
  return at.map((p) => p.map((v, k) => middle[k]! + (v - middle[k]!) * by) as Vec);
}

/**
 * Fanned wider or narrower round the listener: each sound's angle and height from the direction
 * of their centre multiplied, its distance kept.
 */
export function spread(at: readonly Vec[], by: number): Vec[] {
  const middle = fromXyz(...centre(at));
  return at.map((p) => {
    const spot = fromXyz(...p);
    // The shorter way round, so that sounds behind do not fan through the front.
    const off = ((spot.azimuth - middle.azimuth + 540) % 360) - 180;
    return toXyz({
      azimuth: middle.azimuth + Math.max(-180, Math.min(180, off * by)),
      elevation: Math.max(-90, Math.min(90, middle.elevation + (spot.elevation - middle.elevation) * by)),
      distance: spot.distance,
    });
  });
}

const PLACE = ['azimuth', 'elevation', 'distance'] as const;
const placeOf = (s: Sound) => JSON.stringify([s.azimuth, s.elevation, s.distance, s.motion]);
const mirrored = (path: readonly MotionPoint[]) => path.map((p) => ({ ...p, y: -p.y }));

/** What `follow` needs of the paired sounds before a change. */
export const paired = (p: Project) =>
  new Map(p.sounds.filter((s) => s.pair).map((s) => [s.id, { key: placeOf(s), at: toXyz(s) }]));

/**
 * After a change, brings the other of each pair along with the one that moved: across the middle
 * from it, or the same step in the same direction. Where both moved, both stay as put.
 */
export function bringAlong(p: Project, before: ReturnType<typeof paired>): void {
  for (const lead of p.sounds) {
    const was = before.get(lead.id);
    if (!was || !lead.pair || placeOf(lead) === was.key) continue;
    const other = p.sounds.find((s) => s.id === lead.pair!.with);
    const held = other && before.get(other.id);
    if (!other || !held || placeOf(other) !== held.key) continue;
    if (lead.pair.mirror) {
      for (const k of PLACE) other[k] = k === 'azimuth' ? -lead[k] || 0 : lead[k];
      other.motion = lead.motion && mirrored(lead.motion);
    } else {
      const now = toXyz(lead);
      const step = now.map((v, k) => v - was.at[k]!) as Vec;
      Object.assign(other, fromXyz(...(held.at.map((v, k) => v + step[k]!) as Vec)));
      if (other.motion) other.motion = shift(other.motion, ...step);
    }
  }
}

/** Pairs two sounds, or with no other lets a sound and its partner go. */
export function pair(p: Project, id: string, other: string | null, mirror: boolean): void {
  const free = (s: Sound) => {
    const partner = p.sounds.find((o) => o.id === s.pair?.with);
    if (partner?.pair?.with === s.id) delete partner.pair;
    delete s.pair;
  };
  const one = p.sounds.find((s) => s.id === id);
  if (!one) return;
  free(one);
  const two = p.sounds.find((s) => s.id === other);
  if (!two || two === one) return;
  free(two);
  one.pair = { with: two.id, mirror };
  two.pair = { with: one.id, mirror };
  // A mirrored partner takes its place across the middle at once.
  if (mirror) {
    for (const k of PLACE) two[k] = k === 'azimuth' ? -one[k] || 0 : one[k];
    two.motion = one.motion && mirrored(one.motion);
  }
}
