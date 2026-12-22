// Reads stored sounds two seconds at a time and sends them straight to the audio thread.
import { audioFile } from '../storage/opfs.ts';
import type { AudioRef } from '../project.ts';
import { CHUNK, deinterleave } from './chunks.ts';
import type { FromReader, ReaderToWorklet, ToReader, WorkletToReader } from './messages.ts';

let port: MessagePort | null = null;
let generation = 0;
let sounds: (AudioRef & { file: File })[] = [];
// Buffers the audio thread has finished with, kept so that none are freed over there.
const spare = new Map<number, Float32Array<ArrayBuffer>[]>();
let queue = Promise.resolve();

async function send(index: number, forGeneration: number) {
  if (forGeneration !== generation || !port) return;
  const data: Float32Array<ArrayBuffer>[] = [];
  for (const sound of sounds) {
    const size = CHUNK * sound.channels;
    const bytes = await sound.file.slice(index * size * 4, (index + 1) * size * 4).arrayBuffer();
    const out = spare.get(size)?.pop() ?? new Float32Array(size);
    deinterleave(new Float32Array(bytes), sound.channels, out);
    data.push(out);
  }
  const message: ReaderToWorklet = { generation: forGeneration, index, data };
  port.postMessage(message, data.map((d) => d.buffer));
}

function fromWorklet(event: MessageEvent<WorkletToReader>) {
  const message = event.data;
  if (message.type === 'need') {
    queue = queue.then(() => send(message.index, message.generation)).catch((error: Error) => {
      self.postMessage({ type: 'failed', reason: error.message } satisfies FromReader);
    });
    return;
  }
  for (const buffer of message.buffers) {
    const list = spare.get(buffer.byteLength / 4) ?? [];
    if (list.length < 64) list.push(new Float32Array(buffer));
    spare.set(buffer.byteLength / 4, list);
  }
}

self.onmessage = async (event: MessageEvent<ToReader>) => {
  const message = event.data;
  if (message.type === 'port') {
    port = message.port;
    port.onmessage = fromWorklet;
    return;
  }
  try {
    generation = message.generation;
    spare.clear();
    sounds = await Promise.all(
      message.sounds.map(async (s) => ({ ...s, file: await audioFile(message.projectId, s.id) })),
    );
    self.postMessage({ type: 'loaded', generation } satisfies FromReader);
  } catch (error) {
    self.postMessage({ type: 'failed', reason: (error as Error).message } satisfies FromReader);
  }
};
