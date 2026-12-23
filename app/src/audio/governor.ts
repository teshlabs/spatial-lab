// Decides what playback gives up on a device that cannot keep up. It looks at ten seconds at a
// time and steps down when more than one block in a thousand takes over 60% of the time it has.
// It steps back up only when playback stops, so the sound never changes back and forth.
import { BLOCK, RATE } from './engine.ts';

export const BUDGET_MS = (1000 * BLOCK) / RATE;
export const WINDOW_BLOCKS = Math.round((10 * RATE) / BLOCK);

/** 0 is everything. Each level up keeps what the one below it gave up. */
export const LEVELS = ['full', 'short heads', 'short tail', 'freeze'] as const;

export interface Load {
  /** Mean time a block took over the window. */
  average: number;
  /** 999 blocks in 1000 finished within this, or null if the blocks were not timed one by one. */
  slow: number | null;
}

/**
 * `timeable` says whether blocks can be timed one by one, which needs a second thread spinning
 * as a clock. That costs battery, so it is only asked for once the average, which is cheap to
 * keep, shows there is something to look at.
 */
export function judgeLoad(load: Load, timeable: boolean): 'down' | 'time it' | 'hold' {
  if (load.slow !== null) return load.slow > 0.6 * BUDGET_MS ? 'down' : 'hold';
  // On the devices measured, the slowest block in a thousand takes two to three times the mean.
  if (timeable) return load.average > 0.22 * BUDGET_MS ? 'time it' : 'hold';
  return load.average > 0.4 * BUDGET_MS ? 'down' : 'hold';
}
