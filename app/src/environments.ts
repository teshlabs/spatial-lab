// The spaces a mix can be placed in. Each is a rectangular room given by the distances from the
// listener to its surfaces, in metres, and by the seconds its sound takes to die away in low,
// middle and high bands. The engine works out reflections and tail from these numbers
// (engine/space/environment.h). Decay times are typical of each kind of space, not measurements
// of a particular one: L. Beranek, Concert Halls and Opera Houses (2004) for the large rooms,
// ITU-R BS.1116-3 for the studios, H. Kuttruff, Room Acoustics for the rest.

export interface Environment {
  id: string;
  name: string;
  /** Front, back, left, right, ceiling, floor; then low, middle, high. Null: the measured room. */
  space: readonly number[] | null;
}

export const ENVIRONMENTS = [
  { id: 'studio', name: 'Large studio', space: [3.5, 4.5, 3.5, 3.5, 2.8, 1.2, 0.5, 0.42, 0.35] },
  { id: 'small-studio', name: 'Small studio', space: [2.2, 3.2, 2.1, 2.3, 1.6, 1.2, 0.3, 0.25, 0.22] },
  { id: 'bedroom', name: 'Bedroom', space: [1.6, 1.9, 1.5, 1.7, 1.4, 1.2, 0.5, 0.4, 0.32] },
  { id: 'living-room', name: 'Living room', space: [2.5, 2.6, 2.2, 2.6, 1.4, 1.2, 0.6, 0.5, 0.4] },
  { id: 'car', name: 'Car', space: [0.9, 1.3, 0.55, 0.9, 0.35, 0.9, 0.12, 0.08, 0.06] },
  { id: 'club', name: 'Club', space: [9, 11, 7, 8, 2.8, 1.7, 1.4, 1, 0.7] },
  { id: 'concert-hall', name: 'Concert hall', space: [18, 22, 11, 12, 14, 4, 2.2, 2, 1.5] },
  { id: 'orchestra', name: 'Orchestra stage', space: [13, 11, 10, 10, 9, 2, 2, 1.8, 1.4] },
  { id: 'church', name: 'Church', space: [20, 14, 8, 8, 10, 1.6, 3, 2.6, 1.8] },
  { id: 'cathedral', name: 'Cathedral', space: [45, 30, 12, 13, 28, 1.6, 7, 5.5, 3] },
  { id: 'measured', name: 'Measured room', space: null },
] as const satisfies readonly Environment[];

export type EnvironmentId = (typeof ENVIRONMENTS)[number]['id'];

export const spaceOfEnvironment = (id: EnvironmentId): readonly number[] | null =>
  ENVIRONMENTS.find((e) => e.id === id)?.space ?? null;
