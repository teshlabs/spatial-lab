// Runs the check scene on the audio thread and times every block.
import { Engine } from '../audio/engine.ts';
import type { FilterSet } from '../audio/filters.ts';
import { BlockTimer } from '../audio/block-timer.ts';
import { LateReader } from '../audio/late.ts';
import { createScene } from './scene.ts';

export interface CheckOptions {
  wasm: ArrayBuffer;
  filters: FilterSet;
  short: boolean;
  sounds: number;
  clock: SharedArrayBuffer | null;
  /** Shared memory to a late-tail worker, as playback has. */
  late: SharedArrayBuffer | null;
}

class CheckProcessor extends AudioWorkletProcessor {
  private readonly engine: Engine;
  private readonly step: () => void;
  private readonly timer: BlockTimer;
  private late: LateReader | null = null;
  private blocks = 0;

  constructor(options: { processorOptions: CheckOptions }) {
    super();
    const { wasm, filters, short, sounds, clock, late } = options.processorOptions;
    this.engine = new Engine(new WebAssembly.Module(wasm), filters);
    this.engine.setShortFilters(short);
    this.step = createScene(this.engine, sounds);
    if (late) {
      this.late = new LateReader(late, this.engine.roomBus, this.engine.late);
      this.engine.setLate(true);
      this.late.restart();
    }
    this.timer = new BlockTimer(clock, true);
  }

  private work(output: Float32Array[]) {
    this.step();
    this.late?.before();
    this.engine.process();
    this.late?.after();
    output[0]!.set(this.engine.left);
    output[1]!.set(this.engine.right);
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    this.timer.start();
    this.work(outputs[0]!);
    this.timer.stop();
    // The first second is thrown away while the engine warms up.
    if (++this.blocks === 375) this.timer.clear();
    // Sent seldom, because every copy is memory the audio thread must later tidy up.
    if (this.blocks % 750 === 0) {
      this.port.postMessage({ timing: this.timer.timing, lateMisses: this.late?.misses ?? -1 });
    }
    return true;
  }
}

registerProcessor('engine-check', CheckProcessor);
