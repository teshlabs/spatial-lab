// A clock the audio thread can read, which has none of its own finer than 1 ms. This worker
// writes the time into shared memory in a tight loop, only for as long as it is asked to: a
// spinning thread warms the phone enough to spoil what it is measuring.
export interface ClockRun {
  /** Two words: [0] is 1 while the clock runs, [1] the time in microseconds. */
  memory: SharedArrayBuffer;
  onMs: number;
  /** Pause before running again, or 0 to run once. */
  offMs: number;
}

const start = performance.now();
let timer: ReturnType<typeof setTimeout> | undefined;

self.onmessage = (event: MessageEvent<ClockRun>) => {
  const { memory, onMs, offMs } = event.data;
  const shared = new Int32Array(memory);
  clearTimeout(timer);
  const run = () => {
    const until = performance.now() + onMs;
    let now = performance.now();
    Atomics.store(shared, 1, ((now - start) * 1000) | 0);
    Atomics.store(shared, 0, 1);
    while ((now = performance.now()) < until) Atomics.store(shared, 1, ((now - start) * 1000) | 0);
    Atomics.store(shared, 0, 0);
    if (offMs) timer = setTimeout(run, offMs);
  };
  run();
};
