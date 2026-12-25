// Measures one side's loudness for an export. The two sides are measured by two of these at
// once, on two cores.
import { Engine } from '../audio/engine.ts';
import type { FilterSet } from '../audio/filters.ts';
import { loadRooms } from '../audio/rooms.ts';
import { storedChunks } from '../audio/stored.ts';
import { measure } from '../match/loudness.ts';
import type { Render, Track } from '../project.ts';

export interface MeasureRequest {
  projectId: string;
  wasm: ArrayBuffer;
  filters: FilterSet;
  tracks: Track[];
  length: number;
  render: Render;
}

export type MeasureReply = { type: 'progress'; done: number } | { type: 'done'; lufs: number } | { type: 'failed'; reason: string };

const reply = (message: MeasureReply) => self.postMessage(message);

self.onmessage = async (event: MessageEvent<MeasureRequest>) => {
  const { projectId, wasm, filters, tracks, length, render } = event.data;
  try {
    const engine = new Engine(new WebAssembly.Module(wasm), filters);
    await loadRooms(engine, projectId, render.rooms);
    const load = await storedChunks(projectId, tracks);
    const [lufs] = await measure([engine], [render], tracks.map((t) => t.channels), length, load, (done) =>
      reply({ type: 'progress', done }),
    );
    reply({ type: 'done', lufs: lufs! });
  } catch (error) {
    reply({ type: 'failed', reason: (error as Error).message });
  }
};
