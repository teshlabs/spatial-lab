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

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const clock = this.clock;
    if (clock) {
      const running = Atomics.load(clock, 0) === 1;
      const from = Atomics.load(clock, 1);
      this.work(outputs[0]!);
      const to = Atomics.load(clock, 1);
      // Equal readings mean the clock was not running, as the work always takes longer.
      if (running && to > from) this.timing.add((to - from) / 1000);
    } else {
      const from = Date.now();
      this.work(outputs[0]!);
      // Whole milliseconds only, but right on average over thousands of blocks.
      this.timing.add(Date.now() - from);
    }
    // Twice a second, and the first second is thrown away while the engine warms up.
    if (++this.blocks === 375) {
      this.timing.bins.fill(0);
      this.timing.count = this.timing.sum = this.timing.worst = this.timing.over = 0;
    }
    if (this.blocks % 188 === 0 && this.blocks > 375) this.port.postMessage(this.timing);
    return true;
  }
}

registerProcessor('engine-check', CheckProcessor);
