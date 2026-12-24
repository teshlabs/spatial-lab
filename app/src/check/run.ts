// Starts and stops a run of the check and gathers what it finds.
import { engineAssets } from '../audio/assets.ts';
import { startLate } from '../audio/start-late.ts';
import { RATE } from '../audio/engine.ts';
import type { ClockRun } from './clock.worker.ts';
import workletUrl from './check-worklet.ts?worker&url';
import { judge, summarise, Timing, type Summary, type Verdict } from './stats.ts';

export interface Progress extends Summary {
  seconds: number;
  /** Gaps in the sound, as the browser or the clocks report them. */
  dropouts: number;
  precise: boolean;
  /** Pieces of the room's late tail that were not ready, or -1 without a thread for it. */
  lateMisses: number;
}

export interface Result extends Progress {
  verdict: Verdict;
  short: boolean;
  sounds: number;
  date: string;
  device: string;
}

interface PlaybackStats {
  underrunEvents: number;
}

export async function runCheck(
  short: boolean,
  sounds: number,
  seconds: number,
  onProgress: (p: Progress) => void,
): Promise<{ done: Promise<Result | null>; stop: () => void }> {
  // The same setting as playback, so the check tests what mixing uses.
  const context = new AudioContext({ sampleRate: RATE, latencyHint: 'balanced' });
  const resumed = context.resume();
  const [{ wasm, filters }] = await Promise.all([engineAssets(), context.audioWorklet.addModule(workletUrl), resumed]);

  const precise = self.crossOriginIsolated;
  const clock = precise ? new SharedArrayBuffer(8) : null;
  const clockWorker = clock ? new Worker(new URL('./clock.worker.ts', import.meta.url), { type: 'module' }) : null;
  // Two seconds in every eight.
  if (clock) clockWorker!.postMessage({ memory: clock, onMs: 2000, offMs: 6000 } satisfies ClockRun);

  const late = await startLate(wasm, filters);
  const node = new AudioWorkletNode(context, 'engine-check', {
    numberOfInputs: 0,
    outputChannelCount: [2],
    processorOptions: { wasm, filters, short, sounds, clock, late: late?.memory ?? null },
  });
  let timing = new Timing();
  let lateMisses = late ? 0 : -1;
  node.port.onmessage = (e: MessageEvent<{ timing: Timing; lateMisses: number }>) => ({ timing, lateMisses } = e.data);
  node.connect(context.destination);

  // Keeping the screen on stops the phone from slowing the page down.
  const lock = await navigator.wakeLock?.request('screen').catch(() => null);
  const stats = (context as AudioContext & { playbackStats?: PlaybackStats }).playbackStats;
  const start = performance.now();
  const audioStart = context.currentTime;
  let underrunsAtStart = -1;
  let timer: ReturnType<typeof setInterval>;
  let finish!: (result: Result | null) => void;
  const done = new Promise<Result | null>((resolve) => (finish = resolve));

  const measure = (): Progress => {
    const elapsed = (performance.now() - start) / 1000;
    if (underrunsAtStart < 0 && elapsed > 1) underrunsAtStart = stats?.underrunEvents ?? 0;
    // Without the browser's own count, a second of lost audio time shows up as the audio
    // clock falling behind the wall clock.
    const lag = elapsed - (context.currentTime - audioStart);
    const dropouts = stats
      ? Math.max(0, stats.underrunEvents - Math.max(0, underrunsAtStart))
      : lag > 0.25 ? Math.ceil(lag / 0.25) : 0;
    return { ...summarise(timing), seconds: elapsed, dropouts, precise, lateMisses };
  };

  const close = (result: Result | null) => {
    clearInterval(timer);
    clockWorker?.terminate();
    late?.worker.terminate();
    node.disconnect();
    void context.close();
    void lock?.release();
    finish(result);
  };

  timer = setInterval(() => {
    const progress = measure();
    onProgress(progress);
    if (progress.seconds >= seconds) {
      close({
        ...progress,
        verdict: judge(progress, progress.dropouts, precise),
        short,
        sounds,
        date: new Date().toISOString(),
        device: navigator.userAgent,
      });
    }
  }, 500);

  return { done, stop: () => close(null) };
}
