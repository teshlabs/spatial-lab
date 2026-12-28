// What a delivery file says besides its sound, and where on a film's timeline it starts.
import { FRAME_RATES, type FrameRate, type Programme } from './export/dbmd.ts';

export interface Delivery extends Programme {
  /** How far the ADM file is turned down, in dB, as the check before rendering set it. */
  level?: number;
  /** The timecode of the first sample, as HH:MM:SS:FF at the frame rate. */
  start: string;
}

export const DELIVERY_SETTINGS: Delivery = { frameRate: '24', downmix: 'not indicated', start: '00:00:00:00' };

/** The frames a second is counted in, and how much longer than a second it takes. */
function counted(rate: FrameRate): [frames: number, stretch: number] {
  const frames = Math.round(Number.parseFloat(rate));
  return [frames, rate === '23.976' || rate.startsWith('29.97') ? 1.001 : 1];
}

/** A timecode as samples since midnight at 48 kHz, or null if it is not one at this rate. */
export function timecodeSamples(text: string, rate: FrameRate): number | null {
  const match = /^(\d{1,2}):(\d\d):(\d\d)[:;](\d\d)$/.exec(text.trim());
  if (!match || !FRAME_RATES.includes(rate)) return null;
  const [hours, minutes, seconds, frame] = match.slice(1).map(Number) as [number, number, number, number];
  const [per, stretch] = counted(rate);
  if (hours > 23 || minutes > 59 || seconds > 59 || frame >= per) return null;
  let total = ((hours * 60 + minutes) * 60 + seconds) * per + frame;
  if (rate === '29.97 drop') {
    // Frames 0 and 1 are not numbered at the start of a minute, save every tenth.
    if (frame < 2 && seconds === 0 && minutes % 10 !== 0) return null;
    const passed = hours * 60 + minutes;
    total -= 2 * (passed - Math.floor(passed / 10));
  }
  return Math.round((total / per) * stretch * 48000);
}

/** Samples since midnight as the timecode of the frame they fall in. */
export function timecode(samples: number, rate: FrameRate): string {
  const [per, stretch] = counted(rate);
  let frame = Math.round((samples / 48000 / stretch) * per);
  if (rate === '29.97 drop') {
    // Put back the numbers the count skips: 18 in ten minutes, two in each minute but the first.
    const tens = Math.floor(frame / 17982);
    const rest = frame % 17982;
    frame += 18 * tens + (rest < 2 ? 0 : 2 * Math.floor((rest - 2) / 1798));
  }
  const two = (n: number) => String(n).padStart(2, '0');
  const seconds = Math.floor(frame / per);
  return `${two(Math.floor(seconds / 3600) % 24)}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}:${two(frame % per)}`;
}
