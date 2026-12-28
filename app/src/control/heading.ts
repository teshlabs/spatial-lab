// What the engine is told from what a tracker says: measured from where the head was when last
// centred, with any axis turned round for a tracker that counts the other way.
import type { Orientation } from './osc.ts';

export type Flips = Record<keyof Orientation, boolean>;

// The short way round, so that passing behind does not swing through the front.
const wrap = (degrees: number) => ((((degrees + 180) % 360) + 360) % 360) - 180;

export function heading(now: Orientation, centre: Orientation, flips: Flips): Orientation {
  const axis = (k: keyof Orientation) => wrap(now[k] - centre[k]) * (flips[k] ? -1 : 1) + 0;
  return { yaw: axis('yaw'), pitch: axis('pitch'), roll: axis('roll') };
}
