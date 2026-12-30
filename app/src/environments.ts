// The spaces a mix can be placed in. A song made before the second room model hears each as the
// first model's numbers make it; a new one hears `second`: the same room with its finishes, or a
// measured hall (third_party/openair), or the car's own model. Each is a rectangular room given by the distances from the
// listener to its surfaces, in metres, and by the seconds its sound takes to die away in low,
// middle and high bands. The engine works out reflections and tail from these numbers
// (engine/space/environment.h). Decay times are typical of each kind of space, not measurements
// of a particular one: L. Beranek, Concert Halls and Opera Houses (2004) for the large rooms,
// ITU-R BS.1116-3 for the studios, H. Kuttruff, Room Acoustics for the rest. The studios of the
// second model decay as BS.1116 asks of a listening room of their volume, 0.25 (V/100)^(1/3) s.

export interface Environment {
  id: string;
  name: string;
  /** Front, back, left, right, ceiling, floor; then low, middle, high. Null: the measured room. */
  space: readonly number[] | null;
  second?: Second;
}

export interface Second {
  /** 1 modelled, 2 Jack Lyons Hall measured, 3 York Minster measured, 4 the car, 5 the car as measured. */
  model: 1 | 2 | 3 | 4 | 5;
  /** The finish of the front, back, left, right, ceiling and floor (environment::material). */
  surfaces?: readonly number[];
  /** Low, middle and high decay in seconds, where they differ from the first model's. */
  times?: readonly [number, number, number];
  /** Said beside the room's figures. */
  source: string;
}

export const ENVIRONMENTS = [
  { id: 'studio', name: 'Large studio', space: [3.5, 4.5, 3.5, 3.5, 2.8, 1.2, 0.5, 0.42, 0.35],
    second: { model: 1, surfaces: [5, 5, 1, 1, 5, 4], times: [0.36, 0.33, 0.3], source: 'Modelled listening room, decay as ITU-R BS.1116' } },
  { id: 'small-studio', name: 'Small studio', space: [2.2, 3.2, 2.1, 2.3, 1.6, 1.2, 0.3, 0.25, 0.22],
    second: { model: 1, surfaces: [5, 5, 1, 1, 9, 4], times: [0.24, 0.22, 0.2], source: 'Modelled listening room, decay as ITU-R BS.1116' } },
  { id: 'bedroom', name: 'Bedroom', space: [1.6, 1.9, 1.5, 1.7, 1.4, 1.2, 0.5, 0.4, 0.32],
    second: { model: 1, surfaces: [1, 8, 2, 1, 1, 4], source: 'Modelled' } },
  { id: 'living-room', name: 'Living room', space: [2.5, 2.6, 2.2, 2.6, 1.4, 1.2, 0.6, 0.5, 0.4],
    second: { model: 1, surfaces: [2, 8, 1, 1, 1, 3], source: 'Modelled' } },
  { id: 'car', name: 'Car', space: [0.9, 1.3, 0.55, 0.9, 0.35, 0.9, 0.12, 0.08, 0.06],
    second: { model: 5, source: 'Modelled cabin, decaying as four measured cars do (CAVEMOVE, FORTH-ICS, CC BY 4.0)' } },
  { id: 'club', name: 'Club', space: [9, 11, 7, 8, 2.8, 1.7, 1.4, 1, 0.7],
    second: { model: 1, surfaces: [1, 6, 8, 8, 9, 3], source: 'Modelled' } },
  { id: 'concert-hall', name: 'Concert hall', space: [18, 22, 11, 12, 14, 4, 2.2, 2, 1.5],
    second: { model: 2, times: [2.2, 1.9, 1.7], source: 'Measured: Jack Lyons Hall, York (OpenAIR, CC BY 4.0)' } },
  { id: 'orchestra', name: 'Orchestra stage', space: [13, 11, 10, 10, 9, 2, 2, 1.8, 1.4],
    second: { model: 1, surfaces: [3, 6, 3, 3, 1, 3], source: 'Modelled' } },
  { id: 'church', name: 'Church', space: [20, 14, 8, 8, 10, 1.6, 3, 2.6, 1.8],
    second: { model: 1, surfaces: [7, 7, 2, 2, 3, 7], source: 'Modelled: no measured church could be used under a clear licence' } },
  { id: 'cathedral', name: 'Cathedral', space: [45, 30, 12, 13, 28, 1.6, 7, 5.5, 3],
    second: { model: 3, times: [7.2, 8.4, 5.9], source: 'Measured: York Minster (OpenAIR, CC BY 4.0)' } },
  { id: 'measured', name: 'Measured room', space: null },
] as const satisfies readonly Environment[];

export type EnvironmentId = (typeof ENVIRONMENTS)[number]['id'];

/**
 * The numbers the engine takes for a room (engine.ts), for a song of the room generation given:
 * none for the first model, 2 or 3 for the second.
 */
export function spaceOfEnvironment(id: EnvironmentId, rooms?: 2 | 3): readonly number[] | null {
  const room: Environment | undefined = ENVIRONMENTS.find((e) => e.id === id);
  if (!room?.space) return null;
  if (!rooms || !room.second) return room.space;
  const { surfaces, times } = room.second;
  // A song made before the car was measured keeps the car it was made with.
  const model = room.second.model === 5 && rooms === 2 ? 4 : room.second.model;
  return [...room.space.slice(0, 6), ...(times ?? room.space.slice(6, 9)), model, ...(surfaces ?? [0, 0, 0, 0, 0, 0])];
}
