// Times per block, kept as a histogram so that recording one costs nothing and allocates nothing.
import { BLOCK, RATE } from '../audio/engine.ts';

export const BUDGET_MS = (1000 * BLOCK) / RATE;
export const BIN_MS = 0.01;
export const BINS = 2000;   // up to 20 ms; anything longer lands in the last one

export class Timing {
  readonly bins = new Uint32Array(BINS);
  count = 0;
  sum = 0;
  worst = 0;
  over = 0;

  clear(): void {
    this.bins.fill(0);
    this.count = this.sum = this.worst = this.over = 0;
  }

  add(ms: number): void {
    this.bins[Math.min(BINS - 1, Math.max(0, Math.floor(ms / BIN_MS)))]!++;
    this.count++;
    this.sum += ms;
    if (ms > this.worst) this.worst = ms;
    if (ms > BUDGET_MS) this.over++;
  }
}

export interface Summary {
  blocks: number;
  averageMs: number;
  /** 999 blocks in 1000 finished within this. */
  slowMs: number;
  worstMs: number;
  /** Blocks that took longer than the time they had. */
  over: number;
}

export function summarise(t: { bins: Uint32Array; count: number; sum: number; worst: number; over: number }): Summary {
  let seen = 0;
  let slow = 0;
  const target = Math.ceil(t.count * 0.999);
  for (let i = 0; i < t.bins.length && seen < target; i++) {
    seen += t.bins[i]!;
    slow = (i + 1) * BIN_MS;
  }
  return {
    blocks: t.count,
    averageMs: t.count ? t.sum / t.count : 0,
    slowMs: Math.min(slow, t.worst),
    worstMs: t.worst,
    over: t.over,
  };
}

export type Verdict = 'pass' | 'fail';

/**
 * Pass means no sound was lost and, apart from one block in a thousand, each block used less
 * than half the time it had. One stray slow block, which any phone has when the system
 * interrupts, is shown but does not fail the check.
 */
export function judge(s: Summary, dropouts: number, precise: boolean): Verdict {
  // The coarse clock only reads whole milliseconds, so only its average can be trusted.
  const slowOk = precise ? s.slowMs < BUDGET_MS / 2 : true;
  return dropouts === 0 && s.blocks > 0 && s.averageMs < BUDGET_MS / 2 && slowOk ? 'pass' : 'fail';
}
