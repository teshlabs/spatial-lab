import { fileSetup } from '../setups.ts';
// Stems, 7.1.4 and ADM, made off the main thread into private storage.
import { composed } from '../audio/composed.ts';
import { Engine } from '../audio/engine.ts';
import type { FilterSet } from '../audio/filters.ts';
import { loadRooms } from '../audio/rooms.ts';
import { storedChunks } from '../audio/stored.ts';
import { dbToGain, type Render, type Track } from '../project.ts';
import { exportHandle } from '../storage/opfs.ts';
import { exportStems, type Stem } from './stems.ts';
import type { Report } from './report.ts';
import { exportSurround } from './surround.ts';

export const MORE = { stems: 'zip', speakers: 'wav', adm: 'wav', ambisonics: 'wav' } as const;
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
  /** Measured before this is asked, except for stems, which need none. */
  trim: { space: number; stereo: number } | null;
  song: string;
  /** One for each sound, with its recording as `composed` reads it. */
  stems: (Stem & { track: Track })[];
}

export type MoreReply = { type: 'progress'; done: number } | { type: 'done'; report?: Report } | { type: 'failed'; reason: string };

const reply = (message: MoreReply) => self.postMessage(message);
const progress = (done: number) => reply({ type: 'progress', done });

self.onmessage = async (event: MessageEvent<MoreRequest>) => {
  const { kind, projectId, wasm, filters, tracks, length, space, stems, song } = event.data;
  let access: FileSystemSyncAccessHandle | null = null;
  try {
    const module = new WebAssembly.Module(wasm);
    const engine = new Engine(module, filters);
    let report: Report | undefined;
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
      const { trim } = event.data;
      await loadRooms(engine, projectId, space.rooms);
      const gain = dbToGain(trim!.space);
      const trimmed = { ...space, settings: space.settings.map((s) => ({ ...s, gain: s.gain * gain })) };
      let at = 0;
      report = await exportSurround(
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
    reply({ type: 'done', report });
  } catch (error) {
    access?.close();
    const full = error instanceof DOMException && error.name === 'QuotaExceededError';
    reply({ type: 'failed', reason: full ? 'the phone has no room left' : (error as Error).message });
  }
};
