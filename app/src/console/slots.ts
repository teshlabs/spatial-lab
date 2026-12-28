// How each effect looks as a slot on the console: its ground and its ink.
import type { FxType } from '../effects.ts';

export const SLOT_COLOURS: Record<FxType, [string, string]> = {
  eq: ['#4a4137', '#f3eadb'],
  compressor: ['#c4601f', '#fff3dd'],
  cut: ['#33655a', '#f3eadb'],
  saturator: ['#2b1d14', '#f29a3c'],
  delay: ['#8b3040', '#ffe9d6'],
  reverb: ['#c89b5e', '#241708'],
  contour: ['#1f2422', '#ffb000'],
  danfo: ['#f2b915', '#17100a'],
  lagoon: ['#3c6655', '#f6ecd2'],
  harmattan: ['#c99a5e', '#241708'],
  giveway: ['#e4ded0', '#a11f16'],
  mainland: ['#c4601f', '#fff3dd'],
  suya: ['#2a211c', '#ff9a3c'],
  palmwine: ['#ecdfc4', '#5a2414'],
  gangan: ['#a9532a', '#fff0d6'],
  gate: ['#35566b', '#eaf4ff'],
  deesser: ['#57476b', '#f3ecff'],
  bedeq: ['#35675a', '#eafff6'],
  owambe: ['#0f4e39', '#ffe09a'],
  keke: ['#2f7a2a', '#ffd23a'],
  goslow: ['#2b2a28', '#ffc21a'],
  oriki: ['#6b1a2a', '#f3e2bd'],
  festac: ['#8c3b1c', '#f4e6c2'],
};
