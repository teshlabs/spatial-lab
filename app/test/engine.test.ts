// The WebAssembly build, checked against plain convolution done here.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BLOCK, Engine } from '../src/audio/engine.ts';
import { filterFiles, parseFilter, type FilterSet } from '../src/audio/filters.ts';

const file = (path: string) => readFileSync(new URL(`../public/${path}`, import.meta.url));
const buffer = (path: string) => new Uint8Array(file(path)).buffer;
const filters = Object.fromEntries(
  Object.entries(filterFiles).map(([key, f]) => [key, parseFilter(buffer(`filters/${f.name}`), f.taps)]),
) as unknown as FilterSet;
const module = new WebAssembly.Module(file('engine.wasm'));

const LIMITER_DELAY = 263;
const BINAURAL_GAIN = 1.059254;

function render(azimuth: number, input: Float32Array) {
  const engine = new Engine(module, filters);
  engine.setSource(0, 1, {
    azimuth, elevation: 0, distance: 1, width: 0, gain: 1, mode: 'near', lockLevel: false,
  });
  const left = new Float32Array(input.length);
  const right = new Float32Array(input.length);
  for (let at = 0; at < input.length; at += BLOCK) {
    engine.inputs[0]![0].set(input.subarray(at, at + BLOCK));
    engine.process();
    left.set(engine.left, at);
    right.set(engine.right, at);
  }
  return { left, right };
}

test('a source on the left matches plain convolution with the left-ear filters', () => {
  const input = new Float32Array(64 * BLOCK);
  let state = 1;
  for (let i = 0; i < input.length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    input[i] = 0.02 * ((state >>> 8) / 8388608 - 1);
  }
  const out = render(90, input);
  // At 90 degrees only these channels are not zero: W, Y, and the even terms in y.
  const gains = [1, 1, 0, 0, 0, 0, -0.5, 0, -Math.sqrt(3) / 2, -Math.sqrt(5 / 8), 0, -Math.sqrt(3 / 8), 0, 0, 0, 0];
  for (const [ear, taps] of [[out.left, filters.directLeft], [out.right, filters.directRight]] as const) {
    let error = 0;
    let signal = 0;
    for (let i = 0; i + LIMITER_DELAY < input.length; i += 3) {
      let want = 0;
      for (let c = 0; c < 16; c++) {
        for (let k = 0; k < 256 && k <= i; k++) want += gains[c]! * taps[c * 256 + k]! * input[i - k]!;
      }
      want *= BINAURAL_GAIN;
      error += (ear[i + LIMITER_DELAY]! - want) ** 2;
      signal += want ** 2;
    }
    assert.ok(10 * Math.log10(error / signal) < -100, `error ${10 * Math.log10(error / signal)} dB`);
  }
  const energy = (x: Float32Array) => x.reduce((sum, v) => sum + v * v, 0);
  assert.ok(energy(out.left) > 10 * energy(out.right));
});
