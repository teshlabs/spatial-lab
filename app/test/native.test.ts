// The Android app's native host against the browser's engine, on the demo song: the same
// records the app sends, played by engine/native/host.cpp.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CHUNK, type Chunk } from '../src/audio/chunks.ts';
import { BLOCK, Engine } from '../src/audio/engine.ts';
import { readFilters } from '../src/audio/filters.ts';
import { renderBlocks } from '../src/audio/offline.ts';
import { DEMO_PARTS, LOOP } from '../src/demo.ts';
import { setOut } from '../src/demo/song.ts';
import { Encoder } from '../src/native/node.ts';
import { emptyProject, render, songFrames, tracks } from '../src/project.ts';

const tool = fileURLToPath(new URL('../../build/render_native', import.meta.url));
const file = (path: string) => readFileSync(new URL(`../public/${path}`, import.meta.url));

test('the native host plays the demo as the browser does', { skip: !existsSync(tool) && 'build/render_native is not built' }, async () => {
  const filters = await readFilters(async (path) => new Uint8Array(file(path)).buffer);
  const project = emptyProject('Demo');
  setOut(project, DEMO_PARTS.map((_, i) => `take-${i}`));
  const mix = render(project, 'space');
  const song = tracks(project);
  const length = songFrames(project);
  const loops = DEMO_PARTS.map((p) => p.render());
  // Past the singer's entry, so that everything is at work.
  const frames = 13 * 48000;

  const engine = new Engine(new WebAssembly.Module(file('engine.wasm')), filters);
  const web = new Float32Array(2 * frames);
  const chunk = async (index: number): Promise<Chunk> =>
    DEMO_PARTS.map((part, s) => {
      const out = new Float32Array(CHUNK);
      for (let i = 0; i < CHUNK; i++) {
        const at = index * CHUNK + i;
        const bar = Math.floor(at / (LOOP / 4));
        if (part.plays.some(([from, to]) => bar >= from && bar < to)) out[i] = loops[s]![at % LOOP]!;
      }
      return out;
    });
  await renderBlocks([engine], [mix], song.map((t) => t.channels), length, chunk, 0, frames, (position) => {
    for (let i = 0; i < BLOCK && position + i < frames; i++) {
      web[2 * (position + i)] = engine.left[i]!;
      web[2 * (position + i) + 1] = engine.right[i]!;
    }
  });

  const dir = mkdtempSync(join(tmpdir(), 'native-'));
  try {
    loops.forEach((loop, i) => writeFileSync(join(dir, `take-${i}`), loop));
    const records: Uint8Array[] = [];
    const encoder = new Encoder(filters, (bytes) => records.push(bytes));
    encoder.setTracks(song);
    encoder.post({ type: 'load', generation: 1, channels: song.map((t) => t.channels), length });
    encoder.post({ type: 'master', reverb: mix.reverb, master: mix.master, spaces: mix.spaces });
    encoder.post({ type: 'layout', layout: mix.layout });
    encoder.post({ type: 'environment', space: mix.environment });
    encoder.post({ type: 'sources', settings: mix.settings });
    mix.effects.forEach((effects, index) => encoder.post({ type: 'effects', index, effects }));
    encoder.post({ type: 'automation', moves: mix.moves });
    // A long drag while nothing plays: far more changes than the host's queue holds, the last
    // of which leaves things as they were.
    for (let i = 0; i < 600; i++) {
      encoder.post({ type: 'sources', settings: mix.settings.map((v) => ({ ...v, gain: i < 599 ? 0 : v.gain })) });
    }
    encoder.settle();
    encoder.post({ type: 'play' });
    writeFileSync(join(dir, 'records'), Buffer.concat(records));
    const said = execFileSync(tool, [dir, join(dir, 'records'), String(frames), join(dir, 'out')], { encoding: 'utf8', timeout: 120000 });
    assert.match(said, /stalls 0/);
    const out = readFileSync(join(dir, 'out'));
    const native = new Float32Array(out.buffer, out.byteOffset, out.length / 4);
    let signal = 0, difference = 0;
    for (let i = 0; i < 2 * frames; i++) {
      signal += web[i]! ** 2;
      difference += (web[i]! - native[i]!) ** 2;
    }
    const db = 10 * Math.log10(difference / signal);
    console.log(`# native differs from the browser by ${db.toFixed(1)} dB`);
    assert.ok(signal > 1 && db < -60, `${db} dB`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
