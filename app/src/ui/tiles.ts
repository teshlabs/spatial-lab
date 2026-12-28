// The effects as the rack lists them.
import type { FxType } from '../effects.ts';

/** The limiter is the whole mix's, not one of a sound's effects. */
export type Tile = FxType | 'limiter';

/** Made for shaping a voice as it is recorded, so kept out of the way of finished stems. */
export const RECORDING: readonly FxType[] = ['oriki', 'goslow', 'keke'];

export const CATEGORIES = ['Tone', 'Dynamics', 'Colour', 'Space', 'Time and pitch', 'Repair'] as const;
export type Category = (typeof CATEGORIES)[number];

export const CATEGORY: Record<Tile, Category> = {
  contour: 'Tone', palmwine: 'Tone',
  danfo: 'Dynamics', lagoon: 'Dynamics', mainland: 'Dynamics', gangan: 'Dynamics', giveway: 'Dynamics', limiter: 'Dynamics',
  suya: 'Colour', festac: 'Colour',
  harmattan: 'Space', delay: 'Space', owambe: 'Space',
  oriki: 'Time and pitch', keke: 'Time and pitch', goslow: 'Time and pitch',
  gate: 'Repair', deesser: 'Repair',
} as Record<Tile, Category>;

export const TILES: { type: Tile; name: string; kind: string }[] = [
  { type: 'danfo', name: 'FET compressor', kind: 'Fast and forward' },
  { type: 'lagoon', name: 'Optical compressor', kind: 'Smooth levelling' },
  { type: 'mainland', name: 'Bus compressor', kind: 'Glue for a group' },
  { type: 'contour', name: 'Parametric EQ', kind: 'Dynamic EQ' },
  { type: 'palmwine', name: 'Tube EQ', kind: 'Valve EQ' },
  { type: 'suya', name: 'Multiband saturator', kind: 'Three-band heat' },
  { type: 'festac', name: 'Tape', kind: 'Two-track warmth' },
  { type: 'gangan', name: 'Transient shaper', kind: 'Strike and ring' },
  { type: 'oriki', name: 'Pitch correction', kind: 'Pitch' },
  { type: 'gate', name: 'Gate and expander', kind: 'Quiet between' },
  { type: 'deesser', name: 'De-esser', kind: 'Tame the esses' },
  { type: 'keke', name: 'Chorus and rotary', kind: 'Chorus to rotary' },
  { type: 'harmattan', name: 'Directional reverb', kind: 'Reverb with direction' },
  { type: 'delay', name: 'Delay', kind: 'Spatial delay' },
  { type: 'goslow', name: 'Stutter', kind: 'Time and stutter' },
  { type: 'owambe', name: 'Pitch spreader', kind: 'Spread by pitch' },
  { type: 'giveway', name: 'Ducking', kind: 'Room for a voice' },
  { type: 'limiter', name: 'Limiter', kind: 'Final limiter' },
];
