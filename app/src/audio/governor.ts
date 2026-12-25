// Decides what playback gives up on a device that cannot keep up. It looks at ten seconds at a
// time and steps down only when sound is at risk: output is buffered several blocks deep, so one
// block running late is made up by the next, and only a high average or a block far over its time
// is heard. It steps back up only when playback stops, so the sound never changes back and forth.
import { BLOCK, RATE } from './engine.ts';

export const BUDGET_MS = (1000 * BLOCK) / RATE;
export const WINDOW_BLOCKS = Math.round((10 * RATE) / BLOCK);

/** 0 is everything. Each level up keeps what the one below it gave up. */
export const LEVELS = ['full', 'short heads', 'short tail', 'freeze'] as const;

/** The share of a block's time the mean may take, with the rest left for the phone's other work. */
const AVERAGE = 0.7;
/** How far over its time the slowest block in a thousand may run and still be made up. */
const SPIKE = 1.5;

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
  if (load.average > AVERAGE * BUDGET_MS) return 'down';
  if (load.slow !== null) return load.slow > SPIKE * BUDGET_MS ? 'down' : 'hold';
  return timeable && load.average > 0.45 * BUDGET_MS ? 'time it' : 'hold';
}
