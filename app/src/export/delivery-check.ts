// The check before an ADM file is rendered: what a distributor turns away, measured on the song as
// it stands, each failure with the change that mends it.
import type { HeadphoneMode } from './dbmd.ts';
import type { Loudness } from './surround.ts';

export const DELIVERY = { lufs: -18, peak: -1 };

export interface Facts {
  /** The 5.1 version, before any level is set for delivery. */
  found: Loudness;
  /** The level the delivery is already set to, in dB. */
  level: number;
  /** How each sound that is heard is rendered for headphones. */
  headphones: HeadphoneMode[];
  /** Samples of the ADM file and of the stereo file. */
  frames: number;
  stereoFrames: number;
}

export type Fix = { kind: 'quieter'; db: number; label: string } | { kind: 'headphones'; label: string } | { kind: 'low'; label: string };

export interface Check {
  name: string;
  passes: boolean;
  says: string;
  fix?: Fix;
}

const tenth = (v: number) => (Math.round(v * 10) / 10).toFixed(1);

function quieter(over: number): Fix {
  // Rounded up, so that the mended mix is under the limit and not on it.
  const db = Math.ceil((over + 0.05) * 10) / 10;
  return { kind: 'quieter', db, label: `Turn the file down ${tenth(db)} dB` };
}

export function deliveryChecks({ found, level, headphones, frames, stereoFrames }: Facts): Check[] {
  const silent = !Number.isFinite(found.lufs) || found.lufs < -100;
  if (silent) return [{ name: 'Loudness', passes: false, says: 'The song is silent: there is nothing to deliver.' }];
  const lufs = found.lufs + level;
  const peak = found.peak + level;
  const low = (found.lfe ?? 0) > 0 ? 20 * Math.log10(found.lfe!) + level : null;
  const apart = (Math.abs(frames - stereoFrames) / 48000) * 1000;
  const spatial = !headphones.length || headphones.some((m) => m !== 'off');
  return [
    {
      name: 'Loudness',
      passes: lufs <= DELIVERY.lufs,
      says: `${tenth(lufs)} LUFS on 5.1; ${DELIVERY.lufs} at most.`,
      fix: lufs > DELIVERY.lufs ? quieter(lufs - DELIVERY.lufs) : undefined,
    },
    {
      name: 'True peak',
      passes: peak <= DELIVERY.peak,
      says: `${tenth(peak)} dBTP on 5.1; ${DELIVERY.peak} at most.`,
      fix: peak > DELIVERY.peak ? quieter(peak - DELIVERY.peak) : undefined,
    },
    { name: 'Length', passes: apart <= 50, says: `${tenth(frames / 48000)} s, ${Math.round(apart)} ms from the stereo file; 50 ms at most.` },
    { name: 'Format', passes: true, says: '24-bit, 48 kHz.' },
    {
      name: 'Low channel',
      passes: low === null || low <= DELIVERY.peak,
      says: low === null ? 'Silent.' : `In use below 120 Hz, peaking at ${tenth(low)} dB.`,
      fix: low !== null && low > DELIVERY.peak ? { kind: 'low', label: 'Halve what is sent to it' } : undefined,
    },
    {
      name: 'Headphones',
      passes: spatial,
      says: spatial ? `${headphones.filter((m) => m !== 'off').length} of ${headphones.length} sounds are placed for headphones.` : 'Every sound is set to Off, so headphones hear no space.',
      fix: spatial ? undefined : { kind: 'headphones', label: 'Set every sound to Mid' },
    },
  ];
}
