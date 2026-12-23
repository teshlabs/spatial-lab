// The room as seen from behind and above the listener. Places are in room units with the ears
// at the origin: x to the front, y to the left, z up.

export type Vec = [number, number, number];

export const ROOM = { floor: -1.04, ceiling: 1.875, front: 2.84, side: 2.74 };

/** A pinhole camera, tilted down, that looks along x. Fitted to a 497 by 412 view. */
const CAMERA = { focal: 468.9, behind: 5.225, above: 2.021, pitch: 0.358, centreY: 229.7 };
const DESIGN = { width: 497, height: 412 };

const sin = Math.sin(CAMERA.pitch);
const cos = Math.cos(CAMERA.pitch);

export interface Lens {
  focal: number;
  x: number;
  y: number;
}

/** The camera for a view of this size: the same picture, fitted inside it. */
export function lensFor(width: number, height: number): Lens {
  const scale = Math.min(width / DESIGN.width, height / DESIGN.height);
  return {
    focal: CAMERA.focal * scale,
    x: width / 2,
    y: height / 2 + (CAMERA.centreY - DESIGN.height / 2) * scale,
  };
}

export interface Seen {
  x: number;
  y: number;
  /** Distance along the camera's axis, which sizes things and orders them. */
  depth: number;
}

export function project(lens: Lens, [x, y, z]: Vec): Seen {
  const dx = x + CAMERA.behind;
  const dz = z - CAMERA.above;
  const depth = Math.max(0.1, dx * cos - dz * sin);
  const up = dx * sin + dz * cos;
  return { x: lens.x - (lens.focal * y) / depth, y: lens.y - (lens.focal * up) / depth, depth };
}

/**
 * The point of the level plane at height z that shows at this place on screen. z must be below
 * the camera. Places at or above the plane's horizon give the farthest point worth having.
 */
export function onPlane(lens: Lens, sx: number, sy: number, z: number): [number, number] {
  const dz = z - CAMERA.above;
  const horizon = lens.y - (lens.focal * sin) / cos;
  const rise = (lens.y - Math.max(horizon + 2, sy)) / lens.focal;
  // rise = (dx sin + dz cos) / (dx cos - dz sin), solved for dx.
  const dx = (dz * (cos + rise * sin)) / (rise * cos - sin);
  const depth = dx * cos - dz * sin;
  return [dx - CAMERA.behind, (-(sx - lens.x) * depth) / lens.focal];
}

/** Room units for a metre: the view's distance fills as much of the room as 3 m does. */
export const roomUnit = (view: number) => 3 / view;

/**
 * A place in metres as a place in the room: kept within the view's distance and between floor
 * and ceiling.
 */
export function inRoom([x, y, z]: Vec, view: number): Vec {
  const unit = roomUnit(view);
  const k = unit * Math.min(1, view / Math.max(1e-6, Math.hypot(x, y)));
  return [x * k, y * k, Math.min(ROOM.ceiling, Math.max(ROOM.floor, z * unit))];
}

/** The highest plane a finger can push things about on: well under the camera. */
const DRAG_CEILING = CAMERA.above - 1;

const dragPlane = (at: Vec, view: number) => Math.min(DRAG_CEILING, inRoom(at, view)[2]);

/** The point on screen a finger takes hold of to slide a sound at this place, in metres. */
export function hold(lens: Lens, at: Vec, view: number): [number, number] {
  const [x, y] = inRoom(at, view);
  const seen = project(lens, [x, y, dragPlane(at, view)]);
  return [seen.x, seen.y];
}

/**
 * Where a sound goes, in metres, when the point it is held by is brought to this place on
 * screen. It slides level: its height stays, and along the floor it stays within the view's
 * distance and no nearer the head than `nearest`.
 */
export function slide(lens: Lens, sx: number, sy: number, from: Vec, view: number, nearest: number): Vec {
  const unit = roomUnit(view);
  let [x, y] = onPlane(lens, sx, sy, dragPlane(from, view)).map((v) => v / unit) as [number, number];
  const z = from[2];
  const flat = Math.hypot(x, y);
  const least = Math.sqrt(Math.max(0, nearest * nearest - z * z));
  const kept = Math.min(view, Math.max(least, flat));
  if (flat > 1e-6) [x, y] = [(x * kept) / flat, (y * kept) / flat];
  else x = kept;
  return [x, y, z];
}

/** How large a ball at this depth is drawn: 14 px at the listener. */
export const ballRadius = (lens: Lens, depth: number) => {
  const scale = lens.focal / CAMERA.focal;
  const atListener = CAMERA.behind * cos + CAMERA.above * sin;
  return Math.min(22, Math.max(11, (14 * atListener) / depth)) * Math.max(0.8, Math.min(1.3, scale));
};
