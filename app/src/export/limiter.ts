// The linked limiter of an ADM file: one gain for the bed and every object, so that the picture
// does not move when a peak is held down. Both passes before the writing one have heard the whole
// song, so the gain is worked out ahead and reaches each peak without overshooting it.

/** Samples that share one peak. */
export const SEGMENT = 512;
/** How fast the gain may fall ahead of a peak and rise after it, in dB a segment. */
const ATTACK = 1.5;
const RELEASE = 0.2;

/**
 * The gain at each boundary between segments, one more than there are peaks. The gain between two
 * boundaries is a straight line, and both ends hold that segment under the ceiling.
 */
export function envelope(peaks: ArrayLike<number>, ceiling: number): Float64Array {
  const n = peaks.length;
  const need = (k: number) => (peaks[k]! > ceiling ? ceiling / peaks[k]! : 1);
  const gains = new Float64Array(n + 1);
  for (let b = 0; b <= n; b++) gains[b] = Math.min(b > 0 ? need(b - 1) : 1, b < n ? need(b) : 1);
  const fall = 10 ** (ATTACK / 20);
  const rise = 10 ** (RELEASE / 20);
  for (let b = n - 1; b >= 0; b--) gains[b] = Math.min(gains[b]!, gains[b + 1]! * fall);
  for (let b = 1; b <= n; b++) gains[b] = Math.min(gains[b]!, gains[b - 1]! * rise);
  return gains;
}

/** The gain `frame` samples into the file. */
export function gainAt(gains: ArrayLike<number>, frame: number): number {
  const b = Math.min(Math.floor(frame / SEGMENT), gains.length - 2);
  return gains[b]! + ((gains[b + 1]! - gains[b]!) * (frame - b * SEGMENT)) / SEGMENT;
}
