// The space round the listener, seen from behind and above: a dome over rings on the floor,
// all of it on screen at any size, and turned by dragging it. Places are in room units with the
// ears at the origin: x to the front, y to the left, z up.

export type Vec = [number, number, number];

export const ROOM = { floor: -1.04, ceiling: 1.875, front: 2.84, side: 2.74 };
/** How far out the dome and the widest ring reach. */
export const DOME = 3;

/** A pinhole camera, tilted down, that looks along x. */
const CAMERA = { focal: 468.9, behind: 6.4, above: 4.6, pitch: 0.66 };

const sin = Math.sin(CAMERA.pitch);
const cos = Math.cos(CAMERA.pitch);

export interface Lens {
  focal: number;
  x: number;
  y: number;
  /** How far the space has been turned, anticlockwise from above, in radians. */
  yaw: number;
}

/** A point of the dome: round from the front, and up from level (below it, down to the floor). */
export function onDome(around: number, up: number): Vec {
  const r = DOME * Math.cos(up);
  return [r * Math.cos(around), r * Math.sin(around), Math.sin(up) * (up > 0 ? ROOM.ceiling : -ROOM.floor)];
}

/** The edges of everything drawn, seen through a lens of focal length 1 at the origin. */
const EDGES = (() => {
  let [left, right, top, bottom] = [0, 0, 0, 0];
  for (let k = 0; k < 96; k++) {
    const a = (k / 96) * 2 * Math.PI;
    const floor: Vec = [DOME * Math.cos(a), DOME * Math.sin(a), ROOM.floor];
    const points = [floor, ...Array.from({ length: 13 }, (_, i) => onDome(a, (i / 12) * (Math.PI / 2)))];
    for (const p of points) {
      const seen = project({ focal: 1, x: 0, y: 0, yaw: 0 }, p);
      [left, right, top, bottom] = [Math.min(left, seen.x), Math.max(right, seen.x), Math.min(top, seen.y), Math.max(bottom, seen.y)];
    }
  }
  return { left, right, top, bottom };
})();

/** Room left round the picture for a ball at its edge and the name over it. */
const MARGIN = { side: 18, top: 16, bottom: 14 };

/** The camera for a view of this size: the whole space, as large as it goes. */
export function lensFor(width: number, height: number, yaw = 0): Lens {
  const wide = EDGES.right - EDGES.left;
  const tall = EDGES.bottom - EDGES.top;
  const focal = Math.max(1, Math.min((width - 2 * MARGIN.side) / wide, (height - MARGIN.top - MARGIN.bottom) / tall));
  return {
    focal,
    x: width / 2 - (focal * (EDGES.left + EDGES.right)) / 2,
    y: (MARGIN.top + height - MARGIN.bottom) / 2 - (focal * (EDGES.top + EDGES.bottom)) / 2,
    yaw,
  };
}

export interface Seen {
  x: number;
  y: number;
  /** Distance along the camera's axis, which sizes things and orders them. */
  depth: number;
}

export function project(lens: Lens, [ahead, left, z]: Vec): Seen {
  const [c, s] = [Math.cos(lens.yaw), Math.sin(lens.yaw)];
  const x = ahead * c - left * s;
  const y = ahead * s + left * c;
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
  const [x, y] = [dx - CAMERA.behind, (-(sx - lens.x) * depth) / lens.focal];
  const [c, s] = [Math.cos(lens.yaw), Math.sin(lens.yaw)];
  return [x * c + y * s, y * c - x * s];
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
