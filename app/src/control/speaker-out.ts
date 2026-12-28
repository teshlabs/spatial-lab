// What is kept about a room's loudspeakers: each channel's delay, level and tone. Kept by setup,
// on this phone, and never part of a song.
import type { Layout } from '../audio/engine.ts';

export interface SpeakerTrim {
  delayMs: number;
  gainDb: number;
  lowDb: number;
  midDb: number;
  highDb: number;
}

export interface Output {
  id: number;
  name: string;
  channels: number;
}

export const FLAT: SpeakerTrim = { delayMs: 0, gainDb: 0, lowDb: 0, midDb: 0, highDb: 0 };

/** The controls of a trim, with their ranges. */
export const TRIMS: { key: keyof SpeakerTrim; name: string; unit: string; min: number; max: number; step: number }[] = [
  { key: 'delayMs', name: 'Delay', unit: 'ms', min: 0, max: 100, step: 0.1 },
  { key: 'gainDb', name: 'Level', unit: 'dB', min: -24, max: 12, step: 0.5 },
  { key: 'lowDb', name: 'Low', unit: 'dB', min: -12, max: 12, step: 0.5 },
  { key: 'midDb', name: 'Middle', unit: 'dB', min: -12, max: 12, step: 0.5 },
  { key: 'highDb', name: 'High', unit: 'dB', min: -12, max: 12, step: 0.5 },
];

/** The kept trims of a setup, one for each of its channels, whatever was in storage. */
export function trimsOf(stored: string | null, layout: Layout, channels: number): SpeakerTrim[] {
  let kept: Partial<Record<Layout, Partial<SpeakerTrim>[]>> = {};
  try {
    kept = JSON.parse(stored ?? '{}') as typeof kept;
  } catch {
    // Damaged settings are set afresh.
  }
  return Array.from({ length: channels }, (_, i) => {
    const trim = { ...FLAT };
    for (const { key, min, max } of TRIMS) {
      const v = kept?.[layout]?.[i]?.[key];
      if (typeof v === 'number' && Number.isFinite(v)) trim[key] = Math.max(min, Math.min(max, v));
    }
    return trim;
  });
}
