// The loudness match an export needs, measured where playback has not finished doing so.
import { trims } from '../match/loudness.ts';
import type { Render } from '../project.ts';
import type { MeasureReply, MeasureRequest } from './measure.worker.ts';

export type Trims = { space: number; stereo: number };

export interface Measuring {
  result: Promise<Trims>;
  stop(): void;
}

export function measureTrims(
  work: Omit<MeasureRequest, 'render'> & { space: Render; stereo: Render },
  progress: (done: number) => void,
): Measuring {
  const { space, stereo, ...rest } = work;
  const done = [0, 0];
  const workers = [space, stereo].map(() => new Worker(new URL('./measure.worker.ts', import.meta.url), { type: 'module' }));
  const stop = () => workers.forEach((w) => w.terminate());
  const sides = [space, stereo].map(
    (render, i) =>
      new Promise<number>((resolve, reject) => {
        const worker = workers[i]!;
        worker.onerror = (e) => reject(new Error(e.message));
        worker.onmessage = (event: MessageEvent<MeasureReply>) => {
          const reply = event.data;
          if (reply.type === 'failed') return reject(new Error(reply.reason));
          if (reply.type === 'done') return resolve(reply.lufs);
          done[i] = reply.done;
          progress((done[0]! + done[1]!) / 2);
        };
        worker.postMessage({ ...rest, render } satisfies MeasureRequest);
      }),
  );
  return { result: Promise.all(sides).then(([s, t]) => trims(s!, t!)).finally(stop), stop };
}
