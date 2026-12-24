import { fileSetup } from '../setups.ts';
// Stems, 7.1.4 and ADM, made off the main thread into private storage.
import { composed } from '../audio/composed.ts';
import { Engine } from '../audio/engine.ts';
import type { FilterSet } from '../audio/filters.ts';
import { loadRooms } from '../audio/rooms.ts';
import { storedChunks } from '../audio/stored.ts';
import { measure, trims } from '../match/loudness.ts';
import { dbToGain, type Render, type Track } from '../project.ts';
import { exportHandle } from '../storage/opfs.ts';
import { exportStems, type Stem } from './stems.ts';
import { exportSurround } from './surround.ts';

export const MORE = { stems: 'zip', speakers: 'wav', adm: 'wav' } as const;
export type More = keyof typeof MORE;

export interface MoreRequest {
  kind: More;
  projectId: string;
  wasm: ArrayBuffer;
  filters: FilterSet;
  tracks: Track[];
  length: number;
  space: Render;
  stereo: Render;
  trim: { space: number; stereo: number } | null;
  song: string;
  /** One for each sound, with its recording as `composed` reads it. */
  stems: (Stem & { track: Track })[];
}

export type MoreReply = { type: 'progress'; done: number } | { type: 'done' } | { type: 'failed'; reason: string };

const reply = (message: MoreReply) => self.postMessage(message);
const progress = (done: number) => reply({ type: 'progress', done });

self.onmessage = async (event: MessageEvent<MoreRequest>) => {
  const { kind, projectId, wasm, filters, tracks, length, space, stereo, stems, song } = event.data;
  let access: FileSystemSyncAccessHandle | null = null;
  try {
    const module = new WebAssembly.Module(wasm);
    const engine = new Engine(module, filters);
    access = await (await exportHandle(projectId, kind, MORE[kind])).createSyncAccessHandle();
    access.truncate(0);
    const write = (bytes: Uint8Array<ArrayBuffer>, at: number) => {
      if (access!.write(bytes, { at }) !== bytes.length) throw new Error('the phone has no room left');
    };
    if (kind === 'stems') {
      engine.setHighQuality(true);
      await exportStems(engine, stems, length, (i) => composed(projectId, stems[i]!.track, length), write, progress);
    } else {
      const channels = tracks.map((t) => t.channels);
      const load = await storedChunks(projectId, tracks);
      // At the loudness the two ears' mix is matched to.
      let { trim } = event.data;
      if (!trim) {
        const engines = [engine, new Engine(module, filters)];
        await loadRooms(engines[0]!, projectId, space.rooms);
        await loadRooms(engines[1]!, projectId, stereo.rooms);
        const [s, t] = await measure(engines, [space, stereo], channels, length, load, () => {});
        trim = trims(s!, t!);
      }
      await loadRooms(engine, projectId, space.rooms);
      const gain = dbToGain(trim.space);
      const trimmed = { ...space, settings: space.settings.map((s) => ({ ...s, gain: s.gain * gain })) };
      let at = 0;
      await exportSurround(
        engine,
        { setup: fileSetup(space.layout), render: trimmed, channels, length, load, names: stems.map((s) => s.name), song },
        kind,
        (bytes) => {
          write(bytes, at);
          at += bytes.length;
        },
        progress,
      );
    }
    access.close();
    reply({ type: 'done' });
  } catch (error) {
    access?.close();
    const full = error instanceof DOMException && error.name === 'QuotaExceededError';
    reply({ type: 'failed', reason: full ? 'the phone has no room left' : (error as Error).message });
  }
};
