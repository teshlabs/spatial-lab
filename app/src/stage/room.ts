// The space round the listener: a dome over rings on the floor, all of it on screen at any size,
// and seen from whichever side and height it is swung to. Places are in room units with the ears
// at the origin: x to the front, y to the left, z up.

export type Vec = [number, number, number];

export const ROOM = { floor: -1.04, ceiling: 1.875, front: 2.84, side: 2.74 };
/** How far out the dome and the widest ring reach. */
export const DOME = 3;

/** A pinhole camera that looks along x. Where it is first, behind and above, looking down. */
const CAMERA = { focal: 468.9, behind: 6.4, above: 4.6, pitch: 0.66 };
/** From straight below to straight above. */
export const STEEPEST = Math.PI / 2;
export const PITCH = CAMERA.pitch;

// Swinging the camera up or down goes round the listener: they stay this far along its axis
// and this far above it.
const AWAY = CAMERA.behind * Math.cos(PITCH) + CAMERA.above * Math.sin(PITCH);
const RISE = CAMERA.behind * Math.sin(PITCH) - CAMERA.above * Math.cos(PITCH);

export interface Lens {
  focal: number;
  x: number;
  y: number;
  /** How far the space has been turned, anticlockwise from above, in radians. */
  yaw: number;
  /** How far down the camera looks: 0 is level with the ears, less than 0 from underneath. */
  pitch: number;
}

/** A point of the dome: round from the front, and up from level (below it, down to the floor). */
export function onDome(around: number, up: number): Vec {
  const r = DOME * Math.cos(up);
  return [r * Math.cos(around), r * Math.sin(around), Math.sin(up) * (up > 0 ? ROOM.ceiling : -ROOM.floor)];
}

/** The edges of everything drawn, turned any way, through a lens of focal length 1. */
function edgesAt(pitch: number) {
  let [left, right, top, bottom] = [0, 0, 0, 0];
  const lens = { focal: 1, x: 0, y: 0, yaw: 0, pitch };
  for (let k = 0; k < 96; k++) {
    const a = (k / 96) * 2 * Math.PI;
    const floor: Vec = [DOME * Math.cos(a), DOME * Math.sin(a), ROOM.floor];
    const points = [floor, ...Array.from({ length: 13 }, (_, i) => onDome(a, (i / 12) * (Math.PI / 2)))];
    for (const p of points) {
      const seen = project(lens, p);
      [left, right, top, bottom] = [Math.min(left, seen.x), Math.max(right, seen.x), Math.min(top, seen.y), Math.max(bottom, seen.y)];
    }
  }
  return { left, right, top, bottom };
}

let edges = { pitch: NaN, ...edgesAt(PITCH) };

/** Room left round the picture for a ball at its edge and the name over it. */
const MARGIN = { side: 18, top: 16, bottom: 14 };

/** The camera for a view of this size: the whole space, as large as it goes. */
export function lensFor(width: number, height: number, yaw = 0, pitch = PITCH): Lens {
  if (edges.pitch !== pitch) edges = { pitch, ...edgesAt(pitch) };
  const wide = edges.right - edges.left;
  const tall = edges.bottom - edges.top;
  const focal = Math.max(1, Math.min((width - 2 * MARGIN.side) / wide, (height - MARGIN.top - MARGIN.bottom) / tall));
  return {
    focal,
    x: width / 2 - (focal * (edges.left + edges.right)) / 2,
    y: (MARGIN.top + height - MARGIN.bottom) / 2 - (focal * (edges.top + edges.bottom)) / 2,
    yaw,
    pitch,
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
  const [cos, sin] = [Math.cos(lens.pitch), Math.sin(lens.pitch)];
  const depth = Math.max(0.1, AWAY + x * cos - z * sin);
  const up = RISE + x * sin + z * cos;
  return { x: lens.x - (lens.focal * y) / depth, y: lens.y - (lens.focal * up) / depth, depth };
}

/** Where the camera is and which way this place on screen looks from it, both before turning. */
function ray(lens: Lens, sx: number, sy: number): { eye: Vec; to: Vec } {
  const [cos, sin] = [Math.cos(lens.pitch), Math.sin(lens.pitch)];
  const side = -(sx - lens.x) / lens.focal;
  const rise = (lens.y - sy) / lens.focal;
  return { eye: [-(AWAY * cos + RISE * sin), 0, AWAY * sin - RISE * cos], to: [cos + rise * sin, side, rise * cos - sin] };
}

const turnedBack = (lens: Lens, x: number, y: number): [number, number] => {
  const [c, s] = [Math.cos(lens.yaw), Math.sin(lens.yaw)];
  return [x * c + y * s, y * c - x * s];
};

/**
 * The point of the level plane at height z that shows at this place on screen. Places that look
 * past the plane, at or beyond its horizon, give the farthest point worth having.
 */
export function onPlane(lens: Lens, sx: number, sy: number, z: number): [number, number] {
  const { eye, to } = ray(lens, sx, sy);
  let t = (z - eye[2]) / to[2];
  if (!(t > 0 && t < 200)) t = 200;
  return turnedBack(lens, eye[0] + t * to[0], to[1] * t);
}

/**
 * A finger slides a sound level across the floor while the camera looks down (or up) on it
 * enough to tell near from far. Seen from nearly level, it moves the sound across and up and
 * down instead, keeping how far into the picture it is.
 */
export function slidesLevel(lens: Lens, at: Vec, view: number): boolean {
  const eye = ray(lens, 0, 0).eye[2];
  return Math.abs(Math.sin(lens.pitch)) > 0.3 && Math.abs(eye - inRoom(at, view)[2]) > 1;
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

/** The point on screen a finger takes hold of to slide a sound at this place, in metres. */
export function hold(lens: Lens, at: Vec, view: number): [number, number] {
  const seen = project(lens, inRoom(at, view));
  return [seen.x, seen.y];
}

/**
 * Where a sound goes, in metres, when the point it is held by is brought to this place on
 * screen. It stays within the view's distance and no nearer the head than `nearest`.
 */
export function slide(lens: Lens, sx: number, sy: number, from: Vec, view: number, nearest: number): Vec {
  const unit = roomUnit(view);
  const held = inRoom(from, view);
  let [x, y, z] = from;
  if (slidesLevel(lens, from, view)) {
    [x, y] = onPlane(lens, sx, sy, held[2]).map((v) => v / unit) as [number, number];
  } else {
    // The upright plane through the sound that faces the camera.
    const depth = held[0] * Math.cos(lens.yaw) - held[1] * Math.sin(lens.yaw);
    const { eye, to } = ray(lens, sx, sy);
    const t = (depth - eye[0]) / to[0];
    if (t > 0 && t < 200) {
      const [ahead, left] = turnedBack(lens, depth, to[1] * t);
      const up = Math.min(ROOM.ceiling, Math.max(ROOM.floor, eye[2] + t * to[2]));
      [x, y, z] = [x + (ahead - held[0]) / unit, y + (left - held[1]) / unit, z + (up - held[2]) / unit];
    }
  }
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
  return Math.min(22, Math.max(11, (14 * AWAY) / depth)) * Math.max(0.8, Math.min(1.3, scale));
};
