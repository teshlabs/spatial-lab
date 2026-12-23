// What a lane can move, and how its values are shown.
import { EFFECTS, inUse, type FxType } from '../effects.ts';
import { describe, FARTHEST, NEAREST } from '../motion.ts';
import type { Project, Sound } from '../project.ts';
import { rows, type Row } from './view.ts';

export interface LaneRange {
  min: number;
  max: number;
  step: number;
  log?: boolean;
}

const PLACES: Record<string, LaneRange & { name: string }> = {
  // A lane can turn a sound right down, but that far is too little use to draw.
  gain: { name: 'Level', min: -48, max: 12, step: 0.1 },
  azimuth: { name: 'Angle', min: -180, max: 180, step: 1 },
  elevation: { name: 'Height', min: -90, max: 90, step: 1 },
  distance: { name: 'Distance', min: NEAREST, max: FARTHEST, step: 0.01, log: true },
  width: { name: 'Width', min: 0, max: 180, step: 1 },
  room: { name: 'Room', min: 0, max: 2, step: 0.01 },
};

/** The effect and the control of it that `fx.<effect>.<index>` names. */
function effectControl(control: string) {
  const [, type, index] = control.split('.');
  const effect = EFFECTS[type as FxType];
  return { type: type as FxType, effect, index: Number(index), of: effect.controls[Number(index)]! };
}

export const laneRange = (control: string): LaneRange => PLACES[control] ?? effectControl(control).of;

export function laneName(control: string): string {
  if (PLACES[control]) return PLACES[control].name;
  const { effect, of } = effectControl(control);
  return `${effect.name} ${of.label.toLowerCase()}`;
}

export function laneText(control: string, v: number): string {
  if (control === 'gain') return `${v.toFixed(1)} dB`;
  if (control === 'azimuth') return describe({ azimuth: v, elevation: 0, distance: 1 }).split(',')[0]!;
  if (control === 'elevation') return v === 0 ? 'level' : `${v > 0 ? 'up' : 'down'} ${Math.abs(v)}`;
  if (control === 'distance') return `${v.toFixed(2)} m`;
  if (control === 'width') return `${v}°`;
  if (control === 'room') return `${Math.round(100 * v)}%`;
  return effectControl(control).of.format(v);
}

/** Where a control stands for a sound when no lane moves it. */
export function laneValue(s: Sound, control: string): number {
  if (control === 'gain') return s.gainDb;
  if (control in PLACES) return s[control as 'azimuth' | 'elevation' | 'distance' | 'width' | 'room'];
  const { type, index, of } = effectControl(control);
  return s.effects.find((e) => e.type === type)?.p[index] ?? of.initial;
}

/** Every control of a sound that a lane can move. */
export function laneChoices(s: Sound): string[] {
  const effects = s.effects.flatMap((e) =>
    EFFECTS[e.type].controls.flatMap((c, i) => (c.choices || !inUse(e, i) ? [] : [`fx.${e.type}.${i}`])),
  );
  return [...Object.keys(PLACES), ...effects];
}

/** The rows of the session screen: the open lane, if any, belongs to the selected sound. */
export const trackRows = (p: Project, view: { open: string[]; lane: string | null }, selected: number): Row[] =>
  rows(p, new Set(view.open), view.lane ? selected : null);
