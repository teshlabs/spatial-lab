// Renders a test's two versions off the main thread.
import { Engine, type Renderer } from '../audio/engine.ts';
import type { FilterSet } from '../audio/filters.ts';
import { loadRooms } from '../audio/rooms.ts';
import { storedChunks } from '../audio/stored.ts';
import type { Render, Track } from '../project.ts';
import { match, renderPassage, type Passage } from './render.ts';

export interface BlindRequest {
  projectId: string;
  wasm: ArrayBuffer;
  filters: FilterSet;
  tracks: [Track[], Track[]];
  length: number;
  from: number;
  to: number;
  renders: [Render, Render];
  renderers: [Renderer, Renderer];
}

export type BlindReply =
  | { type: 'progress'; done: number }
  | { type: 'done'; audio: [Passage['audio'], Passage['audio']] }
  | { type: 'failed'; reason: string };

const reply = (message: BlindReply, transfer: Transferable[] = []) => self.postMessage(message, { transfer });

self.onmessage = async (event: MessageEvent<BlindRequest>) => {
  const { projectId, wasm, filters, tracks, length, from, to, renders, renderers } = event.data;
  try {
    const module = new WebAssembly.Module(wasm);
    const passages: Passage[] = [];
    for (const [i, render] of renders.entries()) {
      // A fresh engine each, so that nothing of one version is left in the other.
      const engine = new Engine(module, filters);
      await loadRooms(engine, projectId, render.rooms);
      const channels = tracks[i]!.map((t) => t.channels);
      const load = await storedChunks(projectId, tracks[i]!);
      passages.push(await renderPassage(engine, render, renderers[i]!, channels, length, load, from, to));
      reply({ type: 'progress', done: (i + 1) / renders.length });
    }
    match(passages as [Passage, Passage]);
    const audio = [passages[0]!.audio, passages[1]!.audio] as const;
    reply({ type: 'done', audio: [audio[0], audio[1]] }, audio.flatMap((a) => a.map((ear) => ear.buffer)));
  } catch (error) {
    reply({ type: 'failed', reason: (error as Error).message });
  }
};
