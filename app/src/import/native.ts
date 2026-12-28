// Importing by the Android app itself: it reads the picked files where they are, four at once,
// and keeps one copy of each (Imports.java). The page asks, watches and notes what was made.
import type { Bridge } from '../native/device.ts';
import { saveImported, savePeaks, type Imported } from '../storage/opfs.ts';
import type { ImportReply } from './worker.ts';

const LOOK_MS = 100;

type State = { done: number; error?: string; web?: boolean } & Partial<Imported>;

/**
 * Imports those of the files the app will take, telling `on` how each goes, and answers with the
 * ids of those left for the page to convert.
 */
export async function importNatively(
  native: Bridge,
  projectId: string,
  files: ReadonlyMap<string, File>,
  on: (reply: ImportReply) => void,
): Promise<Set<string>> {
  const left = new Set<string>();
  const under = new Set<string>();
  for (const [id, file] of files) {
    if (native.importSound?.(file.name, file.size, id)) under.add(id);
    else left.add(id);
  }
  while (under.size) {
    await new Promise((done) => setTimeout(done, LOOK_MS));
    for (const id of under) {
      const state = JSON.parse(native.importState(id)) as State;
      if (state.done < 1) {
        on({ type: 'progress', id, done: state.done });
        continue;
      }
      under.delete(id);
      if (state.web) left.add(id);
      else if (state.error) on({ type: 'failed', id, reason: state.error });
      else {
        const made = { ext: state.ext!, channels: state.channels!, frames: state.frames! };
        await saveImported(projectId, id, made);
        // Without them the song is still whole: they are worked out again when first drawn.
        await fetch(`${self.location.origin}/stored/${id}.u8`)
          .then(async (reply) => reply.ok && savePeaks(projectId, id, new Uint8Array(await reply.arrayBuffer())))
          .catch(() => {});
        on({ type: 'done', id, channels: made.channels, frames: made.frames });
      }
    }
  }
  return left;
}
