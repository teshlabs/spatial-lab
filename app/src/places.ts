// Exact places a sound can be put with one tap, since a finger cannot hit them by dragging.
import type { Sound } from './project.ts';

/** A name, then degrees round from ahead (left is positive) and up from ear level. */
export const PLACES_EXACT = [
  ['Front left', 45, 0],
  ['Middle', 0, 0],
  ['Front right', -45, 0],
  ['Left', 90, 0],
  ['Top', 0, 90],
  ['Right', -90, 0],
  ['Back left', 135, 0],
  ['Back', 180, 0],
  ['Back right', -135, 0],
  ['Top left', 90, 45],
  ['Top front', 0, 45],
  ['Top right', -90, 45],
  ['Low front', 0, -30],
  ['Top back', 180, 45],
  ['Low back', 180, -30],
] as const;

/** Where and how a sound stood when it was first loaded. */
export const fresh = (s: Pick<Sound, 'channels'>) =>
  ({ azimuth: 0, elevation: 0, distance: 1, width: s.channels === 2 ? 60 : 0, mode: 'near', motion: null, sends: undefined, lfe: undefined }) as const;
