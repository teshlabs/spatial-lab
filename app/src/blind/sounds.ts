// Has a test's two versions rendered, matched in loudness.
import { engineAssets } from '../audio/assets.ts';
import { copy } from '../copy.ts';
import { songFrames, type Project } from '../project.ts';
import type { Passage } from './render.ts';
import type { BlindTest } from './test.ts';
import { renderOf } from './versions.ts';
import type { BlindReply, BlindRequest } from './worker.ts';

export async function renderTest(
  project: Project,
  test: BlindTest,
  progress: (done: number) => void,
): Promise<[Passage['audio'], Passage['audio']]> {
  const song = copy(project);
  const versions = test.versions.map((v) => renderOf(song, v));
  const work = {
    projectId: song.id,
    tracks: versions.map((v) => v.tracks) as BlindRequest['tracks'],
    length: songFrames(song),
    from: test.from,
    to: test.to,
    renders: versions.map((v) => v.render) as BlindRequest['renders'],
    renderers: test.versions.map((v) => v.renderer) as BlindRequest['renderers'],
  };
  const { wasm, filters } = await engineAssets();
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  try {
    return await new Promise((resolve, reject) => {
      worker.onerror = (e) => reject(new Error(e.message));
      worker.onmessage = (event: MessageEvent<BlindReply>) => {
        const reply = event.data;
        if (reply.type === 'progress') progress(reply.done);
        else if (reply.type === 'done') resolve(reply.audio);
        else reject(new Error(reply.reason));
      };
      worker.postMessage({ ...work, wasm, filters } satisfies BlindRequest);
    });
  } finally {
    worker.terminate();
  }
}
