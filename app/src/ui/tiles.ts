// The sixteen plugins as the rack lists them.
import type { FxType } from '../effects.ts';

/** Last Bus Stop is the whole mix's, not one of a sound's effects. */
export type Tile = FxType | 'limiter';

export const TILES: { type: Tile; name: string; kind: string }[] = [
  { type: 'danfo', name: 'Danfo', kind: 'FET compressor' },
  { type: 'lagoon', name: 'Lagoon', kind: 'Optical leveller' },
  { type: 'mainland', name: 'Third Mainland', kind: 'Glue for a group' },
  { type: 'contour', name: 'Contour', kind: 'Dynamic EQ' },
  { type: 'palmwine', name: 'Palmwine', kind: 'Valve EQ' },
  { type: 'suya', name: 'Suya', kind: 'Three-band heat' },
  { type: 'festac', name: 'Festac', kind: 'Tape' },
  { type: 'gangan', name: 'Gangan', kind: 'Strike and ring' },
  { type: 'oriki', name: 'Oriki', kind: 'Pitch' },
  { type: 'keke', name: 'Keke', kind: 'Chorus to rotary' },
  { type: 'harmattan', name: 'Harmattan', kind: 'Directional reverb' },
  { type: 'delay', name: 'Èkó', kind: 'Spatial delay' },
  { type: 'goslow', name: 'Go Slow', kind: 'Time and stutter' },
  { type: 'owambe', name: 'Owambe', kind: 'Spread by pitch' },
  { type: 'giveway', name: 'Give Way', kind: 'Room for a voice' },
  { type: 'limiter', name: 'Last Bus Stop', kind: 'Final limiter' },
];
