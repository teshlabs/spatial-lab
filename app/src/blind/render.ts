// Renders the two versions of a passage and brings the louder down to the quieter. It drives the
// engine the way playback does.
import type { Chunk } from '../audio/chunks.ts';
import { BLOCK, RATE, type Engine, type Renderer } from '../audio/engine.ts';
import { renderBlocks } from '../audio/offline.ts';
import { dbToGain, type Render } from '../project.ts';

/** Played ahead of the passage and thrown away, so that echoes and reverb are already there. */
const RUN_UP = 3 * RATE;

export interface Passage {
  /** Left and right. */
  audio: [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>];
  /** Integrated loudness as rendered, before any matching. */
  lufs: number;
}

export async function renderPassage(
  engine: Engine,
  render: Render,
  renderer: Renderer,
  channels: number[],
  length: number,
  load: (chunk: number) => Promise<Chunk>,
  from: number,
  to: number,
): Promise<Passage> {
  const frames = to - from;
  const audio: Passage['audio'] = [new Float32Array(frames), new Float32Array(frames)];
  engine.setRenderer(renderer);
  engine.setHighQuality(true);
  const meter = engine.meter();
  const late = engine.latency;
  // Blocks start where playback's would, so that automation lands on the same frames.
  const start = Math.max(0, Math.floor((from - RUN_UP) / BLOCK) * BLOCK);
  await renderBlocks([engine], [render], channels, length, load, start, to + late, (position) => {
    const at = position - late - from;
    if (at >= 0 && at < frames) meter.add();
    for (let i = Math.max(0, -at); i < BLOCK && at + i < frames; i++) {
      audio[0][at + i] = engine.left[i]!;
      audio[1][at + i] = engine.right[i]!;
    }
  });
  return { audio, lufs: meter.lufs() };
}

/** Turns the louder of the two down to the quieter, and says by how many dB each was moved. */
export function match(passages: [Passage, Passage]): [number, number] {
  const [a, b] = passages;
  if (!Number.isFinite(a.lufs) || !Number.isFinite(b.lufs)) throw new Error('one of the versions is silent');
  const quieter = Math.min(a.lufs, b.lufs);
  return passages.map((p) => {
    const db = quieter - p.lufs;
    const gain = dbToGain(db);
    if (db) for (const ear of p.audio) for (let i = 0; i < ear.length; i++) ear[i]! *= gain;
    return db;
  }) as [number, number];
}
