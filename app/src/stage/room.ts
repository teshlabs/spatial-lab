// The space round the listener: a dome over rings on the floor, all of it on screen at any size,
// and turned whichever way the listener likes, over the top and upside down too. Places are in room units with the ears
// at the origin: x to the front, y to the left, z up.

export type Vec = [number, number, number];

/**
 * How the space is turned: a rotation as nine numbers, row by row, from the space's own axes to
 * the camera's (along its axis, to its left, up).
 */
export type Turn = readonly number[];

export const ROOM = { floor: -1.04, ceiling: 1.875, front: 2.84, side: 2.74 };
/** How far out the dome and the widest ring reach. */
export const DOME = 3;

/** A pinhole camera that looks along x. Where it is first, behind and above, looking down. */
const CAMERA = { focal: 468.9, behind: 6.4, above: 4.6, pitch: 0.66 };
const PITCH = CAMERA.pitch;

// Turning goes round the listener: they stay this far along the camera's axis and this far
// above it.
const AWAY = CAMERA.behind * Math.cos(PITCH) + CAMERA.above * Math.sin(PITCH);
const RISE = CAMERA.behind * Math.sin(PITCH) - CAMERA.above * Math.cos(PITCH);

/** The space turned `yaw` anticlockwise seen from above, then tipped to be looked down on by `pitch`. */
export function turnOf(yaw = 0, pitch = PITCH): Turn {
  const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
  return [cp * cy, -cp * sy, -sp, sy, cy, 0, sp * cy, -sp * sy, cp];
}

/**
 * Turned further by a drag of `across` radians to the right and `down` radians downwards, about
 * whichever axis of the screen lies across the drag. There is no end to it in any direction.
 */
export function rolled(turn: Turn, across: number, down: number): Turn {
  const angle = Math.hypot(across, down);
  if (angle === 0) return turn;
  // The axis, in the camera’s own terms: to its right for a drag down, up for a drag across.
  return about(turn, [0, -down / angle, across / angle], angle);
}

/** Twisted about the line of sight, clockwise for a positive angle, as two fingers turn it. */
export const twisted = (turn: Turn, angle: number): Turn => about(turn, [1, 0, 0], angle);

function about(turn: Turn, [x, y, z]: Vec, angle: number): Turn {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const k = 1 - c;
  const r = [
    c + x * x * k, x * y * k - z * s, x * z * k + y * s,
    y * x * k + z * s, c + y * y * k, y * z * k - x * s,
    z * x * k - y * s, z * y * k + x * s, c + z * z * k,
  ];
  const m = [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => r[3 * i]! * turn[j]! + r[3 * i + 1]! * turn[3 + j]! + r[3 * i + 2]! * turn[6 + j]!));
  // Squared up again, or thousands of small turns would slowly bend it.
  const a = normal([m[0]!, m[1]!, m[2]!]);
  const d = a[0] * m[3]! + a[1] * m[4]! + a[2] * m[5]!;
  const b = normal([m[3]! - d * a[0], m[4]! - d * a[1], m[5]! - d * a[2]]);
  return [...a, ...b, a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

const normal = ([x, y, z]: Vec): Vec => {
  const n = Math.hypot(x, y, z) || 1;
  return [x / n, y / n, z / n];
};

export interface Lens {
  focal: number;
  x: number;
  y: number;
  turn: Turn;
}

/** A point of the dome: round from the front, and up from level (below it, down to the floor). */
export function onDome(around: number, up: number): Vec {
  const r = DOME * Math.cos(up);
  return [r * Math.cos(around), r * Math.sin(around), Math.sin(up) * (up > 0 ? ROOM.ceiling : -ROOM.floor)];
}

/** The edges of everything drawn, turned any way, through a lens of focal length 1. */
function edgesAt(turn: Turn) {
  let [left, right, top, bottom] = [0, 0, 0, 0];
  const lens = { focal: 1, x: 0, y: 0, turn };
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

let fitted: { turn: Turn; edges: ReturnType<typeof edgesAt> } | null = null;

/** Room left round the picture for a ball at its edge and the name over it. */
const MARGIN = { side: 18, top: 16, bottom: 14 };

/** The camera for a view of this size: the whole space, as large as it goes. */
export function lensFor(width: number, height: number, turn: Turn = turnOf()): Lens {
  if (!fitted || fitted.turn.some((v, i) => v !== turn[i])) fitted = { turn: [...turn], edges: edgesAt(turn) };
  const { edges } = fitted;
  const wide = edges.right - edges.left;
  const tall = edges.bottom - edges.top;
  const focal = Math.max(1, Math.min((width - 2 * MARGIN.side) / wide, (height - MARGIN.top - MARGIN.bottom) / tall));
  return {
    focal,
    x: width / 2 - (focal * (edges.left + edges.right)) / 2,
    y: (MARGIN.top + height - MARGIN.bottom) / 2 - (focal * (edges.top + edges.bottom)) / 2,
    turn,
  };
}

/** Where the listener stands from the camera: along its axis, and above it. */
export const EYE = { away: AWAY, rise: RISE };

export interface Seen {
  x: number;
  y: number;
  /** Distance along the camera's axis, which sizes things and orders them. */
  depth: number;
}

export function project(lens: Lens, [ahead, left, z]: Vec): Seen {
  const m = lens.turn;
  const depth = Math.max(0.1, AWAY + m[0]! * ahead + m[1]! * left + m[2]! * z);
  const side = m[3]! * ahead + m[4]! * left + m[5]! * z;
  const up = RISE + m[6]! * ahead + m[7]! * left + m[8]! * z;
  return { x: lens.x - (lens.focal * side) / depth, y: lens.y - (lens.focal * up) / depth, depth };
}

/** From the camera's terms back into the space's: the rotation the other way. */
const back = ({ turn: m }: Lens, [x, y, z]: Vec): Vec => [
  m[0]! * x + m[3]! * y + m[6]! * z,
  m[1]! * x + m[4]! * y + m[7]! * z,
  m[2]! * x + m[5]! * y + m[8]! * z,
];

/** Where the camera is and which way this place on screen looks from it, in the space's terms. */
function ray(lens: Lens, sx: number, sy: number): { eye: Vec; to: Vec } {
  const side = -(sx - lens.x) / lens.focal;
  const rise = (lens.y - sy) / lens.focal;
  return { eye: back(lens, [-AWAY, 0, -RISE]), to: back(lens, [1, side, rise]) };
}

/**
 * The point of the level plane at height z that shows at this place on screen. Places that look
 * past the plane, at or beyond its horizon, give the farthest point worth having.
 */
export function onPlane(lens: Lens, sx: number, sy: number, z: number): [number, number] {
  const { eye, to } = ray(lens, sx, sy);
  let t = (z - eye[2]) / to[2];
  if (!(t > 0 && t < 200)) t = 200;
  return [eye[0] + t * to[0], eye[1] + t * to[1]];
}

/**
 * A finger slides a sound level across the floor while the camera looks down (or up) on it
 * enough to tell near from far. Seen from nearly level, it moves the sound across and up and
 * down instead, keeping how far into the picture it is.
 */
export function slidesLevel(lens: Lens, at: Vec, view: number): boolean {
  const eye = ray(lens, 0, 0).eye[2];
  return Math.abs(lens.turn[2]!) > 0.3 && Math.abs(eye - inRoom(at, view)[2]) > 1;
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
    const [fx, fy] = [lens.turn[0]!, lens.turn[1]!];
    const long = Math.hypot(fx, fy);
    const [nx, ny] = long > 1e-6 ? [fx / long, fy / long] : [1, 0];
    const { eye, to } = ray(lens, sx, sy);
    const t = (nx * (held[0] - eye[0]) + ny * (held[1] - eye[1])) / (nx * to[0] + ny * to[1]);
    if (t > 0 && t < 200) {
      const up = Math.min(ROOM.ceiling, Math.max(ROOM.floor, eye[2] + t * to[2]));
      const [ahead, left] = [eye[0] + t * to[0], eye[1] + t * to[1]];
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
