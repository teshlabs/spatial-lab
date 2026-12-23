// Works out the peaks of a recording that was stored without them, such as one made by an
// earlier version of the app, and keeps them.
import { audioFile, savePeaks } from '../storage/opfs.ts';
import { PeakBuilder } from './peaks.ts';

export interface PeaksRequest {
  projectId: string;
  audio: string;
  channels: number;
}

export type PeaksReply = { audio: string; blocks: Uint8Array<ArrayBuffer> } | { audio: string; reason: string };

const SLICE_FRAMES = 1 << 17;

// One at a time, so that a long song does not fill the memory.
let queue = Promise.resolve();

async function build({ projectId, audio, channels }: PeaksRequest) {
  const file = await audioFile(projectId, audio);
  const builder = new PeakBuilder(channels);
  const size = SLICE_FRAMES * channels * 4;
  for (let at = 0; at < file.size; at += size) {
    builder.push(new Float32Array(await file.slice(at, at + size).arrayBuffer()));
  }
  const blocks = builder.finish();
  await savePeaks(projectId, audio, blocks);
  self.postMessage({ audio, blocks } satisfies PeaksReply);
}

self.onmessage = (event: MessageEvent<PeaksRequest>) => {
  queue = queue
    .then(() => build(event.data))
    .catch((error: Error) => self.postMessage({ audio: event.data.audio, reason: error.message } satisfies PeaksReply));
};
