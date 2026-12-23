// The tempo of a song, guessed from how often its drums strike or taken from a finger tapping.
// Neither moves any audio.
import { RATE } from '../audio/engine.ts';
import { PEAK_BLOCK } from './peaks.ts';

const SLOWEST = 60;
const FASTEST = 180;
/** Guesses lean this way, since a pattern fits at half and double its tempo too. */
const LIKELY = 110;

/**
 * The tempo that best explains where the level of the drums jumps, or null when there is no
 * steady beat to hear. `levels` has one value for every block of PEAK_BLOCK frames of the song.
 */
export function estimateTempo(levels: ArrayLike<number>): number | null {
  const n = levels.length;
  const perMinute = (RATE * 60) / PEAK_BLOCK;
  const longest = Math.ceil(perMinute / SLOWEST);
  if (n < longest * 4) return null;
  // A strike is a rise in level.
  const strikes = new Float32Array(n);
  let mean = 0;
  for (let i = 1; i < n; i++) {
    strikes[i] = Math.max(0, levels[i]! - levels[i - 1]!);
    mean += strikes[i]! / n;
  }
  if (mean === 0) return null;
  for (let i = 0; i < n; i++) strikes[i]! -= mean;
  // How like itself the pattern of strikes is, moved along by each lag.
  const like = (lag: number) => {
    let sum = 0;
    for (let i = lag; i < n; i++) sum += strikes[i]! * strikes[i - lag]!;
    return sum / (n - lag);
  };
  const self = like(0);
  const shortest = Math.floor(perMinute / FASTEST);
  const found = new Float64Array(longest + 2);
  // A beat's strikes rarely fall on whole blocks, so neighbouring lags are read together.
  for (let lag = shortest - 1; lag <= longest + 1; lag++) found[lag] = like(lag - 1) / 2 + like(lag) + like(lag + 1) / 2;
  let best = 0;
  let score = 0;
  for (let lag = shortest; lag <= longest; lag++) {
    const octaves = Math.log2(perMinute / lag / LIKELY);
    const weighed = found[lag]! * Math.exp(-0.5 * (octaves / 0.8) ** 2);
    if (weighed > score) {
      score = weighed;
      best = lag;
    }
  }
  if (!best || found[best]! < 0.1 * self) return null;
  // The beat as measured over many of them at once is far finer than one.
  let lag = best + peakOffset(found[best - 1]!, found[best]!, found[best + 1]!);
  for (const beats of [4, 16]) {
    const around = Math.round(lag * beats);
    if (around + beats >= n / 2) break;
    let at = around;
    for (let i = around - beats; i <= around + beats; i++) if (like(i) > like(at)) at = i;
    lag = (at + peakOffset(like(at - 1), like(at), like(at + 1))) / beats;
  }
  const bpm = perMinute / lag;
  return Math.abs(bpm - Math.round(bpm)) < 0.25 ? Math.round(bpm) : Math.round(bpm * 10) / 10;
}

/** Where between its neighbours the top of a peak is, from -0.5 to 0.5. */
function peakOffset(before: number, at: number, after: number): number {
  const bend = before - 2 * at + after;
  return bend < 0 ? Math.max(-0.5, Math.min(0.5, (before - after) / (2 * bend))) : 0;
}

/** A pause this long starts the tapping again, in ms. */
const PAUSE = 2000;

/** Tempo from taps: the average time between the last few. */
export class Taps {
  private times: number[] = [];

  tap(now: number): number | null {
    if (this.times.length && now - this.times.at(-1)! > PAUSE) this.times = [];
    this.times.push(now);
    this.times = this.times.slice(-9);
    if (this.times.length < 2) return null;
    const each = (now - this.times[0]!) / (this.times.length - 1);
    return Math.round((60000 / each) * 10) / 10;
  }
}
