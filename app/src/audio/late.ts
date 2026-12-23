// The late part of the room's tail, worked out on a thread of its own and passed through shared
// memory. The audio thread writes the room's input block by block and reads the tail back 3072
// samples later. It never waits: a piece that is not ready in time is faded out, and back in.
//
// Browsers may render several blocks at once and then pause, so the worker is given as long as
// it can have: the piece after the one playing is only looked for in that one's last two blocks,
// which is where the fade out goes if it is not there.
import { BLOCK, instantiate, type Engine, type Exports } from './engine.ts';
import type { FilterSet } from './filters.ts';

export const LATE_BLOCK = 1024;
/** How many samples into the room's tail the late part begins (engine/space/late_room.h). */
export const LATE_START = 3072;
const FIELD = 16;
const PER_CHUNK = LATE_BLOCK / BLOCK;
const IN_BLOCKS = 64;
const OUT_CHUNKS = 8;

// Places in the control words.
const WRITTEN = 0;   // blocks of input written since the last restart
const DONE = 1;      // chunks of tail finished since the last restart
const EPOCH = 2;     // how many restarts there have been
const ACK = 3;       // the restart the worker is working to
const SHORT = 4;     // whether the shorter tail is wanted

const CONTROL_BYTES = 8 * 4;
const IN_FLOATS = IN_BLOCKS * FIELD * BLOCK;
const OUT_FLOATS = OUT_CHUNKS * 2 * LATE_BLOCK;

const BYTES = CONTROL_BYTES + (IN_FLOATS + OUT_FLOATS) * 4;

export const lateMemory = () => new SharedArrayBuffer(BYTES);

const views = (memory: SharedArrayBuffer) => ({
  control: new Int32Array(memory, 0, 8),
  input: new Float32Array(memory, CONTROL_BYTES, IN_FLOATS),
  output: new Float32Array(memory, CONTROL_BYTES + IN_FLOATS * 4, OUT_FLOATS),
});

/** The audio thread's end. Nothing here waits, and nothing is made while sound runs. */
export class LateReader {
  private readonly shared: ReturnType<typeof views>;
  private readonly bus: Float32Array;
  private readonly late: readonly Float32Array[];
  private block = 0;
  private gain = 1;
  /** Times the tail has had to be faded out because it was not ready. */
  misses = 0;

  /** `bus` is the engine's room input for one block and `late` where it takes the tail. */
  constructor(memory: SharedArrayBuffer, bus: Float32Array, late: readonly Float32Array[]) {
    this.shared = views(memory);
    this.bus = bus;
    this.late = late;
  }

  /** Call with the engine's reset: what was heard before is forgotten. */
  restart(): void {
    this.block = 0;
    this.gain = 1;
    const { control } = this.shared;
    Atomics.store(control, WRITTEN, 0);
    Atomics.add(control, EPOCH, 1);
    Atomics.notify(control, WRITTEN);
  }

  setShort(on: boolean): void {
    Atomics.store(this.shared.control, SHORT, on ? 1 : 0);
  }

  /** Before a block is processed: hands the engine the part of the tail that is due in it. */
  before(): void {
    const at = this.block * BLOCK - LATE_START;
    if (at < 0) return this.silence();
    const chunk = Math.floor(at / LATE_BLOCK);
    const offset = at % LATE_BLOCK;
    const { control, output } = this.shared;
    const current = Atomics.load(control, ACK) === Atomics.load(control, EPOCH);
    const done = current ? Atomics.load(control, DONE) : 0;
    const ready = done > chunk;
    const last = offset >= LATE_BLOCK - 2 * BLOCK;
    // Out over two blocks, ahead of the gap, and back in over a whole piece.
    const from = ready ? this.gain : 0;
    let to = 0;
    if (ready && (!last || done > chunk + 1)) to = Math.min(1, from + BLOCK / LATE_BLOCK);
    else if (ready) to = offset === LATE_BLOCK - BLOCK ? 0 : from / 2;
    if (this.gain === 1 && to < 1) this.misses++;
    this.gain = to;
    if (!ready) return this.silence();
    const slot = (chunk % OUT_CHUNKS) * 2 * LATE_BLOCK;
    for (let ear = 0; ear < 2; ear++) {
      const out = this.late[ear]!;
      for (let i = 0; i < BLOCK; i++) {
        out[i] = (from + ((to - from) * (i + 1)) / BLOCK) * output[slot + ear * LATE_BLOCK + offset + i]!;
      }
    }
  }

  /** After a block has been processed: passes its room input on. */
  after(): void {
    const { control, input } = this.shared;
    input.set(this.bus, (this.block % IN_BLOCKS) * FIELD * BLOCK);
    this.block++;
    Atomics.store(control, WRITTEN, this.block);
    if (this.block % PER_CHUNK === 0) Atomics.notify(control, WRITTEN);
  }

  private silence() {
    this.late[0]!.fill(0);
    this.late[1]!.fill(0);
  }
}

/** The worker's end: turns input into tail, a chunk at a time. */
export class LateServer {
  private readonly wasm: Exports;
  private readonly shared: ReturnType<typeof views>;
  private readonly room: number;
  private readonly input: Float32Array;
  private readonly output: Float32Array[];
  private epoch = -1;
  private next = 0;

  constructor(wasm: Exports, filters: readonly Float32Array[], memory: SharedArrayBuffer) {
    this.wasm = wasm;
    this.shared = views(memory);
    const pointers = filters.map((data) => {
      const pointer = wasm.sl_alloc(data.length);
      new Float32Array(wasm.memory.buffer, pointer, data.length).set(data);
      return pointer;
    }) as [number, number, number, number];
    this.room = wasm.sl_late_new(...pointers);
    for (const pointer of pointers) wasm.sl_free(pointer);
    const view = (pointer: number, length: number) => new Float32Array(wasm.memory.buffer, pointer, length);
    this.input = view(wasm.sl_late_input(this.room), FIELD * LATE_BLOCK);
    this.output = [0, 1].map((ear) => view(wasm.sl_late_output(this.room, ear), LATE_BLOCK));
  }

  /** Does one chunk if its input is all there. */
  step(): boolean {
    const { control, input, output } = this.shared;
    const epoch = Atomics.load(control, EPOCH);
    if (epoch !== this.epoch) {
      this.wasm.sl_late_reset(this.room);
      this.epoch = epoch;
      this.next = 0;
      Atomics.store(control, DONE, 0);
      Atomics.store(control, ACK, epoch);
    }
    const written = Atomics.load(control, WRITTEN);
    if (written < (this.next + 1) * PER_CHUNK) return false;
    // So far behind that the input has been written over: start again from where it is now.
    if (written - this.next * PER_CHUNK > IN_BLOCKS - PER_CHUNK) {
      const latest = Math.floor(written / PER_CHUNK) - 1;
      this.wasm.sl_late_reset(this.room);
      output.fill(0);
      this.next = latest;
    }
    // Each channel's blocks lie apart in the ring and together in the engine.
    for (let b = 0; b < PER_CHUNK; b++) {
      const from = ((this.next * PER_CHUNK + b) % IN_BLOCKS) * FIELD * BLOCK;
      for (let c = 0; c < FIELD; c++) {
        this.input.set(input.subarray(from + c * BLOCK, from + (c + 1) * BLOCK), c * LATE_BLOCK + b * BLOCK);
      }
    }
    this.wasm.sl_late_run(this.room, Atomics.load(control, SHORT));
    const slot = (this.next % OUT_CHUNKS) * 2 * LATE_BLOCK;
    output.set(this.output[0]!, slot);
    output.set(this.output[1]!, slot + LATE_BLOCK);
    this.next++;
    Atomics.store(control, DONE, this.next);
    return true;
  }

  /** Never returns. Sleeps while there is nothing to do. */
  run(): void {
    const { control } = this.shared;
    for (;;) {
      const written = Atomics.load(control, WRITTEN);
      if (!this.step()) Atomics.wait(control, WRITTEN, written);
    }
  }
}

/**
 * The late tail worked out in step with an engine that is rendering to a file, by the same
 * split as beside the audio thread and so by the same arithmetic. Nothing is shared or waited for.
 */
export function inStep(engine: Engine, module: WebAssembly.Module, filters: FilterSet) {
  const memory = new ArrayBuffer(BYTES) as unknown as SharedArrayBuffer;
  const { directLeft, directRight, ambientLeft, ambientRight } = filters;
  const server = new LateServer(instantiate(module), [directLeft, directRight, ambientLeft, ambientRight], memory);
  const reader = new LateReader(memory, engine.roomBus, engine.late);
  engine.setLate(true);
  return {
    restart: () => reader.restart(),
    before: () => reader.before(),
    after: () => {
      reader.after();
      server.step();
    },
  };
}

export type Tail = ReturnType<typeof inStep>;
