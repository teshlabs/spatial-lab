// What the Stage's rings and heat layer read: each sound's level, and the energy round you.

export const QUIET = -48;
const FALL = 24;   // dB a second, so a ring can be read between hits

export class Meters {
  private db: number[] = [];
  private at = 0;
  private fed: Float32Array | null = null;

  /** Takes the newest report, once, and lets the earlier ones fall by the time passed. */
  update(levels: Float32Array, sounds: number, seconds: number): void {
    const fall = Math.min(1, Math.max(0, seconds - this.at)) * FALL;
    this.at = seconds;
    const fresh = levels !== this.fed;
    this.fed = levels;
    this.db.length = sounds;
    for (let i = 0; i < sounds; i++) {
      const fallen = Math.max(QUIET, (this.db[i] ?? QUIET) - fall);
      const now = fresh ? 20 * Math.log10(Math.max(1e-6, levels[i] ?? 0)) : QUIET;
      this.db[i] = Math.max(fallen, now);
    }
  }

  /** 0 for silence, 1 for full scale. */
  fill(index: number): number {
    return Math.min(1, Math.max(0, 1 - (this.db[index] ?? QUIET) / QUIET));
  }
}

/** The highest a meter has read, held long enough to be seen and then let down. */
export class PeakHold {
  static readonly HELD = 1.5;   // seconds
  private top = 0;
  private since = 0;
  private at = 0;

  /** The mark for a meter now reading `fill`, on the meter's own scale of 0 to 1. */
  update(fill: number, seconds: number): number {
    const passed = Math.max(0, seconds - this.at);
    this.at = seconds;
    if (fill >= this.top) {
      this.top = fill;
      this.since = seconds;
    } else if (seconds - this.since > PeakHold.HELD) this.top = Math.max(fill, this.top + (passed * FALL) / QUIET);
    return this.top;
  }
}

export interface Source {
  /** Degrees, positive is left. */
  azimuth: number;
  /** Metres. */
  distance: number;
  /** 0 to 1, from Meters.fill. */
  fill: number;
  lockLevel: boolean;
}

export const SECTORS = 48;
const SPREAD = 6;   // how sharply a sound's energy is gathered round its direction

/**
 * The energy arriving from each direction, 0 to 1 on the same scale as a level, counted from
 * the front toward the left.
 */
export function energy(sources: readonly Source[], out = new Float32Array(SECTORS)): Float32Array {
  for (let k = 0; k < out.length; k++) {
    const angle = (k / out.length) * 2 * Math.PI;
    let sum = 0;
    for (const s of sources) {
      if (s.fill <= 0) continue;
      const gain = 10 ** (((1 - s.fill) * QUIET) / 20) / (s.lockLevel ? 1 : Math.max(0.5, s.distance));
      sum += gain * gain * Math.exp(SPREAD * (Math.cos(angle - (s.azimuth * Math.PI) / 180) - 1));
    }
    out[k] = sum > 0 ? Math.min(1, Math.max(0, 1 - (10 * Math.log10(sum)) / QUIET)) : 0;
  }
  return out;
}
