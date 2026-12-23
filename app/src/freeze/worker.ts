// Freezes one sound off the main thread.
import { Engine } from '../audio/engine.ts';
import type { FilterSet } from '../audio/filters.ts';
import type { Effect } from '../effects.ts';
import { frozenId, type AudioRef } from '../project.ts';
import { audioFile, audioHandle } from '../storage/opfs.ts';
import { freeze, freezeKey } from './render.ts';

export interface FreezeRequest {
  projectId: string;
  wasm: ArrayBuffer;
  filters: FilterSet;
  sound: AudioRef;
  inserts: Effect[];
}

export type FreezeReply = { type: 'done'; key: string } | { type: 'failed'; reason: string };

const reply = (message: FreezeReply) => self.postMessage(message);

self.onmessage = async (event: MessageEvent<FreezeRequest>) => {
  const { projectId, wasm, filters, sound, inserts } = event.data;
  try {
    const bytes = await (await audioFile(projectId, sound.id)).arrayBuffer();
    const key = await freezeKey(bytes, sound.channels, JSON.stringify(inserts));
    const whole = await audioFile(projectId, frozenId(key)).then(
      (f) => f.size === bytes.byteLength,
      () => false,
    );
    if (!whole) {
      const engine = new Engine(new WebAssembly.Module(wasm), filters);
      const out = freeze(engine, new Float32Array(bytes), sound.channels, inserts);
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
