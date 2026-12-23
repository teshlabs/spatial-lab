// Starts the worker that does the late part of the room's tail. That needs shared memory, which
// a page only has once its service worker controls it.
import type { FilterSet } from './filters.ts';
import { lateMemory } from './late.ts';
import type { LateStart } from './late.worker.ts';

export interface Late {
  memory: SharedArrayBuffer;
  worker: Worker;
}

/** Null if there is no shared memory or the worker does not start; the audio thread then does it all. */
export async function startLate(wasm: ArrayBuffer, filters: FilterSet): Promise<Late | null> {
  if (!self.crossOriginIsolated) return null;
  const memory = lateMemory();
  const worker = new Worker(new URL('./late.worker.ts', import.meta.url), { type: 'module' });
  const ready = await new Promise<boolean>((resolve) => {
    worker.onmessage = () => resolve(true);
    worker.onerror = () => resolve(false);
    setTimeout(() => resolve(false), 3000);
    const { directLeft, directRight, ambientLeft, ambientRight } = filters;
    worker.postMessage({ wasm, filters: [directLeft, directRight, ambientLeft, ambientRight], memory } satisfies LateStart);
  });
  if (ready) return { memory, worker };
  worker.terminate();
  return null;
}
