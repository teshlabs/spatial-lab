// The room's late tail through shared memory, with the two ends stepped by hand, against the
// engine doing all of it, which is what export does.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BLOCK, Engine, instantiate } from '../src/audio/engine.ts';
import { lateMemory, LateReader, LateServer } from '../src/audio/late.ts';
import { readFilters } from '../src/audio/filters.ts';

const root = new URL('../public/', import.meta.url);
const module = new WebAssembly.Module(readFileSync(new URL('engine.wasm', root)));
const filters = await readFilters(async (path) => new Uint8Array(readFileSync(new URL(path, root))).buffer);

function sound() {
  const engine = new Engine(module, filters);
  engine.setSource(0, 1, { azimuth: 70, elevation: 10, distance: 2, width: 0, gain: 1, mode: 'room', lockLevel: false, room: 1 });
  return engine;
}

/** Bursts of noise with room between them for the tail to be heard alone. */
function burst(out: Float32Array, block: number) {
  for (let i = 0; i < BLOCK; i++) out[i] = block % 150 < 20 ? 0.1 * Math.sin((block * BLOCK + i) * 12.9898) : 0;
}

/** Renders `blocks` blocks of both; the server gets to run only when `keepsUp` says. */
function run(blocks: number, keepsUp: (block: number) => boolean) {
  const whole = sound();
  const split = sound();
  split.setLate(true);
  const memory = lateMemory();
  const reader = new LateReader(memory, split.roomBus, split.late);
  const { directLeft, directRight, ambientLeft, ambientRight } = filters;
  const server = new LateServer(instantiate(module), [directLeft, directRight, ambientLeft, ambientRight], memory);
  reader.restart();
  const difference: number[] = [];
  let loudest = 0;
  for (let block = 0; block < blocks; block++) {
    burst(whole.inputs[0]![0], block);
    burst(split.inputs[0]![0], block);
    whole.process();
    reader.before();
    split.process();
    reader.after();
    if (keepsUp(block)) while (server.step());
    let worst = 0;
    for (let i = 0; i < BLOCK; i++) {
      worst = Math.max(worst, Math.abs(whole.left[i]! - split.left[i]!), Math.abs(whole.right[i]! - split.right[i]!));
      loudest = Math.max(loudest, Math.abs(whole.left[i]!));
    }
    difference.push(worst);
  }
  return { difference, loudest, misses: reader.misses };
}

test('the tail from shared memory is the engine’s own to within 24-bit rounding', () => {
  const { difference, loudest, misses } = run(600, () => true);
  assert.ok(loudest > 0.01);
  assert.equal(misses, 0);
  assert.ok(Math.max(...difference) < 2 ** -23, `worst ${Math.max(...difference)}`);
});

test('a worker that stops for a while costs the tail once, and it comes back', () => {
  const { difference, misses } = run(900, (block) => block < 200 || block >= 320);
  assert.equal(misses, 1);
  // While it was away the tail was missing, and afterwards it is exact again.
  assert.ok(Math.max(...difference.slice(230, 320)) > 1e-4);
  assert.ok(Math.max(...difference.slice(450)) < 2 ** -23);
});
