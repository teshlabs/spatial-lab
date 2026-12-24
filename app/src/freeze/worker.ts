// Freezes one sound off the main thread.
import { composed } from '../audio/composed.ts';
import { Engine } from '../audio/engine.ts';
import type { FilterSet } from '../audio/filters.ts';
import type { Lane } from '../automation.ts';
import type { Effect } from '../effects.ts';
import type { Wire } from '../patch.ts';
import { frozenId, type Track } from '../project.ts';
import { audioFile, audioHandle } from '../storage/opfs.ts';
import { freeze, freezeKey } from './render.ts';

export interface FreezeRequest {
  projectId: string;
  wasm: ArrayBuffer;
  filters: FilterSet;
  track: Track;
  /** How much of the song to render, from its start. */
  frames: number;
  inserts: Effect[];
  /** The lanes of those inserts, and the cables to them. */
  lanes: Lane[];
  wires: Wire[];
}

export type FreezeReply = { type: 'done'; key: string } | { type: 'failed'; reason: string };

const reply = (message: FreezeReply) => self.postMessage(message);

self.onmessage = async (event: MessageEvent<FreezeRequest>) => {
  const { projectId, wasm, filters, track, frames, inserts, lanes, wires } = event.data;
  try {
    const audio = await composed(projectId, track, frames);
    const key = await freezeKey(audio.buffer, track.channels, JSON.stringify(wires.length ? [inserts, lanes, wires.map((w) => [w.control, w.amount, w.signal])] : [inserts, lanes]));
    const whole = await audioFile(projectId, frozenId(key)).then(
      (f) => f.size === audio.byteLength,
      () => false,
    );
    if (!whole) {
      const engine = new Engine(new WebAssembly.Module(wasm), filters);
      const out = freeze(engine, audio, track.channels, inserts, lanes, wires);
      const access = await (await audioHandle(projectId, frozenId(key), true)).createSyncAccessHandle();
      try {
        access.truncate(0);
        if (access.write(new Uint8Array(out.buffer), { at: 0 }) !== out.byteLength) throw new Error('the phone has no room left');
      } finally {
        access.close();
      }
    }
    reply({ type: 'done', key });
  } catch (error) {
    reply({ type: 'failed', reason: (error as Error).message });
  }
};
