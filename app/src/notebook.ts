// What the notebook says about each logged change.
import type { Choice } from './decisions.ts';
import { SHAPE_NAMES } from './movement.ts';

export const STANDINGS = ['hunch', 'repeated', 'supported', 'rejected'] as const;
export type Standing = (typeof STANDINGS)[number];

const capital = (s: string) => s[0]!.toUpperCase() + s.slice(1);

/** Where a place is, in words. Azimuth runs anticlockwise from ahead, so the left is positive. */
export function where(azimuth: number, elevation: number): string {
  if (elevation >= 60) return 'overhead';
  if (elevation <= -45) return 'below';
  const turn = ((((azimuth + 180) % 360) + 360) % 360) - 180;
  const off = Math.abs(turn);
  const side = turn > 0 ? 'left' : 'right';
  const round = off <= 22.5 ? 'ahead' : off <= 67.5 ? `front ${side}` : off <= 112.5 ? side : off <= 157.5 ? `back ${side}` : 'behind';
  return elevation >= 30 ? `high ${round}` : round;
}

function place(before: Choice, after: Choice): string | null {
  const turned = ((((after.azimuth - before.azimuth + 180) % 360) + 360) % 360) - 180;
  const raised = after.elevation - before.elevation;
  if (Math.abs(turned) < 0.5 && Math.abs(raised) < 0.5) return null;
  if (Math.abs(turned) < 0.5) return `${raised > 0 ? 'raised' : 'lowered'} ${Math.round(Math.abs(raised))}°`;
  const from = where(before.azimuth, before.elevation);
  const to = where(after.azimuth, after.elevation);
  if (from !== to) return `moved from ${from} to ${to}`;
  const parts = [`turned ${Math.max(1, Math.round(Math.abs(turned)))}° ${turned > 0 ? 'left' : 'right'}`];
  if (Math.abs(raised) >= 0.5) parts.push(`${raised > 0 ? 'raised' : 'lowered'} ${Math.round(Math.abs(raised))}°`);
  return parts.join(', ');
}

function travel(before: Choice, after: Choice): string | null {
  const b = before.movement ?? null;
  const a = after.movement ?? null;
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    if (!a) return 'stopped travelling';
    const pace = a.driver === 'loudness' ? 'led by loudness' : a.driver === 'finger' ? 'led by finger' :
      a.bars === 1 ? 'once a bar' : `once every ${a.bars} bars`;
    return a.shape === 'circle' ? `circles ${pace}` : `${SHAPE_NAMES[a.shape].toLowerCase()} path, ${pace}`;
  }
  if (JSON.stringify(after.motion) === JSON.stringify(before.motion)) return null;
  if (!after.motion) return 'removed its recorded movement';
  return before.motion ? 'recorded a new movement' : 'recorded a movement';
}

/** One line on what was done, from how the sound was to how it is. */
export function describe(before: Choice, after: Choice): string {
  const parts: (string | null)[] = [];
  const mode = (m: Choice['mode']) => capital(m);
  if (before.mode !== after.mode) parts.push(`${mode(before.mode)} to ${mode(after.mode)}`);
  parts.push(place(before, after));
  if (Math.abs(after.distance - before.distance) >= 0.05) parts.push(`now ${after.distance.toFixed(1)} m away`);
  if (Math.abs(after.width - before.width) >= 0.5 && after.mode !== 'dry') {
    parts.push(`${after.width > before.width ? 'opened' : 'narrowed'} to ${Math.round(after.width)}°`);
  }
  if (before.mode === after.mode && Math.abs(after.room - before.room) >= 0.005) {
    parts.push(after.room > before.room ? 'more room' : 'less room');
  }
  const gain = after.gainDb - before.gainDb;
  if (after.gainDb <= -120 && before.gainDb > -120) parts.push('turned off');
  else if (before.gainDb <= -120 && after.gainDb > -120) parts.push('turned back on');
  else if (Math.abs(gain) >= 0.05) parts.push(`${gain > 0 ? 'up' : 'down'} ${Math.abs(gain).toFixed(1)} dB`);
  parts.push(travel(before, after));
  const said = parts.filter(Boolean).join(', ');
  return said ? capital(said) : 'Left as it was';
}
