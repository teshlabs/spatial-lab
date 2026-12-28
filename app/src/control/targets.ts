// What a controller can be set to move, and where a knob's travel puts it.

export const MOVABLE = {
  gain: { name: 'Level', min: -60, max: 12 },
  azimuth: { name: 'Direction', min: 180, max: -180 },
  elevation: { name: 'Height', min: -90, max: 90 },
  distance: { name: 'Distance', min: 0.25, max: 8 },
} as const;

export type Movable = keyof typeof MOVABLE;

export type Target = { kind: 'sound'; id: string; what: Movable } | { kind: 'push' } | { kind: 'play' };

/** A knob's 0 to 1 as the value of what it moves; the middle of a direction knob is straight ahead. */
export function scaled(what: Movable, value: number): number {
  const { min, max } = MOVABLE[what];
  const at = min + (max - min) * value;
  // A MIDI knob has no exact middle, so the step nearest it counts as one.
  return what !== 'gain' && what !== 'distance' && Math.abs(value - 0.5) < 0.005 ? 0 : Math.round(at * 100) / 100;
}
