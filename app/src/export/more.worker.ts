import { fileSetup } from '../setups.ts';
// Stems, 7.1.4 and ADM, made off the main thread into private storage.
import { composed } from '../audio/composed.ts';
import { Engine } from '../audio/engine.ts';
import type { FilterSet } from '../audio/filters.ts';
import { loadRooms } from '../audio/rooms.ts';
import { storedChunks } from '../audio/stored.ts';
import { trimmed, type Render, type Track } from '../project.ts';
import { exportHandle } from '../storage/opfs.ts';
import { exportStems, type Stem } from './stems.ts';
import { Iamf, IamfObjects, IAMF_OBJECTS } from './iamf.ts';
import type { Report } from './report.ts';
import type { LoudnessReply, LoudnessRequest } from './loudness.worker.ts';
import { exportSurround, type Loudness } from './surround.ts';
import { TAIL } from './render.ts';

export const MORE = { stems: 'zip', speakers: 'wav', adm: 'wav', ambisonics: 'wav', iamf: 'iamf', objects: 'iamf' } as const;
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
  /** The song as mixed for 7.1.4, which the figures of an IAMF objects file are measured on. */
  full?: Render;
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
      await exportStems(engine, stems, length, (i) => composed(projectId, stems[i]!.track, length), write, progress, space.dither);
    } else {
      const channels = tracks.map((t) => t.channels);
      const load = await storedChunks(projectId, tracks);
      // At the loudness the two ears' mix is matched to.
      const { trim } = event.data;
      await loadRooms(engine, projectId, space.rooms);
      const matched = trimmed(space, trim!.space);
      let at = 0;
      const job = { setup: fileSetup(space.layout), render: matched, channels, length, names: stems.map((s) => s.name), song };
      const elsewhere = () =>
        new Promise<Loudness>((resolve, reject) => {
          const worker = new Worker(new URL('./loudness.worker.ts', import.meta.url), { type: 'module' });
          worker.onerror = (e) => (worker.terminate(), reject(new Error(e.message)));
          worker.onmessage = (event: MessageEvent<LoudnessReply>) => {
            worker.terminate();
            if (event.data.type === 'failed') reject(new Error(event.data.reason));
            else resolve(event.data);
          };
          worker.postMessage({ projectId, wasm, filters, tracks, job } satisfies LoudnessRequest);
        });
      if (kind === 'objects') {
        const objects = { ...job, load, most: IAMF_OBJECTS, keepLevel: true };
        const found = await elsewhere();
        // The loudness the file states is measured on this song's own 7.1.4 mix.
        const meter = new Iamf(song, () => {});
        let skip = true;
        let left = (length + TAIL) * 12 * 3;
        await exportSurround(
          new Engine(module, filters),
          { ...job, load, setup: fileSetup('7.1.4'), render: trimmed(event.data.full!, trim!.space) },
          'speakers',
          (bytes) => {
            if (skip) skip = false;
            else if (left > 0) {
              meter.push(bytes.subarray(0, left));
              left -= bytes.length;
            }
          },
          (done) => progress(done / 2),
          () => Promise.resolve(found),
        );
        const measured = meter.finish();
        report = await exportSurround(engine, objects, 'adm', () => {}, (done) => progress((1 + done) / 2), () => Promise.resolve(found), (held) => {
          const channelsOf = held.objects.flatMap(({ blocks }) => blocks);
          return new IamfObjects(
            song,
            channelsOf.map((b) => !!b[0]?.at),
            measured,
            // The last place written at or before the frame.
            (k, frame) => channelsOf[k]!.reduce((found, b) => (b.frame <= frame ? b : found), channelsOf[k]![0]!),
            write,
          );
        });
        access.close();
        reply({ type: 'done', report });
        return;
      }
      // IAMF holds the mix for 7.1.4 speakers: the same samples as that WAV, packed its own way.
      // The mix is handed over as a WAV is written: its header, the samples, and a closing piece.
      const iamf = kind === 'iamf' ? new Iamf(song, write) : null;
      let left = (length + TAIL) * job.setup.channels * 3;
      let header = true;
      report = await exportSurround(
        engine,
        { ...job, load },
        kind === 'iamf' ? 'speakers' : kind,
        (bytes) => {
          if (!iamf) {
            write(bytes, at);
            at += bytes.length;
          } else if (header) {
            header = false;
          } else if (left > 0) {
            iamf.push(bytes.subarray(0, left));
            left -= bytes.length;
          }
        },
        progress,
        // A browser that cannot start a worker from a worker measures here, one after the other.
        typeof Worker === 'undefined' ? undefined : elsewhere,
      );
      iamf?.finish();
    }
    access.close();
    reply({ type: 'done', report });
  } catch (error) {
    access?.close();
    const full = error instanceof DOMException && error.name === 'QuotaExceededError';
    reply({ type: 'failed', reason: full ? 'the phone has no room left' : (error as Error).message });
  }
};
