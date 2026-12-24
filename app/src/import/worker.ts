// Imports files off the main thread so the screen stays responsive.
import { instantiate, type Exports } from '../audio/engine.ts';
import { PeakBuilder } from '../session/peaks.ts';
import { audioHandle, deleteAudio, savePeaks } from '../storage/opfs.ts';
import { convert } from './convert.ts';

export interface ImportRequest {
  projectId: string;
  wasm: ArrayBuffer;
  files: { id: string; file: Blob }[];
}

export type ImportReply =
  | { type: 'progress'; id: string; done: number }
  | { type: 'done'; id: string; channels: 1 | 2; frames: number }
  | { type: 'failed'; id: string; reason: string }
  | { type: 'finished' };

const reply = (message: ImportReply) => self.postMessage(message);

self.onmessage = async (event: MessageEvent<ImportRequest>) => {
  const { projectId, wasm: bytes, files } = event.data;
  const wasm: Exports = instantiate(new WebAssembly.Module(bytes));
  for (const { id, file } of files) {
    try {
      const out = await (await audioHandle(projectId, id, true)).createWritable();
      try {
        let peaks: PeakBuilder | null = null;
        const write = (data: Float32Array<ArrayBuffer>, channels: number) => {
          (peaks ??= new PeakBuilder(channels)).push(data);
          return out.write(data);
        };
        const result = await convert(wasm, file, write, (done) => reply({ type: 'progress', id, done }));
        await out.close();
        // Without them the song is still whole: they are worked out again when first drawn.
        await savePeaks(projectId, id, peaks!.finish()).catch(() => {});
        reply({ type: 'done', id, ...result });
      } catch (error) {
        await out.abort();
        await deleteAudio(projectId, id);
        throw error;
      }
    } catch (error) {
      const full = error instanceof DOMException && error.name === 'QuotaExceededError';
      reply({ type: 'failed', id, reason: full ? 'the phone has no room left' : (error as Error).message });
    }
  }
  reply({ type: 'finished' });
};
