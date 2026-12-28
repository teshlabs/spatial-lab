// What a finished file measures, and whether it may be delivered.
import { DELIVERY } from './surround.ts';

export interface Report {
  /** Integrated loudness in LUFS, -infinity for silence. */
  lufs: number;
  /** The highest true peak in dBTP. */
  peak: number;
  /** How far the file was turned down to be within its limits, in dB (0 or below). */
  turned: number;
  /** The most the linked limiter of an ADM file took off, in dB. */
  limited?: number;
  channels: number;
  /** For an ADM file: its objects, and the sounds that had to go into the bed. */
  objects?: number;
  bedded?: number;
}

export interface Line {
  text: string;
  /** Undefined where there is no limit to hold the figure to. */
  passes?: boolean;
}

const tenth = (v: number) => (Math.round(v * 10) / 10).toFixed(1);

export function lines(r: Report, adm: boolean): Line[] {
  if (!Number.isFinite(r.lufs)) return [{ text: 'Silent: there is nothing to deliver.', passes: false }];
  const out: Line[] = [
    { text: `Loudness ${tenth(r.lufs)} LUFS${adm ? `, limit ${DELIVERY.lufs}` : ''}`, ...(adm ? { passes: r.lufs <= DELIVERY.lufs } : {}) },
    {
      text: `True peak ${tenth(r.peak)} dBTP${adm ? `, limit ${DELIVERY.peak}` : ''}`,
      ...(adm ? { passes: r.peak <= DELIVERY.peak } : {}),
    },
  ];
  if (r.turned < -0.05) out.push({ text: `Turned down ${tenth(-r.turned)} dB to stay within the limits.` });
  if (r.limited && r.limited > 0.05) out.push({ text: `The limiter held peaks down by up to ${tenth(r.limited)} dB, the bed and every object together.` });
  out.push({ text: `48 kHz, 24-bit, ${r.channels} channels` });
  if (adm) {
    out.push({ text: `7.1.2 bed and ${r.objects} objects` });
    if (r.bedded) out.push({ text: `${r.bedded} sounds mixed into the bed, which holds no movement.` });
    out.push({ text: 'Measured on a 5.1 version made here. Another renderer may read it a little differently.' });
  }
  return out;
}
