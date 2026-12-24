// Puts the stored sounds together two seconds at a time and sends them straight to the audio thread.
import type { Track } from '../project.ts';
import { CHUNK } from './chunks.ts';
import { composeChunk, type ReadAudio } from './compose.ts';
import type { FromReader, ReaderToWorklet, ToReader, WorkletToReader } from './messages.ts';
import { openAudio } from './stored.ts';

let port: MessagePort | null = null;
let generation = 0;
let tracks: Track[] = [];
let read: ReadAudio | null = null;
// Buffers the audio thread has finished with, kept so that none are freed over there.
const spare = new Map<number, Float32Array<ArrayBuffer>[]>();
let queue = Promise.resolve();

async function send(index: number, forGeneration: number) {
  if (forGeneration !== generation || !port) return;
  // Taken together: another load may arrive between two reads, and its reader knows other audio.
  const [list, from] = [tracks, read!];
  const data: Float32Array<ArrayBuffer>[] = [];
  for (const track of list) {
    const size = CHUNK * track.channels;
    const out = spare.get(size)?.pop() ?? new Float32Array(size);
    await composeChunk(track, index * CHUNK, from, out);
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
    tracks = message.tracks;
    read = await openAudio(message.projectId, tracks);
    self.postMessage({ type: 'loaded', generation } satisfies FromReader);
  } catch (error) {
    self.postMessage({ type: 'failed', reason: (error as Error).message } satisfies FromReader);
  }
};
