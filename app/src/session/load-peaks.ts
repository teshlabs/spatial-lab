// The peaks of a song's recordings, read from storage or worked out as they are asked for.
import type { AudioRef } from '../project.ts';
import { readPeaks } from '../storage/opfs.ts';
import { PEAK_BLOCK, Peaks } from './peaks.ts';
import type { PeaksReply, PeaksRequest } from './peaks.worker.ts';

const known = new Map<string, Peaks | null>();
const waiting = new Set<() => void>();
let worker: Worker | null = null;

function keep(audio: string, peaks: Peaks) {
  known.set(audio, peaks);
  for (const redraw of waiting) redraw();
}

/** Calls `redraw` each time more peaks arrive, until the returned function is called. */
export function onPeaks(redraw: () => void): () => void {
  waiting.add(redraw);
  return () => waiting.delete(redraw);
}

async function fetch(projectId: string, ref: AudioRef) {
  const blocks = await readPeaks(projectId, ref.id);
  // A file cut short, by a phone that ran out of room, is worked out again.
  if (blocks && blocks.length === Math.ceil(ref.frames / PEAK_BLOCK)) return keep(ref.id, new Peaks(blocks));
  worker ??= new Worker(new URL('./peaks.worker.ts', import.meta.url), { type: 'module' });
  // A recording that cannot be read is drawn flat.
  worker.onmessage = (event: MessageEvent<PeaksReply>) =>
    keep(event.data.audio, new Peaks('blocks' in event.data ? event.data.blocks : new Uint8Array()));
  worker.postMessage({ projectId, audio: ref.id, channels: ref.channels } satisfies PeaksRequest);
}

/** The peaks of a recording, or null while they are on their way. */
export function peaksOf(projectId: string, ref: AudioRef): Peaks | null {
  const found = known.get(ref.id);
  if (found !== undefined) return found;
  known.set(ref.id, null);
  void fetch(projectId, ref).catch(() => keep(ref.id, new Peaks(new Uint8Array())));
  return null;
}

/** The peaks of a recording, waited for. */
export function loadPeaks(projectId: string, ref: AudioRef): Promise<Peaks> {
  return new Promise((resolve) => {
    const look = () => {
      const found = peaksOf(projectId, ref);
      if (!found) return false;
      stop();
      resolve(found);
      return true;
    };
    const stop = onPeaks(look);
    look();
  });
}
