// How each effect looks as a slot on the console: its ground and its ink.
import type { FxType } from '../effects.ts';

export const SLOT_COLOURS: Record<FxType, [string, string]> = {
  eq: ['#3b4046', '#e4e7ea'],
  compressor: ['#c4601f', '#eceef0'],
  cut: ['#33655a', '#e4e7ea'],
  saturator: ['#1d1f22', '#f29a3c'],
  delay: ['#8b3040', '#e8eaed'],
  reverb: ['#89919d', '#141618'],
  contour: ['#1f2422', '#ffb000'],
  danfo: ['#f2b915', '#0f1012'],
  lagoon: ['#3c6655', '#e1e3e7'],
  harmattan: ['#8a929d', '#141618'],
  giveway: ['#d6d9de', '#a11f16'],
  mainland: ['#c4601f', '#eceef0'],
  suya: ['#202226', '#ff9a3c'],
  palmwine: ['#d3d7dd', '#5a2414'],
  gangan: ['#606873', '#e8eaed'],
  owambe: ['#0f4e39', '#ffe09a'],
  keke: ['#2f7a2a', '#ffd23a'],
  goslow: ['#26292d', '#ffc21a'],
  oriki: ['#6b1a2a', '#d3d7dd'],
  festac: ['#8c3b1c', '#d7dadf'],
};
