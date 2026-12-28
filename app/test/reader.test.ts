// The reader, with stand-ins for the browser's file space and the audio thread's port: a slow
// load overtaken by another must not leave the pieces being put together from a mix of the two.
import assert from 'node:assert/strict';
import { test } from 'node:test';

const file = (ms: number) => ({
  getFile: () => new Promise((done) => setTimeout(() => done(new Blob([new Float32Array(100).fill(0.5)])), ms)),
});
const dir: object = {
  getDirectoryHandle: async () => dir,
  // The first song's recording takes longer to open than the second's.
  getFileHandle: async (name: string) => file(name.startsWith('slow') ? 40 : 1),
};

const track = (audio: string) => ({ channels: 1, clips: [{ audio, start: 0, offset: 0, length: 100, gain: 1, fadeIn: 0, fadeOut: 0 }] });

test('a load overtaken by a newer one does not replace it', async () => {
  const said: { type: string; generation?: number; reason?: string }[] = [];
  const worker = { onmessage: null as null | ((e: unknown) => unknown), postMessage: (m: (typeof said)[0]) => void said.push(m) };
  Object.assign(globalThis, { self: worker });
  Object.defineProperty(globalThis, 'navigator', { value: { storage: { getDirectory: async () => dir } }, configurable: true });
  await import('../src/audio/reader.worker.ts');

  const sent: { generation: number; data: Float32Array[] }[] = [];
  const port = { onmessage: null as null | ((e: unknown) => void), postMessage: (m: (typeof sent)[0]) => void sent.push(m) };
  const tell = (data: unknown) => worker.onmessage!({ data });
  await tell({ type: 'port', port });
  const first = tell({ type: 'load', generation: 1, projectId: 'p', tracks: [track('slow')] });
  const second = tell({ type: 'load', generation: 2, projectId: 'p', tracks: [track('quick')] });
  await Promise.all([first, second]);
  port.onmessage!({ data: { type: 'need', generation: 2, index: 0 } });
  await new Promise((done) => setTimeout(done, 50));

  assert.deepEqual(said, [{ type: 'loaded', generation: 2 }]);
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.data[0]![0], 0.5);
});
