import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { CHUNK, type Chunk } from '../src/audio/chunks.ts';
import { BLOCK, Engine, RATE, type SourceSettings } from '../src/audio/engine.ts';
import { readFilters } from '../src/audio/filters.ts';
import { match, renderPassage } from '../src/blind/render.ts';
import { MASTER, REVERB } from '../src/effects.ts';
import { NO_SPACE, spaceSettings } from '../src/make-space.ts';
import { measure, spread, trims } from '../src/match/loudness.ts';
import type { Render } from '../src/project.ts';

const file = (path: string) => readFileSync(new URL(`../public/${path}`, import.meta.url));
const filters = await readFilters(async (path) => new Uint8Array(file(path)).buffer);
const module = new WebAssembly.Module(file('engine.wasm'));

test('pieces cover the song, far apart first', () => {
  assert.deepEqual(spread(1), [0]);
  assert.deepEqual(spread(6), [0, 4, 2, 1, 5, 3]);
});

test('only the louder side is turned down', () => {
  assert.deepEqual(trims(-20, -14), { space: 0, stereo: -6 });
  assert.deepEqual(trims(-12, -14), { space: -2, stereo: 0 });
  assert.deepEqual(trims(-Infinity, -14), { space: 0, stereo: 0 });
});

test('trimming by the measurement matches the two sides within 0.5 LU', async () => {
  // Twenty-five seconds of noise: long enough for three pieces.
  const length = 25 * RATE;
  let state = 1;
  const audio = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    audio[i] = 0.1 * ((state >>> 8) / 8388608 - 1);
  }
  const load = async (index: number): Promise<Chunk> => {
    const out = new Float32Array(CHUNK);
    out.set(audio.subarray(index * CHUNK, (index + 1) * CHUNK));
    return [out];
  };
  const side = (s: Partial<SourceSettings>, gain: number): Render => ({
    layout: 'free',
    paths: [null],
    through: [false],
    effects: [[]],
    reverb: REVERB,
    spaces: [null, null],
    rooms: [null, null, null],
    master: MASTER,
    space: spaceSettings(NO_SPACE, []),
    moves: [],
    settings: [{ azimuth: 0, elevation: 0, distance: 1, width: 0, gain, mode: 'dry', lockLevel: true, room: 1, ...s }],
  });
  const space = (gain: number) => side({ azimuth: 70, mode: 'room' }, gain);
  const stereo = (gain: number) => side({}, gain);
  const run = (a: Render, b: Render, report = (_done: number) => {}) =>
    measure([new Engine(module, filters), new Engine(module, filters)], [a, b], [1], length, load, report);

  const progress: number[] = [];
  const [s, t] = (await run(space(1), stereo(1), (done) => progress.push(done))) as [number, number];
  assert.equal(progress.length, 3);
  assert.equal(progress.at(-1), 1);
  assert.ok(Math.abs(s - t) > 1, `the sides start ${(s - t).toFixed(2)} LU apart`);

  const trim = trims(s, t);
  const db = (v: number) => 10 ** (v / 20);
  const [s2, t2] = (await run(space(db(trim.space)), stereo(db(trim.stereo)))) as [number, number];
  assert.ok(Math.abs(s2 - t2) < 0.1, `after trimming they differ by ${(s2 - t2).toFixed(3)} LU`);

  // A blind test's two versions are matched as they are heard, so what comes out is measured.
  const versions = await Promise.all(
    [space(1), stereo(0.5)].map((r, i) =>
      renderPassage(new Engine(module, filters), r, i ? 'heads' : 'field', [1], length, load, RATE, 6 * RATE),
    ),
  );
  match(versions as [(typeof versions)[0], (typeof versions)[0]]);
  const heard = versions.map((v) => {
    const engine = new Engine(module, filters);
    const meter = engine.meter();
    for (let at = 0; at + BLOCK <= v.audio[0].length; at += BLOCK) {
      engine.left.set(v.audio[0].subarray(at, at + BLOCK));
      engine.right.set(v.audio[1].subarray(at, at + BLOCK));
      meter.add();
    }
    return meter.lufs();
  });
  assert.ok(Math.abs(heard[0]! - heard[1]!) <= 0.1, `matched versions differ by ${heard[0]! - heard[1]!} LU`);

  // Loudness on the master is no part of the match, or the match would take it away again.
  const loud = { ...space(1), master: { ...MASTER, pushDb: 18 } };
  const [s3, t3] = (await run(loud, stereo(1))) as [number, number];
  assert.deepEqual([s3, t3], [s, t]);
});
