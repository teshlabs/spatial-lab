// Times what runs on the audio thread. There is no fine clock there, so it reads one that a
// worker keeps in shared memory when that is running, and counts whole milliseconds always:
// coarse for one block, but right on average over thousands.
import { Timing } from '../check/stats.ts';

export class BlockTimer {
  private readonly clock: Int32Array | null;
  /** Each block timed on the fine clock. */
  readonly timing = new Timing();
  /** All blocks, in whole milliseconds. */
  coarseSum = 0;
  coarseCount = 0;
  private coarseFrom = 0;
  private from = -1;

  private readonly keepCoarse: boolean;

  /** `keepCoarse` records whole milliseconds as block times where there is no fine clock. */
  constructor(memory: SharedArrayBuffer | null, keepCoarse = false) {
    this.clock = memory && new Int32Array(memory);
    this.keepCoarse = keepCoarse;
  }

  /** Waits for the next tick, so the reading is fresh. Returns -1 if the clock is stuck. */
  private tick(clock: Int32Array): number {
    const seen = Atomics.load(clock, 1);
    for (let i = 0; i < 20000; i++) {
      const now = Atomics.load(clock, 1);
      if (now !== seen) return now;
    }
    return -1;
  }

  start(): void {
    this.coarseFrom = Date.now();
    this.from = this.clock && Atomics.load(this.clock, 0) === 1 ? this.tick(this.clock) : -1;
  }

  stop(): void {
    const to = this.from >= 0 ? this.tick(this.clock!) : -1;
    const coarse = Date.now() - this.coarseFrom;
    this.coarseSum += coarse;
    this.coarseCount++;
    // The system can pause the clock's thread, which makes a block look slow. The block
    // cannot have taken longer than the coarse clock allows.
    if (to >= 0) this.timing.add(Math.min((to - this.from) / 1000, coarse + 1));
    else if (!this.clock && this.keepCoarse) this.timing.add(coarse);
  }

  clear(): void {
    this.timing.clear();
    this.coarseSum = this.coarseCount = 0;
  }
}
