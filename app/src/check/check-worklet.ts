// Runs the check scene on the audio thread and times every block.
import { Engine } from '../audio/engine.ts';
import type { FilterSet } from '../audio/filters.ts';
import { createScene } from './scene.ts';
import { Timing } from './stats.ts';

export interface CheckOptions {
  wasm: ArrayBuffer;
  filters: FilterSet;
  short: boolean;
  clock: SharedArrayBuffer | null;
}

class CheckProcessor extends AudioWorkletProcessor {
  private readonly engine: Engine;
  private readonly step: () => void;
  private readonly clock: Int32Array | null;
  private readonly timing = new Timing();
  private blocks = 0;

  constructor(options: { processorOptions: CheckOptions }) {
    super();
    const { wasm, filters, short, clock } = options.processorOptions;
    this.engine = new Engine(new WebAssembly.Module(wasm), filters);
    this.engine.setShortFilters(short);
    this.step = createScene(this.engine);
    this.clock = clock && new Int32Array(clock);
  }

  private work(output: Float32Array[]) {
    this.step();
    this.engine.process();
    output[0]!.set(this.engine.left);
    output[1]!.set(this.engine.right);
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

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const clock = this.clock;
    if (clock) {
      const running = Atomics.load(clock, 0) === 1;
      const coarseFrom = Date.now();
      const from = running ? this.tick(clock) : -1;
      this.work(outputs[0]!);
      const to = from >= 0 ? this.tick(clock) : -1;
      if (to >= 0) {
        // The system can pause the clock's thread, which makes a block look slow. The
        // block cannot have taken longer than the coarse clock allows.
        const measured = (to - from) / 1000;
        const limit = Date.now() - coarseFrom + 1;
        this.timing.add(Math.min(measured, limit));
      }
    } else {
      const from = Date.now();
      this.work(outputs[0]!);
      // Whole milliseconds only, but right on average over thousands of blocks.
      this.timing.add(Date.now() - from);
    }
    // The first second is thrown away while the engine warms up.
    if (++this.blocks === 375) {
      this.timing.bins.fill(0);
      this.timing.count = this.timing.sum = this.timing.worst = this.timing.over = 0;
    }
    // Sent seldom, because every copy is memory the audio thread must later tidy up.
    if (this.blocks % 750 === 0) this.port.postMessage(this.timing);
    return true;
  }
}

registerProcessor('engine-check', CheckProcessor);
