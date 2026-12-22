// A clock the audio thread can read, which has none of its own finer than 1 ms. This worker
// writes the time into shared memory in a tight loop. It runs for two seconds in every
// eight, so that it does not heat the phone enough to spoil what it is measuring.
const ON_MS = 2000;
const OFF_MS = 6000;

self.onmessage = (event: MessageEvent<SharedArrayBuffer>) => {
  // [0] is 1 while the clock is running, [1] the time in microseconds.
  const shared = new Int32Array(event.data);
  const start = performance.now();
  const run = () => {
    const until = performance.now() + ON_MS;
    let now = performance.now();
    Atomics.store(shared, 1, ((now - start) * 1000) | 0);
    Atomics.store(shared, 0, 1);
    while ((now = performance.now()) < until) Atomics.store(shared, 1, ((now - start) * 1000) | 0);
    Atomics.store(shared, 0, 0);
    setTimeout(run, OFF_MS);
  };
  run();
};
