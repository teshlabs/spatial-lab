// Made by tools/measure_rooms.sh --write from the engine. Do not edit.
// Each room heard through head D1 from a sound 20 degrees right: the distance of the sound in
// metres, the decay time at 500 Hz and 1 kHz, the clarity C80 from 500 Hz to 2 kHz, and the
// width, 1 less the interaural correlation of the first 80 ms.
export const ROOM_FIGURES: Record<string, { at: number; decay: number; clarity: number; width: number }> = {
  'studio': { at: 2.8, decay: 0.33, clarity: 14.5, width: 0.83 },
  'small-studio': { at: 1.76, decay: 0.22, clarity: 21.4, width: 0.82 },
  'bedroom': { at: 1.28, decay: 0.42, clarity: 10.8, width: 0.78 },
  'living-room': { at: 2, decay: 0.49, clarity: 8.4, width: 0.80 },
  'car': { at: 0.72, decay: 0.09, clarity: 60.4, width: 0.66 },
  'club': { at: 7.2, decay: 1.01, clarity: 3.5, width: 0.70 },
  'concert-hall': { at: 10, decay: 1.90, clarity: -1.4, width: 0.53 },
  'orchestra': { at: 10, decay: 1.83, clarity: 0.4, width: 0.62 },
  'church': { at: 10, decay: 2.61, clarity: -2.0, width: 0.70 },
  'cathedral': { at: 10, decay: 8.05, clarity: 0.0, width: 0.47 },
};
